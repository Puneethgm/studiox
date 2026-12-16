package importer

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/projectx/api/internal/platform/leaderlock"
)

const (
	pollInterval = 15 * time.Minute
	// startupDelay keeps the first full import from competing with everything
	// else the API does while it boots.
	startupDelay = time.Minute
)

// Worker runs the import for every studio with an active Glofox connection,
// one studio at a time, every 15 minutes. Only the elected API instance runs it.
type Worker struct {
	s       *Syncer
	log     *slog.Logger
	elector *leaderlock.Elector
}

func NewWorker(s *Syncer, log *slog.Logger, elector *leaderlock.Elector) *Worker {
	return &Worker{s: s, log: log, elector: elector}
}

func (w *Worker) Run(ctx context.Context) {
	w.log.Info("Glofox | Import worker started", "component", "glofox_import", "poll_interval", pollInterval)
	select {
	case <-ctx.Done():
		return
	case <-time.After(startupDelay):
	}
	w.tick(ctx)
	t := time.NewTicker(pollInterval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			w.tick(ctx)
		}
	}
}

func (w *Worker) tick(ctx context.Context) {
	if w.elector != nil && !w.elector.Elected(ctx, "glofox_import") {
		return
	}
	p, err := w.s.crm.GetProviderByName(ctx, "Glofox")
	if err != nil {
		w.log.Warn("Glofox | Import worker — provider not found, skipping cycle", "component", "glofox_import", "error", err.Error())
		return
	}
	conns, err := w.s.crm.ListActiveConnectionsByProvider(ctx, p.ID)
	if err != nil {
		w.log.Warn("Glofox | Import worker — could not list connections", "component", "glofox_import", "error", err.Error())
		return
	}
	for _, c := range conns {
		if ctx.Err() != nil {
			return
		}
		sctx, cancel := context.WithTimeout(ctx, 20*time.Minute)
		_, err := w.s.SyncStudio(sctx, c.StudioID)
		cancel()
		// A studio waiting for a new login code, or already being imported by
		// a click, is expected — not worth a warning every 15 minutes.
		if err != nil && !errors.Is(err, ErrNeedsAttention) && !errors.Is(err, ErrAlreadyRunning) && !errors.Is(err, ErrNotConnected) {
			w.log.Warn("Glofox | Import failed for studio", "component", "glofox_import", "studio_id", c.StudioID, "error", err.Error())
		}
	}
}
