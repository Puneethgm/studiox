-- +goose Up
-- Per-user admin UI appearance preference (theme mode + accent color),
-- set from the account menu in AppShell.tsx and returned on /auth/me so it
-- follows the user across devices/browsers rather than living only in
-- localStorage.
ALTER TABLE users ADD COLUMN theme_mode TEXT NOT NULL DEFAULT 'light'
    CHECK (theme_mode IN ('light', 'dark', 'glass-light', 'glass-dark'));
ALTER TABLE users ADD COLUMN accent_color TEXT NOT NULL DEFAULT 'mustard-gold'
    CHECK (accent_color IN (
        'ocean-blue', 'teal', 'terracotta', 'linear-violet', 'warm-paper-forest',
        'boutique-rose', 'royal-navy', 'burgundy', 'mustard-gold', 'plum',
        'copper', 'moss-olive', 'neon-green', 'monochrome'
    ));

-- +goose Down
ALTER TABLE users DROP COLUMN accent_color;
ALTER TABLE users DROP COLUMN theme_mode;
