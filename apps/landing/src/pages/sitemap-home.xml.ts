import type { APIRoute } from "astro";
import { links } from "../site";

/** The pages that the sitemap of the documentation does not have. */
export const GET: APIRoute = ({ site }) => {
  const pages = [links.home, links.studio].map(
    (path) => `<url><loc>${new URL(path, site)}</loc></url>`,
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.join("")}</urlset>
`,
    { headers: { "content-type": "application/xml" } },
  );
};
