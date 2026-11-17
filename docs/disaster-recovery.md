# Disaster Recovery — retention policy & RTO/RPO targets

What gets backed up, how often, for how long, and how fast each can be
restored. See `deploy/README.md` → **Backups** for the actual commands and
cron schedule; this doc is the policy those scripts implement. All three
data classes below also support an optional secondary offsite mirror —
see "Secondary offsite destination" further down.

## Data classes

| Data class | Backed up by | Frequency | Retention | RPO (max data loss) | RTO (max time to restore) |
|---|---|---|---|---|---|
| Postgres DB (leads, campaigns, conversations, billing, settings, etc.) | `deploy/backup.sh` | Nightly, 03:00 UTC | Tiered — see below | 24h (time since last nightly dump) | One command: `deploy/restore_db.sh --yes-i-am-sure` |
| Uploads (`uploads_data` — studio logos/attachments) | `deploy/backup_volumes.sh` | Nightly, 03:15 UTC | Tiered — see below | 24h | One command: `deploy/restore_volumes.sh uploads --yes-i-am-sure` |
| WhatsApp auth/session (`wa_auth_data`) | `deploy/backup_volumes.sh` | Nightly, 03:15 UTC | Tiered — see below | 24h | One command: `deploy/restore_volumes.sh wa_auth --yes-i-am-sure`; if the archive is missing or stale, every studio must re-link WhatsApp by re-scanning a QR code instead |
| Telegram session | Already inside the Postgres dump above (`ListTGWebSessions` — a single encrypted string the Go API owns, not a separate volume) | — | — | — | — |
| Secrets / env (`deploy/.env`, `deploy/secrets/`) | **Not backed up** — intentionally excluded from the automated jobs since these are credentials, not data; losing the box means re-provisioning secrets from your own password manager / secrets store, not restoring an archive | — | — | — | — |

## Retention: tiered, not flat

Every backup (DB and both volumes) is retained daily for 14 days — covering
"we didn't notice the problem for two weeks," the realistic worst case for
slow-burn issues like a bad migration silently corrupting rows — and then at
a reduced cadence of **one backup per ISO calendar week for 12 weeks beyond
that** (98 days total), instead of deleting everything past 14 days. Each
week's survivor is whichever backup from that week is oldest; everything
past the 98-day window is deleted, both locally and from S3. This keeps a
longer-tail safety net (catching something that went unnoticed for months,
not just weeks) while still bounding storage/S3 cost — not "keep everything
forever." The keep-set logic lives in `deploy/lib/retention.sh`, shared by
`backup.sh` and `backup_volumes.sh`, and is unit-tested by
`deploy/retention_policy_check.sh` (wired into CI).

## Why nightly, not more frequent

A 24h RPO means up to a day of writes can be lost in the worst case. For
this product's actual usage pattern (lead capture, conversation history,
campaign config — not a transactional system processing money every
second, since Stripe itself is the source of truth for payments) this is
an accepted trade-off, not an oversight. Lowering it (e.g. via WAL
archiving / point-in-time recovery, or a shorter cron interval) is a valid
future step if the business ever needs a tighter RPO.

## Encryption

Every backup (`backup.sh` and `backup_volumes.sh`) is AES-256-CBC
encrypted with `BACKUP_ENCRYPTION_KEY` before it ever leaves the host —
nothing unencrypted is written to disk or shipped offsite. Losing
`BACKUP_ENCRYPTION_KEY` makes every backup unrecoverable, so it must be
stored somewhere durable and separate from the box itself (e.g. a password
manager / secrets vault), not just in `deploy/.env`. All encrypt/decrypt
calls go through `deploy/lib/crypto.sh`, so the cipher is defined in one
place — tested by `deploy/backup_encryption_check.sh`.

**Note on authenticated encryption:** CBC protects confidentiality only,
not integrity — a tampered ciphertext fails to decrypt cleanly rather than
failing a cryptographic tamper check. `openssl enc` (the CLI tool these
scripts use) refuses every AEAD cipher outright, so an upgrade to e.g.
AES-256-GCM isn't a drop-in flag change — it would need a separate
HMAC-SHA256 sidecar file per backup (Encrypt-then-MAC), which cascades
into every script that uploads/deletes/prunes backup files. Not done here;
flagged for anyone who wants to pick it up.

**Key rotation:** `BACKUP_ENCRYPTION_KEY_PREVIOUS` is optional. Set it to
the old key when rotating `BACKUP_ENCRYPTION_KEY` — every restore/decrypt
script tries the current key first, then falls back to this one, so
backups taken under the old key stay restorable until they age out of
retention instead of becoming permanently unreadable the moment the key
changes. Remove `BACKUP_ENCRYPTION_KEY_PREVIOUS` once nothing within
retention was encrypted under the old key anymore.

## Restore testing

`deploy/restore_test.sh` is the automated drill: installed into cron by
`deploy/setup-ec2.sh`, quarterly (1st of Jan/Apr/Jul/Oct, 04:00 UTC). It
covers all three data classes, each reported as a distinct pass/fail:

- **DB**: decrypts the latest backup, restores it into a scratch database,
  and compares row counts against the source — if that drift ever goes
  silent, the backup process itself is broken and nobody would know until a
  real disaster made that obvious the hard way.
- **uploads / wa_auth**: decrypts the latest volume backup for each and
  extracts it into a scratch directory (never a live volume), confirming
  the archive decrypts and extracts cleanly. There's no row-count-style
  comparison for a pile of files, so a clean decrypt + extract is the
  meaningful signal — it proves the encryption key and the archive itself
  are still good.

A failure in one data class is reported distinctly from the others — e.g. a
corrupt `wa_auth` archive fails that check without masking whether `db` or
`uploads` are still fine. `deploy/README.md` also documents the equivalent
manual steps, and a manual eyeball-the-data restore, for when you want more
than this drill's automated checks.

## Dead-man's-switch

`deploy/backup_heartbeat_check.sh` is installed into cron by
`deploy/setup-ec2.sh` every 6 hours, independent of `backup.sh`'s and
`backup_volumes.sh`'s own in-run failure alerting (`alert_and_exit`, which
can only fire while one of those scripts is actually running). It checks
that each of the `db`, `uploads`, and `wa_auth` backup prefixes in S3 has
an object newer than 36 hours (nightly + slack for a delayed run), and
alerts via `BACKUP_ALERT_WEBHOOK_URL`, naming every missing/stale class in
one message, if not. This is what notices a cron entry that got silently
removed, or `cron` itself no longer running on the box — a case the
in-script alerting can never catch, since in that case the backup script
never runs at all to complain. The threshold comparison itself lives in
`deploy/lib/heartbeat.sh`, unit-tested in isolation with synthetic
timestamps right at the 36-hour boundary.

## Secondary offsite destination (optional)

`deploy/secondary_backup_sync.sh`, installed into cron by
`deploy/setup-ec2.sh`, optionally mirrors whatever primary backups already
exist locally to a **second** S3 bucket/account or a second host over SSH
— protecting against losing the primary `S3_BUCKET`/AWS account itself.
It's off by default: with `SECONDARY_BACKUP_TARGET_TYPE` unset, it's a
no-op, so it's safe to leave installed before anyone opts in. See
`deploy/README.md` for the exact `.env` variables for each target type.

**This does not change the RPO.** The data-loss window after a disaster is
still "since the last successful primary backup run" — the secondary copy
is belt-and-suspenders for the backup *bucket/account*, not a way to
recover more recent writes. Retention at the secondary is a separate
"keep last N" count (`SECONDARY_BACKUP_RETENTION_COUNT`), independent of
the primary's tiered daily/weekly policy above — a secondary mirror's job
is "have *a* recent copy somewhere else," not to reproduce the primary's
full historical depth.

## Future: point-in-time recovery

**Evaluation spike (disaster-recovery-automation task 8.1) — not implemented.**
This section is a recommendation to revisit later, not a committed plan.

Today's RPO is "since the last successful nightly backup" (up to 24h of
writes lost in the worst case). Closing that gap to near-zero means
continuous WAL archiving / point-in-time recovery (PITR), which is a
meaningfully bigger piece of infrastructure than anything else in this
doc — a continuously-running archive process, its own storage/retention
policy, and its own restore tooling, not an incremental script change.

**pgBackRest vs wal-g, for this specific deployment (single EC2 box,
Docker Compose, one primary + one streaming replica, S3 already in use
for the existing backups):**

| | pgBackRest | wal-g |
|---|---|---|
| Maturity / feature set | Very mature; full/incremental/differential backups, parallel compression, delta restore, built-in backup verification | Simpler and narrower — WAL push/fetch plus full-backup support, less built-in tooling around verification |
| Setup complexity | Needs a repo config file (`pgbackrest.conf`) describing the stanza, retention, and storage target; more moving parts to get right the first time | Single static binary; wired in via Postgres's `archive_command`/`restore_command` — fewer concepts to learn for a first PITR setup |
| Footprint on a small box | Heavier — more features means more to configure and monitor | Lighter — matches "one EC2 box with Docker Compose" better |
| Storage cost driver | WAL archiving cost scales with write volume regardless of tool — not a differentiator between the two | Same |

**Storage cost estimate:** continuous WAL archiving adds outbound S3 PUT
traffic roughly proportional to write volume (each completed 16MB WAL
segment, or more frequently under `archive_timeout`). For this product's
actual usage pattern (lead capture, conversation history, campaign
config — not a high-write transactional ledger; Stripe owns payment
records) this is likely a modest, not dominant, cost addition, but it is
a new continuously-running cost line that nightly `pg_dump` doesn't have.

**Operational complexity:** a new always-on process to monitor (archiving
can silently fall behind or fail, which needs its own alerting — the
dead-man's-switch pattern already built for nightly backups would need a
counterpart here), and a new, more involved restore procedure (replay to
a specific point in time, not just "the last dump").

**Recommendation: defer, not adopt now.** The already-shipped combination
— nightly backups, tiered retention, one-command automated restore, a
quarterly automated restore drill, and a dead-man's-switch — gets a
reliable 24h RPO with comparatively low operational complexity, which
matches this product's actual data (not a payments ledger) and current
scale (single EC2 box, no dedicated ops team). Revisit this when either
of these becomes true: (1) the business takes on a contractual/SLA
commitment that a 24h RPO can't meet, or (2) write volume or customer
expectations grow enough that losing a day of leads/conversations
becomes a real, recurring cost. If/when that happens, **wal-g** is the
better starting point for this specific deployment — its lighter
footprint and simpler `archive_command`/`restore_command` wiring fit a
single-EC2, no-dedicated-ops-team setup better than pgBackRest's more
powerful but more configuration-heavy approach; pgBackRest becomes the
stronger choice only if this deployment later grows multiple Postgres
instances or needs its more advanced verification/parallelism features.

## What's explicitly out of scope here

- **Automatic DB failover.** `docker-compose.yml` runs a streaming read
  replica (`postgres_replica`) for read-scaling and failover
  *visibility* only — nothing auto-promotes it if the primary goes down.
  That's a high-availability change, tracked separately from this backup
  retention work.
- **Point-in-time recovery / WAL archiving.** Today's RPO is "since the
  last nightly dump," not "any point in time." See "Future: point-in-time
  recovery" above for the evaluation and recommendation (defer, not adopt
  now).
- **Secrets backup.** See the table above — out of scope by design, not
  an oversight.
