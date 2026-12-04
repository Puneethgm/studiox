-- +goose Up
-- Routes llmgateway.FeatureOCRCleanup (the pass that reconstructs raw local
-- OCR output — dense layouts like schedule grids especially — into clean,
-- accurate text) the same way every other feature in this table is routed.
-- Without a row here, Client.Complete returns ErrNoRoute and the Knowledge
-- Base OCR handler silently falls back to the raw, uncleaned OCR text.
-- max_tokens is higher than the other features' 512 — a full schedule grid
-- or multi-page document's cleaned text easily exceeds that.
INSERT INTO ai_feature_routes (feature, route, time_budget_ms) VALUES
    ('ocr_cleanup', '{
        "providers": ["groq", "gemini", "claude", "openai"],
        "max_tokens": {"groq": 2048, "claude": 2048, "openai": 2048},
        "temperature": {"groq": 0.2}
    }'::jsonb, 60000)
ON CONFLICT (feature) DO NOTHING;

-- +goose Down
DELETE FROM ai_feature_routes WHERE feature = 'ocr_cleanup';
