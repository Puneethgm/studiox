-- +goose Up

-- Allow 'line' as a channel kind + bsp, and 'line_user_id' as an identity
-- kind — a LINE Messaging API channel, stored the same way as every other
-- channel (JSON creds encrypted into access_token_enc, see
-- channels.LineCredentials).

ALTER TABLE channel_accounts
    DROP CONSTRAINT IF EXISTS channel_accounts_kind_check;

ALTER TABLE channel_accounts
    ADD CONSTRAINT channel_accounts_kind_check
    CHECK (kind IN ('whatsapp_meta','whatsapp_web','instagram_meta','messenger_meta','x_dm','sms','google_ads','telegram','telegram_mtproto','email_smtp','line'));

ALTER TABLE channel_accounts
    DROP CONSTRAINT IF EXISTS channel_accounts_bsp_check;

ALTER TABLE channel_accounts
    ADD CONSTRAINT channel_accounts_bsp_check
    CHECK (bsp IN ('meta_direct','twilio','google','x_dm','baileys','telegram','telegram_mtproto','smtp','line'));

ALTER TABLE contact_identities
    DROP CONSTRAINT IF EXISTS contact_identities_kind_check;

ALTER TABLE contact_identities
    ADD CONSTRAINT contact_identities_kind_check
    CHECK (kind IN ('phone','email','ig_psid','fb_psid','x_id','telegram_chat_id','line_user_id'));

-- +goose Down

ALTER TABLE channel_accounts
    DROP CONSTRAINT IF EXISTS channel_accounts_kind_check;

ALTER TABLE channel_accounts
    ADD CONSTRAINT channel_accounts_kind_check
    CHECK (kind IN ('whatsapp_meta','whatsapp_web','instagram_meta','messenger_meta','x_dm','sms','google_ads','telegram','telegram_mtproto','email_smtp'));

ALTER TABLE channel_accounts
    DROP CONSTRAINT IF EXISTS channel_accounts_bsp_check;

ALTER TABLE channel_accounts
    ADD CONSTRAINT channel_accounts_bsp_check
    CHECK (bsp IN ('meta_direct','twilio','google','x_dm','baileys','telegram','telegram_mtproto','smtp'));

ALTER TABLE contact_identities
    DROP CONSTRAINT IF EXISTS contact_identities_kind_check;

ALTER TABLE contact_identities
    ADD CONSTRAINT contact_identities_kind_check
    CHECK (kind IN ('phone','email','ig_psid','fb_psid','x_id','telegram_chat_id'));
