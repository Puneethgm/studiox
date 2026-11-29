#!/usr/bin/env bash
#
# Shared backup encryption/decryption helpers (security hardening
# follow-up to disaster-recovery-automation) — a single place that
# defines the cipher and the key-rotation fallback, so every
# backup/restore script stays consistent and a cipher change only has
# to happen once. Sourced by backup.sh, backup_volumes.sh,
# restore_db.sh, restore_volumes.sh, restore_test.sh, and
# backup_encryption_check.sh; never run directly.
#
# AES-256-CBC with PBKDF2 (100,000 iterations) and a random salt.
# Protects confidentiality only, not integrity — a tampered ciphertext
# fails to decrypt cleanly rather than failing an authentication check.
# A real upgrade to authenticated encryption (e.g. AES-256-GCM) isn't
# possible through openssl's `enc` subcommand at all — it categorically
# refuses every AEAD cipher ("AEAD ciphers not supported"), regardless
# of OpenSSL version. Doing this properly would mean an Encrypt-then-MAC
# construction (a separate HMAC-SHA256 sidecar file per backup), which
# cascades into every script that uploads/deletes/prunes backup files
# (backup.sh, backup_volumes.sh, secondary_backup_sync.sh, retention) —
# scoped out as a larger follow-up, not attempted here.
#
# Key rotation: BACKUP_ENCRYPTION_KEY_PREVIOUS is optional. Set it to
# the old key during/after rotating BACKUP_ENCRYPTION_KEY so backups
# taken under the old key stay restorable until they age out of
# retention, instead of becoming permanently unreadable the moment the
# key changes.

CRYPTO_CIPHER_ARGS=(-aes-256-cbc -pbkdf2 -iter 100000)

# crypto_encrypt <input-file> <output-file>
# Encrypts with BACKUP_ENCRYPTION_KEY. Callers are expected to have
# already checked BACKUP_ENCRYPTION_KEY is set before calling this.
crypto_encrypt() {
  local input_file="$1"
  local output_file="$2"
  openssl enc "${CRYPTO_CIPHER_ARGS[@]}" -salt \
    -pass env:BACKUP_ENCRYPTION_KEY \
    -in "${input_file}" -out "${output_file}"
}

# crypto_decrypt_to_stdout <input-file>
# Decrypts to stdout, trying BACKUP_ENCRYPTION_KEY first and, if that
# fails, BACKUP_ENCRYPTION_KEY_PREVIOUS (when set). Decrypts into a
# temp file first and only emits it to stdout once openssl has fully
# succeeded — never streams a partially-decrypted/unauthenticated
# attempt to the caller. Returns non-zero if neither key works (or
# only one is configured and it doesn't work).
crypto_decrypt_to_stdout() {
  local input_file="$1"
  local tmp

  tmp="$(mktemp)"
  if openssl enc -d "${CRYPTO_CIPHER_ARGS[@]}" \
      -pass env:BACKUP_ENCRYPTION_KEY \
      -in "${input_file}" -out "${tmp}" 2>/dev/null; then
    cat "${tmp}"
    rm -f "${tmp}"
    return 0
  fi
  rm -f "${tmp}"

  if [ -n "${BACKUP_ENCRYPTION_KEY_PREVIOUS:-}" ]; then
    tmp="$(mktemp)"
    if BACKUP_ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY_PREVIOUS}" openssl enc -d "${CRYPTO_CIPHER_ARGS[@]}" \
        -pass env:BACKUP_ENCRYPTION_KEY \
        -in "${input_file}" -out "${tmp}" 2>/dev/null; then
      cat "${tmp}"
      rm -f "${tmp}"
      return 0
    fi
    rm -f "${tmp}"
  fi

  return 1
}
