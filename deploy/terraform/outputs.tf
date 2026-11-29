output "postgres_endpoint" {
  description = "RDS endpoint — set as POSTGRES_HOST in deploy/.env (tasks.md 3.5)."
  value       = aws_db_instance.postgres.address
}

output "postgres_port" {
  value = aws_db_instance.postgres.port
}

output "redis_primary_endpoint" {
  description = "ElastiCache primary endpoint — set as REDIS_HOST in deploy/.env, alongside REDIS_TLS=true (tasks.md 4.3)."
  value       = aws_elasticache_replication_group.redis.primary_endpoint_address
}

output "efs_uploads_dns_name" {
  description = "EFS filesystem DNS name — set as EFS_UPLOADS_DNS_NAME in deploy/.env, same value on both EC2 instances (docker-compose.ha.yml)."
  value       = "${aws_efs_file_system.uploads.id}.efs.${var.aws_region}.amazonaws.com"
}

output "second_instance_id" {
  value = aws_instance.second.id
}

output "second_instance_private_ip" {
  value = aws_instance.second.private_ip
}

output "alb_dns_name" {
  description = "ALB's own DNS name — point the product domain's DNS record here (tasks.md 5.6), e.g. a Route53 ALIAS record if using Route53."
  value       = aws_lb.main.dns_name
}

output "alb_zone_id" {
  description = "ALB's hosted zone ID — needed alongside alb_dns_name for a Route53 ALIAS record."
  value       = aws_lb.main.zone_id
}

output "acm_certificate_arn" {
  value = aws_acm_certificate.main.arn
}

output "acm_certificate_validation_records" {
  description = "If route53_zone_id was left blank, these are the DNS records to create by hand to validate the ACM certificate."
  value = [
    for dvo in aws_acm_certificate.main.domain_validation_options : {
      name  = dvo.resource_record_name
      type  = dvo.resource_record_type
      value = dvo.resource_record_value
    }
  ]
}
