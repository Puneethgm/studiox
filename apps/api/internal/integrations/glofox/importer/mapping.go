// Package importer keeps a studio's lead list in step with its Glofox
// members and leads: it pulls both lists through the studio's own Glofox
// connection (API key or login session), merges them into the existing leads
// without creating duplicates, and records what it did.
//
// Safety rules, deliberate and tested:
//   - Imported people are NEVER handed to the AI auto-contact worker: no
//     outbox rows are written, so importing years of members messages nobody.
//   - Nothing is pushed back to Glofox and nothing is exported to Sheets.
//   - Existing leads only ever gain a Glofox id, or move to Member / Dropped
//     when Glofox says so. Names, notes, tags and funnel statuses are left alone.
//   - An ambiguous match (e.g. a phone number shared by several leads) is
//     skipped, never guessed.
package importer

import (
	"net/mail"
	"sort"
	"strings"
	"time"
	"unicode"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/leads"
)

// StatusFor maps a Glofox person to the platform lead status they would be
// created with. Mirrors the CSV member-export import (Active→member,
// inactive/expired→dropped, trial→trial_booked), using Glofox's own
// lead_status for the finer split the CSV never had.
func StatusFor(p glofox.Person, now time.Time) leads.LeadStatus {
	if p.FromMembers && !p.Active {
		return leads.StatusDropped
	}
	switch p.LeadStatus {
	case "MEMBER":
		// A time-based membership whose end date has passed is over. Pack
		// (num_classes) and pay-as-you-go memberships carry no end date.
		if p.MembershipType == "time" && !p.MembershipExpiry.IsZero() && p.MembershipExpiry.Before(now) {
			return leads.StatusDropped
		}
		return leads.StatusMember
	case "TRIAL":
		return leads.StatusTrialBooked
	default: // LEAD, COLD, WARM, "" …
		return leads.StatusNew
	}
}

// statusChangeFor decides whether Glofox may move an EXISTING lead to a new
// status. Member and Dropped (when Glofox says so) and a FORWARD move to Trial
// booked from New/Contacted — never anything that would overwrite funnel
// progress the studio made in the platform.
func statusChangeFor(existing leads.LeadStatus, p glofox.Person, now time.Time) *leads.LeadStatus {
	want := StatusFor(p, now)
	switch {
	case want == leads.StatusMember && existing != leads.StatusMember:
		return &want
	case want == leads.StatusTrialBooked && (existing == leads.StatusNew || existing == leads.StatusContacted):
		// Glofox says they are on a trial: move a lead that hasn't got that far
		// FORWARD. Never from trial_booked/member/dropped/paused, never backward.
		return &want
	case want == leads.StatusDropped && p.FromMembers && p.LeadStatus == "MEMBER" && existing != leads.StatusDropped:
		// Only someone Glofox knew as a member counts as "dropped"; an
		// inactive prospect is not a lapsed member.
		return &want
	}
	return nil
}

// normEmail lower-cases and validates; "" when absent or not a bare address.
func normEmail(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == "" {
		return ""
	}
	a, err := mail.ParseAddress(s)
	if err != nil || a.Address != s {
		return ""
	}
	return s
}

// cleanPhone keeps digits, spaces, "+" and "-" (same rule as the CSV import).
func cleanPhone(s string) string {
	var b strings.Builder
	for _, r := range s {
		if unicode.IsDigit(r) || r == ' ' || r == '+' || r == '-' {
			b.WriteRune(r)
		}
	}
	return strings.TrimSpace(b.String())
}

// phoneKey is a country-code-agnostic comparison key: the last 8 digits
// ("+65 9123 4567", "91234567" and "6591234567" all match). Anything with
// fewer than 7 digits is too short to identify a person and has no key.
func phoneKey(s string) string {
	var d []rune
	for _, r := range s {
		if unicode.IsDigit(r) {
			d = append(d, r)
		}
	}
	if len(d) < 7 {
		return ""
	}
	if len(d) > 8 {
		d = d[len(d)-8:]
	}
	return string(d)
}

// nameCompatible reports whether two first names could be the same person.
// Blank on either side is compatible (many sheet leads have no name); this
// only exists to stop a parent's lead absorbing their child, who shares the
// parent's email or phone but not their first name.
func nameCompatible(a, b string) bool {
	a, b = strings.ToLower(strings.TrimSpace(a)), strings.ToLower(strings.TrimSpace(b))
	if a == "" || b == "" || a == b {
		return true
	}
	return len(a) >= 3 && len(b) >= 3 && (strings.HasPrefix(a, b) || strings.HasPrefix(b, a))
}

// importDate is the created_at an imported person should carry: the date they
// joined Glofox. nil (meaning "use now") when Glofox gave no usable date — a
// missing one, one before 2000, or one in the future.
func importDate(p glofox.Person, now time.Time) *time.Time {
	t := p.Created
	if t.IsZero() || t.Year() < 2000 || t.After(now) {
		return nil
	}
	return &t
}

// normalizePhone turns Glofox's mixed phone formats into international form so
// every imported number carries its country code: "+65 9123 4567", "91234567" and
// "6591234567" all become "+6591234567". It only converts what it can be sure of
// (Singapore 8-digit numbers and 65-prefixed ones, Malaysian 01… and 60…); any
// other number is kept exactly as given — never guessed.
func normalizePhone(raw string) string {
	cleaned := cleanPhone(raw)
	var d strings.Builder
	for _, r := range cleaned {
		if unicode.IsDigit(r) {
			d.WriteRune(r)
		}
	}
	digits := d.String()
	if digits == "" {
		return cleaned
	}
	trim := strings.TrimSpace(raw)
	switch {
	case strings.HasPrefix(trim, "+"):
		return "+" + digits
	case strings.HasPrefix(digits, "00") && len(digits) > 9:
		return "+" + digits[2:]
	case len(digits) == 8 && strings.ContainsRune("689", rune(digits[0])):
		return "+65" + digits // Singapore: 8 digits starting 6 (landline), 8 or 9 (mobile)
	case len(digits) == 10 && strings.HasPrefix(digits, "65") && strings.ContainsRune("689", rune(digits[2])):
		return "+" + digits
	case strings.HasPrefix(digits, "01") && (len(digits) == 10 || len(digits) == 11):
		return "+60" + digits[1:] // Malaysia mobile written locally
	case strings.HasPrefix(digits, "601") && (len(digits) == 11 || len(digits) == 12):
		return "+" + digits
	}
	return cleaned
}

// importDOB returns Glofox's date of birth only when it is believable. Glofox is
// full of placeholders: 1900s dates, and 1990-01-01 (the neutral date this very
// platform used to send when it pushed leads). Those, and anything impossible,
// return nil — an invented birthday is worse than none.
func importDOB(p glofox.Person, now time.Time) *time.Time {
	b := p.Birth
	if b.IsZero() || b.Year() < 1920 || b.Year() > now.Year()-3 {
		return nil
	}
	if b.Year() == 1990 && b.Month() == time.January && b.Day() == 1 {
		return nil
	}
	d := time.Date(b.Year(), b.Month(), b.Day(), 0, 0, 0, 0, time.UTC)
	return &d
}

// glofoxTagPrefix marks every tag the importer owns. It adds/refreshes only
// these and never touches a tag the studio created itself.
const glofoxTagPrefix = "glofox"

// glofoxTags are the tags a Glofox person gets: that they came from Glofox, their
// Glofox status, the source, the plan, and how they found the studio.
func glofoxTags(p glofox.Person) []string {
	clip := func(s string, n int) string {
		s = strings.ToLower(strings.TrimSpace(strings.ReplaceAll(s, ",", " ")))
		if len(s) > n {
			s = s[:n]
		}
		return strings.TrimSpace(s)
	}
	t := []string{glofoxTagPrefix}
	if p.LeadStatus != "" {
		t = append(t, "glofox:"+strings.ToLower(p.LeadStatus))
	}
	if src := clip(p.Source, 40); src != "" && src != "unknown" {
		t = append(t, "glofox-source:"+src)
	}
	if plan := clip(p.MembershipName, 60); plan != "" {
		t = append(t, "glofox-plan:"+plan)
	}
	if m := clip(p.MarketingSource, 40); m != "" {
		t = append(t, "glofox-marketing:"+m)
	}
	sort.Strings(t)
	return t
}

// ownedTags returns the importer-owned tags from a lead's tag list.
func ownedTags(tags []string) []string {
	var out []string
	for _, x := range tags {
		if x == glofoxTagPrefix || strings.HasPrefix(x, glofoxTagPrefix+":") || strings.HasPrefix(x, glofoxTagPrefix+"-") {
			out = append(out, x)
		}
	}
	sort.Strings(out)
	return out
}

func sameStrings(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// letters lower-cases and keeps letters only, so "Md. Rasel", "MD RASEL" and
// "md rasel" compare equal.
func letters(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if unicode.IsLetter(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}
