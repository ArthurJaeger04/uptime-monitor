/** Um site monitorado. `id` é usado como chave no banco e na URL da API. */
export interface Site {
  id: string;
  name: string;
  url: string;
  /** Timeout da requisição em ms (padrão 10s). */
  timeoutMs?: number;
}

/**
 * Categoria do erro, para agrupar no overview.
 * HTTP_4XX/HTTP_5XX: o servidor respondeu, mas com status de erro.
 * O resto: a requisição nem chegou a ter resposta.
 */
export type ErrorType =
  | "HTTP_4XX"
  | "HTTP_5XX"
  | "TIMEOUT"
  | "DNS"
  | "TLS"
  | "CONNECTION_REFUSED"
  | "CONNECTION_RESET"
  | "UNKNOWN";

export interface CheckResult {
  siteId: string;
  url: string;
  /** ISO 8601 */
  checkedAt: string;
  up: boolean;
  /** Status HTTP, quando houve resposta. */
  statusCode?: number;
  latencyMs: number;
  errorType?: ErrorType;
  /** Código técnico: "HTTP 523", "ETIMEDOUT", "ENOTFOUND", "CERT_HAS_EXPIRED"... */
  errorCode?: string;
  errorMessage?: string;
}
