#!/usr/bin/env bash
#
# One-command automated restore of a database backup (disaster-recovery-
# automation task 2.1) — replaces the manual decrypt/gunzip/psql sequence
# in deploy/README.md with a single scripted path, following backup.sh's
# existing conventions (BACKUP_ENCRYPTION_KEY requirement, alert_and_exit
# pattern).
#
# This restores into the REAL production database at $POSTGRES_HOST, not
# a scratch/throwaway one (that's deploy/restore_test.sh's job). Because
# it overwrites real data, it refuses to do anything unless the operator
# passes --yes-i-am-sure — without it, this only describes what it would
# restore and exits non-zero, so a mistyped command during an incident
# can't accidentally nuke production data.
#
# Usage:
#   ./restore_db.sh --yes-i-am-sure [backup-file.sql.gz.enc]
#
# With no backup file given, restores the most recent file in
# deploy/backups/*.sql.gz.enc.

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${DEPLOY_DIR}"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

CONFIRMED=0
BACKUP_FILE=""
for arg in "$@"; do
  case "${arg}" in
    --yes-i-am-sure)
      CONFIRMED=1
      ;;
    *)
      BACKUP_FILE="${arg}"
      ;;
  esac
done

if [ -z "${BACKUP_FILE}" ]; then
  BACKUP_FILE=$(ls -t backups/*.sql.gz.enc 2>/dev/null | head -1)
fi
if [ -z "${BACKUP_FILE}" ] || [ ! -f "${BACKUP_FILE}" ]; then
  echo "No backup file found/given — nothing to restore" >&2
  exit 1
fi

if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo "[$(date -u +%FT%TZ)] BACKUP_ENCRYPTION_KEY is not set — cannot decrypt ${BACKUP_FILE}" >&2
  exit 1
fi

# shellcheck source=lib/crypto.sh
. "${DEPLOY_DIR}/lib/crypto.sh"

if [ "${CONFIRMED}" -ne 1 ]; then
  cat >&2 <<EOF
Dry run — no changes made.

This would decrypt and restore ${BACKUP_FILE} into the database at
\$POSTGRES_HOST (${POSTGRES_HOST:-<unset>}), OVERWRITING its current
contents.

Re-run with --yes-i-am-sure to actually perform this restore:
  ./restore_db.sh --yes-i-am-sure ${BACKUP_FILE}
EOF
  exit 1
fi

alert_and_exit() {
  local msg="$1"
  echo "[$(date -u +%FT%TZ)] RESTORE FAILED: ${msg}" >&2
  if [ -n "${BACKUP_ALERT_WEBHOOK_URL:-}" ]; then
    curl -fsS -X POST -H 'Content-Type: application/json' \
      -d "{\"text\":\"DB restore failed: ${msg}\"}" \
      "${BACKUP_ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
  fi
  exit 1
}

echo "[$(date -u +%FT%TZ)] restoring ${BACKUP_FILE} into \$POSTGRES_HOST (${POSTGRES_HOST:-<unset>})"

# Same connection convention as backup.sh's pg_dump: a throwaway
# postgres:18-alpine client against $POSTGRES_HOST, never
# `docker compose exec postgres` (that's the local, unused `postgres`
# service's own container — not where production's data lives).
crypto_decrypt_to_stdout "${BACKUP_FILE}" | gunzip -c | \
  docker run --rm -i --network projectx_backend --env-file .env postgres:18-alpine \
    sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  || alert_and_exit "decrypt/restore pipeline failed for ${BACKUP_FILE}"

echo "[$(date -u +%FT%TZ)] restore of ${BACKUP_FILE} into \$POSTGRES_HOST completed"
