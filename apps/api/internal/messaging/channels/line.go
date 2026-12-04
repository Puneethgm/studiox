package channels

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// LineAPIBaseURL is the LINE Messaging API base — var so tests can point it
// at an httptest server.
var LineAPIBaseURL = "https://api.line.me"

// LineDataAPIBaseURL serves inbound media content; LINE splits this onto a
// separate host from the rest of the Messaging API.
var LineDataAPIBaseURL = "https://api-data.line.me"

// LineCredentials is what's stored (as JSON) in channel_accounts' encrypted
// access_token column — mirrors TelegramCredentials: ChannelAccessToken is
// the bearer token for outbound sends, ChannelSecret verifies inbound
// webhook signatures.
type LineCredentials struct {
	ChannelAccessToken string `json:"channel_access_token"`
	ChannelSecret      string `json:"channel_secret"`
}

// LineSender talks to the LINE Messaging API.
type LineSender struct {
	httpClient *http.Client
	// publicBaseURL prefixes attachment URLs that come back from the upload
	// endpoint as a path relative to this API (e.g. "/uploads/<file>") —
	// LINE's push API requires a real externally-reachable https:// URL for
	// media, unlike Telegram's multipart upload; a relative path gets
	// rejected outright ("request body has N error(s)").
	publicBaseURL string
}

// NewLineSender builds a LineSender. publicBaseURL is this API's externally
// reachable base URL (cfg.PublicAPIBaseURL), used to turn a stored upload
// path into a URL LINE can actually fetch.
func NewLineSender(publicBaseURL string) *LineSender {
	return &LineSender{
		httpClient:    &http.Client{Timeout: 20 * time.Second},
		publicBaseURL: strings.TrimRight(publicBaseURL, "/"),
	}
}

// resolveAttachmentURL absolutizes a stored attachment URL against
// publicBaseURL if it's a same-API-relative path; an already-absolute URL
// (e.g. a third-party CDN link) is left untouched.
func (s *LineSender) resolveAttachmentURL(rawURL string) string {
	if s.publicBaseURL == "" || strings.HasPrefix(rawURL, "http://") || strings.HasPrefix(rawURL, "https://") {
		return rawURL
	}
	return s.publicBaseURL + "/" + strings.TrimLeft(rawURL, "/")
}

type lineAPIError struct {
	Message string `json:"message"`
}

// SendText: POST /v2/bot/message/push. LINE has one call for text and
// attachments (an array of up to 5 "messages"), unlike Telegram's
// per-media-type endpoints — attachments are appended as additional image/
// video/audio message objects after the text one.
func (s *LineSender) SendText(ctx context.Context, accessToken, _, recipient, _, body string, attachments []Attachment) (*SendResult, error) {
	if accessToken == "" {
		return nil, ErrInvalidCredentials
	}
	var creds LineCredentials
	if err := json.Unmarshal([]byte(accessToken), &creds); err != nil || creds.ChannelAccessToken == "" {
		return nil, fmt.Errorf("invalid line channel credentials: %w", err)
	}

	var messages []map[string]any
	if body != "" {
		messages = append(messages, map[string]any{"type": "text", "text": body})
	}
	var unsupportedLinks []string
	for _, att := range attachments {
		if att.URL == "" {
			continue
		}
		resolved := s.resolveAttachmentURL(att.URL)
		msg, ok := lineAttachmentMessage(Attachment{Type: att.Type, URL: resolved, Name: att.Name})
		if ok {
			messages = append(messages, msg)
			continue
		}
		// LINE has no generic document/file message type (unlike WhatsApp
		// or Telegram) — rather than silently dropping it, fall back to a
		// plain-text link; LINE's client auto-linkifies URLs in text
		// messages, so the recipient can still open/download it.
		label := att.Name
		if label == "" {
			label = "Attachment"
		}
		unsupportedLinks = append(unsupportedLinks, fmt.Sprintf("%s: %s", label, resolved))
	}
	if len(unsupportedLinks) > 0 {
		messages = append(messages, map[string]any{"type": "text", "text": strings.Join(unsupportedLinks, "\n")})
	}
	if len(messages) == 0 {
		return nil, fmt.Errorf("line send: empty message")
	}

	payload := map[string]any{"to": recipient, "messages": messages}
	buf, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("marshal: %w", err)
	}

	url := LineAPIBaseURL + "/v2/bot/message/push"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(buf))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+creds.ChannelAccessToken)

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("line http: %w", err)
	}
	defer resp.Body.Close()
	respBody, _ := io.ReadAll(resp.Body)

	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return nil, ErrInvalidCredentials
	}
	if resp.StatusCode >= 300 {
		var parsed lineAPIError
		_ = json.Unmarshal(respBody, &parsed)
		return nil, fmt.Errorf("line send: %s", parsed.Message)
	}

	// The push endpoint doesn't echo back a message id, so there's nothing
	// channel-native to return — same shape as the other push-style adapters
	// when the platform doesn't hand one back synchronously.
	return &SendResult{}, nil
}

// lineAttachmentMessage maps our generic Attachment to a LINE message
// object. LINE requires externally-reachable URLs for media (unlike
// Telegram, it has no multipart-upload path for push messages) — att.URL
// must already be absolute by this point (see SendText's
// resolveAttachmentURL call).
func lineAttachmentMessage(att Attachment) (map[string]any, bool) {
	switch att.Type {
	case "image":
		return map[string]any{"type": "image", "originalContentUrl": att.URL, "previewImageUrl": att.URL}, true
	case "video":
		return map[string]any{"type": "video", "originalContentUrl": att.URL, "previewImageUrl": att.URL}, true
	case "audio":
		return map[string]any{"type": "audio", "originalContentUrl": att.URL, "duration": 1000}, true
	default:
		// LINE has no generic "document" message type; skip anything else
		// rather than send a request LINE will reject outright.
		return nil, false
	}
}

// LineProfile is the subset of GET /v2/bot/profile/{userId} we need to show
// a sender's real name in the inbox instead of their raw LINE user ID.
type LineProfile struct {
	DisplayName string `json:"displayName"`
}

// LineGetProfile fetches a specific user's profile — unlike LineGetBotInfo
// (the bot's own identity), this is the sender's identity, and LINE's
// inbound webhook payload never includes it (just the raw userId), so this
// is the only way to learn a contact's display name. Only works for users
// who have added the bot as a friend, which every inbound-message sender has
// by definition.
func LineGetProfile(ctx context.Context, httpClient *http.Client, channelAccessToken, userID string) (LineProfile, error) {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}

	url := fmt.Sprintf("%s/v2/bot/profile/%s", LineAPIBaseURL, userID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return LineProfile{}, err
	}
	req.Header.Set("Authorization", "Bearer "+channelAccessToken)

	resp, err := httpClient.Do(req)
	if err != nil {
		return LineProfile{}, fmt.Errorf("line profile http: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	if resp.StatusCode >= 300 {
		var parsed lineAPIError
		_ = json.Unmarshal(body, &parsed)
		return LineProfile{}, fmt.Errorf("line profile: %s", parsed.Message)
	}

	var profile LineProfile
	if err := json.Unmarshal(body, &profile); err != nil {
		return LineProfile{}, fmt.Errorf("line profile decode: %w", err)
	}
	return profile, nil
}

// LineBotInfo is the subset of GET /v2/bot/info we need at connect time.
type LineBotInfo struct {
	UserID      string `json:"userId"`
	BasicID     string `json:"basicId"`
	DisplayName string `json:"displayName"`
}

// LineGetBotInfo validates a channel access token and returns the bot's
// identity, used at connect-time to confirm the token is real before
// storing it — LINE's equivalent of TelegramGetMe. UserID becomes
// channel_accounts.external_id and is also what LINE sends as `destination`
// on every inbound webhook event, which is how HandleInboundLineMessage
// routes a webhook POST back to the right studio (LINE has no per-channel
// setWebhook call, so there's no per-bot URL path segment to route by).
func LineGetBotInfo(ctx context.Context, httpClient *http.Client, channelAccessToken string) (LineBotInfo, error) {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 20 * time.Second}
	}

	url := LineAPIBaseURL + "/v2/bot/info"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return LineBotInfo{}, err
	}
	req.Header.Set("Authorization", "Bearer "+channelAccessToken)

	resp, err := httpClient.Do(req)
	if err != nil {
		return LineBotInfo{}, fmt.Errorf("line bot info http: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return LineBotInfo{}, ErrInvalidCredentials
	}
	if resp.StatusCode >= 300 {
		var parsed lineAPIError
		_ = json.Unmarshal(body, &parsed)
		return LineBotInfo{}, fmt.Errorf("line bot info: %s", parsed.Message)
	}

	var info LineBotInfo
	if err := json.Unmarshal(body, &info); err != nil {
		return LineBotInfo{}, fmt.Errorf("line bot info decode: %w", err)
	}
	if info.UserID == "" {
		return LineBotInfo{}, fmt.Errorf("line bot info: empty userId")
	}
	return info, nil
}

// VerifyLineSignature checks the X-Line-Signature header: base64(HMAC-SHA256
// of the raw request body, keyed by the channel secret). See
// https://developers.line.biz/en/docs/messaging-api/verify-webhook-event/
func VerifyLineSignature(header string, body []byte, channelSecret string) bool {
	if channelSecret == "" || header == "" {
		return false
	}
	provided, err := base64.StdEncoding.DecodeString(header)
	if err != nil {
		return false
	}
	mac := hmac.New(sha256.New, []byte(channelSecret))
	mac.Write(body)
	expected := mac.Sum(nil)
	return subtle.ConstantTimeCompare(provided, expected) == 1
}

// LineDownloadContent pulls an inbound attachment down to local disk via
// LINE's single content-download endpoint (one URL shape for every media
// type, unlike Telegram's two-step getFile+download). Saved under
// ./uploads, same convention every other channel's inbound media uses.
// filenameHint, when non-empty (LINE's "file" message type is the only one
// that carries an original filename), takes priority over mimeHint for
// picking the saved extension — mimeHint's own mapping only covers a
// handful of image/video/audio types and falls back to a useless ".bin" for
// anything else, which would strip a document's real extension.
func LineDownloadContent(ctx context.Context, httpClient *http.Client, channelAccessToken, messageID, mimeHint, filenameHint string) (localURL, savedName string, err error) {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 30 * time.Second}
	}

	url := fmt.Sprintf("%s/v2/bot/message/%s/content", LineDataAPIBaseURL, messageID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Authorization", "Bearer "+channelAccessToken)

	resp, err := httpClient.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("line content http: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return "", "", ErrInvalidCredentials
	}
	if resp.StatusCode >= 300 {
		errBody, _ := io.ReadAll(resp.Body)
		return "", "", fmt.Errorf("line content download HTTP %d: %s", resp.StatusCode, errBody)
	}

	if err := os.MkdirAll("uploads", 0o750); err != nil {
		return "", "", fmt.Errorf("create uploads dir: %w", err)
	}

	ext := filepath.Ext(filenameHint)
	if ext == "" {
		ext = mimeToExt(mimeHint)
	}
	savedName = fmt.Sprintf("line-%s%s", sanitizeUploadToken(messageID), sanitizeUploadExt(ext))
	outPath := filepath.Join("uploads", savedName)
	outFile, err := os.Create(outPath) // #nosec G304 -- outPath built from sanitizeUploadToken(messageID)+sanitizeUploadExt(ext), both stripped of path separators/".." above
	if err != nil {
		return "", "", fmt.Errorf("create media file: %w", err)
	}
	defer outFile.Close()
	if _, err := io.Copy(outFile, resp.Body); err != nil {
		return "", "", fmt.Errorf("write media file: %w", err)
	}

	return "/uploads/" + savedName, savedName, nil
}

func mimeToExt(mime string) string {
	switch mime {
	case "image/png":
		return ".png"
	case "image/jpeg":
		return ".jpg"
	case "video/mp4":
		return ".mp4"
	case "audio/x-m4a", "audio/m4a":
		return ".m4a"
	default:
		return ".bin"
	}
}

// ----- inbound webhook payload -----

// LineWebhookBody is LINE's inbound webhook payload — a batch of events per
// POST (unlike Telegram's one-update-per-POST), all addressed to the same
// bot. https://developers.line.biz/en/reference/messaging-api/#request-body
type LineWebhookBody struct {
	Destination string      `json:"destination"` // the bot's userId — routes this POST to a channel_accounts row
	Events      []LineEvent `json:"events"`
}

type LineEvent struct {
	Type       string          `json:"type"` // "message", "follow", "unfollow", etc. — only "message" is handled
	Timestamp  int64           `json:"timestamp"`
	Source     LineEventSource `json:"source"`
	ReplyToken string          `json:"replyToken,omitempty"`
	Message    *LineMessage    `json:"message,omitempty"`
}

type LineEventSource struct {
	Type   string `json:"type"` // "user", "group", "room"
	UserID string `json:"userId,omitempty"`
}

type LineMessage struct {
	ID              string  `json:"id"`
	Type            string  `json:"type"` // "text", "image", "video", "audio", "file", "sticker", "location"
	Text            string  `json:"text,omitempty"`
	FileName        string  `json:"fileName,omitempty"`  // "file" messages only
	PackageID       string  `json:"packageId,omitempty"` // "sticker" messages only
	StickerID       string  `json:"stickerId,omitempty"` // "sticker" messages only
	Title           string  `json:"title,omitempty"`     // "location" messages only
	Address         string  `json:"address,omitempty"`   // "location" messages only
	Latitude        float64 `json:"latitude,omitempty"`  // "location" messages only
	Longitude       float64 `json:"longitude,omitempty"` // "location" messages only
	ContentProvider struct {
		Type string `json:"type"` // "line" (hosted, download via LineDownloadContent) or "external" (has OriginalContentURL)
	} `json:"contentProvider,omitempty"`
}

// LocationText renders a "location" message as readable text with a tappable
// Google Maps link, or "" for anything else — LINE has no attachment concept
// for a shared location (just four fields on the message itself), so unlike
// every other media type this becomes part of the body, not an Attachment.
func (m *LineMessage) LocationText() string {
	if m.Type != "location" || (m.Latitude == 0 && m.Longitude == 0) {
		return ""
	}
	var b strings.Builder
	b.WriteString("📍 ")
	if m.Title != "" {
		b.WriteString(m.Title)
	} else {
		b.WriteString("Shared location")
	}
	if m.Address != "" {
		b.WriteString("\n" + m.Address)
	}
	fmt.Fprintf(&b, "\nhttps://www.google.com/maps?q=%f,%f", m.Latitude, m.Longitude)
	return b.String()
}

// Media returns (messageID, attachmentType, mimeHint) for an inbound media
// message downloadable via LineDownloadContent, or ("", "", "") for
// anything else (text/location, or "sticker" — see StickerImageURL, which
// isn't retrievable through the content-download endpoint).
func (m *LineMessage) Media() (messageID, attachmentType, mimeHint string) {
	switch m.Type {
	case "image":
		return m.ID, "image", "image/jpeg"
	case "video":
		return m.ID, "video", "video/mp4"
	case "audio":
		return m.ID, "audio", "audio/m4a"
	case "file":
		return m.ID, "document", mimeFromFilename(m.FileName)
	default:
		return "", "", ""
	}
}

func mimeFromFilename(name string) string {
	if ct := mime.TypeByExtension(filepath.Ext(name)); ct != "" {
		return ct
	}
	return "application/octet-stream"
}

// StickerImageURL returns the public LINE CDN URL for a sticker message's
// static image, or "" if this isn't a sticker. Stickers are the one media
// type LINE's content-download endpoint (LineDownloadContent) doesn't serve
// — they're pre-hosted assets identified by package+sticker ID, not
// per-message binary content, so this builds the documented CDN URL
// directly instead. https://developers.line.biz/en/docs/messaging-api/sticker-list/
func (m *LineMessage) StickerImageURL() string {
	if m.Type != "sticker" || m.PackageID == "" || m.StickerID == "" {
		return ""
	}
	return fmt.Sprintf("https://stickershop.line-scdn.net/stickershop/v1/sticker/%s/android/sticker.png", m.StickerID)
}
