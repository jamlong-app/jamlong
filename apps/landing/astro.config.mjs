import { defineConfig, passthroughImageService } from "astro/config";

// One setting for the address, as in apps/docs, so a preview and github.io work.
const { SITE, BASE } = process.env;

export default defineConfig({
  site: SITE || "https://jamlong.app",
  base: BASE || "/",
  trailingSlash: "always",
  // Keeps the space between two words on two lines, as HTML does.
  compressHTML: true,
  // The usual image service needs a library whose licence is not on our list.
  image: { service: passthroughImageService() },
  // The documentation has a folder _astro too, in the same website.
  build: { assets: "_landing" },
});
