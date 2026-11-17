package messaging

import (
	"context"
	"log/slog"
	"time"

	"github.com/projectx/api/internal/platform/leaderlock"
)

// coldScanInterval is how often the scanner re-derives every studio's Cold
// Leads set. Not per-studio configurable (unlike the day thresholds it
// applies) — this is an operational cadence, not a business setting, so it
// lives in code like workerPollInterval does.
const coldScanInterval = 2 * time.Hour

// ColdLeadScanner periodically recomputes which conversations qualify as
// "cold" (see RecomputeColdLeads) for every studio and persists the result
// onto conversations.cold_reason, so ListColdLeads can just read a column
// instead of recomputing live on every Pipeline load. Re-engage and the
// Pipeline's cold-column drag-and-drop clear a single conversation's flag
// immediately (see ClearColdStatus) rather than waiting for the next tick.
type ColdLeadScanner struct {
	repo    *Repo
	log     *slog.Logger
	elector *leaderlock.Elector
}

func NewColdLeadScanner(repo *Repo, log *slog.Logger, elector *leaderlock.Elector) *ColdLeadScanner {
	return &ColdLeadScanner{repo: repo, log: log, elector: elector}
}

// leaderElectedTick runs tick only if this instance currently holds (or
// just acquired) this worker's leader lock — multi-instance-high-
// availability task 1.2. Running N API instances would otherwise mean N
// copies of this scan firing concurrently.
func (s *ColdLeadScanner) leaderElectedTick(ctx context.Context) {
	if s.elector.Elected(ctx, "cold_lead_scanner") {
		s.tick(ctx)
	}
}

func (s *ColdLeadScanner) Run(ctx context.Context) {
	s.log.Info("cold lead scanner started", "interval", coldScanInterval)
	s.leaderElectedTick(ctx)
	t := time.NewTicker(coldScanInterval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			s.log.Info("cold lead scanner stopping")
			return
		case <-t.C:
			s.leaderElectedTick(ctx)
		}
	}
}

func (s *ColdLeadScanner) tick(ctx context.Context) {
	studioIDs, err := s.repo.ListStudioIDs(ctx)
	if err != nil {
		s.log.Error("cold lead scanner: list studios failed", "err", err)
		return
	}
	for _, studioID := range studioIDs {
		neverReplied, stalled, err := s.repo.GetColdLeadThresholds(ctx, studioID)
		if err != nil {
			s.log.Error("cold lead scanner: get thresholds failed", "studio_id", studioID, "err", err)
			continue
		}
		if err := s.repo.RecomputeColdLeads(ctx, studioID, neverReplied, stalled); err != nil {
			s.log.Error("cold lead scanner: recompute failed", "studio_id", studioID, "err", err)
		}
	}
}
