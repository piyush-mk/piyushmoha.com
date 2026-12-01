// Serves the static site and one first-party endpoint, POST /api/e, that counts events
// into Workers Analytics Engine. No cookies; IPs and user agents are never stored.

interface Env {
  ASSETS: Fetcher;
  EVENTS?: AnalyticsEngineDataset;
  LIMIT?: RateLimit;
}

const NAME = /^[a-z][a-z0-9:_-]{0,39}$/;
const HOSTS = new Set(["piyushmoha.com", "localhost"]);
const MAX_BODY = 8192;
const MAX_EVENTS = 20;
const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
};

const empty = (status: number) => new Response(null, { status, headers: SECURITY });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

function device(ua: string) {
  if (/bot|crawl|spider|preview|headless|lighthouse/i.test(ua)) return "bot";
  if (/ipad|tablet/i.test(ua)) return "tablet";
  if (/mobile|android|iphone/i.test(ua)) return "mobile";
  return "desktop";
}
// Family only, never the full user agent
function browser(ua: string) {
  if (/edg/i.test(ua)) return "Edge";
  if (/opr\//i.test(ua)) return "Opera";
  if (/samsungbrowser/i.test(ua)) return "Samsung";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/chrome|crios/i.test(ua)) return "Chrome";
  if (/safari/i.test(ua)) return "Safari";
  return "Other";
}
function os(ua: string) {
  if (/iphone|ipad/i.test(ua)) return "iOS";
  if (/android/i.test(ua)) return "Android";
  if (/windows/i.test(ua)) return "Windows";
  if (/mac os/i.test(ua)) return "macOS";
  if (/cros/i.test(ua)) return "ChromeOS";
  if (/linux/i.test(ua)) return "Linux";
  return "Other";
}

async function collect(req: Request, env: Env) {
  if (req.method !== "POST") return empty(405);
  const origin = req.headers.get("Origin") ?? "";
  if (!URL.canParse(origin) || !HOSTS.has(new URL(origin).hostname)) return empty(403);
  if (req.headers.get("DNT") === "1" || req.headers.get("Sec-GPC") === "1") return empty(204);
  const ua = req.headers.get("User-Agent") ?? "";
  const kind = device(ua);
  if (kind === "bot") return empty(204);
  // The address is only a rate-limit key here; it is not written anywhere
  if (env.LIMIT && !(await env.LIMIT.limit({ key: req.headers.get("CF-Connecting-IP") ?? "none" })).success) return empty(429);
  if (Number(req.headers.get("Content-Length") ?? "0") > MAX_BODY) return empty(413);

  let data: { id?: unknown; p?: unknown; r?: unknown; s?: unknown; events?: unknown };
  try {
    const text = await req.text();
    if (text.length > MAX_BODY) return empty(413);
    data = JSON.parse(text);
  } catch {
    return empty(400);
  }
  if (!data || typeof data !== "object") return empty(400);
  // A bare {e, v, p} is the older single-event format
  const list = Array.isArray(data.events) ? data.events.slice(0, MAX_EVENTS) : [data];
  const p = typeof data.p === "string" && data.p.startsWith("/") ? data.p.slice(0, 120) : "/";
  const visit = typeof data.id === "string" && /^[0-9a-f]{12}$/.test(data.id) ? data.id : "";
  const ref = str(data.r, 80);
  const source = str(data.s, 60);
  const cf = (req as Request & { cf?: { country?: string; city?: string; colo?: string } }).cf;

  let stored = 0;
  for (const item of list as { e?: unknown; v?: unknown; n?: unknown }[]) {
    const e = item && typeof item.e === "string" ? item.e : "";
    if (!NAME.test(e)) continue;
    const n = typeof item.n === "number" && Number.isFinite(item.n) ? Math.min(Math.max(item.n, 0), 1e7) : 0;
    // Column order is read by scripts/stats.mjs; only ever append
    env.EVENTS?.writeDataPoint({
      indexes: [e],
      blobs: [e, str(item.v, 80), p, cf?.country ?? "XX", kind, visit, ref, source, browser(ua), os(ua), cf?.city ?? "", cf?.colo ?? ""],
      doubles: [1, n],
    });
    stored++;
  }
  return empty(stored ? 204 : 400);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/e") return collect(req, env);
    if (url.pathname.startsWith("/api/")) return empty(404);
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
