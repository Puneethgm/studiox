# tasks.md 5.2 — the second EC2 instance. Reuses the existing instance's
# security group (so nothing has to be reconfigured on the box that
# already works) and bootstraps itself close to what
# deploy/setup-ec2.sh does by hand today — this is a starting point, not
# a replacement for actually running setup-ec2.sh/deploy.sh once task 6's
# multi-target deploy rework exists.

resource "aws_instance" "second" {
  ami                    = var.ec2_ami_id
  instance_type          = var.ec2_instance_type
  key_name               = var.ec2_key_name
  subnet_id              = var.subnet_ids[0]
  vpc_security_group_ids = [var.existing_instance_security_group_id]

  root_block_device {
    volume_size = 30
    volume_type = "gp3"
    encrypted   = true
  }

  # nfs-common is required on the host for Docker's `local` driver to
  # mount the NFS-backed uploads_data volume (docker-compose.ha.yml) —
  # not installed by setup-ec2.sh today since the single-box deployment
  # never needed it.
  user_data = <<-EOF
    #!/usr/bin/env bash
    set -euo pipefail
    apt-get update -y
    apt-get install -y nfs-common git
  EOF

  tags = merge(local.tags, { Name = "${local.name_prefix}-api-2" })
}
