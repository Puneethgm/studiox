#!/usr/bin/env bash
#
# One-command automated restore of a backup_volumes.sh archive back into
# its named Docker volume (disaster-recovery-automation task 3.1) —
# mirrors backup_volumes.sh's capture step exactly in reverse (mount
# :rw, tar xzf instead of :ro, tar czf), so the two scripts stay
# symmetric.
#
# This writes into the REAL live volume (projectx_uploads_data or
# projectx_wa_auth_data), not a scratch one (that's restore_test.sh's
# job). Because it overwrites a live volume, it refuses to do anything
# unless the operator passes --yes-i-am-sure — without it, this only
# describes what it would restore and exits non-zero.
#
# Stop the dependent service first so nothing is reading/writing the
# volume mid-extract: `api` for uploads, `wa-web` for wa_auth.
#
# Usage:
#   ./restore_volumes.sh <uploads|wa_auth> --yes-i-am-sure [backup-file.tar.gz.enc]

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${DEPLOY_DIR}"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

LABEL="${1:-}"
shift || true

case "${LABEL}" in
  uploads)
    VOLUME="projectx_uploads_data"
    ;;
  wa_auth)
    VOLUME="projectx_wa_auth_data"
    ;;
  *)
    echo "Usage: $0 <uploads|wa_auth> --yes-i-am-sure [backup-file.tar.gz.enc]" >&2
    echo "Unknown or missing label: '${LABEL}' — valid labels: uploads, wa_auth" >&2
    exit 1
    ;;
esac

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
  BACKUP_FILE=$(ls -t "backups/${LABEL}"_*.tar.gz.enc 2>/dev/null | head -1)
fi
if [ -z "${BACKUP_FILE}" ] || [ ! -f "${BACKUP_FILE}" ]; then
  echo "No ${LABEL} backup file found/given — nothing to restore" >&2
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

This would decrypt and extract ${BACKUP_FILE} into the live Docker volume
${VOLUME}, OVERWRITING its current contents.

Re-run with --yes-i-am-sure to actually perform this restore:
  ./restore_volumes.sh ${LABEL} --yes-i-am-sure ${BACKUP_FILE}
EOF
  exit 1
fi

echo "[$(date -u +%FT%TZ)] restoring ${BACKUP_FILE} into volume ${VOLUME}"

crypto_decrypt_to_stdout "${BACKUP_FILE}" | gunzip -c | \
  docker run --rm -i -v "${VOLUME}:/data" alpine:3.19 \
    sh -c 'cd /data && tar xf -'

echo "[$(date -u +%FT%TZ)] restore of ${BACKUP_FILE} into volume ${VOLUME} completed"
