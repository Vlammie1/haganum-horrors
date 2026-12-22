// Dunt een driehoeksnet uit met meshoptimizer (hoort bij tools/maak_nablijver.py). De
// overgebleven driehoeken gebruiken de oorspronkelijke punten, dus gewichten en kleuren kloppen.
//   node tools/uitdunnen.mjs punten.f32 driehoeken.u32 aantal uit.u32 [punten.f32 ...]
import fs from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(new URL("../web/package.json", import.meta.url));
const { MeshoptSimplifier } = await import(pathToFileURL(require.resolve("meshoptimizer")).href);
await MeshoptSimplifier.ready;
const read = (f, T) => {
  const b = fs.readFileSync(f);
  return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const a = process.argv.slice(2);
for (let i = 0; i + 3 < a.length; i += 4) {
  const [out] = MeshoptSimplifier.simplify(read(a[i + 1], Uint32Array), read(a[i], Float32Array), 3, Number(a[i + 2]) * 3, 0.05);
  fs.writeFileSync(a[i + 3], Buffer.from(out.buffer, out.byteOffset, out.byteLength));
}
