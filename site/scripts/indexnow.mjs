// Tells Bing and other IndexNow engines about every sitemap URL. Run after a deploy: node scripts/indexnow.mjs
import { readFileSync } from "node:fs";

const key = "443404199d4d87f6064cb0cbaa659692";
const urlList = [...readFileSync(new URL("../public/sitemap.xml", import.meta.url), "utf8").matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host: "narrowband.us.ci", key, keyLocation: `https://narrowband.us.ci/${key}.txt`, urlList }),
});
console.log(res.status, res.statusText, `${urlList.length} URLs`);
if (!res.ok) process.exit(1);
