// Writes the logo files into docs/design/brand. Run: node docs/design/brand/source/files.mjs
import fs from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { css, inner } from "./motion.mjs";
import { J, SMALL, word } from "./shapes.mjs";

const { chromium } = createRequire(
  new URL("../../../../apps/studio/package.json", import.meta.url),
)("@playwright/test");
const Y = "#f2b90f",
  K = "#1d1f1b",
  W = "#ffffff",
  o = fileURLToPath(new URL("..", import.meta.url));
const j = J(),
  q = J(SMALL),
  w = word();
const S = (vb, t, b) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="${t}">${b}</svg>\n`;
const two = (m, l, b) =>
  `<path fill="${l}" d="${m.line}"/><path fill="${b}" d="${m.dot}"/>`;
const icon = (m, rx, k = 1) =>
  S(
    "0 0 64 64",
    "Jamlong",
    `<rect width="64" height="64"${rx ? ` rx="${rx}"` : ""} fill="${Y}"/><g transform="translate(${32 - (m.w * k) / 2} ${32 - (m.h * k) / 2})${k !== 1 ? ` scale(${k})` : ""}">${two(m, K, W)}</g>`,
  );
const F = {
  "icon.svg": icon(j, 14),
  "icon-small.svg": icon(q, 14),
  "icon-full-bleed.svg": icon(j, 0, 0.84),
};
for (const [n, l, b] of [
  ["on-light", K, Y],
  ["on-dark", W, Y],
  ["on-yellow", K, W],
  ["black", "#000000", "#000000"],
  ["white", W, W],
]) {
  F[`name-${n}.svg`] = S(`0 -2 ${w.w} 62`, "Jamlong", two(w, l, b));
  F[`mark-${n}.svg`] = S(`0 0 ${j.w} ${j.h}`, "Jamlong", two(j, l, b));
}
for (const [n, l, b, t] of [
  ["on-light", K, Y, "rgba(255,255,255,.2)"],
  ["on-dark", W, Y, "rgba(29,31,27,.2)"],
  ["on-yellow", K, W, "rgba(255,255,255,.2)"],
])
  F[`mark-moving-${n}.svg`] = S(
    `-3 -3 44 52`,
    "Jamlong",
    `<style>${css}</style>${inner(l, b, t)}`,
  );
for (const f in F) fs.writeFileSync(`${o}/${f}`, F[f]);
const br = await chromium.launch(),
  png = async (s, src) => {
    const p = await br.newPage({ viewport: { width: s, height: s } });
    await p.setContent(
      `<body style="margin:0">${F[src].replace("<svg ", `<svg width="${s}" height="${s}" style="display:block" `)}`,
    );
    const b = await p.screenshot({ omitBackground: true });
    await p.close();
    return b;
  };
const ico = [
    [16, "icon-small.svg"],
    [32, "icon-small.svg"],
    [48, "icon.svg"],
    [256, "icon.svg"],
  ],
  im = [];
for (const [s, f] of ico) im.push([s, await png(s, f)]);
const h = Buffer.alloc(6 + 16 * im.length);
h.writeUInt16LE(1, 2);
h.writeUInt16LE(im.length, 4);
let off = h.length;
im.forEach(([s, b], i) => {
  const a = 6 + 16 * i;
  h[a] = s % 256;
  h[a + 1] = s % 256;
  h.writeUInt16LE(1, a + 4);
  h.writeUInt16LE(32, a + 6);
  h.writeUInt32LE(b.length, a + 8);
  h.writeUInt32LE(off, a + 12);
  off += b.length;
});
fs.writeFileSync(
  `${o}/favicon.ico`,
  Buffer.concat([h, ...im.map((x) => x[1])]),
);
for (const [n, s, f] of [
  ["icon-192.png", 192, "icon.svg"],
  ["icon-512.png", 512, "icon.svg"],
  ["icon-1024.png", 1024, "icon.svg"],
  ["apple-touch-icon.png", 180, "icon-full-bleed.svg"],
  ["icon-maskable-512.png", 512, "icon-full-bleed.svg"],
])
  fs.writeFileSync(`${o}/${n}`, await png(s, f));
await br.close();
