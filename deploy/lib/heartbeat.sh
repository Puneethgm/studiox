#!/usr/bin/env bash
#
# Shared dead-man's-switch threshold logic (disaster-recovery-automation
# tasks 6.1, 6.4) — a pure function so the "is this timestamp older than
# the threshold" comparison can be unit-tested with synthetic timestamps
# right at the boundary, instead of only ever being exercised against
# whatever S3 happens to return. Sourced by backup_heartbeat_check.sh;
# never run directly.

# heartbeat_is_stale <timestamp> <threshold-hours> <now-epoch>
# <timestamp> is anything `date -d` can parse (aws s3api's LastModified
# is ISO 8601, e.g. "2026-11-17T03:00:00+00:00"). Returns success (0) if
# the timestamp is older than threshold-hours before now-epoch —
# i.e. it IS stale — and failure (1) if it's still fresh.
heartbeat_is_stale() {
  local timestamp="$1"
  local threshold_hours="$2"
  local now_epoch="$3"

  local ts_epoch
  ts_epoch="$(date -u -d "${timestamp}" +%s)" || return 1

  local cutoff_epoch=$(( now_epoch - threshold_hours * 3600 ))

  [ "${ts_epoch}" -lt "${cutoff_epoch}" ]
}
