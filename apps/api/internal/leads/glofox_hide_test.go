package leads

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// probePool returns a pool whose every connection runs as a restricted role that —
// like production's database user — is subject to row-level security. (The local dev
// user is a superuser and bypasses it, so hiding can only be proven this way.)
func probePool(t *testing.T, admin *pgxpool.Pool) *pgxpool.Pool {
	t.Helper()
	ctx := context.Background()
	for _, q := range []string{
		`DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='zz_rls_probe') THEN CREATE ROLE zz_rls_probe NOLOGIN; END IF; END $$`,
		`GRANT USAGE ON SCHEMA public TO zz_rls_probe`,
		`GRANT SELECT ON ALL TABLES IN SCHEMA public TO zz_rls_probe`,
		`GRANT UPDATE ON leads TO zz_rls_probe`,
	} {
		if _, err := admin.Exec(ctx, q); err != nil {
			t.Skipf("cannot set up the restricted probe role: %v", err)
		}
	}
	cfg := admin.Config()
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol // production's mode (PgBouncer)
	cfg.AfterConnect = func(ctx context.Context, c *pgx.Conn) error {
		_, err := c.Exec(ctx, `SET ROLE zz_rls_probe`)
		return err
	}
	p, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("probe pool: %v", err)
	}
	t.Cleanup(func() {
		p.Close()
		_, _ = admin.Exec(context.Background(), `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM zz_rls_probe`)
		_, _ = admin.Exec(context.Background(), `REVOKE USAGE ON SCHEMA public FROM zz_rls_probe`)
		_, _ = admin.Exec(context.Background(), `DROP ROLE IF EXISTS zz_rls_probe`)
	})
	return p
}

// A hidden lead must vanish from the app's own queries for a restricted role, and
// come back when restored. A lead with a conversation or contact history must refuse
// to be hidden. Nothing is ever deleted.
func TestHideLeads_HidesEverywhereForRestrictedRole_AndRestores(t *testing.T) {
	admin := testDB(t)
	ctx := context.Background()
	studioID, leadID := seedTestLead(t, ctx, admin, "hide-me@example.com")
	// A second lead that has been contacted: must NOT be hideable.
	_, contactedID := seedTestLead(t, ctx, admin, "hide-contacted@example.com")
	if _, err := admin.Exec(ctx, `UPDATE leads SET contact_attempts = 2 WHERE id = $1`, contactedID); err != nil {
		t.Fatal(err)
	}

	app := NewRepo(probePool(t, admin), probePool(t, admin))
	count := func() (n int) {
		_ = app.pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE id = $1`, leadID).Scan(&n)
		return
	}
	if count() != 1 {
		t.Fatal("precondition: the lead is visible to the restricted role")
	}
	if _, err := app.GetLead(ctx, studioID, leadID); err != nil {
		t.Fatalf("precondition: GetLead should find it: %v", err)
	}

	actor := uuid.New()
	n, err := app.HideLeads(ctx, studioID, []uuid.UUID{leadID, contactedID}, nil)
	_ = actor
	if err != nil {
		t.Fatalf("HideLeads under row-level security: %v", err)
	}
	if n != 1 {
		t.Fatalf("exactly the uncontacted lead may be hidden, hid %d", n)
	}
	if count() != 0 {
		t.Fatal("a hidden lead must disappear from the restricted role's queries")
	}
	if _, err := app.GetLead(ctx, studioID, leadID); err == nil {
		t.Fatal("GetLead must not find a hidden lead")
	}
	var visible int
	_ = app.pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE id = $1`, contactedID).Scan(&visible)
	if visible != 1 {
		t.Fatal("a lead with contact history must stay visible — it was not hideable")
	}
	// Hidden is not deleted: the superuser still has the row.
	var kept int
	_ = admin.QueryRow(ctx, `SELECT count(*) FROM leads WHERE id = $1 AND deleted_at IS NOT NULL`, leadID).Scan(&kept)
	if kept != 1 {
		t.Fatal("hiding must keep the row (nothing is deleted)")
	}

	// The hidden duplicate is listed (the list opts in to seeing hidden rows) ...
	hiddenList, err := app.ListHiddenLeads(ctx, studioID)
	if err != nil {
		t.Fatalf("ListHiddenLeads: %v", err)
	}
	found := false
	for _, h := range hiddenList {
		if h.ID == leadID {
			found = true
		}
		if h.ID == contactedID {
			t.Fatal("a lead that was never hidden must not be listed as hidden")
		}
	}
	if !found {
		t.Fatal("the hidden lead must appear in the restore list")
	}
	// ... and a lead hidden any OTHER way (no Glofox-review marker) cannot be restored here.
	if _, err := admin.Exec(ctx, `UPDATE leads SET deleted_at = now() WHERE id = $1`, contactedID); err != nil {
		t.Fatal(err)
	}
	if err := app.UnhideLead(ctx, studioID, contactedID); err == nil {
		t.Fatal("only leads hidden by the Glofox review may be restored by this feature")
	}
	_, _ = admin.Exec(ctx, `UPDATE leads SET deleted_at = NULL WHERE id = $1`, contactedID)

	if err := app.UnhideLead(ctx, studioID, leadID); err != nil {
		t.Fatalf("UnhideLead: %v", err)
	}
	if count() != 1 {
		t.Fatal("a restored lead must be visible again")
	}
}
