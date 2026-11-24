// Pakt de wereld uit de Godot-export (public/world/world.bin, gzip) opnieuw in met meshopt:
// hoekpunten in cachevolgorde, elke stroom apart gecodeerd. Dat scheelt de helft tot twee derde
// van de download, en de browser pakt het uit met een paar milliseconden rekenwerk.
//
//   node tools/pack_world.mjs            leest public/world/world.bin, schrijft public/world/world.pack
//
// Opbouw van world.pack (gzip):
//   "HHP1", u32 lengte JSON, JSON, opvulling tot 4, blokken (meshopt-gecodeerd)
import fs from "node:fs";
import zlib from "node:zlib";
import { MeshoptEncoder } from "meshoptimizer";

const dir = new URL("../public/world/", import.meta.url);
const raw = zlib.gunzipSync(fs.readFileSync(new URL("world.bin", dir)));
if (raw.toString("ascii", 0, 4) !== "HHW2") throw new Error("geen HHW2-bestand");
const jlen = raw.readUInt32LE(4);
const json = JSON.parse(raw.subarray(8, 8 + jlen).toString("utf8"));
let base = 8 + jlen;
while (base % 4) base++;
const blob = raw.subarray(base);

await MeshoptEncoder.ready;

const out = [];
let outLen = 0;
const push = (bytes) => {
  while (outLen % 4) {
    out.push(Buffer.alloc(1));
    outLen++;
  }
  const off = outLen;
  out.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  outLen += bytes.byteLength;
  return off;
};

const STREAMS = [
  ["pos", 8],
  ["nrm", 4],
  ["att", 8],
  ["col", 4],
  ["uv", 8],
];

let before = 0;
let after = 0;
function packMesh(m) {
  const n = m.count;
  const ib = m.i32
    ? new Uint32Array(blob.buffer.slice(blob.byteOffset + m.idx, blob.byteOffset + m.idx + m.icount * 4))
    : new Uint16Array(blob.buffer.slice(blob.byteOffset + m.idx, blob.byteOffset + m.idx + m.icount * 2));
  const idx32 = new Uint32Array(ib);
  // hoekpunten in de volgorde waarin de GPU ze gebruikt
  const [remap, unique] = MeshoptEncoder.reorderMesh(idx32, true, false);
  m.count = unique;
  for (const [name, stride] of STREAMS) {
    if (m[name] === undefined) continue;
    const src = blob.subarray(m[name], m[name] + n * stride);
    const dst = new Uint8Array(unique * stride);
    for (let i = 0; i < n; i++) {
      const r = remap[i];
      if (r === 0xffffffff) continue;
      dst.set(src.subarray(i * stride, i * stride + stride), r * stride);
    }
    const enc = MeshoptEncoder.encodeVertexBuffer(dst, unique, stride);
    before += dst.byteLength;
    after += enc.byteLength;
    m[name] = [push(enc), enc.byteLength];
  }
  m.i32 = unique > 65535;
  const ix = m.i32 ? idx32 : new Uint16Array(idx32);
  const enc = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ix.buffer), ix.length, m.i32 ? 4 : 2);
  before += ix.byteLength;
  after += enc.byteLength;
  m.idx = [push(enc), enc.byteLength];
}

for (const c of json.chunks) for (const b of c.batches) packMesh(b);
for (const me of json.meshes) for (const p of me.parts) packMesh(p);

// botsvormen: ongewijzigd (floats)
const bc = json.colliders.box_count * 13 * 4;
json.colliders.boxes = push(new Uint8Array(blob.buffer.slice(blob.byteOffset + json.colliders.boxes, blob.byteOffset + json.colliders.boxes + bc)));
for (const t of json.colliders.tris) t.off = push(new Uint8Array(blob.buffer.slice(blob.byteOffset + t.off, blob.byteOffset + t.off + t.count * 4)));

json.packed = true;
const jb = Buffer.from(JSON.stringify(json), "utf8");
const head = Buffer.alloc(8);
head.write("HHP1", 0, "ascii");
head.writeUInt32LE(jb.length, 4);
let pad = (8 + jb.length) % 4 ? 4 - ((8 + jb.length) % 4) : 0;
const all = Buffer.concat([head, jb, Buffer.alloc(pad), ...out]);
const gz = zlib.gzipSync(all, { level: 9 });
fs.writeFileSync(new URL("world.pack", dir), gz);
console.log(
  `world.pack: ${(gz.length / 1e6).toFixed(2)} MB (was ${(fs.statSync(new URL("world.bin", dir)).size / 1e6).toFixed(2)} MB gzip); ` +
    `geometrie ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB, JSON ${(jb.length / 1e3).toFixed(0)} kB`,
);
