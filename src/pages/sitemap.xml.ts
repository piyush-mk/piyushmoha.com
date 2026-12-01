import type { APIRoute } from "astro";
import { SITE, UPDATED, pages } from "../content/schema";

export const GET: APIRoute = () => {
  const urls = pages
    .map((p) => {
      const img = p === "/" || p === "/about" ? `<image:image><image:loc>${SITE}/piyush-mohapatra.jpg</image:loc></image:image>` : "";
      return `<url><loc>${new URL(p, SITE).href}</loc><lastmod>${UPDATED}</lastmod>${img}</url>`;
    })
    .join("");
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${urls}</urlset>`,
    { headers: { "Content-Type": "application/xml" } },
  );
};
