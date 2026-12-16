-- +goose Up
-- +goose StatementBegin
-- 1) HIDING a lead (duplicates the studio chose to hide, e.g. from the Glofox review).
--
-- leads already has deleted_at / deleted_by (audit columns) but nothing ever read
-- them, and ~80 queries across 8 packages read leads. Rather than patch every one
-- (and miss one), hiding is enforced where all of them pass: a RESTRICTIVE row-level
-- policy that removes any lead with deleted_at set from EVERY query — lists, counts,
-- the pipeline, KPIs, auto-contact, birthdays, broadcasts, id lookups — automatically.
--
-- WITH CHECK (true): the policy must let the UPDATE that sets deleted_at succeed.
-- A session that really needs to see hidden rows (restoring one) sets
-- app.show_hidden = 'true' for its transaction.
--
-- NOTE: this only bites for a database role that is subject to row-level security
-- (production's is). A superuser/BYPASSRLS role — e.g. a local dev database user —
-- bypasses it and still sees hidden leads.
CREATE POLICY leads_hide_soft_deleted ON leads AS RESTRICTIVE FOR ALL
    USING (deleted_at IS NULL OR current_setting('app.show_hidden', true) = 'true')
    WITH CHECK (true);

-- 2) Skipped Glofox people the studio chose to ignore in the review screen, so the
-- importer stops asking about them.
CREATE TABLE glofox_review_ignored (
    studio_id   UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    glofox_id   TEXT NOT NULL,
    created_by  UUID,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (studio_id, glofox_id)
);
ALTER TABLE glofox_review_ignored ENABLE ROW LEVEL SECURITY;
ALTER TABLE glofox_review_ignored FORCE ROW LEVEL SECURITY;
CREATE POLICY glofox_review_ignored_studio_isolation ON glofox_review_ignored USING (
    current_setting('app.current_studio_id', true) IS NULL
    OR current_setting('app.bypass_rls', true) = 'true'
    OR studio_id = current_setting('app.current_studio_id', true)::uuid
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS glofox_review_ignored;
DROP POLICY IF EXISTS leads_hide_soft_deleted ON leads;
-- +goose StatementEnd
