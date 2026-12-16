package importer

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/leads"
)

const tag = "zz-import-test.invalid" // every test lead/email carries this so cleanup is exact

func testPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	_ = godotenv.Load("../../../../../../.env")
	if os.Getenv("POSTGRES_PORT") == "" {
		t.Skip("Skipping integration test; no DB env vars found")
	}
	dsn := fmt.Sprintf("postgres://%s:%s@%s:%s/%s?sslmode=disable", os.Getenv("POSTGRES_USER"), os.Getenv("POSTGRES_PASSWORD"),
		os.Getenv("POSTGRES_HOST"), os.Getenv("POSTGRES_PORT"), os.Getenv("POSTGRES_DB"))
	// Same connection mode as production, which goes through PgBouncer: simple protocol
	// (see platform/db.Connect). A bug that only shows in that mode — e.g. sending a
	// []uuid.UUID — is invisible on a default connection, so the tests must use it.
	pool, err := pgxpool.New(context.Background(), dsn+"&default_query_exec_mode=simple_protocol")
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool
}

type seeded struct{ id uuid.UUID }

func seedLead(t *testing.T, pool *pgxpool.Pool, studio, campaign uuid.UUID, first, email, phone, status, gid string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	err := pool.QueryRow(context.Background(), `
		INSERT INTO leads (studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan, source, status, glofox_member_id, notes)
		VALUES ($1,$2,$3,$4,'',$5,$6,'General','test',$7,$8,'keep-my-notes') RETURNING id`,
		studio, campaign, first, first, email, phone, status, gid).Scan(&id)
	if err != nil {
		t.Fatalf("seed lead: %v", err)
	}
	return id
}

func person(id, first, email, phone, leadStatus string, active bool) map[string]any {
	m := map[string]any{"_id": id, "first_name": first, "last_name": "Test", "email": email, "phone": phone,
		"lead_status": leadStatus, "active": active, "created": 1797325014, "birth": "1992-05-17",
		"membership": map[string]any{"type": "payg", "membership_name": "Plan X"}}
	return m
}

func TestSyncStudio_EndToEnd(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	var studio, campaign uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT studio_id, id FROM campaigns WHERE active ORDER BY created_at LIMIT 1`).Scan(&studio, &campaign); err != nil {
		t.Skip("no active campaign in the DB to attach leads to")
	}
	t.Cleanup(func() {
		c := context.Background()
		_, _ = pool.Exec(c, `DELETE FROM leads WHERE studio_id = $1 AND (email LIKE '%@`+tag+`' OR glofox_member_id LIKE 'zz-test-%')`, studio)
		_, _ = pool.Exec(c, `DELETE FROM glofox_sync_state WHERE studio_id = $1`, studio)
	})

	em := func(n string) string { return n + "@" + tag }
	// ---- leads already in the platform ----
	aliceID := seedLead(t, pool, studio, campaign, "Alice", em("alice"), "", "contacted", "")           // matches by email → becomes member
	bobID := seedLead(t, pool, studio, campaign, "Bob", em("bob"), "+65 9555 0101", "new", "")          // matches by phone (other format) → stays new
	_ = seedLead(t, pool, studio, campaign, "Dan", em("dan1"), "+65 9555 0202", "new", "")              // two Dans share a phone →
	_ = seedLead(t, pool, studio, campaign, "Dan", em("dan2"), "9555 0202", "new", "")                  //   ambiguous, must be skipped
	eveID := seedLead(t, pool, studio, campaign, "Eve", em("eve"), "", "member", "zz-test-eve")         // matches by id; Glofox says lapsed → dropped
	fredID := seedLead(t, pool, studio, campaign, "Fred", em("fred"), "", "trial_booked", "")           // Glofox prospect → never downgraded
	parentID := seedLead(t, pool, studio, campaign, "Parent", em("family"), "+65 9555 0303", "new", "") // the parent …

	people := []map[string]any{
		person("zz-test-alice", "Alice", em("alice"), "", "MEMBER", true),
		person("zz-test-bob", "Bob", "", "95550101", "TRIAL", true),
		person("zz-test-dan", "Dan", "", "95550202", "LEAD", true), // ambiguous
		person("zz-test-eve", "Eve", em("eve"), "", "MEMBER", false),
		person("zz-test-fred", "Fred", em("fred"), "", "LEAD", true),
		person("zz-test-parent", "Parent", em("family"), "", "MEMBER", true),
		person("zz-test-kid", "Kid", em("family"), "95550303", "TRIAL", true), // … and the child sharing email + phone → must be a NEW lead
		person("zz-test-newtrial", "Gina", em("gina"), "", "TRIAL", true),
		person("zz-test-lapsed", "Hank", "", "+65 9555 0404", "MEMBER", false), // phone only, inactive → created as dropped
		person("zz-test-nocontact", "Ivy", "", "", "LEAD", true),               // unreachable → skipped
	}
	leadsOnly := []map[string]any{
		person("zz-test-fromleads", "Jo", em("jo"), "", "LEAD", true),
		person("zz-test-newtrial", "Gina", em("gina"), "", "LEAD", true), // also in members → must be created once, as the members record
	}
	for _, p := range leadsOnly {
		delete(p, "active")
		delete(p, "membership")
	}

	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/2.0/members":
			_ = json.NewEncoder(w).Encode(map[string]any{"has_more": false, "data": people})
		case "/2.1/branches/br1/leads":
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": leadsOnly})
		default:
			t.Errorf("unexpected Glofox call %s", r.URL.Path)
		}
	}))
	defer stub.Close()

	s := New(nil, leads.NewRepo(pool, pool), pool, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s.testClient = glofox.NewWithBaseURL("k", "t", "br1", stub.URL)

	_, _ = pool.Exec(ctx, `UPDATE leads SET tags = ARRAY['vip','glofox:lead'] WHERE id=$1`, aliceID)
	// ---- DRY RUN first: must write nothing at all ----
	snapshot := func() string {
		var n int
		var gids string
		_ = pool.QueryRow(ctx, `SELECT count(*), coalesce(string_agg(id::text||':'||status||':'||glofox_member_id, ',' ORDER BY id::text),'') FROM leads WHERE studio_id=$1 AND (email LIKE '%@`+tag+`' OR glofox_member_id LIKE 'zz-test-%')`, studio).Scan(&n, &gids)
		return fmt.Sprintf("%d|%s", n, gids)
	}
	before := snapshot()
	dry, err := s.DryRun(ctx, studio)
	if err != nil {
		t.Fatalf("DryRun: %v", err)
	}
	t.Logf("dry run: %+v", dry)
	if snapshot() != before {
		t.Fatal("a dry run changed leads — it must write nothing")
	}
	if st, _ := s.GetState(ctx, studio); st.LastStatus != "" {
		t.Fatalf("a dry run must not record sync state, got %+v", st)
	}

	res, err := s.SyncStudio(ctx, studio)
	if err != nil {
		t.Fatalf("SyncStudio: %v", err)
	}
	t.Logf("run 1: %+v", res)
	// Ambiguous details are opt-in (they are personal data): absent by default …
	if len(dry.AmbiguousCases) != 0 {
		t.Fatal("ambiguous details must not be collected unless asked for")
	}
	s.CollectDetails = true
	withDetails, err := s.DryRun(ctx, studio)
	s.CollectDetails = false
	if err != nil {
		t.Fatal(err)
	}
	// … and when asked for, they name the person and BOTH colliding leads.
	if len(withDetails.AmbiguousCases) != 1 {
		t.Fatalf("want 1 ambiguous case (the two Dans sharing a phone), got %d", len(withDetails.AmbiguousCases))
	}
	if c := withDetails.AmbiguousCases[0]; c.Reason != "phone" || len(c.Candidates) != 2 || c.Person.ID != "zz-test-dan" {
		t.Fatalf("ambiguous case wrong: %+v", c)
	}
	// The dry run must have predicted the real run exactly.
	if dry.Created != res.Created || dry.Updated != res.Updated || dry.Unchanged != res.Unchanged ||
		dry.SkippedAmbiguous != res.SkippedAmbiguous || dry.SkippedNoContact != res.SkippedNoContact {
		t.Fatalf("dry run %+v did not predict the real run %+v", dry, res)
	}
	if dry.MatchedBy["email"] != 3 || dry.MatchedBy["phone"] != 1 || dry.MatchedBy["glofox_id"] != 1 {
		t.Errorf("match breakdown wrong: %v", dry.MatchedBy)
	}
	if dry.StatusChanges["member"] != 2 || dry.StatusChanges["dropped"] != 1 || dry.StatusChanges["trial_booked"] != 1 {
		t.Errorf("status-change breakdown wrong: %v", dry.StatusChanges)
	}
	if dry.CreatedByStatus["trial_booked"] != 2 || dry.CreatedByStatus["dropped"] != 1 || dry.CreatedByStatus["new"] != 1 {
		t.Errorf("created-by-status breakdown wrong: %v", dry.CreatedByStatus)
	}

	// matched leads: Alice, Bob, Eve, Fred, Parent = 5 updates; Dan = ambiguous
	if res.Updated != 5 || res.SkippedAmbiguous != 1 || res.SkippedNoContact != 1 {
		t.Fatalf("updated=%d ambiguous=%d noContact=%d, want 5 / 1 / 1", res.Updated, res.SkippedAmbiguous, res.SkippedNoContact)
	}
	// created: Kid, Gina, Hank, Jo = 4
	if res.Created != 4 || res.Failed != 0 {
		t.Fatalf("created=%d failed=%d, want 4 / 0", res.Created, res.Failed)
	}

	get := func(id uuid.UUID) (status, gid, notes, first string) {
		if err := pool.QueryRow(ctx, `SELECT status, glofox_member_id, notes, first_name FROM leads WHERE id=$1`, id).Scan(&status, &gid, &notes, &first); err != nil {
			t.Fatal(err)
		}
		return
	}
	check := func(who string, id uuid.UUID, wantStatus, wantGID string) {
		st, gid, notes, _ := get(id)
		if st != wantStatus || gid != wantGID || notes != "keep-my-notes" {
			t.Errorf("%s: status=%q gid=%q notes=%q, want status=%q gid=%q and notes untouched", who, st, gid, notes, wantStatus, wantGID)
		}
	}
	check("alice (contacted → member)", aliceID, "member", "zz-test-alice")
	check("bob (matched by phone; Glofox trial moves him forward)", bobID, "trial_booked", "zz-test-bob")
	check("eve (lapsed member → dropped)", eveID, "dropped", "zz-test-eve")
	check("fred (trial_booked never downgraded)", fredID, "trial_booked", "zz-test-fred")
	check("parent", parentID, "member", "zz-test-parent")

	byGID := func(gid string) (n int, status, source string) {
		_ = pool.QueryRow(ctx, `SELECT count(*) FILTER (WHERE true), coalesce(max(status),''), coalesce(max(source),'') FROM leads WHERE studio_id=$1 AND glofox_member_id=$2`, studio, gid).Scan(&n, &status, &source)
		return
	}
	for gid, want := range map[string]string{"zz-test-kid": "trial_booked", "zz-test-newtrial": "trial_booked", "zz-test-lapsed": "dropped", "zz-test-fromleads": "new"} {
		n, st, src := byGID(gid)
		if n != 1 || st != want || src != "glofox" {
			t.Errorf("%s: count=%d status=%q source=%q, want exactly one %q lead from source glofox", gid, n, st, src, want)
		}
	}
	if n, _, _ := byGID("zz-test-nocontact"); n != 0 {
		t.Error("a person with no email or phone must not be created")
	}
	if n, _, _ := byGID("zz-test-dan"); n != 0 {
		t.Error("an ambiguous match must not be guessed OR duplicated")
	}
	var parents int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE studio_id=$1 AND email=$2`, studio, em("family")).Scan(&parents)
	if parents != 2 {
		t.Errorf("parent and child share an email but are two people: got %d leads, want 2", parents)
	}

	// ---- enrichments: tags, date of birth, phone ----
	var aliceTags []string
	var aliceDOB *time.Time
	_ = pool.QueryRow(ctx, `SELECT tags, date_of_birth FROM leads WHERE id=$1`, aliceID).Scan(&aliceTags, &aliceDOB)
	has := func(tags []string, w string) bool {
		for _, x := range tags {
			if x == w {
				return true
			}
		}
		return false
	}
	if !has(aliceTags, "vip") || !has(aliceTags, "glofox") || !has(aliceTags, "glofox:member") || has(aliceTags, "glofox:lead") {
		t.Errorf("alice's tags must keep the studio's own tag, drop the stale importer tag and gain the new ones: %v", aliceTags)
	}
	if aliceDOB == nil || aliceDOB.Format("2006-01-02") != "1992-05-17" {
		t.Errorf("a missing date of birth must be filled in from Glofox, got %v", aliceDOB)
	}
	var kidDOB *time.Time
	var hankPhone string
	var hankDOB *time.Time
	_ = pool.QueryRow(ctx, `SELECT date_of_birth FROM leads WHERE glofox_member_id='zz-test-kid'`).Scan(&kidDOB)
	_ = pool.QueryRow(ctx, `SELECT phone, date_of_birth FROM leads WHERE glofox_member_id='zz-test-lapsed'`).Scan(&hankPhone, &hankDOB)
	if kidDOB == nil || hankDOB == nil {
		t.Errorf("new leads should carry a believable date of birth: kid=%v hank=%v", kidDOB, hankDOB)
	}
	if hankPhone != "+6595550404" {
		t.Errorf("a new lead's phone must be stored with its country code, got %q", hankPhone)
	}
	var newTags []string
	_ = pool.QueryRow(ctx, `SELECT tags FROM leads WHERE glofox_member_id='zz-test-newtrial'`).Scan(&newTags)
	if !has(newTags, "glofox") || !has(newTags, "glofox:trial") {
		t.Errorf("a new lead must be tagged from Glofox: %v", newTags)
	}

	// THE safety property: imported people are never queued for messaging/export.
	var queued int
	_ = pool.QueryRow(ctx, `
		SELECT count(*) FROM outbox o JOIN leads l ON l.id = o.aggregate_id
		WHERE l.studio_id = $1 AND (l.glofox_member_id LIKE 'zz-test-%')`, studio).Scan(&queued)
	if queued != 0 {
		t.Fatalf("%d outbox rows exist for imported leads — they would be auto-messaged", queued)
	}

	// The sync state is recorded.
	st, err := s.GetState(ctx, studio)
	if err != nil || st.LastStatus != "ok" || st.Created != 4 || st.Updated != 5 || st.MembersSeen != 10 || st.LeadsSeen != 2 {
		t.Fatalf("state = %+v err=%v", st, err)
	}

	// Idempotent: a second run changes nothing and creates nothing.
	res2, err := s.SyncStudio(ctx, studio)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("run 2: %+v", res2)
	if res2.Created != 0 || res2.Updated != 0 || res2.Failed != 0 {
		t.Fatalf("second run created=%d updated=%d failed=%d, want all 0", res2.Created, res2.Updated, res2.Failed)
	}
	var total int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE studio_id=$1 AND glofox_member_id LIKE 'zz-test-%'`, studio).Scan(&total)
	if total != 9 { // alice bob eve fred parent + kid gina hank jo
		t.Fatalf("after two runs there are %d Glofox-tied test leads, want 9 (no duplicates)", total)
	}
}

// An error from Glofox (HTTP 200 + success:false) must fail the run and write
// nothing — never be mistaken for "Glofox has no members".
func TestSyncStudio_GlofoxErrorWritesNothing(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	var studio uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT studio_id FROM campaigns WHERE active LIMIT 1`).Scan(&studio); err != nil {
		t.Skip("no studio")
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM glofox_sync_state WHERE studio_id=$1`, studio)
	})
	// Count only what an import could touch (Glofox-sourced / Glofox-tied leads):
	// other packages' tests add and remove ordinary leads in this shared dev
	// studio at the same time, so a total count would be racy.
	const touched = `SELECT count(*), coalesce(sum(length(glofox_member_id)),0) FROM leads WHERE studio_id=$1 AND (source='glofox' OR glofox_member_id <> '')`
	var before, beforeIDs int
	_ = pool.QueryRow(ctx, touched, studio).Scan(&before, &beforeIDs)

	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"success":false,"message":"Signature is invalid."}`))
	}))
	defer stub.Close()
	s := New(nil, leads.NewRepo(pool, pool), pool, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s.testClient = glofox.NewWithBaseURL("k", "t", "br1", stub.URL)

	if _, err := s.SyncStudio(ctx, studio); err == nil || !strings.Contains(err.Error(), "could not read Glofox") {
		t.Fatalf("want a could-not-read error, got %v", err)
	}
	var after, afterIDs int
	_ = pool.QueryRow(ctx, touched, studio).Scan(&after, &afterIDs)
	if after != before || afterIDs != beforeIDs {
		t.Fatalf("Glofox-tied leads changed (%d→%d, ids %d→%d) on a failed run", before, after, beforeIDs, afterIDs)
	}
	if st, _ := s.GetState(ctx, studio); st.LastStatus != "error" || st.LastError == "" {
		t.Fatalf("a failed run must be recorded as an error: %+v", st)
	}
}

// Two imports for one studio never run at once.
func TestSyncStudio_ConcurrentRunRefused(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	var studio uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT studio_id FROM campaigns LIMIT 1`).Scan(&studio); err != nil {
		t.Skip("no studio")
	}
	s := New(nil, leads.NewRepo(pool, pool), pool, slog.New(slog.NewTextHandler(io.Discard, nil)))
	lk, err := s.tryLock(ctx, studio)
	if err != nil {
		t.Fatal(err)
	}
	released := false
	release := func() {
		if !released {
			released = true
			lk.release()
		}
	}
	t.Cleanup(release) // a failing assertion must never leave the lock held (it would hang pool.Close)
	if _, err := s.SyncStudio(ctx, studio); err != ErrAlreadyRunning {
		t.Fatalf("want ErrAlreadyRunning while another run holds the lock, got %v", err)
	}
	if st, _ := s.GetState(ctx, studio); !st.Running {
		t.Fatal("state must report running while the lock is held")
	}
	release()
	if st, _ := s.GetState(ctx, studio); st.Running {
		t.Fatal("state must report not running after release")
	}
	_ = seeded{}
}

func TestSyncStudio_ImportedLeadsAreDatedByGlofoxNotByImportDay_AndBackfill(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	var studio, campaign uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT studio_id, id FROM campaigns WHERE active ORDER BY created_at LIMIT 1`).Scan(&studio, &campaign); err != nil {
		t.Skip("no active campaign")
	}
	t.Cleanup(func() {
		c := context.Background()
		_, _ = pool.Exec(c, `DELETE FROM leads WHERE studio_id = $1 AND (email LIKE '%@`+tag+`' OR glofox_member_id LIKE 'zz-date-%')`, studio)
		_, _ = pool.Exec(c, `DELETE FROM glofox_sync_state WHERE studio_id = $1`, studio)
	})
	em := func(n string) string { return n + "@" + tag }
	// A lead from another source that happens to share the Glofox id: must never be re-dated.
	otherID := seedLead(t, pool, studio, campaign, "Other", em("other"), "", "new", "zz-date-other")
	var otherCreatedBefore string
	_ = pool.QueryRow(ctx, `SELECT created_at::text FROM leads WHERE id=$1`, otherID).Scan(&otherCreatedBefore)

	mk := func(id, first string, created any) map[string]any {
		p := person(id, first, em(first), "", "TRIAL", true)
		p["created"] = created
		return p
	}
	people := []map[string]any{
		mk("zz-date-old", "Oldie", 1577836800),     // 2020-01-01
		mk("zz-date-future", "Futuro", 4102444800), // year 2100: must be ignored
		mk("zz-date-none", "Nodate", nil),          // no date at all
		mk("zz-date-other", "Other", 1577836800),   // matches the non-glofox lead above
	}
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/2.0/members":
			_ = json.NewEncoder(w).Encode(map[string]any{"has_more": false, "data": people})
		default:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": []any{}})
		}
	}))
	defer stub.Close()
	s := New(nil, leads.NewRepo(pool, pool), pool, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s.testClient = glofox.NewWithBaseURL("k", "t", "br1", stub.URL)

	if _, err := s.SyncStudio(ctx, studio); err != nil {
		t.Fatal(err)
	}
	created := func(gid string) (day string, isToday bool) {
		_ = pool.QueryRow(ctx, `SELECT created_at::date::text, created_at::date = CURRENT_DATE FROM leads WHERE studio_id=$1 AND glofox_member_id=$2 AND source='glofox'`, studio, gid).Scan(&day, &isToday)
		return
	}
	if d, _ := created("zz-date-old"); d != "2020-01-01" {
		t.Errorf("a new import must be dated by when the person joined Glofox: got %s want 2020-01-01", d)
	}
	if _, today := created("zz-date-future"); !today {
		t.Error("an impossible future date must fall back to today")
	}
	if _, today := created("zz-date-none"); !today {
		t.Error("no date from Glofox must fall back to today")
	}

	// Simulate leads imported BEFORE this fix: dated the import day.
	if _, err := pool.Exec(ctx, `UPDATE leads SET created_at = now() WHERE studio_id=$1 AND glofox_member_id='zz-date-old' AND source='glofox'`, studio); err != nil {
		t.Fatal(err)
	}
	dry, err := s.BackfillCreatedDates(ctx, studio, false)
	if err != nil {
		t.Fatal(err)
	}
	if d, _ := created("zz-date-old"); d == "2020-01-01" {
		t.Fatal("a dry-run backfill changed a date")
	}
	if dry.Moved != 1 || dry.GlofoxPeople != 4 || dry.WithDate != 2 {
		t.Fatalf("dry backfill should find exactly 1 lead to move among 2 dated people: %+v", dry)
	}
	applied, err := s.BackfillCreatedDates(ctx, studio, true)
	if err != nil || applied.Moved != 1 {
		t.Fatalf("apply: %+v err=%v", applied, err)
	}
	if d, _ := created("zz-date-old"); d != "2020-01-01" {
		t.Errorf("backfill did not restore the Glofox date: %s", d)
	}
	var otherCreatedAfter string
	_ = pool.QueryRow(ctx, `SELECT created_at::text FROM leads WHERE id=$1`, otherID).Scan(&otherCreatedAfter)
	if otherCreatedAfter != otherCreatedBefore {
		t.Error("a lead that did not come from the Glofox import must never be re-dated")
	}
	again, _ := s.BackfillCreatedDates(ctx, studio, true)
	if again.Moved != 0 {
		t.Errorf("a second backfill must change nothing, moved %d", again.Moved)
	}
}

func TestBackfillPhones_OnlyGlofoxLeads_OnlyWhatItIsSureOf(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	var studio, campaign uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT studio_id, id FROM campaigns WHERE active ORDER BY created_at LIMIT 1`).Scan(&studio, &campaign); err != nil {
		t.Skip("no active campaign")
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM leads WHERE studio_id=$1 AND email LIKE '%@`+tag+`'`, studio)
	})
	em := func(n string) string { return n + "@" + tag }
	mk := func(name, phone, source string) uuid.UUID {
		id := seedLead(t, pool, studio, campaign, name, em(name), phone, "new", "")
		_, _ = pool.Exec(ctx, `UPDATE leads SET source=$2 WHERE id=$1`, id, source)
		return id
	}
	local := mk("PhLocal", "91234567", "glofox")
	cc := mk("PhCode", "6591234567", "glofox")
	odd := mk("PhOdd", "71234567", "glofox")
	already := mk("PhDone", "+6591234567", "glofox")
	other := mk("PhOther", "91234567", "Meta") // not an imported lead: must never be touched
	s := New(nil, leads.NewRepo(pool, pool), pool, slog.New(slog.NewTextHandler(io.Discard, nil)))

	dry, err := s.BackfillPhones(ctx, studio, false)
	if err != nil {
		t.Fatal(err)
	}
	get := func(id uuid.UUID) (p string) {
		_ = pool.QueryRow(ctx, `SELECT phone FROM leads WHERE id=$1`, id).Scan(&p)
		return
	}
	if get(local) != "91234567" {
		t.Fatal("a dry run changed a phone")
	}
	if dry.Changed < 2 {
		t.Fatalf("expected at least 2 numbers to change, got %+v", dry)
	}
	if _, err := s.BackfillPhones(ctx, studio, true); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[uuid.UUID]string{local: "+6591234567", cc: "+6591234567", odd: "71234567", already: "+6591234567", other: "91234567"} {
		if got := get(id); got != want {
			t.Errorf("phone = %q, want %q", got, want)
		}
	}
}
