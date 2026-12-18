output "dashboard_url" {
  description = "Abra no navegador."
  value       = aws_apigatewayv2_stage.default.invoke_url
}

output "overview_url" {
  value = "${trimsuffix(aws_apigatewayv2_stage.default.invoke_url, "/")}/api/overview"
}

output "checker_function" {
  value = aws_lambda_function.checker.function_name
}

output "table_name" {
  value = aws_dynamodb_table.checks.name
}

output "alerts_topic_arn" {
  value = aws_sns_topic.alerts.arn
}
