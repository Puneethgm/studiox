package messaging

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/projectx/api/internal/messaging/channels"
	"github.com/projectx/api/internal/platform/httpx"
	"github.com/projectx/api/internal/platform/logger"
)

// LineWebhookHandler exposes:
//
//	POST /api/v1/webhooks/line
//
// Unlike Telegram (one URL per bot), LINE uses a single shared webhook URL
// configured manually in the LINE Developers console for every studio's
// channel — the payload's `destination` field (the bot's userId) is what
// routes a given POST to the right channel_accounts row. Authenticity is
// verified via the `X-Line-Signature` header, an HMAC-SHA256 over the raw
// body keyed by that channel's secret (see channels.VerifyLineSignature).
type LineWebhookHandler struct {
	svc *Service
	log *slog.Logger
}

func NewLineWebhookHandler(svc *Service, log *slog.Logger) *LineWebhookHandler {
	return &LineWebhookHandler{svc: svc, log: log}
}

// HandleInbound godoc
//
//	@Summary		Receive inbound LINE webhook events
//	@Description	Receives inbound LINE Messaging API webhook events. Looks up the channel by the payload's `destination` field, then verifies the request's `X-Line-Signature` header (HMAC-SHA256 over the raw body) against the channel's secret before dispatching each event to the messaging service. Always responds 200 for unknown bots, bad signatures, or malformed payloads so LINE doesn't retry. No session/API-key auth — authenticated via the signature header instead.
//	@Tags			Webhooks
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Router			/api/v1/webhooks/line [post]
func (h *LineWebhookHandler) HandleInbound(w http.ResponseWriter, r *http.Request) {
	log := logger.FromCtx(r.Context(), h.log).With("webhook", "line")

	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20)) // 1 MB cap
	if err != nil {
		log.Error("read body", "err", err)
		http.Error(w, "bad body", http.StatusBadRequest)
		return
	}

	var payload channels.LineWebhookBody
	if err := json.Unmarshal(body, &payload); err != nil {
		log.Error("decode line webhook body", "err", err)
		// Malformed body isn't worth a retry either.
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok"})
		return
	}

	if payload.Destination == "" {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok"})
		return
	}

	channel, err := h.svc.repo.GetChannelByExternalID(r.Context(), KindLine, payload.Destination)
	if err != nil || channel == nil {
		log.Warn("line webhook for unknown destination", "destination", payload.Destination)
		// 200 anyway — an unknown/disconnected channel isn't a payload
		// error; no point making LINE retry a bot we've already dropped.
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok"})
		return
	}

	var creds channels.LineCredentials
	if err := json.Unmarshal([]byte(channel.AccessToken), &creds); err != nil {
		log.Error("decode line credentials", "err", err, "channel_id", channel.ID)
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok"})
		return
	}

	if !channels.VerifyLineSignature(r.Header.Get("X-Line-Signature"), body, creds.ChannelSecret) {
		log.Warn("invalid line webhook signature", "channel_id", channel.ID)
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	// Answer LINE right away: processing an event can involve several
	// sequential outbound calls back to LINE itself (a profile lookup, then
	// a media download for an image/video/audio/file message) on top of the
	// DB work, which can run long enough that LINE's own webhook client
	// gives up and drops the connection — that cancels r.Context(), and
	// with it every operation still using it, including the DB insert.
	// Processing on a background context (not tied to this now-already-
	// answered request) avoids that entirely.
	httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok"})

	bgCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	go func() {
		defer cancel()
		for _, evt := range payload.Events {
			if err := h.svc.HandleInboundLineMessage(bgCtx, channel, evt); err != nil {
				log.Error("handle inbound line message", "err", err)
			}
		}
	}()
}
