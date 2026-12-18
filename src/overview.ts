import type { CheckResult, ErrorType, Site } from "./types.js";

export interface Incident {
  siteId: string;
  startedAt: string;
  /** Ausente se o site ainda estiver fora do ar. */
  endedAt?: string;
  durationMinutes: number;
  errorType: ErrorType;
  errorCode: string;
  errorMessage: string;
  failedChecks: number;
}

export interface SiteOverview {
  siteId: string;
  name: string;
  url: string;
  status: "UP" | "DOWN" | "UNKNOWN";
  lastCheckedAt?: string;
  lastStatusCode?: number;
  uptimePercent: number | null;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  totalChecks: number;
  failedChecks: number;
  /** Erro mais recente (mesmo que o site já tenha voltado). */
  lastError?: Pick<CheckResult, "checkedAt" | "statusCode" | "errorType" | "errorCode" | "errorMessage">;
  errorsByType: Partial<Record<ErrorType, number>>;
  /** Contagem por código: "HTTP 523", "ENOTFOUND", "TIMEOUT"... */
  errorsByCode: Record<string, number>;
  incidents: Incident[];
}

export interface Overview {
  generatedAt: string;
  windowHours: number;
  summary: {
    sites: number;
    up: number;
    down: number;
    unknown: number;
    totalChecks: number;
    failedChecks: number;
    uptimePercent: number | null;
    errorsByType: Partial<Record<ErrorType, number>>;
    errorsByCode: Record<string, number>;
  };
  sites: SiteOverview[];
  /** Últimas falhas de todos os sites, da mais nova para a mais antiga. */
  recentErrors: (CheckResult & { siteName: string })[];
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

export function buildSiteOverview(site: Site, checks: CheckResult[]): SiteOverview {
  const sorted = [...checks].sort((a, b) => a.checkedAt.localeCompare(b.checkedAt));
  const failures = sorted.filter((c) => !c.up);
  const last = sorted.at(-1);
  const lastFailure = failures.at(-1);

  const errorsByType: Partial<Record<ErrorType, number>> = {};
  const errorsByCode: Record<string, number> = {};
  for (const f of failures) {
    const type = f.errorType ?? "UNKNOWN";
    errorsByType[type] = (errorsByType[type] ?? 0) + 1;
    const code = f.errorCode ?? type;
    errorsByCode[code] = (errorsByCode[code] ?? 0) + 1;
  }

  // Latência só das checagens com resposta, para timeout não distorcer a média.
  const latencies = sorted.filter((c) => c.statusCode !== undefined).map((c) => c.latencyMs).sort((a, b) => a - b);

  return {
    siteId: site.id,
    name: site.name,
    url: site.url,
    status: last ? (last.up ? "UP" : "DOWN") : "UNKNOWN",
    lastCheckedAt: last?.checkedAt,
    lastStatusCode: last?.statusCode,
    uptimePercent: sorted.length ? round(((sorted.length - failures.length) / sorted.length) * 100) : null,
    avgLatencyMs: latencies.length ? Math.round(latencies.reduce((s, n) => s + n, 0) / latencies.length) : null,
    p95LatencyMs: latencies.length ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)]! : null,
    totalChecks: sorted.length,
    failedChecks: failures.length,
    lastError: lastFailure && {
      checkedAt: lastFailure.checkedAt,
      statusCode: lastFailure.statusCode,
      errorType: lastFailure.errorType,
      errorCode: lastFailure.errorCode,
      errorMessage: lastFailure.errorMessage,
    },
    errorsByType,
    errorsByCode,
    incidents: buildIncidents(sorted),
  };
}

/** Agrupa falhas consecutivas num incidente (queda), do início até a primeira checagem OK. */
export function buildIncidents(sorted: CheckResult[], now = new Date()): Incident[] {
  const incidents: Incident[] = [];
  let current: Incident | undefined;

  for (const c of sorted) {
    if (!c.up) {
      if (!current) {
        current = {
          siteId: c.siteId,
          startedAt: c.checkedAt,
          durationMinutes: 0,
          errorType: c.errorType ?? "UNKNOWN",
          errorCode: c.errorCode ?? "UNKNOWN",
          errorMessage: c.errorMessage ?? "",
          failedChecks: 0,
        };
      }
      current.failedChecks++;
    } else if (current) {
      current.endedAt = c.checkedAt;
      incidents.push(current);
      current = undefined;
    }
  }
  if (current) incidents.push(current);

  for (const i of incidents) {
    const end = i.endedAt ? Date.parse(i.endedAt) : now.getTime();
    i.durationMinutes = Math.max(0, Math.round((end - Date.parse(i.startedAt)) / 60_000));
  }
  return incidents.reverse(); // mais recente primeiro
}

export function buildOverview(
  sites: Site[],
  checksBySite: Map<string, CheckResult[]>,
  windowHours: number,
  now = new Date(),
  recentErrorsLimit = 50,
): Overview {
  const siteOverviews = sites.map((s) => buildSiteOverview(s, checksBySite.get(s.id) ?? []));

  const errorsByType: Partial<Record<ErrorType, number>> = {};
  const errorsByCode: Record<string, number> = {};
  for (const so of siteOverviews) {
    for (const [k, v] of Object.entries(so.errorsByType)) errorsByType[k as ErrorType] = (errorsByType[k as ErrorType] ?? 0) + v;
    for (const [k, v] of Object.entries(so.errorsByCode)) errorsByCode[k] = (errorsByCode[k] ?? 0) + v;
  }

  const totalChecks = siteOverviews.reduce((s, o) => s + o.totalChecks, 0);
  const failedChecks = siteOverviews.reduce((s, o) => s + o.failedChecks, 0);
  const names = new Map(sites.map((s) => [s.id, s.name]));

  const recentErrors = [...checksBySite.values()]
    .flat()
    .filter((c) => !c.up)
    .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
    .slice(0, recentErrorsLimit)
    .map((c) => ({ ...c, siteName: names.get(c.siteId) ?? c.siteId }));

  return {
    generatedAt: now.toISOString(),
    windowHours,
    summary: {
      sites: sites.length,
      up: siteOverviews.filter((o) => o.status === "UP").length,
      down: siteOverviews.filter((o) => o.status === "DOWN").length,
      unknown: siteOverviews.filter((o) => o.status === "UNKNOWN").length,
      totalChecks,
      failedChecks,
      uptimePercent: totalChecks ? round(((totalChecks - failedChecks) / totalChecks) * 100) : null,
      errorsByType,
      errorsByCode,
    },
    sites: siteOverviews,
    recentErrors,
  };
}
