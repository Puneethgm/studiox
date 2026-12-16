// Command glofox-import-dryrun shows what the Glofox members/leads import
// WOULD do for one studio, without writing anything: it reads the studio's
// Glofox connection, fetches its members and leads, matches them against the
// studio's current leads, and prints counts only (never any person's data).
//
// Read-only twice over: the importer's DryRun never writes, and this tool also
// opens its database session with default_transaction_read_only=on, so any
// accidental write would be refused by Postgres itself.
//
// Usage: cd apps/api && go run ./cmd/glofox-import-dryrun <studioId> [ambiguous.csv]
//
// With a second argument it also writes the people the import would skip as
// ambiguous (with the existing leads they collide with) to that CSV, mode 0600,
// so a human can review them. That file holds personal data; it is never
// printed or logged.
package main

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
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
		fail("usage: glofox-import-dryrun <studioId>")
	}
	studioID, err := uuid.Parse(os.Args[1])
	if err != nil {
		fail("invalid studio id: %v", err)
	}
	cfg, err := config.Load()
	if err != nil {
		fail("config: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()

	pcfg, err := pgxpool.ParseConfig(cfg.DB.DSN())
	if err != nil {
		fail("db config: %v", err)
	}
	pcfg.ConnConfig.RuntimeParams["default_transaction_read_only"] = "on"
	// Same connection mode as the API (PgBouncer, simple protocol), so what this verifies is what runs live.
	pcfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	pool, err := pgxpool.NewWithConfig(ctx, pcfg)
	if err != nil {
		fail("db connect: %v", err)
	}
	defer pool.Close()

	// Prove the session really is read-only before doing anything else.
	if _, werr := pool.Exec(ctx, `CREATE TEMP TABLE zz_must_fail (x int)`); werr == nil {
		fail("database session is NOT read-only — refusing to continue")
	}

	cipher, err := secrets.New(cfg.TokenEncryptionKey)
	if err != nil {
		fail("cipher: %v", err)
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelWarn}))
	imp := importer.New(crm.NewRepo(pool, cipher), leads.NewRepo(pool, pool), pool, log)

	if len(os.Args) > 2 {
		imp.CollectDetails = true
	}
	if len(os.Args) > 2 && os.Args[2] == "review" {
		cases, rerr := imp.Review(ctx, studioID)
		kinds := map[string]int{}
		hideable := 0
		for _, c := range cases {
			kinds[c.Kind]++
			for _, l := range c.Candidates {
				if l.CanHide {
					hideable++
				}
			}
		}
		out := map[string]any{"review_cases": len(cases), "by_kind": kinds, "candidate_leads_that_could_be_hidden": hideable}
		if rerr != nil {
			out["error"] = rerr.Error()
		}
		b, _ := json.MarshalIndent(out, "", "  ")
		fmt.Println(string(b))
		return
	}
	var name string
	var total, withGID, withEmail, withPhone int
	_ = pool.QueryRow(ctx, `SELECT name FROM studios WHERE id = $1`, studioID).Scan(&name)
	_ = pool.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE glofox_member_id <> ''), count(*) FILTER (WHERE email <> ''), count(*) FILTER (WHERE phone <> '') FROM leads WHERE studio_id = $1`, studioID).Scan(&total, &withGID, &withEmail, &withPhone)

	res, err := imp.DryRun(ctx, studioID)
	out := map[string]any{
		"studio":                  name,
		"mode":                    "DRY RUN — nothing was written",
		"leads_in_platform_now":   total,
		"of_which_with_glofox_id": withGID,
		"of_which_with_email":     withEmail,
		"of_which_with_phone":     withPhone,
		"result":                  res,
	}
	if err != nil {
		out["error"] = err.Error()
	}
	if len(os.Args) > 2 && err == nil {
		if werr := writeAmbiguousCSV(os.Args[2], res.AmbiguousCases); werr != nil {
			fail("write csv: %v", werr)
		}
		out["ambiguous_review_file_rows"] = countRows(res.AmbiguousCases)
	}
	b, _ := json.MarshalIndent(out, "", "  ")
	fmt.Println(string(b))
	if err != nil {
		os.Exit(2)
	}
}

func countRows(cs []importer.AmbiguousCase) int {
	n := 0
	for _, c := range cs {
		n += len(c.Candidates)
	}
	return n
}

// writeAmbiguousCSV writes one row per (ambiguous Glofox person, colliding
// lead), grouped by a case number, so each case reads as a small block.
func writeAmbiguousCSV(path string, cases []importer.AmbiguousCase) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	w := csv.NewWriter(f)
	_ = w.Write([]string{"case", "collided_on", "glofox_id", "glofox_first_name", "glofox_last_name", "glofox_email", "glofox_phone",
		"glofox_lead_status", "glofox_active", "glofox_membership", "platform_lead_id", "platform_first_name", "platform_email", "platform_phone", "platform_status"})
	for i, c := range cases {
		for _, l := range c.Candidates {
			_ = w.Write([]string{fmt.Sprint(i + 1), c.Reason, c.Person.ID, c.Person.FirstName, c.Person.LastName, c.Person.Email, c.Person.Phone,
				c.Person.LeadStatus, fmt.Sprint(c.Person.Active), c.Person.MembershipName,
				l.ID.String(), l.FirstName, l.Email, l.Phone, string(l.Status)})
		}
	}
	w.Flush()
	return w.Error()
}
