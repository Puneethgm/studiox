// Package health provides the readiness check behind GET /health
// (multi-instance-high-availability task 2.1) — a tiny, independently
// testable piece of logic kept separate from cmd/server/main.go so it can
// be unit-tested with stub check functions instead of a real Postgres/
// Redis connection.
package health

import "context"

// Check runs every check in order and returns the first error
// encountered, or nil if every one succeeds (including when there are no
// checks to run at all). Each check gets the same ctx, so a caller
// wrapping ctx with a timeout bounds the whole readiness check, not just
// one dependency.
func Check(ctx context.Context, checks ...func(context.Context) error) error {
	for _, check := range checks {
		if err := check(ctx); err != nil {
			return err
		}
	}
	return nil
}
