import { readFileSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";

const dist = "dist";
for (const path of readdirSync(dist, { recursive: true }).filter((s) => s.endsWith(".html"))) {
  const html = readFileSync(join(dist, path), "utf8");
  if (/<script\b(?![^>]*\bsrc=)|<style\b|\sstyle="/i.test(html))
    throw Error("Inline code incompatible with CSP in " + path);
}
// Follow the landing page's local module imports as well as direct script and stylesheet links.
const assets = new Set();
function collect(url) {
  if (assets.has(url)) return;
  assets.add(url);
  if (!url.endsWith(".js")) return;
  const module = readFileSync(join(dist, url), "utf8");
  for (const [, dep] of module.matchAll(/["']((?:\.\.?\/|\/)[\w./-]+\.js)["']/g)) {
    collect(new URL(dep, "https://intelicraft.dev" + url).pathname);
  }
}
for (const [, url] of readFileSync("dist/index.html", "utf8").matchAll(
  /(?:src|href)="(\/[^"]+\.(?:css|js))"/g,
))
  collect(url);
const bytes = [...assets].reduce((total, file) => total + statSync(join(dist, file)).size, 0);
if (!bytes || bytes > 150000) throw Error("Check landing page asset budget: " + bytes + " bytes");
console.log("Landing JS and CSS: " + bytes + " bytes.");
