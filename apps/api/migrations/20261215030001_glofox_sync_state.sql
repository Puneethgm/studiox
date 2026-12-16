-- +goose Up
-- +goose StatementBegin
-- One row per studio: what the Glofox members/leads importer
-- (internal/integrations/glofox/importer) did on its last run, shown in the
-- studio's Integrations settings next to the "Sync now" button.
CREATE TABLE glofox_sync_state (
    studio_id           UUID PRIMARY KEY REFERENCES studios(id) ON DELETE CASCADE,
    last_started_at     TIMESTAMPTZ,
    last_finished_at    TIMESTAMPTZ,
    last_status         TEXT NOT NULL DEFAULT '' CHECK (last_status IN ('', 'ok', 'partial', 'error')),
    last_error          TEXT NOT NULL DEFAULT '',
    members_seen        INT NOT NULL DEFAULT 0,
    leads_seen          INT NOT NULL DEFAULT 0,
    created_count       INT NOT NULL DEFAULT 0,
    updated_count       INT NOT NULL DEFAULT 0,
    unchanged_count     INT NOT NULL DEFAULT 0,
    skipped_no_contact  INT NOT NULL DEFAULT 0,
    skipped_ambiguous   INT NOT NULL DEFAULT 0,
    failed_count        INT NOT NULL DEFAULT 0,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Same tenant-isolation policy every other studio-scoped table has (see
-- 20261030140001_rls_remaining_tables.sql).
ALTER TABLE glofox_sync_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE glofox_sync_state FORCE ROW LEVEL SECURITY;
CREATE POLICY glofox_sync_state_studio_isolation ON glofox_sync_state USING (
    current_setting('app.current_studio_id', true) IS NULL
    OR current_setting('app.bypass_rls', true) = 'true'
    OR studio_id = current_setting('app.current_studio_id', true)::uuid
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS glofox_sync_state;
-- +goose StatementEnd
