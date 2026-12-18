# ☁️ Uptime Monitor (serverless na AWS)

Monitor de disponibilidade que checa sites a cada poucos minutos, guarda o histórico, **avisa por e-mail quando algum cai ou volta** e mostra um **overview de erros**: código HTTP, tipo de falha (timeout, DNS, SSL, conexão recusada), quedas com duração e as últimas falhas.

Toda a infraestrutura é código (**Terraform**), roda em **AWS Lambda + DynamoDB + EventBridge + API Gateway + SNS** e custa praticamente zero.

![CI](../../actions/workflows/ci.yml/badge.svg)

### 🟢 No ar: [dashboard ao vivo](https://xuzrov0i5f.execute-api.sa-east-1.amazonaws.com/) · [API JSON](https://xuzrov0i5f.execute-api.sa-east-1.amazonaws.com/api/overview)

Rodando na AWS em `sa-east-1` (São Paulo), checando os sites a cada 5 minutos.

## Arquitetura

```mermaid
flowchart LR
    EB[EventBridge<br/>a cada 5 min] --> CK[Lambda checker]
    CK -->|GET| S1[(Sites monitorados)]
    CK -->|PutItem| DB[(DynamoDB<br/>histórico + TTL)]
    CK -->|caiu / voltou| SNS[SNS] --> MAIL[E-mail]
    U[Navegador] --> APIGW[API Gateway HTTP] --> API[Lambda api]
    API -->|Query| DB
    CW[CloudWatch<br/>logs + alarme] -.-> CK
    CW -.-> SNS
```

| Peça | Papel |
|---|---|
| **Lambda `checker`** | Faz um GET em cada site (em paralelo), classifica o erro e grava o resultado. Compara com a checagem anterior para alertar só na **mudança de estado**, sem spam. |
| **DynamoDB** | Chave `siteId` + `checkedAt`. Sob demanda (sem custo fixo) e com **TTL** apagando o histórico depois de 30 dias. |
| **Lambda `api`** | Serve o dashboard e a API JSON. |
| **SNS** | E-mail de alerta. Também recebe o alarme do CloudWatch se o próprio checker falhar. |
| **IAM** | Uma role por Lambda, com **menor privilégio**: o checker grava, a API só lê. |

## O que o overview mostra

- Status atual, uptime % e latência média/p95 por site
- **Último erro** de cada site, com código e explicação (ex.: `HTTP 523`: *Cloudflare: origem inacessível*)
- Contagem de erros **por código** (`HTTP 523`, `ENOTFOUND`, `TIMEOUT`…) e **por tipo** (`HTTP_5XX`, `DNS`, `TLS`…)
- **Quedas (incidentes)**: falhas seguidas agrupadas, com início, fim e duração
- Últimos erros de todos os sites
- Janela de 1h, 24h, 7 dias ou 30 dias

### Tipos de erro

| Tipo | Quando |
|---|---|
| `HTTP_4XX` / `HTTP_5XX` | O servidor respondeu, mas com erro. Os 52x da Cloudflare têm explicação própria. |
| `TIMEOUT` | Não respondeu dentro do limite (padrão 10s). |
| `DNS` | O domínio não resolve (`ENOTFOUND`, `EAI_AGAIN`). |
| `TLS` | Certificado vencido, inválido ou autoassinado. |
| `CONNECTION_REFUSED` / `CONNECTION_RESET` | Porta fechada ou conexão derrubada. |

## API

| Rota | Retorno |
|---|---|
| `GET /` | Dashboard |
| `GET /api/overview?hours=24` | Resumo geral, sites, erros por código/tipo, incidentes e últimos erros |
| `GET /api/sites/{id}?hours=24` | Overview de um site + todas as checagens da janela |
| `GET /api/health` | Health check |

## Rodando localmente (sem AWS)

Precisa só de Node.js 20+.

```bash
npm install
npm run dev          # dashboard em http://localhost:3000
```

Os sites vêm de [`sites.json`](sites.json). No modo local o histórico fica em memória e os alertas saem no terminal.

```bash
npm test             # testes (vitest): checador, overview, alertas e API
npm run typecheck
npm run build        # gera dist/api e dist/checker para as Lambdas
```

## Infraestrutura (Terraform)

Tudo está em [`infra/`](infra). Dá para validar o plano completo **sem conta na AWS**:

```bash
npm run build
cd infra
terraform init
terraform plan -var=dry_run=true -var-file=terraform.tfvars.example
```

O `dry_run` usa credenciais falsas e não chama a AWS. O CI roda exatamente isso a cada push.

### Deploy na AWS

1. Crie a conta e um **alerta de orçamento** (Billing → Budgets, ex.: US$ 5).
2. Instale e configure o AWS CLI (`aws configure` ou `aws sso login`).
3. Na pasta `infra`, copie `terraform.tfvars.example` para `terraform.tfvars`, ajuste os sites e o `alert_email`, e rode:
   ```bash
   npm run build
   cd infra
   terraform init
   terraform apply
   ```
4. Confirme o e-mail de inscrição que a AWS manda. A URL do dashboard aparece em `dashboard_url`.
5. Para remover tudo: `terraform destroy`.

**Deploy pelo GitHub Actions** ([`deploy.yml`](.github/workflows/deploy.yml), manual): crie uma role IAM com confiança **OIDC** no GitHub (sem chave de acesso guardada em lugar nenhum), salve o ARN no secret `AWS_DEPLOY_ROLE_ARN` e o tfvars no secret `TFVARS`. Antes disso, configure um backend S3 para o state do Terraform.

### Custo estimado

Com 4 sites a cada 5 minutos são cerca de 35 mil checagens por mês. Lambda e DynamoDB ficam dentro do nível gratuito permanente, o API Gateway custa centavos e os logs têm retenção de 14 dias. Na prática, **menos de US$ 1 por mês**. A API tem limite de requisições (throttling) para evitar surpresa na fatura.

## Decisões técnicas

- **Serverless em vez de servidor**: nada fica ligado esperando, e o custo acompanha o uso.
- **Roteador sem framework**: o mesmo `handleRequest` roda na Lambda, no servidor local e nos testes.
- **Repositório com interface** (`CheckRepository`): DynamoDB em produção, memória no modo local e nos testes.
- **Alerta só na transição** (no ar → caiu, caiu → voltou), para não lotar o e-mail enquanto um site continua fora.
- **ARM64 (Graviton)** nas Lambdas: mais barato que x86.
- **Bundle com esbuild** sem o AWS SDK, que já vem no runtime: zip menor e cold start mais rápido.

## Estrutura

```
src/
  checker.ts           checagem HTTP + classificação dos erros
  overview.ts          uptime, latência, erros por código/tipo, incidentes
  alerts.ts            alertas de transição (SNS / console)
  runChecks.ts         rodada de checagens
  api.ts               rotas da API
  dashboard.ts         página do overview
  dynamoRepository.ts  persistência no DynamoDB
  handlers/            entradas das Lambdas
  local/server.ts      modo local
infra/                 Terraform
test/                  testes
```
