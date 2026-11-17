# tasks.md 5.1 — shared uploads storage, replacing the per-instance
# uploads_data Docker volume (found while implementing this change — see
# design.md's "Shared uploads storage" decision). Mounted at /app/uploads
# on every EC2 instance instead of a local Docker volume.

resource "aws_security_group" "efs" {
  name        = "${local.name_prefix}-efs"
  description = "EFS mount targets - inbound NFS only from the existing EC2 instance security group"
  vpc_id      = var.vpc_id

  ingress {
    description     = "NFS from the existing (and future second) EC2 instance"
    from_port       = 2049
    to_port         = 2049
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

resource "aws_efs_file_system" "uploads" {
  creation_token   = "${local.name_prefix}-uploads"
  encrypted        = true
  performance_mode = "generalPurpose"
  throughput_mode  = "bursting"

  lifecycle_policy {
    transition_to_ia = "AFTER_30_DAYS"
  }

  tags = merge(local.tags, { Name = "${local.name_prefix}-uploads" })
}

# One mount target per subnet (one per AZ) — both EC2 instances mount the
# same filesystem, each from whichever subnet/AZ it's in.
resource "aws_efs_mount_target" "uploads" {
  for_each = toset(var.subnet_ids)

  file_system_id  = aws_efs_file_system.uploads.id
  subnet_id       = each.value
  security_groups = [aws_security_group.efs.id]
}
