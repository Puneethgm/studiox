package importer

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/leads"
)

var ErrPersonNotFound = errors.New("that person is no longer in Glofox")

// ReviewCase is one Glofox person the import skipped because they matched more
// than one existing lead, with a proposed resolution the studio can approve.
type ReviewCase struct {
	GlofoxID     string     `json:"glofoxId"`
	Name         string     `json:"name"`
	Email        string     `json:"email"`
	Phone        string     `json:"phone"`
	GlofoxStatus string     `json:"glofoxStatus"`
	Joined       *time.Time `json:"joined,omitempty"`
	CollidedOn   string     `json:"collidedOn"`
	// Kind: LINK (one exact full-name match), LINK_DUPLICATES (several exact
	// matches), LINK_SIMILAR / LINK_SIMILAR_DUPLICATES (same first name, compatible
	// surname) or DECIDE (no confident match — the studio chooses).
	Kind            string             `json:"kind"`
	Why             string             `json:"why"`
	SuggestedLeadID *uuid.UUID         `json:"suggestedLeadId,omitempty"`
	Candidates      []leads.ReviewLead `json:"candidates"`
}

var statusRank = map[string]int{"member": 5, "trial_booked": 4, "contacted": 3, "new": 2, "paused": 1, "dropped": 0}

// propose picks the lead a Glofox person most likely is. It compares FULL names, so
// a parent and child who share an email or phone are never proposed as each other.
func propose(p glofox.Person, cands []leads.ReviewLead) (kind, why string, pick *leads.ReviewLead) {
	gFirst, gLast := letters(p.FirstName), letters(p.LastName)
	gFull := gFirst + gLast
	var strong, medium []leads.ReviewLead
	for _, x := range cands {
		xf, xl := letters(x.FirstName), letters(x.LastName)
		if gFull != "" && (letters(x.Name) == gFull || xf+xl == gFull) {
			strong = append(strong, x)
			continue
		}
		if gFirst != "" && xf == gFirst && (gLast == "" || xl == "" || strings.HasPrefix(gLast, xl) || strings.HasPrefix(xl, gLast)) {
			medium = append(medium, x)
		}
	}
	best := func(g []leads.ReviewLead) *leads.ReviewLead {
		sort.SliceStable(g, func(a, b int) bool {
			if ra, rb := statusRank[g[a].Status], statusRank[g[b].Status]; ra != rb {
				return ra > rb
			}
			if g[a].Conversations != g[b].Conversations {
				return g[a].Conversations > g[b].Conversations
			}
			if g[a].ContactAttempts != g[b].ContactAttempts {
				return g[a].ContactAttempts > g[b].ContactAttempts
			}
			return g[a].Dated.Before(g[b].Dated)
		})
		return &g[0]
	}
	switch {
	case len(strong) == 1:
		return "LINK", "Exactly one of these leads has the same full name.", &strong[0]
	case len(strong) >= 2:
		return "LINK_DUPLICATES", fmt.Sprintf("%d of these leads have the exact same name (duplicates). The furthest-along one is suggested.", len(strong)), best(strong)
	case len(medium) == 1:
		return "LINK_SIMILAR", "One lead has the same first name and a compatible surname. Check the spelling.", &medium[0]
	case len(medium) >= 2:
		return "LINK_SIMILAR_DUPLICATES", fmt.Sprintf("%d leads have the same first name and a compatible surname. The furthest-along is suggested.", len(medium)), best(medium)
	}
	return "DECIDE", "None of these leads has the same full name — they look like different people sharing an email or phone. You choose.", nil
}

// Review lists the skipped people, each with a proposal. It changes nothing.
func (s *Syncer) Review(ctx context.Context, studioID uuid.UUID) ([]ReviewCase, error) {
	prev := s.CollectDetails
	s.CollectDetails = true
	res, err := s.DryRun(ctx, studioID)
	s.CollectDetails = prev
	if err != nil {
		return nil, err
	}
	out := make([]ReviewCase, 0, len(res.AmbiguousCases))
	for _, c := range res.AmbiguousCases {
		ids := make([]uuid.UUID, 0, len(c.Candidates))
		for _, x := range c.Candidates {
			ids = append(ids, x.ID)
		}
		cands, err := s.leads.ReviewDetails(ctx, studioID, ids)
		if err != nil {
			return nil, err
		}
		kind, why, pick := propose(c.Person, cands)
		rc := ReviewCase{
			GlofoxID: c.Person.ID, Name: strings.TrimSpace(c.Person.FirstName + " " + c.Person.LastName),
			Email: c.Person.Email, Phone: c.Person.Phone, GlofoxStatus: c.Person.LeadStatus,
			CollidedOn: c.Reason, Kind: kind, Why: why, Candidates: cands,
		}
		if !c.Person.Created.IsZero() {
			j := c.Person.Created
			rc.Joined = &j
		}
		if pick != nil {
			id := pick.ID
			rc.SuggestedLeadID = &id
		}
		out = append(out, rc)
	}
	return out, nil
}

// LinkItem is one approved decision: link this Glofox person to this lead, and hide
// these duplicate leads (optional).
type LinkItem struct {
	GlofoxID    string      `json:"glofoxId"`
	LeadID      uuid.UUID   `json:"leadId"`
	HideLeadIDs []uuid.UUID `json:"hideLeadIds"`
}

type LinkResult struct {
	Linked int      `json:"linked"`
	Hidden int      `json:"hidden"`
	Errors []string `json:"errors,omitempty"`
}

// glofoxPeople fetches everyone Glofox returns, keyed by Glofox id.
func (s *Syncer) glofoxPeople(ctx context.Context, studioID uuid.UUID) (map[string]glofox.Person, error) {
	gf, err := s.clientFor(ctx, studioID)
	if err != nil {
		return nil, err
	}
	members, merr := gf.ListMembers(ctx)
	leadList, lerr := gf.ListLeads(ctx)
	if merr != nil && lerr != nil {
		return nil, fmt.Errorf("could not read Glofox: members: %v; leads: %v", merr, lerr)
	}
	m := map[string]glofox.Person{}
	for _, g := range [][]glofox.Person{leadList, members} { // members last: it wins
		for _, p := range g {
			if p.ID != "" {
				m[p.ID] = p
			}
		}
	}
	return m, nil
}

// ResolveLinks applies the studio's approved decisions. It holds the same lock as an
// import (they never run at once). Linking writes only what an import writes — the
// Glofox id, a forward status move, a missing date of birth and the Glofox tags —
// and never pushes anything to Glofox. Hiding only ever applies to leads that have no
// conversation and no contact history, and never to the lead being linked.
func (s *Syncer) ResolveLinks(ctx context.Context, studioID uuid.UUID, items []LinkItem, actor *uuid.UUID) (LinkResult, error) {
	var res LinkResult
	lk, err := s.tryLock(ctx, studioID)
	if err != nil {
		return res, err
	}
	defer lk.release()
	people, err := s.glofoxPeople(ctx, studioID)
	if err != nil {
		return res, err
	}
	index, err := s.leads.ListImportIndex(ctx, studioID)
	if err != nil {
		return res, err
	}
	byID := map[uuid.UUID]*rowState{}
	for i := range index {
		byID[index[i].ID] = &rowState{ImportIndexRow: index[i]}
	}
	now := s.now()
	for _, it := range items {
		p, ok := people[it.GlofoxID]
		row := byID[it.LeadID]
		switch {
		case !ok:
			res.Errors = append(res.Errors, it.GlofoxID+": "+ErrPersonNotFound.Error())
			continue
		case row == nil:
			res.Errors = append(res.Errors, it.GlofoxID+": the chosen lead no longer exists")
			continue
		case row.GlofoxMemberID != "" && row.GlofoxMemberID != it.GlofoxID:
			res.Errors = append(res.Errors, it.GlofoxID+": the chosen lead is already linked to a different Glofox person")
			continue
		}
		ns, dob, tags, _ := planUpdate(row, p, now)
		if err := s.leads.ApplyGlofoxMatch(ctx, studioID, row.ID, p.ID, ns, dob, tags); err != nil {
			res.Errors = append(res.Errors, it.GlofoxID+": "+err.Error())
			continue
		}
		res.Linked++
		var hide []uuid.UUID
		for _, h := range it.HideLeadIDs {
			if h != it.LeadID {
				hide = append(hide, h)
			}
		}
		n, err := s.leads.HideLeads(ctx, studioID, hide, actor)
		if err != nil {
			res.Errors = append(res.Errors, it.GlofoxID+": "+err.Error())
		}
		res.Hidden += n
	}
	return res, nil
}

// ResolveCreate creates the Glofox person as a separate new lead.
func (s *Syncer) ResolveCreate(ctx context.Context, studioID uuid.UUID, glofoxID string) error {
	lk, err := s.tryLock(ctx, studioID)
	if err != nil {
		return err
	}
	defer lk.release()
	people, err := s.glofoxPeople(ctx, studioID)
	if err != nil {
		return err
	}
	p, ok := people[glofoxID]
	if !ok {
		return ErrPersonNotFound
	}
	if normEmail(p.Email) == "" && cleanPhone(p.Phone) == "" {
		return errors.New("this person has no email or phone, so a lead cannot be created")
	}
	campaign, err := s.leads.GetOldestActiveCampaign(ctx, studioID)
	if err != nil || campaign == nil {
		return ErrNoCampaign
	}
	return s.leads.CreateLeadWithOutbox(ctx, newLead(studioID, campaign.ID, p, s.now()), "", true)
}

// Ignore stops the importer and the review screen from asking about this person.
func (s *Syncer) Ignore(ctx context.Context, studioID uuid.UUID, glofoxID string, actor *uuid.UUID) error {
	return s.leads.IgnoreGlofoxID(ctx, studioID, glofoxID, actor)
}

// ApproveSuggested links every case whose proposal is a clear one — an exact
// full-name match (LINK, LINK_DUPLICATES). Similar-name and "you decide" cases are
// left for a human, and nothing is hidden by this.
func (s *Syncer) ApproveSuggested(ctx context.Context, studioID uuid.UUID, actor *uuid.UUID) (LinkResult, error) {
	cases, err := s.Review(ctx, studioID)
	if err != nil {
		return LinkResult{}, err
	}
	var items []LinkItem
	for _, c := range cases {
		if (c.Kind == "LINK" || c.Kind == "LINK_DUPLICATES") && c.SuggestedLeadID != nil {
			items = append(items, LinkItem{GlofoxID: c.GlofoxID, LeadID: *c.SuggestedLeadID})
		}
	}
	return s.ResolveLinks(ctx, studioID, items, actor)
}

// HiddenLeads lists the duplicates the review hid, so they can be restored.
func (s *Syncer) HiddenLeads(ctx context.Context, studioID uuid.UUID) ([]leads.HiddenLead, error) {
	return s.leads.ListHiddenLeads(ctx, studioID)
}

// RestoreHidden brings one hidden duplicate back. It only restores a lead the
// Glofox review hid.
func (s *Syncer) RestoreHidden(ctx context.Context, studioID, leadID uuid.UUID) error {
	return s.leads.UnhideLead(ctx, studioID, leadID)
}
