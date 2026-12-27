// Draws the pictures of the README into docs/design/brand/readme. Run: node docs/design/brand/source/readme.mjs
// The banner is the "Project page banner" of the guideline, with orders that ride along the painted J.
import fs from "node:fs";
import { TRAVEL } from "./motion.mjs";
import { J, word } from "./shapes.mjs";

const out = new URL("../readme/", import.meta.url);
fs.mkdirSync(out, { recursive: true });
const n1 = (v) => +v.toFixed(1),
  n2 = (v) => +v.toFixed(2);

// Lines and arcs of a path, as points at an even distance.
function walk(d, step) {
  const pts = [];
  let x = 0,
    y = 0;
  const add = (px, py) => {
    const q = pts.at(-1);
    pts.push([px, py, q ? q[2] + Math.hypot(px - q[0], py - q[1]) : 0]);
    x = px;
    y = py;
  };
  for (const [, c, a] of d.matchAll(/([MHVLA])([^MHVLA]*)/g)) {
    const v = a.trim().split(/[ ,]+/).map(Number);
    if (c === "M") add(v[0], v[1]);
    else if (c === "A") {
      const [r, , , big, sweep, ex, ey] = v,
        dx = (x - ex) / 2,
        dy = (y - ey) / 2,
        k =
          (big === sweep ? -1 : 1) *
          Math.sqrt(Math.max(0, (r * r) / (dx * dx + dy * dy) - 1)),
        cx = k * dy + (x + ex) / 2,
        cy = -k * dx + (y + ey) / 2,
        from = Math.atan2(y - cy, x - cx);
      let turn = Math.atan2(ey - cy, ex - cx) - from;
      if (sweep && turn <= 0) turn += 2 * Math.PI;
      if (!sweep && turn >= 0) turn -= 2 * Math.PI;
      const m = Math.ceil(Math.abs(turn * r) / 0.25);
      for (let i = 1; i <= m; i++)
        add(
          cx + r * Math.cos(from + (turn * i) / m),
          cy + r * Math.sin(from + (turn * i) / m),
        );
    } else {
      const ex = c === "V" ? x : v[0],
        ey = c === "V" ? v[0] : c === "H" ? y : v[1],
        [sx, sy] = [x, y],
        m = Math.ceil(Math.hypot(ex - x, ey - y) / 0.25);
      for (let i = 1; i <= m; i++)
        add(sx + ((ex - sx) * i) / m, sy + ((ey - sy) * i) / m);
    }
  }
  const len = pts.at(-1)[2],
    count = Math.round(len / step);
  return Array.from(
    { length: count + 1 },
    (_, i) => pts.find((q) => q[2] >= (len * i) / count - 1e-6) ?? pts.at(-1),
  );
}

const WIDE = 1280,
  HIGH = 320,
  ux = [0.93, 0.21],
  uy = [-0.4, 0.64],
  S = 6,
  AT = [985, 58],
  RIDERS = 5,
  LOOP = 9; // seconds for one order, from the dot to the hole
const floor = (x, y) => [
  AT[0] + S * (x * ux[0] + y * uy[0]),
  AT[1] + S * (x * ux[1] + y * uy[1]),
];
const stops = walk(TRAVEL, 2).map(([x, y]) => floor(x, y));

// A round order: a short cylinder that stands on the floor.
const A = (ux[0] ** 2 + uy[0] ** 2 + ux[1] ** 2 + uy[1] ** 2) / 2,
  B = Math.hypot(
    (ux[0] ** 2 + uy[0] ** 2 - ux[1] ** 2 - uy[1] ** 2) / 2,
    ux[0] * ux[1] + uy[0] * uy[1],
  ),
  rx = 3.5 * S * Math.sqrt(A + B),
  ry = 3.5 * S * Math.sqrt(A - B),
  tall = 3 * S;
const order = `<g id="o"><path d="M${n1(-rx)} ${n1(-tall)}V0A${n1(rx)} ${n1(ry)} 0 0 0 ${n1(rx)} 0V${n1(-tall)}Z" fill="#bd8f0a"/><ellipse cy="${n1(-tall)}" rx="${n1(rx)}" ry="${n1(ry)}" fill="#f2b90f"/></g>`;

function banner(name, ground, tape, ink, line) {
  const w = word(),
    j = J(),
    k = 1.86,
    grid = [];
  for (let i = -48; i <= 48; i++) {
    const a = floor(i * 10, -900),
      b = floor(i * 10, 900),
      c = floor(-900, i * 10),
      d = floor(900, i * 10);
    grid.push(
      `M${n1(a[0])} ${n1(a[1])}L${n1(b[0])} ${n1(b[1])}M${n1(c[0])} ${n1(c[1])}L${n1(d[0])} ${n1(d[1])}`,
    );
  }
  const last = stops.length - 1,
    ride = stops
      .map(
        ([x, y], i) =>
          `${n2(3 + (91 * i) / last)}%{transform:translate(${n1(x)}px,${n1(y)}px)}`,
      )
      .join(""),
    start = `transform:translate(${n1(stops[0][0])}px,${n1(stops[0][1])}px)`,
    end = `transform:translate(${n1(stops[last][0])}px,${n1(stops[last][1])}px)`;
  // Without motion, each order stands still where it would be at the start of the loop.
  const riders = Array.from({ length: RIDERS }, (_, i) => {
    const q =
      stops[
        Math.min(
          last,
          Math.max(0, Math.round(((i / RIDERS - 0.03) / 0.91) * last)),
        )
      ];
    return `<g class="r" style="animation-delay:${n2(-(i * LOOP) / RIDERS)}s;transform:translate(${n1(q[0])}px,${n1(q[1])}px)"><g class="z" style="animation-delay:${n2(-(i * LOOP) / RIDERS)}s"><use href="#o"/></g></g>`;
  }).join("");
  fs.writeFileSync(
    new URL(`banner-${name}.svg`, out),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDE} ${HIGH}" role="img" aria-label="Jamlong">
<style>
@media (prefers-reduced-motion:no-preference){.r{animation:ride ${LOOP}s linear infinite}.z{animation:size ${LOOP}s ease-in-out infinite}}
@keyframes ride{0%{${start}}${ride}100%{${end}}}
@keyframes size{0%{transform:scale(0)}2%{transform:scale(1.15)}3.5%,93%{transform:scale(1)}97%,100%{transform:scale(0)}}
</style>
<defs><clipPath id="c"><rect width="${WIDE}" height="${HIGH}" rx="14"/></clipPath>${order}</defs>
<g clip-path="url(#c)"><rect width="${WIDE}" height="${HIGH}" fill="${ground}"/>
<path d="${grid.join("")}" stroke="${line}" fill="none"/>
<path transform="matrix(${[ux[0] * S, ux[1] * S, uy[0] * S, uy[1] * S, ...AT].map(n2).join(" ")})" d="${j.line}" fill="${tape}"/>
${riders}
<g transform="translate(72 ${n1(HIGH / 2 - 23 * k)}) scale(${k})"><path d="${w.line}" fill="${ink}"/><path d="${w.dot}" fill="#f2b90f"/></g></g>
</svg>
`,
  );
}
banner("light", "#dcdcd4", "#1d1f1b", "#1d1f1b", "rgba(29,31,27,.09)");
banner("dark", "#2b2e29", "#f3f3ef", "#ffffff", "rgba(255,255,255,.07)");

// The tiles are the default models of the app, drawn by the prototype's own code.
const src = fs.readFileSync(
    new URL("../../prototype/source/models.js", import.meta.url),
    "utf8",
  ),
  { standard } = new Function(`${src};return {standard}`)();
function tile(file, kind) {
  let m = [1, 0, 0, 1, 0, 0],
    d = "",
    body = "";
  const stack = [],
    box = [1e9, 1e9, -1e9, -1e9];
  const at = (x, y) => {
    const q = [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    box[0] = Math.min(box[0], q[0]);
    box[1] = Math.min(box[1], q[1]);
    box[2] = Math.max(box[2], q[0]);
    box[3] = Math.max(box[3], q[1]);
    return `${n1(q[0])} ${n1(q[1])}`;
  };
  const scale = () => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  const g = {
    save() {
      stack.push([m, { ...g }]);
    },
    restore() {
      const [a, s] = stack.pop();
      m = a;
      Object.assign(g, s);
    },
    transform(a, b, c, e, x, y) {
      m = [
        m[0] * a + m[2] * b,
        m[1] * a + m[3] * b,
        m[0] * c + m[2] * e,
        m[1] * c + m[3] * e,
        m[0] * x + m[2] * y + m[4],
        m[1] * x + m[3] * y + m[5],
      ];
    },
    beginPath() {
      d = "";
    },
    moveTo(x, y) {
      d += `M${at(x, y)}`;
    },
    lineTo(x, y) {
      d += `L${at(x, y)}`;
    },
    closePath() {
      d += "Z";
    },
    arc(x, y, r, a, b) {
      const e = Math.min(b, a + 2 * Math.PI),
        c = Math.max(12, Math.ceil((e - a) * 6));
      for (let i = 0; i <= c; i++) {
        const t = a + ((e - a) * i) / c;
        d += `${i || d ? "L" : "M"}${at(x + r * Math.cos(t), y + r * Math.sin(t))}`;
      }
    },
    fill() {
      body += `<path d="${d}" fill="${g.fillStyle}"/>`;
    },
    stroke() {
      body += `<path d="${d}" fill="none" stroke="${g.strokeStyle}" stroke-width="${n1(g.lineWidth * scale())}" stroke-linecap="round" stroke-linejoin="round"/>`;
    },
    rect(x, y, w, h) {
      d = `M${at(x, y)}L${at(x + w, y)}L${at(x + w, y + h)}L${at(x, y + h)}Z`;
    },
    fillRect(...q) {
      g.rect(...q);
      g.fill();
    },
    strokeRect(...q) {
      g.rect(...q);
      g.stroke();
    },
  };
  const turn = (14 * Math.PI) / 180,
    cam = { k: 24, c: Math.cos(turn), s: Math.sin(turn), p: 0.72, q: 0.69 };
  cam.to = (x, y, z = 0) => ({
    x: cam.k * (cam.c * x - cam.s * y),
    y: cam.k * ((cam.s * x + cam.c * y) * cam.p - z * cam.q),
  });
  standard(g, cam, kind, 0, 0, true);
  const w = 112,
    h = 80,
    cx = box[0] - 1,
    cy = (box[1] + box[3]) / 2 - h / 2;
  fs.writeFileSync(
    new URL(`${file}.svg`, out),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n1(cx)} ${n1(cy)} ${w} ${h}" role="img" aria-label="${kind} object">${body}</svg>\n`,
  );
}
for (const [file, kind] of [
  ["methods", "combine"],
  ["logic", "select"],
  ["floor", "storage"],
  ["same", "service"],
  ["runs", "measureStart"],
  ["offline", "split"],
])
  tile(file, kind);

// Badges of our own, so the README does not depend on a badge service.
function badge(file, label, value, colour, ink = "#ffffff") {
  const a = Math.round(label.length * 6.4 + 12),
    b = Math.round(value.length * 6.4 + 12),
    text = (t, x, w, c) =>
      `<text x="${x + 6}" y="14" textLength="${w - 12}" lengthAdjust="spacingAndGlyphs" fill="${c}">${t}</text>`;
  fs.writeFileSync(
    new URL(`badge-${file}.svg`, out),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${a + b}" height="20" viewBox="0 0 ${a + b} 20" role="img" aria-label="${label}: ${value}"><clipPath id="r"><rect width="${a + b}" height="20" rx="3"/></clipPath><g clip-path="url(#r)"><rect width="${a}" height="20" fill="#4d5048"/><rect x="${a}" width="${b}" height="20" fill="${colour}"/></g><g font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">${text(label, 0, a, "#ffffff")}${text(value, a, b, ink)}</g></svg>\n`,
  );
}
badge("licence", "licence", "AGPL-3.0", "#1f5a94");
badge("status", "status", "early development", "#f2b90f", "#1d1f1b");
badge("engine", "engine", "Rust + WebAssembly", "#2c6b3b");
