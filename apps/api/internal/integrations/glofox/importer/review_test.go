package importer

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/leads"
)

func TestReview_ProposeLinkHideIgnoreCreate(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	var studio, campaign uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT studio_id, id FROM campaigns WHERE active ORDER BY created_at LIMIT 1`).Scan(&studio, &campaign); err != nil {
		t.Skip("no active campaign")
	}
	t.Cleanup(func() {
		c := context.Background()
		_, _ = pool.Exec(c, `DELETE FROM leads WHERE studio_id = $1 AND (email LIKE '%@`+tag+`' OR glofox_member_id LIKE 'zz-rev-%')`, studio)
		_, _ = pool.Exec(c, `DELETE FROM glofox_review_ignored WHERE studio_id = $1 AND glofox_id LIKE 'zz-rev-%'`, studio)
		_, _ = pool.Exec(c, `DELETE FROM glofox_sync_state WHERE studio_id = $1`, studio)
	})
	em := func(n string) string { return n + "@" + tag }

	// Dan: two identical duplicate leads sharing an email (both hideable).
	danA := seedLead(t, pool, studio, campaign, "Dan Test", em("dan"), "", "contacted", "")
	danB := seedLead(t, pool, studio, campaign, "Dan Test", em("dan"), "", "new", "")
	// Eli: duplicates, but the second has contact history (must NOT be hidden).
	eliA := seedLead(t, pool, studio, campaign, "Eli Test", em("eli"), "", "new", "")
	eliB := seedLead(t, pool, studio, campaign, "Eli Test", em("eli"), "", "new", "")
	_, _ = pool.Exec(ctx, `UPDATE leads SET contact_attempts = 3 WHERE id = $1`, eliB)
	// Zed: shares an email with two leads of DIFFERENT full names: a human must decide.
	zedA := seedLead(t, pool, studio, campaign, "Zed Foo", em("zed"), "", "new", "")
	zedB := seedLead(t, pool, studio, campaign, "Zed Bar", em("zed"), "", "new", "")

	people := []map[string]any{
		person("zz-rev-dan", "Dan", em("dan"), "", "MEMBER", true),
		person("zz-rev-eli", "Eli", em("eli"), "", "LEAD", true),
		person("zz-rev-zed", "Zed", em("zed"), "", "LEAD", true),
	}
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/2.0/members" {
			_ = json.NewEncoder(w).Encode(map[string]any{"has_more": false, "data": people})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": []any{}})
	}))
	defer stub.Close()
	s := New(nil, leads.NewRepo(pool, pool), pool, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s.testClient = glofox.NewWithBaseURL("k", "t", "br1", stub.URL)

	// ---- proposals ----
	cases, err := s.Review(ctx, studio)
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]ReviewCase{}
	for _, c := range cases {
		by[c.GlofoxID] = c
	}
	if len(by) != 3 {
		t.Fatalf("want 3 skipped people to review, got %d", len(by))
	}
	if c := by["zz-rev-dan"]; c.Kind != "LINK_DUPLICATES" || c.SuggestedLeadID == nil || *c.SuggestedLeadID != danA || len(c.Candidates) != 2 {
		t.Errorf("dan: want LINK_DUPLICATES suggesting the furthest-along lead (contacted), got %+v", c)
	}
	if c := by["zz-rev-zed"]; c.Kind != "DECIDE" || c.SuggestedLeadID != nil {
		t.Errorf("zed: different full names must be DECIDE with no suggestion, got %+v", c)
	}
	for _, x := range by["zz-rev-eli"].Candidates {
		if x.ID == eliB && x.CanHide {
			t.Error("a lead with contact history must not be offered as hideable")
		}
		if x.ID == eliA && !x.CanHide {
			t.Error("an untouched duplicate should be hideable")
		}
	}

	// ---- link Dan + hide his duplicate; link Eli and try to hide the contacted one ----
	res, err := s.ResolveLinks(ctx, studio, []LinkItem{
		{GlofoxID: "zz-rev-dan", LeadID: danA, HideLeadIDs: []uuid.UUID{danB, danA /* never the linked lead */}},
		{GlofoxID: "zz-rev-eli", LeadID: eliA, HideLeadIDs: []uuid.UUID{eliB}},
	}, nil)
	if err != nil || len(res.Errors) != 0 {
		t.Fatalf("ResolveLinks: %+v err=%v", res, err)
	}
	if res.Linked != 2 || res.Hidden != 1 {
		t.Fatalf("linked=%d hidden=%d, want 2 linked and exactly 1 hidden (Eli's contacted duplicate must refuse)", res.Linked, res.Hidden)
	}
	var danGID, danStatus string
	var danTags []string
	_ = pool.QueryRow(ctx, `SELECT glofox_member_id, status, tags FROM leads WHERE id=$1`, danA).Scan(&danGID, &danStatus, &danTags)
	if danGID != "zz-rev-dan" || danStatus != "member" || len(danTags) == 0 {
		t.Errorf("linking must set the Glofox id, status and tags: gid=%q status=%q tags=%v", danGID, danStatus, danTags)
	}
	var hiddenAt, keptAt *string
	_ = pool.QueryRow(ctx, `SELECT deleted_at::text FROM leads WHERE id=$1`, danB).Scan(&hiddenAt)
	_ = pool.QueryRow(ctx, `SELECT deleted_at::text FROM leads WHERE id=$1`, eliB).Scan(&keptAt)
	if hiddenAt == nil {
		t.Error("Dan's untouched duplicate should be hidden")
	}
	if keptAt != nil {
		t.Error("Eli's contacted duplicate must stay visible")
	}

	// ---- the hidden duplicate is listed and can be restored ----
	hiddenList, err := s.HiddenLeads(ctx, studio)
	if err != nil {
		t.Fatal(err)
	}
	listed := false
	for _, h := range hiddenList {
		if h.ID == danB {
			listed = true
		}
		if h.ID == eliB {
			t.Error("a lead that was not hidden must not be in the restore list")
		}
	}
	if !listed {
		t.Fatal("the hidden duplicate must be listed for restoring")
	}
	if err := s.RestoreHidden(ctx, studio, danB); err != nil {
		t.Fatalf("RestoreHidden: %v", err)
	}
	var restoredAt *string
	_ = pool.QueryRow(ctx, `SELECT deleted_at::text FROM leads WHERE id=$1`, danB).Scan(&restoredAt)
	if restoredAt != nil {
		t.Error("a restored lead must no longer be hidden")
	}
	if err := s.RestoreHidden(ctx, studio, eliB); err == nil {
		t.Error("restoring a lead that was never hidden must fail")
	}

	// ---- ignore Zed: no longer reviewed, no longer counted as ambiguous ----
	if err := s.Ignore(ctx, studio, "zz-rev-zed", nil); err != nil {
		t.Fatal(err)
	}
	after, _ := s.Review(ctx, studio)
	for _, c := range after {
		if c.GlofoxID == "zz-rev-zed" {
			t.Error("an ignored person must not be reviewed again")
		}
	}
	run, err := s.DryRun(ctx, studio)
	if err != nil || run.Ignored != 1 {
		t.Fatalf("an ignored person must be counted as ignored, not ambiguous: %+v err=%v", run, err)
	}

	// ---- create Zed as a separate new lead ----
	if err := s.ResolveCreate(ctx, studio, "zz-rev-zed"); err != nil {
		t.Fatalf("ResolveCreate: %v", err)
	}
	var n int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE studio_id=$1 AND glofox_member_id='zz-rev-zed' AND source='glofox'`, studio).Scan(&n)
	if n != 1 {
		t.Errorf("Zed should now exist as their own lead, got %d", n)
	}
	// Zed's two existing leads were never touched.
	var untouched int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE id = ANY($1::uuid[]) AND glofox_member_id=''`, []string{zedA.String(), zedB.String()}).Scan(&untouched)
	if untouched != 2 {
		t.Error("creating a separate lead must not touch the existing ones")
	}
	// Nothing queued for messaging.
	var queued int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM outbox o JOIN leads l ON l.id=o.aggregate_id WHERE l.studio_id=$1 AND l.source='glofox' AND l.glofox_member_id LIKE 'zz-rev-%'`, studio).Scan(&queued)
	if queued != 0 {
		t.Errorf("%d outbox rows for reviewed leads", queued)
	}
}

func TestApproveSuggested_LinksOnlyClearCases(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	var studio, campaign uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT studio_id, id FROM campaigns WHERE active ORDER BY created_at LIMIT 1`).Scan(&studio, &campaign); err != nil {
		t.Skip("no active campaign")
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM leads WHERE studio_id = $1 AND (email LIKE '%@`+tag+`' OR glofox_member_id LIKE 'zz-app-%')`, studio)
		_, _ = pool.Exec(context.Background(), `DELETE FROM glofox_sync_state WHERE studio_id = $1`, studio)
	})
	em := func(n string) string { return n + "@" + tag }
	good1 := seedLead(t, pool, studio, campaign, "Amy Test", em("amy"), "", "new", "")
	good2 := seedLead(t, pool, studio, campaign, "Amy Test", em("amy"), "", "contacted", "")
	similar1 := seedLead(t, pool, studio, campaign, "Bea", em("bea"), "", "new", "")
	similar2 := seedLead(t, pool, studio, campaign, "Bea", em("bea"), "", "new", "")
	diff1 := seedLead(t, pool, studio, campaign, "Cal Foo", em("cal"), "", "new", "")
	diff2 := seedLead(t, pool, studio, campaign, "Cal Bar", em("cal"), "", "new", "")
	people := []map[string]any{
		person("zz-app-amy", "Amy", em("amy"), "", "LEAD", true),
		person("zz-app-bea", "Bea", em("bea"), "", "LEAD", true), // "Bea" vs Glofox "Bea Test": similar only
		person("zz-app-cal", "Cal", em("cal"), "", "LEAD", true),
	}
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/2.0/members" {
			_ = json.NewEncoder(w).Encode(map[string]any{"has_more": false, "data": people})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": []any{}})
	}))
	defer stub.Close()
	s := New(nil, leads.NewRepo(pool, pool), pool, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s.testClient = glofox.NewWithBaseURL("k", "t", "br1", stub.URL)

	res, err := s.ApproveSuggested(ctx, studio, nil)
	if err != nil {
		t.Fatal(err)
	}
	if res.Linked != 1 || res.Hidden != 0 {
		t.Fatalf("only the one exact-name case is a clear approval and nothing may be hidden: %+v", res)
	}
	gid := func(id uuid.UUID) (g string) {
		_ = pool.QueryRow(ctx, `SELECT glofox_member_id FROM leads WHERE id=$1`, id).Scan(&g)
		return
	}
	if gid(good2) != "zz-app-amy" || gid(good1) != "" {
		t.Errorf("amy must link to the furthest-along duplicate only: good2=%q good1=%q", gid(good2), gid(good1))
	}
	for _, id := range []uuid.UUID{similar1, similar2, diff1, diff2} {
		if gid(id) != "" {
			t.Error("similar-name and different-name cases must never be auto-approved")
		}
	}
}
