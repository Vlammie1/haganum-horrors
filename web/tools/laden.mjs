// Laadtijd om en om meten: van navigeren tot "klaar" in de opstart (shaders klaar, spel speelbaar),
// voor de vorige versie (A, :5198) en de huidige (B, :5199). Elke keer een nieuw profiel (geen
// shadercache), zoals een eerste bezoek.   node tools/laden.mjs [rondes]
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";
const rounds = Number(process.argv[2] || 4);
const urls = { A: process.env.HH_URL_A || "http://127.0.0.1:5198/", B: process.env.HH_URL_B || "http://127.0.0.1:5199/" };
const res = { A: [], B: [] };
for (let i = 0; i < rounds; i++) {
  for (const k of i % 2 ? ["B", "A"] : ["A", "B"]) {
    const browser = await puppeteer.launch({ executablePath: chromePath(), headless: "shell", args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"], defaultViewport: { width: 1280, height: 720 } });
    const page = await browser.newPage();
    const t0 = Date.now();
    await page.goto(urls[k] + "?nointro", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__hh?.timings?.some?.((t) => t[0] === "klaar"), { timeout: 120000, polling: 20 });
    const ms = Date.now() - t0;
    res[k].push(ms);
    console.log(`ronde ${i + 1} ${k}: klaar na ${ms} ms`);
    await browser.close();
  }
}
const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
console.log(`laden: A ${med(res.A)} ms, B ${med(res.B)} ms -> ${(med(res.A) / med(res.B)).toFixed(2)}x sneller`);
