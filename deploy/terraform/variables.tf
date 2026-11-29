# Every variable here with no default must be filled in via
# terraform.tfvars (copied from terraform.tfvars.example) before `plan`
# will succeed — none of these are guessed or defaulted to something that
# would silently point at the wrong account/VPC/existing instance.

variable "aws_region" {
  description = "AWS region the existing EC2 instance (and everything new) lives in."
  type        = string
  default     = "ap-southeast-1" # Singapore — matches the product's existing SGT-calendar-day assumptions elsewhere in the codebase; override if the real deployment is elsewhere.
}

variable "vpc_id" {
  description = "The VPC the existing EC2 instance already runs in. Required — not looked up by tag, since this repo doesn't know how it's tagged."
  type        = string
}

variable "subnet_ids" {
  description = "At least 2 subnets in different Availability Zones, in the same VPC as the existing instance — required for RDS/ElastiCache Multi-AZ and for the ALB."
  type        = list(string)

  validation {
    condition     = length(var.subnet_ids) >= 2
    error_message = "Multi-AZ RDS/ElastiCache and the ALB both require subnets in at least 2 distinct Availability Zones."
  }
}

variable "existing_instance_security_group_id" {
  description = "Security group already attached to the current, single EC2 instance — the new RDS/ElastiCache/EFS security groups allow inbound from this group, and the new second EC2 instance reuses it, so nothing has to be reconfigured on the existing box."
  type        = string
}

variable "ec2_ami_id" {
  description = "AMI ID for the second EC2 instance. Use the same AMI family the existing instance runs (plain Ubuntu, per deploy/setup-ec2.sh) — find the current Ubuntu 22.04/24.04 LTS AMI ID for var.aws_region via the AWS console or `aws ec2 describe-images`, don't reuse an application-specific AMI since none is built by this repo."
  type        = string
}

variable "ec2_instance_type" {
  description = "Instance type for the second EC2 instance. Match whatever size the existing single instance is — not guessed here since this repo doesn't know it."
  type        = string
}

variable "ec2_key_name" {
  description = "EC2 key pair name for SSH access to the second instance — same key used for the existing instance, if you want one key for both."
  type        = string
}

variable "postgres_db_name" {
  description = "Database name — must match deploy/.env's POSTGRES_DB (projectx by default, see deploy/.env.example) for the migrated data to be found at its expected name."
  type        = string
  default     = "projectx"
}

variable "postgres_master_username" {
  description = "RDS master username. Not reused from the self-hosted POSTGRES_USER on purpose — RDS's master user is a separate credential from the start, not a migrated one."
  type        = string
  default     = "projectx_admin"
}

variable "postgres_master_password" {
  description = "RDS master password — generate one with `openssl rand -base64 32` and set it in terraform.tfvars (gitignored), never commit it. No default."
  type        = string
  sensitive   = true
}

variable "postgres_engine_version" {
  description = "RDS PostgreSQL engine version. Verify this against the pgvector extension version available on RDS BEFORE applying (task 3.1 in tasks.md) — the self-hosted image is pgvector/pgvector:pg16, so this should be a pg16.x RDS version, but confirm the exact pgvector version RDS ships for it covers what the schema needs. AWS periodically drops old minor versions — run `aws rds describe-db-engine-versions --engine postgres --query \"DBEngineVersions[?starts_with(EngineVersion, '16.')].EngineVersion\"` for your region before applying, rather than trusting this default to still exist."
  type        = string
  default     = "16.15"
}

variable "postgres_instance_class" {
  description = "RDS instance class. db.t3.medium is a reasonable small-production starting point, not a sized recommendation for this specific workload — size this against the existing box's actual Postgres resource usage, not guessed here."
  type        = string
  default     = "db.t3.medium"
}

variable "postgres_allocated_storage_gb" {
  description = "RDS allocated storage in GB. Size this against the existing database's actual disk usage (`du -sh` on the self-hosted postgres volume, or the DB's own size) — not guessed here."
  type        = number
  default     = 50
}

variable "redis_node_type" {
  description = "ElastiCache node type. cache.t3.medium is a reasonable small-production starting point — size against the existing redis container's actual memory usage, not guessed here."
  type        = string
  default     = "cache.t3.medium"
}

variable "redis_auth_token" {
  description = "ElastiCache AUTH token (Redis password). Generate one with `openssl rand -base64 32` and set it in terraform.tfvars (gitignored), never commit it. No default. Must be 16-128 printable ASCII characters per ElastiCache's own requirement."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.redis_auth_token) >= 16 && length(var.redis_auth_token) <= 128
    error_message = "ElastiCache AUTH tokens must be 16-128 characters."
  }
}

variable "acm_certificate_domain" {
  description = "The real product domain the ALB serves (e.g. the domain deploy/nginx/nginx/nginx.conf's 'ACTIVE: HTTPS & Domain Setup' server block already terminates TLS for) — NOT the two pm2-hosted client domains (fs8tanjongpagar.1herosocial.ai, bfttamanjurong.1herosocial.ai), which stay off this infrastructure per design.md."
  type        = string
}

variable "route53_zone_id" {
  description = "Route53 hosted zone ID for acm_certificate_domain, used for DNS-validating the ACM certificate automatically. Leave blank to validate manually instead (Terraform will output the validation records to create by hand)."
  type        = string
  default     = ""
}

variable "enable_https" {
  description = "Whether to create the ALB's HTTPS (443) listener and HTTP->HTTPS redirect. Requires acm_certificate_domain's ACM certificate to actually be validated (DNS record added, see acm_certificate_validation_records output) — an unvalidated cert cannot be attached to a listener, AWS rejects it. Leave false to run the ALB as plain HTTP only (port 80 forwards straight to nginx) until DNS access is available to validate the cert; flip to true and re-apply once it's validated."
  type        = bool
  default     = false
}
