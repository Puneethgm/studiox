#!/usr/bin/env bash
#
# Backup dead-man's-switch (disaster-recovery-automation task 6.1) —
# detects when an expected nightly backup hasn't appeared in S3 within
# its expected window, independent of backup.sh's/backup_volumes.sh's
# own in-run failure alerting. Those scripts' alert_and_exit can only
# fire while they're actually running; if the cron entry that invokes
# them gets removed, or cron itself stops running on the box, neither
# script ever runs to complain — this check is the thing that notices
# that silence.
#
# Lists the most recent object under each of
# s3://${S3_BUCKET}/backups/{db,uploads,wa_auth}/ and compares its
# LastModified timestamp against a 36-hour threshold (nightly + slack
# for a delayed run). Alerts via BACKUP_ALERT_WEBHOOK_URL, naming every
# stale/missing class in one message, if any prefix has no object or
# only a stale one.
#
# Installed into crontab by deploy/setup-ec2.sh, every 6 hours, offset
# from the nightly backup times — see deploy/README.md.

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${DEPLOY_DIR}"
# shellcheck source=lib/heartbeat.sh
. "${DEPLOY_DIR}/lib/heartbeat.sh"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

if [ -z "${S3_BUCKET:-}" ]; then
  echo "[$(date -u +%FT%TZ)] S3_BUCKET is not set — cannot check backup freshness" >&2
  exit 1
fi

# Overridable so integration tests can force a near-zero threshold
# against a real object rather than needing a genuinely 36h-old S3
# object (see .github/workflows/deploy-integration-tests.yml). Defaults
# to the real 36h policy in normal/production use.
THRESHOLD_HOURS="${BACKUP_HEARTBEAT_THRESHOLD_HOURS:-36}"
STALE_CLASSES=()

for label in db uploads wa_auth; do
  LATEST_TS=$(aws s3api list-objects-v2 \
    --bucket "${S3_BUCKET}" \
    --prefix "backups/${label}/" \
    --query 'sort_by(Contents, &LastModified)[-1].LastModified' \
    --output text 2>/dev/null || echo "None")

  if [ -z "${LATEST_TS}" ] || [ "${LATEST_TS}" = "None" ]; then
    echo "[$(date -u +%FT%TZ)] ${label}: no backup object found at all" >&2
    STALE_CLASSES+=("${label} (missing)")
    continue
  fi

  if heartbeat_is_stale "${LATEST_TS}" "${THRESHOLD_HOURS}" "$(date -u +%s)"; then
    echo "[$(date -u +%FT%TZ)] ${label}: latest backup is stale (${LATEST_TS})" >&2
    STALE_CLASSES+=("${label} (stale since ${LATEST_TS})")
  else
    echo "[$(date -u +%FT%TZ)] ${label}: OK, latest backup is ${LATEST_TS}"
  fi
done

if [ "${#STALE_CLASSES[@]}" -gt 0 ]; then
  JOINED=""
  for entry in "${STALE_CLASSES[@]}"; do
    if [ -z "${JOINED}" ]; then
      JOINED="${entry}"
    else
      JOINED="${JOINED}, ${entry}"
    fi
  done
  MSG="Backup heartbeat check failed — missing/stale: ${JOINED}"
  echo "[$(date -u +%FT%TZ)] ${MSG}" >&2
  if [ -n "${BACKUP_ALERT_WEBHOOK_URL:-}" ]; then
    curl -fsS -X POST -H 'Content-Type: application/json' \
      -d "{\"text\":\"${MSG}\"}" \
      "${BACKUP_ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
  fi
  exit 1
fi

echo "[$(date -u +%FT%TZ)] all backup classes are fresh"
