package leads

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestBirthdayApproval_RoundTrip(t *testing.T) {
	pool := testDB(t)
	ctx := context.Background()
	repo := NewRepo(pool, pool)

	var campaignID uuid.UUID
	var studioID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id, studio_id FROM campaigns LIMIT 1`).Scan(&campaignID, &studioID); err != nil {
		t.Skip("Skipping test; no campaign found in DB to attach test lead to")
	}

	dob := time.Date(1995, time.March, 14, 0, 0, 0, 0, time.UTC)
	var leadID uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan, source, status, date_of_birth)
		VALUES ($1, $2, 'Birthday Test Lead', 'Birthday', 'Test', $3, '8888888888', 'General', 'test', 'new', $4)
		RETURNING id
	`, studioID, campaignID, "birthday-repo-test@example.com", dob).Scan(&leadID); err != nil {
		t.Fatalf("seed test lead: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM birthday_approvals WHERE lead_id = $1`, leadID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM leads WHERE id = $1`, leadID)
	})

	// FindLeadsWithBirthdayOn matches month/day regardless of year, and
	// excludes a lead already notified this calendar year.
	found, err := repo.FindLeadsWithBirthdayOn(ctx, studioID, int(time.March), 14, 2026)
	if err != nil {
		t.Fatalf("FindLeadsWithBirthdayOn: %v", err)
	}
	var matched bool
	for _, l := range found {
		if l.ID == leadID {
			matched = true
		}
	}
	if !matched {
		t.Fatalf("FindLeadsWithBirthdayOn did not return seeded lead with matching month/day")
	}

	if err := repo.MarkLeadBirthdayNotifiedYear(ctx, leadID, 2026); err != nil {
		t.Fatalf("MarkLeadBirthdayNotifiedYear: %v", err)
	}
	found, err = repo.FindLeadsWithBirthdayOn(ctx, studioID, int(time.March), 14, 2026)
	if err != nil {
		t.Fatalf("FindLeadsWithBirthdayOn after notify: %v", err)
	}
	for _, l := range found {
		if l.ID == leadID {
			t.Fatalf("FindLeadsWithBirthdayOn still returned lead already notified this year")
		}
	}
	// Next year it's eligible again.
	found, err = repo.FindLeadsWithBirthdayOn(ctx, studioID, int(time.March), 14, 2027)
	if err != nil {
		t.Fatalf("FindLeadsWithBirthdayOn next year: %v", err)
	}
	matched = false
	for _, l := range found {
		if l.ID == leadID {
			matched = true
		}
	}
	if !matched {
		t.Fatalf("FindLeadsWithBirthdayOn should re-include lead for the following year")
	}

	// CreateBirthdayApproval: first call creates, second call (same
	// lead/date) is a no-op thanks to the unique constraint.
	scheduledDate := time.Date(2027, time.March, 14, 0, 0, 0, 0, time.UTC)
	created, err := repo.CreateBirthdayApproval(ctx, studioID, leadID, scheduledDate, "Happy birthday {{lead_first_name}}!", "")
	if err != nil {
		t.Fatalf("CreateBirthdayApproval: %v", err)
	}
	if !created {
		t.Fatalf("CreateBirthdayApproval first call: created = false; want true")
	}
	created, err = repo.CreateBirthdayApproval(ctx, studioID, leadID, scheduledDate, "a different body", "")
	if err != nil {
		t.Fatalf("CreateBirthdayApproval (duplicate): %v", err)
	}
	if created {
		t.Fatalf("CreateBirthdayApproval duplicate call: created = true; want false (unique constraint should no-op)")
	}

	approvals, err := repo.ListBirthdayApprovals(ctx, studioID, BirthdayPending)
	if err != nil {
		t.Fatalf("ListBirthdayApprovals: %v", err)
	}
	var approvalID uuid.UUID
	for _, a := range approvals {
		if a.LeadID == leadID {
			approvalID = a.ID
		}
	}
	if approvalID == uuid.Nil {
		t.Fatalf("ListBirthdayApprovals did not return the created pending approval")
	}

	got, err := repo.GetBirthdayApproval(ctx, studioID, approvalID)
	if err != nil {
		t.Fatalf("GetBirthdayApproval: %v", err)
	}
	if got.Status != BirthdayPending {
		t.Errorf("Status = %q; want pending", got.Status)
	}
	if got.MessageBody != "Happy birthday {{lead_first_name}}!" {
		t.Errorf("MessageBody = %q; want the original un-overwritten body", got.MessageBody)
	}

	// Edit the message without deciding it.
	if err := repo.UpdateBirthdayApprovalMessage(ctx, studioID, approvalID, "Edited message", "https://example.com/cake.png"); err != nil {
		t.Fatalf("UpdateBirthdayApprovalMessage: %v", err)
	}
	got, err = repo.GetBirthdayApproval(ctx, studioID, approvalID)
	if err != nil {
		t.Fatalf("GetBirthdayApproval after edit: %v", err)
	}
	if got.MessageBody != "Edited message" || got.ImageURL != "https://example.com/cake.png" {
		t.Errorf("after edit: body=%q image=%q; want edited values", got.MessageBody, got.ImageURL)
	}
	if got.Status != BirthdayPending {
		t.Errorf("Status after plain edit = %q; want still pending (edit must not decide)", got.Status)
	}

	// Decide it. decided_by references users(id), so a random uuid would
	// violate the FK — pass nil instead, same as "no particular actor",
	// which DecideBirthdayApproval already allows.
	if err := repo.DecideBirthdayApproval(ctx, studioID, approvalID, BirthdayApproved, nil); err != nil {
		t.Fatalf("DecideBirthdayApproval: %v", err)
	}
	got, err = repo.GetBirthdayApproval(ctx, studioID, approvalID)
	if err != nil {
		t.Fatalf("GetBirthdayApproval after decide: %v", err)
	}
	if got.Status != BirthdayApproved {
		t.Errorf("Status after approve = %q; want approved", got.Status)
	}
	if got.DecidedAt == nil {
		t.Errorf("DecidedAt is nil after deciding")
	}

	// ListApprovedBirthdayApprovalsDue finds it once its scheduled_date has
	// arrived (use a far-future "today" param to simulate that day).
	due, err := repo.ListApprovedBirthdayApprovalsDue(ctx, scheduledDate.AddDate(0, 0, 1))
	if err != nil {
		t.Fatalf("ListApprovedBirthdayApprovalsDue: %v", err)
	}
	matched = false
	for _, a := range due {
		if a.ID == approvalID {
			matched = true
		}
	}
	if !matched {
		t.Fatalf("ListApprovedBirthdayApprovalsDue did not return the approved, due approval")
	}

	if err := repo.MarkBirthdayApprovalSent(ctx, approvalID); err != nil {
		t.Fatalf("MarkBirthdayApprovalSent: %v", err)
	}
	got, err = repo.GetBirthdayApproval(ctx, studioID, approvalID)
	if err != nil {
		t.Fatalf("GetBirthdayApproval after mark sent: %v", err)
	}
	if got.Status != BirthdaySent {
		t.Errorf("Status after MarkBirthdayApprovalSent = %q; want sent", got.Status)
	}
}

func TestParseImportDOB(t *testing.T) {
	cases := []struct {
		raw    string
		want   string // formatted back out as YYYY-MM-DD, "" means wantOK=false
		wantOK bool
	}{
		{"1995-03-14", "1995-03-14", true}, // platform's own ISO export format
		{"14/03/1995", "1995-03-14", true}, // Glofox-style DD/MM/YYYY
		{"", "", false},
		{"not a date", "", false},
	}
	for _, c := range cases {
		got, ok := parseImportDOB(c.raw)
		if ok != c.wantOK {
			t.Errorf("parseImportDOB(%q) ok = %v, want %v", c.raw, ok, c.wantOK)
			continue
		}
		if ok && got.Format("2006-01-02") != c.want {
			t.Errorf("parseImportDOB(%q) = %v, want %v", c.raw, got.Format("2006-01-02"), c.want)
		}
	}
}

func TestMapHeaders_RecognizesDateOfBirthColumn(t *testing.T) {
	for _, header := range [][]string{
		{"First Name", "Last Name", "Email", "Phone", "Date of Birth"},
		{"First Name", "Last Name", "Email", "Phone", "DOB"},
	} {
		mapping := mapHeaders(header)
		if got, ok := mapping["dateOfBirth"]; !ok || got != 4 {
			t.Errorf("mapHeaders(%v)[\"dateOfBirth\"] = %d,%v, want 4,true", header, got, ok)
		}
	}
}

func TestImportLeads_PopulatesDateOfBirth(t *testing.T) {
	pool := testDB(t)
	ctx := context.Background()
	repo := NewRepo(pool, pool)
	svc := NewService(repo, nil)

	var campaignID, studioID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id, studio_id FROM campaigns LIMIT 1`).Scan(&campaignID, &studioID); err != nil {
		t.Skip("Skipping test; no campaign found in DB to attach test lead to")
	}

	rows := [][]string{
		{"First Name", "Last Name", "Email", "Phone", "Date of Birth"},
		{"DOB", "Import", "dob-import-test@example.com", "6666666666", "1990-07-04"},
	}
	n, err := svc.ImportLeads(ctx, studioID, campaignID, rows)
	if err != nil {
		t.Fatalf("ImportLeads: %v", err)
	}
	if n != 1 {
		t.Fatalf("ImportLeads imported %d rows; want 1", n)
	}

	// FindLeadByEmail doesn't scan date_of_birth at all (pre-existing, out
	// of scope for this feature) — use GetLead, which does, to check the
	// actually-persisted value.
	var leadID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id FROM leads WHERE studio_id = $1 AND email = $2`, studioID, "dob-import-test@example.com").Scan(&leadID); err != nil {
		t.Fatalf("find imported lead id: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM leads WHERE id = $1`, leadID)
	})
	lead, err := repo.GetLead(ctx, studioID, leadID)
	if err != nil {
		t.Fatalf("GetLead: %v", err)
	}
	if lead.DateOfBirth == nil {
		t.Fatalf("imported lead's DateOfBirth is nil; want 1990-07-04")
	}
	if got := lead.DateOfBirth.Format("2006-01-02"); got != "1990-07-04" {
		t.Errorf("imported lead's DateOfBirth = %s; want 1990-07-04", got)
	}
}

func TestListLeadBirthdays(t *testing.T) {
	pool := testDB(t)
	ctx := context.Background()
	repo := NewRepo(pool, pool)

	var campaignID, studioID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id, studio_id FROM campaigns LIMIT 1`).Scan(&campaignID, &studioID); err != nil {
		t.Skip("Skipping test; no campaign found in DB to attach test lead to")
	}

	dob := time.Date(1992, time.November, 7, 0, 0, 0, 0, time.UTC)
	var withDOB uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan, source, status, date_of_birth)
		VALUES ($1, $2, 'Calendar Test Lead', 'Calendar', 'Test', 'calendar-repo-test@example.com', '5555555555', 'General', 'test', 'member', $3)
		RETURNING id
	`, studioID, campaignID, dob).Scan(&withDOB); err != nil {
		t.Fatalf("seed lead with DOB: %v", err)
	}
	var withoutDOB uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan, source, status)
		VALUES ($1, $2, 'No DOB Lead', 'No', 'DOB', 'no-dob-repo-test@example.com', '4444444444', 'General', 'test', 'new')
		RETURNING id
	`, studioID, campaignID).Scan(&withoutDOB); err != nil {
		t.Fatalf("seed lead without DOB: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM leads WHERE id IN ($1, $2)`, withDOB, withoutDOB)
	})

	birthdays, err := repo.ListLeadBirthdays(ctx, studioID)
	if err != nil {
		t.Fatalf("ListLeadBirthdays: %v", err)
	}

	var found *LeadBirthday
	for i := range birthdays {
		if birthdays[i].LeadID == withDOB {
			found = &birthdays[i]
		}
		if birthdays[i].LeadID == withoutDOB {
			t.Fatalf("ListLeadBirthdays returned a lead with no date_of_birth: %+v", birthdays[i])
		}
	}
	if found == nil {
		t.Fatalf("ListLeadBirthdays did not return the seeded lead with a date_of_birth")
	}
	if found.Month != 11 || found.Day != 7 {
		t.Errorf("Month/Day = %d/%d; want 11/7", found.Month, found.Day)
	}
	if found.Name != "Calendar Test Lead" {
		t.Errorf("Name = %q; want %q", found.Name, "Calendar Test Lead")
	}
	if found.Status != "member" {
		t.Errorf("Status = %q; want member", found.Status)
	}
}

func TestExpireStalePendingBirthdayApprovals(t *testing.T) {
	pool := testDB(t)
	ctx := context.Background()
	repo := NewRepo(pool, pool)

	var campaignID, studioID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id, studio_id FROM campaigns LIMIT 1`).Scan(&campaignID, &studioID); err != nil {
		t.Skip("Skipping test; no campaign found in DB to attach test lead to")
	}

	var leadID uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan, source, status)
		VALUES ($1, $2, 'Expiry Test Lead', 'Expiry', 'Test', 'expiry-repo-test@example.com', '7777777777', 'General', 'test', 'new')
		RETURNING id
	`, studioID, campaignID).Scan(&leadID); err != nil {
		t.Fatalf("seed test lead: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM birthday_approvals WHERE lead_id = $1`, leadID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM leads WHERE id = $1`, leadID)
	})

	yesterday := time.Now().AddDate(0, 0, -1)
	created, err := repo.CreateBirthdayApproval(ctx, studioID, leadID, yesterday, "never approved in time", "")
	if err != nil || !created {
		t.Fatalf("CreateBirthdayApproval: created=%v err=%v", created, err)
	}

	if _, err := repo.ExpireStalePendingBirthdayApprovals(ctx, time.Now()); err != nil {
		t.Fatalf("ExpireStalePendingBirthdayApprovals: %v", err)
	}

	approvals, err := repo.ListBirthdayApprovals(ctx, studioID, BirthdayExpired)
	if err != nil {
		t.Fatalf("ListBirthdayApprovals: %v", err)
	}
	var found bool
	for _, a := range approvals {
		if a.LeadID == leadID {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected the overdue pending approval to be expired, found none in ListBirthdayApprovals(expired)")
	}
}

// TestListApprovedBirthdayApprovalsDue_RespectsStudioSendTime covers the
// per-studio local send-time gate added to ListApprovedBirthdayApprovalsDue
// for messaging.BirthdaySendWorker: a row scheduled for today must wait
// until the studio's configured birthday_send_hour/_minute (evaluated in
// availability_timezone) has passed.
func TestListApprovedBirthdayApprovalsDue_RespectsStudioSendTime(t *testing.T) {
	pool := testDB(t)
	ctx := context.Background()
	repo := NewRepo(pool, pool)

	var campaignID, studioID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id, studio_id FROM campaigns LIMIT 1`).Scan(&campaignID, &studioID); err != nil {
		t.Skip("Skipping test; no campaign found in DB to attach test lead to")
	}

	var origHour, origMinute int
	var origTZ *string
	if err := pool.QueryRow(ctx, `SELECT birthday_send_hour, birthday_send_minute, availability_timezone FROM studios WHERE id = $1`, studioID).
		Scan(&origHour, &origMinute, &origTZ); err != nil {
		t.Fatalf("read original studio send-time settings: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `UPDATE studios SET birthday_send_hour = $2, birthday_send_minute = $3, availability_timezone = $4 WHERE id = $1`,
			studioID, origHour, origMinute, origTZ)
	})
	// Pin to UTC for a deterministic comparison against time.Now().UTC() below.
	if _, err := pool.Exec(ctx, `UPDATE studios SET availability_timezone = 'UTC' WHERE id = $1`, studioID); err != nil {
		t.Fatalf("set studio timezone: %v", err)
	}

	var leadID uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan, source, status)
		VALUES ($1, $2, 'Send Time Test Lead', 'SendTime', 'Test', 'sendtime-repo-test@example.com', '6666666666', 'General', 'test', 'new')
		RETURNING id
	`, studioID, campaignID).Scan(&leadID); err != nil {
		t.Fatalf("seed test lead: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM birthday_approvals WHERE lead_id = $1`, leadID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM leads WHERE id = $1`, leadID)
	})

	today := time.Now().UTC().Truncate(24 * time.Hour)
	created, err := repo.CreateBirthdayApproval(ctx, studioID, leadID, today, "happy birthday", "")
	if err != nil || !created {
		t.Fatalf("CreateBirthdayApproval: created=%v err=%v", created, err)
	}
	if err := repo.DecideBirthdayApproval(ctx, studioID, mustFindApprovalID(ctx, t, pool, leadID), BirthdayApproved, nil); err != nil {
		t.Fatalf("DecideBirthdayApproval: %v", err)
	}

	// Send time always in the past (00:00) — must be included regardless
	// of what time this test happens to run.
	if _, err := pool.Exec(ctx, `UPDATE studios SET birthday_send_hour = 0, birthday_send_minute = 0 WHERE id = $1`, studioID); err != nil {
		t.Fatalf("set send time to 00:00: %v", err)
	}
	due, err := repo.ListApprovedBirthdayApprovalsDue(ctx, today)
	if err != nil {
		t.Fatalf("ListApprovedBirthdayApprovalsDue (00:00): %v", err)
	}
	if !dueContainsLead(due, leadID) {
		t.Fatalf("expected today's approval to be due once send time (00:00) has passed, it wasn't returned")
	}

	// Send time always in the future (23:59) — must be excluded, unless
	// this test happens to run in the last minute of the day.
	nowUTC := time.Now().UTC()
	if nowUTC.Hour() == 23 && nowUTC.Minute() == 59 {
		t.Skip("flaky window: test running in the last minute of the UTC day, skipping the future-exclusion assertion")
	}
	if _, err := pool.Exec(ctx, `UPDATE studios SET birthday_send_hour = 23, birthday_send_minute = 59 WHERE id = $1`, studioID); err != nil {
		t.Fatalf("set send time to 23:59: %v", err)
	}
	due, err = repo.ListApprovedBirthdayApprovalsDue(ctx, today)
	if err != nil {
		t.Fatalf("ListApprovedBirthdayApprovalsDue (23:59): %v", err)
	}
	if dueContainsLead(due, leadID) {
		t.Fatalf("expected today's approval to NOT be due before send time (23:59) has passed, but it was returned")
	}

	// A row from a PRIOR day is outage catch-up and must ignore the
	// send-time gate entirely, even set to the always-future 23:59.
	yesterdayApproval, err := repo.ListApprovedBirthdayApprovalsDue(ctx, today.AddDate(0, 0, 1))
	if err != nil {
		t.Fatalf("ListApprovedBirthdayApprovalsDue (outage catch-up): %v", err)
	}
	if !dueContainsLead(yesterdayApproval, leadID) {
		t.Fatalf("expected an overdue (scheduled_date < today) approval to be due regardless of send-time, outage catch-up broke")
	}
}

func mustFindApprovalID(ctx context.Context, t *testing.T, pool *pgxpool.Pool, leadID uuid.UUID) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id FROM birthday_approvals WHERE lead_id = $1`, leadID).Scan(&id); err != nil {
		t.Fatalf("find approval id for lead %s: %v", leadID, err)
	}
	return id
}

func dueContainsLead(due []BirthdayApproval, leadID uuid.UUID) bool {
	for _, a := range due {
		if a.LeadID == leadID {
			return true
		}
	}
	return false
}
