// Command glofox-import-report compares a studio's Glofox people with the leads in
// the platform, READ-ONLY (database session set to read-only), and writes a CSV of
// (a) everyone who joined Glofox in the last N days and (b) everyone in Glofox who is
// NOT in the platform by Glofox id — with whether each is imported. The CSV holds
// personal data: it is written mode 0600 and never printed. Counts only go to stdout.
//
// Usage: cd apps/api && go run ./cmd/glofox-import-report <studioId> <days> <out.csv>
package main

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"os"
	"sort"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/projectx/api/internal/integrations/crm"
	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/platform/config"
	"github.com/projectx/api/internal/platform/secrets"
)

func fail(msg string, args ...any) {
	fmt.Fprintf(os.Stderr, msg+"\n", args...)
	os.Exit(1)
}

func main() {
	if len(os.Args) < 4 {
		fail("usage: glofox-import-report <studioId> <days> <out.csv>")
	}
	studioID, err := uuid.Parse(os.Args[1])
	if err != nil {
		fail("invalid studio id: %v", err)
	}
	days, err := strconv.Atoi(os.Args[2])
	if err != nil || days < 1 {
		fail("days must be a positive number")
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
	crmRepo := crm.NewRepo(pool, cipher)
	provider, err := crmRepo.GetProviderByName(ctx, "Glofox")
	if err != nil {
		fail("provider: %v", err)
	}
	conn, err := crmRepo.GetActiveConnection(ctx, studioID, provider.ID)
	if err != nil {
		fail("no active Glofox connection: %v", err)
	}
	creds, err := crmRepo.DecryptCredentials(conn)
	if err != nil {
		fail("credentials: %v", err)
	}
	gf := crmRepo.GlofoxClient(conn, creds)
	if gf == nil {
		fail("connection needs attention (no usable client)")
	}
	members, err := gf.ListMembers(ctx)
	if err != nil {
		fail("members: %v", err)
	}
	gfLeads, err := gf.ListLeads(ctx)
	if err != nil {
		fail("leads: %v", err)
	}
	seen := map[string]bool{}
	var people []glofox.Person
	for _, g := range [][]glofox.Person{members, gfLeads} {
		for _, p := range g {
			if p.ID != "" && !seen[p.ID] {
				seen[p.ID] = true
				people = append(people, p)
			}
		}
	}

	type pl struct {
		id      string
		status  string
		created time.Time
	}
	inPlatform := map[string]pl{}
	rows, err := pool.Query(ctx, `SELECT glofox_member_id, id::text, status, created_at FROM leads WHERE studio_id=$1 AND glofox_member_id <> ''`, studioID)
	if err != nil {
		fail("leads query: %v", err)
	}
	for rows.Next() {
		var gid string
		var x pl
		if err := rows.Scan(&gid, &x.id, &x.status, &x.created); err != nil {
			fail("scan: %v", err)
		}
		inPlatform[gid] = x
	}
	rows.Close()

	cutoff := time.Now().Add(-time.Duration(days) * 24 * time.Hour)
	sort.Slice(people, func(i, j int) bool { return people[i].Created.After(people[j].Created) })

	f, err := os.OpenFile(os.Args[3], os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		fail("open csv: %v", err)
	}
	defer f.Close()
	w := csv.NewWriter(f)
	_ = w.Write([]string{"why_listed", "in_platform", "glofox_id", "first_name", "last_name", "email", "phone", "glofox_status", "glofox_source", "joined_glofox_at", "platform_status", "platform_lead_id", "platform_lead_dated"})

	var recent, recentImported, notInPlatform int
	for _, p := range people {
		x, ok := inPlatform[p.ID]
		isRecent := !p.Created.IsZero() && p.Created.After(cutoff)
		if !isRecent && ok {
			continue
		}
		why := ""
		if isRecent {
			why = fmt.Sprintf("joined in last %d days", days)
			recent++
			if ok {
				recentImported++
			}
		}
		if !ok {
			if why != "" {
				why += " + "
			}
			why += "not in platform"
			notInPlatform++
		}
		yes, ps, pid, pd := "NO", "", "", ""
		if ok {
			yes, ps, pid, pd = "YES", x.status, x.id, x.created.UTC().Format("2006-01-02 15:04")
		}
		joined := ""
		if !p.Created.IsZero() {
			joined = p.Created.UTC().Format("2006-01-02 15:04")
		}
		_ = w.Write([]string{why, yes, p.ID, p.FirstName, p.LastName, p.Email, p.Phone, p.LeadStatus, p.Source, joined, ps, pid, pd})
	}
	w.Flush()
	if err := w.Error(); err != nil {
		fail("csv: %v", err)
	}
	b, _ := json.MarshalIndent(map[string]any{
		"glofox_people": len(people), "of_which_in_platform_by_glofox_id": len(people) - notInPlatform, "glofox_people_NOT_in_platform": notInPlatform,
		fmt.Sprintf("joined_glofox_last_%d_days", days): recent, "of_those_in_platform": recentImported, "of_those_NOT_in_platform": recent - recentImported,
	}, "", "  ")
	fmt.Println(string(b))
}
