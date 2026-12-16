package importer

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/projectx/api/internal/integrations/crm"
	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/leads"
)

var (
	ErrNotConnected   = errors.New("studio has no active Glofox connection")
	ErrNeedsAttention = errors.New("glofox connection needs a new login code")
	ErrAlreadyRunning = errors.New("a Glofox import is already running for this studio")
	ErrNoCampaign     = errors.New("studio has no active campaign to attach imported leads to")
)

// Result is what one run did. Counts only — never any person's data.
type Result struct {
	MembersSeen      int
	LeadsSeen        int
	Created          int
	Updated          int
	Unchanged        int
	SkippedNoContact int
	SkippedAmbiguous int
	// Ignored counts skipped people the studio chose to stop being asked about.
	Ignored int
	Failed  int
	// PartialError is set when one of the two lists could not be fetched but
	// the other was imported.
	PartialError string

	// Breakdown (counts only): how people were matched, which statuses
	// existing leads would move to, and what new leads would be created as.
	MatchedBy       map[string]int // "glofox_id" | "email" | "phone"
	StatusChanges   map[string]int // existing leads moved to member / dropped
	CreatedByStatus map[string]int // new leads by status

	// AmbiguousCases lists who was skipped as ambiguous and which existing
	// leads they collided with. It carries personal data, so it is filled ONLY
	// when a caller asks (Syncer.CollectDetails) and is never serialised.
	AmbiguousCases []AmbiguousCase `json:"-"`
}

// AmbiguousCase is one Glofox person who matched more than one existing lead.
type AmbiguousCase struct {
	Reason     string // "email" | "phone": what they collided on
	Person     glofox.Person
	Candidates []leads.ImportIndexRow
}

// State is the last run's outcome, as shown in the studio's settings.
type State struct {
	LastStartedAt    *time.Time `json:"lastStartedAt,omitempty"`
	LastFinishedAt   *time.Time `json:"lastFinishedAt,omitempty"`
	LastStatus       string     `json:"lastStatus"` // "", ok, partial, error
	LastError        string     `json:"lastError,omitempty"`
	MembersSeen      int        `json:"membersSeen"`
	LeadsSeen        int        `json:"leadsSeen"`
	Created          int        `json:"created"`
	Updated          int        `json:"updated"`
	Unchanged        int        `json:"unchanged"`
	SkippedNoContact int        `json:"skippedNoContact"`
	SkippedAmbiguous int        `json:"skippedAmbiguous"`
	Failed           int        `json:"failed"`
	Running          bool       `json:"running"`
}

type Syncer struct {
	crm   *crm.Repo
	leads *leads.Repo
	pool  *pgxpool.Pool
	log   *slog.Logger
	now   func() time.Time
	// testClient, when set, replaces the studio's real Glofox connection —
	// a seam for tests that point the importer at a stub server.
	testClient *glofox.Client
	// CollectDetails makes a run record who was ambiguous (personal data).
	// Off by default; only the review tool turns it on.
	CollectDetails bool
}

func New(crmRepo *crm.Repo, leadsRepo *leads.Repo, pool *pgxpool.Pool, log *slog.Logger) *Syncer {
	return &Syncer{crm: crmRepo, leads: leadsRepo, pool: pool, log: log, now: time.Now}
}

// ---------------------------------------------------------------- locking

type lock struct {
	conn *pgxpool.Conn
	key  string
}

// tryLock takes a cross-process advisory lock so two API instances (or a click
// and the scheduler) never import the same studio at once.
func (s *Syncer) tryLock(ctx context.Context, studioID uuid.UUID) (*lock, error) {
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return nil, fmt.Errorf("acquire connection: %w", err)
	}
	key := "glofox_import:" + studioID.String()
	var ok bool
	if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock(hashtextextended($1, 0))`, key).Scan(&ok); err != nil {
		conn.Release()
		return nil, fmt.Errorf("advisory lock: %w", err)
	}
	if !ok {
		conn.Release()
		return nil, ErrAlreadyRunning
	}
	return &lock{conn: conn, key: key}, nil
}

func (l *lock) release() {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, _ = l.conn.Exec(ctx, `SELECT pg_advisory_unlock(hashtextextended($1, 0))`, l.key)
	l.conn.Release()
}

// ---------------------------------------------------------------- entry points

// SyncStudio imports one studio now and waits for it to finish.
func (s *Syncer) SyncStudio(ctx context.Context, studioID uuid.UUID) (Result, error) {
	lk, err := s.tryLock(ctx, studioID)
	if err != nil {
		return Result{}, err
	}
	defer lk.release()
	return s.run(ctx, studioID, false)
}

// DryRun does everything an import would — reads Glofox, matches, decides —
// but WRITES NOTHING: no lead is created or changed and no sync state saved. It
// returns exactly the counts a real run would produce right now, so a studio's
// first import can be reviewed before it is allowed to touch any data.
func (s *Syncer) DryRun(ctx context.Context, studioID uuid.UUID) (Result, error) {
	return s.run(ctx, studioID, true)
}

// TriggerAsync starts an import in the background (for the "Sync now" button)
// and returns at once. ErrAlreadyRunning means one is in progress.
func (s *Syncer) TriggerAsync(studioID uuid.UUID) error {
	lk, err := s.tryLock(context.Background(), studioID)
	if err != nil {
		return err
	}
	go func() {
		defer lk.release()
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
		defer cancel()
		if _, err := s.run(ctx, studioID, false); err != nil {
			s.log.Warn("Glofox | import failed", "component", "glofox_import", "studio_id", studioID, "error", err.Error())
		}
	}()
	return nil
}

func (s *Syncer) clientFor(ctx context.Context, studioID uuid.UUID) (*glofox.Client, error) {
	if s.testClient != nil {
		return s.testClient, nil
	}
	p, err := s.crm.GetProviderByName(ctx, "Glofox")
	if err != nil {
		return nil, fmt.Errorf("glofox provider: %w", err)
	}
	conn, err := s.crm.GetActiveConnection(ctx, studioID, p.ID)
	if err != nil {
		if errors.Is(err, crm.ErrNotFound) {
			return nil, ErrNotConnected
		}
		return nil, err
	}
	creds, err := s.crm.DecryptCredentials(conn)
	if err != nil {
		return nil, err
	}
	gf := s.crm.GlofoxClient(conn, creds)
	if gf == nil {
		return nil, ErrNeedsAttention
	}
	return gf, nil
}

// ---------------------------------------------------------------- the run

type rowState struct {
	leads.ImportIndexRow
	claimed bool
}

func (s *Syncer) run(ctx context.Context, studioID uuid.UUID, dry bool) (res Result, err error) {
	gf, err := s.clientFor(ctx, studioID)
	if err != nil {
		return Result{}, err
	}
	started := s.now()
	res.MatchedBy, res.StatusChanges, res.CreatedByStatus = map[string]int{}, map[string]int{}, map[string]int{}
	if !dry {
		defer func() { s.saveState(studioID, started, res, err) }()
	}

	members, merr := gf.ListMembers(ctx)
	leadList, lerr := gf.ListLeads(ctx)
	switch {
	case merr != nil && lerr != nil:
		return res, fmt.Errorf("could not read Glofox: members: %v; leads: %v", merr, lerr)
	case merr != nil:
		res.PartialError = "members not imported: " + merr.Error()
	case lerr != nil:
		res.PartialError = "leads not imported: " + lerr.Error()
	}
	res.MembersSeen, res.LeadsSeen = len(members), len(leadList)

	// One person per Glofox id; the members record wins (it carries membership).
	seen := make(map[string]bool, len(members)+len(leadList))
	people := make([]glofox.Person, 0, len(members)+len(leadList))
	for _, group := range [][]glofox.Person{members, leadList} {
		for _, p := range group {
			if p.ID != "" && !seen[p.ID] {
				seen[p.ID] = true
				people = append(people, p)
			}
		}
	}

	index, err := s.leads.ListImportIndex(ctx, studioID)
	if err != nil {
		return res, err
	}
	rows := make([]*rowState, len(index))
	byGID := map[string]*rowState{}
	byEmail := map[string][]*rowState{}
	byPhone := map[string][]*rowState{}
	for i := range index {
		r := &rowState{ImportIndexRow: index[i]}
		rows[i] = r
		if r.GlofoxMemberID != "" {
			byGID[r.GlofoxMemberID] = r
			continue // already tied to a Glofox person: never a match candidate
		}
		if e := normEmail(r.Email); e != "" {
			byEmail[e] = append(byEmail[e], r)
		}
		if k := phoneKey(r.Phone); k != "" {
			byPhone[k] = append(byPhone[k], r)
		}
	}

	ignored, ierr := s.leads.IgnoredGlofoxIDs(ctx, studioID)
	if ierr != nil {
		s.log.Warn("Glofox | could not load ignored review ids", "component", "glofox_import", "error", ierr.Error())
		ignored = map[string]bool{}
	}
	var campaign *leads.Campaign
	now := s.now()
	for _, p := range people {
		if err := ctx.Err(); err != nil {
			return res, err
		}
		row, outcome, how, cands := match(p, byGID, byEmail, byPhone)
		switch outcome {
		case matchAmbiguous:
			if ignored[p.ID] {
				res.Ignored++
				continue
			}
			res.SkippedAmbiguous++
			if s.CollectDetails {
				c := AmbiguousCase{Reason: how, Person: p}
				for _, x := range cands {
					c.Candidates = append(c.Candidates, x.ImportIndexRow)
				}
				res.AmbiguousCases = append(res.AmbiguousCases, c)
			}
			continue
		case matchFound:
			ns, dob, tags, changed := planUpdate(row, p, now)
			if !changed {
				res.Unchanged++
				continue
			}
			if !dry {
				if err := s.leads.ApplyGlofoxMatch(ctx, studioID, row.ID, p.ID, ns, dob, tags); err != nil {
					res.Failed++
					continue
				}
			}
			res.MatchedBy[how]++
			row.claimed, row.GlofoxMemberID = true, p.ID
			row.Tags, row.HasDOB = append(append([]string{}, filterNotOwned(row.Tags)...), tags...), row.HasDOB || dob != nil
			byGID[p.ID] = row
			if ns != nil {
				res.StatusChanges[string(*ns)]++
				row.Status = *ns
			}
			res.Updated++
			continue
		}

		// No existing lead: create one — only if there is a way to reach them.
		email, phone := normEmail(p.Email), cleanPhone(p.Phone)
		if email == "" && phone == "" {
			res.SkippedNoContact++
			continue
		}
		if campaign == nil {
			if campaign, err = s.leads.GetOldestActiveCampaign(ctx, studioID); err != nil || campaign == nil {
				return res, ErrNoCampaign
			}
		}
		status := StatusFor(p, now)
		if dry {
			res.Created++
			res.CreatedByStatus[string(status)]++
			byGID[p.ID] = &rowState{claimed: true}
			continue
		}
		l := newLead(studioID, campaign.ID, p, now)
		// skipAutoContact = true: writes the row and NO outbox rows, so the
		// imported person is never auto-messaged or exported to Sheets.
		if err := s.leads.CreateLeadWithOutbox(ctx, l, "", true); err != nil {
			res.Failed++
			continue
		}
		res.CreatedByStatus[string(status)]++
		nr := &rowState{ImportIndexRow: leads.ImportIndexRow{ID: l.ID, GlofoxMemberID: p.ID, Status: l.Status}, claimed: true}
		byGID[p.ID] = nr
		res.Created++
	}
	return res, nil
}

type matchOutcome int

const (
	matchNone matchOutcome = iota
	matchFound
	matchAmbiguous
)

// match finds the existing lead for a Glofox person: by Glofox id first, then
// by email, then by phone — the last two only against leads not yet tied to
// any Glofox person, only when the first names are compatible, and only when
// exactly one lead qualifies. Two or more is "ambiguous": skipped, never guessed.
func match(p glofox.Person, byGID map[string]*rowState, byEmail, byPhone map[string][]*rowState) (*rowState, matchOutcome, string, []*rowState) {
	if r := byGID[p.ID]; r != nil {
		return r, matchFound, "glofox_id", nil
	}
	pick := func(cands []*rowState) (*rowState, matchOutcome, []*rowState) {
		var ok []*rowState
		for _, c := range cands {
			if !c.claimed && nameCompatible(c.FirstName, p.FirstName) {
				ok = append(ok, c)
			}
		}
		switch len(ok) {
		case 0:
			return nil, matchNone, nil
		case 1:
			return ok[0], matchFound, nil
		}
		return nil, matchAmbiguous, ok
	}
	if e := normEmail(p.Email); e != "" {
		if r, o, c := pick(byEmail[e]); o != matchNone {
			return r, o, "email", c
		}
	}
	if k := phoneKey(p.Phone); k != "" {
		if r, o, c := pick(byPhone[k]); o != matchNone {
			return r, o, "phone", c
		}
	}
	return nil, matchNone, "", nil
}

// ---------------------------------------------------------------- state

func (s *Syncer) saveState(studioID uuid.UUID, started time.Time, r Result, runErr error) {
	status, msg := "ok", ""
	switch {
	case runErr != nil:
		status, msg = "error", runErr.Error()
	case r.PartialError != "" || r.Failed > 0:
		status, msg = "partial", r.PartialError
		if msg == "" {
			msg = fmt.Sprintf("%d people could not be saved", r.Failed)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := s.pool.Exec(ctx, `
		INSERT INTO glofox_sync_state (studio_id, last_started_at, last_finished_at, last_status, last_error,
			members_seen, leads_seen, created_count, updated_count, unchanged_count, skipped_no_contact, skipped_ambiguous, failed_count, updated_at)
		VALUES ($1,$2,now(),$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now())
		ON CONFLICT (studio_id) DO UPDATE SET last_started_at=$2, last_finished_at=now(), last_status=$3, last_error=$4,
			members_seen=$5, leads_seen=$6, created_count=$7, updated_count=$8, unchanged_count=$9,
			skipped_no_contact=$10, skipped_ambiguous=$11, failed_count=$12, updated_at=now()`,
		studioID, started, status, truncate(msg, 500), r.MembersSeen, r.LeadsSeen, r.Created, r.Updated, r.Unchanged,
		r.SkippedNoContact, r.SkippedAmbiguous, r.Failed)
	if err != nil {
		s.log.Warn("Glofox | could not save import state", "component", "glofox_import", "studio_id", studioID, "error", err.Error())
	}
	s.log.Info("Glofox | import finished", "component", "glofox_import", "studio_id", studioID, "status", status,
		"members", r.MembersSeen, "leads", r.LeadsSeen, "created", r.Created, "updated", r.Updated,
		"unchanged", r.Unchanged, "skipped_no_contact", r.SkippedNoContact, "skipped_ambiguous", r.SkippedAmbiguous, "failed", r.Failed)
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// GetState returns the last run's outcome (zero value if it never ran).
func (s *Syncer) GetState(ctx context.Context, studioID uuid.UUID) (State, error) {
	var st State
	err := s.pool.QueryRow(ctx, `
		SELECT last_started_at, last_finished_at, last_status, last_error, members_seen, leads_seen,
		       created_count, updated_count, unchanged_count, skipped_no_contact, skipped_ambiguous, failed_count
		FROM glofox_sync_state WHERE studio_id = $1`, studioID).Scan(
		&st.LastStartedAt, &st.LastFinishedAt, &st.LastStatus, &st.LastError, &st.MembersSeen, &st.LeadsSeen,
		&st.Created, &st.Updated, &st.Unchanged, &st.SkippedNoContact, &st.SkippedAmbiguous, &st.Failed)
	if err != nil && !strings.Contains(err.Error(), "no rows") {
		return st, fmt.Errorf("get sync state: %w", err)
	}
	st.Running = s.isRunning(ctx, studioID)
	return st, nil
}

// isRunning checks the advisory lock without keeping it.
func (s *Syncer) isRunning(ctx context.Context, studioID uuid.UUID) bool {
	lk, err := s.tryLock(ctx, studioID)
	if err != nil {
		return errors.Is(err, ErrAlreadyRunning)
	}
	lk.release()
	return false
}

// BackfillResult is what a date-backfill did (or, for a dry run, would do).
type BackfillResult struct {
	GlofoxPeople int
	WithDate     int
	Moved        int // leads whose created_at was (or would be) moved earlier
}

// BackfillCreatedDates corrects imported leads that were created before the
// importer dated them properly: for every Glofox person with a usable join date
// it moves the matching Glofox-imported lead's created_at back to that date. It
// only moves dates earlier and only touches source "glofox" leads. apply=false
// changes nothing and counts what would move.
func (s *Syncer) BackfillCreatedDates(ctx context.Context, studioID uuid.UUID, apply bool) (BackfillResult, error) {
	var res BackfillResult
	gf, err := s.clientFor(ctx, studioID)
	if err != nil {
		return res, err
	}
	members, merr := gf.ListMembers(ctx)
	leadList, lerr := gf.ListLeads(ctx)
	if merr != nil || lerr != nil {
		// A partial read could only miss some people; but fail loudly rather than
		// claim a complete backfill.
		return res, fmt.Errorf("could not read Glofox: members: %v; leads: %v", merr, lerr)
	}
	seen := map[string]bool{}
	now := s.now()
	for _, group := range [][]glofox.Person{members, leadList} {
		for _, p := range group {
			if p.ID == "" || seen[p.ID] {
				continue
			}
			seen[p.ID] = true
			res.GlofoxPeople++
			d := importDate(p, now)
			if d == nil {
				continue
			}
			res.WithDate++
			moved, err := s.leads.BackfillCreatedAt(ctx, studioID, p.ID, *d, apply)
			if err != nil {
				return res, err
			}
			if moved {
				res.Moved++
			}
		}
	}
	return res, nil
}

// filterNotOwned returns the tags the importer does not own.
func filterNotOwned(tags []string) []string {
	own := map[string]bool{}
	for _, t := range ownedTags(tags) {
		own[t] = true
	}
	var out []string
	for _, t := range tags {
		if !own[t] {
			out = append(out, t)
		}
	}
	return out
}

// newLead builds the lead created for a Glofox person nobody in the platform matches:
// dated by when they joined Glofox, phone in international form, a believable date
// of birth only, tagged from Glofox, and status from Glofox's own.
func newLead(studioID, campaignID uuid.UUID, p glofox.Person, now time.Time) *leads.Lead {
	l := &leads.Lead{
		StudioID: studioID, CampaignID: campaignID,
		Name:      strings.TrimSpace(p.FirstName + " " + p.LastName),
		FirstName: p.FirstName, LastName: p.LastName,
		Email: normEmail(p.Email), Phone: normalizePhone(p.Phone),
		FitnessPlan: p.MembershipName, Source: "glofox",
		Status: StatusFor(p, now), GlofoxMemberID: p.ID,
		DateOfBirth: importDOB(p, now), Tags: glofoxTags(p),
		ImportCreatedAt: importDate(p, now),
	}
	if l.Name == "" {
		l.Name = "Glofox contact"
	}
	return l
}

// planUpdate decides what an import changes on an EXISTING lead that matches p.
// changed is false when there is nothing to write.
func planUpdate(row *rowState, p glofox.Person, now time.Time) (ns *leads.LeadStatus, dob *time.Time, tags []string, changed bool) {
	ns = statusChangeFor(row.Status, p, now)
	if !row.HasDOB {
		dob = importDOB(p, now)
	}
	tags = glofoxTags(p)
	tagsChanged := !sameStrings(ownedTags(row.Tags), tags)
	return ns, dob, tags, row.GlofoxMemberID == "" || ns != nil || dob != nil || tagsChanged
}

// PhoneBackfillResult is what a phone backfill did (or, for a dry run, would do).
type PhoneBackfillResult struct {
	Considered int
	Changed    int
}

// BackfillPhones puts the phone numbers of leads the IMPORTER created (source
// "glofox") into international form, with the same rule new imports use. It never
// touches a lead from any other source, and a number it cannot be sure about is left
// exactly as it is. apply=false changes nothing and counts what would change.
func (s *Syncer) BackfillPhones(ctx context.Context, studioID uuid.UUID, apply bool) (PhoneBackfillResult, error) {
	var res PhoneBackfillResult
	rows, err := s.pool.Query(ctx, `SELECT id, phone FROM leads WHERE studio_id = $1 AND source = 'glofox' AND phone <> ''`, studioID)
	if err != nil {
		return res, fmt.Errorf("list phones: %w", err)
	}
	type fix struct {
		id    uuid.UUID
		phone string
	}
	var fixes []fix
	for rows.Next() {
		var id uuid.UUID
		var phone string
		if err := rows.Scan(&id, &phone); err != nil {
			rows.Close()
			return res, err
		}
		res.Considered++
		if n := normalizePhone(phone); n != phone {
			fixes = append(fixes, fix{id, n})
		}
	}
	rows.Close()
	res.Changed = len(fixes)
	if !apply {
		return res, nil
	}
	for _, f := range fixes {
		if _, err := s.pool.Exec(ctx, `UPDATE leads SET phone = $3 WHERE studio_id = $1 AND id = $2 AND source = 'glofox'`, studioID, f.id, f.phone); err != nil {
			return res, fmt.Errorf("update phone: %w", err)
		}
	}
	return res, nil
}
