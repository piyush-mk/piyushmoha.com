// Cookieless, first-party event counts. Sent to /api/e on our own origin and nowhere else.
// Nothing is stored on the device, and nothing is sent when the visitor has Do Not Track or
// Global Privacy Control on. The visit id lives in memory, so it ends with the page load.

const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
const optedOut = nav.doNotTrack === "1" || nav.globalPrivacyControl === true;
const enabled = import.meta.env.PROD && !optedOut;

type Ev = { e: string; v: string; n: number };
const queue: Ev[] = [];
const visit = enabled ? Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("") : "";
const params = new URLSearchParams(location.search);
const ref = (() => {
  try { return document.referrer ? new URL(document.referrer).hostname : ""; } catch { return ""; }
})();
const internal = ref === location.hostname;
const source = [params.get("utm_source") ?? params.get("ref"), params.get("utm_campaign")].filter(Boolean).join("/").slice(0, 60);
// What the visitor is looking at the site with
const conn = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType ?? "?";
const context = enabled
  ? [`${screen.width}x${screen.height}`, `${Math.round(devicePixelRatio * 100) / 100}x`, navigator.maxTouchPoints ? "touch" : "mouse",
      matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light", conn, Intl.DateTimeFormat().resolvedOptions().timeZone].join(" ")
  : "";
let timer = 0;

function flush() {
  clearTimeout(timer);
  timer = 0;
  while (queue.length) {
    const body = JSON.stringify({ id: visit, p: location.pathname.slice(0, 120), r: internal ? "" : ref.slice(0, 80), s: source, c: context, l: location.search.slice(0, 160), events: queue.splice(0, 20) });
    try {
      navigator.sendBeacon("/api/e", new Blob([body], { type: "application/json" }));
    } catch {
      /* beacon unavailable; drop the events */
    }
  }
}

/** Record an event: a name, an optional label and an optional number (seconds, milliseconds, percent). */
export function track(event: string, value = "", n = 0) {
  if (!enabled) return;
  queue.push({ e: event.slice(0, 40), v: value.slice(0, 80), n: Math.round(n * 1000) / 1000 });
  if (!timer) timer = window.setTimeout(flush, 4000);
}

// Real-visitor speed: Core Web Vitals, reported once when the page is first hidden
function initVitals(atHide: (() => void)[]) {
  const observe = (type: string, cb: (entries: PerformanceEntry[]) => void, extra: object = {}) => {
    try {
      new PerformanceObserver((l) => cb(l.getEntries())).observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
    } catch {
      /* not supported in this browser */
    }
  };
  // Paints after the page was first hidden, or while it had no size, don't reflect what anyone saw
  let hiddenAt = document.hidden || !innerWidth ? 0 : Infinity;
  document.addEventListener("visibilitychange", () => { if (document.hidden) hiddenAt = Math.min(hiddenAt, performance.now()); });
  let lcp = 0, lcpTag = "", inp = 0, inpType = "", worst = 0, sum = 0, first = 0, last = 0;
  observe("largest-contentful-paint", (es) => {
    for (const e of es as (PerformanceEntry & { element?: Element })[]) { if (e.startTime >= hiddenAt) continue; lcp = e.startTime; lcpTag = e.element?.tagName.toLowerCase() ?? ""; }
  });
  // Largest one-second-gap burst of unexpected layout shift, as Google defines CLS
  observe("layout-shift", (es) => {
    for (const e of es as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
      if (e.hadRecentInput) continue;
      if (e.startTime - last > 1000 || e.startTime - first > 5000) { sum = 0; first = e.startTime; }
      last = e.startTime;
      sum += e.value;
      worst = Math.max(worst, sum);
    }
  });
  observe("event", (es) => {
    for (const e of es as (PerformanceEntry & { interactionId?: number })[]) {
      if (e.interactionId && e.duration > inp) { inp = e.duration; inpType = e.name; }
    }
  }, { durationThreshold: 40 });
  atHide.push(() => {
    const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (n) {
      track("perf:ttfb", n.nextHopProtocol, n.responseStart);
      track("perf:connect", "", n.connectEnd - n.domainLookupStart);
      track("perf:load", n.type, n.loadEventEnd);
    }
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    if (fcp && fcp.startTime < hiddenAt) track("perf:fcp", "", fcp.startTime);
    if (lcp) track("perf:lcp", lcpTag, lcp);
    if (inp) track("perf:inp", inpType, inp);
    if (fcp) track("perf:cls", "", worst);
  });
}

export function initTracking() {
  if (!enabled) return;
  const atHide: (() => void)[] = [];
  track("view", internal ? "internal" : ref || "direct", innerWidth);
  initVitals(atHide);

  // Active time: visible, and used within the last 30 seconds
  let active = 0, lastInput = performance.now(), maxDepth = 0, best = 0, reported = 0;
  const inView = new Map<string, number>(); // section id → seconds looked at
  const onScreen = new Set<string>();
  const poke = () => { lastInput = performance.now(); };
  for (const t of ["pointermove", "pointerdown", "keydown", "scroll", "touchstart"]) addEventListener(t, poke, { passive: true });
  setInterval(() => {
    if (document.hidden || performance.now() - lastInput > 30000) return;
    active++;
    for (const id of onScreen) inView.set(id, (inView.get(id) ?? 0) + 1);
  }, 1000);

  // Sections: first time reached, and seconds spent with the section across the middle of the screen
  const seen = new Set<string>();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const id = (e.target as HTMLElement).id;
      if (!e.isIntersecting) { onScreen.delete(id); continue; }
      onScreen.add(id);
      if (!seen.has(id)) { seen.add(id); track("section", id, active); }
    }
  }, { rootMargin: "-45% 0px -45% 0px" });
  document.querySelectorAll("main section[id]").forEach((s) => io.observe(s));

  // Scroll depth in quarters
  addEventListener("scroll", () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    if (max <= 0) return;
    maxDepth = Math.max(maxDepth, Math.min(100, (scrollY / max) * 100));
    const q = Math.floor(maxDepth / 25) * 25;
    if (q > best) { best = q; track("depth", String(q), active); }
  }, { passive: true });

  // Clicks: tagged ones by name, any other link by where it goes
  const onClick = (e: MouseEvent) => {
    const el = (e.target as Element).closest<HTMLElement>("[data-track], a[href]");
    if (!el) return;
    if (el.dataset.track) return track("click", el.dataset.track, active);
    const a = el as HTMLAnchorElement;
    track("click", a.hostname === location.hostname ? `nav:${a.pathname}${a.hash}` : `out:${a.hostname}`, active);
  };
  document.addEventListener("click", onClick);
  document.addEventListener("auxclick", (e) => { if (e.button === 1) onClick(e); });

  // Copying (where, never what), printing, and coming back to the tab
  document.addEventListener("copy", () => {
    const at = getSelection()?.anchorNode?.parentElement?.closest("section[id]")?.id;
    track("copy", at ?? location.pathname, active);
  });
  addEventListener("beforeprint", () => track("print", location.pathname, active));
  let left = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) left = performance.now();
    else if (left) track("return", "", (performance.now() - left) / 1000);
  });
  // Three quick clicks in one spot usually mean something looks clickable and isn't
  let quick: { x: number; y: number; t: number }[] = [];
  document.addEventListener("click", (e) => {
    const { clientX: x, clientY: y, timeStamp: t } = e;
    quick = [...quick.filter((c) => t - c.t < 1000 && Math.hypot(c.x - x, c.y - y) < 30), { x, y, t }];
    if (quick.length === 3) { const el = e.target as Element; track("rage", `${el.closest("[id]")?.id ?? ""} ${el.tagName.toLowerCase()}`, active); }
  });
  if (document.title.startsWith("Not found")) track("notfound", location.pathname);

  // Things that went wrong for a real visitor
  let errors = 0;
  const fail = (kind: string, msg: string) => { if (errors++ < 5) track("error", `${kind}:${msg}`); };
  addEventListener("error", (e) => {
    const t = e.target;
    if (t instanceof HTMLImageElement) fail("img", new URL(t.currentSrc || t.src, location.href).pathname);
    else if (e.message) fail("js", e.message);
  }, true);
  addEventListener("unhandledrejection", (e) => {
    const msg = String(e.reason?.message ?? e.reason);
    // Browsers report a skipped page transition this way; nothing is broken
    if (!/^Transition was/.test(msg)) fail("promise", msg);
  });

  // Once per page: speed. Every time the page is hidden: time added since the last report.
  let first = true;
  const done = new Map<string, number>();
  const hide = () => {
    if (first) { first = false; atHide.forEach((f) => f()); track("maxdepth", "", maxDepth); }
    if (active > reported) { track("engaged", "", active - reported); reported = active; }
    for (const [id, s] of inView) {
      const d = s - (done.get(id) ?? 0);
      if (d > 0) { track("dwell", id, d); done.set(id, s); }
    }
    flush();
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden) hide(); });
  addEventListener("pagehide", hide);
}
