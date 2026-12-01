// Tells Bing and other IndexNow engines which public URLs may have changed. Runs after each deploy.
import { readdirSync, readFileSync } from "node:fs";

const key = readdirSync(new URL("../public/", import.meta.url)).find((f) => /^[0-9a-f]{32}\.txt$/.test(f))?.slice(0, 32);
const xml = readFileSync(new URL("../dist/sitemap.xml", import.meta.url), "utf8");
const urlList = [...new Set([...xml.matchAll(/<(?:image:)?loc>(.*?)<\/(?:image:)?loc>/g)].map((m) => m[1]))];
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host: "piyushmoha.com", key, urlList }),
});
console.log(`indexnow: ${res.status}, ${urlList.length} urls`);
