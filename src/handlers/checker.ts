import { ConsoleNotifier, SnsNotifier } from "../alerts.js";
import { DynamoRepository } from "../dynamoRepository.js";
import { runChecks } from "../runChecks.js";
import { parseSites } from "../sites.js";

const sites = parseSites(process.env.SITES);
const tableName = process.env.TABLE_NAME;
if (!tableName) throw new Error("Variável TABLE_NAME não definida");
const repo = new DynamoRepository(tableName, Number(process.env.RETENTION_DAYS ?? 30));
const notifier = process.env.ALERT_TOPIC_ARN ? new SnsNotifier(process.env.ALERT_TOPIC_ARN) : new ConsoleNotifier();

/** Disparada pelo EventBridge Scheduler a cada N minutos. */
export async function handler(): Promise<{ checked: number; down: string[] }> {
  const results = await runChecks(sites, repo, notifier);
  return { checked: results.length, down: results.filter((r) => !r.up).map((r) => r.siteId) };
}
