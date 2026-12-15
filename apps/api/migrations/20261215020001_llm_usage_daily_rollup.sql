-- +goose Up
--
-- Daily roll-up of llm_usage_logs, kept exact by a trigger.
--
-- Why: GET /api/v1/admin/llm-stats (the super-admin home page, LLM monitor and
-- spend alerts) re-aggregated the raw table on every request. The table gets
-- ~70k rows a day (2M+ rows after five months), so a 14-day window meant
-- scanning ~1M rows and an on-disk sort: ~5 s alone, 8-14 s under load, and the
-- super-admin home page waited for it before painting. It only ever gets slower.
--
-- This table holds one row per (day, provider, model, studio) with the sums the
-- report needs, so the report reads a few hundred rows instead of a million.
-- Days are UTC dates, identical to the old `DATE(created_at)` (the DB session
-- timezone is UTC). llm_usage_logs is append-only (nothing in the codebase
-- updates or deletes it), so an AFTER INSERT trigger keeps this table exact;
-- history therefore also survives any future pruning of the raw log.
--
-- studio_id is the nil UUID for platform/system calls (raw studio_id IS NULL).
-- There is deliberately no foreign key: a trigger that can fail would make the
-- raw insert fail too. The report resolves studio names with a LEFT JOIN, so a
-- deleted studio falls into "Platform / System" exactly as it did when the raw
-- column was set NULL by ON DELETE SET NULL.
--
-- Backfill without a long write lock: all PAST days are copied with no lock
-- (those rows are immutable), then the table is locked only for the short
-- moment it takes to copy "today so far" and attach the trigger. The cutoff is
-- the same instant in both steps, so every row is counted exactly once.

CREATE TABLE llm_usage_daily (
    day            DATE             NOT NULL,
    provider       TEXT             NOT NULL,
    model          TEXT             NOT NULL,
    studio_id      UUID             NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
    request_count  BIGINT           NOT NULL DEFAULT 0,
    success_count  BIGINT           NOT NULL DEFAULT 0,
    latency_ms_sum BIGINT           NOT NULL DEFAULT 0,
    tokens_in      BIGINT           NOT NULL DEFAULT 0,
    tokens_out     BIGINT           NOT NULL DEFAULT 0,
    cost_usd       DOUBLE PRECISION NOT NULL DEFAULT 0,
    PRIMARY KEY (day, provider, model, studio_id)
);

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION llm_usage_daily_bump() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
    INSERT INTO llm_usage_daily AS d
        (day, provider, model, studio_id, request_count, success_count, latency_ms_sum, tokens_in, tokens_out, cost_usd)
    VALUES (
        (NEW.created_at AT TIME ZONE 'UTC')::date,
        NEW.provider,
        NEW.model,
        COALESCE(NEW.studio_id, '00000000-0000-0000-0000-000000000000'::uuid),
        1,
        CASE WHEN NEW.success THEN 1 ELSE 0 END,
        NEW.latency_ms,
        NEW.tokens_in,
        NEW.tokens_out,
        NEW.cost_usd
    )
    ON CONFLICT (day, provider, model, studio_id) DO UPDATE SET
        request_count  = d.request_count  + 1,
        success_count  = d.success_count  + EXCLUDED.success_count,
        latency_ms_sum = d.latency_ms_sum + EXCLUDED.latency_ms_sum,
        tokens_in      = d.tokens_in      + EXCLUDED.tokens_in,
        tokens_out     = d.tokens_out     + EXCLUDED.tokens_out,
        cost_usd       = d.cost_usd       + EXCLUDED.cost_usd;
    RETURN NULL;
END
$fn$;
-- +goose StatementEnd

-- +goose StatementBegin
DO $mig$
DECLARE
    -- Start of today, UTC. Everything before it is a closed day.
    cutoff timestamptz := date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
BEGIN
    -- 1) Closed days: no lock, these rows never change.
    INSERT INTO llm_usage_daily
        (day, provider, model, studio_id, request_count, success_count, latency_ms_sum, tokens_in, tokens_out, cost_usd)
    SELECT (created_at AT TIME ZONE 'UTC')::date, provider, model,
           COALESCE(studio_id, '00000000-0000-0000-0000-000000000000'::uuid),
           COUNT(*), COUNT(*) FILTER (WHERE success), SUM(latency_ms),
           SUM(tokens_in), SUM(tokens_out), SUM(cost_usd)
    FROM llm_usage_logs
    WHERE created_at < cutoff
    GROUP BY 1, provider, model, 4;

    -- 2) Today so far + the trigger, under a short lock so no row can slip
    --    between the copy and the trigger becoming active.
    LOCK TABLE llm_usage_logs IN SHARE ROW EXCLUSIVE MODE;

    INSERT INTO llm_usage_daily
        (day, provider, model, studio_id, request_count, success_count, latency_ms_sum, tokens_in, tokens_out, cost_usd)
    SELECT (created_at AT TIME ZONE 'UTC')::date, provider, model,
           COALESCE(studio_id, '00000000-0000-0000-0000-000000000000'::uuid),
           COUNT(*), COUNT(*) FILTER (WHERE success), SUM(latency_ms),
           SUM(tokens_in), SUM(tokens_out), SUM(cost_usd)
    FROM llm_usage_logs
    WHERE created_at >= cutoff
    GROUP BY 1, provider, model, 4;

    CREATE TRIGGER trg_llm_usage_daily
        AFTER INSERT ON llm_usage_logs
        FOR EACH ROW EXECUTE FUNCTION llm_usage_daily_bump();
END
$mig$;
-- +goose StatementEnd

-- +goose Down
DROP TRIGGER IF EXISTS trg_llm_usage_daily ON llm_usage_logs;
DROP FUNCTION IF EXISTS llm_usage_daily_bump();
DROP TABLE IF EXISTS llm_usage_daily;
