// Command glofox-import-backfill-dates corrects the created_at of leads the Glofox
// importer created BEFORE it dated them by Glofox's join date: it moves each such
// lead's created_at back to when that person joined Glofox. Only source "glofox"
// leads are touched, only ever earlier.
//
// Default is a DRY RUN on a read-only database session (changes nothing, prints
// how many leads would move). Add --apply to actually update.
//
// With the extra argument `phones` it instead puts the phone numbers of Glofox-imported
// leads into international form (+65…), same dry-run/--apply rule.
//
// Usage: cd apps/api && go run ./cmd/glofox-import-backfill-dates <studioId> [--apply] [phones]
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/projectx/api/internal/integrations/crm"
	"github.com/projectx/api/internal/integrations/glofox/importer"
	"github.com/projectx/api/internal/leads"
	"github.com/projectx/api/internal/platform/config"
	"github.com/projectx/api/internal/platform/secrets"
)

func fail(msg string, args ...any) {
	fmt.Fprintf(os.Stderr, msg+"\n", args...)
	os.Exit(1)
}

func main() {
	if len(os.Args) < 2 {
		fail("usage: glofox-import-backfill-dates <studioId> [--apply]")
	}
	studioID, err := uuid.Parse(os.Args[1])
	if err != nil {
		fail("invalid studio id: %v", err)
	}
	apply, phones := false, false
	for _, a := range os.Args[2:] {
		switch a {
		case "--apply":
			apply = true
		case "phones":
			phones = true
		}
	}

	cfg, err := config.Load()
	if err != nil {
		fail("config: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()

	pcfg, err := pgxpool.ParseConfig(cfg.DB.DSN())
	if err != nil {
		fail("db config: %v", err)
	}
	if !apply {
		pcfg.ConnConfig.RuntimeParams["default_transaction_read_only"] = "on"
	}
	pool, err := pgxpool.NewWithConfig(ctx, pcfg)
	if err != nil {
		fail("db connect: %v", err)
	}
	defer pool.Close()
	if !apply {
		if _, werr := pool.Exec(ctx, `CREATE TEMP TABLE zz_must_fail (x int)`); werr == nil {
			fail("database session is NOT read-only in dry-run mode — refusing to continue")
		}
	}

	cipher, err := secrets.New(cfg.TokenEncryptionKey)
	if err != nil {
		fail("cipher: %v", err)
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelWarn}))
	imp := importer.New(crm.NewRepo(pool, cipher), leads.NewRepo(pool, pool), pool, log)

	var name string
	_ = pool.QueryRow(ctx, `SELECT name FROM studios WHERE id = $1`, studioID).Scan(&name)
	var before int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE studio_id=$1 AND source='glofox' AND created_at::date = CURRENT_DATE`, studioID).Scan(&before)

	var res any
	if phones {
		res, err = imp.BackfillPhones(ctx, studioID, apply)
	} else {
		res, err = imp.BackfillCreatedDates(ctx, studioID, apply)
	}
	var after int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE studio_id=$1 AND source='glofox' AND created_at::date = CURRENT_DATE`, studioID).Scan(&after)

	mode := "DRY RUN — nothing was changed"
	if apply {
		mode = "APPLIED"
	}
	out := map[string]any{
		"studio": name, "mode": mode, "result": res,
		"glofox_leads_dated_today_before": before, "glofox_leads_dated_today_after": after,
	}
	if err != nil {
		out["error"] = err.Error()
	}
	b, _ := json.MarshalIndent(out, "", "  ")
	fmt.Println(string(b))
	if err != nil {
		os.Exit(2)
	}
}
