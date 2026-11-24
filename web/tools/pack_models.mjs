// Docentmodellen (CC0, Quaternius) voor de webversie: kopieert de glb-bestanden uit
// assets/models/quaternius_* naar public/models/ en laat alleen de animaties staan die het spel
// gebruikt (zie scripts/enemies/humanoid_model.gd). Scheelt het grootste deel van de download.
//   node tools/pack_models.mjs
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..", "..");
const OUT = path.join(ROOT, "web", "public", "models");
const MODELS = {
  business_man: ["Walk", "Run", "Idle_Neutral"],
  man_in_suit: ["Man_Walk", "Man_Run", "Man_Idle", "Man_Sitting"],
  woman_dress: ["Walk", "Run", "Idle_Neutral"],
};

function readGlb(file) {
  const b = fs.readFileSync(file);
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString("utf8"));
  const binStart = 20 + jsonLen;
  const binLen = b.readUInt32LE(binStart);
  return { json, bin: b.subarray(binStart + 8, binStart + 8 + binLen) };
}

function writeGlb(file, json, bin) {
  let js = Buffer.from(JSON.stringify(json), "utf8");
  const jpad = (4 - (js.length % 4)) % 4;
  js = Buffer.concat([js, Buffer.alloc(jpad, 0x20)]);
  const bpad = (4 - (bin.length % 4)) % 4;
  const bb = Buffer.concat([bin, Buffer.alloc(bpad)]);
  const total = 12 + 8 + js.length + 8 + bb.length;
  const h = Buffer.alloc(12);
  h.write("glTF", 0);
  h.writeUInt32LE(2, 4);
  h.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(js.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(bb.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(file, Buffer.concat([h, jh, js, bh, bb]));
}

fs.mkdirSync(OUT, { recursive: true });
for (const [id, keep] of Object.entries(MODELS)) {
  const src = path.join(ROOT, "assets", "models", `quaternius_${id}`, `${id}.glb`);
  const { json, bin } = readGlb(src);
  json.animations = (json.animations || []).filter((a) => keep.includes(a.name.split("|").pop()));
  // welke accessors en bufferViews zijn nog in gebruik?
  const usedAcc = new Set();
  for (const m of json.meshes || [])
    for (const p of m.primitives) {
      for (const a of Object.values(p.attributes)) usedAcc.add(a);
      if (p.indices !== undefined) usedAcc.add(p.indices);
      for (const t of p.targets || []) for (const a of Object.values(t)) usedAcc.add(a);
    }
  for (const s of json.skins || []) if (s.inverseBindMatrices !== undefined) usedAcc.add(s.inverseBindMatrices);
  for (const a of json.animations) for (const s of a.samplers) {
    usedAcc.add(s.input);
    usedAcc.add(s.output);
  }
  const usedView = new Set();
  json.accessors.forEach((a, i) => usedAcc.has(i) && a.bufferView !== undefined && usedView.add(a.bufferView));
  for (const im of json.images || []) if (im.bufferView !== undefined) usedView.add(im.bufferView);
  // nieuwe nummers
  const accMap = new Map();
  const accessors = [];
  json.accessors.forEach((a, i) => {
    if (usedAcc.has(i)) {
      accMap.set(i, accessors.length);
      accessors.push(a);
    }
  });
  const viewMap = new Map();
  const views = [];
  const parts = [];
  let off = 0;
  json.bufferViews.forEach((v, i) => {
    if (!usedView.has(i)) return;
    const data = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    const pad = (4 - (off % 4)) % 4;
    if (pad) {
      parts.push(Buffer.alloc(pad));
      off += pad;
    }
    viewMap.set(i, views.length);
    views.push({ ...v, byteOffset: off });
    parts.push(data);
    off += data.length;
  });
  for (const a of accessors) if (a.bufferView !== undefined) a.bufferView = viewMap.get(a.bufferView);
  for (const im of json.images || []) if (im.bufferView !== undefined) im.bufferView = viewMap.get(im.bufferView);
  const ra = (i) => accMap.get(i);
  for (const m of json.meshes || [])
    for (const p of m.primitives) {
      for (const k of Object.keys(p.attributes)) p.attributes[k] = ra(p.attributes[k]);
      if (p.indices !== undefined) p.indices = ra(p.indices);
      for (const t of p.targets || []) for (const k of Object.keys(t)) t[k] = ra(t[k]);
    }
  for (const s of json.skins || []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = ra(s.inverseBindMatrices);
  for (const a of json.animations) for (const s of a.samplers) {
    s.input = ra(s.input);
    s.output = ra(s.output);
  }
  json.accessors = accessors;
  json.bufferViews = views;
  const out = Buffer.concat(parts);
  json.buffers = [{ byteLength: out.length }];
  const dst = path.join(OUT, `${id}.glb`);
  writeGlb(dst, json, out);
  console.log(`${id}: ${(fs.statSync(src).size / 1024).toFixed(0)} kB -> ${(fs.statSync(dst).size / 1024).toFixed(0)} kB, animaties: ${json.animations.map((a) => a.name).join(", ")}`);
}
