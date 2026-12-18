import type { CheckResult } from "./types.js";

/** Onde os resultados ficam guardados. Na AWS é o DynamoDB; localmente e nos testes, memória. */
export interface CheckRepository {
  save(result: CheckResult): Promise<void>;
  /** Checagens de um site desde `sinceIso`, da mais antiga para a mais nova. */
  listSince(siteId: string, sinceIso: string): Promise<CheckResult[]>;
  /** A checagem mais recente de um site, se existir. */
  latest(siteId: string): Promise<CheckResult | undefined>;
}

export class InMemoryRepository implements CheckRepository {
  private readonly bySite = new Map<string, CheckResult[]>();

  async save(result: CheckResult): Promise<void> {
    const list = this.bySite.get(result.siteId) ?? [];
    list.push(result);
    list.sort((a, b) => a.checkedAt.localeCompare(b.checkedAt));
    this.bySite.set(result.siteId, list);
  }

  async listSince(siteId: string, sinceIso: string): Promise<CheckResult[]> {
    return (this.bySite.get(siteId) ?? []).filter((r) => r.checkedAt >= sinceIso);
  }

  async latest(siteId: string): Promise<CheckResult | undefined> {
    return this.bySite.get(siteId)?.at(-1);
  }
}
