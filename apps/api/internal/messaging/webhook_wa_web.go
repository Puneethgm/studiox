package messaging

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"

	"github.com/projectx/api/internal/messaging/channels"
	"github.com/projectx/api/internal/platform/httpx"
)

// doInternalPostWithRetry POSTs to an internal service (wa-web, tg-web) with
// a few quick retries on a transient network error — observed live in
// production: Docker's embedded DNS resolver (127.0.0.11) intermittently
// returns "server misbehaving" for a "wa-web" lookup even with no load and
// no burst, seconds apart, well outside any connection-pool explanation.
// That's a genuine DNS-resolver flake, not something raising
// MaxIdleConnsPerHost fixes — so absorb it here with a short retry instead
// of spending one of the job's own limited attempts on it.
func doInternalPostWithRetry(ctx context.Context, url string, data []byte, headers map[string]string) (*http.Response, error) {
	const maxRetries = 3
	backoff := 300 * time.Millisecond
	var lastErr error
	for attempt := 0; attempt < maxRetries; attempt++ {
		if attempt > 0 {
			timer := time.NewTimer(backoff)
			select {
			case <-ctx.Done():
				timer.Stop()
				return nil, ctx.Err()
			case <-timer.C:
			}
			backoff *= 2
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(data)) // #nosec G704 -- url is always waWebServiceURL() (fixed internal sidecar host, env-var controlled) + a fixed path; only studioID varies the path, never the host
		if err != nil {
			return nil, err
		}
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		resp, err := http.DefaultClient.Do(req) // #nosec G704 -- see NewRequestWithContext above: host is always the fixed wa-web sidecar URL
		if err == nil {
			return resp, nil
		}
		lastErr = err
		if !isTransientNetworkError(err) {
			return nil, err
		}
	}
	return nil, lastErr
}

func waWebServiceURL() string {
	if u := os.Getenv("WA_WEB_SERVICE_URL"); u != "" {
		return u
	}
	return "http://wa-web:3100"
}

// waWebInternalKey is the secret the Go API presents to wa-web's own
// internal-key check (apps/wa-web/src/index.js). Each bridge gets its own
// env var now — WA_WEB_INTERNAL_KEY, not the old shared INTERNAL_API_KEY
// — with no insecure fallback: an unset key is a startup error (see
// config.Load), not a silent "changeme" (platform-security-hardening
// task 0.4).
func waWebInternalKey() string {
	return os.Getenv("WA_WEB_INTERNAL_KEY")
}

// ============================================================
// Admin routes — proxy to wa-web Node service
// ============================================================

// waWebQR godoc
//
//	@Summary		Get WhatsApp Web QR login code
//	@Description	Proxies to the wa-web Node service to fetch the current QR code (or pairing status) for a studio's WhatsApp Web session.
//	@Tags			Messaging - WhatsApp Web
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/whatsapp-web/qr [get]
func (h *Handler) waWebQR(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	proxyToWAWeb(w, r.Context(), http.MethodGet,
		fmt.Sprintf("%s/sessions/%s/qr", waWebServiceURL(), studioID))
}

// waWebDisconnect godoc
//
//	@Summary		Disconnect a studio's WhatsApp Web session
//	@Description	Marks the studio's WhatsApp Web channel as disconnected in our database, then proxies the disconnect request to the wa-web Node service to tear down the underlying Baileys session.
//	@Tags			Messaging - WhatsApp Web
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/whatsapp-web/disconnect [post]
func (h *Handler) waWebDisconnect(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	_ = h.svc.repo.DisconnectWAWebChannel(r.Context(), studioID)
	proxyToWAWeb(w, r.Context(), http.MethodPost,
		fmt.Sprintf("%s/sessions/%s/disconnect", waWebServiceURL(), studioID))
}

// waWebStatus godoc
//
//	@Summary		Get a studio's WhatsApp Web session status
//	@Description	Proxies to the wa-web Node service to fetch the current connection status (e.g. connected, disconnected, awaiting scan) of a studio's WhatsApp Web session.
//	@Tags			Messaging - WhatsApp Web
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/whatsapp-web/status [get]
func (h *Handler) waWebStatus(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	proxyToWAWeb(w, r.Context(), http.MethodGet,
		fmt.Sprintf("%s/sessions/%s/status", waWebServiceURL(), studioID))
}

// waWebBackfillTrigger godoc
//
//	@Summary		Trigger WhatsApp Web chat history backfill
//	@Description	Kicks off a one-time chat-history import for a QR-linked WhatsApp Web session: marks the backfill status "running" in our database, then proxies the trigger request to the wa-web Node service. Fire-and-forget from the admin's perspective — progress is polled via waWebBackfillStatus.
//	@Tags			Messaging - WhatsApp Web
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/whatsapp-web/backfill [post]
func (h *Handler) waWebBackfillTrigger(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	if err := h.svc.repo.SetWAWebBackfillStatus(r.Context(), studioID, "running", 0); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	proxyToWAWeb(w, r.Context(), http.MethodPost,
		fmt.Sprintf("%s/sessions/%s/backfill", waWebServiceURL(), studioID))
}

// waWebBackfillStatus godoc
//
//	@Summary		Get WhatsApp Web chat history backfill status
//	@Description	Returns the current backfill status (e.g. running, done, failed, none) and imported message count for a studio's WhatsApp Web session, read from our database.
//	@Tags			Messaging - WhatsApp Web
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/whatsapp-web/backfill [get]
func (h *Handler) waWebBackfillStatus(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	status, count, err := h.svc.repo.GetWAWebBackfillStatus(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"status": status, "messageCount": count})
}

func proxyToWAWeb(w http.ResponseWriter, ctx context.Context, method, url string) {
	req, err := http.NewRequestWithContext(ctx, method, url, nil) // #nosec G704 -- url is always built from waWebServiceURL() (fixed internal sidecar host); callers only vary the path
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	req.Header.Set("x-internal-key", waWebInternalKey())

	resp, err := http.DefaultClient.Do(req) // #nosec G704 -- see NewRequestWithContext above: host is always the fixed wa-web sidecar URL
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		fmt.Fprintf(w, `{"status":"none","error":"wa-web service unavailable"}`)
		return
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(resp.StatusCode)
	w.Write(body)
}

// ============================================================
// Internal routes — called by wa-web Node service
// ============================================================

// waWebConnected godoc
//
//	@Summary		Report a WhatsApp Web session connected
//	@Description	Called by the wa-web Node service when a studio's Baileys session successfully pairs. Upserts the WhatsApp Web channel with the paired phone number. Internal-only (Docker-network only, not exposed via nginx) — no session/API-key auth, authenticated via the shared `x-internal-key` header instead.
//	@Tags			Messaging - Internal
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid body or studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/connected [post]
func (h *Handler) waWebConnected(w http.ResponseWriter, r *http.Request) {
	var p struct {
		StudioID string `json:"studioId"`
		Phone    string `json:"phone"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	studioID, err := uuid.Parse(p.StudioID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studioId")
		return
	}
	if err := h.svc.repo.UpsertWAWebChannel(r.Context(), studioID, p.Phone); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// waWebDisconnected godoc
//
//	@Summary		Report a WhatsApp Web session disconnected
//	@Description	Called by the wa-web Node service when a studio's Baileys session disconnects, so we can mark the WhatsApp Web channel as disconnected in our database. Internal-only (Docker-network only, not exposed via nginx) — no session/API-key auth, authenticated via the shared `x-internal-key` header instead.
//	@Tags			Messaging - Internal
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid body or studioId"
//	@Router			/internal/wa-web/disconnected [post]
func (h *Handler) waWebDisconnected(w http.ResponseWriter, r *http.Request) {
	var p struct {
		StudioID string `json:"studioId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	studioID, err := uuid.Parse(p.StudioID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studioId")
		return
	}
	_ = h.svc.repo.DisconnectWAWebChannel(r.Context(), studioID)
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// waWebInbound godoc
//
//	@Summary		Receive an inbound WhatsApp Web message
//	@Description	Called by the wa-web Node service for each inbound (or self-sent) message observed on a studio's Baileys session, so it can be recorded and processed by the messaging service. Internal-only (Docker-network only, not exposed via nginx) — no session/API-key auth, authenticated via the shared `x-internal-key` header instead.
//	@Tags			Messaging - Internal
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid body or studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/inbound [post]
func (h *Handler) waWebInbound(w http.ResponseWriter, r *http.Request) {
	var p struct {
		StudioID  string `json:"studioId"`
		From      string `json:"from"`
		Text      string `json:"text"`
		MessageID string `json:"messageId"`
		Timestamp int64  `json:"timestamp"`
		FromMe    bool   `json:"fromMe"`
		PushName  string `json:"pushName"`
		// Only ever set for a group message — the actual sending member,
		// distinct from PushName above (which for a group is the group's
		// own subject, not any individual member's name).
		ParticipantJID  string `json:"participantJid"`
		ParticipantName string `json:"participantName"`
		// Set only when sessions.js downloaded+uploaded an attachment (see
		// waWebMedia below) for an image/video/audio(voice note)/document/
		// sticker message — a bare text message leaves these empty.
		AttachmentURL  string `json:"attachmentUrl"`
		AttachmentType string `json:"attachmentType"`
		AttachmentMime string `json:"attachmentMime"`
		AttachmentName string `json:"attachmentName"`
		// Set only for a shared-location message — WhatsApp has no
		// attachment concept for this (just coordinates/name/address on the
		// message itself), so unlike every other media type it folds into
		// Text as a readable string, same as LINE's LocationText.
		Latitude        float64 `json:"latitude"`
		Longitude       float64 `json:"longitude"`
		LocationName    string  `json:"locationName"`
		LocationAddress string  `json:"locationAddress"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	studioID, err := uuid.Parse(p.StudioID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studioId")
		return
	}
	sentAt := time.Now().UTC()
	if p.Timestamp > 0 {
		sentAt = time.Unix(p.Timestamp, 0).UTC()
	}
	text := p.Text
	if p.Latitude != 0 || p.Longitude != 0 {
		text = waLocationText(p.LocationName, p.LocationAddress, p.Latitude, p.Longitude)
	}
	var atts []Attachment
	if p.AttachmentURL != "" {
		atts = append(atts, Attachment{Type: p.AttachmentType, URL: p.AttachmentURL, Mime: p.AttachmentMime, Name: p.AttachmentName})
	}
	if err := h.svc.HandleInboundWAWeb(r.Context(), studioID, p.From, text, p.MessageID, p.FromMe, sentAt, p.PushName, p.ParticipantJID, p.ParticipantName, atts); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// waLocationText renders a shared location as readable text with a tappable
// Google Maps link — same pattern as channels.LineMessage.LocationText.
func waLocationText(name, address string, lat, lng float64) string {
	label := name
	if label == "" {
		label = "Shared location"
	}
	text := "📍 " + label
	if address != "" {
		text += "\n" + address
	}
	text += fmt.Sprintf("\nhttps://www.google.com/maps?q=%f,%f", lat, lng)
	return text
}

// waWebMedia godoc
//
//	@Summary		Upload a downloaded WhatsApp Web media attachment
//	@Description	Receives the raw bytes of an inbound image/video/audio(voice note)/document/sticker, downloaded by the wa-web Node service via Baileys (the only side that can reach it), and saves it under ./uploads — mirrors tg-web's /internal/tg-web/media. Internal-only (Docker-network only, not exposed via nginx).
//	@Tags			Messaging - Internal
//	@Accept			multipart/form-data
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/media [post]
func (h *Handler) waWebMedia(w http.ResponseWriter, r *http.Request) {
	const maxSize = 20 << 20 // 20 MB, matches uploadMedia's limit
	r.Body = http.MaxBytesReader(w, r.Body, maxSize)
	if err := r.ParseMultipartForm(maxSize); err != nil { // #nosec G120 -- r.Body is wrapped with http.MaxBytesReader just above, which already caps total body size; this rule can't see that
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "file too large or bad multipart form")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "missing file field")
		return
	}
	defer file.Close()

	ext := filepath.Ext(header.Filename)
	if ext == "" {
		if exts, _ := mime.ExtensionsByType(r.FormValue("mimeType")); len(exts) > 0 {
			ext = exts[0]
		}
	}
	if ext == "" {
		ext = ".bin"
	}
	ext = sanitizeUploadExt(ext)

	if err := os.MkdirAll("uploads", 0o750); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not create uploads directory")
		return
	}
	filename := "whatsapp-" + uuid.New().String() + ext
	dst, err := os.Create(filepath.Join("uploads", filename)) // #nosec G304 G703 -- filename is "whatsapp-" + a fresh uuid + sanitizeUploadExt(ext), which strips "/", "\\" and ".."
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not save file")
		return
	}
	defer dst.Close()
	if _, err := io.Copy(dst, file); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not write file")
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]string{"url": "/uploads/" + filename, "name": filename})
}

// waWebMessageStatus godoc
//
//	@Summary		Record a WhatsApp Web delivery/read ack
//	@Description	Called by the wa-web Node service on a Baileys messages.update ack (delivered/read/failed) for a message we sent — mirrors Service.HandleStatus for the Meta Cloud API channel so the Inbox's tick icons work for WA-Web too. Internal-only (Docker-network only, not exposed via nginx).
//	@Tags			Messaging - Internal
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid body or studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/message-status [post]
func (h *Handler) waWebMessageStatus(w http.ResponseWriter, r *http.Request) {
	var p struct {
		StudioID  string `json:"studioId"`
		MessageID string `json:"messageId"`
		Status    string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	studioID, err := uuid.Parse(p.StudioID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studioId")
		return
	}
	if err := h.svc.HandleWAWebStatus(r.Context(), studioID, p.MessageID, p.Status); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// waWebContactName godoc
//
//	@Summary		Record a WhatsApp Web contact's display name
//	@Description	Called by the wa-web Node service to record a display name for a WhatsApp contact that has no message history to carry it in via waWebBackfill (a saved contact with no chat yet, or a chat whose only messages were skipped as non-text) — see sessions.js's messaging-history.set handler and Service.HandleWAWebContactName. Internal-only (Docker-network only, not exposed via nginx) — no session/API-key auth, authenticated via the shared `x-internal-key` header instead.
//	@Tags			Messaging - Internal
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid body or studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/contact-name [post]
func (h *Handler) waWebContactName(w http.ResponseWriter, r *http.Request) {
	var p struct {
		StudioID    string `json:"studioId"`
		JID         string `json:"jid"`
		DisplayName string `json:"displayName"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	studioID, err := uuid.Parse(p.StudioID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studioId")
		return
	}
	if err := h.svc.HandleWAWebContactName(r.Context(), studioID, p.JID, p.DisplayName); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// waWebBackfill godoc
//
//	@Summary		Import a batch of WhatsApp Web backfill messages
//	@Description	Receives a batch of historical messages for one chat, imported by the wa-web Node service after a QR-linked session connects. Called repeatedly, once per chat (or in chat-sized pages), not all-at-once; media/empty messages are skipped (text-only for now). Internal-only (Docker-network only, not exposed via nginx) — no session/API-key auth, authenticated via the shared `x-internal-key` header instead.
//	@Tags			Messaging - Internal
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid body or studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/backfill [post]
func (h *Handler) waWebBackfill(w http.ResponseWriter, r *http.Request) {
	var p struct {
		StudioID    string `json:"studioId"`
		DisplayName string `json:"displayName"`
		Messages    []struct {
			From      string `json:"from"`
			Text      string `json:"text"`
			MessageID string `json:"messageId"`
			Timestamp int64  `json:"timestamp"`
			FromMe    bool   `json:"fromMe"`
		} `json:"messages"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	studioID, err := uuid.Parse(p.StudioID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studioId")
		return
	}
	msgs := make([]BackfillMessage, 0, len(p.Messages))
	for _, m := range p.Messages {
		if m.Text == "" {
			continue // skip media/empty messages — text-only for now
		}
		msgs = append(msgs, BackfillMessage{
			From:      m.From,
			Text:      m.Text,
			MessageID: m.MessageID,
			Timestamp: m.Timestamp,
			FromMe:    m.FromMe,
		})
	}
	imported, err := h.svc.HandleInboundWAWebBackfill(r.Context(), studioID, msgs, p.DisplayName)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "imported": imported})
}

// waWebBackfillRunning godoc
//
//	@Summary		Mark WhatsApp Web backfill as running
//	@Description	Lets the wa-web Node service mark history import as started the moment a session connects — Baileys pushes chat history automatically post-pairing, so import can begin without an admin ever clicking the "Import chat history" button. Without this, the admin UI would sit on "none" (no button pressed yet) while an import is silently already underway in the background. Internal-only (Docker-network only, not exposed via nginx) — no session/API-key auth, authenticated via the shared `x-internal-key` header instead.
//	@Tags			Messaging - Internal
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid body or studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/backfill-running [post]
func (h *Handler) waWebBackfillRunning(w http.ResponseWriter, r *http.Request) {
	var p struct {
		StudioID string `json:"studioId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	studioID, err := uuid.Parse(p.StudioID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studioId")
		return
	}
	if err := h.svc.repo.SetWAWebBackfillStatus(r.Context(), studioID, "running", 0); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// waWebBackfillProgress godoc
//
//	@Summary		Report WhatsApp Web backfill progress
//	@Description	Lets the wa-web Node service report a running count of messages buffered so far while a deep-history sync is still in progress — a full sync can take several minutes across many rounds of fetching, during which backfill_message_count otherwise sits at 0 with no feedback until the very end. Status stays "running"; only the count updates. Internal-only (Docker-network only, not exposed via nginx) — no session/API-key auth, authenticated via the shared `x-internal-key` header instead.
//	@Tags			Messaging - Internal
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid body or studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/backfill-progress [post]
func (h *Handler) waWebBackfillProgress(w http.ResponseWriter, r *http.Request) {
	var p struct {
		StudioID     string `json:"studioId"`
		MessageCount int    `json:"messageCount"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	studioID, err := uuid.Parse(p.StudioID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studioId")
		return
	}
	if err := h.svc.repo.SetWAWebBackfillStatus(r.Context(), studioID, "running", p.MessageCount); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// waWebBackfillDone godoc
//
//	@Summary		Mark WhatsApp Web backfill as finished
//	@Description	Lets the wa-web Node service report that it has finished walking every chat, so the admin UI can stop showing "running". On genuine success (not failed), publishes an EvtWAWebBackfillDone event to kick off post-backfill AI summarization of imported conversations. Internal-only (Docker-network only, not exposed via nginx) — no session/API-key auth, authenticated via the shared `x-internal-key` header instead.
//	@Tags			Messaging - Internal
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid body or studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/backfill-done [post]
func (h *Handler) waWebBackfillDone(w http.ResponseWriter, r *http.Request) {
	var p struct {
		StudioID     string `json:"studioId"`
		MessageCount int    `json:"messageCount"`
		Failed       bool   `json:"failed"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	studioID, err := uuid.Parse(p.StudioID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studioId")
		return
	}
	status := "done"
	if p.Failed {
		status = "failed"
	}
	if err := h.svc.repo.SetWAWebBackfillStatus(r.Context(), studioID, status, p.MessageCount); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}

	// Kick off post-backfill AI summarization of imported conversations, but
	// only on a genuine success — a failed/partial import shouldn't spend LLM
	// calls summarizing incomplete history.
	if status == "done" {
		if channel, err := h.svc.repo.GetActiveChannelByKind(r.Context(), studioID, KindWhatsAppWeb); err == nil && channel != nil {
			h.bus.Publish(r.Context(), Event{
				Kind:             EvtWAWebBackfillDone,
				StudioID:         studioID,
				ChannelAccountID: &channel.ID,
			})
		}
	}

	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// waWebStudios godoc
//
//	@Summary		List studios with a WhatsApp Web channel
//	@Description	Feeds the wa-web Node service's startup rehydration: returns the studio IDs that have a WhatsApp Web channel, so their Baileys sessions can be reconnected on boot (the real auth state lives on a Docker volume, not in this response). Internal-only (Docker-network only, not exposed via nginx) — no session/API-key auth, authenticated via the shared `x-internal-key` header instead.
//	@Tags			Messaging - Internal
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/internal/wa-web/studios [get]
func (h *Handler) waWebStudios(w http.ResponseWriter, r *http.Request) {
	ids, err := h.svc.repo.ListWAWebStudioIDs(r.Context())
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	studioIds := make([]string, len(ids))
	for i, id := range ids {
		studioIds[i] = id.String()
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"studioIds": studioIds})
}

// waWebSender implements channels.Sender by calling the wa-web Node service.
type waWebSender struct {
	studioID uuid.UUID
	// jobID is this outbound job's own ID, reused unchanged across every
	// retry of the same job. Passed to wa-web as an idempotency key so a
	// retry triggered by a lost/timed-out HTTP response (the real send
	// already succeeded, we just never heard back) returns the original
	// result instead of sending the message to the customer a second time.
	// See SessionManager.sendMessage's idempotency cache on the wa-web side.
	jobID int64
}

func (s *waWebSender) SendText(ctx context.Context, _, _, recipient, _, body string, attachments []channels.Attachment) (*channels.SendResult, error) {
	baseURL := waWebServiceURL()
	sendURL := fmt.Sprintf("%s/sessions/%s/send", baseURL, s.studioID)

	type sendPayload struct {
		To             string `json:"to"`
		Text           string `json:"text,omitempty"`
		MediaURL       string `json:"mediaUrl,omitempty"`
		MediaType      string `json:"mediaType,omitempty"`
		Caption        string `json:"caption,omitempty"`
		IdempotencyKey string `json:"idempotencyKey,omitempty"`
	}

	// doSend returns the WhatsApp message ID wa-web assigned to the send.
	// Capturing this matters beyond bookkeeping: when this same message is
	// later echoed back to us as a `fromMe` event on the live socket (see
	// SessionManager's messages.upsert handler), the Go side needs a real ID
	// to dedupe against — otherwise a message we sent through the platform
	// would get inserted a second time as if it were typed directly on the
	// phone.
	doSend := func(p sendPayload) (string, error) {
		data, _ := json.Marshal(p)
		resp, err := doInternalPostWithRetry(ctx, sendURL, data, map[string]string{
			"Content-Type":   "application/json",
			"x-internal-key": waWebInternalKey(),
		})
		if err != nil {
			return "", err
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		if resp.StatusCode >= 300 {
			return "", fmt.Errorf("wa-web send failed %d: %s", resp.StatusCode, body)
		}
		var parsed struct {
			MessageID string `json:"messageId"`
		}
		_ = json.Unmarshal(body, &parsed)
		return parsed.MessageID, nil
	}

	// Each attachment (or the lone text message) gets its own idempotency
	// key, suffixed by index, so a multi-attachment job doesn't dedupe its
	// second photo against its first.
	idemKey := func(i int) string {
		if s.jobID == 0 {
			return "" // no key configured for this sender → idempotency disabled
		}
		return fmt.Sprintf("%d:%d", s.jobID, i)
	}

	// Send text message (unless there are attachments — in that case text becomes caption on first media)
	if len(attachments) == 0 {
		id, err := doSend(sendPayload{To: recipient, Text: body, IdempotencyKey: idemKey(0)})
		return &channels.SendResult{ExternalID: id}, err
	}

	// Send each attachment; first one carries the caption (body text). The
	// external ID we report back is the first attachment's message —
	// InsertMessage only records one row per outbound job either way.
	var firstID string
	for i, att := range attachments {
		caption := ""
		if i == 0 {
			caption = body
		}
		id, err := doSend(sendPayload{
			To:             recipient,
			MediaURL:       att.URL,
			MediaType:      string(att.Type),
			Caption:        caption,
			IdempotencyKey: idemKey(i),
		})
		if err != nil {
			return nil, err
		}
		if i == 0 {
			firstID = id
		}
	}
	return &channels.SendResult{ExternalID: firstID}, nil
}

// waWebDeleteMessage requests a real WhatsApp "delete for everyone" via the
// wa-web Node service — see SessionManager.deleteMessage's doc comment
// (apps/wa-web/src/sessions.js) for the real protocol constraints: own
// outbound messages only, within whatever time window WhatsApp's own
// servers currently enforce, nothing this call controls. Mirrors
// waWebSender.SendText's HTTP call shape above, just a different endpoint.
func waWebDeleteMessage(ctx context.Context, studioID uuid.UUID, to, messageID string) error {
	baseURL := waWebServiceURL()
	deleteURL := fmt.Sprintf("%s/sessions/%s/delete-message", baseURL, studioID)

	data, _ := json.Marshal(struct {
		To        string `json:"to"`
		MessageID string `json:"messageId"`
	}{To: to, MessageID: messageID})

	resp, err := doInternalPostWithRetry(ctx, deleteURL, data, map[string]string{
		"Content-Type":   "application/json",
		"x-internal-key": waWebInternalKey(),
	})
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		return fmt.Errorf("wa-web delete-message failed %d: %s", resp.StatusCode, body)
	}
	return nil
}
