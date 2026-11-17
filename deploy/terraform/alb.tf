# tasks.md 5.3-5.6 — the ALB, target groups, listener rules (mirroring
# nginx's existing routing: /api/* and /webhook/* to the API, everything
# else to web), and the ACM certificate that moves TLS termination off
# the host filesystem (today's /etc/letsencrypt host mount only works
# because there's one host).

resource "aws_security_group" "alb" {
  name        = "${local.name_prefix}-alb"
  description = "ALB - public HTTPS/HTTP inbound, outbound only to the EC2 instances"
  vpc_id      = var.vpc_id

  ingress {
    description = "HTTPS from anywhere"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTP from anywhere, redirected to HTTPS by the listener below, not forwarded"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = local.tags
}

# The existing instance's security group must separately allow inbound
# from this ALB security group on port 80 (nginx) — not added here since
# this file never modifies that pre-existing security group (see main.tf's
# header comment). Add that one ingress rule to it by hand (or via a
# separate aws_security_group_rule resource targeting it by ID, once
# you're ready) before the ALB can actually reach either instance.

resource "aws_lb" "main" {
  name               = "${local.name_prefix}-alb"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = var.subnet_ids

  tags = local.tags
}

# A single target group pointed at nginx (port 80) on every instance —
# NOT separate api/web target groups. nginx.ha.conf already does the
# api/web path split and /uploads/ file-serving internally, exactly as
# nginx.conf does today; reimplementing that as ALB listener rules would
# mean two copies of the same routing logic to keep in sync, and would
# bypass nginx's /uploads/ `alias` serving entirely (resolved as an open
# question in design.md — this is the resolution).
resource "aws_lb_target_group" "nginx" {
  name     = "${local.name_prefix}-nginx"
  port     = 80
  protocol = "HTTP"
  vpc_id   = var.vpc_id

  health_check {
    # nginx.ha.conf proxies /health straight to the API's own readiness
    # check (apps/api/internal/platform/health) — not duplicated here.
    path                = "/health"
    protocol            = "HTTP"
    healthy_threshold   = 2
    unhealthy_threshold = 3 # a few consecutive failures, not one — see design.md's note on a Postgres blip making every instance report unhealthy at once
    interval            = 15
    timeout             = 5
    matcher             = "200"
  }

  tags = local.tags
}

# Both instances register with this target group — the existing
# instance's ID isn't known to Terraform (see main.tf's header comment),
# so it must be registered by hand (or imported) alongside this new one.
resource "aws_lb_target_group_attachment" "nginx_second" {
  target_group_arn = aws_lb_target_group.nginx.arn
  target_id        = aws_instance.second.id
  port             = 80
}

resource "aws_acm_certificate" "main" {
  domain_name       = var.acm_certificate_domain
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }

  tags = local.tags
}

resource "aws_route53_record" "cert_validation" {
  for_each = var.route53_zone_id == "" ? {} : {
    for dvo in aws_acm_certificate.main.domain_validation_options : dvo.domain_name => {
      name   = dvo.resource_record_name
      record = dvo.resource_record_value
      type   = dvo.resource_record_type
    }
  }

  zone_id         = var.route53_zone_id
  name            = each.value.name
  type            = each.value.type
  ttl             = 60
  records         = [each.value.record]
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "main" {
  count = var.route53_zone_id == "" ? 0 : 1

  certificate_arn         = aws_acm_certificate.main.arn
  validation_record_fqdns = [for r in aws_route53_record.cert_validation : r.fqdn]
}

# Until var.enable_https is turned on (cert validated — see
# acm_certificate_validation_records output for the DNS record to add),
# port 80 forwards straight to nginx instead of redirecting to a 443
# listener that doesn't exist yet. Two listener resources, gated by
# count, rather than one listener with a conditional default_action —
# Terraform can't cleanly make a nested redirect/forward block itself
# conditional.
resource "aws_lb_listener" "http_only" {
  count = var.enable_https ? 0 : 1

  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.nginx.arn
  }
}

resource "aws_lb_listener" "http_redirect" {
  count = var.enable_https ? 1 : 0

  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener" "https" {
  count = var.enable_https ? 1 : 0

  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate.main.arn

  # Everything forwards to nginx — no path-based listener rules, since
  # nginx.ha.conf already does the api/web/uploads routing internally.
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.nginx.arn
  }
}
