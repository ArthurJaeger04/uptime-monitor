import { describe, expect, it } from "vitest";
import { buildIncidents, buildOverview, buildSiteOverview } from "../src/overview.js";
import { at, fail, ok, T0 } from "./fixtures.js";

const siteA = { id: "a", name: "Site A", url: "https://a.test" };
const siteB = { id: "b", name: "Site B", url: "https://b.test" };

describe("buildSiteOverview", () => {
  it("calcula uptime, latência e contagem de erros por tipo e código", () => {
    const checks = [ok("a", 0, 100), fail("a", 5, 523), fail("a", 10, 523), fail("a", 15), ok("a", 20, 300)];
    const o = buildSiteOverview(siteA, checks);

    expect(o.status).toBe("UP");
    expect(o.totalChecks).toBe(5);
    expect(o.failedChecks).toBe(3);
    expect(o.uptimePercent).toBe(40);
    expect(o.errorsByType).toEqual({ HTTP_5XX: 2, TIMEOUT: 1 });
    expect(o.errorsByCode).toEqual({ "HTTP 523": 2, TIMEOUT: 1 });
    // O timeout (sem resposta) fica fora da média de latência.
    expect(o.avgLatencyMs).toBe(Math.round((100 + 50 + 50 + 300) / 4));
    expect(o.lastError).toMatchObject({ errorCode: "TIMEOUT", checkedAt: at(15) });
  });

  it("mostra UNKNOWN e nulls quando ainda não há checagens", () => {
    const o = buildSiteOverview(siteA, []);
    expect(o).toMatchObject({ status: "UNKNOWN", uptimePercent: null, avgLatencyMs: null, totalChecks: 0 });
  });

  it("ordena as checagens mesmo se vierem fora de ordem", () => {
    expect(buildSiteOverview(siteA, [fail("a", 10, 500), ok("a", 0)]).status).toBe("DOWN");
  });
});

describe("buildIncidents", () => {
  it("agrupa falhas consecutivas e calcula a duração", () => {
    const incidents = buildIncidents([ok("a", 0), fail("a", 5, 502), fail("a", 10, 504), ok("a", 15), fail("a", 20, 404)], new Date(T0 + 30 * 60_000));

    expect(incidents).toHaveLength(2);
    // Mais recente primeiro, ainda aberto.
    expect(incidents[0]).toMatchObject({ startedAt: at(20), durationMinutes: 10, errorCode: "HTTP 404", failedChecks: 1 });
    expect(incidents[0]?.endedAt).toBeUndefined();
    // Primeira queda: começou com 502, durou de 5 a 15.
    expect(incidents[1]).toMatchObject({ startedAt: at(5), endedAt: at(15), durationMinutes: 10, errorCode: "HTTP 502", failedChecks: 2 });
  });
});

describe("buildOverview", () => {
  it("soma os sites e lista os erros recentes do mais novo para o mais antigo", () => {
    const checks = new Map([
      ["a", [ok("a", 0), fail("a", 5, 523)]],
      ["b", [fail("b", 1), ok("b", 6)]],
    ]);
    const o = buildOverview([siteA, siteB, { id: "c", name: "C", url: "https://c.test" }], checks, 24, new Date(T0));

    expect(o.summary).toMatchObject({ sites: 3, up: 1, down: 1, unknown: 1, totalChecks: 4, failedChecks: 2, uptimePercent: 50 });
    expect(o.summary.errorsByCode).toEqual({ "HTTP 523": 1, TIMEOUT: 1 });
    expect(o.recentErrors.map((e) => [e.siteName, e.errorCode])).toEqual([
      ["Site A", "HTTP 523"],
      ["Site B", "TIMEOUT"],
    ]);
  });
});
