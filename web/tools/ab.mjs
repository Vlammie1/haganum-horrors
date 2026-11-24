// Twee versies om en om meten (tegen opwarmen en terugklokken van de laptop), met tools/fps.mjs.
//   node tools/ab.mjs "<query>" [rondes]
// A = HH_URL_A (standaard http://127.0.0.1:5198/, bv. een git worktree van de vorige versie),
// B = HH_URL_B (standaard http://127.0.0.1:5199/, de huidige code).
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [query = "", rounds = "3"] = process.argv.slice(2);
const A = process.env.HH_URL_A || "http://127.0.0.1:5198/";
const B = process.env.HH_URL_B || "http://127.0.0.1:5199/";
const fps = fileURLToPath(new URL("./fps.mjs", import.meta.url));
const run = (url) => {
  const out = execFileSync(process.execPath, [fps, query], { env: { ...process.env, HH_URL: url }, encoding: "utf8", timeout: 240000 });
  const ms = Number(/GEMIDDELD ([\d.]+) ms/.exec(out)?.[1]);
  const ready = Number(/klaar na (\d+) ms/.exec(out)?.[1]);
  return { ms, ready };
};
const res = { A: [], B: [] };
for (let i = 0; i < Number(rounds); i++) {
  for (const [k, url] of i % 2 ? [["B", B], ["A", A]] : [["A", A], ["B", B]]) {
    const r = run(url);
    res[k].push(r);
    console.log(`ronde ${i + 1} ${k}: ${r.ms} ms per beeld, klaar na ${r.ready} ms`);
  }
}
const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const a = med(res.A.map((r) => r.ms)), b = med(res.B.map((r) => r.ms));
const ra = med(res.A.map((r) => r.ready)), rb = med(res.B.map((r) => r.ready));
console.log(`query="${query}"  beeld: A ${a} ms, B ${b} ms -> ${(a / b).toFixed(2)}x sneller  |  laden: A ${ra} ms, B ${rb} ms -> ${(ra / rb).toFixed(2)}x sneller`);
