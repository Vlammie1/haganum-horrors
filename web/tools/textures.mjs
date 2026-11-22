// Draait make_textures.py met de Python die er is: "python3" bestaat op Windows meestal niet
// (of is daar een Store-snelkoppeling), daar heet hij "python" of "py".
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./make_textures.py", import.meta.url));
const candidates = process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];

for (const cmd of candidates) {
  const probe = spawnSync(cmd, ["-c", "import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)"], { stdio: "ignore" });
  if (probe.status !== 0) continue;
  const run = spawnSync(cmd, [script], { stdio: "inherit" });
  process.exit(run.status ?? 1);
}
console.error("Geen Python 3 gevonden. Installeer Python 3 met Pillow (pip install pillow).");
process.exit(1);
