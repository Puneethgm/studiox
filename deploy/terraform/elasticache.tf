# tasks.md 4.1 — ElastiCache for Redis, Multi-AZ with automatic failover,
# provisioned alongside the existing self-hosted redis container (not
# replacing it yet — see tasks.md 4.2-4.5 for the cutover steps).

resource "aws_elasticache_subnet_group" "redis" {
  name       = "${local.name_prefix}-redis"
  subnet_ids = var.subnet_ids
  tags       = local.tags
}

resource "aws_security_group" "redis" {
  name        = "${local.name_prefix}-redis"
  description = "ElastiCache Redis - inbound only from the existing EC2 instance security group"
  vpc_id      = var.vpc_id

  ingress {
    description     = "Redis from the existing (and future second) EC2 instance"
    from_port       = 6379
    to_port         = 6379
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

# Multi-AZ automatic failover requires replication (>=2 cache clusters),
# hence replication_group with automatic_failover_enabled rather than a
# single aws_elasticache_cluster.
resource "aws_elasticache_replication_group" "redis" {
  replication_group_id = "${local.name_prefix}-redis"
  description          = "ProjectX Redis - session, login-lockout, TOTP-lockout, signing-keys, AI-answer-cache; Multi-AZ"

  engine         = "redis"
  engine_version = "7.1"
  node_type      = var.redis_node_type
  port           = 6379

  num_cache_clusters         = 2 # primary + 1 replica — minimum for automatic failover
  automatic_failover_enabled = true
  multi_az_enabled           = true

  subnet_group_name  = aws_elasticache_subnet_group.redis.name
  security_group_ids = [aws_security_group.redis.id]

  # AUTH + in-transit encryption are required together — the API's Redis
  # client (internal/platform/rediscache) already takes a password per
  # New(addr, password, db), so pointing it at an AUTH-protected endpoint
  # needs no code change, just the new REDIS_PASSWORD value in .env.
  transit_encryption_enabled = true
  at_rest_encryption_enabled = true
  auth_token                 = var.redis_auth_token

  snapshot_retention_limit = 7
  snapshot_window          = "17:00-18:00" # 01:00-02:00 SGT

  tags = local.tags
}
