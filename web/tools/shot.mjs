// Screenshots en metingen met de echte Chrome (met GPU) op deze pc, zonder venster.
//   node tools/shot.mjs <naam> "<query>" [wachtms]       bv. node tools/shot.mjs hal "pos=30,2,20&look=90,0"
// Vereist een draaiende dev-server (npm run dev) op HH_URL (standaard http://127.0.0.1:5199/).
// Schrijft ../shots/web/<naam>.png en drukt fps, draw calls en driehoeken af.
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";

const [name = "shot", query = "", wait = "4000"] = process.argv.slice(2);
const base = process.env.HH_URL || "http://127.0.0.1:5199/";
const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: "shell",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-webgpu", "--window-size=1280,720", "--window-position=-2400,0", "--autoplay-policy=no-user-gesture-required", "--enable-logging=stderr", "--v=0"],
  defaultViewport: { width: 1280, height: 720 },
  dumpio: !!process.env.DUMPIO,
});
const page = await browser.newPage();
const logs = [];
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(base + "?" + query, { waitUntil: "load", timeout: 60000 });
await page.waitForFunction(() => window.__hh && window.__hh.ready, { timeout: 90000 }).catch(() => logs.push("[timeout] niet klaar"));
await new Promise((r) => setTimeout(r, Number(wait)));
page.on("framedetached", () => logs.push("[detached]"));
page.on("error", (e) => logs.push("[crash] " + e.message));
let info = null;
try { info = await page.evaluate(() => {
  const h = window.__hh;
  if (!h) return null;
  return { timings: h.timings, gpu: h.gpu, quality: h.quality?.name, perf: h.perf ? h.perf() : null, render: { ...h.renderer.info.render } };
}); await page.screenshot({ path: `../shots/web/${name}.png` }); } catch (e) { logs.push("[fout] " + e.message); }
console.log(JSON.stringify(info));
for (const l of logs.slice(-25)) console.log(l);
await browser.close();
