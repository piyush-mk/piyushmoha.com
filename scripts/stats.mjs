// Private analytics report:  npm run stats  (or: npm run stats -- 30  for 30 days)
// Needs CF_STATS_TOKEN in .env.stats (gitignored): a Cloudflare API token with
// Account > Account Analytics > Read. Adding Zone > Analytics > Read fills in the crawler and
// raw request tables. Writes stats.html next to package.json (gitignored). It holds visitor
// addresses, so keep it on this machine.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const envFile = new URL(".env.stats", root);
const fromFile = existsSync(envFile) ? readFileSync(envFile, "utf8").match(/^CF_STATS_TOKEN=(.+)$/m)?.[1].trim() : "";
const token = process.env.CF_STATS_TOKEN || fromFile;
if (!token) { console.error("No token. Put CF_STATS_TOKEN=... in .env.stats (Account Analytics: Read)."); process.exit(1); }
const days = Math.min(90, Math.max(1, Number(process.argv[2]) || 7));
const account = process.env.CF_ACCOUNT_ID || "bac6ae3c9b100d2697f470ac05573d25";
const HOST = "piyushmoha.com";
const api = "https://api.cloudflare.com/client/v4";
const headers = { Authorization: `Bearer ${token}` };

// ---------- Our own events (Analytics Engine) ----------
async function sql(q) {
  const res = await fetch(`${api}/accounts/${account}/analytics_engine/sql`, { method: "POST", headers, body: q });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 300)}\n${q}`);
  return (await res.json()).data;
}
const T = "piyush_mptra_events";
const W = `timestamp > NOW() - INTERVAL '${days}' DAY AND blob8 != 'selftest'`;
const N = "SUM(_sample_interval)";
const top = (col, where, limit = 15) =>
  sql(`SELECT ${col} AS name, ${N} AS count FROM ${T} WHERE ${W} AND ${where} GROUP BY name ORDER BY count DESC LIMIT ${limit}`);
const view = (col, limit) => top(col, `blob1 = 'view' AND ${col} != ''`, limit);
const secs = (event, col = "blob2") =>
  sql(`SELECT ${col} AS name, SUM(double2 * _sample_interval) / ${N} AS avg_seconds, ${N} AS count FROM ${T} WHERE ${W} AND blob1 = '${event}' GROUP BY name ORDER BY avg_seconds DESC LIMIT 15`);
const vitalsBy = (col) =>
  sql(`SELECT ${col} AS name, quantileWeighted(0.75)(double2, _sample_interval) AS ttfb_p75, ${N} AS count FROM ${T} WHERE ${W} AND blob1 = 'perf:ttfb' GROUP BY name ORDER BY count DESC LIMIT 15`);

// ---------- Cloudflare's analytics (GraphQL) ----------
const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString();
async function gql(scope, body) {
  try {
    const res = await fetch(`${api}/graphql`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ query: `{viewer{s:${scope}{r:${body}}}}` }) });
    const j = await res.json();
    if (j.errors?.length) return { error: j.errors[0].message };
    return j.data.viewer.s[0]?.r ?? { error: "this token cannot read it" };
  } catch (e) { return { error: e.message }; }
}
const acct = `accounts(filter:{accountTag:"${account}"})`;
const since = iso(Date.now() - days * DAY);
const since30 = iso(Date.now() - Math.min(days, 30) * DAY); // Cloudflare keeps these tables for 30 days
const rum = (dim, limit = 15) => gql(acct, `rumPageloadEventsAdaptiveGroups(limit:${limit},filter:{datetime_geq:"${since}",requestHost:"${HOST}",bot:0},orderBy:[count_DESC]){count sum{visits} d:dimensions{name:${dim}}}`)
  .then((r) => r.error ? r : r.map((x) => ({ name: x.d.name, visits: x.sum.visits, count: x.count })));
const httpAcct = (dim, limit = 15) => gql(acct, `httpRequestsOverviewAdaptiveGroups(limit:${limit},filter:{datetime_geq:"${since30}"},orderBy:[sum_requests_DESC]){sum{requests visits bytes} d:dimensions{name:${dim}}}`)
  .then((r) => r.error ? r : r.map((x) => ({ name: x.d.name, visits: x.sum.visits, KB: x.sum.bytes / 1024, count: x.sum.requests })));
// Raw request tables need Zone Analytics: Read, and the free plan only answers for one day at a time
const zoneOf = await gql(acct, `httpRequestsOverviewAdaptiveGroups(limit:20,filter:{datetime_geq:"${since30}"},orderBy:[sum_requests_DESC]){sum{requests} d:dimensions{zoneTag}}`);
const zoneTags = zoneOf.error ? [] : [...new Set(zoneOf.map((x) => x.d.zoneTag))];
const dayAgo = iso(Date.now() - DAY + 6e4);
async function zone(dim, filter = "", limit = 20) {
  let last = { error: "needs Zone > Analytics > Read on the token" };
  for (const z of zoneTags) {
    const r = await gql(`zones(filter:{zoneTag:"${z}"})`, `httpRequestsAdaptiveGroups(limit:${limit},filter:{datetime_geq:"${dayAgo}",clientRequestHTTPHost:"${HOST}"${filter}},orderBy:[count_DESC]){count d:dimensions{name:${dim}}}`);
    if (r.error) { if (!/permission|access|author|cannot read/i.test(r.error)) last = r; continue; }
    if (r.length) return r.map((x) => ({ name: x.d.name, count: x.count }));
    last = [];
  }
  return last;
}

// ---------- Visits, one row each ----------
const rows = await sql(`SELECT timestamp, blob1 AS e, blob2 AS v, blob3 AS path, blob4 AS country, blob5 AS kind, blob6 AS visit, blob7 AS ref, blob8 AS source, blob9 AS browser, blob10 AS os, blob11 AS city, blob12 AS colo, blob13 AS ip, blob14 AS region, blob15 AS postal, blob17 AS network, blob18 AS lang, blob19 AS context, blob20 AS extra, double2 AS n, double5 AS rtt FROM ${T} WHERE ${W} AND blob6 != '' ORDER BY timestamp DESC LIMIT 5000`);
const visits = new Map();
for (const r of rows.reverse()) {
  if (!visits.has(r.visit)) visits.set(r.visit, { ...r, start: r.timestamp, active: 0, depth: 0, did: [] });
  const v = visits.get(r.visit);
  const n = Number(r.n);
  if (r.e === "view") v.v = r.v;
  else if (r.e === "engaged") v.active += n;
  else if (r.e === "maxdepth") v.depth = Math.max(v.depth, n);
  else if (r.e === "section") v.did.push(`saw ${r.v}`);
  else if (["click", "photo", "copy", "print", "rage", "desk", "palette:run", "theme", "notfound", "error"].includes(r.e)) v.did.push(`${r.e} ${r.v}`);
}
const list = [...visits.values()].reverse();
const people = new Map();
for (const v of list) {
  if (!v.ip) continue;
  const key = `${v.ip} ${v.browser} ${v.os}`;
  const p = people.get(key) ?? { ...v, pages: 0, secs: 0, days: new Set() };
  p.pages++; p.secs += v.active; p.days.add(v.start.slice(0, 10));
  people.set(key, p);
}

const q = {
  daily: sql(`SELECT toDate(timestamp) AS name, ${N} AS count FROM ${T} WHERE ${W} AND blob1 = 'view' GROUP BY name ORDER BY name`),
  hours: sql(`SELECT toHour(timestamp) AS name, ${N} AS count FROM ${T} WHERE ${W} AND blob1 = 'view' GROUP BY name ORDER BY name`),
  pages: view("blob3"),
  refs: top("blob2", "blob1 = 'view' AND blob2 NOT IN ('internal', 'piyushmoha.com')"),
  sources: view("blob8"), countries: view("blob4"), regions: view("blob14"), cities: view("blob11"), networks: view("blob17", 25),
  engagedBy: sql(`SELECT blob4 AS name, SUM(if(blob1 = 'depth', _sample_interval, 0)) AS scrolls, SUM(if(blob1 = 'click', _sample_interval, 0)) AS clicks, SUM(if(blob1 = 'section', _sample_interval, 0)) AS sections, SUM(if(blob1 = 'view', _sample_interval, 0)) AS count FROM ${T} WHERE ${W} GROUP BY name ORDER BY count DESC LIMIT 20`),
  devices: view("blob5"), browsers: view("blob9"), systems: view("blob10"), langs: view("blob18"), zones: view("blob16"), screens: view("blob19"),
  sections: top("blob2", "blob1 = 'section'"), dwell: secs("dwell"), engaged: secs("engaged", "blob3"),
  clicks: top("blob2", "blob1 = 'click'", 30), copies: top("blob2", "blob1 = 'copy'"), photos: top("blob2", "blob1 = 'photo'"),
  rage: top("blob2", "blob1 = 'rage'"), depth: top("blob2", "blob1 = 'depth'"), missing: top("blob2", "blob1 = 'notfound'"),
  errors: top("blob2", "blob1 = 'error'"), colos: vitalsBy("blob12"), ttfbCountry: vitalsBy("blob4"),
  vitals: sql(`SELECT blob1 AS name, quantileWeighted(0.5)(double2, _sample_interval) AS p50, quantileWeighted(0.75)(double2, _sample_interval) AS p75, quantileWeighted(0.95)(double2, _sample_interval) AS p95, ${N} AS count FROM ${T} WHERE ${W} AND blob1 LIKE 'perf:%' GROUP BY name ORDER BY name`),
  cfDays: rum("date", 100), cfPages: rum("requestPath"), cfRefs: rum("refererHost"), cfRefPaths: rum("refererPath"), cfCountries: rum("countryName"),
  cfBrowsers: rum("userAgentBrowser"), cfOs: rum("userAgentOS"), cfDevices: rum("deviceType"), cfNav: rum("navigationType"),
  cfVitals: gql(acct, `rumWebVitalsEventsAdaptiveGroups(limit:1,filter:{datetime_geq:"${since}",requestHost:"${HOST}",bot:0}){count quantiles{lcp50:largestContentfulPaintP50 lcp75:largestContentfulPaintP75 fcp75:firstContentfulPaintP75 inp75:interactionToNextPaintP75 ttfb75:timeToFirstByteP75 cls75:cumulativeLayoutShiftP75}}`)
    .then((r) => r.error ? r : r.flatMap((x) => Object.entries(x.quantiles).map(([k, v]) => ({ name: k, value: k.startsWith("cls") ? v : v / 1000, count: x.count })))),
  httpDays: httpAcct("date", 100), httpCountries: httpAcct("clientCountryName", 25), httpStatus: httpAcct("edgeResponseStatus"), httpBrowsers: httpAcct("userAgentBrowser"), httpProto: httpAcct("clientRequestHTTPProtocol"),
  workers: gql(acct, `workersInvocationsAdaptive(limit:10,filter:{datetime_geq:"${since30}"}){sum{requests errors} quantiles{cpuTimeP99} d:dimensions{name:scriptName}}`)
    .then((r) => r.error ? r : r.map((x) => ({ name: x.d.name, errors: x.sum.errors, cpu_p99_ms: x.quantiles.cpuTimeP99 / 1000, count: x.sum.requests }))),
  zUa: zone("userAgent", "", 30), zIp: zone("clientIP"), zPath: zone("clientRequestPath", "", 30), zAsn: zone("clientASNDescription"), zRef: zone("clientRefererHost"), z404: zone("clientRequestPath", ",edgeResponseStatus:404"),
};
const keys = Object.keys(q);
const R = Object.fromEntries((await Promise.all(Object.values(q))).map((v, i) => [keys[i], v]));
for (const k of ["cfDays", "httpDays"]) if (!R[k].error) R[k].sort((a, b) => a.name.localeCompare(b.name));

// ---------- Page ----------
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? (Math.abs(n) >= 100 || Number.isInteger(n) ? Math.round(n).toLocaleString("en") : n.toFixed(2)) : "-"; };
// Every column except the name is a number; the last is always the count and draws the bar
function table(title, rows) {
  if (rows?.error) return `<section><h2>${title}</h2><p class="none">Not available: ${esc(rows.error)}</p></section>`;
  if (!rows.length) return `<section><h2>${title}</h2><p class="none">Nothing yet</p></section>`;
  const cols = Object.keys(rows[0]).filter((c) => c !== "name");
  const max = Math.max(...rows.map((r) => Number(r.count)));
  return `<section><h2>${title}</h2><table><tr><th></th>${cols.map((c) => `<th>${c.replaceAll("_", " ")}</th>`).join("")}</tr>${rows
    .map((r) => `<tr><td><meter max="${max}" value="${Number(r.count)}"></meter> ${esc(r.name === "" ? "(none)" : r.name)}</td>${cols.map((c) => `<td>${num(r[c])}</td>`).join("")}</tr>`).join("")}</table></section>`;
}
const wide = (title, cols, rows) => `<section class="wide"><h2>${title}</h2>${rows.length ? `<table class="text"><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>` : '<p class="none">Nothing yet</p>'}</section>`;
const local = (t) => new Date(t.replace(" ", "T") + "Z").toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const place = (v) => [v.city, v.region, v.postal, v.country].filter(Boolean).join(", ");
const from = (v) => v.source || (v.v === "internal" ? "another page here" : v.ref || "direct");
const uses = (v) => `${v.browser} ${(v.extra ?? "").split("|")[0]} on ${v.os}, ${v.kind}`.replace("  ", " ");
const views = R.daily.reduce((s, r) => s + Number(r.count), 0);
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Site stats</title>
<style>body{font:15px/1.5 system-ui;margin:0 auto;padding:24px 16px;max-width:1400px;background:#f4f5f2;color:#0e1311}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:16px}section{background:#fff;border:1px solid #d5dad2;border-radius:8px;padding:14px;overflow-x:auto}.wide{grid-column:1/-1;max-height:560px;overflow:auto}h2{font-size:15px;margin:0 0 8px}h3{grid-column:1/-1;margin:20px 0 0;font-size:20px}table{width:100%;border-collapse:collapse}td,th{padding:3px 6px;text-align:right;font-variant-numeric:tabular-nums;font-size:13px;vertical-align:top}td:first-child,.text td,.text th{text-align:left;overflow-wrap:anywhere}.text tr+tr td{border-top:1px solid #e7eae5}.text td:nth-child(-n+2){white-space:nowrap}th{color:#5a655e;font-weight:400}meter{width:52px;height:10px}.none{color:#5a655e;margin:0}</style>
<h1>${HOST}, last ${days} days</h1><p>${num(views)} page views, ${num(people.size)} visitors with an address on record. Visitors with Do Not Track or Global Privacy Control, known bots, and your own <code>?ref=selftest</code> views are left out of our own counters. This file holds visitor addresses: keep it private.</p><main>
<h3>Who came</h3>
${wide("Visitors (same address, browser and system)", ["Address", "Last seen", "Place", "Network", "Uses", "Came from", "Pages", "Active s", "Days"], [...people.values()].slice(0, 100).map((p) => [p.ip, local(p.start), place(p), p.network, uses(p), from(p), p.pages, Math.round(p.secs), p.days.size]))}
${wide("Every page visit, newest first", ["When", "Page", "Address", "Place", "Network", "Uses", "Screen and settings", "Language", "Came from", "Active s", "Depth %", "What they did"], list.slice(0, 200).map((v) => [local(v.start), v.path, v.ip, place(v), v.network, uses(v), v.context, v.lang, from(v), Math.round(v.active), Math.round(v.depth), v.did.join("; ")]))}
<h3>Our own counters</h3>
${table("Views by day", R.daily)}${table("Views by hour (UTC)", R.hours)}${table("Pages", R.pages)}${table("Referrers", R.refs)}${table("Campaigns (?ref= or utm_source)", R.sources)}${table("Networks and companies", R.networks)}${table("Countries", R.countries)}${table("Signs of a person, by country (scrolls, clicks, sections; count is views)", R.engagedBy)}${table("Regions", R.regions)}${table("Cities", R.cities)}${table("Time zones", R.zones)}${table("Languages", R.langs)}${table("Devices", R.devices)}${table("Browsers", R.browsers)}${table("Systems", R.systems)}${table("Screens and settings", R.screens)}
<h3>What they did</h3>
${table("Sections reached", R.sections)}${table("Time on section", R.dwell)}${table("Active time per visit, by page", R.engaged)}${table("Clicks", R.clicks)}${table("Photos opened", R.photos)}${table("Copied from", R.copies)}${table("Scroll depth reached (%)", R.depth)}${table("Frustrated clicks", R.rage)}${table("Missing pages", R.missing)}${table("Errors", R.errors)}
<h3>Speed for real visitors</h3>
${table("Milliseconds (cls is a score)", R.vitals)}${table("First response by Cloudflare location (ms)", R.colos)}${table("First response by country (ms)", R.ttfbCountry)}${table("Cloudflare's measurement (ms; cls is a score)", R.cfVitals)}
<h3>Cloudflare Web Analytics (bots excluded; Cloudflare samples, so longer ranges are rounded)</h3>
${table("By day", R.cfDays)}${table("Pages", R.cfPages)}${table("Referring sites", R.cfRefs)}${table("Referring pages", R.cfRefPaths)}${table("Countries", R.cfCountries)}${table("Browsers", R.cfBrowsers)}${table("Systems", R.cfOs)}${table("Devices", R.cfDevices)}${table("How they arrived", R.cfNav)}
<h3>All Cloudflare traffic, last ${Math.min(days, 30)} days, every domain on the account, bots and scanners included</h3>
${table("By day", R.httpDays)}${table("Countries", R.httpCountries)}${table("Status codes", R.httpStatus)}${table("Browsers", R.httpBrowsers)}${table("Protocols", R.httpProto)}${table("Workers", R.workers)}
<h3>Raw requests to ${HOST}, last 24 hours, crawlers included</h3>
${table("User agents (crawlers and AI bots)", R.zUa)}${table("Addresses", R.zIp)}${table("Networks", R.zAsn)}${table("Paths", R.zPath)}${table("Referrers", R.zRef)}${table("Not found", R.z404)}
</main></html>`;
writeFileSync(new URL("stats.html", root), html);
const missing = keys.filter((k) => R[k]?.error);
console.log(`${num(views)} views in ${days} days. Report: stats.html`);
if (missing.length) console.log(`Not available: ${missing.map((k) => `${k} (${R[k].error})`).join("; ")}`);
