// Command glofox-import-run runs the Glofox members/leads import for ONE studio
// right now — exactly what the "Sync now" button does (importer.SyncStudio, same
// advisory lock, same saved sync state) — without needing the web UI.
//
// This WRITES: it creates and updates leads (never messaged, never pushed back to
// Glofox). Preview first with glofox-import-dryrun.
//
// Usage: cd apps/api && go run ./cmd/glofox-import-run <studioId>
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/google/uuid"

	"github.com/projectx/api/internal/integrations/crm"
	"github.com/projectx/api/internal/integrations/glofox/importer"
	"github.com/projectx/api/internal/leads"
	"github.com/projectx/api/internal/platform/config"
	"github.com/projectx/api/internal/platform/db"
	"github.com/projectx/api/internal/platform/secrets"
)

func fail(msg string, args ...any) {
	fmt.Fprintf(os.Stderr, msg+"\n", args...)
	os.Exit(1)
}

func main() {
	if len(os.Args) < 2 {
		fail("usage: glofox-import-run <studioId>")
	}
	studioID, err := uuid.Parse(os.Args[1])
	if err != nil {
		fail("invalid studio id: %v", err)
	}
	cfg, err := config.Load()
	if err != nil {
		fail("config: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
	defer cancel()
	pool, err := db.Connect(ctx, cfg.DB.DSN())
	if err != nil {
		fail("db connect: %v", err)
	}
	defer pool.Close()
	cipher, err := secrets.New(cfg.TokenEncryptionKey)
	if err != nil {
		fail("cipher: %v", err)
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelWarn}))
	imp := importer.New(crm.NewRepo(pool, cipher), leads.NewRepo(pool, pool), pool, log)

	var name string
	var before int
	_ = pool.QueryRow(ctx, `SELECT name FROM studios WHERE id = $1`, studioID).Scan(&name)
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE studio_id = $1`, studioID).Scan(&before)

	res, err := imp.SyncStudio(ctx, studioID)
	var after int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE studio_id = $1`, studioID).Scan(&after)
	out := map[string]any{"studio": name, "leads_before": before, "leads_after": after, "result": res}
	if err != nil {
		out["error"] = err.Error()
	}
	b, _ := json.MarshalIndent(out, "", "  ")
	fmt.Println(string(b))
	if err != nil {
		os.Exit(2)
	}
}
