// Meet beeldtijden met de echte Chrome (GPU):  node tools/bench.mjs "<query>" [n]
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";
const [query = "", n = "10"] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: "shell",
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--window-size=1280,720", "--window-position=-2400,0", "--enable-logging=stderr", ...(process.env.FLAGS ? process.env.FLAGS.split(" ") : [])],
  defaultViewport: { width: 1280, height: 720 },
  dumpio: !!process.env.DUMPIO,
});
const page = await browser.newPage();
const logs = [];
page.on("console", (m) => { if (!m.text().includes("THREE.Material")) logs.push(m.text()); });
page.on("pageerror", (e) => logs.push("pageerror " + e.message));
try {
  await page.goto((process.env.HH_URL || "http://127.0.0.1:5199/") + "?still&" + query, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => window.__hh && window.__hh.ready, { timeout: 90000 });
  const mem = await page.evaluate(() => ({ heap: Math.round(performance.memory.usedJSHeapSize / 1e6), programs: window.__hh.renderer.info.programs.length, keys: window.__hh.renderer.info.programs.map((p) => p.name + ":" + p.cacheKey.length), total: Math.round(performance.memory.totalJSHeapSize / 1e6) }));
  console.log("geheugen MB", JSON.stringify(mem));
  const r = await page.evaluate((k) => window.__bench(k), Number(n));
  console.log(query, JSON.stringify(r), await page.evaluate(() => window.__hh.gpu.slice(0, 40)));
  if (process.env.SHOT) {
    await page.evaluate(() => window.__shot(new URLSearchParams(location.search).get("naam") || "bench"));
  }
} catch (e) {
  console.log(query, "FOUT", e.message);
}
for (const l of logs.slice(-6)) console.log("  ", l);
await browser.close();
