// Generative contour terrain drawn with marching squares on a canvas.
// One loop drives every [data-contour] canvas; each pauses while offscreen.

type Peak = { x: number; y: number; h: number; boost: number; target: number };
type Field = {
  el: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  peaks: Peak[];
  levels: number;
  cell: number;
  mx: number;
  my: number;
  bump: number;
  bumpTarget: number;
  visible: boolean;
  drift: number;
};

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fields: Field[] = [];
let rgb = "47 107 79";
let accent = "#1d3cff";
let t = 0;
let running = false;

const presets: Record<string, { peaks: [number, number, number][]; levels: number; drift: number }> = {
  hero: { peaks: [[0.78, 0.3, 0.9], [0.58, 0.72, 0.55], [0.18, 0.2, 0.35]], levels: 16, drift: 1 },
  contact: { peaks: [[0.82, 0.55, 0.8], [0.3, 0.8, 0.4]], levels: 12, drift: 0.7 },
  case: { peaks: [[0.75, 0.35, 0.85], [0.35, 0.6, 0.4]], levels: 12, drift: 0.6 },
};

function readColors() {
  const cs = getComputedStyle(document.documentElement);
  rgb = cs.getPropertyValue("--contour").trim() || rgb;
  accent = cs.getPropertyValue("--accent").trim() || accent;
}

function size(f: Field) {
  const r = f.el.getBoundingClientRect();
  const d = Math.min(devicePixelRatio || 1, 2);
  f.w = r.width;
  f.h = r.height;
  f.el.width = Math.max(1, Math.round(r.width * d));
  f.el.height = Math.max(1, Math.round(r.height * d));
  f.ctx.setTransform(d, 0, 0, d, 0, 0);
  f.cell = r.width < 700 ? 11 : 8;
}

// Each hill is a Gaussian, which splits into a column part times a row part, and so do the
// slow waves. Working those out once per column and row avoids exp/sin for every grid point.
function heights(f: Field, cols: number, rows: number) {
  const { w, h, cell } = f;
  const aspect = w / Math.max(h, 1);
  const s = t * f.drift;
  const hills = f.peaks.map((p) => ({ x: p.x, y: p.y, k: p.h + p.boost, spread: 0.06 }));
  if (f.bump > 0.001) hills.push({ x: f.mx, y: f.my, k: f.bump * 0.75, spread: 0.012 });
  const n = cols + 1;
  const z = new Float32Array(n * (rows + 1));
  const col = new Float32Array(n);
  for (const p of hills) {
    for (let i = 0; i < n; i++) { const dx = ((i * cell) / w - p.x) * aspect; col[i] = p.k * Math.exp(-(dx * dx) / p.spread); }
    for (let j = 0; j <= rows; j++) {
      const dy = (j * cell) / h - p.y;
      const row = Math.exp(-(dy * dy) / p.spread);
      for (let i = 0, o = j * n; i < n; i++) z[o + i] += col[i] * row;
    }
  }
  const wave = new Float32Array(n), sinU = new Float32Array(n), cosU = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = (i * cell) / w;
    wave[i] = 0.07 * Math.sin(u * 7 + s);
    sinU[i] = 0.04 * Math.sin(u * 13 - s * 1.3);
    cosU[i] = 0.04 * Math.cos(u * 13 - s * 1.3);
  }
  for (let j = 0; j <= rows; j++) {
    const v = (j * cell) / h;
    const cv = Math.cos(v * 5 - s * 0.7), cv13 = Math.cos(v * 13), sv13 = Math.sin(v * 13);
    for (let i = 0, o = j * n; i < n; i++) z[o + i] += wave[i] * cv + sinU[i] * cv13 + cosU[i] * sv13;
  }
  return z;
}

function draw(f: Field) {
  const { ctx, w, h, cell } = f;
  ctx.clearRect(0, 0, w, h);
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  const n = cols + 1;
  const z = heights(f, cols, rows);
  const step = 1.1 / f.levels;
  const paths = Array.from({ length: f.levels + 1 }, () => new Path2D());
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const o = j * n + i;
      const a = z[o], b = z[o + 1], c = z[o + n + 1], d = z[o + n];
      const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
      // Only the levels that cross this cell
      const last = Math.min(f.levels, Math.ceil((hi + 0.05) / step));
      for (let L = Math.max(1, Math.floor((lo + 0.05) / step)); L <= last; L++) {
        const lv = L * step - 0.05;
        const code = (a > lv ? 8 : 0) | (b > lv ? 4 : 0) | (c > lv ? 2 : 0) | (d > lv ? 1 : 0);
        if (code === 0 || code === 15) continue;
        const path = paths[L];
        const x = i * cell, y = j * cell;
        const tx = x + cell * ((lv - a) / (b - a)), ty = y;
        const rx = x + cell, ry = y + cell * ((lv - b) / (c - b));
        const bx = x + cell * ((lv - d) / (c - d)), by = y + cell;
        const lx = x, ly = y + cell * ((lv - a) / (d - a));
        switch (code) {
          case 1: case 14: path.moveTo(lx, ly); path.lineTo(bx, by); break;
          case 2: case 13: path.moveTo(bx, by); path.lineTo(rx, ry); break;
          case 3: case 12: path.moveTo(lx, ly); path.lineTo(rx, ry); break;
          case 4: case 11: path.moveTo(tx, ty); path.lineTo(rx, ry); break;
          case 6: case 9: path.moveTo(tx, ty); path.lineTo(bx, by); break;
          case 7: case 8: path.moveTo(lx, ly); path.lineTo(tx, ty); break;
          case 5: path.moveTo(lx, ly); path.lineTo(tx, ty); path.moveTo(bx, by); path.lineTo(rx, ry); break;
          case 10: path.moveTo(tx, ty); path.lineTo(rx, ry); path.moveTo(lx, ly); path.lineTo(bx, by); break;
        }
      }
    }
  }
  for (let L = 1; L <= f.levels; L++) {
    const major = L % 4 === 0;
    ctx.lineWidth = major ? 1.15 : 0.7;
    ctx.strokeStyle = `rgb(${rgb} / ${major ? 0.62 : 0.3})`;
    ctx.stroke(paths[L]);
  }
  // Highlight boosted peaks with a survey mark
  for (const p of f.peaks) {
    if (p.boost < 0.05) continue;
    ctx.strokeStyle = accent;
    ctx.globalAlpha = Math.min(1, p.boost * 3);
    ctx.lineWidth = 1.5;
    const x = p.x * w, y = p.y * h;
    ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.moveTo(x - 12, y); ctx.lineTo(x + 12, y); ctx.moveTo(x, y - 12); ctx.lineTo(x, y + 12); ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

let lastDraw = 0;
function frame(now = 0) {
  // 30 frames a second is plenty for a slow drift and halves the work
  if (now - lastDraw < 30) { requestAnimationFrame(frame); return; }
  lastDraw = now;
  let any = false;
  for (const f of fields) {
    f.bump += (f.bumpTarget - f.bump) * 0.135;
    let settling = Math.abs(f.bumpTarget - f.bump) > 0.002;
    for (const p of f.peaks) {
      p.boost += (p.target - p.boost) * 0.19;
      if (Math.abs(p.target - p.boost) > 0.002) settling = true;
    }
    if (f.visible && (!reduce || settling)) { draw(f); any = true; }
  }
  t += 0.012;
  running = any && !document.hidden;
  if (running) requestAnimationFrame(frame);
}

function kick() {
  if (!running && !document.hidden) { running = true; requestAnimationFrame(frame); }
}

export function setPeak(el: HTMLCanvasElement, index: number, on: boolean) {
  const f = fields.find((x) => x.el === el);
  if (!f || !f.peaks[index]) return;
  f.peaks[index].target = on ? 0.35 : 0;
  kick();
}

export function initContours() {
  readColors();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const f = fields.find((x) => x.el === e.target);
      if (f) f.visible = e.isIntersecting;
    }
    kick();
  });

  document.querySelectorAll<HTMLCanvasElement>("canvas[data-contour]").forEach((el) => {
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const kind = el.dataset.contour ?? "hero";
    const preset = presets[kind] ?? presets.hero;
    const raw: [number, number, number][] = el.dataset.peaks ? JSON.parse(el.dataset.peaks) : preset.peaks;
    const f: Field = {
      el, ctx, w: 0, h: 0, cell: 8, mx: 0.5, my: 0.5, bump: 0, bumpTarget: 0, visible: false,
      peaks: raw.map(([x, y, h]) => ({ x, y, h, boost: 0, target: 0 })),
      levels: kind === "impact" ? 14 : preset.levels,
      drift: kind === "impact" ? 0.4 : preset.drift,
    };
    size(f);
    fields.push(f);
    io.observe(el);
    draw(f);

    const host = el.parentElement ?? el;
    host.addEventListener("pointermove", (e) => {
      const r = el.getBoundingClientRect();
      f.mx = (e.clientX - r.left) / r.width;
      f.my = (e.clientY - r.top) / r.height;
      f.bumpTarget = 1;
      kick();
    });
    host.addEventListener("pointerleave", () => { f.bumpTarget = 0; kick(); });
  });

  let rt = 0;
  addEventListener("resize", () => {
    clearTimeout(rt);
    rt = window.setTimeout(() => { fields.forEach((f) => { size(f); draw(f); }); }, 120);
  });
  document.addEventListener("visibilitychange", kick);
  new MutationObserver(() => { readColors(); fields.forEach(draw); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { readColors(); fields.forEach(draw); });
  kick();
}
