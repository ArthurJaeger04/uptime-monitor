import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/api.js";
import { InMemoryRepository } from "../src/repository.js";
import { parseSites } from "../src/sites.js";
import { fail, ok, T0 } from "./fixtures.js";

const sites = [{ id: "a", name: "Site A", url: "https://a.test" }];

async function setup() {
  const repo = new InMemoryRepository();
  // Uma checagem antiga (fora da janela de 1h) e duas recentes.
  await repo.save(ok("a", -120));
  await repo.save(fail("a", -30, 503));
  await repo.save(ok("a", -10));
  return { sites, repo, now: () => new Date(T0) };
}

const get = (path: string, query: Record<string, string> = {}) => ({ method: "GET", path, query });

describe("handleRequest", () => {
  it("serve o dashboard em /", async () => {
    const res = await handleRequest(get("/"), await setup());
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.body).toContain("Uptime Monitor");
  });

  it("respeita a janela de horas no overview", async () => {
    const deps = await setup();
    const day = JSON.parse((await handleRequest(get("/api/overview"), deps)).body);
    const hour = JSON.parse((await handleRequest(get("/api/overview", { hours: "1" }), deps)).body);
    expect(day.summary.totalChecks).toBe(3);
    expect(hour.summary.totalChecks).toBe(2);
    expect(hour.summary.errorsByCode).toEqual({ "HTTP 503": 1 });
  });

  it("devolve o histórico de um site", async () => {
    const res = await handleRequest(get("/api/sites/a", { hours: "1" }), await setup());
    const body = JSON.parse(res.body);
    expect(res.statusCode).toBe(200);
    expect(body.checks).toHaveLength(2);
    expect(body.incidents[0]).toMatchObject({ errorCode: "HTTP 503", durationMinutes: 20 });
  });

  it("valida parâmetros e rotas", async () => {
    const deps = await setup();
    expect((await handleRequest(get("/api/overview", { hours: "abc" }), deps)).statusCode).toBe(400);
    expect((await handleRequest(get("/api/overview", { hours: "9999" }), deps)).statusCode).toBe(400);
    expect((await handleRequest(get("/api/sites/x"), deps)).statusCode).toBe(404);
    expect((await handleRequest(get("/nada"), deps)).statusCode).toBe(404);
    expect((await handleRequest({ method: "POST", path: "/api/overview", query: {} }, deps)).statusCode).toBe(405);
  });
});

describe("parseSites", () => {
  it("aceita uma lista válida", () => {
    expect(parseSites('[{"id":"a","url":"https://a.test"}]')).toEqual([{ id: "a", name: "a", url: "https://a.test", timeoutMs: undefined }]);
  });

  it("rejeita id inválido, duplicado ou url sem protocolo", () => {
    expect(() => parseSites('[{"id":"A B","url":"https://a.test"}]')).toThrow(/id inválido/);
    expect(() => parseSites('[{"id":"a","url":"https://a.test"},{"id":"a","url":"https://b.test"}]')).toThrow(/duplicado/);
    expect(() => parseSites('[{"id":"a","url":"a.test"}]')).toThrow(/url/);
    expect(() => parseSites(undefined)).toThrow();
  });
});
