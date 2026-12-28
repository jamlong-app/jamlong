import type { APIRoute } from "astro";
import { links } from "../site";

/** The sitemap of the documentation is written by apps/docs. */
export const GET: APIRoute = ({ site }) => {
  const maps = ["sitemap-home.xml", "sitemap-index.xml"].map(
    (name) => `Sitemap: ${new URL(links.home + name, site)}`,
  );
  return new Response(
    ["User-agent: *", "Allow: /", "", ...maps, ""].join("\n"),
  );
};
