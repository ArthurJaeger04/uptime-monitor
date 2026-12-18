import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import type { CheckResult, Site } from "./types.js";

export interface Notifier {
  notify(subject: string, message: string): Promise<void>;
}

export class ConsoleNotifier implements Notifier {
  async notify(subject: string, message: string): Promise<void> {
    console.log(`[ALERTA] ${subject}\n${message}`);
  }
}

export class SnsNotifier implements Notifier {
  constructor(
    private readonly topicArn: string,
    private readonly client = new SNSClient({}),
  ) {}

  async notify(subject: string, message: string): Promise<void> {
    // O assunto de e-mail do SNS aceita no máximo 100 caracteres.
    await this.client.send(new PublishCommand({ TopicArn: this.topicArn, Subject: subject.slice(0, 100), Message: message }));
  }
}

/** Monta o alerta quando o estado muda (estava no ar e caiu, ou voltou). Sem mudança, não avisa. */
export function buildTransitionAlert(site: Site, previous: CheckResult | undefined, current: CheckResult) {
  const wasUp = previous?.up ?? true; // primeira checagem: só avisa se já nascer fora do ar
  if (wasUp && !current.up) {
    return {
      subject: `🔴 ${site.name} caiu (${current.errorCode ?? current.errorType})`,
      message: [
        `Site: ${site.name} (${site.url})`,
        `Quando: ${current.checkedAt}`,
        `Tipo de erro: ${current.errorType}`,
        `Código: ${current.errorCode}`,
        `Detalhe: ${current.errorMessage}`,
        current.statusCode ? `Status HTTP: ${current.statusCode}` : undefined,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }
  if (previous && !previous.up && current.up) {
    return {
      subject: `🟢 ${site.name} voltou`,
      message: `Site: ${site.name} (${site.url})\nVoltou em: ${current.checkedAt}\nStatus HTTP: ${current.statusCode}\nLatência: ${current.latencyMs} ms`,
    };
  }
  return undefined;
}
