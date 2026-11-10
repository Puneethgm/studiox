-- +goose Up
-- Lead birthday reminders: a studio sets a per-studio WhatsApp template
-- (+ optional image), gets a 1-day-early email listing tomorrow's birthday
-- leads, approves/edits/rejects each one, and only approved ones actually
-- send on the day — see leads.BirthdayApprovalWorker / messaging's
-- BirthdaySendWorker.

ALTER TABLE studios ADD COLUMN birthday_message_template TEXT;
ALTER TABLE studios ADD COLUMN birthday_message_image_url TEXT;

-- NULL means "never sent a birthday message". Storing the YEAR (not a
-- timestamp) because this is a once-per-calendar-year dedupe that must
-- naturally re-arm every year without a separate reset job.
ALTER TABLE leads ADD COLUMN birthday_last_notified_year INTEGER;

CREATE TABLE birthday_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    studio_id UUID NOT NULL REFERENCES studios(id),
    lead_id UUID NOT NULL REFERENCES leads(id),
    scheduled_date DATE NOT NULL,
    message_body TEXT NOT NULL,
    image_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'sent', 'expired')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ,
    decided_by UUID REFERENCES users(id),
    -- One row per lead per scheduled day — BirthdayApprovalWorker checks
    -- this before inserting so a restart/re-run never duplicates a pending
    -- approval for the same lead's same birthday.
    UNIQUE (lead_id, scheduled_date)
);

-- Backs the approval-queue listing (GET /birthday-approvals?status=pending)
-- and BirthdaySendWorker's "approved rows due today" scan.
CREATE INDEX idx_birthday_approvals_studio_status ON birthday_approvals (studio_id, status);

-- +goose Down
DROP TABLE birthday_approvals;
ALTER TABLE leads DROP COLUMN birthday_last_notified_year;
ALTER TABLE studios DROP COLUMN birthday_message_image_url;
ALTER TABLE studios DROP COLUMN birthday_message_template;
