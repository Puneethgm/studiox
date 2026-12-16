package glofox

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Person is one Glofox member or lead, normalised for importing into a
// studio's lead list. It deliberately carries only what the importer needs.
type Person struct {
	ID         string
	FirstName  string
	LastName   string
	Email      string
	Phone      string
	Source     string // Glofox's own origin label (MEMBER_APP, IMPORTS, …)
	LeadStatus string // upper-cased: LEAD, TRIAL, MEMBER, COLD, WARM …
	// Active is Glofox's member "active" flag. Leads have no such flag and are
	// always reported active.
	Active bool
	// FromMembers is true for records of GET /2.0/members (as opposed to the
	// leads endpoint) — only those can mean "was a member, now inactive".
	FromMembers      bool
	MembershipName   string
	MembershipType   string // payg | num_classes | time | …
	MembershipStatus string // ACTIVE | PAUSED | FUTURE | LOCKED | "" …
	// MembershipExpiry is set for time-based memberships; zero otherwise.
	MembershipExpiry time.Time
	Created          time.Time
	// Birth is Glofox's date of birth. Many are placeholders (1900s, 1990-01-01) —
	// the importer decides which to trust; zero when absent/unparseable.
	Birth time.Time
	// MarketingSource / ContactSource record how the person found the studio, when
	// Glofox knows (members.leads.marketing_source / contact_source).
	MarketingSource string
	ContactSource   string
}

const (
	// Page sizes differ per endpoint, measured against the live API: members
	// accepts 100, but leads answers 400 "The limit may not be greater than 50".
	membersPageSize = 100
	leadsPageSize   = 50
	// peopleMaxPages is a runaway guard, not an expected ceiling: 500 pages is
	// 25,000-50,000 people. Past it the list is reported as an error rather
	// than silently truncated.
	peopleMaxPages = 500
)

type rawPerson struct {
	ID         string          `json:"_id"`
	FirstName  string          `json:"first_name"`
	LastName   string          `json:"last_name"`
	Name       string          `json:"name"`
	Email      string          `json:"email"`
	Phone      string          `json:"phone"`
	Source     string          `json:"source"`
	LeadStatus string          `json:"lead_status"`
	Active     *bool           `json:"active"`
	Created    json.RawMessage `json:"created"`
	Membership json.RawMessage `json:"membership"`
	Birth      json.RawMessage `json:"birth"`
	Leads      json.RawMessage `json:"leads"`
}

func (r rawPerson) person(fromMembers bool) Person {
	p := Person{
		ID: r.ID, FirstName: strings.TrimSpace(r.FirstName), LastName: strings.TrimSpace(r.LastName),
		Email: strings.TrimSpace(r.Email), Phone: strings.TrimSpace(r.Phone), Source: r.Source,
		LeadStatus: strings.ToUpper(strings.TrimSpace(r.LeadStatus)),
		Active:     r.Active == nil || *r.Active, FromMembers: fromMembers,
		Created: parseGlofoxTime(r.Created), Birth: parseGlofoxTime(r.Birth),
	}
	var ld struct {
		MarketingSource json.RawMessage `json:"marketing_source"`
		ContactSource   json.RawMessage `json:"contact_source"`
	}
	if len(r.Leads) > 0 && json.Unmarshal(r.Leads, &ld) == nil {
		p.MarketingSource, p.ContactSource = rawString(ld.MarketingSource), rawString(ld.ContactSource)
	}
	if p.FirstName == "" && p.LastName == "" && strings.TrimSpace(r.Name) != "" {
		parts := strings.SplitN(strings.TrimSpace(r.Name), " ", 2)
		p.FirstName = parts[0]
		if len(parts) > 1 {
			p.LastName = parts[1]
		}
	}
	// membership is an object for members, but null/absent for leads (and has
	// been seen as other shapes) — decode leniently, never fail the record.
	var m struct {
		Type           string          `json:"type"`
		Status         string          `json:"status"`
		ExpiryDate     json.RawMessage `json:"expiry_date"`
		MembershipName string          `json:"membership_name"`
		PlanName       string          `json:"plan_name"`
	}
	if len(r.Membership) > 0 && json.Unmarshal(r.Membership, &m) == nil {
		p.MembershipType = m.Type
		p.MembershipStatus = strings.ToUpper(m.Status)
		p.MembershipName = m.MembershipName
		if p.MembershipName == "" {
			p.MembershipName = m.PlanName
		}
		p.MembershipExpiry = parseGlofoxTime(m.ExpiryDate)
	}
	return p
}

// parseGlofoxTime reads Glofox's timestamps, which arrive as unix seconds
// (members), unix milliseconds, or date strings depending on the endpoint.
func parseGlofoxTime(raw json.RawMessage) time.Time {
	s := strings.Trim(strings.TrimSpace(string(raw)), `"`)
	if s == "" || s == "null" {
		return time.Time{}
	}
	if n, err := strconv.ParseInt(s, 10, 64); err == nil && n > 0 {
		if n > 1e11 { // milliseconds
			return time.UnixMilli(n)
		}
		return time.Unix(n, 0)
	}
	for _, layout := range []string{time.RFC3339, "2006-01-02T15:04:05", "2006-01-02 15:04:05", "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t
		}
	}
	return time.Time{}
}

// getJSON GETs path and returns the body, failing on any non-2xx status AND on
// a Glofox {"success":false} body (it answers some failures — bad token, bad
// branch — with HTTP 200), so an error is never mistaken for an empty list.
func (c *Client) getJSON(ctx context.Context, path string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return nil, fmt.Errorf("build request: %w", err)
	}
	c.addAuth(req)
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("glofox request: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("glofox status %d: %s", resp.StatusCode, truncate(string(raw), 200))
	}
	var probe struct {
		Success *bool  `json:"success"`
		Message string `json:"message"`
	}
	if json.Unmarshal(raw, &probe) == nil && probe.Success != nil && !*probe.Success {
		return nil, fmt.Errorf("glofox returned an error: %s", truncate(probe.Message, 200))
	}
	return raw, nil
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// ListMembers pages through GET /2.0/members (every member Glofox returns,
// including trial and prospect people — see Person.LeadStatus).
func (c *Client) ListMembers(ctx context.Context) ([]Person, error) {
	if c == nil {
		return nil, fmt.Errorf("glofox client not configured")
	}
	var all []Person
	prevFirst := ""
	for page := 1; page <= peopleMaxPages; page++ {
		raw, err := c.getJSON(ctx, fmt.Sprintf("/2.0/members?page=%d&limit=%d", page, membersPageSize))
		if err != nil {
			return nil, err
		}
		var out struct {
			Data    []rawPerson `json:"data"`
			HasMore bool        `json:"has_more"`
		}
		if err := json.Unmarshal(raw, &out); err != nil {
			return nil, fmt.Errorf("decode members: %w", err)
		}
		if samePage(out.Data, prevFirst) {
			return nil, fmt.Errorf("glofox members: pagination is not advancing at page %d", page)
		}
		prevFirst = firstID(out.Data)
		for _, r := range out.Data {
			if r.ID != "" {
				all = append(all, r.person(true))
			}
		}
		// Stop only on a short page that also says it is the last: a full page
		// always asks for another, so a wrong has_more can't truncate the list.
		if len(out.Data) == 0 || (!out.HasMore && len(out.Data) < membersPageSize) {
			return all, nil
		}
	}
	return nil, fmt.Errorf("glofox members: more than %d pages, refusing to truncate", peopleMaxPages)
}

// ListLeads pages through GET /2.1/branches/{branch}/leads (prospects).
func (c *Client) ListLeads(ctx context.Context) ([]Person, error) {
	if c == nil {
		return nil, fmt.Errorf("glofox client not configured")
	}
	var all []Person
	prevFirst := ""
	for page := 1; page <= peopleMaxPages; page++ {
		raw, err := c.getJSON(ctx, fmt.Sprintf("/2.1/branches/%s/leads?page=%d&limit=%d", c.branchID, page, leadsPageSize))
		if err != nil {
			return nil, err
		}
		var out struct {
			Data []rawPerson `json:"data"`
		}
		if err := json.Unmarshal(raw, &out); err != nil {
			return nil, fmt.Errorf("decode leads: %w", err)
		}
		if samePage(out.Data, prevFirst) {
			return nil, fmt.Errorf("glofox leads: pagination is not advancing at page %d", page)
		}
		prevFirst = firstID(out.Data)
		for _, r := range out.Data {
			if r.ID != "" {
				all = append(all, r.person(false))
			}
		}
		// links.next is not trusted (it has been seen null on a multi-page
		// list); only a short page ends the list.
		if len(out.Data) < leadsPageSize {
			return all, nil
		}
	}
	return nil, fmt.Errorf("glofox leads: more than %d pages, refusing to truncate", peopleMaxPages)
}

func firstID(d []rawPerson) string {
	if len(d) == 0 {
		return ""
	}
	return d[0].ID
}

// samePage reports whether a page starts with the same record as the previous
// one — the signature of a server that ignores the page parameter.
func samePage(d []rawPerson, prevFirst string) bool {
	return prevFirst != "" && firstID(d) == prevFirst
}

// rawString returns a JSON string value, or "" for null/absent/non-strings.
func rawString(raw json.RawMessage) string {
	var v string
	if len(raw) > 0 && json.Unmarshal(raw, &v) == nil {
		return strings.TrimSpace(v)
	}
	return ""
}
