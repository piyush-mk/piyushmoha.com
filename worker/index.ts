// Serves the static site and one first-party endpoint, POST /api/e, that counts events
// into Workers Analytics Engine. No cookies. Network details (address, provider, rough location) are
// stored with each event for Analytics Engine's three-month retention; the notice is on /about.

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
// Family and major version, never the full user agent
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

function version(ua: string) {
  return /(?:edga?|opr|samsungbrowser|firefox|fxios|crios|version)\/(\d+)/i.exec(ua)?.[1] ?? /chrome\/(\d+)/i.exec(ua)?.[1] ?? "";
}

type Geo = {
  country?: string; region?: string; city?: string; postalCode?: string; timezone?: string; colo?: string; latitude?: string; longitude?: string;
  asn?: number; asOrganization?: string; httpProtocol?: string; tlsVersion?: string; clientTcpRtt?: number;
};

async function collect(req: Request, env: Env) {
  if (req.method !== "POST") return empty(405);
  const origin = req.headers.get("Origin") ?? "";
  if (!URL.canParse(origin) || !HOSTS.has(new URL(origin).hostname)) return empty(403);
  if (req.headers.get("DNT") === "1" || req.headers.get("Sec-GPC") === "1") return empty(204);
  const ua = req.headers.get("User-Agent") ?? "";
  const kind = device(ua);
  if (kind === "bot") return empty(204);
  const ip = req.headers.get("CF-Connecting-IP") ?? "";
  if (env.LIMIT && !(await env.LIMIT.limit({ key: ip || "none" })).success) return empty(429);
  if (Number(req.headers.get("Content-Length") ?? "0") > MAX_BODY) return empty(413);

  let data: { id?: unknown; p?: unknown; r?: unknown; s?: unknown; c?: unknown; l?: unknown; events?: unknown };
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
  const cf = (req as Request & { cf?: Geo }).cf;
  const network = cf?.asn ? `AS${cf.asn} ${cf.asOrganization ?? ""}`.slice(0, 80) : "";
  const context = str(data.c, 120); // screen, pixel ratio, input, theme, connection, time zone
  const landing = str(data.l, 160); // query string on arrival
  const lang = (req.headers.get("Accept-Language") ?? "").split(",")[0]!.slice(0, 20);
  const protocol = [cf?.httpProtocol, cf?.tlsVersion].filter(Boolean).join(" ");

  let stored = 0;
  for (const item of list as { e?: unknown; v?: unknown; n?: unknown }[]) {
    const e = item && typeof item.e === "string" ? item.e : "";
    if (!NAME.test(e)) continue;
    const n = typeof item.n === "number" && Number.isFinite(item.n) ? Math.min(Math.max(item.n, 0), 1e7) : 0;
    // Column order is read by scripts/stats.mjs; only ever append
    env.EVENTS?.writeDataPoint({
      indexes: [e],
      blobs: [e, str(item.v, 80), p, cf?.country ?? "XX", kind, visit, ref, source, browser(ua), os(ua), cf?.city ?? "", cf?.colo ?? "",
        ip, cf?.region ?? "", cf?.postalCode ?? "", cf?.timezone ?? "", network, lang, context, [version(ua), protocol, landing].join("|")],
      doubles: [1, n, Number(cf?.latitude) || 0, Number(cf?.longitude) || 0, cf?.clientTcpRtt ?? 0],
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
