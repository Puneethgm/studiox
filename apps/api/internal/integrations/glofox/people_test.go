package glofox

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func membersPage(from, n int) string {
	var items []string
	for i := from; i < from+n; i++ {
		items = append(items, fmt.Sprintf(`{"_id":"m%d","first_name":"F%d","last_name":"L%d","email":"m%d@x.com","phone":"+65 9000 %04d","lead_status":"member","active":true,"source":"MEMBER_APP","created":1797325014,"membership":{"type":"time","status":"active","expiry_date":1893456000,"membership_name":"Gold"}}`, i, i, i, i, i))
	}
	return strings.Join(items, ",")
}

func TestListMembers_PaginatesAndNormalises(t *testing.T) {
	var pages []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		pages = append(pages, r.URL.Query().Get("page"))
		if r.URL.Path != "/2.0/members" || r.URL.Query().Get("limit") != "100" {
			t.Errorf("unexpected request %s", r.URL.String())
		}
		switch r.URL.Query().Get("page") {
		case "1":
			_, _ = fmt.Fprintf(w, `{"has_more":true,"data":[%s]}`, membersPage(0, 100))
		case "2":
			_, _ = fmt.Fprintf(w, `{"has_more":false,"data":[%s]}`, membersPage(100, 37))
		default:
			t.Errorf("fetched past the last page: %s", r.URL.Query().Get("page"))
		}
	}))
	defer srv.Close()
	c := NewWithBaseURL("k", "t", "br1", srv.URL)
	got, err := c.ListMembers(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 137 || strings.Join(pages, ",") != "1,2" {
		t.Fatalf("got %d people over pages %v", len(got), pages)
	}
	p := got[5]
	if p.ID != "m5" || p.FirstName != "F5" || !p.FromMembers || !p.Active || p.LeadStatus != "MEMBER" ||
		p.MembershipType != "time" || p.MembershipStatus != "ACTIVE" || p.MembershipName != "Gold" ||
		p.MembershipExpiry.Unix() != 1893456000 || p.Created.Unix() != 1797325014 {
		t.Fatalf("normalised person wrong: %+v", p)
	}
}

// A full page must always ask for the next one, even if has_more lies.
func TestListMembers_FullPageContinuesEvenIfHasMoreFalse(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("page") == "1" {
			_, _ = fmt.Fprintf(w, `{"has_more":false,"data":[%s]}`, membersPage(0, 100))
			return
		}
		_, _ = fmt.Fprintf(w, `{"has_more":false,"data":[%s]}`, membersPage(100, 3))
	}))
	defer srv.Close()
	got, err := NewWithBaseURL("k", "t", "br1", srv.URL).ListMembers(context.Background())
	if err != nil || len(got) != 103 {
		t.Fatalf("got %d err=%v (a wrong has_more truncated the list)", len(got), err)
	}
}

func TestListMembers_TolerantOfOddShapes(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"has_more":false,"data":[
			{"_id":"a","name":"Solo Name","email":"a@x.com","active":false,"membership":null,"created":"2026-03-04T05:06:07Z"},
			{"_id":"b","first_name":"B","membership":[1,2],"created":1797325014123},
			{"_id":"","first_name":"no id"}]}`))
	}))
	defer srv.Close()
	got, err := NewWithBaseURL("k", "t", "br1", srv.URL).ListMembers(context.Background())
	if err != nil || len(got) != 2 {
		t.Fatalf("got %d err=%v (the id-less record must be skipped, odd shapes must not fail)", len(got), err)
	}
	if got[0].FirstName != "Solo" || got[0].LastName != "Name" || got[0].Active || got[0].Created.Year() != 2026 {
		t.Fatalf("single name / inactive / string date wrong: %+v", got[0])
	}
	if !got[1].Active || got[1].Created.Year() < 2026 || got[1].MembershipType != "" {
		t.Fatalf("active default / millisecond date / array membership wrong: %+v", got[1])
	}
}

// Glofox answers some failures with HTTP 200 + success:false. That must be an
// error, never an empty list that looks like "no members".
func TestListMembers_SuccessFalseIsAnError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"success":false,"message":"Signature is invalid."}`))
	}))
	defer srv.Close()
	got, err := NewWithBaseURL("k", "t", "br1", srv.URL).ListMembers(context.Background())
	if err == nil || len(got) != 0 {
		t.Fatalf("want an error, got %d people err=%v", len(got), err)
	}
}

func TestListMembers_StuckPaginationIsAnError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = fmt.Fprintf(w, `{"has_more":true,"data":[%s]}`, membersPage(0, 100)) // ignores ?page=
	}))
	defer srv.Close()
	if _, err := NewWithBaseURL("k", "t", "br1", srv.URL).ListMembers(context.Background()); err == nil || !strings.Contains(err.Error(), "not advancing") {
		t.Fatalf("want a not-advancing error, got %v", err)
	}
}

func TestListLeads_PaginatesByShortPageNotLinks(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/2.1/branches/br1/leads" {
			t.Errorf("path %s", r.URL.Path)
		}
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		// Glofox rejects a leads page larger than 50 — the stub does too, so a
		// regression to limit=100 fails here the way it failed against the real API.
		if r.URL.Query().Get("limit") != "50" {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"success":false,"message":"The limit may not be greater than 50."}`))
			return
		}
		n := 50
		if page == 2 {
			n = 20
		}
		var items []string
		for i := 0; i < n; i++ {
			items = append(items, fmt.Sprintf(`{"_id":"l%d-%d","first_name":"A","email":"l%d_%d@x.com","lead_status":"lead","source":"WALK_IN","created":"2026-12-01 10:00:00"}`, page, i, page, i))
		}
		// links.next is null on EVERY page (the observed Glofox quirk).
		_, _ = fmt.Fprintf(w, `{"success":true,"data":[%s],"meta":{"pagination":{"links":{"next":null}}}}`, strings.Join(items, ","))
	}))
	defer srv.Close()
	got, err := NewWithBaseURL("k", "t", "br1", srv.URL).ListLeads(context.Background())
	if err != nil || len(got) != 70 {
		t.Fatalf("got %d err=%v", len(got), err)
	}
	if got[0].FromMembers || !got[0].Active || got[0].LeadStatus != "LEAD" || got[0].Created.Year() != 2026 {
		t.Fatalf("lead normalisation wrong: %+v", got[0])
	}
}

func TestListMembers_SessionClientUsesSameCall(t *testing.T) {
	var auth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = r.Header.Get("Authorization")
		_, _ = fmt.Fprintf(w, `{"has_more":false,"data":[%s]}`, membersPage(0, 2))
	}))
	defer srv.Close()
	got, err := NewWithSessionBaseURL(&fakeTokens{current: "good"}, "br1", srv.URL).ListMembers(context.Background())
	if err != nil || len(got) != 2 || auth != "Bearer good" {
		t.Fatalf("got %d err=%v auth=%q", len(got), err, auth)
	}
	_ = time.Now
}
