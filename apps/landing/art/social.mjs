// The picture that shared links show, 1200 x 630: node art/social.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const folder = join(import.meta.dirname, "..");
const data = (type, file) =>
  `data:${type};base64,${readFileSync(join(folder, "src/assets", file)).toString("base64")}`;
const font = "fonts/barlow-semi-condensed-latin-600-normal.woff2";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<style>
  @font-face { font-family: Display; src: url(${data("font/woff2", font)}) }
  body { margin: 0; width: 1200px; height: 630px; box-sizing: border-box; padding: 56px;
    color: #1d1f1b; font: 600 92px/.95 Display; letter-spacing: -.015em;
    background: linear-gradient(90deg, #dcdbd6 30%, #dcdbd600 62%),
      url(${data("image/jpeg", "films/hero.jpg")}) 100% 40% / cover }
  img { display: block; width: 236px; margin-bottom: 64px }
  div { width: 520px }
</style>
<img src="${data("image/svg+xml", "pictures/name-on-light.svg")}">
<div>Run the warehouse before you build it.</div>`);
await page.evaluate(() => document.fonts.ready);
const path = join(folder, "public/social.jpg");
await page.screenshot({ path, type: "jpeg", quality: 86 });
await browser.close();
