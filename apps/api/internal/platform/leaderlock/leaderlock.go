// Package leaderlock provides Postgres-advisory-lock-based leader election
// for background workers (multi-instance-high-availability task 1.1). When
// multiple API instances run concurrently, each periodic background worker
// must still execute its work exactly once at a time — this is how.
//
// Session-scoped advisory locks (pg_try_advisory_lock/pg_advisory_unlock)
// are tied to a specific Postgres backend connection, not to a client. A
// connection pooler running in transaction-pooling mode (e.g. PgBouncer,
// used in this project's local dev stack per db.go's PgBouncer-compatibility
// note) can reassign a client's statements to a different backend
// connection between transactions — which would silently "lose" the lock
// without anyone noticing. So every lock here opens and holds its own
// dedicated, unpooled connection via pgx.Connect for as long as it's held,
// completely separate from the shared pgxpool the rest of the app uses.
package leaderlock

import (
	"context"
	"hash/fnv"
	"log/slog"
	"sync"

	"github.com/jackc/pgx/v5"
)

// Elector hands out leader-election status per named worker, each backed
// by its own dedicated Postgres connection and advisory lock key. One
// Elector is constructed per API process (in cmd/server/main.go) and
// shared by every worker.
type Elector struct {
	dsn string
	log *slog.Logger

	mu    sync.Mutex
	locks map[string]*lock
}

// NewElector constructs an Elector that opens its dedicated per-worker
// connections against dsn — the same DSN used for the app's main
// connection pool (cfg.DB.DSN()).
func NewElector(dsn string, log *slog.Logger) *Elector {
	if log == nil {
		log = slog.Default()
	}
	return &Elector{dsn: dsn, log: log, locks: make(map[string]*lock)}
}

// Elected reports whether this process currently holds (or, if not
// already held, successfully just acquired) the leader lock for the
// named worker. Safe to call on every tick: once held, this is a cheap
// in-memory check; while not held, each call retries acquisition.
//
// name identifies the worker and determines its advisory-lock key (via a
// stable hash — see lockKey) — use the same name consistently for a given
// worker across calls and across process restarts.
func (e *Elector) Elected(ctx context.Context, name string) bool {
	e.mu.Lock()
	l, ok := e.locks[name]
	if !ok {
		l = &lock{dsn: e.dsn, key: lockKey(name), log: e.log.With("worker", name)}
		e.locks[name] = l
	}
	e.mu.Unlock()

	return l.elected(ctx)
}

// Close releases and closes every lock's connection. Call during graceful
// shutdown; not required for correctness (a dropped connection releases
// its advisory lock automatically), just avoids leaking connections.
func (e *Elector) Close(ctx context.Context) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, l := range e.locks {
		l.release(ctx)
	}
}

// lockKey derives a stable int64 advisory-lock key from a worker name via
// FNV-1a. Collisions are theoretically possible but astronomically
// unlikely across the handful of worker names this package will ever see
// (64-bit space, well under a hundred distinct names) — an explicit
// manually-maintained key registry would be more collision-proof but is
// one more thing to keep in sync by hand for no real benefit at this
// scale.
func lockKey(name string) int64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(name))
	return signedLockKey(h.Sum64())
}

func signedLockKey(value uint64) int64 {
	const maxInt64 = uint64(1<<63 - 1)
	key := int64(value & maxInt64)
	if value&(1<<63) != 0 {
		return -1<<63 + key
	}
	return key
}

type lock struct {
	dsn string
	key int64
	log *slog.Logger

	mu   sync.Mutex
	conn *pgx.Conn
}

func (l *lock) elected(ctx context.Context) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	if l.conn != nil && !l.conn.IsClosed() {
		return true
	}
	l.conn = nil

	conn, err := pgx.Connect(ctx, l.dsn)
	if err != nil {
		l.log.Warn("leaderlock: dedicated connection failed", "err", err)
		return false
	}

	var acquired bool
	if err := conn.QueryRow(ctx, "SELECT pg_try_advisory_lock($1)", l.key).Scan(&acquired); err != nil {
		l.log.Warn("leaderlock: pg_try_advisory_lock failed", "err", err)
		_ = conn.Close(ctx)
		return false
	}
	if !acquired {
		_ = conn.Close(ctx)
		return false
	}

	l.conn = conn
	l.log.Info("leaderlock: acquired")
	return true
}

func (l *lock) release(ctx context.Context) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.conn == nil {
		return
	}
	_, _ = l.conn.Exec(ctx, "SELECT pg_advisory_unlock($1)", l.key)
	_ = l.conn.Close(ctx)
	l.conn = nil
}
