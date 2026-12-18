locals {
  name = var.project_name

  lambda_env = {
    SITES          = jsonencode(var.sites)
    TABLE_NAME     = aws_dynamodb_table.checks.name
    RETENTION_DAYS = tostring(var.retention_days)
  }
}

# ---------------------------------------------------------------------------
# Banco: histórico das checagens
# ---------------------------------------------------------------------------
resource "aws_dynamodb_table" "checks" {
  name         = "${local.name}-checks"
  billing_mode = "PAY_PER_REQUEST" # paga por uso, sem custo fixo
  hash_key     = "siteId"
  range_key    = "checkedAt"

  attribute {
    name = "siteId"
    type = "S"
  }

  attribute {
    name = "checkedAt"
    type = "S"
  }

  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }

  point_in_time_recovery {
    enabled = false
  }
}

# ---------------------------------------------------------------------------
# Alertas por e-mail (SNS)
# ---------------------------------------------------------------------------
resource "aws_sns_topic" "alerts" {
  name = "${local.name}-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.alert_email == null ? 0 : 1
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email" # a AWS manda um e-mail de confirmação antes de começar a enviar
  endpoint  = var.alert_email
}

# ---------------------------------------------------------------------------
# Código das Lambdas (gerado por `npm run build`)
# ---------------------------------------------------------------------------
data "archive_file" "checker" {
  type        = "zip"
  source_dir  = "${path.module}/../dist/checker"
  output_path = "${path.module}/.build/checker.zip"
}

data "archive_file" "api" {
  type        = "zip"
  source_dir  = "${path.module}/../dist/api"
  output_path = "${path.module}/.build/api.zip"
}

# ---------------------------------------------------------------------------
# IAM: cada Lambda só pode o que precisa (menor privilégio)
# ---------------------------------------------------------------------------
data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "checker" {
  name               = "${local.name}-checker"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role" "api" {
  name               = "${local.name}-api"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "checker" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.checker.arn}:*"]
  }
  statement {
    sid       = "WriteChecks"
    actions   = ["dynamodb:PutItem", "dynamodb:Query"]
    resources = [aws_dynamodb_table.checks.arn]
  }
  statement {
    sid       = "PublishAlerts"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.alerts.arn]
  }
}

data "aws_iam_policy_document" "api" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.api.arn}:*"]
  }
  statement {
    sid       = "ReadChecks"
    actions   = ["dynamodb:Query"]
    resources = [aws_dynamodb_table.checks.arn]
  }
}

resource "aws_iam_role_policy" "checker" {
  role   = aws_iam_role.checker.id
  policy = data.aws_iam_policy_document.checker.json
}

resource "aws_iam_role_policy" "api" {
  role   = aws_iam_role.api.id
  policy = data.aws_iam_policy_document.api.json
}

# ---------------------------------------------------------------------------
# Logs com retenção (sem isso o CloudWatch guarda para sempre e cobra)
# ---------------------------------------------------------------------------
resource "aws_cloudwatch_log_group" "checker" {
  name              = "/aws/lambda/${local.name}-checker"
  retention_in_days = var.log_retention_days
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${local.name}-api"
  retention_in_days = var.log_retention_days
}

# ---------------------------------------------------------------------------
# Lambdas
# ---------------------------------------------------------------------------
resource "aws_lambda_function" "checker" {
  function_name    = "${local.name}-checker"
  role             = aws_iam_role.checker.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"] # Graviton: mais barato que x86
  handler          = "index.handler"
  filename         = data.archive_file.checker.output_path
  source_code_hash = data.archive_file.checker.output_base64sha256
  memory_size      = 256
  timeout          = 60

  environment {
    variables = merge(local.lambda_env, { ALERT_TOPIC_ARN = aws_sns_topic.alerts.arn })
  }

  depends_on = [aws_cloudwatch_log_group.checker, aws_iam_role_policy.checker]
}

resource "aws_lambda_function" "api" {
  function_name    = "${local.name}-api"
  role             = aws_iam_role.api.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = data.archive_file.api.output_path
  source_code_hash = data.archive_file.api.output_base64sha256
  memory_size      = 256
  timeout          = 10

  environment {
    variables = local.lambda_env
  }

  depends_on = [aws_cloudwatch_log_group.api, aws_iam_role_policy.api]
}

# ---------------------------------------------------------------------------
# Agendamento: roda o checker a cada N minutos
# ---------------------------------------------------------------------------
resource "aws_cloudwatch_event_rule" "schedule" {
  name                = "${local.name}-schedule"
  schedule_expression = var.check_interval_minutes == 1 ? "rate(1 minute)" : "rate(${var.check_interval_minutes} minutes)"
}

resource "aws_cloudwatch_event_target" "checker" {
  rule = aws_cloudwatch_event_rule.schedule.name
  arn  = aws_lambda_function.checker.arn
}

resource "aws_lambda_permission" "events" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.checker.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.schedule.arn
}

# ---------------------------------------------------------------------------
# API HTTP pública: dashboard + JSON
# ---------------------------------------------------------------------------
resource "aws_apigatewayv2_api" "http" {
  name          = "${local.name}-api"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_integration" "api" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.api.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "get" {
  for_each  = toset(["GET /", "GET /{proxy+}"])
  api_id    = aws_apigatewayv2_api.http.id
  route_key = each.value
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = "$default"
  auto_deploy = true

  # Limite de requisições: protege a conta de um pico de acessos (e da conta no fim do mês).
  default_route_settings {
    throttling_burst_limit = 20
    throttling_rate_limit  = 10
  }
}

resource "aws_lambda_permission" "apigw" {
  statement_id  = "AllowApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}

# ---------------------------------------------------------------------------
# Alarme: avisa se o próprio checker começar a falhar
# ---------------------------------------------------------------------------
resource "aws_cloudwatch_metric_alarm" "checker_errors" {
  alarm_name          = "${local.name}-checker-errors"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.checker.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
