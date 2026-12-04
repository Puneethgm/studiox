package channels

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"mime"
	"net"
	"net/smtp"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// randomHex returns n random bytes hex-encoded, used for a unique Message-ID.
func randomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// SMTPCredentials is what's stored (as JSON) in channel_accounts' encrypted
// access_token column for kind='email_smtp' — a studio's own outbound-email
// account, decoupled from the platform-wide SMTP config in
// internal/platform/mail (used only for password-reset/welcome emails).
type SMTPCredentials struct {
	Host     string `json:"host"`
	Port     int    `json:"port"`
	User     string `json:"user"`
	Password string `json:"password"`
	From     string `json:"from"`
}

// SMTPVerify dials the server and completes AUTH — no message is sent — to
// confirm the credentials actually work before they're stored. The email
// equivalent of TelegramGetMe.
func SMTPVerify(ctx context.Context, creds SMTPCredentials) error {
	client, err := dialSMTPAndAuth(ctx, creds)
	if err != nil {
		return err
	}
	defer client.Close()
	return client.Quit()
}

// dialSMTPAndAuth dials, STARTTLSes if offered, and authenticates — the part
// shared by SMTPVerify (which stops here) and SMTPSender (which goes on to
// send a message on the same connection).
func dialSMTPAndAuth(ctx context.Context, creds SMTPCredentials) (*smtp.Client, error) {
	if creds.Host == "" || creds.Port == 0 || creds.User == "" || creds.Password == "" || creds.From == "" {
		return nil, ErrInvalidCredentials
	}

	addr := net.JoinHostPort(creds.Host, strconv.Itoa(creds.Port))
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	// "tcp4": some hosts have a default IPv6 route that's configured but
	// doesn't actually route anywhere, so a dual-stack dial picks the IPv6
	// address and hangs for the full timeout instead of falling back to the
	// (working) IPv4 address. Every mainstream SMTP provider serves IPv4.
	conn, err := dialer.DialContext(ctx, "tcp4", addr)
	if err != nil {
		return nil, fmt.Errorf("dial smtp server: %w", err)
	}

	client, err := smtp.NewClient(conn, creds.Host)
	if err != nil {
		conn.Close()
		return nil, fmt.Errorf("smtp handshake: %w", err)
	}

	if ok, _ := client.Extension("STARTTLS"); ok {
		if err := client.StartTLS(&tls.Config{ServerName: creds.Host}); err != nil {
			client.Close()
			return nil, fmt.Errorf("starttls: %w", err)
		}
	}

	auth := smtp.PlainAuth("", creds.User, creds.Password, creds.Host)
	if err := client.Auth(auth); err != nil {
		client.Close()
		return nil, ErrInvalidCredentials
	}
	return client, nil
}

// SMTPSender is the Sender implementation for kind='email_smtp' — a studio's
// own outbound-email account (see SMTPCredentials). Outbound-only: there's
// no inbox, so this never needs to parse inbound mail.
type SMTPSender struct {
	// publicBaseURL prefixes attachment URLs that come back from the upload
	// endpoint as a path relative to this API (e.g. "/uploads/<file>") — a
	// relative path means nothing inside an email, which has no page to
	// resolve it against.
	publicBaseURL string
	// uploadsDir is the local filesystem directory uploadMedia (http.go)
	// saves files into — the same process can read a just-uploaded
	// attachment straight off disk and embed it as a real MIME attachment,
	// rather than sending recipients a bare link to click.
	uploadsDir string
}

// NewSMTPSender builds an SMTPSender. publicBaseURL is this API's externally
// reachable base URL (cfg.PublicAPIBaseURL), used as a fallback link for
// attachments it can't read locally (e.g. a third-party URL). uploadsDir is
// the local directory uploadMedia saves uploads into.
func NewSMTPSender(publicBaseURL, uploadsDir string) *SMTPSender {
	return &SMTPSender{publicBaseURL: strings.TrimRight(publicBaseURL, "/"), uploadsDir: uploadsDir}
}

// localAttachmentPath returns the on-disk path for an attachment URL that
// points at this API's own /uploads/<file>, and whether it does — a
// third-party CDN URL doesn't, and falls back to a plain link instead.
func (s *SMTPSender) localAttachmentPath(rawURL string) (string, bool) {
	if s.uploadsDir == "" {
		return "", false
	}
	idx := strings.Index(rawURL, "/uploads/")
	if idx == -1 {
		return "", false
	}
	name := rawURL[idx+len("/uploads/"):]
	// Reject anything that isn't a bare filename — uploadMedia only ever
	// generates "<uuid>.<ext>", so a slash here means a malformed/crafted
	// URL, not a real upload; walking into it would escape uploadsDir.
	if name == "" || strings.ContainsAny(name, "/\\") {
		return "", false
	}
	return filepath.Join(s.uploadsDir, name), true
}

// resolveAttachmentURL absolutizes a stored attachment URL against
// publicBaseURL if it's a same-API-relative path; an already-absolute URL
// (e.g. a third-party CDN link) is left untouched.
func (s *SMTPSender) resolveAttachmentURL(rawURL string) string {
	if s.publicBaseURL == "" || strings.HasPrefix(rawURL, "http://") || strings.HasPrefix(rawURL, "https://") {
		return rawURL
	}
	return s.publicBaseURL + "/" + strings.TrimLeft(rawURL, "/")
}

// SendText sends one email, as multipart/alternative (plain text + HTML).
// accessToken is the JSON-encoded SMTPCredentials (decrypted by the
// caller); recipient is the destination email address. Image attachments
// are embedded as <img> tags in the HTML part (referenced by URL, not
// inlined as base64/MIME parts — matching how simple channels elsewhere in
// this package, e.g. SMS, pass media by reference rather than bytes); any
// other attachment type is appended as a link in both parts.
func (s *SMTPSender) SendText(ctx context.Context, accessToken, _, recipient, subject, body string, attachments []Attachment) (*SendResult, error) {
	var creds SMTPCredentials
	if err := json.Unmarshal([]byte(accessToken), &creds); err != nil {
		return nil, fmt.Errorf("decode smtp credentials: %w", err)
	}

	client, err := dialSMTPAndAuth(ctx, creds)
	if err != nil {
		return nil, err
	}
	defer client.Close()

	if err := client.Mail(creds.From); err != nil {
		return nil, fmt.Errorf("smtp MAIL FROM: %w", err)
	}
	if err := client.Rcpt(recipient); err != nil {
		return nil, fmt.Errorf("smtp RCPT TO: %w", err)
	}

	w, err := client.Data()
	if err != nil {
		return nil, fmt.Errorf("smtp DATA: %w", err)
	}

	if subject == "" {
		subject = "(no subject)"
	}
	messageID := fmt.Sprintf("<%d.%s@%s>", time.Now().UnixNano(), randomHex(8), creds.Host)

	// Non-image attachments we can read off local disk (our own uploads)
	// get embedded as real MIME file attachments, the way every other
	// email client's "Attach File" produces them — not just a link the
	// recipient has to click out to. An image, or a document we can't
	// read locally (e.g. a third-party URL), still falls back to the
	// inline <img>/<a> treatment below.
	type fileAttachment struct {
		name string
		path string
		mime string
	}
	var fileAttachments []fileAttachment

	plainBody := body
	htmlBody := "<p>" + strings.ReplaceAll(html.EscapeString(body), "\n", "<br>") + "</p>"
	for _, att := range attachments {
		if att.URL == "" {
			continue
		}
		resolved := s.resolveAttachmentURL(att.URL)
		if att.Type == "image" {
			plainBody += "\n\n" + resolved
			htmlBody += fmt.Sprintf(`<p><img src="%s" alt="%s" style="max-width:100%%;"></p>`, html.EscapeString(resolved), html.EscapeString(att.Name))
			continue
		}
		if path, ok := s.localAttachmentPath(att.URL); ok {
			name := att.Name
			if name == "" {
				name = filepath.Base(path)
			}
			ct := mime.TypeByExtension(filepath.Ext(path))
			if ct == "" {
				ct = "application/octet-stream"
			}
			fileAttachments = append(fileAttachments, fileAttachment{name: name, path: path, mime: ct})
			continue
		}
		// Not one of our own uploads (e.g. a third-party URL) — nothing
		// to attach bytes for, so fall back to a plain link.
		linkText := att.Name
		if linkText == "" {
			linkText = resolved
		}
		plainBody += "\n\n" + resolved
		htmlBody += fmt.Sprintf(`<p><a href="%s">%s</a></p>`, html.EscapeString(resolved), html.EscapeString(linkText))
	}

	altBoundary := "smtp-alt-" + randomHex(16)
	var alt strings.Builder
	alt.WriteString("--" + altBoundary + "\r\n")
	alt.WriteString("Content-Type: text/plain; charset=UTF-8\r\n\r\n")
	alt.WriteString(plainBody)
	alt.WriteString("\r\n\r\n--" + altBoundary + "\r\n")
	alt.WriteString("Content-Type: text/html; charset=UTF-8\r\n\r\n")
	alt.WriteString(htmlBody)
	alt.WriteString("\r\n\r\n--" + altBoundary + "--\r\n")

	var msg strings.Builder
	msg.WriteString("From: " + creds.From + "\r\n")
	msg.WriteString("To: " + recipient + "\r\n")
	msg.WriteString("Subject: " + subject + "\r\n")
	msg.WriteString("Message-ID: " + messageID + "\r\n")
	msg.WriteString("MIME-Version: 1.0\r\n")

	if len(fileAttachments) == 0 {
		msg.WriteString("Content-Type: multipart/alternative; boundary=\"" + altBoundary + "\"\r\n\r\n")
		msg.WriteString(alt.String())
	} else {
		mixedBoundary := "smtp-mixed-" + randomHex(16)
		msg.WriteString("Content-Type: multipart/mixed; boundary=\"" + mixedBoundary + "\"\r\n\r\n")
		msg.WriteString("--" + mixedBoundary + "\r\n")
		msg.WriteString("Content-Type: multipart/alternative; boundary=\"" + altBoundary + "\"\r\n\r\n")
		msg.WriteString(alt.String())
		for _, fa := range fileAttachments {
			data, err := os.ReadFile(fa.path) // #nosec G304 -- path built by localAttachmentPath, which rejects any filename containing a path separator
			if err != nil {
				continue // couldn't read it (e.g. since-deleted) — skip rather than fail the whole send
			}
			msg.WriteString("\r\n--" + mixedBoundary + "\r\n")
			msg.WriteString("Content-Type: " + fa.mime + "; name=\"" + fa.name + "\"\r\n")
			msg.WriteString("Content-Disposition: attachment; filename=\"" + fa.name + "\"\r\n")
			msg.WriteString("Content-Transfer-Encoding: base64\r\n\r\n")
			encoded := base64.StdEncoding.EncodeToString(data)
			for i := 0; i < len(encoded); i += 76 {
				end := i + 76
				if end > len(encoded) {
					end = len(encoded)
				}
				msg.WriteString(encoded[i:end])
				msg.WriteString("\r\n")
			}
		}
		msg.WriteString("--" + mixedBoundary + "--\r\n")
	}

	if _, err := w.Write([]byte(msg.String())); err != nil {
		return nil, fmt.Errorf("smtp write body: %w", err)
	}
	if err := w.Close(); err != nil {
		return nil, fmt.Errorf("smtp close data: %w", err)
	}
	if err := client.Quit(); err != nil {
		return nil, fmt.Errorf("smtp quit: %w", err)
	}

	return &SendResult{ExternalID: messageID}, nil
}
