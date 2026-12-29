import react from "@astrojs/react";
import starlight from "@astrojs/starlight";
import { defineConfig, passthroughImageService } from "astro/config";

// One setting for the address, so a preview and github.io work as well.
const { SITE, BASE } = process.env;

export default defineConfig({
  site: SITE || "https://jamlong.app",
  base: BASE || "/",
  trailingSlash: "always",
  // The usual image service needs a library whose licence is not on our list.
  image: { service: passthroughImageService() },
  vite: { worker: { format: "es" } },
  integrations: [
    react(),
    starlight({
      title: "Jamlong",
      description:
        "Build a model of a warehouse or factory, watch it run, and find out what happens before you change the real one.",
      logo: {
        light: "./src/assets/name-on-light.svg",
        dark: "./src/assets/name-on-dark.svg",
        replacesTitle: true,
      },
      favicon: "/icon-small.svg",
      customCss: ["@jamlong/learn/learn.css", "./src/site.css"],
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/jamlong-app/jamlong",
        },
      ],
      sidebar: [
        { label: "Start", items: ["index", "quick-start"] },
        {
          label: "Lessons",
          items: [{ autogenerate: { directory: "lessons" } }],
        },
        {
          label: "How-to guides",
          items: [{ autogenerate: { directory: "guides" } }],
        },
        {
          label: "Concepts",
          items: [{ autogenerate: { directory: "concepts" } }],
        },
        {
          label: "Reference",
          items: [
            {
              label: "Objects",
              items: [{ autogenerate: { directory: "reference/objects" } }],
            },
            {
              label: "Packs",
              items: [{ autogenerate: { directory: "reference/packs" } }],
            },
            "reference/definitions",
            "reference/logic",
            "reference/states",
            "reference/results",
            "reference/costs",
            "reference/file-format",
            "reference/command-line",
            "reference/glossary",
          ],
        },
        { label: "Examples", items: ["examples"] },
        {
          label: "For developers",
          items: [{ autogenerate: { directory: "developers" } }],
        },
      ],
    }),
  ],
});
