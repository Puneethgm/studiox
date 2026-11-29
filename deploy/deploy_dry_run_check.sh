#!/usr/bin/env bash
#
# Scripted check for deploy.sh's --dry-run mode (multi-instance-high-
# availability task 6.2) — asserts the printed plan is correct for both
# the default single-box case and a multi-target DEPLOY_TARGETS case,
# without touching git, Docker, or any real host. Meant to run in CI
# (see .github/workflows/security.yml) or locally, matching this repo's
# existing *_check.sh pattern (e.g. backup_encryption_check.sh).

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

mkdir -p "${TMP_DIR}/deploy"
cp "${DEPLOY_DIR}/deploy.sh" "${TMP_DIR}/deploy/deploy.sh"

FAILED=0

assert_contains() {
  local description="$1" haystack="$2" needle="$3"
  if [[ "${haystack}" == *"${needle}"* ]]; then
    echo "OK: ${description}"
  else
    echo "FAIL: ${description} — expected to find: ${needle}" >&2
    FAILED=1
  fi
}

assert_not_contains() {
  local description="$1" haystack="$2" needle="$3"
  if [[ "${haystack}" != *"${needle}"* ]]; then
    echo "OK: ${description}"
  else
    echo "FAIL: ${description} — expected NOT to find: ${needle}" >&2
    FAILED=1
  fi
}

# --- Case 1: default (no DEPLOY_TARGETS) — must behave as single-box,
# unchanged from before this task existed ---
cat > "${TMP_DIR}/deploy/.env" <<'EOF'
POSTGRES_HOST=localhost
POSTGRES_USER=x
POSTGRES_DB=x
EOF

OUTPUT_1=$(cd "${TMP_DIR}" && bash deploy/deploy.sh --dry-run 2>&1)
echo "${OUTPUT_1}"
assert_contains "default case: exactly 1 target" "${OUTPUT_1}" "1 target(s): local"
assert_contains "default case: local target runs migrate (skip_migrate=0)" "${OUTPUT_1}" "deploy_local_steps(skip_migrate=0)"
assert_not_contains "default case: no SSH command printed" "${OUTPUT_1}" "would run over SSH"

# --- Case 2: DEPLOY_TARGETS with two remote hosts — first runs
# migrate, second is skip-migrate, both go over SSH ---
cat > "${TMP_DIR}/deploy/.env" <<'EOF'
POSTGRES_HOST=rds-endpoint
POSTGRES_USER=x
POSTGRES_DB=x
DEPLOY_TARGETS=ubuntu@10.0.1.10,ubuntu@10.0.1.11
EOF

OUTPUT_2=$(cd "${TMP_DIR}" && bash deploy/deploy.sh --dry-run 2>&1)
echo "${OUTPUT_2}"
assert_contains "multi-target case: exactly 2 targets listed" "${OUTPUT_2}" "2 target(s): ubuntu@10.0.1.10 ubuntu@10.0.1.11"
assert_contains "multi-target case: first target has no --skip-migrate" "${OUTPUT_2}" "[ubuntu@10.0.1.10] would run over SSH: cd ~/studiox && bash deploy/deploy.sh --remote-worker
"
assert_contains "multi-target case: second target has --skip-migrate" "${OUTPUT_2}" "[ubuntu@10.0.1.11] would run over SSH: cd ~/studiox && bash deploy/deploy.sh --remote-worker --skip-migrate"

# --- Case 3: an unknown flag must fail fast, not silently proceed ---
set +e
OUTPUT_3=$(cd "${TMP_DIR}" && bash deploy/deploy.sh --bogus-flag 2>&1)
STATUS_3=$?
set -e
echo "${OUTPUT_3}"
if [ "${STATUS_3}" -ne 0 ]; then
  echo "OK: unknown flag exits non-zero"
else
  echo "FAIL: unknown flag should have exited non-zero" >&2
  FAILED=1
fi

if [ "${FAILED}" -ne 0 ]; then
  echo "FAILED: deploy dry-run check" >&2
  exit 1
fi
echo "OK: deploy dry-run check — all assertions passed"
