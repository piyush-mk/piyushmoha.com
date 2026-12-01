// Private analytics report:  npm run stats  (or: npm run stats -- 30  for 30 days)
// Needs CF_STATS_TOKEN in .env.stats (gitignored): a Cloudflare API token with only
// Account > Account Analytics > Read. Writes stats.html next to package.json (gitignored).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const envFile = new URL(".env.stats", root);
const fromFile = existsSync(envFile) ? readFileSync(envFile, "utf8").match(/^CF_STATS_TOKEN=(.+)$/m)?.[1].trim() : "";
const token = process.env.CF_STATS_TOKEN || fromFile;
if (!token) { console.error("No token. Put CF_STATS_TOKEN=... in .env.stats (Account Analytics: Read only)."); process.exit(1); }
const days = Math.min(90, Math.max(1, Number(process.argv[2]) || 7));
const account = process.env.CF_ACCOUNT_ID || "bac6ae3c9b100d2697f470ac05573d25";

async function sql(q) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/analytics_engine/sql`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, body: q,
  });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 300)}\n${q}`);
  return (await res.json()).data;
}
const T = "piyush_mptra_events";
const W = `timestamp > NOW() - INTERVAL '${days}' DAY`;
const N = "SUM(_sample_interval)";
const top = (col, where, limit = 15) =>
  sql(`SELECT ${col} AS name, ${N} AS count FROM ${T} WHERE ${W} AND ${where} GROUP BY name ORDER BY count DESC LIMIT ${limit}`);
const secs = (event, col = "blob2") =>
  sql(`SELECT ${col} AS name, SUM(double2 * _sample_interval) / ${N} AS avg_seconds, ${N} AS count FROM ${T} WHERE ${W} AND blob1 = '${event}' GROUP BY name ORDER BY avg_seconds DESC LIMIT 15`);

const [daily, pages, refs, sources, countries, cities, devices, browsers, systems, sections, dwell, engaged, clicks, depth, vitals, colos, errors] = await Promise.all([
  sql(`SELECT toDate(timestamp) AS name, ${N} AS count FROM ${T} WHERE ${W} AND blob1 = 'view' GROUP BY name ORDER BY name`),
  top("blob3", "blob1 = 'view'"),
  top("blob2", "blob1 = 'view' AND blob2 NOT IN ('internal', 'piyushmoha.com')"),
  top("blob8", "blob1 = 'view' AND blob8 != ''"),
  top("blob4", "blob1 = 'view'"),
  top("blob11", "blob1 = 'view' AND blob11 != ''"),
  top("blob5", "blob1 = 'view'"),
  top("blob9", "blob1 = 'view' AND blob9 != ''"),
  top("blob10", "blob1 = 'view' AND blob10 != ''"),
  top("blob2", "blob1 = 'section'"),
  secs("dwell"),
  secs("engaged", "blob3"),
  top("blob2", "blob1 = 'click'", 30),
  top("blob2", "blob1 = 'depth'"),
  sql(`SELECT blob1 AS name, quantileWeighted(0.5)(double2, _sample_interval) AS p50, quantileWeighted(0.75)(double2, _sample_interval) AS p75, quantileWeighted(0.95)(double2, _sample_interval) AS p95, ${N} AS count FROM ${T} WHERE ${W} AND blob1 LIKE 'perf:%' GROUP BY name ORDER BY name`),
  sql(`SELECT blob12 AS name, quantileWeighted(0.75)(double2, _sample_interval) AS ttfb_p75, ${N} AS count FROM ${T} WHERE ${W} AND blob1 = 'perf:ttfb' GROUP BY name ORDER BY count DESC LIMIT 15`),
  top("blob2", "blob1 = 'error'"),
]);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? (Math.abs(n) >= 100 || Number.isInteger(n) ? Math.round(n).toLocaleString("en") : n.toFixed(2)) : "-"; };
// Every column except the name is a number; the last is always the count and draws the bar
function table(title, rows) {
  if (!rows.length) return `<section><h2>${title}</h2><p class="none">Nothing yet</p></section>`;
  const cols = Object.keys(rows[0]).filter((c) => c !== "name");
  const max = Math.max(...rows.map((r) => Number(r.count)));
  return `<section><h2>${title}</h2><table><tr><th></th>${cols.map((c) => `<th>${c.replace("_", " ")}</th>`).join("")}</tr>${rows
    .map((r) => `<tr><td><meter max="${max}" value="${Number(r.count)}"></meter> ${esc(r.name || "(none)")}</td>${cols.map((c) => `<td>${num(r[c])}</td>`).join("")}</tr>`).join("")}</table></section>`;
}
const views = daily.reduce((s, r) => s + Number(r.count), 0);
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Site stats</title>
<style>body{font:15px/1.5 system-ui;margin:0 auto;padding:24px 16px;max-width:1200px;background:#f4f5f2;color:#0e1311}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:16px}section{background:#fff;border:1px solid #d5dad2;border-radius:8px;padding:14px;overflow-x:auto}h2{font-size:15px;margin:0 0 8px}table{width:100%;border-collapse:collapse}td,th{padding:3px 6px;text-align:right;font-variant-numeric:tabular-nums;font-size:13px}td:first-child{text-align:left;overflow-wrap:anywhere}th{color:#5a655e;font-weight:400}meter{width:52px;height:10px}.none{color:#5a655e;margin:0}</style>
<h1>piyushmoha.com, last ${days} days</h1><p>${num(views)} page views. Visitors with Do Not Track or Global Privacy Control, and bots, are not counted.</p><main>
${table("Views by day", daily)}${table("Pages", pages)}${table("Referrers", refs)}${table("Campaigns (?ref= or utm_source)", sources)}${table("Countries", countries)}${table("Cities", cities)}${table("Devices", devices)}${table("Browsers", browsers)}${table("Systems", systems)}${table("Sections reached", sections)}${table("Time on section", dwell)}${table("Active time per visit, by page", engaged)}${table("Clicks", clicks)}${table("Scroll depth reached (%)", depth)}${table("Real-visitor speed (ms; cls is a score)", vitals)}${table("TTFB by Cloudflare location (ms)", colos)}${table("Errors", errors)}
</main></html>`;
writeFileSync(new URL("stats.html", root), html);
console.log(`${num(views)} views in ${days} days. Report: stats.html`);
