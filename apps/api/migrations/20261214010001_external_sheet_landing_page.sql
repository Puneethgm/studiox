-- +goose Up
-- Each external leads sheet can now be labeled as its own "landing page" for
-- the KPI dashboard's by-landing-page breakdown — sheet-imported leads don't
-- have a campaign_id of their own (the import worker attributes them all to
-- whatever single default/oldest-active campaign it picks), so without this
-- they're invisible or lumped together in that breakdown. LandingPageName is
-- the label shown in the breakdown; LandingPageURL is informational (e.g. the
-- studio's own signup page that feeds this sheet) and isn't used for
-- attribution. Both default to '' so existing sheets are unaffected and
-- simply don't get a landing-page bucket until a studio fills these in.
ALTER TABLE studio_external_leads_sheet_settings
    ADD COLUMN landing_page_url text NOT NULL DEFAULT '',
    ADD COLUMN landing_page_name text NOT NULL DEFAULT '';

-- Links a lead back to the specific external sheet it was imported from, so
-- a studio with multiple sheets gets correct per-sheet attribution instead of
-- all its sheet-imported leads being indistinguishable from one another (or
-- from leads on the default campaign they share campaign_id with). Null for
-- every lead that didn't come from a sheet import. ON DELETE SET NULL: if a
-- studio removes a sheet config, its previously-imported leads are kept (per
-- DeleteExternalLeadsSheet's existing contract) but simply lose the
-- attribution rather than blocking the delete or cascading into data loss.
ALTER TABLE leads
    ADD COLUMN external_sheet_id uuid NULL REFERENCES studio_external_leads_sheet_settings(id) ON DELETE SET NULL;
CREATE INDEX leads_external_sheet_id_idx ON leads (external_sheet_id) WHERE external_sheet_id IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS leads_external_sheet_id_idx;
ALTER TABLE leads DROP COLUMN external_sheet_id;
ALTER TABLE studio_external_leads_sheet_settings
    DROP COLUMN landing_page_url,
    DROP COLUMN landing_page_name;
