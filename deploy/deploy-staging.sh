#!/usr/bin/env bash
#
# Staging deploy: pull latest `main`, rebuild staging images (own :staging
# tags, see docker-compose.staging.yml), run migrations against staging's
# own Postgres, restart the staging stack. Fully separate from prod's
# deploy.sh/docker-compose.yml project (`projectx-staging` vs `projectx`) —
# same box, own containers, own volumes, own Postgres, own ports.
#
# Runs on every push to main via .github/workflows/deploy-staging.yml.
# Can also be run by hand:
#
#   bash deploy/deploy-staging.sh
#
# This shares its git checkout (~/studiox) with prod's deploy.sh — both
# `git pull`/`git checkout` the same working directory, just at different
# times. A `flock` below stops this script from racing a concurrent manual
# `deploy.sh` run (interleaved `git checkout`/`pull` calls on the same repo
# would corrupt the checkout). deploy.sh itself isn't flock-guarded yet, so
# this only prevents the staging side from starting mid-way through a
# manual prod deploy — not a concurrent manual deploy starting mid-way
# through this one. Low risk given deploys are infrequent, but worth
# tightening later by adding the same flock call to deploy.sh.
set -euo pipefail

exec 9>/tmp/studiox-deploy.lock
flock -w 300 9 || { echo "✗ Another deploy (prod or staging) is already running — timed out waiting for the lock."; exit 1; }

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY_DIR="${REPO_ROOT}/deploy"
COMPOSE="docker compose -f ${DEPLOY_DIR}/docker-compose.yml -f ${DEPLOY_DIR}/docker-compose.staging.yml --env-file ${DEPLOY_DIR}/.env.staging"

# docker-compose.yml's tg-web service requires TELEGRAM_API_ID/HASH
# (`${VAR:?...}`), and Compose interpolates every variable reference in the
# file up front — even for a service you're not touching — so leaving these
# blank in .env.staging (fine if you're not testing Telegram) breaks every
# compose invocation below, not just tg-web's. Dummy, non-secret placeholder
# values unblock that, same workaround deploy.sh's own docs use.
export TELEGRAM_API_HASH="${TELEGRAM_API_HASH:-placeholder}"
export TELEGRAM_API_ID="${TELEGRAM_API_ID:-placeholder}"

cd "${REPO_ROOT}"

if [ ! -f "${DEPLOY_DIR}/.env.staging" ]; then
  echo "✗ ${DEPLOY_DIR}/.env.staging not found. Copy .env.staging.example and fill it in:"
  echo "    cp ${DEPLOY_DIR}/.env.staging.example ${DEPLOY_DIR}/.env.staging"
  echo "    nano ${DEPLOY_DIR}/.env.staging"
  exit 1
fi

echo "==> git fetch + fast-forward to origin/main"
git fetch origin main
git checkout main
git merge --ff-only origin/main

cd "${DEPLOY_DIR}"

echo "==> Building staging images"
${COMPOSE} build

echo "==> Applying migrations (staging's own Postgres)"
${COMPOSE} up -d postgres
until docker exec projectx-staging-postgres-1 pg_isready -U "$(grep -m1 '^POSTGRES_USER=' .env.staging | cut -d= -f2)" >/dev/null 2>&1; do
  sleep 1
done
${COMPOSE} --profile tools run --rm migrate

echo "==> Seeding staging super admin (idempotent)"
${COMPOSE} --profile tools run --rm seed

echo "==> Bringing up the staging app stack"
# Deliberately NOT nginx/grafana/loki/promtail/postgres_replica — see
# docker-compose.staging.yml's header comment. otel-collector/tempo/
# prometheus still come up automatically via depends_on.
${COMPOSE} up -d --remove-orphans redis api web wa-web tg-web embeddings

echo "==> Pruning dangling images"
docker image prune -f >/dev/null

echo
echo "✓ Staging deploy complete."
echo "  Tail logs:    ${COMPOSE} logs -f"
WEB_PORT_VALUE="$(grep -m1 '^WEB_PORT=' .env.staging | cut -d= -f2)"
echo "  Visit:        http://\$(curl -s ifconfig.me):${WEB_PORT_VALUE:-8080}/"
