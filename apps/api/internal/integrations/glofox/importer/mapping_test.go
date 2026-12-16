package importer

import (
	"testing"
	"time"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/leads"
)

var now = time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)

func TestStatusFor(t *testing.T) {
	past, future := now.Add(-48*time.Hour), now.Add(48*time.Hour)
	cases := []struct {
		name string
		p    glofox.Person
		want leads.LeadStatus
	}{
		{"active member", glofox.Person{FromMembers: true, Active: true, LeadStatus: "MEMBER", MembershipType: "payg"}, leads.StatusMember},
		{"paused member is still a member", glofox.Person{FromMembers: true, Active: true, LeadStatus: "MEMBER", MembershipStatus: "PAUSED", MembershipType: "time", MembershipExpiry: future}, leads.StatusMember},
		{"pack member with no end date", glofox.Person{FromMembers: true, Active: true, LeadStatus: "MEMBER", MembershipType: "num_classes"}, leads.StatusMember},
		{"time membership that ended", glofox.Person{FromMembers: true, Active: true, LeadStatus: "MEMBER", MembershipType: "time", MembershipExpiry: past}, leads.StatusDropped},
		{"inactive member account", glofox.Person{FromMembers: true, Active: false, LeadStatus: "MEMBER"}, leads.StatusDropped},
		{"trial", glofox.Person{FromMembers: true, Active: true, LeadStatus: "TRIAL"}, leads.StatusTrialBooked},
		{"prospect", glofox.Person{FromMembers: true, Active: true, LeadStatus: "LEAD"}, leads.StatusNew},
		{"warm/cold prospects", glofox.Person{FromMembers: true, Active: true, LeadStatus: "COLD"}, leads.StatusNew},
		{"unknown value is just a prospect", glofox.Person{Active: true, LeadStatus: "SOMETHING_NEW"}, leads.StatusNew},
		{"leads-endpoint person (no active flag semantics)", glofox.Person{FromMembers: false, Active: true, LeadStatus: "LEAD"}, leads.StatusNew},
	}
	for _, c := range cases {
		if got := StatusFor(c.p, now); got != c.want {
			t.Errorf("%s: got %q want %q", c.name, got, c.want)
		}
	}
}

// Glofox may only move an existing lead to Member/Dropped, or FORWARD to Trial booked.
func TestStatusChangeFor_NeverOverwritesFunnelProgress(t *testing.T) {
	member := glofox.Person{FromMembers: true, Active: true, LeadStatus: "MEMBER"}
	trial := glofox.Person{FromMembers: true, Active: true, LeadStatus: "TRIAL"}
	prospect := glofox.Person{FromMembers: true, Active: true, LeadStatus: "LEAD"}
	lapsed := glofox.Person{FromMembers: true, Active: false, LeadStatus: "MEMBER"}
	inactiveProspect := glofox.Person{FromMembers: true, Active: false, LeadStatus: "LEAD"}

	for _, existing := range []leads.LeadStatus{leads.StatusNew, leads.StatusContacted, leads.StatusTrialBooked, leads.StatusDropped, leads.StatusPaused} {
		if got := statusChangeFor(existing, member, now); got == nil || *got != leads.StatusMember {
			t.Errorf("a Glofox member must become member from %q, got %v", existing, got)
		}
	}
	if statusChangeFor(leads.StatusMember, member, now) != nil {
		t.Error("already a member: no change")
	}
	// Trial: only FORWARD, from a lead that has not reached the trial stage.
	for _, existing := range []leads.LeadStatus{leads.StatusNew, leads.StatusContacted} {
		if got := statusChangeFor(existing, trial, now); got == nil || *got != leads.StatusTrialBooked {
			t.Errorf("a Glofox trial must move %q forward to trial_booked, got %v", existing, got)
		}
	}
	for _, existing := range []leads.LeadStatus{leads.StatusTrialBooked, leads.StatusMember, leads.StatusDropped, leads.StatusPaused} {
		if got := statusChangeFor(existing, trial, now); got != nil {
			t.Errorf("a Glofox trial must never move %q (not forward), got %q", existing, *got)
		}
	}
	// A plain prospect never changes anything.
	for _, existing := range []leads.LeadStatus{leads.StatusNew, leads.StatusContacted, leads.StatusTrialBooked, leads.StatusMember, leads.StatusDropped} {
		if got := statusChangeFor(existing, prospect, now); got != nil {
			t.Errorf("a Glofox prospect must never change an existing %q lead, got %q", existing, *got)
		}
	}
	if got := statusChangeFor(leads.StatusMember, lapsed, now); got == nil || *got != leads.StatusDropped {
		t.Errorf("a lapsed member must drop, got %v", got)
	}
	if statusChangeFor(leads.StatusContacted, inactiveProspect, now) != nil {
		t.Error("an inactive PROSPECT is not a lapsed member and must not drop an existing lead")
	}
}

func TestNormalizePhone(t *testing.T) {
	cases := map[string]string{
		"+65 9123 4567": "+6591234567", "91234567": "+6591234567", "6591234567": "+6591234567",
		"+65-9123-4567": "+6591234567", "81234567": "+6581234567", "61234567": "+6561234567",
		"0123456789": "+60123456789", "01123456789": "+601123456789", "60123456789": "+60123456789",
		"0065 9123 4567": "+6591234567", "+44 7700 900123": "+447700900123",
		"71234567":       "71234567", // 8 digits starting 7: not a Singapore number — left alone
		"12345":          "12345",    // too short to know
		"":               "",
		"(65) 9123 4567": "+6591234567",
	}
	for in, want := range cases {
		if got := normalizePhone(in); got != want {
			t.Errorf("normalizePhone(%q) = %q, want %q", in, got, want)
		}
	}
	// A normalised number must still match the same person by phoneKey.
	if phoneKey(normalizePhone("91234567")) != phoneKey("+65 9123 4567") {
		t.Error("normalising must not change which person a number matches")
	}
}

func TestImportDOB(t *testing.T) {
	d := func(y int, m time.Month, day int) glofox.Person {
		return glofox.Person{Birth: time.Date(y, m, day, 0, 0, 0, 0, time.UTC)}
	}
	if got := importDOB(d(1992, 5, 17), now); got == nil || got.Format("2006-01-02") != "1992-05-17" {
		t.Errorf("a real date of birth must be kept, got %v", got)
	}
	for name, p := range map[string]glofox.Person{
		"zero":                   {},
		"placeholder 1990-01-01": d(1990, 1, 1),
		"1900s placeholder":      d(1905, 3, 4),
		"before 1920":            d(1919, 12, 31),
		"future / newborn":       d(now.Year(), 1, 1),
		"2020s":                  d(2024, 6, 1),
	} {
		if got := importDOB(p, now); got != nil {
			t.Errorf("%s must not be imported, got %v", name, got)
		}
	}
	if importDOB(d(1990, 1, 2), now) == nil {
		t.Error("only the exact 1990-01-01 placeholder is rejected, not other 1990 dates")
	}
}

func TestGlofoxTags(t *testing.T) {
	got := glofoxTags(glofox.Person{LeadStatus: "MEMBER", Source: "MEMBER_APP", MembershipName: "No Limits, Fortnightly", MarketingSource: "Instagram"})
	want := []string{"glofox", "glofox-marketing:instagram", "glofox-plan:no limits  fortnightly", "glofox-source:member_app", "glofox:member"}
	if !sameStrings(got, want) {
		t.Errorf("tags = %v, want %v", got, want)
	}
	if got := glofoxTags(glofox.Person{LeadStatus: "LEAD", Source: "UNKNOWN"}); !sameStrings(got, []string{"glofox", "glofox:lead"}) {
		t.Errorf("an UNKNOWN source must not become a tag: %v", got)
	}
	// ownedTags / filterNotOwned split the importer's tags from the studio's own.
	mixed := []string{"vip", "glofox", "glofox:lead", "glofox-plan:x", "glofoxy-not-ours", "referral"}
	if o := ownedTags(mixed); !sameStrings(o, []string{"glofox", "glofox-plan:x", "glofox:lead"}) {
		t.Errorf("owned = %v", o)
	}
	if k := filterNotOwned(mixed); !sameStrings(k, []string{"vip", "glofoxy-not-ours", "referral"}) {
		t.Errorf("kept = %v", k)
	}
}

func TestPhoneKey(t *testing.T) {
	same := []string{"+65 9123 4567", "91234567", "6591234567", "+65-9123-4567", "(65) 9123 4567"}
	for _, s := range same {
		if phoneKey(s) != "91234567" {
			t.Errorf("phoneKey(%q) = %q", s, phoneKey(s))
		}
	}
	if phoneKey("12345") != "" || phoneKey("") != "" || phoneKey("n/a") != "" {
		t.Error("too-short / empty phones must have no key")
	}
	if phoneKey("+65 9123 4567") == phoneKey("+65 9123 4568") {
		t.Error("different numbers must not share a key")
	}
}

func TestNormEmailAndCleanPhone(t *testing.T) {
	if normEmail("  Foo@Bar.COM ") != "foo@bar.com" {
		t.Error("lower/trim")
	}
	for _, bad := range []string{"", "not an email", "Name <a@b.com>", "a@"} {
		if normEmail(bad) != "" {
			t.Errorf("normEmail(%q) should be empty", bad)
		}
	}
	if cleanPhone(" +65 (9123)-4567 ext.") != "+65 9123-4567" {
		t.Errorf("cleanPhone = %q", cleanPhone(" +65 (9123)-4567 ext."))
	}
}

func TestNameCompatible(t *testing.T) {
	yes := [][2]string{{"Alice", "alice"}, {"", "Bob"}, {"Bob", ""}, {"Jonathan", "Jon"}, {" Sam ", "sam"}}
	no := [][2]string{{"Parent", "Kid"}, {"Anna", "Hannah"}, {"Al", "Alex"}}
	for _, p := range yes {
		if !nameCompatible(p[0], p[1]) {
			t.Errorf("%q / %q should be compatible", p[0], p[1])
		}
	}
	for _, p := range no {
		if nameCompatible(p[0], p[1]) {
			t.Errorf("%q / %q should NOT be compatible", p[0], p[1])
		}
	}
}

func TestMatch_IDFirstThenEmailThenPhone_AndAmbiguity(t *testing.T) {
	mk := func(id, gid, first string) *rowState {
		r := &rowState{}
		r.GlofoxMemberID, r.FirstName = gid, first
		_ = id
		return r
	}
	byEmail := map[string][]*rowState{}
	byPhone := map[string][]*rowState{}
	byGID := map[string]*rowState{}

	idRow := mk("1", "G1", "Zed")
	byGID["G1"] = idRow
	emailRow := mk("2", "", "Eve")
	byEmail["eve@x.com"] = []*rowState{emailRow}
	phoneRow := mk("3", "", "Pat")
	byPhone["91234567"] = []*rowState{phoneRow}
	twinA, twinB := mk("4", "", "Dan"), mk("5", "", "Dan")
	byPhone["81112222"] = []*rowState{twinA, twinB}

	if r, o, _, _ := match(glofox.Person{ID: "G1", Email: "other@x.com"}, byGID, byEmail, byPhone); o != matchFound || r != idRow {
		t.Error("the Glofox id must win over email/phone")
	}
	if r, o, _, _ := match(glofox.Person{ID: "N", Email: "Eve@X.com", FirstName: "Eve"}, byGID, byEmail, byPhone); o != matchFound || r != emailRow {
		t.Error("email match")
	}
	if r, o, _, _ := match(glofox.Person{ID: "N", Phone: "+65 9123 4567", FirstName: "Pat"}, byGID, byEmail, byPhone); o != matchFound || r != phoneRow {
		t.Error("phone match across formats")
	}
	// A different person sharing the phone (a family member) is NOT merged in.
	if _, o, _, _ := match(glofox.Person{ID: "N", Phone: "91234567", FirstName: "Kid"}, byGID, byEmail, byPhone); o != matchNone {
		t.Error("a different first name on a shared phone must not match")
	}
	// Two equally good candidates: refuse to guess.
	if _, o, _, _ := match(glofox.Person{ID: "N", Phone: "81112222", FirstName: "Dan"}, byGID, byEmail, byPhone); o != matchAmbiguous {
		t.Error("two candidates must be ambiguous")
	}
	// A lead already tied to another Glofox person is never a candidate.
	emailRow.claimed = true
	if _, o, _, _ := match(glofox.Person{ID: "N", Email: "eve@x.com", FirstName: "Eve"}, byGID, byEmail, byPhone); o != matchNone {
		t.Error("a claimed lead must not match a second person")
	}
}
