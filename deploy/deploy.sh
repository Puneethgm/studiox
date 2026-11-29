#!/usr/bin/env bash
#
# Day-to-day deploy: pull latest code, rebuild images, run migrations,
# restart services. Runnable from anywhere — figures out the repo root
# from its own location.
#
#   bash deploy/deploy.sh                # deploy to every host in DEPLOY_TARGETS (or just
#                                         # this box if DEPLOY_TARGETS is unset — unchanged
#                                         # single-box behavior, see below)
#   bash deploy/deploy.sh --dry-run       # print the plan (targets, commands) without
#                                         # touching anything — multi-instance-high-
#                                         # availability task 6.2
#
# Multi-target deploy (multi-instance-high-availability task 6.1): set
# DEPLOY_TARGETS in deploy/.env to a comma-separated list of SSH
# destinations (e.g. "ubuntu@10.0.1.10,ubuntu@10.0.1.11"). Each target
# gets `git pull` + `docker compose build` + `up -d` run on ITS OWN box
# via SSH — deliberately not a build-once-push-to-a-registry flow, since
# "no image registry" is this deployment's own stated architecture
# invariant (see deploy/README.md's opening line) and this keeps it true
# even once there's more than one box. Migrations/seed run exactly once,
# against the shared database, on the FIRST target in the list — never
# once per target, which would mean N concurrent migration runs against
# the same schema.
#
# Leave DEPLOY_TARGETS unset (or empty) and this is 100% today's
# single-box behavior, unchanged — every single-box deployment that
# never sets this variable keeps working exactly as before.

set -euo pipefail

DRY_RUN=0
for arg in "$@"; do
  case "${arg}" in
    --dry-run)
      DRY_RUN=1
      ;;
    *)
      echo "Unknown argument: ${arg}" >&2
      echo "Usage: $0 [--dry-run]" >&2
      exit 1
      ;;
  esac
done

# --remote-worker is an internal flag this script passes to itself over
# SSH when deploying to a remote target — not a user-facing flag, not
# documented above. --skip-migrate accompanies it on every target after
# the first.
REMOTE_WORKER=0
SKIP_MIGRATE=0
ARGS=()
for arg in "$@"; do
  case "${arg}" in
    --remote-worker)
      REMOTE_WORKER=1
      ;;
    --skip-migrate)
      SKIP_MIGRATE=1
      ;;
    --dry-run) ;; # already consumed above
    *)
      ARGS+=("${arg}")
      ;;
  esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY_DIR="${REPO_ROOT}/deploy"

cd "${REPO_ROOT}"

if [ ! -f "${DEPLOY_DIR}/.env" ]; then
  echo "✗ ${DEPLOY_DIR}/.env not found. Copy .env.example and fill it in:"
  echo "    cp ${DEPLOY_DIR}/.env.example ${DEPLOY_DIR}/.env"
  echo "    nano ${DEPLOY_DIR}/.env"
  exit 1
fi

# Load variables from .env to read POSTGRES_HOST/DEPLOY_TARGETS
if [ -f "${DEPLOY_DIR}/.env" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    # Strip carriage returns (CRLF) to prevent export errors
    line="${line//$'\r'/}"
    # Strip inline comments (everything from '#' onwards)
    line="${line%%#*}"
    # Trim trailing whitespace
    line="${line%"${line##*[![:space:]]}"}"
    # Trim leading whitespace
    line="${line#${line%%[![:space:]]*}}"
    if [[ ! -z "$line" ]]; then
      # shellcheck disable=SC2163 # intentional: $line holds a KEY=VALUE
      # pair from .env, not a variable name to export — `export "$line"`
      # is the correct way to export that pair, not a quoting bug.
      export "$line"
    fi
  done < "${DEPLOY_DIR}/.env"
fi

# deploy_local_steps <skip-migrate> — the actual deploy steps, run either
# directly (single-box / this box's own turn in a multi-target deploy) or
# remotely via SSH by deploy_to_target below. Identical to this script's
# original single-box body, just parameterized on whether to skip
# migrate/seed.
deploy_local_steps() {
  local skip_migrate="$1"

  echo "==> git pull"
  git pull --ff-only

  cd "${DEPLOY_DIR}"

  echo "==> Building images"
  docker compose build --no-cache

  if [ "${skip_migrate}" -eq 0 ]; then
    echo "==> Checking Postgres Host"
    if [ "${POSTGRES_HOST:-localhost}" = "localhost" ] || [ "${POSTGRES_HOST:-postgres}" = "postgres" ]; then
      echo "==> Bringing up local Postgres container"
      docker compose up -d postgres
      echo "==> Waiting for Postgres to be ready..."
      until docker exec projectx-postgres-1 pg_isready -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" >/dev/null 2>&1; do
        sleep 1
      done
    else
      echo "==> Using remote Postgres host: ${POSTGRES_HOST}"
    fi

    echo "==> Applying migrations"
    docker compose --profile tools run --rm migrate

    echo "==> Seeding super admin (idempotent)"
    docker compose --profile tools run --rm seed
  else
    echo "==> Skipping migrate/seed on this target (runs once, on the first target only)"
  fi

  echo "==> Bringing up the rest of the stack"
  docker compose up -d --remove-orphans

  echo "==> Pruning dangling images"
  docker image prune -f >/dev/null
}

if [ "${REMOTE_WORKER}" -eq 1 ]; then
  # Invoked over SSH by deploy_to_target below, on the target box itself.
  deploy_local_steps "${SKIP_MIGRATE}"
  exit 0
fi

# deploy_to_target <target> <skip-migrate>
# target is either "local" (this box) or an SSH destination
# ("user@host").
deploy_to_target() {
  local target="$1"
  local skip_migrate="$2"

  if [ "${target}" = "local" ]; then
    if [ "${DRY_RUN}" -eq 1 ]; then
      echo "  [local] would run: deploy_local_steps(skip_migrate=${skip_migrate})"
      return
    fi
    deploy_local_steps "${skip_migrate}"
    return
  fi

  local remote_cmd="cd ~/studiox && bash deploy/deploy.sh --remote-worker"
  if [ "${skip_migrate}" -eq 1 ]; then
    remote_cmd="${remote_cmd} --skip-migrate"
  fi

  if [ "${DRY_RUN}" -eq 1 ]; then
    echo "  [${target}] would run over SSH: ${remote_cmd}"
    return
  fi

  echo "==> Deploying to ${target}"
  ssh "${target}" "${remote_cmd}"
}

# Build the target list. Empty/unset DEPLOY_TARGETS means "local only" —
# today's exact single-box behavior, unchanged.
IFS=',' read -ra TARGETS <<< "${DEPLOY_TARGETS:-local}"
if [ "${#TARGETS[@]}" -eq 0 ]; then
  TARGETS=("local")
fi

echo "==> Deploy plan: ${#TARGETS[@]} target(s): ${TARGETS[*]}"
echo "    Migrations/seed run once, against target 1 (${TARGETS[0]})."

if [ "${DRY_RUN}" -eq 1 ]; then
  echo "==> DRY RUN — nothing below actually runs"
fi

first=1
for target in "${TARGETS[@]}"; do
  if [ "${first}" -eq 1 ]; then
    deploy_to_target "${target}" 0
    first=0
  else
    deploy_to_target "${target}" 1
  fi
done

if [ "${DRY_RUN}" -eq 1 ]; then
  echo
  echo "✓ Dry run complete — nothing was deployed."
  exit 0
fi

echo
echo "✓ Deploy complete."
echo "  Tail logs:    docker compose -f ${DEPLOY_DIR}/docker-compose.yml logs -f"
echo "  Visit:        http://\$(curl -s ifconfig.me)/"
