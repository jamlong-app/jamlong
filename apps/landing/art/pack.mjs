// Trims cut-out pieces and packs them in one picture, with a list of where each
// piece is: used by make.mjs.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

/** @param folder What cut.py wrote. @param out The path without its ending. */
export async function pack(folder, view, out, width = 2048) {
  const list = JSON.parse(readFileSync(join(folder, "list.json"), "utf8"));
  const pieces = readdirSync(folder)
    .filter((file) => file.startsWith(`${view}.`) && file.endsWith(".png"))
    .map((file) => file.slice(0, -4))
    .filter((name) => list[name])
    .map((name) => {
      const data = readFileSync(join(folder, `${name}.png`), "base64");
      return { name, url: `data:image/png;base64,${data}`, ...list[name] };
    });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const { data, ppm, at } = await page.evaluate(packInPage, [pieces, width]);
  await browser.close();
  writeFileSync(`${out}.webp`, Buffer.from(data, "base64"));
  writeFileSync(`${out}.json`, JSON.stringify({ ppm, at }));
}

/** Runs in the browser, which reads and writes the pictures. */
async function packInPage([pieces, width]) {
  const cut = [];
  for (const { name, url, ax, ay, ppm } of pieces) {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    pen.drawImage(image, 0, 0);
    const pixels = pen.getImageData(0, 0, image.width, image.height);
    const { data } = pixels;
    const isShadow = name.endsWith(".s");
    let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
    for (let i = 0; i < data.length; i += 4) {
      // As bright as the films, whose floor has the colour of the page.
      for (let c = 0; c < 3; c++) {
        data[i + c] = Math.min(255, data[i + c] * 1.078);
      }
      if (isShadow) {
        data[i + 3] = Math.max(0, (data[i + 3] - 12) * 1.05) * 0.72;
      }
      if (data[i + 3] <= 3) continue;
      const x = (i / 4) % image.width;
      const y = Math.floor(i / 4 / image.width);
      [x0, x1] = [Math.min(x0, x), Math.max(x1, x)];
      [y0, y1] = [Math.min(y0, y), Math.max(y1, y)];
    }
    if (x1 < 0) continue;
    pen.putImageData(pixels, 0, 0);
    const size = { w: x1 - x0 + 1, h: y1 - y0 + 1 };
    cut.push({ name, canvas, x0, y0, ...size, ax: ax - x0, ay: ay - y0, ppm });
  }

  // Rows of pieces, the highest first.
  cut.sort((a, b) => b.h - a.h);
  let [x, y, row] = [1, 1, 0];
  for (const piece of cut) {
    if (x + piece.w + 2 > width) [x, y, row] = [1, y + row + 2, 0];
    [piece.x, piece.y] = [x, y];
    x += piece.w + 2;
    row = Math.max(row, piece.h);
  }
  const sheet = new OffscreenCanvas(width, y + row + 1);
  const pen = sheet.getContext("2d");
  const at = {};
  const round = (value) => Math.round(value * 10) / 10;
  for (const p of cut) {
    pen.drawImage(p.canvas, p.x0, p.y0, p.w, p.h, p.x, p.y, p.w, p.h);
    const name = p.name.split(".").slice(1).join(".");
    at[name] = [p.x, p.y, p.w, p.h, round(p.ax), round(p.ay)];
  }
  const blob = await sheet.convertToBlob({ type: "image/webp", quality: 0.86 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return { data: btoa(text), ppm: cut[0].ppm, at };
}
