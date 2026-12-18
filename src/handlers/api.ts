import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { handleRequest } from "../api.js";
import { DynamoRepository } from "../dynamoRepository.js";
import { parseSites } from "../sites.js";

// Criados fora do handler para serem reaproveitados entre invocações (Lambda "quente").
const sites = parseSites(process.env.SITES);
const repo = new DynamoRepository(requireEnv("TABLE_NAME"), Number(process.env.RETENTION_DAYS ?? 30));

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    return await handleRequest(
      { method: event.requestContext.http.method, path: event.rawPath, query: event.queryStringParameters ?? {} },
      { sites, repo },
    );
  } catch (err) {
    console.error("Erro na API", err);
    return { statusCode: 500, headers: { "content-type": "application/json" }, body: JSON.stringify({ error: "Erro interno" }) };
  }
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variável ${name} não definida`);
  return v;
}
