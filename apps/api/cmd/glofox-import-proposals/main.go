// Command glofox-import-proposals proposes, for every Glofox person the import
// skipped as ambiguous, which existing lead they should be linked to — READ-ONLY
// (read-only database session; it never links or changes anything). Writes a CSV
// (mode 0600, personal data) and prints counts only.
//
// Usage: cd apps/api && go run ./cmd/glofox-import-proposals <studioId> <out.csv>
package main

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"sort"
	"strings"
	"time"
	"unicode"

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

type cand struct {
	id                     uuid.UUID
	name                   string
	first, last, email, ph string
	status, source         string
	created                time.Time
	contactAttempts, convs int
}

var rank = map[string]int{"member": 5, "trial_booked": 4, "contacted": 3, "new": 2, "paused": 1, "dropped": 0}

func main() {
	if len(os.Args) < 3 {
		fail("usage: glofox-import-proposals <studioId> <out.csv>")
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
	pool, err := pgxpool.NewWithConfig(ctx, pcfg)
	if err != nil {
		fail("db connect: %v", err)
	}
	defer pool.Close()
	if _, werr := pool.Exec(ctx, `CREATE TEMP TABLE zz_must_fail (x int)`); werr == nil {
		fail("database session is NOT read-only — refusing to continue")
	}
	cipher, err := secrets.New(cfg.TokenEncryptionKey)
	if err != nil {
		fail("cipher: %v", err)
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelWarn}))
	imp := importer.New(crm.NewRepo(pool, cipher), leads.NewRepo(pool, pool), pool, log)
	imp.CollectDetails = true
	res, err := imp.DryRun(ctx, studioID)
	if err != nil {
		fail("dry run: %v", err)
	}

	f, err := os.OpenFile(os.Args[2], os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		fail("open csv: %v", err)
	}
	defer f.Close()
	w := csv.NewWriter(f)
	_ = w.Write([]string{"case", "proposal", "why", "suggested", "glofox_id", "glofox_name", "glofox_status", "glofox_email", "glofox_phone", "collided_on",
		"lead_id", "lead_name", "lead_status", "lead_source", "lead_dated", "lead_contact_attempts", "lead_conversations", "lead_email", "lead_phone", "duplicate_removal_suggestion"})

	kinds := map[string]int{}
	for i, c := range res.AmbiguousCases {
		ids := make([]uuid.UUID, 0, len(c.Candidates))
		for _, x := range c.Candidates {
			ids = append(ids, x.ID)
		}
		rows, err := pool.Query(ctx, `SELECT l.id, l.name, l.first_name, l.last_name, l.email, l.phone, l.status, l.source, l.created_at, l.contact_attempts,
			(SELECT count(*) FROM conversations v WHERE v.lead_id = l.id) FROM leads l WHERE l.id = ANY($1)`, ids)
		if err != nil {
			fail("candidates: %v", err)
		}
		var cs []cand
		for rows.Next() {
			var x cand
			if err := rows.Scan(&x.id, &x.name, &x.first, &x.last, &x.email, &x.ph, &x.status, &x.source, &x.created, &x.contactAttempts, &x.convs); err != nil {
				fail("scan: %v", err)
			}
			cs = append(cs, x)
		}
		rows.Close()

		// ---- the proposal ----
		// Compare FULL names, not just first names: two people who share an email or
		// phone (parent/child, partners) usually share a first name only by accident,
		// but never a surname + first name.
		gFirst, gLast := letters(c.Person.FirstName), letters(c.Person.LastName)
		gFull := gFirst + gLast
		var strong, medium []cand
		for _, x := range cs {
			xf, xl := letters(x.first), letters(x.last)
			if gFull != "" && (letters(x.name) == gFull || xf+xl == gFull) {
				strong = append(strong, x)
				continue
			}
			if gFirst != "" && xf == gFirst && (gLast == "" || xl == "" || strings.HasPrefix(gLast, xl) || strings.HasPrefix(xl, gLast)) {
				medium = append(medium, x)
			}
		}
		kind, why := "", ""
		var pick *cand
		var group []cand
		order := func(g []cand) []cand {
			sort.Slice(g, func(a, b int) bool {
				ra, rb := rank[g[a].status], rank[g[b].status]
				if ra != rb {
					return ra > rb
				}
				if g[a].convs != g[b].convs {
					return g[a].convs > g[b].convs
				}
				if g[a].contactAttempts != g[b].contactAttempts {
					return g[a].contactAttempts > g[b].contactAttempts
				}
				return g[a].created.Before(g[b].created)
			})
			return g
		}
		switch {
		case len(strong) == 1:
			kind, why, group = "LINK", "exactly one colliding lead has the same full name", strong
		case len(strong) >= 2:
			kind, why, group = "LINK_DUPLICATES", fmt.Sprintf("%d leads have this exact full name (duplicates): proposing the furthest along", len(strong)), order(strong)
		case len(medium) == 1:
			kind, why, group = "LINK_SIMILAR", "one colliding lead has the same first name and a compatible surname (check the spelling)", medium
		case len(medium) >= 2:
			kind, why, group = "LINK_SIMILAR_DUPLICATES", fmt.Sprintf("%d leads have the same first name and a compatible surname: proposing the furthest along", len(medium)), order(medium)
		default:
			kind, why = "DECIDE", "no colliding lead has the same full name (they look like different people sharing an email or phone) — you choose"
		}
		if len(group) > 0 {
			pick = &group[0]
		}
		kinds[kind]++
		for _, x := range cs {
			sug, rm := "", ""
			if pick != nil && x.id == pick.id {
				sug = "YES"
			} else if pick != nil && inGroup(group, x.id) {
				// A duplicate of the proposed lead. Only ever PROPOSE removal when it has no history at all.
				if x.convs == 0 && x.contactAttempts == 0 && (x.status == "new") {
					rm = "safe to remove: never contacted, no messages"
				} else {
					rm = "keep or merge by hand: has history"
				}
			}
			_ = w.Write([]string{fmt.Sprint(i + 1), kind, why, sug, c.Person.ID, strings.TrimSpace(c.Person.FirstName + " " + c.Person.LastName), c.Person.LeadStatus, c.Person.Email, c.Person.Phone, c.Reason,
				x.id.String(), strings.TrimSpace(x.first + " " + x.last), x.status, x.source, x.created.UTC().Format("2006-01-02"), fmt.Sprint(x.contactAttempts), fmt.Sprint(x.convs), x.email, x.ph, rm})
		}
	}
	w.Flush()
	b, _ := json.MarshalIndent(map[string]any{"ambiguous_people": res.SkippedAmbiguous, "proposals": kinds}, "", "  ")
	fmt.Println(string(b))
}

// letters lower-cases and keeps letters only, so "Md. Rasel", "MD RASEL" and "md rasel" compare equal.
func letters(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if r >= 'a' && r <= 'z' || r > 127 && unicode.IsLetter(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func inGroup(g []cand, id uuid.UUID) bool {
	for _, x := range g {
		if x.id == id {
			return true
		}
	}
	return false
}
