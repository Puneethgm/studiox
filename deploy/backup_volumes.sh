#!/usr/bin/env bash
#
# Nightly backup of the two Docker volumes backup.sh doesn't cover:
# uploads_data (studio logos/attachments, mounted at /app/uploads in the
# api container) and wa_auth_data (Baileys WhatsApp session/auth state,
# mounted at /auth in wa-web). Without these, a disaster-recovery restore
# of the DB alone still loses every uploaded file and forces every studio
# to re-link WhatsApp by re-scanning a QR code.
#
# tg-web has no volume to back up here — unlike wa-web's Baileys
# multi-file auth state, a GramJS session is a single string the Go API
# stores (encrypted) in Postgres and hands back to tg-web on startup
# (see ListTGWebSessions), so it's already covered by the DB dump.
#
# Mirrors backup.sh's conventions exactly: gzip, then AES-256-CBC
# encrypt with BACKUP_ENCRYPTION_KEY before anything touches
# disk-at-rest or leaves the host, tiered local retention,
# mandatory S3 offsite copy (same AWS_*/S3_BUCKET creds), best-effort
# failure alert via BACKUP_ALERT_WEBHOOK_URL.
#
# Installed into crontab by deploy/setup-ec2.sh, nightly at 03:15 UTC —
# 15 minutes after backup.sh's 03:00 run so the two don't contend for the
# same `docker run` layer-pull/network setup at once; see deploy/README.md.
#
# Restore: one command, deploy/restore_volumes.sh <uploads|wa_auth>
# --yes-i-am-sure (see deploy/README.md).

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${DEPLOY_DIR}"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

# shellcheck source=lib/retention.sh
. "${DEPLOY_DIR}/lib/retention.sh"

if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo "[$(date -u +%FT%TZ)] BACKUP_ENCRYPTION_KEY is not set — refusing to write an unencrypted backup" >&2
  exit 1
fi

# shellcheck source=lib/crypto.sh
. "${DEPLOY_DIR}/lib/crypto.sh"

alert_and_exit() {
  local msg="$1"
  echo "[$(date -u +%FT%TZ)] VOLUME BACKUP FAILED: ${msg}" >&2
  if [ -n "${BACKUP_ALERT_WEBHOOK_URL:-}" ]; then
    curl -fsS -X POST -H 'Content-Type: application/json' \
      -d "{\"text\":\"Nightly volume backup failed: ${msg}\"}" \
      "${BACKUP_ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
  fi
  exit 1
}

mkdir -p backups
TS=$(date -u +%Y%m%d_%H%M%SZ)

# backup_one <label> <docker-volume-name>
backup_one() {
  local label="$1"
  local volume="$2"
  local plain="backups/${label}_${TS}.tar.gz"
  local out="${plain}.enc"

  # Alpine container mounts the named volume read-only and tars its
  # contents to stdout — never mutates the volume, no running service
  # needs to be stopped first.
  docker run --rm -v "${volume}:/data:ro" alpine:3.19 \
    sh -c 'cd /data && tar czf - .' > "${plain}" \
    || alert_and_exit "tar of volume ${volume} failed"

  crypto_encrypt "${plain}" "${out}" || alert_and_exit "encryption of ${label} backup failed"
  rm -f "${plain}"

  # Retention: 14 days of every backup, then one per ISO week for 12
  # more weeks instead of deleting everything past 14 days (disaster-
  # recovery-automation task 5.2) — see docs/disaster-recovery.md and
  # deploy/lib/retention.sh.
  shopt -s nullglob
  local candidates=("backups/${label}"_*.tar.gz.enc)
  shopt -u nullglob
  while IFS= read -r stale; do
    [ -n "${stale}" ] || continue
    rm -f "${stale}"
    if [ -n "${S3_BUCKET:-}" ]; then
      aws s3 rm "s3://${S3_BUCKET}/backups/${label}/$(basename "${stale}")" >/dev/null 2>&1 || true
    fi
  done < <(retention_to_delete 14 12 "$(date -u +%s)" "${candidates[@]}")

  echo "[$(date -u +%FT%TZ)] encrypted ${label} backup written: ${out} ($(stat -c%s "${out}") bytes)"

  if [ -z "${S3_BUCKET:-}" ]; then
    alert_and_exit "S3_BUCKET is not set — offsite copy is required, not optional"
  fi
  if ! aws s3 cp "${out}" "s3://${S3_BUCKET}/backups/${label}/$(basename "${out}")"; then
    alert_and_exit "aws s3 cp to s3://${S3_BUCKET}/backups/${label}/$(basename "${out}") failed"
  fi
  echo "[$(date -u +%FT%TZ)] ${label} backup copied to s3://${S3_BUCKET}/backups/${label}/$(basename "${out}")"
}

backup_one "uploads" "projectx_uploads_data"
backup_one "wa_auth" "projectx_wa_auth_data"
