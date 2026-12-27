// Writes the guideline and template boards. Run: node docs/design/brand/source/boards.mjs
import fs from "node:fs";
import { inner as loop, css as loopCss } from "./motion.mjs";
import { disc, J, lane, ring, SMALL, word } from "./shapes.mjs";
export const Y = "#f2b90f",
  K = "#1d1f1b",
  W = "#ffffff",
  P = "#f3f3ef",
  F = "#dcdcd4",
  M = "#4d5048";
const H = `font-family: 'Barlow Semi Condensed', Barlow, 'Segoe UI', sans-serif; font-weight: 600`;
const j = J(),
  js = J(SMALL),
  w = word();
const svg = (vb, wd, ht, inner, label = "", st = "") =>
  `<svg viewBox="${vb}" width="${wd}" height="${ht}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'} style="display: block; flex: none${st ? `; ${st}` : ""}">${inner}</svg>`;
const p = (d, c) => `<path d="${d}" fill="${c}"></path>`;
export const mark = (h, l = K, b = Y, st = "") =>
  svg(
    `0 0 ${j.w} ${j.h}`,
    +((h * j.w) / j.h).toFixed(1),
    h,
    p(j.line, l) + p(j.dot, b),
    "Jamlong mark",
    st,
  );
export const wm = (h, l = K, b = Y, st = "") => {
  const T = -2,
    B = 60;
  return svg(
    `0 ${T} ${w.w} ${B - T}`,
    +((h * w.w) / (B - T)).toFixed(1),
    h,
    p(w.line, l) + p(w.dot, b),
    "Jamlong",
    st,
  );
};
export const icon = (
  s,
  small = s <= 32,
  rx = 14,
  bg = Y,
  l = K,
  b = W,
  st = "",
) => {
  const q = small ? js : j;
  return svg(
    "0 0 64 64",
    s,
    s,
    `<rect width="64" height="64" rx="${rx}" fill="${bg}"></rect><g transform="translate(${(64 - q.w) / 2} ${(64 - q.h) / 2})">${p(q.line, l)}${p(q.dot, b)}</g>`,
    "Jamlong icon",
    st,
  );
};
// the route: a dot, right-angled turns, a loop on the inside of the last turn
export function route(pts, s, l = K, b = Y) {
  const n = pts.length,
    a = pts[0],
    a2 = pts[1],
    e = pts[n - 1],
    q = pts[n - 2],
    o = pts[n - 3];
  const u = (m, k) => {
    const L = Math.hypot(k[0] - m[0], k[1] - m[1]);
    return [(k[0] - m[0]) / L, (k[1] - m[1]) / L];
  };
  const d = u(a, a2),
    R = s * 1.5625,
    r = s * 0.5625,
    B = s * 0.875,
    g = s * 0.375;
  const start = [a[0] + d[0] * (B / 2 + g), a[1] + d[1] * (B / 2 + g)];
  const inn = u(q, o);
  const c = [e[0] + inn[0] * (R - s / 2), e[1] + inn[1] * (R - s / 2)];
  return (
    p(lane([start, ...pts.slice(1)], s) + ring(c[0], c[1], R, r), l) +
    p(disc(a[0], a[1], B / 2), b)
  );
}
const FONT =
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@500;600&amp;family=Barlow:wght@400;500;600&amp;family=IBM+Plex+Sans+Thai+Looped:wght@500&amp;display=swap">';
const DIR = new URL("../guideline/", import.meta.url);
const out = {};
const board = (file, title, page, wd, ht, bg, fg, body, css = "") => {
  out[file] = { title, page, w: wd, h: ht };
  fs.writeFileSync(
    new URL(`${file}.dc.html`, DIR),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
${FONT}
<style>
body{margin:0}
a{color:#1f5a94}a:hover{color:#163f69}
${css}</style>
</helmet>
<div style="position: relative; width: ${wd}px; height: ${ht}px; box-sizing: border-box; overflow: hidden; background: ${bg}; color: ${fg}; font-family: Barlow, 'Segoe UI', sans-serif; font-size: 18px; line-height: 1.45; font-variant-numeric: tabular-nums">
${body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${wd},"height":${ht}}}'>
class Component extends DCLogic {
renderVals() {
return {};
}
}
</script>
</body>
</html>
`,
  );
};
const head = (t, s, mw = 760, c = M) =>
  `<header style="padding: 56px 72px 0; display: flex; flex-direction: column; gap: 10px"><h1 style="margin: 0; ${H}; font-size: 52px; line-height: 1.05; letter-spacing: -0.01em">${t}</h1>${s ? `<p style="margin: 0; max-width: ${mw}px; font-size: 21px; line-height: 1.4; color: ${c}">${s}</p>` : ""}</header>`;
const h2 = (t) =>
  `<h2 style="margin: 0; ${H}; font-size: 24px; line-height: 1.2">${t}</h2>`;
const cap = (t, c = M) =>
  `<p style="margin: 0; font-size: 17px; line-height: 1.4; color: ${c}">${t}</p>`;
const grid = (wd, ht, u, c = "rgba(29,31,27,.07)") =>
  `<svg aria-hidden="true" width="${wd}" height="${ht}" style="position: absolute; inset: 0"><path d="${Array.from({ length: Math.floor(wd / u) }, (_, i) => `M${(i + 1) * u} 0V${ht}`).join("")}${Array.from({ length: Math.floor(ht / u) }, (_, i) => `M0 ${(i + 1) * u}H${wd}`).join("")}" stroke="${c}" fill="none"></path></svg>`;

/* ---------- Logo ---------- */
board(
  "Main",
  "App icon",
  "logo",
  1440,
  900,
  F,
  K,
  `${grid(1440, 900, 60)}
<div style="position: absolute; left: 96px; top: 190px">${icon(520, false)}</div>
<div style="position: absolute; left: 720px; top: 120px; width: 624px; display: flex; flex-direction: column; gap: 44px">
<div style="background: #c9cac1; border-radius: 10px; padding: 12px 12px 0; display: flex; align-items: flex-end; gap: 4px">
<div style="background: ${P}; border-radius: 8px 8px 0 0; height: 42px; padding: 0 16px; display: flex; align-items: center; gap: 10px; font-size: 14px">${icon(16)}<span>Order fulfilment</span></div>
<div style="height: 42px; padding: 0 16px; display: flex; align-items: center; gap: 10px; font-size: 14px; color: ${M}"><span style="width: 16px; height: 16px; border-radius: 4px; background: #a5a79c"></span><span>Another tab</span></div>
</div>
<div style="background: #2b4a57; border-radius: 10px; height: 250px; position: relative; overflow: hidden">
<div style="position: absolute; left: 40px; top: 36px; width: 96px; display: flex; flex-direction: column; align-items: center; gap: 8px; color: #fff; font-size: 14px">${icon(64)}<span>Jamlong</span></div>
<div style="position: absolute; left: 0; right: 0; bottom: 0; height: 56px; background: #14242b; display: flex; justify-content: center; align-items: center; gap: 18px"><span style="width: 32px; height: 32px; border-radius: 7px; background: #3a525c"></span><span style="width: 32px; height: 32px; border-radius: 16px; background: #3a525c"></span>${icon(32)}<span style="width: 32px; height: 32px; border-radius: 7px; background: #3a525c"></span></div>
</div>
<div style="display: flex; align-items: flex-end; justify-content: space-between">
${[128, 96, 64, 48, 32, 24, 16].map((s) => `<div style="display: flex; flex-direction: column; align-items: center; gap: 10px; font-size: 16px; color: ${M}">${icon(s)}<span>${s}</span></div>`).join("\n")}
</div>
</div>`,
);

const header = (dark) => {
  const bg = dark ? "#1c1e1b" : P,
    fg = dark ? "#ecede6" : K,
    mu = dark ? "#a8ab9f" : "#5a5d54",
    ln = dark ? "#3a3d36" : "#cfd0c8";
  return `<div style="background: ${bg}; color: ${fg}; font-size: 13px; line-height: 1.35; border-bottom: 1px solid ${ln}"><div style="height: 34px; display: flex; align-items: center; gap: 12px; padding: 0 12px">${wm(22, fg, Y, "margin-top: 3px")}<span style="font-weight: 500; color: ${mu}">Order fulfilment</span></div><div style="height: 32px; display: flex; align-items: center; gap: 20px; padding: 0 12px; font-weight: 500">${["File", "Edit", "View", "Insert", "Run", "Help"].map((x) => `<span>${x}</span>`).join("")}</div></div>`;
};
board(
  "Name",
  "Name",
  "logo",
  1440,
  900,
  P,
  K,
  `
<div style="height: 540px; display: flex; align-items: center; justify-content: center">${wm(300)}</div>
<div style="position: absolute; left: 0; top: 540px; width: 720px; height: 360px; background: ${K}; display: flex; align-items: center; justify-content: center">${wm(120, W)}</div>
<div style="position: absolute; left: 720px; top: 540px; width: 720px; height: 360px; background: ${F}; display: flex; flex-direction: column; justify-content: center; gap: 36px; box-sizing: border-box; padding: 0 0 0 72px">${header(false)}${header(true)}</div>`,
);

/* ---------- Guidelines ---------- */
// the floor, seen as the app shows it
const ux = [0.93, 0.21],
  uy = [-0.4, 0.64];
const pt = (x, y, z = 0) => [
  x * ux[0] + y * uy[0],
  x * ux[1] + y * uy[1] - z * 0.8,
];
const _pg = (a, c) =>
  `<path d="M${a
    .map((v) =>
      pt(...v)
        .map((n) => n.toFixed(2))
        .join(" "),
    )
    .join("L")}Z" fill="${c}"></path>`;
const th = Math.atan2(uy[0], ux[0]);
const puck = (x, y, r = 3.5, h = 3) => {
  const a = pt(x + r * Math.cos(th), y + r * Math.sin(th)),
    b = pt(x - r * Math.cos(th), y - r * Math.sin(th)),
    H = h * 0.8;
  const e = (z, c) =>
    `<g transform="translate(0 ${-z * 0.8}) matrix(${ux[0]} ${ux[1]} ${uy[0]} ${uy[1]} 0 0)"><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"></circle></g>`;
  const n = (v) => v.toFixed(2);
  return (
    e(0, "#c08f00") +
    `<path d="M${n(a[0])} ${n(a[1])}V${n(a[1] - H)}L${n(b[0])} ${n(b[1] - H)}V${n(b[1])}Z" fill="#c08f00"></path>` +
    e(h, Y)
  );
};
const floorGrid = (() => {
  let d = "";
  for (let i = -250; i <= 246; i += 8) {
    const a = pt(i, -250),
      b = pt(i, 250),
      c = pt(-250, i),
      e = pt(250, i);
    d += `M${a.map((n) => n.toFixed(1)).join(" ")}L${b.map((n) => n.toFixed(1)).join(" ")}M${c.map((n) => n.toFixed(1)).join(" ")}L${e.map((n) => n.toFixed(1)).join(" ")}`;
  }
  return `<path d="${d}" stroke="rgba(29,31,27,.09)" stroke-width=".14" fill="none"></path>`;
})();
const floorJ = `${floorGrid}<g transform="matrix(${ux[0]} ${ux[1]} ${uy[0]} ${uy[1]} 0 0)">${p(j.line, K)}</g>${puck(3.5, 4)}${puck(21, 4)}${puck(34, 17)}${puck(26, 41)}`;
board(
  "Cover",
  "Cover",
  "guide",
  1440,
  900,
  F,
  K,
  `
${svg("-38 -20 96 60", 1440, 900, floorJ, "The Jamlong J painted on a warehouse floor, with yellow discs carried along it", "position: absolute; inset: 0")}
<h1 style="position: absolute; left: 72px; bottom: 64px; margin: 0; ${H}; font-size: 72px; line-height: 1; letter-spacing: -0.015em">Brand<br>guidelines</h1>
<div style="position: absolute; left: 72px; top: 64px">${wm(64)}</div>`,
);

const linkArt = svg(
  "0 0 200 200",
  190,
  190,
  `<path d="M58 40H160V130a30 30 0 0 1 -30 30H72" fill="none" stroke="${K}" stroke-width="4"></path><circle cx="42" cy="40" r="15" fill="#f2b90f"></circle><circle cx="58" cy="160" r="14" fill="${P}" stroke="#1f5a94" stroke-width="5"></circle>`,
  "A link from an order to a node",
);
const read = (art, t, s) =>
  `<div style="display: flex; align-items: center; gap: 36px; height: 200px; border-top: 1px solid #b9bab0"><div style="width: 200px; height: 200px; display: flex; align-items: center; justify-content: center">${art}</div><div style="display: flex; flex-direction: column; gap: 6px; width: 330px">${h2(t)}${cap(s)}</div></div>`;
board(
  "Idea",
  "Idea",
  "guide",
  1440,
  900,
  P,
  K,
  `${head("One stroke, three readings", "", 760)}
<div style="position: absolute; left: 72px; top: 196px; width: 600px">
${read(`<span lang="th" style="font-family: 'IBM Plex Sans Thai Looped', 'Leelawadee UI', Thonburi, sans-serif; font-weight: 500; font-size: 200px; line-height: 200px">จ</span>`, "The Thai letter จ", "It begins จำลอง, “to simulate”. A Thai letter starts at its small loop.")}
${read(`<span style="font-family: Barlow, sans-serif; font-weight: 600; font-size: 190px; line-height: 200px">J</span>`, "The Latin letter J", "It begins Jamlong, and makes the same sound.")}
${read(linkArt, "A link in the app", "An order enters, follows its route and arrives at a node.")}
</div>
<div style="position: absolute; left: 760px; top: 0; width: 680px; height: 900px; background: ${Y}; display: flex; align-items: center; justify-content: center">${mark(540, K, W)}</div>`,
);

// construction drawing: 10 px per unit
const U = 11,
  cons = (() => {
    let d = "";
    for (let i = 0; i <= 38; i += 2) d += `M${i} -4V50`;
    for (let i = 0; i <= 46; i += 2) d += `M-4 ${i}H42`;
    const dim = (x1, y1, x2, y2, t, tx, ty, an = "middle") =>
      `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#1f5a94" stroke-width=".3"></path>${[
        [x1, y1],
        [x2, y2],
      ]
        .map(
          ([x, y]) =>
            `<circle cx="${x}" cy="${y}" r=".55" fill="#1f5a94"></circle>`,
        )
        .join(
          "",
        )}<text x="${tx}" y="${ty}" text-anchor="${an}" fill="#1f5a94" style="font: 600 2px Barlow, sans-serif">${t}</text>`;
    return svg(
      "-8 -8 58 62",
      58 * U,
      62 * U,
      `<path d="${d}" stroke="rgba(29,31,27,.13)" stroke-width=".1"></path>${p(j.line, K)}${p(j.dot, Y)}<circle cx="12.5" cy="33.5" r="12.5" fill="none" stroke="#1f5a94" stroke-width=".2" stroke-dasharray=".8 .8"></circle><circle cx="21" cy="29" r="17" fill="none" stroke="#1f5a94" stroke-width=".2" stroke-dasharray=".8 .8"></circle>${dim(0, -2.5, 7, -2.5, "7", 3.5, -3.8)}${dim(40.5, 0, 40.5, 8, "8", 42, 4.7, "start")}${dim(0, 49, 38, 49, "38", 19, 52.2)}${dim(-3, 0, -3, 46, "46", -4, 23.7, "end")}`,
      "Construction of the mark on a grid",
    );
  })();
const T = -2,
  clear = svg(
    `-14 ${T - 12} ${w.w + 28} ${62 + 24}`,
    520,
    +((520 * 86) / (w.w + 28)).toFixed(0),
    `<rect x="-9" y="${T - 9}" width="${w.w + 18}" height="80" fill="none" stroke="#1f5a94" stroke-width=".7" stroke-dasharray="3 2"></rect>${[
      [-4.5, 22],
      [w.w + 4.5, 22],
      [115, T - 4.5],
      [115, 64.5],
    ]
      .map(
        ([x, y]) =>
          `<circle cx="${x}" cy="${y}" r="4.5" fill="none" stroke="#1f5a94" stroke-width=".7"></circle>`,
      )
      .join("")}${p(w.line, K)}${p(w.dot, Y)}`,
    "Clear space around the name",
  );
board(
  "Construction",
  "Construction",
  "guide",
  1440,
  900,
  P,
  K,
  `${head("Construction", "")}
<div style="position: absolute; left: 44px; top: 160px">${cons}</div>
<div style="position: absolute; left: 800px; top: 176px; width: 568px; display: flex; flex-direction: column; gap: 40px">
<div style="display: flex; flex-direction: column; gap: 8px">${h2("Grid")}${cap("The line is 8 units thick. The dot is 7, so it fits on the line and in the 9-unit hole. Corners are square where the route turns, round where it slows into the loop.")}</div>
<div style="display: flex; flex-direction: column; gap: 14px">${h2("Clear space")}${clear}${cap("Keep the width of the hole free on every side, around the name and around the mark.")}</div>
<div style="display: flex; flex-direction: column; gap: 14px">${h2("Smallest size")}<div style="display: flex; align-items: center; gap: 28px">${icon(16)}${cap("Icon: 16 px. At 32 px and below, use the small cut.")}</div><div style="display: flex; align-items: center; gap: 28px">${wm(18)}${cap("Name: 18 px high.")}</div></div>
</div>`,
);

const field = (bg, art, t, c = M, bd = "") =>
  `<div style="display: flex; flex-direction: column; gap: 12px"><div style="height: 230px; background: ${bg}; display: flex; align-items: center; justify-content: center${bd}">${art}</div>${cap(t, c)}</div>`;
board(
  "Versions",
  "Versions",
  "guide",
  1440,
  900,
  P,
  K,
  `${head("Versions", "Choose by background. The dot is yellow, except on yellow, where it is white.")}
<div style="padding: 40px 72px 0; display: grid; grid-template-columns: repeat(3, 416px); gap: 34px 24px">
${field(W, wm(84), "On light: ink with a yellow dot")}
${field(K, wm(84, W), "On dark: white with a yellow dot")}
${field(Y, wm(84, K, W), "On yellow: ink with a white dot")}
${field(W, wm(84, "#000", "#000"), "One colour, black: stamps, engraving, plain print")}
${field("#1f7a76", wm(84, W, W), "One colour, white: on any other dark colour")}
${field(F, `<div style="display: flex; gap: 28px; align-items: center">${icon(112)}${mark(112)}</div>`, "Icon: always yellow. Bare J: same rules as the name")}
</div>`,
);

const no = (art, t, bg = W) =>
  `<div style="display: flex; flex-direction: column; gap: 12px"><div style="position: relative; height: 230px; background: ${bg}; display: flex; align-items: center; justify-content: center; overflow: hidden">${art}</div>${cap(t, K)}</div>`;
const noBox = svg(
  `0 -2 ${w.w} 62`,
  ((84 * w.w) / 62).toFixed(1),
  84,
  p(w.line, K),
  "Name without its dot",
);
board(
  "Misuse",
  "Misuse",
  "guide",
  1440,
  900,
  P,
  K,
  `${head("Please do not", "The logo works because it is always the same.")}
<div style="padding: 40px 72px 0; display: grid; grid-template-columns: repeat(3, 416px); gap: 34px 24px">
${no(wm(84, K, Y, "transform: scale(1.12, .62)"), "Stretch or squash it")}
${no(wm(84, "#1f5a94", "#b3261e"), "Change its colours")}
${no(noBox, "Leave out the dot: it is what moves")}
${no(wm(84, K, Y, "transform: rotate(-14deg)"), "Turn it. Only the painted floor lies at an angle")}
${no(`<span style="${H}; font-size: 72px">Jamlong</span>`, "Type the name in a font as a logo")}
${no(`<svg aria-hidden="true" width="416" height="230" style="position: absolute; inset: 0"><path d="${Array.from({ length: 22 }, (_, i) => `M${i * 30 - 200} 230L${i * 30 + 30} 0`).join("")}" stroke="#4d5048" stroke-width="11"></path></svg>${wm(84, K, Y, "position: relative")}`, "Put it on a busy background", "#8d9085")}
</div>`,
);

const lum = (h) => {
  const c = [1, 3, 5]
    .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const con = (a, b) => {
  const x = lum(a),
    y = lum(b);
  return ((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(1);
};
const sw = (c, n, u, fg, wd) =>
  `<div style="width: ${wd}px; background: ${c}; color: ${fg}; box-sizing: border-box; padding: 22px 24px; display: flex; flex-direction: column; justify-content: space-between"><div><h2 style="margin: 0; ${H}; font-size: 26px; line-height: 1.15">${n}</h2><p style="margin: 4px 0 0; font-size: 17px">${c}</p></div><p style="margin: 0; font-size: 17px; line-height: 1.35">${u}</p></div>`;
const shape = {
  rect: "M4 18H60V46H4Z",
  diamond: "M32 4L60 32L32 60L4 32Z",
  hexagon: "M18 8H46L60 32L46 56H18L4 32Z",
  round: "M4 32A28 28 0 1 1 60 32A28 28 0 1 1 4 32Z",
  tag: "M4 12H44L60 32L44 52H4Z",
  house: "M4 26L32 6L60 26V56H4Z",
};
const small = (c, t, _u) =>
  `<div style="display: flex; align-items: center; gap: 12px; width: 236px"><span style="width: 40px; height: 40px; flex: none; background: ${c}"></span><span style="font-size: 17px; line-height: 1.3"><strong style="font-weight: 600">${t}</strong><br>${c}</span></div>`;
board(
  "Colour",
  "Colour",
  "guide",
  1440,
  900,
  P,
  K,
  `${head("Colour", "A calm floor with one bright marking. Yellow means “go here”: Run, the selected thing, the dot.")}
<div style="margin: 34px 72px 0; height: 270px; display: flex">
${sw(Y, "Safety yellow", `The accent. Ink on it: ${con(K, Y)}:1. Never as text on light: ${con(Y, P)}:1`, K, 476)}
${sw(K, "Ink", `Text and lines. On Panel: ${con(K, P)}:1`, W, 300)}
${sw("#dcdcd4", "Floor", "The ground of the model", K, 220)}
<div style="display: flex; box-shadow: inset 0 0 0 1px #cfd0c8">${sw("#f3f3ef", "Panel", "Panels and pages", K, 180)}</div>
${sw(W, "White", "Fields", K, 120)}
</div>
<div style="margin: 32px 72px 0; display: flex; flex-direction: column; gap: 16px">${h2("Meaning: the same on the floor, in charts and in text")}
<div style="display: flex; gap: 20px">${small("#1f5a94", "Coming in")}${small("#2c6b3b", "Going out")}${small("#4d5048", "Work")}${small("#8a5a00", "Warning")}${small("#b3261e", "Error")}</div></div>
<div style="margin: 32px 72px 0; display: flex; flex-direction: column; gap: 14px">${h2("Object groups: shape first, colour second")}
<div style="display: flex; gap: 24px">${[
    ["Flow", "#3f474c", "rect"],
    ["Routing", "#7d4a78", "diamond"],
    ["Grouping", "#1f7a76", "hexagon"],
    ["Resources", "#a9572b", "round"],
    ["Timing and limits", "#4b5a9c", "tag"],
    ["Storage", "#666c2c", "house"],
  ]
    .map(
      ([n, c, s]) =>
        `<div style="width: 196px; display: flex; align-items: center; gap: 12px">${svg("0 0 64 64", 52, 52, p(shape[s], c))}<span style="font-size: 17px; line-height: 1.3"><strong style="font-weight: 600">${n}</strong><br>${c}</span></div>`,
    )
    .join("")}</div></div>`,
);

board(
  "Type",
  "Type",
  "guide",
  1440,
  900,
  P,
  K,
  `${head("Type", "")}
<div style="position: absolute; left: 72px; top: 170px; width: 800px; display: flex; flex-direction: column; gap: 40px">
<div style="display: flex; flex-direction: column; gap: 10px"><p style="margin: 0; ${H}; font-size: 104px; line-height: .98; letter-spacing: -0.02em">See where<br>orders wait</p>${cap("Barlow Semi Condensed 600. Headings and object names, in sentence case.")}</div>
<div style="display: flex; flex-direction: column; gap: 10px"><p style="margin: 0; font-size: 28px; line-height: 1.4; max-width: 720px">Picking is blocked, because its OUT area is full. Add a worker at packing, then run the day again.</p>${cap("Barlow 400, 500 and 600. Everything else, 13 px in the app and 16 px or more elsewhere.")}</div>
<div style="display: flex; flex-direction: column; gap: 10px"><p lang="th" style="margin: 0; font-family: 'IBM Plex Sans Thai Looped', 'Leelawadee UI', Thonburi, sans-serif; font-weight: 500; font-size: 40px; line-height: 1.5">จำลองคลังสินค้าของคุณ</p>${cap("IBM Plex Sans Thai Looped 500. Thai keeps its loops, as the logo does.")}</div>
</div>
<div style="position: absolute; left: 940px; top: 0; width: 500px; height: 900px; box-sizing: border-box; background: ${K}; color: ${W}; padding: 176px 56px 0; display: flex; flex-direction: column; gap: 44px">
<div style="display: flex; flex-direction: column; gap: 10px"><p style="margin: 0; font-weight: 600; font-size: 60px; line-height: 1">11:34:06.241</p>${cap("Numbers have equal widths, so a running clock stands still.", "#c6c8bd")}</div>
<div style="display: flex; flex-direction: column; gap: 10px"><p style="margin: 0; font: 22px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">jamlong run model.json</p>${cap("The system’s monospace for commands and scripts.", "#c6c8bd")}</div>
<div style="display: flex; flex-direction: column; gap: 10px">${h2("Not decided yet")}${cap("Both font families use the SIL Open Font License, which is not on the project’s allowed list. Until that is agreed, the app falls back to the system font.", "#c6c8bd")}</div>
</div>`,
);

board(
  "Route",
  "Route",
  "guide",
  1440,
  900,
  K,
  W,
  `<svg aria-hidden="true" viewBox="0 0 1440 900" width="1440" height="900" style="position: absolute; inset: 0">${route(
    [
      [640, 112],
      [1300, 112, 0],
      [1300, 600, 90],
      [1010, 600],
    ],
    56,
    Y,
    W,
  )}</svg>
${head("The route", "The J, unrolled. Use it to lead the eye across a cover, a slide or a banner.", 480, "#c6c8bd")}
<ol style="position: absolute; left: 72px; bottom: 64px; margin: 0; padding: 0; list-style: none; width: 1296px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 28px; font-size: 19px; line-height: 1.4">
${[
  [
    "Start with the dot",
    "A little narrower than the line, so the line can carry it.",
  ],
  ["Turn at right angles", "Square corners, like floor tape."],
  ["End in the loop", "On the inside of the last turn, which is round."],
  ["Draw one", "One route in a layout, never crossing text or itself."],
]
  .map(
    ([a, b]) =>
      `<li style="border-top: 2px solid ${W}; padding-top: 14px"><strong style="${H}; font-size: 23px">${a}</strong><br><span style="color: #c6c8bd">${b}</span></li>`,
  )
  .join("\n")}
</ol>`,
);

const HOLE = [12.5, 33.5];
const still = (x, y, k = 1, ex = "") =>
  svg(
    "-3 -3 44 52",
    165,
    195,
    p(j.line, K) + (k ? p(disc(x, y, 3.5 * k), Y) : "") + ex,
  );
const burst = `<path d="${Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4,
    c = Math.cos(a),
    q = Math.sin(a);
  return `M${(12.5 + c * 2.4).toFixed(2)} ${(33.5 + q * 2.4).toFixed(2)}L${(12.5 + c * 3.7).toFixed(2)} ${(33.5 + q * 3.7).toFixed(2)}`;
}).join("")}" stroke="${Y}" stroke-width="1" stroke-linecap="round"></path>`;
const frame = (art, _n, t, s) =>
  `<div style="display: flex; flex-direction: column; gap: 8px"><div style="height: 224px; background: ${P}; display: flex; align-items: center; justify-content: center">${art}</div><h2 style="margin: 4px 0 0; ${H}; font-size: 22px; line-height: 1.2">${t}</h2>${cap(s)}</div>`;
board(
  "Motion",
  "Motion",
  "guide",
  1440,
  900,
  F,
  K,
  `<div style="position: absolute; left: 0; top: 0; width: 600px; height: 900px; background: ${K}; color: ${W}">${head("Motion", "The line is a conveyor belt. It carries the dot at an even speed, as it carries orders in a model.", 440, "#c6c8bd")}
<div style="position: absolute; left: 118px; top: 268px">${svg("-3 -3 44 52", 364, 430, loop(W, Y, "rgba(29,31,27,.2)"), "The dot carried along the J and into its hole")}</div>
<p style="position: absolute; left: 72px; bottom: 44px; margin: 0; width: 456px; font-size: 17px; line-height: 1.4; color: #c6c8bd">One loop takes 3.6 seconds. Play it once when the app opens, and repeat it while something loads. With “reduce motion” on, show the still logo.</p></div>
<div style="position: absolute; left: 648px; top: 64px; width: 744px; display: grid; grid-template-columns: repeat(3, 232px); gap: 36px 24px">
${frame(still(3.5, 4), 1, "1. Created", "It grows from nothing, with a small bounce.")}
${frame(still(24, 4), 2, "2. Carried", "The belt and the dot move together.")}
${frame(still(30.19, 38.19), 3, "3. Round the bend", "It stays centred on the line.")}
${frame(still(4, 33.5), 4, "4. Round the loop", "Same speed, no slowing down.")}
${frame(still(...HOLE), 5, "5. Into the hole", "It leaves the line and drops in.")}
${frame(still(0, 0, 0, burst), 6, "6. Gone", "It shrinks and pops. Then a new dot is created.")}
</div>`,
  loopCss,
);

const row = (a, b) =>
  `<div style="display: grid; grid-template-columns: 250px 1fr; gap: 20px; padding: 13px 0; border-top: 1px solid #cfd0c8; font-size: 19px"><span style="font-weight: 600">${a}</span><span style="color: ${M}">${b}</span></div>`;
board(
  "Words",
  "Words",
  "guide",
  1440,
  900,
  P,
  K,
  `${head("Words", "")}
<div style="position: absolute; left: 72px; top: 164px; width: 600px; display: flex; flex-direction: column; gap: 14px">${h2("The name")}
<div>${row("Jamlong", "In text. Capital J, the rest small")}${row('<code style="font: 500 18px ui-monospace, Menlo, Consolas, monospace">jamlong</code>', "Commands, packages and web addresses")}${row("jamlong.app", "The website")}${row("<span lang=\"th\" style=\"font-family: 'IBM Plex Sans Thai Looped', 'Leelawadee UI', Thonburi, sans-serif; font-weight: 500\">จำลอง</span>", "Where the name comes from. Not a second logo")}${row("<s>JAMLONG, JamLong</s>", "Never")}</div>
<div style="height: 14px"></div>${h2("Words on screen")}
<div>${row("Object", "A step on the floor. Not “block”")}${row("Link", "The line between two objects. Not “connector”")}${row("Node", "Where a link starts or ends")}${row("Run", "One simulated period. Not a “forecast”")}</div></div>
<div style="position: absolute; left: 760px; top: 0; width: 680px; height: 900px; box-sizing: border-box; background: ${Y}; padding: 164px 72px 0; display: flex; flex-direction: column; gap: 34px">
${h2("How we sound: a colleague on the floor")}
${[
  [
    "Say what happened, then what to do.",
    "Picking is blocked, because its OUT area is full.",
    "Downstream capacity constraint violated.",
  ],
  [
    "Be honest about what a run is.",
    "One simulated run, not a forecast.",
    "Predict your warehouse with AI-like precision.",
  ],
  [
    "Use the everyday word.",
    "Orders wait 13 minutes on average.",
    "Mean queue sojourn time: 13 min.",
  ],
]
  .map(
    ([a, b, c]) =>
      `<div style="display: flex; flex-direction: column; gap: 6px"><p style="margin: 0; font-size: 18px">${a}</p><p style="margin: 0; ${H}; font-size: 30px; line-height: 1.2; text-wrap: balance">${b}</p><p style="margin: 0; font-size: 18px; text-decoration: line-through">${c}</p></div>`,
  )
  .join("\n")}
</div>`,
);

/* ---------- Templates ---------- */
board(
  "ShareDark",
  "Share image, dark",
  "tpl",
  1200,
  630,
  K,
  W,
  `<svg aria-hidden="true" viewBox="0 0 1200 630" width="1200" height="630" style="position: absolute; inset: 0">${route(
    [
      [760, 96],
      [1104, 96, 0],
      [1104, 520, 80],
      [900, 520],
    ],
    48,
    W,
    Y,
  )}</svg>
<div style="position: absolute; left: 64px; top: 60px">${wm(56, W)}</div>
<div style="position: absolute; left: 64px; bottom: 60px; width: 660px; display: flex; flex-direction: column; gap: 18px"><h1 style="margin: 0; ${H}; font-size: 76px; line-height: 1.02; letter-spacing: -0.015em">[Title in five words or fewer]</h1><p style="margin: 0; font-size: 26px; line-height: 1.35; color: #c6c8bd">[One sentence that says what the reader gets]</p></div>`,
);
board(
  "ShareYellow",
  "Release image",
  "tpl",
  1200,
  630,
  Y,
  K,
  `<svg aria-hidden="true" viewBox="0 0 1200 630" width="1200" height="630" style="position: absolute; inset: 0">${route(
    [
      [720, 110],
      [1090, 110, 0],
      [1090, 560, 96],
      [870, 560],
    ],
    64,
    K,
    W,
  )}</svg>
<div style="position: absolute; left: 64px; top: 60px">${wm(56, K, W)}</div>
<div style="position: absolute; left: 64px; bottom: 60px; width: 640px; display: flex; flex-direction: column; gap: 30px"><h1 style="margin: 0; ${H}; font-size: 150px; line-height: .9; letter-spacing: -0.03em">[0.0]</h1><p style="margin: 0; font-size: 28px; line-height: 1.35; font-weight: 500">[The one change people will notice]</p></div>`,
);
board(
  "Banner",
  "Project page banner",
  "tpl",
  1280,
  320,
  F,
  K,
  `${svg("0 0 128 32", 1280, 320, `<g transform="translate(98 6.6) scale(.46)">${floorGrid}<g transform="matrix(${ux[0]} ${ux[1]} ${uy[0]} ${uy[1]} 0 0)">${p(j.line, K)}</g>${puck(3.5, 4)}${puck(21, 4)}${puck(34, 17)}${puck(26, 41)}</g>`, "", "position: absolute; inset: 0")}
<div style="position: absolute; left: 64px; top: 72px; display: flex; flex-direction: column; gap: 26px">${wm(104)}<p style="margin: 0; font-size: 25px; font-weight: 500">[What Jamlong is, in one line]</p></div>`,
);
board(
  "SlideTitle",
  "Slide, title",
  "tpl",
  1920,
  1080,
  P,
  K,
  `<svg aria-hidden="true" viewBox="0 0 1920 1080" width="1920" height="1080" style="position: absolute; inset: 0">${route(
    [
      [1240, 170],
      [1760, 170, 0],
      [1760, 890, 130],
      [1440, 890],
    ],
    80,
  )}</svg>
<div style="position: absolute; left: 112px; top: 100px">${wm(84)}</div>
<div style="position: absolute; left: 112px; bottom: 112px; width: 1080px; display: flex; flex-direction: column; gap: 28px"><h1 style="margin: 0; ${H}; font-size: 128px; line-height: 1; letter-spacing: -0.02em">[Title of the talk]</h1><p style="margin: 0; font-size: 38px; line-height: 1.35; color: ${M}">[Speaker, event, date]</p></div>`,
);
board(
  "SlideContent",
  "Slide, content",
  "tpl",
  1920,
  1080,
  P,
  K,
  `<h1 style="position: absolute; left: 112px; top: 96px; margin: 0; width: 1500px; ${H}; font-size: 72px; line-height: 1.08; letter-spacing: -0.015em">[Say the finding as a sentence]</h1>
<div data-picture-slot="contain" style="position: absolute; left: 112px; top: 288px; width: 1080px; height: 640px; background: ${F}; display: flex; align-items: center; justify-content: center; font-size: 28px; color: ${M}">Screenshot or chart</div>
<ul style="position: absolute; left: 1264px; top: 288px; width: 544px; margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 36px; font-size: 34px; line-height: 1.35">${["[What you see]", "[Why it happens]", "[What to try next]"].map((t) => `<li style="display: flex; gap: 22px"><span aria-hidden="true" style="width: 20px; height: 20px; border-radius: 50%; flex: none; margin-top: 13px; background: ${Y}"></span><span>${t}</span></li>`).join("")}</ul>
<div style="position: absolute; right: 112px; bottom: 64px">${wm(44)}</div>`,
);
board(
  "Lesson",
  "Lesson cover",
  "tpl",
  1200,
  630,
  F,
  K,
  `${grid(1200, 630, 42)}
<div data-picture-slot style="position: absolute; left: 600px; top: 0; width: 600px; height: 630px; background: #c9cac1; display: flex; align-items: center; justify-content: center; font-size: 22px; color: ${K}">Picture of the model</div>
<div style="position: absolute; left: 0; top: 0; width: 600px; height: 630px; box-sizing: border-box; padding: 60px 56px; background: ${P}; display: flex; flex-direction: column; justify-content: space-between">${wm(48)}<div style="display: flex; flex-direction: column; gap: 16px"><p style="margin: 0; align-self: flex-start; background: ${Y}; padding: 4px 12px; ${H}; font-size: 24px">Lesson [number]</p><h1 style="margin: 0; ${H}; font-size: 68px; line-height: 1.02; letter-spacing: -0.015em">[A question the lesson answers]</h1></div></div>`,
);

// index
const pages = [
  { id: "logo", name: "Logo" },
  { id: "guide", name: "Guidelines" },
  { id: "tpl", name: "Templates" },
];
const boards = {};
const cols = { logo: 2, guide: 3, tpl: 2 };
for (const pg of pages) {
  let x = 0,
    y = 0,
    i = 0,
    rh = 0;
  for (const f in out)
    if (out[f].page === pg.id) {
      const o = out[f];
      if (i && i % cols[pg.id] === 0) {
        x = 0;
        y += rh + 120;
        rh = 0;
      }
      boards[`${f}.dc.html`] = {
        x,
        y,
        w: o.w,
        h: o.h,
        title: o.title,
        page: pg.id,
      };
      x += o.w + 80;
      rh = Math.max(rh, o.h);
      i++;
    }
}
fs.writeFileSync(
  new URL("canvas.json", DIR),
  JSON.stringify(
    {
      v: 3,
      createdOnFiles: { v: 1, at: "2026-12-27T17:00:49Z" },
      title: "Jamlong brand",
      launch: { view: "canvas", page: "logo" },
      pages,
      boards,
      order: Object.keys(boards),
      notes: {},
      designSystems: [],
    },
    null,
    1,
  ),
);
{
  const f = new URL("canvas.json", DIR),
    c = JSON.parse(fs.readFileSync(f));
  for (const [k, x, y] of [
    ["ShareDark", 0, 0],
    ["ShareYellow", 1280, 0],
    ["Lesson", 2560, 0],
    ["SlideTitle", 0, 750],
    ["SlideContent", 2000, 750],
    ["Banner", 0, 1950],
  ])
    Object.assign(c.boards[`${k}.dc.html`], { x, y });
  c.boards["Motion.dc.html"].is_interactive = true;
  fs.writeFileSync(f, JSON.stringify(c, null, 1));
}
