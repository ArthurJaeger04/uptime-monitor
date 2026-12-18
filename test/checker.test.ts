import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkSite, classifyError, describeHttpStatus } from "../src/checker.js";

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/slow") {
      setTimeout(() => res.end("ok"), 2_000);
      return;
    }
    if (url.pathname === "/redirect") {
      res.writeHead(301, { location: "/status/200" }).end();
      return;
    }
    const status = Number(url.pathname.split("/")[2] ?? 200);
    res.writeHead(status).end("body");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const site = (path: string, timeoutMs?: number) => ({ id: "t", name: "Teste", url: base + path, timeoutMs });

describe("checkSite", () => {
  it("marca 200 como no ar", async () => {
    const r = await checkSite(site("/status/200"));
    expect(r).toMatchObject({ siteId: "t", up: true, statusCode: 200 });
    expect(r.errorCode).toBeUndefined();
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("segue redirecionamentos", async () => {
    expect(await checkSite(site("/redirect"))).toMatchObject({ up: true, statusCode: 200 });
  });

  it("classifica 404 como HTTP_4XX", async () => {
    expect(await checkSite(site("/status/404"))).toMatchObject({
      up: false,
      statusCode: 404,
      errorType: "HTTP_4XX",
      errorCode: "HTTP 404",
      errorMessage: "Página não encontrada",
    });
  });

  it("classifica 523 da Cloudflare como HTTP_5XX com explicação", async () => {
    const r = await checkSite(site("/status/523"));
    expect(r).toMatchObject({ up: false, statusCode: 523, errorType: "HTTP_5XX", errorCode: "HTTP 523" });
    expect(r.errorMessage).toContain("origem inacessível");
  });

  it("detecta timeout", async () => {
    expect(await checkSite(site("/slow", 200))).toMatchObject({ up: false, errorType: "TIMEOUT", errorCode: "TIMEOUT" });
  });

  it("detecta conexão recusada", async () => {
    const closed = createServer();
    await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((r) => closed.close(r));

    const r = await checkSite({ id: "c", name: "c", url: `http://127.0.0.1:${port}` });
    expect(r).toMatchObject({ up: false, errorType: "CONNECTION_REFUSED", errorCode: "ECONNREFUSED" });
  });

  it("detecta erro de DNS", async () => {
    // .invalid é reservado (RFC 2606) e nunca resolve.
    const r = await checkSite({ id: "d", name: "d", url: "http://nao-existe.invalid", timeoutMs: 5_000 });
    expect(r.up).toBe(false);
    expect(r.errorType).toBe("DNS");
  });
});

describe("classifyError", () => {
  it("reconhece erros de certificado como TLS", () => {
    expect(classifyError({ cause: { code: "CERT_HAS_EXPIRED", message: "certificate has expired" } })).toEqual({
      errorType: "TLS",
      errorCode: "CERT_HAS_EXPIRED",
      errorMessage: "certificate has expired",
    });
  });

  it("reconhece conexão derrubada", () => {
    expect(classifyError({ cause: { code: "ECONNRESET" } }).errorType).toBe("CONNECTION_RESET");
  });

  it("cai em UNKNOWN quando não reconhece", () => {
    expect(classifyError(new Error("algo estranho"))).toMatchObject({ errorType: "UNKNOWN", errorMessage: "algo estranho" });
  });
});

describe("describeHttpStatus", () => {
  it("usa o statusText para códigos desconhecidos", () => {
    expect(describeHttpStatus(418, "I'm a teapot")).toBe("I'm a teapot");
    expect(describeHttpStatus(499)).toBe("Status HTTP 499");
  });
});
