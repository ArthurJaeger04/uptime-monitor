terraform {
  required_version = ">= 1.6"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.80"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.6"
    }
  }

  # Para uso em equipe/CI, troque por um backend remoto (S3 + lock). Ver README.
}

provider "aws" {
  region = var.aws_region

  # dry_run = true: gera o plano sem conta na AWS (credenciais falsas, nenhuma chamada à API).
  # Serve para validar a infraestrutura no CI antes de existir uma conta.
  access_key                  = var.dry_run ? "dry-run" : null
  secret_key                  = var.dry_run ? "dry-run" : null
  skip_credentials_validation = var.dry_run
  skip_metadata_api_check     = var.dry_run
  skip_requesting_account_id  = var.dry_run

  default_tags {
    tags = {
      Project   = var.project_name
      ManagedBy = "terraform"
    }
  }
}
