-- +goose Up
-- Per-studio time-of-day gate for messaging.BirthdaySendWorker — reuses the
-- existing studios.availability_timezone column rather than adding a
-- second per-studio timezone (see leads.BirthdayTemplate /
-- studios.Repo.GetBirthdayTemplate-SetBirthdayTemplate).
ALTER TABLE studios ADD COLUMN birthday_send_hour SMALLINT NOT NULL DEFAULT 9
    CHECK (birthday_send_hour BETWEEN 0 AND 23);
ALTER TABLE studios ADD COLUMN birthday_send_minute SMALLINT NOT NULL DEFAULT 0
    CHECK (birthday_send_minute BETWEEN 0 AND 59);

-- +goose Down
ALTER TABLE studios DROP COLUMN birthday_send_minute;
ALTER TABLE studios DROP COLUMN birthday_send_hour;
