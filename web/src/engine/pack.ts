import { MeshoptDecoder } from "meshoptimizer/meshopt_decoder.module.js";

/**
 * De wereld zoals Godot hem opbouwt (scripts/tools/web_export.gd), ingepakt door
 * tools/pack_world.mjs. Eén download: gzip van een kop (JSON) en meshopt-gecodeerde blokken.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Dict = Record<string, any>;

export type Vec3 = [number, number, number];
/** Godot Transform3D: basis x, y, z (kolommen) en de oorsprong. */
export type Xf = [number, number, number, number, number, number, number, number, number, number, number, number];

export interface MeshRec {
  count: number;
  icount: number;
  kind: "opaque" | "tex" | "trans";
  mat: number;
  shadow: boolean;
  double: boolean;
  origin: Vec3;
  scale: number;
  min: Vec3;
  max: Vec3;
  pos: [number, number];
  nrm: [number, number];
  att: [number, number];
  col?: [number, number];
  uv?: [number, number];
  idx: [number, number];
  i32: boolean;
}

/** Uitgepakte hoekpunten van één mesh. */
export interface MeshData {
  rec: MeshRec;
  pos: Int16Array; // 4 per hoekpunt (w ongebruikt)
  nrm: Int8Array; // 4 per hoekpunt
  att: Int16Array; // materiaal, vloerhoogte x 100, lamp + 1, vlaggen
  col: Uint8Array | null;
  uv: Float32Array | null;
  /** plek in de lichtkaart, in achtste texels (alleen met licht.pack) */
  lm: Uint16Array | null;
  idx: Uint16Array | Uint32Array;
}

export interface ChunkRec {
  cell: Vec3;
  min: Vec3;
  max: Vec3;
  batches: MeshRec[];
}

export interface ObjNode {
  parent: number;
  class: string;
  name: string;
  xf?: Xf;
  visible?: boolean;
  script?: string;
  vars?: Dict;
  layer?: number;
  mask?: number;
  interactable?: boolean;
  mesh?: number;
  shape?: { box?: number[]; tris?: number[]; layer?: number };
  label?: LabelRec;
  light?: { color: Vec3; energy: number; range: number; shadow: boolean };
  sound?: { stream: string; db: number; unit: number; max: number };
}

export interface ObjRec {
  script: string;
  vars: Dict;
  nodes: ObjNode[];
}

export interface LabelRec {
  text: string;
  xf: Xf;
  font: string;
  size: number;
  px: number;
  color: [number, number, number, number];
  outline: number;
  outline_color: [number, number, number, number];
  billboard: number;
  shaded: boolean;
  double: boolean;
  fixed: boolean;
  halign: number;
  valign: number;
  width: number;
  autowrap: number;
  line_spacing: number;
  offset: [number, number];
  no_depth: boolean;
  alpha_cut: number;
  uppercase: boolean;
}

export interface LampRec {
  pos: Vec3;
  root: Vec3;
  state: string;
  group: string;
  fixture: string;
  energy: number;
  range: number;
  color: Vec3;
  shadow: boolean;
  hang: number;
  attenuation: number;
  size: number;
  fog: number;
}

export interface WorldPack {
  json: Dict & {
    materials: Dict[];
    textures: { file: string; path: string }[];
    chunks: ChunkRec[];
    meshes: { parts: MeshRec[] }[];
    objects: ObjRec[];
    lamps: LampRec[];
    labels: LabelRec[];
    sounds: Dict[];
    nav: { verts: number[]; polys: number[][]; cell: number; agent_radius: number; agent_height: number };
    spawn: { pos: Vec3; yaw: number };
    bounds: number[];
    colliders: { boxes: number; box_count: number; tris: { layer: number; off: number; count: number }[] };
  };
  blob: Uint8Array;
}

/** Downloadt en pakt uit; onProgress krijgt 0..1 terwijl de bytes binnenkomen. */
export async function loadWorld(url: string, onProgress: (f: number) => void): Promise<WorldPack> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Kan ${url} niet laden (${res.status})`);
  const total = Number(res.headers.get("content-length") || 0);
  let got = 0;
  const counted = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctl) {
        got += chunk.byteLength;
        if (total) onProgress(Math.min(1, got / total));
        ctl.enqueue(chunk);
      },
    }),
  );
  // gzip uitpakken in de browser zelf (de server stuurt het bestand zoals het is)
  const raw = new Uint8Array(await new Response(counted.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const magic = String.fromCharCode(raw[0], raw[1], raw[2], raw[3]);
  if (magic !== "HHP1") throw new Error("Onbekend wereldbestand");
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const jlen = dv.getUint32(4, true);
  const json = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + jlen)));
  let base = 8 + jlen;
  while (base % 4) base++;
  await MeshoptDecoder.ready;
  return { json, blob: raw.subarray(base) };
}

/** Pakt de hoekpunten van één mesh uit (meshopt, een paar ms voor de hele school). */
export function decodeMesh(pack: WorldPack, rec: MeshRec, light?: { blob: Uint8Array; uv: [number, number]; icount?: number; idx?: [number, number] }): MeshData {
  const n = rec.count;
  const dec = (s: [number, number], stride: number): Uint8Array => {
    const out = new Uint8Array(n * stride);
    MeshoptDecoder.decodeVertexBuffer(out, n, stride, pack.blob.subarray(s[0], s[0] + s[1]));
    return out;
  };
  const pos = dec(rec.pos, 8);
  const nrm = dec(rec.nrm, 4);
  const att = dec(rec.att, 8);
  const col = rec.col ? dec(rec.col, 4) : null;
  const uv = rec.uv ? dec(rec.uv, 8) : null;
  // met een lichtkaart: de plek in de plaat per hoekpunt, en zonder de driehoeken die je nooit ziet
  let lm: Uint16Array | null = null;
  let icount = rec.icount;
  let ix = pack.blob.subarray(rec.idx[0], rec.idx[0] + rec.idx[1]);
  if (light) {
    const o = new Uint8Array(n * 4);
    MeshoptDecoder.decodeVertexBuffer(o, n, 4, light.blob.subarray(light.uv[0], light.uv[0] + light.uv[1]));
    lm = new Uint16Array(o.buffer);
    if (light.idx) {
      icount = light.icount!;
      ix = light.blob.subarray(light.idx[0], light.idx[0] + light.idx[1]);
    }
  }
  const ib = new Uint8Array(icount * (rec.i32 ? 4 : 2));
  if (icount) MeshoptDecoder.decodeIndexBuffer(ib, icount, rec.i32 ? 4 : 2, ix);
  return {
    rec,
    pos: new Int16Array(pos.buffer),
    nrm: new Int8Array(nrm.buffer),
    att: new Int16Array(att.buffer),
    col,
    uv: uv ? new Float32Array(uv.buffer) : null,
    lm,
    idx: rec.i32 ? new Uint32Array(ib.buffer) : new Uint16Array(ib.buffer),
  };
}

/** Botsdozen: per doos middelpunt (3), drie halve assen (9) en de botslaag. */
export function colliderBoxes(pack: WorldPack): Float32Array {
  const c = pack.json.colliders;
  return new Float32Array(pack.blob.buffer.slice(pack.blob.byteOffset + c.boxes, pack.blob.byteOffset + c.boxes + c.box_count * 13 * 4));
}

export function colliderTris(pack: WorldPack): { layer: number; tris: Float32Array }[] {
  return pack.json.colliders.tris.map((t) => ({
    layer: t.layer,
    tris: new Float32Array(pack.blob.buffer.slice(pack.blob.byteOffset + t.off, pack.blob.byteOffset + t.off + t.count * 4)),
  }));
}
