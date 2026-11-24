// De wereld voor de webversie opnieuw maken, in drie stappen:
//   1. Godot bouwt de school en schrijft public/world/world.bin (scripts/tools/web_export.gd)
//   2. inpakken met meshopt -> public/world/world.pack (tools/pack_world.mjs)
//   3. zichtbaarheid per plek berekenen met de GPU -> public/world/pvs.bin (tools/bake_pvs.mjs)
// Start: npm run wereld   (stap 3 overslaan: npm run wereld -- --zonder-pvs)
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const web = fileURLToPath(new URL("..", import.meta.url));
const root = path.resolve(web, "..");
const godot = process.env.GODOT || path.join(root, "tools/godot/Godot_v4.7.2-stable_win64_console.exe");
if (!fs.existsSync(godot)) {
  console.error(`Godot niet gevonden: ${godot} (zet GODOT=<pad>)`);
  process.exit(1);
}
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
console.log("1/3 Godot bouwt de school…");
// met een echte renderer (niet --headless): dan kan Godot de getekende textures uitlezen
run(godot, ["--path", root, "--rendering-driver", "opengl3", "--resolution", "320x200", "--", "--webexport", "--verkennen"], root);
console.log("2/3 inpakken…");
run(process.execPath, [path.join(web, "tools/pack_world.mjs")], web);
if (process.argv.includes("--zonder-pvs")) process.exit(0);
console.log("3/3 zichtbaarheid berekenen (een paar minuten)…");
run(process.execPath, [path.join(web, "tools/bake_pvs.mjs")], web);
