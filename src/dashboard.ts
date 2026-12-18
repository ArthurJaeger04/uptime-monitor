/** Página única servida em GET /. Busca /api/overview e se atualiza a cada 60s. */
export const dashboardHtml = /* html */ `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Uptime Monitor</title>
<style>
  :root { --bg:#0b1120; --card:#111a2e; --line:#1e2a44; --text:#e2e8f0; --muted:#8b9bb8; --up:#22c55e; --down:#ef4444; --warn:#f59e0b; --accent:#3b82f6; }
  * { box-sizing: border-box; }
  body { margin:0; font:14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; background:var(--bg); color:var(--text); }
  main { max-width:1100px; margin:0 auto; padding:28px 20px 60px; }
  header { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:22px; }
  h1 { font-size:22px; margin:0; } h2 { font-size:15px; margin:0 0 12px; color:var(--muted); font-weight:600; text-transform:uppercase; letter-spacing:.04em; }
  .muted { color:var(--muted); } .mono { font-family: ui-monospace, Consolas, monospace; }
  select { background:var(--card); color:var(--text); border:1px solid var(--line); border-radius:8px; padding:6px 10px; font:inherit; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:12px; margin-bottom:22px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:16px; }
  .kpi { font-size:28px; font-weight:700; margin-top:2px; font-variant-numeric: tabular-nums; }
  section { margin-bottom:22px; }
  table { width:100%; border-collapse:collapse; }
  th, td { text-align:left; padding:10px 8px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { color:var(--muted); font-weight:600; font-size:12px; text-transform:uppercase; }
  td.num { font-variant-numeric: tabular-nums; }
  .pill { display:inline-block; padding:2px 10px; border-radius:999px; font-weight:700; font-size:12px; }
  .UP { background:rgba(34,197,94,.15); color:var(--up); } .DOWN { background:rgba(239,68,68,.15); color:var(--down); } .UNKNOWN { background:rgba(139,155,184,.15); color:var(--muted); }
  .code { background:rgba(239,68,68,.12); color:#fca5a5; padding:1px 6px; border-radius:6px; }
  .bar { display:flex; align-items:center; gap:10px; margin:6px 0; }
  .bar span:first-child { width:170px; flex-shrink:0; }
  .bar .track { flex:1; height:10px; background:var(--line); border-radius:6px; overflow:hidden; }
  .bar .fill { height:100%; background:var(--down); }
  .two { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
  @media (max-width:760px) { .two { grid-template-columns:1fr; } .hide-sm { display:none; } }
  .empty { color:var(--muted); padding:8px 0; }
  #error { display:none; background:rgba(239,68,68,.12); border:1px solid var(--down); padding:12px; border-radius:10px; margin-bottom:16px; }
</style>
</head>
<body>
<main>
  <header>
    <div><h1>Uptime Monitor</h1><div class="muted" id="updated">Carregando…</div></div>
    <label class="muted">Janela
      <select id="hours"><option value="1">1 hora</option><option value="24" selected>24 horas</option><option value="168">7 dias</option><option value="720">30 dias</option></select>
    </label>
  </header>
  <div id="error"></div>

  <div class="grid">
    <div class="card"><div class="muted">Sites no ar</div><div class="kpi" id="k-up">–</div></div>
    <div class="card"><div class="muted">Fora do ar</div><div class="kpi" id="k-down">–</div></div>
    <div class="card"><div class="muted">Uptime geral</div><div class="kpi" id="k-uptime">–</div></div>
    <div class="card"><div class="muted">Checagens com erro</div><div class="kpi" id="k-fail">–</div></div>
  </div>

  <section class="card"><h2>Sites</h2>
    <table><thead><tr><th>Site</th><th>Status</th><th>Uptime</th><th class="hide-sm">Latência média</th><th>Último erro</th></tr></thead><tbody id="sites"></tbody></table>
  </section>

  <div class="two">
    <section class="card"><h2>Erros por código</h2><div id="by-code"></div></section>
    <section class="card"><h2>Erros por tipo</h2><div id="by-type"></div></section>
  </div>

  <section class="card"><h2>Quedas (incidentes)</h2>
    <table><thead><tr><th>Site</th><th>Início</th><th>Duração</th><th>Erro</th></tr></thead><tbody id="incidents"></tbody></table>
  </section>

  <section class="card"><h2>Últimos erros</h2>
    <table><thead><tr><th>Quando</th><th>Site</th><th>Código</th><th>Detalhe</th></tr></thead><tbody id="recent"></tbody></table>
  </section>
</main>
<script>
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const fmtDate = (iso) => iso ? new Date(iso).toLocaleString("pt-BR") : "–";
const fmtDur = (m) => m < 60 ? m + " min" : m < 1440 ? (m/60).toFixed(1) + " h" : (m/1440).toFixed(1) + " d";
const pct = (v) => v === null || v === undefined ? "–" : v.toFixed(2) + "%";

function bars(el, counts) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (!entries.length) { el.innerHTML = '<div class="empty">Nenhum erro nesta janela 🎉</div>'; return; }
  const max = entries[0][1];
  el.innerHTML = entries.map(([k, v]) =>
    '<div class="bar"><span class="mono">' + esc(k) + '</span><div class="track"><div class="fill" style="width:' + (v / max * 100) + '%"></div></div><span class="mono">' + v + '</span></div>'
  ).join("");
}

async function load() {
  try {
    const res = await fetch("api/overview?hours=" + $("hours").value);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const o = await res.json();
    $("error").style.display = "none";
    $("updated").textContent = "Atualizado em " + fmtDate(o.generatedAt);
    $("k-up").textContent = o.summary.up + "/" + o.summary.sites;
    $("k-down").textContent = o.summary.down;
    $("k-down").style.color = o.summary.down ? "var(--down)" : "";
    $("k-uptime").textContent = pct(o.summary.uptimePercent);
    $("k-fail").textContent = o.summary.failedChecks + " / " + o.summary.totalChecks;

    $("sites").innerHTML = o.sites.map((s) => {
      const err = s.lastError
        ? '<span class="code mono">' + esc(s.lastError.errorCode) + '</span> ' + esc(s.lastError.errorMessage) + '<div class="muted">' + fmtDate(s.lastError.checkedAt) + '</div>'
        : '<span class="muted">nenhum</span>';
      return '<tr><td><b>' + esc(s.name) + '</b><div class="muted"><a style="color:inherit" href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.url) + '</a></div></td>'
        + '<td><span class="pill ' + s.status + '">' + s.status + '</span>' + (s.lastStatusCode ? '<div class="muted mono">' + s.lastStatusCode + '</div>' : '') + '</td>'
        + '<td class="num">' + pct(s.uptimePercent) + '</td>'
        + '<td class="num hide-sm">' + (s.avgLatencyMs ?? "–") + (s.avgLatencyMs !== null ? " ms" : "") + '</td>'
        + '<td>' + err + '</td></tr>';
    }).join("");

    bars($("by-code"), o.summary.errorsByCode);
    bars($("by-type"), o.summary.errorsByType);

    const incidents = o.sites.flatMap((s) => s.incidents.map((i) => ({ ...i, name: s.name }))).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    $("incidents").innerHTML = incidents.length ? incidents.map((i) =>
      '<tr><td>' + esc(i.name) + '</td><td>' + fmtDate(i.startedAt) + '</td><td>' + fmtDur(i.durationMinutes) + (i.endedAt ? '' : ' <span class="pill DOWN">em andamento</span>') + '</td>'
      + '<td><span class="code mono">' + esc(i.errorCode) + '</span> ' + esc(i.errorMessage) + '</td></tr>'
    ).join("") : '<tr><td colspan="4" class="empty">Nenhuma queda nesta janela</td></tr>';

    $("recent").innerHTML = o.recentErrors.length ? o.recentErrors.map((e) =>
      '<tr><td>' + fmtDate(e.checkedAt) + '</td><td>' + esc(e.siteName) + '</td><td><span class="code mono">' + esc(e.errorCode) + '</span></td><td>' + esc(e.errorMessage) + '</td></tr>'
    ).join("") : '<tr><td colspan="4" class="empty">Nenhum erro nesta janela</td></tr>';
  } catch (err) {
    $("error").style.display = "block";
    $("error").textContent = "Não foi possível carregar o overview: " + err.message;
  }
}

$("hours").addEventListener("change", load);
load();
setInterval(load, 60000);
</script>
</body>
</html>`;
