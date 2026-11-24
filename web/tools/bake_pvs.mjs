// Berekent de zichtbaarheid per plek (src/engine/visibility.ts) met de GPU van deze pc.
//   node tools/bake_pvs.mjs   (start zelf een eigen vite-server zonder herladen)
// Schrijft public/world/pvs.bin. Opnieuw doen na elke nieuwe export van de wereld.
import puppeteer from "puppeteer-core";
import { createServer } from "vite";
import { chromePath } from "./chrome.mjs";

process.env.HH_NOHMR = "1";
const server = process.env.HH_URL ? null : await createServer({ configFile: new URL("../vite.config.ts", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"), server: { port: 5299, strictPort: false, host: "127.0.0.1" } });
if (server) await server.listen();
const url = process.env.HH_URL || server.resolvedUrls.local[0];

const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: "shell",
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--window-size=640,360"],
  defaultViewport: { width: 640, height: 360 },
  protocolTimeout: 0,
});
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("fout:", e.message));
const t0 = Date.now();
await page.goto(url + "?bake", { waitUntil: "load", timeout: 60000 });
let last = "";
while (true) {
  const st = await page.evaluate(() => ({ done: window.__baked, text: document.getElementById("status")?.textContent }));
  if (st.text !== last) {
    last = st.text;
    process.stdout.write(`\r${st.text}            `);
  }
  if (st.done) {
    console.log(`\nklaar in ${Math.round((Date.now() - t0) / 1000)} s, ${st.done} bytes`);
    break;
  }
  await new Promise((r) => setTimeout(r, 1000));
}
await browser.close();
if (server) await server.close();
