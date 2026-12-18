import type { Site } from "./types.js";

/**
 * Lê a lista de sites da variável SITES (JSON), que o Terraform preenche.
 * Exemplo: [{"id":"spark","name":"Spark","url":"https://sparkm.cc"}]
 */
export function parseSites(raw: string | undefined): Site[] {
  if (!raw) throw new Error("Variável SITES não definida");
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data)) throw new Error("SITES precisa ser um array JSON");

  const seen = new Set<string>();
  return data.map((item, i) => {
    const s = item as Partial<Site>;
    if (!s.id || !/^[a-z0-9-]+$/.test(s.id)) throw new Error(`SITES[${i}]: id inválido (use letras minúsculas, números e hífen)`);
    if (seen.has(s.id)) throw new Error(`SITES[${i}]: id duplicado "${s.id}"`);
    seen.add(s.id);
    if (!s.url || !/^https?:\/\//.test(s.url)) throw new Error(`SITES[${i}]: url precisa começar com http:// ou https://`);
    return { id: s.id, name: s.name ?? s.id, url: s.url, timeoutMs: s.timeoutMs };
  });
}
