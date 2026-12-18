import { describe, expect, it } from "vitest";
import { buildTransitionAlert, type Notifier } from "../src/alerts.js";
import { InMemoryRepository } from "../src/repository.js";
import { runChecks } from "../src/runChecks.js";
import type { CheckResult } from "../src/types.js";
import { fail, ok } from "./fixtures.js";

const site = { id: "a", name: "Site A", url: "https://a.test" };

class FakeNotifier implements Notifier {
  sent: { subject: string; message: string }[] = [];
  async notify(subject: string, message: string) {
    this.sent.push({ subject, message });
  }
}

describe("buildTransitionAlert", () => {
  it("avisa quando cai", () => {
    const alert = buildTransitionAlert(site, ok("a", 0), fail("a", 5, 523));
    expect(alert?.subject).toBe("🔴 Site A caiu (HTTP 523)");
    expect(alert?.message).toContain("Status HTTP: 523");
  });

  it("avisa quando volta", () => {
    expect(buildTransitionAlert(site, fail("a", 0), ok("a", 5))?.subject).toBe("🟢 Site A voltou");
  });

  it("não repete o aviso enquanto continua fora ou no ar", () => {
    expect(buildTransitionAlert(site, fail("a", 0), fail("a", 5))).toBeUndefined();
    expect(buildTransitionAlert(site, ok("a", 0), ok("a", 5))).toBeUndefined();
  });

  it("na primeira checagem só avisa se já estiver fora", () => {
    expect(buildTransitionAlert(site, undefined, ok("a", 0))).toBeUndefined();
    expect(buildTransitionAlert(site, undefined, fail("a", 0))).toBeDefined();
  });
});

describe("runChecks", () => {
  it("grava o resultado e alerta só na mudança de estado", async () => {
    const repo = new InMemoryRepository();
    const notifier = new FakeNotifier();
    const sequence: CheckResult[] = [ok("a", 0), fail("a", 5, 502), fail("a", 10, 502), ok("a", 15)];
    const check = async () => sequence.shift()!;

    for (let i = 0; i < 4; i++) await runChecks([site], repo, notifier, check);

    expect(await repo.listSince("a", "")).toHaveLength(4);
    expect(notifier.sent.map((s) => s.subject)).toEqual(["🔴 Site A caiu (HTTP 502)", "🟢 Site A voltou"]);
  });

  it("não para se o envio do alerta falhar", async () => {
    const repo = new InMemoryRepository();
    const broken: Notifier = { notify: async () => Promise.reject(new Error("SNS fora")) };
    const results = await runChecks([site], repo, broken, async () => fail("a", 0, 500));
    expect(results[0]?.up).toBe(false);
    expect(await repo.latest("a")).toBeDefined();
  });
});
