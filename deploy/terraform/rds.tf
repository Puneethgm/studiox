# tasks.md 3.2 — RDS PostgreSQL Multi-AZ, provisioned alongside the
# existing self-hosted postgres/postgres_replica containers (not replacing
# them yet — see design.md's migrate-alongside-then-cutover plan and
# tasks.md 3.3-3.6 for the data migration and cutover steps, none of which
# are Terraform's job).

resource "aws_db_subnet_group" "postgres" {
  name       = "${local.name_prefix}-postgres"
  subnet_ids = var.subnet_ids
  tags       = local.tags
}

resource "aws_security_group" "postgres" {
  name        = "${local.name_prefix}-postgres"
  description = "RDS PostgreSQL - inbound only from the existing EC2 instance security group"
  vpc_id      = var.vpc_id

  ingress {
    description     = "Postgres from the existing (and future second) EC2 instance"
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [var.existing_instance_security_group_id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = local.tags
}

resource "aws_db_parameter_group" "postgres" {
  name   = "${local.name_prefix}-postgres"
  family = "postgres16"
  tags   = local.tags

  # shared_preload_libraries isn't needed for pgvector (it's a plain
  # extension, not one requiring preload) — left out deliberately rather
  # than guessed in.
}

resource "aws_db_instance" "postgres" {
  identifier     = "${local.name_prefix}-postgres"
  engine         = "postgres"
  engine_version = var.postgres_engine_version

  instance_class    = var.postgres_instance_class
  allocated_storage = var.postgres_allocated_storage_gb
  storage_type      = "gp3"
  storage_encrypted = true

  db_name  = var.postgres_db_name
  username = var.postgres_master_username
  password = var.postgres_master_password
  port     = 5432

  multi_az               = true
  db_subnet_group_name   = aws_db_subnet_group.postgres.name
  vpc_security_group_ids = [aws_security_group.postgres.id]
  parameter_group_name   = aws_db_parameter_group.postgres.name

  backup_retention_period = 7             # RDS's own snapshot retention — complementary to, not a replacement for, the existing S3-based backup.sh tooling (see docs/disaster-recovery.md).
  backup_window           = "17:00-18:00" # 01:00-02:00 SGT — outside backup.sh's own 03:00 UTC run, so the two never overlap.
  maintenance_window      = "sun:18:00-sun:19:00"

  # pgvector is a plain CREATE EXTENSION, not something RDS needs told
  # about via a parameter group — confirm the exact version available on
  # this engine version per tasks.md task 3.1 before relying on it.

  skip_final_snapshot       = false
  final_snapshot_identifier = "${local.name_prefix}-postgres-final"
  deletion_protection       = true

  tags = local.tags
}
