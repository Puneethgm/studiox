#!/usr/bin/env bash
#
# Automated quarterly restore-test job (platform-security-hardening
# task 6.3; extended by disaster-recovery-automation task 4.1 to also
# cover the uploads_data/wa_auth_data volume backups, not just the
# database). Decrypts the most recent backup for each of the three data
# classes (db, uploads, wa_auth) and restores/extracts it into a scratch
# location (never a live volume or the real database), reporting a
# distinct pass/fail per data class. Installed into crontab by
# deploy/setup-ec2.sh (quarterly: 1st of Jan/Apr/Jul/Oct, 04:00 UTC) —
# see deploy/README.md.
#
# Usage: ./restore_test.sh <db-backup-file.sql.gz.enc>
#
# The DB backup file may be given explicitly (defaults to the newest in
# backups/); the uploads/wa_auth checks always use the newest matching
# backups/{uploads,wa_auth}_*.tar.gz.enc file — there's no equivalent
# override for those today since this is a drill, not a real restore.

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${DEPLOY_DIR}"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

BACKUP_FILE="${1:-}"
if [ -z "${BACKUP_FILE}" ]; then
  BACKUP_FILE=$(ls -t backups/*.sql.gz.enc 2>/dev/null | head -1)
fi
if [ -z "${BACKUP_FILE}" ] || [ ! -f "${BACKUP_FILE}" ]; then
  echo "No backup file found/given — nothing to restore-test" >&2
  exit 1
fi
if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo "BACKUP_ENCRYPTION_KEY is not set — cannot decrypt ${BACKUP_FILE}" >&2
  exit 1
fi

# shellcheck source=lib/crypto.sh
. "${DEPLOY_DIR}/lib/crypto.sh"

SCRATCH_DB="restore_test_scratch"
TMP_SQL="$(mktemp)"
trap 'rm -f "${TMP_SQL}"' EXIT

echo "[$(date -u +%FT%TZ)] decrypting ${BACKUP_FILE}"
crypto_decrypt_to_stdout "${BACKUP_FILE}" | gunzip -c > "${TMP_SQL}"

echo "[$(date -u +%FT%TZ)] (re)creating scratch database ${SCRATCH_DB}"
docker compose exec -T postgres sh -c \
  "psql -U \"\$POSTGRES_USER\" -d postgres -c \"DROP DATABASE IF EXISTS ${SCRATCH_DB}\" && \
   psql -U \"\$POSTGRES_USER\" -d postgres -c \"CREATE DATABASE ${SCRATCH_DB}\""

echo "[$(date -u +%FT%TZ)] restoring into ${SCRATCH_DB}"
docker compose exec -T postgres sh -c \
  "psql -U \"\$POSTGRES_USER\" -d ${SCRATCH_DB}" < "${TMP_SQL}" > /dev/null

# Row-count comparison: a small, representative table list rather than
# every table, matching the task's "confirms row counts match the
# source at backup time" — studios and users are the two tables every
# other table in this schema ultimately hangs off of, so a mismatch
# there is the strongest signal something restored wrong.
FAILED=0
for TABLE in studios users; do
  # Source count comes from $POSTGRES_HOST (the real production database
  # server) via a throwaway client container — NOT `docker compose exec
  # postgres`, which queries the local `postgres` service's own empty,
  # unused container (see backup.sh's matching fix and its comment for
  # why). The scratch restore below deliberately stays on that local
  # container — restoring into a throwaway local DB is the whole point —
  # only the "what's actually in production right now" comparison needs
  # the real host.
  SOURCE_COUNT=$(docker run --rm --network projectx_backend --env-file .env postgres:18-alpine \
    sh -c "PGPASSWORD=\"\$POSTGRES_PASSWORD\" psql -h \"\$POSTGRES_HOST\" -p \"\$POSTGRES_PORT\" -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -t -c \"SELECT count(*) FROM ${TABLE}\"" | tr -d '[:space:]')
  SCRATCH_COUNT=$(docker compose exec -T postgres sh -c \
    "psql -U \"\$POSTGRES_USER\" -d ${SCRATCH_DB} -t -c \"SELECT count(*) FROM ${TABLE}\"" | tr -d '[:space:]')
  if [ "${SOURCE_COUNT}" != "${SCRATCH_COUNT}" ]; then
    echo "MISMATCH: ${TABLE} source=${SOURCE_COUNT} restored=${SCRATCH_COUNT}" >&2
    FAILED=1
  else
    echo "OK: ${TABLE} row count matches (${SOURCE_COUNT})"
  fi
done

echo "[$(date -u +%FT%TZ)] cleaning up scratch database"
docker compose exec -T postgres sh -c \
  "psql -U \"\$POSTGRES_USER\" -d postgres -c \"DROP DATABASE IF EXISTS ${SCRATCH_DB}\""

if [ "${FAILED}" -ne 0 ]; then
  echo "FAILED: db restore-test"
else
  echo "PASSED: db restore-test"
fi

# Volume backups (uploads_data, wa_auth_data) — decrypt + extract into a
# scratch directory, never a live volume, and confirm the archive
# extracts cleanly. This can't do the row-count-style comparison the DB
# check does (there's no "source" to diff a pile of files against here
# short of re-reading the live volume, which is out of scope for a
# drill) — a clean decrypt + extract is the meaningful signal: it proves
# the encryption key and the archive itself are both still good.
check_volume_backup() {
  local label="$1"
  local backup_file
  backup_file=$(ls -t "backups/${label}"_*.tar.gz.enc 2>/dev/null | head -1)
  if [ -z "${backup_file}" ] || [ ! -f "${backup_file}" ]; then
    echo "FAILED: ${label} restore-test — no backup file found" >&2
    FAILED=1
    return
  fi

  local scratch_dir
  scratch_dir="$(mktemp -d)"
  if crypto_decrypt_to_stdout "${backup_file}" 2>/dev/null | tar xz -C "${scratch_dir}" 2>/dev/null; then
    echo "PASSED: ${label} restore-test (${backup_file})"
  else
    echo "FAILED: ${label} restore-test — decrypt/extract failed for ${backup_file}" >&2
    FAILED=1
  fi
  rm -rf "${scratch_dir}"
}

check_volume_backup "uploads"
check_volume_backup "wa_auth"

exit "${FAILED}"
