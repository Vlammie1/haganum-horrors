import { defineConfig } from "vite";
import fs from "node:fs";
import path from "node:path";

// De webversie leest dezelfde data/building.json als het Godot-spel (één bron).
// Alleen bij `npm run dev`: POST /__shot?naam=x schrijft een PNG naar ../shots/web (screenshots
// vanuit een testbrowser zonder GPU, zie window.__shot in main.ts).
export default defineConfig({
  base: "./",
  // HH_NOHMR=1: niet vanzelf herladen (lange metingen terwijl er aan de code gewerkt wordt)
  server: { fs: { allow: [".."] }, host: true, hmr: process.env.HH_NOHMR ? false : undefined },
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
  },
  plugins: [
    {
      name: "hh-shot",
      configureServer(server) {
        // zichtbaarheid (tools/bake_pvs.mjs): de pagina stuurt pvs.bin (gzip)
        server.middlewares.use("/__pvs", (req, res) => {
          const chunks: Buffer[] = [];
          req.on("data", (c) => chunks.push(c));
          req.on("end", () => {
            fs.writeFileSync(path.resolve(__dirname, "public/world/pvs.bin"), Buffer.concat(chunks));
            res.end("ok");
          });
        });
        server.middlewares.use("/__shot", (req, res) => {
          const name = new URL(req.url || "", "http://x").searchParams.get("naam") || "shot";
          const chunks: Buffer[] = [];
          req.on("data", (c) => chunks.push(c));
          req.on("end", () => {
            const dir = path.resolve(__dirname, "../shots/web");
            fs.mkdirSync(dir, { recursive: true });
            const b64 = Buffer.concat(chunks).toString().replace(/^data:image\/\w+;base64,/, "");
            fs.writeFileSync(path.join(dir, name.replace(/[^\w-]/g, "_") + ".png"), Buffer.from(b64, "base64"));
            res.end("ok");
          });
        });
      },
    },
    {
      // dist/ wordt bij elke build leeggemaakt. De Vercel-koppeling (dist/.vercel, voor
      // `npx vercel deploy --prod` vanuit dist) blijft bewaard. Niet mee online: world.bin (de
      // ruwe export, alleen nodig voor tools/pack_world.mjs) en vr/ (de handen voor VR: VR is een
      // eigen versie voor de bril, de website start het alleen met ?vr om te ontwikkelen).
      name: "hh-dist",
      apply: "build",
      buildStart() {
        const link = path.resolve(__dirname, "dist/.vercel/project.json");
        vercelLink = fs.existsSync(link) ? fs.readFileSync(link) : null;
      },
      closeBundle() {
        const dist = path.resolve(__dirname, "dist");
        fs.rmSync(path.join(dist, "world/world.bin"), { force: true });
        fs.rmSync(path.join(dist, "vr"), { recursive: true, force: true });
        if (vercelLink) {
          fs.mkdirSync(path.join(dist, ".vercel"), { recursive: true });
          fs.writeFileSync(path.join(dist, ".vercel/project.json"), vercelLink);
        }
      },
    },
  ],
});

let vercelLink: Buffer | null = null;
