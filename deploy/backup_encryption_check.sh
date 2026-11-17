#!/usr/bin/env bash
#
# Scripted round-trip check for the shared encryption helpers in
# lib/crypto.sh (platform-security-hardening task 6.4; extended to
# cover key-rotation fallback as a security hardening follow-up) —
# encrypts a known test file the same way backup.sh encrypts a dump,
# decrypts it back, and diffs against the original, using the exact
# same functions production uses rather than a separately hardcoded
# cipher. Meant to run in CI or as a pre-deploy check, not just a
# one-off manual verification. Exits non-zero if any round-trip doesn't
# match.

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/crypto.sh
. "${DEPLOY_DIR}/lib/crypto.sh"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

FAILED=0

PLAIN="${TMP_DIR}/original.txt"
ENCRYPTED="${TMP_DIR}/original.txt.enc"
printf 'backup encryption round-trip check %s\n' "$(date -u +%FT%TZ)" > "${PLAIN}"

# --- Basic round-trip with the current key ---
BACKUP_ENCRYPTION_KEY="test-only-key-$(date +%s)"
export BACKUP_ENCRYPTION_KEY
crypto_encrypt "${PLAIN}" "${ENCRYPTED}"

# The ciphertext must not contain the plaintext anywhere.
if grep -q "backup encryption round-trip" "${ENCRYPTED}" 2>/dev/null; then
  echo "FAIL: ciphertext contains recognizable plaintext" >&2
  FAILED=1
else
  echo "OK: ciphertext does not contain recognizable plaintext"
fi

if diff -q "${PLAIN}" <(crypto_decrypt_to_stdout "${ENCRYPTED}") >/dev/null 2>&1; then
  echo "OK: round-trip with the current key matches the original"
else
  echo "FAIL: round-trip with the current key does not match the original" >&2
  FAILED=1
fi

# --- Key rotation: a backup encrypted under an old key stays restorable
# via BACKUP_ENCRYPTION_KEY_PREVIOUS once BACKUP_ENCRYPTION_KEY itself
# has rotated to a new value ---
OLD_KEY="${BACKUP_ENCRYPTION_KEY}"
OLD_ENCRYPTED="${TMP_DIR}/old.txt.enc"
crypto_encrypt "${PLAIN}" "${OLD_ENCRYPTED}"

BACKUP_ENCRYPTION_KEY="a-different-rotated-key-$(date +%s)"
export BACKUP_ENCRYPTION_KEY
export BACKUP_ENCRYPTION_KEY_PREVIOUS="${OLD_KEY}"

if diff -q "${PLAIN}" <(crypto_decrypt_to_stdout "${OLD_ENCRYPTED}") >/dev/null 2>&1; then
  echo "OK: a backup encrypted under the old key still restores via BACKUP_ENCRYPTION_KEY_PREVIOUS"
else
  echo "FAIL: key-rotation fallback did not restore a backup encrypted under the old key" >&2
  FAILED=1
fi

# --- Neither the current nor the previous key should decrypt a backup
# encrypted under some unrelated third key ---
unset BACKUP_ENCRYPTION_KEY_PREVIOUS
WRONG_ENCRYPTED="${TMP_DIR}/wrong.txt.enc"
BACKUP_ENCRYPTION_KEY="some-unrelated-key" crypto_encrypt "${PLAIN}" "${WRONG_ENCRYPTED}"

if crypto_decrypt_to_stdout "${WRONG_ENCRYPTED}" >/dev/null 2>&1; then
  echo "FAIL: decrypted a backup with neither the current nor any previous key — should have failed" >&2
  FAILED=1
else
  echo "OK: a backup encrypted under an unrelated key correctly fails to decrypt"
fi

if [ "${FAILED}" -ne 0 ]; then
  echo "FAILED: backup encryption check" >&2
  exit 1
fi
echo "OK: backup encryption round-trip and key-rotation checks all passed"
