/**
 * Modo local: sem AWS, sem Docker. Usa memória no lugar do DynamoDB,
 * roda o checador a cada CHECK_INTERVAL_SECONDS e serve a API + dashboard.
 *
 *   npm run dev                      -> usa sites.json
 *   SITES='[...]' npm run dev        -> usa a variável
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { ConsoleNotifier } from "../alerts.js";
import { handleRequest } from "../api.js";
import { InMemoryRepository } from "../repository.js";
import { runChecks } from "../runChecks.js";
import { parseSites } from "../sites.js";

const sites = parseSites(process.env.SITES ?? readFileSync(new URL("../../sites.json", import.meta.url), "utf8"));
const repo = new InMemoryRepository();
const notifier = new ConsoleNotifier();
const port = Number(process.env.PORT ?? 3000);
const intervalSeconds = Number(process.env.CHECK_INTERVAL_SECONDS ?? 60);

const tick = () => runChecks(sites, repo, notifier).catch((err) => console.error("Falha na rodada de checagens", err));
await tick();
setInterval(tick, intervalSeconds * 1000);

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const out = await handleRequest(
    { method: req.method ?? "GET", path: url.pathname, query: Object.fromEntries(url.searchParams) },
    { sites, repo },
  ).catch((err) => {
    console.error(err);
    return { statusCode: 500, headers: { "content-type": "application/json" }, body: '{"error":"Erro interno"}' };
  });
  res.writeHead(out.statusCode, out.headers).end(out.body);
}).listen(port, () => {
  console.log(`Dashboard: http://localhost:${port}  (checando ${sites.length} sites a cada ${intervalSeconds}s)`);
});
