#!/usr/bin/env bash
#
# Scripted unit check for the tiered-retention keep-set logic in
# lib/retention.sh (disaster-recovery-automation task 5.3) — feeds it a
# synthetic list of timestamped filenames spanning more than 12 weeks
# and asserts the keep-set matches "all of the last 14 days, plus one
# per ISO week for the 12 weeks before that," including the ISO-week
# boundary. Meant to run in CI (see .github/workflows/security.yml) or
# as a pre-deploy check, matching backup_encryption_check.sh's existing
# pattern of a standalone, no-external-services round-trip check.

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/retention.sh
. "${DEPLOY_DIR}/lib/retention.sh"

FAILED=0

assert_eq() {
  local description="$1" expected="$2" actual="$3"
  if [ "${expected}" != "${actual}" ]; then
    echo "FAIL: ${description} — expected [${expected}] got [${actual}]" >&2
    FAILED=1
  else
    echo "OK: ${description}"
  fi
}

# --- Test 1: 121 days of daily backups, one per day ---
# Expect: 15 files within the 14-day daily window (today back 14 days
# inclusive) + 1 sole survivor for the partial week immediately before
# that window + 12 historical weekly keepers = 28 kept, 93 deleted.
NOW=$(date -u -d "2026-11-17" +%s)
FILES=()
for i in $(seq 0 120); do
  d=$(date -u -d "2026-11-17 -${i} days" +%Y%m%d)
  FILES+=("backups/${d}_030000Z.sql.gz.enc")
done
DELETED=$(retention_to_delete 14 12 "${NOW}" "${FILES[@]}")
DELETED_COUNT=$(printf '%s\n' "${DELETED}" | grep -c . || true)
KEPT_COUNT=$(( ${#FILES[@]} - DELETED_COUNT ))
assert_eq "121 daily backups: total deleted count" "93" "${DELETED_COUNT}"
assert_eq "121 daily backups: total kept count" "28" "${KEPT_COUNT}"

# --- Test 2: within the 14-day window, every file survives regardless
# of day-of-week ---
WITHIN_14=()
for i in $(seq 0 13); do
  d=$(date -u -d "2026-11-17 -${i} days" +%Y%m%d)
  WITHIN_14+=("backups/${d}_030000Z.sql.gz.enc")
done
DELETED_WITHIN_14=$(retention_to_delete 14 12 "${NOW}" "${WITHIN_14[@]}")
assert_eq "all 14 recent daily backups survive" "" "${DELETED_WITHIN_14}"

# --- Test 3: two backups in the same ISO week, both past the 14-day
# window — only the oldest of the two should survive ---
# 2026-08-20 and 2026-08-22 are both in ISO week 2026-34.
PAIR=("backups/20260820_030000Z.sql.gz.enc" "backups/20260822_030000Z.sql.gz.enc")
DELETED_PAIR=$(retention_to_delete 14 12 "${NOW}" "${PAIR[@]}")
assert_eq "same-week pair: only the newer one is deleted" "backups/20260822_030000Z.sql.gz.enc" "${DELETED_PAIR}"

# --- Test 4: order independence — the same pair, reversed input order,
# must produce the same keep-set ---
PAIR_REVERSED=("backups/20260822_030000Z.sql.gz.enc" "backups/20260820_030000Z.sql.gz.enc")
DELETED_PAIR_REVERSED=$(retention_to_delete 14 12 "${NOW}" "${PAIR_REVERSED[@]}")
assert_eq "same-week pair, reversed input order: same result" "backups/20260822_030000Z.sql.gz.enc" "${DELETED_PAIR_REVERSED}"

# --- Test 5: a backup older than the 12-week weekly window (98 days)
# is deleted outright, not kept as any week's survivor ---
FAR=("backups/20260101_030000Z.sql.gz.enc")
DELETED_FAR=$(retention_to_delete 14 12 "${NOW}" "${FAR[@]}")
assert_eq "backup past the 12-week weekly window is deleted" "backups/20260101_030000Z.sql.gz.enc" "${DELETED_FAR}"

# --- Test 6: label-prefixed filenames (the backup_volumes.sh
# convention) parse the same way as unprefixed ones ---
LABELED=("backups/uploads_20260820_030000Z.tar.gz.enc" "backups/uploads_20260822_030000Z.tar.gz.enc")
DELETED_LABELED=$(retention_to_delete 14 12 "${NOW}" "${LABELED[@]}")
assert_eq "label-prefixed same-week pair: only the newer one is deleted" "backups/uploads_20260822_030000Z.tar.gz.enc" "${DELETED_LABELED}"

# --- Test 7: a filename with no recognizable timestamp is never
# deleted (fails closed, not guessed at) ---
UNRECOGNIZED=("backups/not-a-timestamp.sql.gz.enc")
DELETED_UNRECOGNIZED=$(retention_to_delete 14 12 "${NOW}" "${UNRECOGNIZED[@]}")
assert_eq "unrecognized filename is never deleted" "" "${DELETED_UNRECOGNIZED}"

if [ "${FAILED}" -ne 0 ]; then
  echo "FAILED: retention policy check" >&2
  exit 1
fi
echo "OK: retention policy check — all assertions passed"
