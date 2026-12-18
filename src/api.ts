import { dashboardHtml } from "./dashboard.js";
import { buildOverview, buildSiteOverview } from "./overview.js";
import type { CheckRepository } from "./repository.js";
import type { CheckResult, Site } from "./types.js";

export interface ApiRequest {
  method: string;
  path: string;
  query: Record<string, string | undefined>;
}

export interface ApiResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export interface ApiDeps {
  sites: Site[];
  repo: CheckRepository;
  now?: () => Date;
}

const MAX_HOURS = 24 * 30;

/** Roteador sem dependência de framework: o mesmo código roda na Lambda e no servidor local. */
export async function handleRequest(req: ApiRequest, deps: ApiDeps): Promise<ApiResponse> {
  const now = deps.now?.() ?? new Date();
  const path = req.path.replace(/\/+$/, "") || "/";

  if (req.method !== "GET") return json(405, { error: "Método não permitido" });

  if (path === "/") {
    return { statusCode: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: dashboardHtml };
  }

  if (path === "/api/health") return json(200, { ok: true, time: now.toISOString() });

  const hours = parseHours(req.query.hours);
  if (hours === undefined) return json(400, { error: `hours precisa ser um número entre 1 e ${MAX_HOURS}` });
  const since = new Date(now.getTime() - hours * 3_600_000).toISOString();

  if (path === "/api/overview") {
    const checksBySite = new Map<string, CheckResult[]>();
    await Promise.all(deps.sites.map(async (s) => checksBySite.set(s.id, await deps.repo.listSince(s.id, since))));
    return json(200, buildOverview(deps.sites, checksBySite, hours, now));
  }

  const match = /^\/api\/sites\/([a-z0-9-]+)$/.exec(path);
  if (match) {
    const site = deps.sites.find((s) => s.id === match[1]);
    if (!site) return json(404, { error: "Site não encontrado" });
    const checks = await deps.repo.listSince(site.id, since);
    return json(200, { ...buildSiteOverview(site, checks), windowHours: hours, checks });
  }

  return json(404, { error: "Rota não encontrada" });
}

function parseHours(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === "") return 24;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= MAX_HOURS ? n : undefined;
}

function json(statusCode: number, data: unknown): ApiResponse {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    body: JSON.stringify(data),
  };
}
