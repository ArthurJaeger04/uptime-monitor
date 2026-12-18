import { buildTransitionAlert, type Notifier } from "./alerts.js";
import { checkSite } from "./checker.js";
import type { CheckRepository } from "./repository.js";
import type { CheckResult, Site } from "./types.js";

/** Checa todos os sites em paralelo, grava os resultados e avisa quando algum muda de estado. */
export async function runChecks(
  sites: Site[],
  repo: CheckRepository,
  notifier: Notifier,
  check: (site: Site) => Promise<CheckResult> = (s) => checkSite(s),
): Promise<CheckResult[]> {
  return Promise.all(
    sites.map(async (site) => {
      const [previous, current] = await Promise.all([repo.latest(site.id), check(site)]);
      await repo.save(current);

      const alert = buildTransitionAlert(site, previous, current);
      if (alert) {
        // Falha no alerta não pode derrubar a checagem dos outros sites.
        await notifier.notify(alert.subject, alert.message).catch((err) => console.error("Falha ao enviar alerta", err));
      }

      console.log(
        JSON.stringify({ msg: "check", siteId: site.id, up: current.up, statusCode: current.statusCode, errorCode: current.errorCode, latencyMs: current.latencyMs }),
      );
      return current;
    }),
  );
}
