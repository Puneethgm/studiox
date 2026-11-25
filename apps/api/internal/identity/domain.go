package identity

import (
	"strings"
	"time"

	"github.com/google/uuid"
)

type Role string

const (
	RoleSuperAdmin  Role = "super_admin"
	RoleStudioAdmin Role = "studio_admin"
	// RoleStudioStaff is a teammate a studio_admin created — the only role
	// subject to permission checks (see RequirePermission). super_admin and
	// studio_admin always bypass them.
	RoleStudioStaff Role = "studio_staff"
)

func (r Role) Valid() bool {
	switch r {
	case RoleSuperAdmin, RoleStudioAdmin, RoleStudioStaff:
		return true
	}
	return false
}

// New studio_staff accounts (and studio admins created by a super-admin) get a
// random one-time password from GenerateTempPassword, never chosen by the creating
// admin and never shared between users. must_reset_password is always true
// alongside it, and every request except logout/me/password is blocked until the
// user changes it (see RequirePasswordSet).

// fullName joins first/last name pointers (either may be nil — only
// studio_staff users collect these; a studio_admin or super_admin may have
// neither set) into one display string, or "" if both are empty. Used to
// personalize transactional email copy.
func fullName(first, last *string) string {
	var parts []string
	if first != nil && *first != "" {
		parts = append(parts, *first)
	}
	if last != nil && *last != "" {
		parts = append(parts, *last)
	}
	return strings.Join(parts, " ")
}

type User struct {
	ID                uuid.UUID
	StudioID          *uuid.UUID // nil for super_admin
	Email             string
	PasswordHash      string
	Role              Role
	Username          *string // set only for studio_staff; unique per studio_id
	FirstName         *string
	LastName          *string
	RoleID            *uuid.UUID // FK to StudioRole; set only for studio_staff
	MustResetPassword bool
	// Active is a reversible login gate, distinct from DeletedAt (a
	// permanent, one-way removal) — toggled from the Users tab; a deactivated
	// user simply can't log in until reactivated. Defaults true.
	Active    bool
	DeletedAt *time.Time
	DeletedBy *uuid.UUID
	CreatedAt time.Time
	UpdatedAt time.Time
	// ThemeMode and AccentColor are the admin UI's account-level appearance
	// preference (see AppShell.tsx's account menu) — not tied to any studio's
	// own brand color, which stays separate.
	ThemeMode   string
	AccentColor string
}

// ValidThemeModes and ValidAccentColors mirror the DB CHECK constraints
// added in 20261116010001_user_appearance_preference.sql and the frontend's
// theme/accents.ts — kept here so updateAppearance can reject bad input
// before it ever reaches Postgres.
var ValidThemeModes = map[string]bool{
	"light": true, "dark": true, "glass-light": true, "glass-dark": true,
}

var ValidAccentColors = map[string]bool{
	"ocean-blue": true, "teal": true, "terracotta": true, "linear-violet": true,
	"warm-paper-forest": true, "boutique-rose": true, "royal-navy": true,
	"burgundy": true, "mustard-gold": true, "plum": true, "copper": true,
	"moss-olive": true, "neon-green": true, "monochrome": true,
}

// StudioRole is a studio-defined bundle of permissions (identity/studio-roles).
type StudioRole struct {
	ID          uuid.UUID
	StudioID    uuid.UUID
	Name        string
	Description string
	// Active is a reversible gate on the whole role — deactivating it blocks
	// login for every user currently assigned to it (checked at login time,
	// same staleness trade-off as everything else in Claims — see jwt.go).
	// Defaults true.
	Active    bool
	CreatedAt time.Time
	UpdatedAt time.Time
	CreatedBy *uuid.UUID
	UpdatedBy *uuid.UUID
}

// Permission is one entry in the fixed, platform-wide catalog — one per
// left-nav section. Studios cannot define their own.
type Permission struct {
	ID    uuid.UUID
	Key   string
	Label string
}
