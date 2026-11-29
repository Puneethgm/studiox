#!/usr/bin/env bash
#
# Nightly Postgres backup. Writes a gzipped, AES-256-encrypted pg_dump to
# deploy/backups/ (platform-security-hardening task 6.1 — the gzipped
# dump is encrypted before it ever leaves the host), keeps the last 14
# days, deletes older, then copies the encrypted dump offsite to S3
# unconditionally (task 6.2 — this used to be skipped when S3_BUCKET
# wasn't set; it is now a hard failure instead, since an unconfigured
# offsite copy is a backup gap, not an optional feature) for disaster
# recovery (reuses the same AWS_*/S3_BUCKET creds already used for
# studio logo uploads — see deploy/.env.example).
#
# BACKUP_ENCRYPTION_KEY (a long random passphrase, set once and kept
# safe — losing it means the backups are unrecoverable) must be set in
# .env for this script to run at all.
#
# Prerequisite for the offsite copy: the `aws` CLI must be installed on
# the HOST this script runs on (not inside a container) — it is not
# installed by deploy/setup-ec2.sh today. Install it with:
#   sudo apt-get install -y awscli
# or, to avoid distro packaging lag:
#   https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html
#
# Installed into crontab automatically by deploy/setup-ec2.sh (nightly,
# 03:00 UTC); see deploy/README.md for the exact line and how to check it.
#
# Restore from a backup: one command, deploy/restore_db.sh --yes-i-am-sure
# (see deploy/README.md). Internally that's deploy/restore_test.sh's
# automated quarterly drill, run on demand against the real
# $POSTGRES_HOST instead of a scratch database.

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${DEPLOY_DIR}"

# Load AWS_*/S3_BUCKET (and everything else) from .env. Needed because
# cron invokes this script with a minimal environment — docker compose
# itself reads .env automatically, but this script's own shell (for the
# `aws` CLI call below) does not.
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo "[$(date -u +%FT%TZ)] BACKUP_ENCRYPTION_KEY is not set — refusing to write an unencrypted backup" >&2
  exit 1
fi

# shellcheck source=lib/crypto.sh
. "${DEPLOY_DIR}/lib/crypto.sh"

# alert_and_exit sends a best-effort failure alert (task 6.2) before
# exiting non-zero. The alert itself is never allowed to be the reason
# this script fails — curl failures here are swallowed so a flaky mail
# API can't mask the real backup failure that triggered this call.
alert_and_exit() {
  local msg="$1"
  echo "[$(date -u +%FT%TZ)] BACKUP FAILED: ${msg}" >&2
  if [ -n "${BACKUP_ALERT_WEBHOOK_URL:-}" ]; then
    curl -fsS -X POST -H 'Content-Type: application/json' \
      -d "{\"text\":\"Nightly backup failed: ${msg}\"}" \
      "${BACKUP_ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
  fi
  exit 1
}

mkdir -p backups
TS=$(date -u +%Y%m%d_%H%M%SZ)
PLAIN="backups/${TS}.sql.gz"
OUT="${PLAIN}.enc"

# Run pg_dump from a throwaway client container against $POSTGRES_HOST —
# NOT `docker compose exec postgres`, which runs pg_dump inside the local
# `postgres` service's own container. That container is an unused/empty
# leftover on this box (0 tables) ever since production moved to the
# separate database server at $POSTGRES_HOST (see deploy/.env); exec'ing
# into it silently "succeeded" while backing up nothing. This matches
# every other prod-DB script in this repo's established pattern: a
# postgres:18-alpine client on the same network, never the local
# `postgres` service.
docker run --rm --network projectx_backend --env-file .env postgres:18-alpine \
  sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  | gzip > "${PLAIN}" || alert_and_exit "pg_dump/gzip failed"

# Encrypt (task 6.1) — AES-256-CBC with a PBKDF2-derived key from
# BACKUP_ENCRYPTION_KEY, via lib/crypto.sh so every backup/restore
# script shares one definition of the cipher. The plaintext gzip is
# removed immediately after — only the .enc file is ever kept on disk
# or copied offsite.
crypto_encrypt "${PLAIN}" "${OUT}" || alert_and_exit "encryption failed"
rm -f "${PLAIN}"

# Retention: 14 days of every nightly backup, then a reduced one-per-
# ISO-week tail for 12 more weeks instead of deleting everything past
# 14 days (disaster-recovery-automation task 5.1) — see
# docs/disaster-recovery.md and deploy/lib/retention.sh.
# shellcheck source=lib/retention.sh
. "${DEPLOY_DIR}/lib/retention.sh"
shopt -s nullglob
CANDIDATES=(backups/*.sql.gz.enc)
shopt -u nullglob
while IFS= read -r stale; do
  [ -n "${stale}" ] || continue
  rm -f "${stale}"
  if [ -n "${S3_BUCKET:-}" ]; then
    aws s3 rm "s3://${S3_BUCKET}/backups/db/$(basename "${stale}")" >/dev/null 2>&1 || true
  fi
done < <(retention_to_delete 14 12 "$(date -u +%s)" "${CANDIDATES[@]}")

echo "[$(date -u +%FT%TZ)] encrypted backup written: ${OUT} ($(stat -c%s "${OUT}") bytes)"

# Offsite copy to S3 — unconditional (task 6.2). A missing S3_BUCKET or
# a failed upload is now a hard failure (with an alert), not a silent
# skip: an unconfigured offsite copy is a backup gap, not an optional
# feature.
if [ -z "${S3_BUCKET:-}" ]; then
  alert_and_exit "S3_BUCKET is not set — offsite copy is required, not optional"
fi
if ! aws s3 cp "${OUT}" "s3://${S3_BUCKET}/backups/db/$(basename "${OUT}")"; then
  alert_and_exit "aws s3 cp to s3://${S3_BUCKET}/backups/db/$(basename "${OUT}") failed"
fi
echo "[$(date -u +%FT%TZ)] backup copied to s3://${S3_BUCKET}/backups/db/$(basename "${OUT}")"
