import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { CheckRepository } from "./repository.js";
import type { CheckResult } from "./types.js";

/**
 * Tabela: chave de partição `siteId`, chave de ordenação `checkedAt`.
 * Cada item tem `expiresAt` (epoch em segundos) para o TTL do DynamoDB apagar o histórico antigo.
 */
export class DynamoRepository implements CheckRepository {
  private readonly doc: DynamoDBDocumentClient;

  constructor(
    private readonly tableName: string,
    private readonly retentionDays = 30,
    client = new DynamoDBClient({}),
  ) {
    this.doc = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
  }

  async save(result: CheckResult): Promise<void> {
    const expiresAt = Math.floor(Date.parse(result.checkedAt) / 1000) + this.retentionDays * 86_400;
    await this.doc.send(new PutCommand({ TableName: this.tableName, Item: { ...result, expiresAt } }));
  }

  async listSince(siteId: string, sinceIso: string): Promise<CheckResult[]> {
    const items: CheckResult[] = [];
    let startKey: Record<string, unknown> | undefined;
    do {
      const out = await this.doc.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: "siteId = :s AND checkedAt >= :since",
          ExpressionAttributeValues: { ":s": siteId, ":since": sinceIso },
          ExclusiveStartKey: startKey,
        }),
      );
      items.push(...((out.Items ?? []) as CheckResult[]).map(strip));
      startKey = out.LastEvaluatedKey;
    } while (startKey);
    return items;
  }

  async latest(siteId: string): Promise<CheckResult | undefined> {
    const out = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "siteId = :s",
        ExpressionAttributeValues: { ":s": siteId },
        ScanIndexForward: false,
        Limit: 1,
      }),
    );
    const item = out.Items?.[0] as CheckResult | undefined;
    return item ? strip(item) : undefined;
  }
}

function strip(item: CheckResult & { expiresAt?: number }): CheckResult {
  const { expiresAt: _ignored, ...rest } = item;
  return rest;
}
