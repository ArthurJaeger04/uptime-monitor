import type { CheckResult, ErrorType, Site } from "./types.js";

const DEFAULT_TIMEOUT_MS = 10_000;

const DNS_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ENODATA", "ESERVFAIL"]);
const TIMEOUT_CODES = new Set(["ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);
const RESET_CODES = new Set(["ECONNRESET", "EPIPE", "UND_ERR_SOCKET", "UND_ERR_CLOSED"]);

/** Faz uma requisição ao site e devolve o resultado, sem nunca lançar exceção. */
export async function checkSite(site: Site, now: () => Date = () => new Date()): Promise<CheckResult> {
  const checkedAt = now().toISOString();
  const started = performance.now();
  const base = { siteId: site.id, url: site.url, checkedAt };

  try {
    const res = await fetch(site.url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(site.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      headers: { "user-agent": "uptime-monitor/1.0" },
    });
    // Não precisamos do corpo: libera a conexão.
    await res.body?.cancel().catch(() => {});
    const latencyMs = Math.round(performance.now() - started);

    if (res.status < 400) {
      return { ...base, up: true, statusCode: res.status, latencyMs };
    }
    return {
      ...base,
      up: false,
      statusCode: res.status,
      latencyMs,
      errorType: res.status >= 500 ? "HTTP_5XX" : "HTTP_4XX",
      errorCode: `HTTP ${res.status}`,
      errorMessage: describeHttpStatus(res.status, res.statusText),
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    const { errorType, errorCode, errorMessage } = classifyError(err);
    return { ...base, up: false, latencyMs, errorType, errorCode, errorMessage };
  }
}

/** Traduz a exceção do fetch (undici) numa categoria + código legível. */
export function classifyError(err: unknown): { errorType: ErrorType; errorCode: string; errorMessage: string } {
  const e = err as { name?: string; message?: string; code?: string; cause?: { code?: string; message?: string } };

  if (e?.name === "TimeoutError" || e?.name === "AbortError") {
    return { errorType: "TIMEOUT", errorCode: "TIMEOUT", errorMessage: "O site não respondeu dentro do tempo limite" };
  }

  const code = e?.cause?.code ?? e?.code ?? "UNKNOWN";
  const message = e?.cause?.message ?? e?.message ?? String(err);

  let errorType: ErrorType = "UNKNOWN";
  if (DNS_CODES.has(code)) errorType = "DNS";
  else if (TIMEOUT_CODES.has(code)) errorType = "TIMEOUT";
  else if (code === "ECONNREFUSED") errorType = "CONNECTION_REFUSED";
  else if (RESET_CODES.has(code)) errorType = "CONNECTION_RESET";
  else if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(code)) errorType = "TLS";

  return { errorType, errorCode: code, errorMessage: message };
}

/** Explicação curta dos status mais comuns, incluindo os da Cloudflare (52x). */
export function describeHttpStatus(status: number, statusText = ""): string {
  const known: Record<number, string> = {
    400: "Requisição inválida",
    401: "Não autorizado",
    403: "Acesso proibido",
    404: "Página não encontrada",
    429: "Muitas requisições (rate limit)",
    500: "Erro interno do servidor",
    502: "Bad Gateway: o proxy não conseguiu falar com a aplicação",
    503: "Serviço indisponível",
    504: "Gateway Timeout: a aplicação demorou demais para responder ao proxy",
    520: "Cloudflare: resposta desconhecida da origem",
    521: "Cloudflare: o servidor de origem está desligado ou recusando conexões",
    522: "Cloudflare: tempo esgotado ao conectar na origem",
    523: "Cloudflare: origem inacessível (DNS ou rota até o servidor)",
    524: "Cloudflare: a origem demorou demais para responder",
    525: "Cloudflare: falha no handshake SSL com a origem",
    526: "Cloudflare: certificado SSL inválido na origem",
  };
  return known[status] ?? (statusText || `Status HTTP ${status}`);
}
