package identity

import "testing"

// TestPermissionKeyForPath_KPIDashboard covers studio-kpi-dashboard's
// new /kpi-dashboard endpoint — found missing from the permission
// table while visually verifying the page as a studio_staff user
// (every unmapped path fails closed, denying studio_staff entirely).
// Mapped to "leads", the same key /analytics already uses.
func TestPermissionKeyForPath_KPIDashboard(t *testing.T) {
	keys, ok := permissionKeyForPath("/kpi-dashboard")
	if !ok {
		t.Fatal("expected /kpi-dashboard to be mapped, got no match (fails closed for studio_staff)")
	}
	found := false
	for _, k := range keys {
		if k == "leads" {
			found = true
		}
	}
	if !found {
		t.Errorf("keys = %v, want to include %q", keys, "leads")
	}
}
