package health

import (
	"context"
	"errors"
	"testing"
)

var (
	errDB    = errors.New("db unreachable")
	errRedis = errors.New("redis unreachable")
)

func ok(context.Context) error        { return nil }
func failDB(context.Context) error    { return errDB }
func failRedis(context.Context) error { return errRedis }

func TestCheck(t *testing.T) {
	cases := []struct {
		name    string
		checks  []func(context.Context) error
		wantErr error
	}{
		{
			name:    "both reachable",
			checks:  []func(context.Context) error{ok, ok},
			wantErr: nil,
		},
		{
			name:    "db unreachable",
			checks:  []func(context.Context) error{failDB, ok},
			wantErr: errDB,
		},
		{
			name:    "redis unreachable",
			checks:  []func(context.Context) error{ok, failRedis},
			wantErr: errRedis,
		},
		{
			name:    "both unreachable — reports the first failure",
			checks:  []func(context.Context) error{failDB, failRedis},
			wantErr: errDB,
		},
		{
			name:    "no checks at all",
			checks:  nil,
			wantErr: nil,
		},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := Check(context.Background(), c.checks...)
			if c.wantErr == nil {
				if err != nil {
					t.Fatalf("Check() = %v, want nil", err)
				}
				return
			}
			if !errors.Is(err, c.wantErr) {
				t.Fatalf("Check() = %v, want %v", err, c.wantErr)
			}
		})
	}
}
