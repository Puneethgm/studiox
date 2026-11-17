#!/usr/bin/env bash
#
# Scripted unit check for the dead-man's-switch threshold comparison in
# lib/heartbeat.sh (disaster-recovery-automation task 6.4) — feeds it
# synthetic timestamps right at the 36-hour boundary and asserts the
# stale/fresh classification, the same way retention_policy_check.sh
# and backup_encryption_check.sh are standalone, no-external-services
# round-trip checks.

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/heartbeat.sh
. "${DEPLOY_DIR}/lib/heartbeat.sh"

FAILED=0
NOW=$(date -u -d "2026-11-17T12:00:00" +%s)
THRESHOLD=36

assert_fresh() {
  local description="$1" timestamp="$2"
  if heartbeat_is_stale "${timestamp}" "${THRESHOLD}" "${NOW}"; then
    echo "FAIL: ${description} — expected fresh, got stale" >&2
    FAILED=1
  else
    echo "OK: ${description}"
  fi
}

assert_stale() {
  local description="$1" timestamp="$2"
  if heartbeat_is_stale "${timestamp}" "${THRESHOLD}" "${NOW}"; then
    echo "OK: ${description}"
  else
    echo "FAIL: ${description} — expected stale, got fresh" >&2
    FAILED=1
  fi
}

# NOW is 2026-11-17T12:00:00Z. 36h before that is 2026-11-16T00:00:00Z.
assert_fresh "just inside the boundary (1s newer than 36h ago)"  "2026-11-16T00:00:01+00:00"
assert_stale "just outside the boundary (1s older than 36h ago)" "2026-11-15T23:59:59+00:00"
assert_fresh "well within the window (1 hour ago)"               "2026-11-17T11:00:00+00:00"
assert_stale "well past the window (5 days ago)"                 "2026-11-12T12:00:00+00:00"
assert_fresh "exactly now"                                       "2026-11-17T12:00:00+00:00"
assert_fresh "exactly at the 36h cutoff instant"                 "2026-11-16T00:00:00+00:00"

if [ "${FAILED}" -ne 0 ]; then
  echo "FAILED: backup heartbeat threshold check" >&2
  exit 1
fi
echo "OK: backup heartbeat threshold check — all assertions passed"
