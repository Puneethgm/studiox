#!/usr/bin/env bash
#
# Optional, off-by-default secondary offsite copy of whatever primary
# backups already exist locally (disaster-recovery-automation task 7.1)
# — protects against losing the primary S3 bucket/account itself. Does
# NOT run pg_dump/volume-tar itself and does NOT change the RPO: it only
# mirrors files backup.sh/backup_volumes.sh already produced, to either
# a second S3 bucket or a second host over SSH, chosen via
# SECONDARY_BACKUP_TARGET_TYPE.
#
# With SECONDARY_BACKUP_TARGET_TYPE unset/blank, this is a pure no-op —
# safe to install into cron even before anyone opts in (see
# deploy/.env.example).
#
# Retention at the secondary is a separate "keep last N" count
# (SECONDARY_BACKUP_RETENTION_COUNT), independent of the primary's
# tiered daily/weekly policy — see docs/disaster-recovery.md.
#
# Installed into crontab by deploy/setup-ec2.sh. Change how often this
# runs by editing that one crontab line — there's no separate frequency
# config knob, same mechanism as every other schedule in this
# deployment.

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${DEPLOY_DIR}"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

TARGET_TYPE="${SECONDARY_BACKUP_TARGET_TYPE:-}"

if [ -z "${TARGET_TYPE}" ]; then
  echo "[$(date -u +%FT%TZ)] SECONDARY_BACKUP_TARGET_TYPE is not set — nothing to do"
  exit 0
fi

if [ "${TARGET_TYPE}" != "s3" ] && [ "${TARGET_TYPE}" != "ssh" ]; then
  echo "[$(date -u +%FT%TZ)] SECONDARY_BACKUP_TARGET_TYPE must be 's3' or 'ssh' (got '${TARGET_TYPE}')" >&2
  exit 1
fi

RETENTION_COUNT="${SECONDARY_BACKUP_RETENTION_COUNT:-30}"

alert_and_exit() {
  local msg="$1"
  echo "[$(date -u +%FT%TZ)] SECONDARY SYNC FAILED: ${msg}" >&2
  if [ -n "${BACKUP_ALERT_WEBHOOK_URL:-}" ]; then
    curl -fsS -X POST -H 'Content-Type: application/json' \
      -d "{\"text\":\"Secondary backup sync failed: ${msg}\"}" \
      "${BACKUP_ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
  fi
  exit 1
}

# sync_and_prune_s3 <label>
sync_and_prune_s3() {
  local label="$1"
  local pattern
  if [ "${label}" = "db" ]; then
    pattern="backups/*.sql.gz.enc"
  else
    pattern="backups/${label}_*.tar.gz.enc"
  fi

  shopt -s nullglob
  # shellcheck disable=SC2206 # intentional glob expansion, same pattern as backup.sh/backup_volumes.sh
  local files=(${pattern})
  shopt -u nullglob

  local f key
  for f in "${files[@]}"; do
    key="backups/${label}/$(basename "${f}")"
    aws s3 cp "${f}" "s3://${SECONDARY_S3_BUCKET}/${key}" \
      || alert_and_exit "aws s3 cp to secondary bucket failed for ${f}"
  done

  # Count-based pruning: keep only the newest RETENTION_COUNT objects
  # under this label's secondary prefix, independent of the primary's
  # tiered retention.
  local existing
  existing=$(aws s3api list-objects-v2 \
    --bucket "${SECONDARY_S3_BUCKET}" \
    --prefix "backups/${label}/" \
    --query 'sort_by(Contents, &LastModified)[].Key' \
    --output text 2>/dev/null || echo "")
  if [ -z "${existing}" ]; then
    return
  fi
  # shellcheck disable=SC2206
  local keys=(${existing})
  local total="${#keys[@]}"
  local excess=$(( total - RETENTION_COUNT ))
  local i
  for (( i=0; i<excess; i++ )); do
    aws s3 rm "s3://${SECONDARY_S3_BUCKET}/${keys[$i]}" >/dev/null 2>&1 || true
  done
}

# sync_and_prune_ssh <label>
sync_and_prune_ssh() {
  local label="$1"
  local pattern
  if [ "${label}" = "db" ]; then
    pattern="backups/*.sql.gz.enc"
  else
    pattern="backups/${label}_*.tar.gz.enc"
  fi

  shopt -s nullglob
  # shellcheck disable=SC2206 # intentional glob expansion, same pattern as backup.sh/backup_volumes.sh
  local files=(${pattern})
  shopt -u nullglob

  local remote_dir="${SECONDARY_SSH_REMOTE_DIR}/${label}"
  ssh -i "${SECONDARY_SSH_KEY_PATH}" -o StrictHostKeyChecking=accept-new \
    "${SECONDARY_SSH_USER}@${SECONDARY_SSH_HOST}" "mkdir -p '${remote_dir}'" \
    || alert_and_exit "ssh mkdir on secondary host failed"

  local f
  for f in "${files[@]}"; do
    scp -i "${SECONDARY_SSH_KEY_PATH}" -o StrictHostKeyChecking=accept-new \
      "${f}" "${SECONDARY_SSH_USER}@${SECONDARY_SSH_HOST}:${remote_dir}/$(basename "${f}")" \
      || alert_and_exit "scp to secondary host failed for ${f}"
  done

  # Count-based pruning on the remote side: keep only the newest
  # RETENTION_COUNT files in this label's remote directory.
  ssh -i "${SECONDARY_SSH_KEY_PATH}" -o StrictHostKeyChecking=accept-new \
    "${SECONDARY_SSH_USER}@${SECONDARY_SSH_HOST}" \
    "cd '${remote_dir}' && ls -t | tail -n +$(( RETENTION_COUNT + 1 )) | xargs -r rm -f" \
    || true
}

for label in db uploads wa_auth; do
  if [ "${TARGET_TYPE}" = "s3" ]; then
    sync_and_prune_s3 "${label}"
  else
    sync_and_prune_ssh "${label}"
  fi
  echo "[$(date -u +%FT%TZ)] secondary sync complete for ${label} (target: ${TARGET_TYPE})"
done
