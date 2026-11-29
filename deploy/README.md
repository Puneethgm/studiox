# Deploy — single-EC2 Docker

Everything in this folder is the production deployment for Project-X. One
box, Docker Compose, no CI/CD, no image registry. SSH in, run a script, the
app is live.

```
deploy/
  docker-compose.yml      # the stack: postgres (+ replica) + redis + api + web + nginx + one-shots — LIVE / this is the one that runs in production
  docker-compose.prod.yml # STALE duplicate, not used anywhere — scheduled for removal, see note below
  postgres/                # replication init scripts + replica entrypoint, mounted into docker-compose.yml
  api.Dockerfile          # multi-stage Go build → distroless (~30 MB)
  web.Dockerfile          # multi-stage Next.js → standalone (~150 MB)
  nginx/default.conf      # reverse proxy: /api/* → api,  /* → web
  setup-ec2.sh            # one-time: install Docker, swap, dirs, backup/restore-test crons
  deploy.sh               # day-to-day: pull → build → migrate → seed → up
  backup.sh               # nightly pg_dump + offsite S3 copy (installed into cron by setup-ec2.sh)
  backup_volumes.sh       # nightly uploads_data + wa_auth_data volume backup + offsite S3 copy (installed into cron by setup-ec2.sh)
  restore_test.sh         # quarterly automated restore drill (installed into cron by setup-ec2.sh)
  .env.example            # production env template
  .env                    # YOUR real values (gitignored)
  secrets/                # mounted at /secrets in the api container
  backups/                # gzipped pg_dump + tar'd volume backups
```

See [`docs/disaster-recovery.md`](../docs/disaster-recovery.md) for the full
retention policy and RTO/RPO targets per data class.

> **Note:** `docker-compose.prod.yml` is a stale duplicate of `docker-compose.yml`
> and is not referenced by any script here — `docker-compose.yml` is the only
> one actually deployed. It's left in place for now; removing it is a
> separate cleanup decision, not done as part of this change.

---

## First-time setup (run once on a fresh EC2)

### 1. SSH in and clone

```bash
ssh -i studiox.pem ubuntu@13.250.175.113
git clone https://github.com/mdfawaz1/studiox.git
cd studiox
```

### 2. Bootstrap the box

```bash
bash deploy/setup-ec2.sh
```

This installs Docker + Compose plugin, adds `ubuntu` to the `docker` group,
provisions a 2GB swapfile, and installs the five disaster-recovery backup
cron jobs (nightly DB + volume backups, quarterly restore test, heartbeat
check, secondary offsite sync). **Log out + back in afterward** so the group
membership takes effect.

**Adding a second (or third, ...) instance for high availability?** Those
five cron jobs all run against the *same shared* RDS instance and S3
bucket — running them from every instance would mean N backup/retention
runs racing each other on the same keys, not just wasted duplicate work.
Pick exactly one instance as the "primary" for backup purposes and bootstrap
every other one with:

```bash
bash deploy/setup-ec2.sh --secondary
```

This skips installing all five backup-related cron jobs; everything else
(Docker, swapfile, dirs) is installed as normal. It's a command-line flag,
not a `deploy/.env` setting, because this script runs before `deploy/.env`
exists on a fresh box (see step 4 below).

### 3. Open port 80 in the EC2 security group

In the AWS console: EC2 → Instances → your instance → Security → click the
security group → Inbound rules → Edit → add `HTTP (80)` from `0.0.0.0/0`.
(Add `443` too for when you set up TLS.)

### 4. Configure environment

```bash
cp deploy/.env.example deploy/.env
nano deploy/.env       # fill in real values; see notes inside the file
```

Key values you must change:
- `POSTGRES_PASSWORD` — long random
- `JWT_SECRET` — 32+ random chars
- `REDIS_PASSWORD` — long random (stack refuses to start without it — see below)
- `SUPER_ADMIN_PASSWORD` — your login password
- `COOKIE_DOMAIN` and `PUBLIC_FORM_BASE_URL` — your IP (or domain when added)

### Redis (AI answer cache)

The `redis` service backs a per-studio cache of AI-generated answers (chat
replies, conversation summaries, style-profile rebuilds, AI-generated
templates) — an identical prompt for the same studio is served from Redis
instead of paying for and waiting on another Groq/Gemini/Claude call. It's
backend-network-only (never exposed on a host port) and requires
`REDIS_PASSWORD` to start at all — the stack fails fast with a clear message
if it's unset, same as `JWT_SECRET`/`TOKEN_ENCRYPTION_KEY`.

It holds no data worth keeping: no volume, safe to lose on restart or
redeploy — the api container transparently falls back to calling the model
directly if Redis is ever unreachable.

### 5. (Optional) Google Sheets

If you're enabling Sheets exports, drop the service-account JSON at
`deploy/secrets/google-credentials.json` and set `GOOGLE_SHEETS_ID` in
`.env`. See [`docs/SETUP_GOOGLE_SHEETS.md`](../docs/SETUP_GOOGLE_SHEETS.md).

### 6. First deploy

```bash
bash deploy/deploy.sh
```

Builds images (~3 min on first run, faster after thanks to layer cache),
brings up Postgres, runs migrations, seeds the super admin, starts the
stack. When it finishes, browse to `http://<your-ip>/` and sign in.

---

## Day-to-day

After local code changes, push to GitHub, then on the box:

```bash
ssh -i studiox.pem ubuntu@13.250.175.113
cd studiox
bash deploy/deploy.sh
```

That's it. Migrations run before the new api container takes traffic, so
schema changes are safe.

---

## Common operations

```bash
# Tail live logs from everything
docker compose -f deploy/docker-compose.yml logs -f

# Tail one service
docker compose -f deploy/docker-compose.yml logs -f api
docker compose -f deploy/docker-compose.yml logs -f web

# Status of all services
docker compose -f deploy/docker-compose.yml ps

# Restart a service
docker compose -f deploy/docker-compose.yml restart api

# Open a psql shell
docker compose -f deploy/docker-compose.yml exec postgres \
  psql -U "$POSTGRES_USER" "$POSTGRES_DB"

# Shell into a container
docker compose -f deploy/docker-compose.yml exec api sh   # (won't work — distroless has no shell)
docker compose -f deploy/docker-compose.yml exec web sh

# Re-seed the super admin (e.g. after changing the password in .env)
docker compose -f deploy/docker-compose.yml --profile tools run --rm seed
```

---

## Backups

```bash
# Manual on-demand backup
bash deploy/backup.sh          # database
bash deploy/backup_volumes.sh  # uploads_data + wa_auth_data

# Nightly crons are installed automatically by setup-ec2.sh (idempotent —
# safe to re-run setup-ec2.sh after an upgrade, it won't double-install):
#   0 3 * * *  /home/ubuntu/studiox/deploy/backup.sh          >> /var/log/projectx-backup.log 2>&1
#   15 3 * * * /home/ubuntu/studiox/deploy/backup_volumes.sh  >> /var/log/projectx-backup-volumes.log 2>&1
# Check they're there:
crontab -l | grep -E 'backup\.sh|backup_volumes\.sh'

# Restore — one command, via deploy/restore_db.sh. Defaults to the
# newest backup; --yes-i-am-sure is required or it only describes what
# it would do and exits non-zero (it overwrites $POSTGRES_HOST for real).
bash deploy/restore_db.sh --yes-i-am-sure
bash deploy/restore_db.sh --yes-i-am-sure deploy/backups/<file>.sql.gz.enc   # restore a specific backup
```

<details>
<summary>Manual restore (fallback if you want to run each step yourself)</summary>

```bash
# Restore — to $POSTGRES_HOST (the real database server), not
# `docker compose exec postgres` (that's the local, unused `postgres`
# service's own container — not where production's data lives)
openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 \
    -pass env:BACKUP_ENCRYPTION_KEY \
    -in deploy/backups/<file>.sql.gz.enc | gunzip -c | \
  docker run --rm -i --network projectx_backend --env-file deploy/.env postgres:18-alpine \
    sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" "$POSTGRES_DB"'
```

</details>

Backups land in `deploy/backups/` (gitignored), with a tiered retention:
14 days of every nightly backup, then one per ISO week for 12 more weeks
instead of deleting everything past 14 days — see
`docs/disaster-recovery.md`. Each run also copies the dump to
`s3://${S3_BUCKET}/backups/db/<file>.sql.gz.enc` (same `AWS_*`/`S3_BUCKET`
creds already used for studio logo uploads) for offsite disaster recovery.
The offsite copy is **required, not optional**: a missing `S3_BUCKET` or a
failed `aws s3 cp` is a hard failure (with a `BACKUP_ALERT_WEBHOOK_URL`
alert if configured), not a silent skip — requires the `aws` CLI on the
host (`sudo apt-get install -y awscli`; not installed by `setup-ec2.sh`).

`backup_volumes.sh` follows the exact same pattern (encrypt → tiered
retention → mandatory S3 copy → alert on failure) for the two volumes
`backup.sh` doesn't cover: `uploads_data` (studio logos/attachments) and
`wa_auth_data` (WhatsApp session/auth state, so studios don't have to
re-scan a QR code after a restore). `tg-web` has no volume of its own — its
session is a single string already stored encrypted in Postgres.

Restoring either volume is also one command, via `deploy/restore_volumes.sh
<uploads|wa_auth> --yes-i-am-sure [backup-file]` — same
dry-run-without-confirmation behavior as `restore_db.sh`. **Stop the
dependent service first** so nothing is reading/writing the volume
mid-extract: `docker compose stop api` before restoring `uploads`,
`docker compose stop wa-web` before restoring `wa_auth` — then start it
back up once the restore completes.

```bash
bash deploy/restore_volumes.sh uploads --yes-i-am-sure    # defaults to the newest uploads backup
bash deploy/restore_volumes.sh wa_auth --yes-i-am-sure deploy/backups/wa_auth_<ts>.tar.gz.enc
```

### Restore drill

Backups are only as good as your last successful restore.
`deploy/restore_test.sh` runs this automatically — installed into cron by
`setup-ec2.sh` (quarterly: 1st of Jan/Apr/Jul/Oct, 04:00 UTC) — covering all
three data classes, each reported as a distinct pass/fail: the DB backup is
decrypted and restored into a scratch database with row counts compared
against the source, and the `uploads`/`wa_auth` volume backups are decrypted
and extracted into a scratch directory to confirm they're still good. Run it
manually any time with `bash deploy/restore_test.sh [backup-file]` (the DB
backup file defaults to the newest in `deploy/backups/`; the volume checks
always use the newest matching file for each label).

The steps below are the manual, step-by-step version of the same check —
useful if you want to eyeball the restored data yourself rather than just
trust the row-count comparison:

1. Pick the newest file in `deploy/backups/` (or pull the latest from
   `s3://${S3_BUCKET}/backups/db/`).
2. Spin up a scratch Postgres container — **not** the production
   `postgres` service — and restore into that:
   ```bash
   docker run --rm -d --name px-restore-drill \
     -e POSTGRES_USER="$POSTGRES_USER" \
     -e POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
     -e POSTGRES_DB="$POSTGRES_DB" \
     pgvector/pgvector:pg16
   sleep 5   # wait for it to accept connections
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 \
       -pass env:BACKUP_ENCRYPTION_KEY \
       -in deploy/backups/<file>.sql.gz.enc | gunzip -c | \
     docker exec -i px-restore-drill psql -U "$POSTGRES_USER" "$POSTGRES_DB"
   docker exec px-restore-drill psql -U "$POSTGRES_USER" "$POSTGRES_DB" -c '\dt' # sanity-check tables came back
   docker rm -f px-restore-drill
   ```
3. If the restore errors or the row/table counts look wrong, the backup
   (or the backup process) is broken — fix it before you need it for real.

### Backup dead-man's-switch

`deploy/backup_heartbeat_check.sh` — installed into cron by `setup-ec2.sh`
every 6 hours — checks that a fresh backup (within the last 36 hours) exists
in S3 for each of `db`, `uploads`, and `wa_auth`. This is deliberately
separate from `backup.sh`'s/`backup_volumes.sh`'s own failure alerts: those
can only fire while the script is actually running, so if the cron entry
that invokes them gets removed, or cron itself stops running on the box,
neither script is around to complain. This check notices that silence
instead, alerting via the same `BACKUP_ALERT_WEBHOOK_URL` and naming every
missing/stale class in one message. Run it manually any time with
`bash deploy/backup_heartbeat_check.sh`.

### Secondary offsite destination (optional)

`deploy/secondary_backup_sync.sh` — installed into cron by `setup-ec2.sh` —
optionally mirrors whatever primary backups already exist locally to a
**second** S3 bucket/account or a second EC2 host over SSH, protecting
against losing the primary `S3_BUCKET`/AWS account itself. It does **not**
shrink the RPO — the data-loss window after a disaster is still "since the
last successful primary backup run," with or without this mirror.

Off by default: with `SECONDARY_BACKUP_TARGET_TYPE` unset in `.env`, this
script is a no-op, safe to leave installed in cron even before anyone opts
in. To enable it, set in `.env`:

```bash
# Either:
SECONDARY_BACKUP_TARGET_TYPE=s3
SECONDARY_S3_BUCKET=your-second-bucket
SECONDARY_AWS_ACCESS_KEY_ID=...
SECONDARY_AWS_SECRET_ACCESS_KEY=...
SECONDARY_AWS_REGION=...

# Or:
SECONDARY_BACKUP_TARGET_TYPE=ssh
SECONDARY_SSH_HOST=your-second-host
SECONDARY_SSH_USER=ubuntu
SECONDARY_SSH_KEY_PATH=deploy/secrets/secondary-backup-key   # under deploy/secrets/, same convention as other key material
SECONDARY_SSH_REMOTE_DIR=/home/ubuntu/offsite-backups

# Either way:
SECONDARY_BACKUP_RETENTION_COUNT=30   # "keep last N" at the secondary, independent of the primary's tiered retention
```

There's no separate frequency setting — this runs on whatever schedule its
one crontab line says (`30 3 * * *` by default, installed by
`setup-ec2.sh`); change how often it runs by editing that line directly,
the same way every other schedule in this deployment works.

## Read replica

`docker-compose.yml` runs a streaming (physical) read replica of
`postgres`, called `postgres_replica`, cloned via `pg_basebackup` on first
boot (see `deploy/postgres/replica-entrypoint.sh` and
`deploy/postgres/init-replication.sql`/`init-replication-hba.sh`). It's for
read-scaling and failover **visibility** only — there is no automatic
promotion/failover wired up. If the primary goes down, the replica keeps
serving stale reads (or stops receiving new WAL) but nothing fails over to
it automatically; that would be a separate, deliberately out-of-scope
change.

Requires `POSTGRES_REPLICATION_PASSWORD` in `.env` (both `postgres` and
`postgres_replica` refuse to start without it). The API can optionally
point read-only queries at `POSTGRES_READ_HOST` (defaults to
`postgres_replica` in `.env.example`) once the Go side supports it.

Check replication is actually streaming:

```bash
docker compose -f deploy/docker-compose.yml exec postgres \
  psql -U "$POSTGRES_USER" -c "SELECT * FROM pg_stat_replication;"
```

A populated row (one per connected replica) with `state = streaming` means
it's working. An empty result means the replica hasn't connected — check
`docker compose logs postgres_replica` for the `pg_basebackup` output.

---

## Observability (logs)

`docker-compose.yml` runs Loki (log storage), Promtail (ships every
container's stdout to Loki — auto-discovers containers via the Docker
socket, no per-service config needed) and Grafana (browse/search them).
Configs live in `deploy/loki/`, `deploy/promtail/`, `deploy/grafana/`.

Prometheus now runs too (for Tempo's Service Graph — see Traces below),
but there's still no app-level metrics scraping or alerting; that's
separate, later work.

Requires `GRAFANA_ADMIN_PASSWORD` in `.env` (the `grafana` service refuses
to start without it). The host port is configurable via `GRAFANA_PORT`
(default `3001`) in case something else on the box already uses it.

Grafana is bound to `127.0.0.1:${GRAFANA_PORT:-3001}` on the box only —
it is **never** exposed publicly and is not proxied through nginx. Reach
it over an SSH tunnel:

```bash
ssh -L 3001:localhost:3001 ubuntu@your-ec2-host
# then open http://localhost:3001 on your own machine, log in as
# admin / $GRAFANA_ADMIN_PASSWORD
```

Six dashboards are auto-provisioned:

- **Studio Logs** — cross-service overview, pick any `service` + `studio_id`.
- **Channel: API / WhatsApp (wa-web) / Telegram (tg-web) / Web /
  Embeddings** — one dashboard per service, each with a status tile, a
  log-rate-by-level graph, an error-rate graph, a Traces table, a Recent
  Requests table (method/path/status/duration — see Traces below), and
  the raw logs panel (filterable by `studio_id`).

The "Status" tile is a **heuristic, not a real health check** — it's
green when the service has logged anything in the last 2 minutes, red
otherwise. A hung-but-silent process would still show green. A real
up/down check needs Prometheus + an actual health-check exporter, which
is deliberately out of scope for this logs-only phase.

**Docker-only visibility**: Promtail discovers containers via the Docker
socket, so every log line in here came from a Docker container (labeled
`source=docker`). A service run locally outside Docker (e.g. `air` for Go
dev) never reaches Loki — there's no "local" view, because local-non-Docker
logs simply never arrive.

If you want `apps/web`'s local `next dev` (which runs on the host, not in
Docker) to show up in these dashboards when you use it, point it at the
containerized API instead of a host-run one: set `apps/web/.env.local`'s
`API_BASE_URL`/`NEXT_PUBLIC_API_BASE_URL` to `http://localhost:${API_PORT:-8099}`
(the `api` container's port, published to localhost for exactly this —
see `.env.example`). Anything the web UI does then flows through the Go
API container, which already logs and traces everything. Note the
container has its own, separate database — run `docker compose --profile
tools run --rm seed` once to create a super admin in it if you haven't.

Two more `deploy/.env` values need overriding for this to actually work
over plain `http://localhost`, or login will silently fail (the response
sets the session cookie, but the browser discards it and bounces you back
to the login page — confirmed live, this is exactly what happens
otherwise): `API_CORS_ORIGINS` needs `http://localhost:3010` added
(comma-separated, alongside the real one), and **`COOKIE_SECURE=false`**
+ **`COOKIE_DOMAIN=`** (blank) — the defaults are the production domain
and `Secure` (HTTPS-only), which a cookie from `localhost` over plain
HTTP can never satisfy.

In Grafana, you can also use **Explore** with the Loki datasource
directly for ad-hoc queries:

```logql
{service="api"}
{service="api", level="ERROR"}
{service="wa-web"} |= "error"
```

Note: Go services (`api`) log structured JSON via `slog` with text levels
("INFO"/"ERROR"/"WARN"); Node services (`wa-web`, `tg-web`) log via `pino`
with numeric levels (30/40/50/60). Filtering by `level` works within one
ecosystem but the values don't line up across the two — a known,
accepted limitation for now (see `deploy/promtail/promtail-config.yml`).

### Traces

`tempo` (trace storage) + `otel-collector` (receives OTLP traces, forwards
to Tempo) complete the pipeline — a log line carrying `trace_id` becomes a
clickable link straight into its Tempo trace (and back), via Grafana's
Loki/Tempo datasource correlation.

All 5 app services now emit traces: `api` (Go, `internal/platform/tracing`),
`wa-web`/`tg-web` (Node, each with its own `src/tracing.js` — duplicated
rather than shared, since they're separate deployables), `web` (Next.js,
`src/instrumentation.ts` via `@vercel/otel` — Next's own built-in hook,
not a hand-rolled middleware), and `embeddings` (Python/FastAPI,
`tracing.py` — uses `opentelemetry-instrumentation-fastapi` for the span
itself, plus a custom ASGI `AccessLogMiddleware`). Every one of these is
an independent implementation of the same idea: one OTel span per HTTP
request. `OTEL_EXPORTER_OTLP_ENDPOINT` empty disables tracing for that
service — a deliberate no-op, not an error.

One real gotcha hit building `embeddings`: Starlette wraps middleware so
the *last one added* ends up outermost. Adding `AccessLogMiddleware`
*after* `instrument_app()` put it outside the OTel span — the span landed
in Tempo fine, but `trace_id` was silently missing from every access-log
line, since the span's context had already closed by the time that code
ran. Confirmed by testing both orderings live. Fixed by registering
`AccessLogMiddleware` before `instrument_app()` runs, so it nests inside
the span instead.

All 5 services now stamp `trace_id`/`span_id` onto every log line written
during a traced request (so Loki's derivedField can link a log line
straight to its Tempo trace). `web` was the holdout — `deploy/web.Dockerfile`
runs Next's own generated `server.js` (standalone output, not a file this
repo writes), so there was no middleware chain of ours to hook into the
way the other 4 services do, and production `next start` prints nothing
to stdout for a normal request on its own — confirmed live, this also
meant its "Up" dashboard tile could never go green, since there was
nothing to count.

Fixed in `src/instrumentation.ts` by monkey-patching Node's
`http.Server.prototype.emit` at `register()` time — the same technique
OTel's own http auto-instrumentation uses — so every request through
whatever server Next.js creates internally gets one structured
access-log line. One real build-breaking gotcha along the way: Next.js
bundles `instrumentation.ts` for *both* the edge and nodejs runtimes, and
the edge/webpack bundler can't resolve a `node:http` import at all —
confirmed live, both a top-level import and a plain
`await import('node:http')` broke the production build the same way
("UnhandledSchemeError"). The fix was webpack's `webpackIgnore` magic
comment on that one import, leaving it for Node to resolve at runtime
(exactly where this code actually runs — it's gated behind
`NEXT_RUNTIME === 'nodejs'` already).

Each dashboard (overview + the 5 channel ones) has two request-level
panels:

- **Traces** — a TraceQL search against Tempo, listing that service's
  recent traces; click a row to open its full trace/flame graph. Grafana's
  built-in Tempo search table only ever shows 5 fixed columns (Trace ID,
  Start time, Service, Name, Duration) — confirmed live, span attributes
  like `http.status_code` never surface here no matter how the query is
  written, regardless of query mode (`traceql` raw text vs `traceqlSearch`
  filter builder) or panel type (`traces` vs `table`).
- **Recent requests** — the actual answer to "which URL was hit and did it
  succeed": a Loki table extracting `method`/`path`/`status`/`duration_ms`/
  `trace_id` from each service's `http_request` access-log line
  (`apps/api`'s `httpx.AccessLog`, `apps/wa-web`/`tg-web`'s
  `accessLogMiddleware` — same field names on purpose). `trace_id` there is
  the join key back to the Traces table and the full flame graph.

Neither panel is yet filterable by `studio_id` — that's only a log field
today, not a span attribute, so only `service` and time range narrow them
down.

**Service Graph** (Explore → Tempo → Query type: Service Graph) needs
Prometheus, which is now wired (`tempo`'s `metrics_generator` remote-writes
service-graph/span-metrics into it). Per-service request-rate metrics
(`traces_spanmetrics_calls_total`) work today — confirmed live. The graph
*edges* don't yet: they need two services to actually propagate trace
context across an HTTP call to each other (a client span on the caller,
linked via a `traceparent` header to a server span on the callee, same
trace), and nothing in this stack does that yet — every current span is a
single isolated request, not part of a cross-service chain. Confirmed
live: Explore's Service Graph went from erroring "No service graph
datasource selected" to the honest "No service graph data found" once
Prometheus was wired — that's the correct state until context propagation
is added, not a bug.

---

## Adding a domain + HTTPS later

Once you have DNS pointing at the box:

1. In `deploy/.env`, change `COOKIE_DOMAIN` and `PUBLIC_FORM_BASE_URL` to
   the domain. Set `COOKIE_SECURE=true`.
2. Add a certbot sidecar to `docker-compose.yml` (or run certbot directly
   on the host) and uncomment the `443:443` port + the `certs` volume in
   the `nginx` service.
3. Update `nginx/default.conf` with a `listen 443 ssl;` block and a 301
   redirect from `:80`.
4. `bash deploy/deploy.sh`.

I'll write that section out in detail when you're ready — for now the
HTTP-only setup is the right shape.

---

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `docker: command not found` after `setup-ec2.sh` | You haven't logged out + back in yet |
| `permission denied` on `/var/run/docker.sock` | Same — log out, log back in |
| `bind: address already in use :80` | Something else is on port 80 — `sudo lsof -nP -iTCP:80` |
| Web compiles but pages 500 | Check `docker compose logs web`. Common: API_BASE_URL not reaching `api:8080`. |
| Login works, then logout immediately | `COOKIE_DOMAIN` mismatch with the host you're hitting |
| Sheets worker logs `disabled — no credentials` | Either deliberate (no creds) or the file isn't at `deploy/secrets/google-credentials.json` |
