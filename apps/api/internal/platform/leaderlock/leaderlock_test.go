package leaderlock

import (
	"context"
	"os"
	"testing"
	"time"
)

func TestSignedLockKeyPreservesUint64Bits(t *testing.T) {
	tests := []struct {
		name  string
		value uint64
		want  int64
	}{
		{name: "zero", value: 0, want: 0},
		{name: "maximum signed", value: 1<<63 - 1, want: 1<<63 - 1},
		{name: "minimum signed", value: 1 << 63, want: -1 << 63},
		{name: "maximum unsigned", value: ^uint64(0), want: -1},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := signedLockKey(tt.value); got != tt.want {
				t.Fatalf("signedLockKey(%d) = %d, want %d", tt.value, got, tt.want)
			}
		})
	}
}

// testDSN requires a real reachable Postgres — advisory locks are a
// server-side feature with no meaningful in-memory fake. Set
// LEADERLOCK_TEST_DSN to run these tests; they're skipped otherwise
// (e.g. in environments with no Postgres available), matching this
// repo's existing pattern of integration tests that need real
// disposable infra (see disaster-recovery-automation's CI jobs).
func testDSN(t *testing.T) string {
	t.Helper()
	dsn := os.Getenv("LEADERLOCK_TEST_DSN")
	if dsn == "" {
		t.Skip("LEADERLOCK_TEST_DSN not set — skipping leaderlock integration test")
	}
	return dsn
}

func TestElector_SingleInstanceAcquires(t *testing.T) {
	dsn := testDSN(t)
	ctx := context.Background()

	e := NewElector(dsn, nil)
	defer e.Close(ctx)

	if !e.Elected(ctx, "test-worker-single") {
		t.Fatal("expected the only instance to acquire the lock")
	}
	// Calling again should be a cheap no-op that still reports held.
	if !e.Elected(ctx, "test-worker-single") {
		t.Fatal("expected Elected to keep reporting true once held")
	}
}

func TestElector_TwoInstancesContendForSameKey(t *testing.T) {
	dsn := testDSN(t)
	ctx := context.Background()

	// Two separate Electors simulate two separate API instances contending
	// for the same worker's lock — each opens its own dedicated connection.
	e1 := NewElector(dsn, nil)
	defer e1.Close(ctx)
	e2 := NewElector(dsn, nil)
	defer e2.Close(ctx)

	const worker = "test-worker-contended"

	first := e1.Elected(ctx, worker)
	second := e2.Elected(ctx, worker)

	if !first {
		t.Fatal("expected the first instance to acquire the lock")
	}
	if second {
		t.Fatal("expected the second instance to NOT acquire a lock the first already holds")
	}

	// Release the first instance's lock (simulating that instance dying)
	// and confirm the second instance can now acquire it.
	e1.Close(ctx)

	// Give Postgres a moment to process the connection close / lock release.
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if e2.Elected(ctx, worker) {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("expected the second instance to acquire the lock after the first released it")
}

func TestElector_DifferentWorkersDoNotContend(t *testing.T) {
	dsn := testDSN(t)
	ctx := context.Background()

	e := NewElector(dsn, nil)
	defer e.Close(ctx)

	if !e.Elected(ctx, "test-worker-a") {
		t.Fatal("expected to acquire worker-a's lock")
	}
	if !e.Elected(ctx, "test-worker-b") {
		t.Fatal("expected to acquire worker-b's lock independently of worker-a")
	}
}
