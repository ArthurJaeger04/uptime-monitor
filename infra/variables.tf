variable "aws_region" {
  description = "Região da AWS."
  type        = string
  default     = "sa-east-1"
}

variable "project_name" {
  description = "Prefixo dos nomes dos recursos."
  type        = string
  default     = "uptime-monitor"
}

variable "sites" {
  description = "Sites monitorados."
  type = list(object({
    id        = string
    name      = string
    url       = string
    timeoutMs = optional(number)
  }))

  validation {
    condition     = length(var.sites) > 0 && alltrue([for s in var.sites : can(regex("^https?://", s.url)) && can(regex("^[a-z0-9-]+$", s.id))])
    error_message = "Cada site precisa de id com [a-z0-9-] e url começando com http:// ou https://."
  }
}

variable "check_interval_minutes" {
  description = "De quantos em quantos minutos os sites são checados."
  type        = number
  default     = 5

  validation {
    condition     = var.check_interval_minutes >= 1
    error_message = "O intervalo mínimo é 1 minuto."
  }
}

variable "retention_days" {
  description = "Por quantos dias o histórico fica no DynamoDB (TTL)."
  type        = number
  default     = 30
}

variable "alert_email" {
  description = "E-mail que recebe os alertas de queda/volta. Deixe null para não criar a assinatura."
  type        = string
  default     = null
}

variable "log_retention_days" {
  description = "Retenção dos logs das Lambdas no CloudWatch."
  type        = number
  default     = 14
}

variable "dry_run" {
  description = "true = planeja sem conta/credenciais da AWS (só para validar). Nunca use com apply."
  type        = bool
  default     = false
}
