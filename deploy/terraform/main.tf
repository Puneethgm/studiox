# Infrastructure for multi-instance-high-availability (see
# openspec/changes/multi-instance-high-availability/). Provisions what
# design.md recommends: RDS PostgreSQL Multi-AZ (replacing the self-hosted
# postgres/postgres_replica containers), ElastiCache Redis Multi-AZ
# (replacing the self-hosted redis container), an EFS filesystem shared
# across instances (replacing the per-instance uploads_data volume), a
# second EC2 instance, and an ALB in front of both.
#
# This file intentionally does NOT create or modify anything that already
# exists (the current EC2 instance, its security group, the VPC) — every
# existing resource is referenced by ID via a variable, never assumed or
# looked up by name/tag, since this repo doesn't know those IDs. Fill them
# in via terraform.tfvars (copy terraform.tfvars.example) before running
# `terraform plan`.
#
# Nothing in this directory has been applied. See README.md for the order
# to apply things in — it matches design.md's migrate-alongside-then-
# cutover plan, not a single `terraform apply` for everything at once.

terraform {
  required_version = ">= 1.5"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

locals {
  name_prefix = "projectx-ha"
  tags = {
    Project   = "projectx"
    ManagedBy = "terraform"
    Change    = "multi-instance-high-availability"
  }
}
