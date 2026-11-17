# Terraform — multi-instance-high-availability

Infrastructure for `openspec/changes/multi-instance-high-availability/`: RDS PostgreSQL
Multi-AZ, ElastiCache Redis Multi-AZ, a shared EFS filesystem for uploads, a second EC2
instance, and an ALB in front of both instances. See that change's `design.md` for why each
of these choices was made over the alternatives considered.

**Nothing here has been applied.** This is real, complete, reviewed Terraform — but actually
running it creates real AWS resources with a real recurring cost (RDS Multi-AZ + ElastiCache
Multi-AZ + a second EC2 instance + an ALB is meaningfully more than one EC2 box). Review it,
fill in `terraform.tfvars`, and apply it yourself when you're ready for that cost and have
real AWS credentials — this was never run against a live AWS account.

## What this does NOT do

Deliberately, per `main.tf`'s header comment: it never creates or modifies the **existing**
EC2 instance, its security group, or the VPC. Every existing resource is referenced by ID via
a variable you fill in — nothing is looked up by name or tag, since this repo has no way to
know how your account's resources are named. A few things are called out as manual follow-up
steps in the file comments (e.g. adding an inbound rule to the *existing* instance's security
group) rather than silently assumed.

Also out of scope here — these are real AWS console/CLI steps from `tasks.md`, not something
Terraform should do for you:
- Migrating the actual data (Postgres dump/restore, uploads onto EFS) — `tasks.md` groups 3
  and 5 cover this with the existing `disaster-recovery-automation` backup/restore tooling.
- Cutting `deploy/.env` over to the new endpoints, or flipping DNS to the ALB.
- The manual RDS/ElastiCache failover drills (`tasks.md` 3.5, 4.4) — these are AWS console
  operations with no Terraform equivalent; a mock failover would prove nothing about whether
  real Multi-AZ failover actually works.

## Prerequisites

1. **Verify pgvector compatibility first** (`tasks.md` task 3.1) — confirm the exact pgvector
   extension version RDS ships for `var.postgres_engine_version` covers what the schema
   needs, before anything else.
2. Real AWS credentials with permission to create RDS/ElastiCache/EFS/EC2/ALB/ACM resources,
   configured however you normally configure the AWS provider (env vars, a profile, etc.) —
   not something this repo stores or manages.
3. Copy `terraform.tfvars.example` to `terraform.tfvars` (gitignored) and fill in every value
   — in particular `vpc_id`, `subnet_ids` (at least 2 AZs), and
   `existing_instance_security_group_id`, which you'll need to look up from the AWS console
   for your actual existing instance.
4. `terraform init`

## Apply order

Matches `design.md`'s migrate-alongside-then-cutover plan — **don't** `terraform apply` the
whole thing in one shot the first time. Target each piece, verify it, then move to the next:

```bash
# 1. RDS, alongside the existing self-hosted Postgres (tasks.md 3.2)
terraform apply -target=aws_db_instance.postgres -target=aws_db_subnet_group.postgres -target=aws_security_group.postgres -target=aws_db_parameter_group.postgres

# ... migrate data (tasks.md 3.3-3.4), cut deploy/.env over, run the RDS failover drill
# (tasks.md 3.5) — all manual, not Terraform — before continuing.

# 2. ElastiCache, alongside the existing self-hosted redis (tasks.md 4.1)
terraform apply -target=aws_elasticache_replication_group.redis -target=aws_elasticache_subnet_group.redis -target=aws_security_group.redis

# ... run the 4.2 smoke test, cut deploy/.env over (REDIS_TLS=true too — see task 4.0),
# run the ElastiCache failover drill (tasks.md 4.4) — before continuing.

# 3. EFS (tasks.md 5.1b) — must land before the second instance (step 4) goes live
terraform apply -target=aws_efs_file_system.uploads -target=aws_efs_mount_target.uploads -target=aws_security_group.efs

# ... migrate existing uploads onto it, add EFS_UPLOADS_DNS_NAME to deploy/.env, confirm
# `docker compose -f docker-compose.yml -f docker-compose.ha.yml up -d` mounts it correctly
# on the EXISTING instance first, before adding a second one.

# 4. The second EC2 instance, the ALB, and the ACM certificate (tasks.md 5.2-5.6)
terraform apply

# ... add the manual security-group rule this file can't add for you (see alb.tf's comment),
# deploy the app onto the new instance (SSH + setup-ec2.sh + the existing deploy.sh, or the
# reworked multi-target version once tasks.md group 6 exists), run the ALB smoke test
# (tasks.md 5.4), then flip DNS (tasks.md 5.6).
```

## Outputs

After applying, `terraform output` gives you exactly what goes into `deploy/.env`:
`postgres_endpoint`/`postgres_port` → `POSTGRES_HOST`/`POSTGRES_PORT`;
`redis_primary_endpoint` → `REDIS_HOST` (with `REDIS_TLS=true`); `efs_uploads_dns_name` →
`EFS_UPLOADS_DNS_NAME`; `alb_dns_name`/`alb_zone_id` → wherever you point the product domain's
DNS record.
