import type { CheckResult } from "../src/types.js";

export const T0 = Date.parse("2026-12-18T12:00:00.000Z");
export const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

export const ok = (siteId: string, minutes: number, latencyMs = 100): CheckResult => ({
  siteId,
  url: `https://${siteId}.test`,
  checkedAt: at(minutes),
  up: true,
  statusCode: 200,
  latencyMs,
});

export const fail = (siteId: string, minutes: number, statusCode?: number): CheckResult =>
  statusCode
    ? {
        siteId,
        url: `https://${siteId}.test`,
        checkedAt: at(minutes),
        up: false,
        statusCode,
        latencyMs: 50,
        errorType: statusCode >= 500 ? "HTTP_5XX" : "HTTP_4XX",
        errorCode: `HTTP ${statusCode}`,
        errorMessage: `erro ${statusCode}`,
      }
    : {
        siteId,
        url: `https://${siteId}.test`,
        checkedAt: at(minutes),
        up: false,
        latencyMs: 10_000,
        errorType: "TIMEOUT",
        errorCode: "TIMEOUT",
        errorMessage: "timeout",
      };
