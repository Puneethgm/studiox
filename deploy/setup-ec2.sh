#!/usr/bin/env bash
#
# One-time bootstrap for a fresh Ubuntu EC2 instance.
# Installs Docker + Compose plugin, adds the current user to the docker
# group, and provisions a 2GB swapfile (helps small instances during
# Next.js builds).
#
# Run as a sudo-capable user:
#   bash deploy/setup-ec2.sh             # first/primary instance
#   bash deploy/setup-ec2.sh --secondary # every additional instance (multi-instance-high-availability)
#
# --secondary skips installing the five disaster-recovery backup cron
# jobs (backup.sh, backup_volumes.sh, restore_test.sh,
# backup_heartbeat_check.sh, secondary_backup_sync.sh) — found while
# implementing this change: those all run against the shared RDS/S3, so
# running them from every instance would mean N concurrent backup runs
# racing on the same tiered-retention pruning and the same S3 keys, not
# just wasted duplicate work. Pick exactly one instance to be the
# "primary" for backup purposes and run this flag on every other one.
# A command-line flag, not an env var — this runs on a fresh box before
# deploy/.env exists yet (see this script's own "Next steps" output).
#
# After this finishes, log out + back in so the docker group takes effect.

set -euo pipefail

SECONDARY_INSTANCE=0
for arg in "$@"; do
  case "${arg}" in
    --secondary)
      SECONDARY_INSTANCE=1
      ;;
    *)
      echo "Unknown argument: ${arg}" >&2
      echo "Usage: $0 [--secondary]" >&2
      exit 1
      ;;
  esac
done

echo "==> apt update + upgrade"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y

echo "==> Installing Docker Engine + Compose plugin"
if ! command -v docker >/dev/null 2>&1; then
  sudo install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
    | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  sudo chmod a+r /etc/apt/keyrings/docker.gpg
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
  sudo apt-get update -y
  sudo apt-get install -y \
    docker-ce docker-ce-cli containerd.io \
    docker-buildx-plugin docker-compose-plugin
else
  echo "    docker already installed: $(docker --version)"
fi

echo "==> Adding $USER to the docker group"
sudo usermod -aG docker "$USER" || true

echo "==> Setting up 2GB swapfile (helps small instances during builds)"
if [ ! -f /swapfile ]; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab > /dev/null
else
  echo "    swapfile already exists"
fi

echo "==> Creating deploy/secrets and deploy/backups dirs"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "${SCRIPT_DIR}/secrets" "${SCRIPT_DIR}/backups"

if [ "${SECONDARY_INSTANCE}" -eq 1 ]; then
  echo "==> --secondary: skipping all backup-related cron jobs on this instance"
  echo "    (backup.sh, backup_volumes.sh, restore_test.sh, backup_heartbeat_check.sh,"
  echo "    secondary_backup_sync.sh all run against the shared RDS/S3 — exactly one"
  echo "    instance should run them, see this script's own header comment)"
else
  echo "==> Installing nightly backup cron job (idempotent)"
  CRON_CMD="0 3 * * * ${SCRIPT_DIR}/backup.sh >> /var/log/projectx-backup.log 2>&1"
  if crontab -l 2>/dev/null | grep -F 'backup.sh' | grep -vF 'backup_volumes.sh' >/dev/null; then
    echo "    a backup.sh entry already exists in this user's crontab — leaving it as-is"
  else
    (crontab -l 2>/dev/null; echo "${CRON_CMD}") | crontab -
    echo "    installed: ${CRON_CMD}"
  fi

  echo "==> Installing nightly volume-backup cron job (idempotent)"
  # Offset 15 min from backup.sh above so they don't both start a `docker
  # run` layer-pull/network setup at the exact same moment.
  CRON_CMD_VOLUMES="15 3 * * * ${SCRIPT_DIR}/backup_volumes.sh >> /var/log/projectx-backup-volumes.log 2>&1"
  if crontab -l 2>/dev/null | grep -F 'backup_volumes.sh' >/dev/null; then
    echo "    a backup_volumes.sh entry already exists in this user's crontab — leaving it as-is"
  else
    (crontab -l 2>/dev/null; echo "${CRON_CMD_VOLUMES}") | crontab -
    echo "    installed: ${CRON_CMD_VOLUMES}"
  fi

  echo "==> Installing quarterly restore-test cron job (idempotent)"
  # 1st of Jan/Apr/Jul/Oct at 04:00 UTC — after both nightly backups above
  # have had a chance to run at least once.
  CRON_CMD_RESTORE_TEST="0 4 1 1,4,7,10 * ${SCRIPT_DIR}/restore_test.sh >> /var/log/projectx-restore-test.log 2>&1"
  if crontab -l 2>/dev/null | grep -F 'restore_test.sh' >/dev/null; then
    echo "    a restore_test.sh entry already exists in this user's crontab — leaving it as-is"
  else
    (crontab -l 2>/dev/null; echo "${CRON_CMD_RESTORE_TEST}") | crontab -
    echo "    installed: ${CRON_CMD_RESTORE_TEST}"
  fi

  echo "==> Installing backup heartbeat (dead-man's-switch) cron job (idempotent)"
  # Every 6 hours, offset from the nightly backup times — catches a
  # missed night well before the next night's run would also fail (or
  # never run at all, if the cron entry itself got removed).
  CRON_CMD_HEARTBEAT="0 */6 * * * ${SCRIPT_DIR}/backup_heartbeat_check.sh >> /var/log/projectx-backup-heartbeat.log 2>&1"
  if crontab -l 2>/dev/null | grep -F 'backup_heartbeat_check.sh' >/dev/null; then
    echo "    a backup_heartbeat_check.sh entry already exists in this user's crontab — leaving it as-is"
  else
    (crontab -l 2>/dev/null; echo "${CRON_CMD_HEARTBEAT}") | crontab -
    echo "    installed: ${CRON_CMD_HEARTBEAT}"
  fi

  echo "==> Installing secondary offsite backup sync cron job (idempotent)"
  # Off by default (no-op until SECONDARY_BACKUP_TARGET_TYPE is set in
  # .env) — safe to install even before anyone opts in. Change how often
  # it runs by editing this one crontab line.
  CRON_CMD_SECONDARY="30 3 * * * ${SCRIPT_DIR}/secondary_backup_sync.sh >> /var/log/projectx-secondary-backup-sync.log 2>&1"
  if crontab -l 2>/dev/null | grep -F 'secondary_backup_sync.sh' >/dev/null; then
    echo "    a secondary_backup_sync.sh entry already exists in this user's crontab — leaving it as-is"
  else
    (crontab -l 2>/dev/null; echo "${CRON_CMD_SECONDARY}") | crontab -
    echo "    installed: ${CRON_CMD_SECONDARY}"
  fi
fi

cat <<EOF

✓ EC2 setup complete.

Next steps:
  1. Open inbound port 80 in the EC2 security group (22 should already be open;
     add 443 too when you're ready for TLS).
  2. Log out and log back in so the docker group takes effect:
       exit
       ssh -i studiox.pem ubuntu@<your-ip>
  3. Copy and edit the env template:
       cp deploy/.env.example deploy/.env
       nano deploy/.env       # fill in real values
  4. Run the first deploy:
       bash deploy/deploy.sh

EOF
