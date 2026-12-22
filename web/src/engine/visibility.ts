import * as THREE from "three";
import type { World } from "./world";

/**
 * Zichtbaarheid vooraf berekend (zoals de "PVS" van oude 3D-spellen): voor elke cel van 2 x 2 m
 * waar je kunt staan, welke vakken van de school je vandaar ooit kunt zien. Binnen zie je meestal
 * alleen je eigen ruimte, de gang en wat door ramen en deuren valt; de rest hoeft de GPU dan niet
 * te tekenen, ook niet in de dieptevoorpass en de schaduwkaarten.
 *
 * Berekenen (alleen nodig als het gebouw verandert): `node tools/bake_pvs.mjs` met de dev-server
 * aan. Dat opent de pagina met ?bake: per plek zes kubusvlakken van 64 x 64 pixels waarin elk vak
 * een eigen kleur heeft, en schrijft public/world/pvs.bin.
 *
 * pvs.bin: "PVS1", u32 aantal cellen, u32 bytes per cel (bitset van vakken), dan per cel
 * i32 cx, i32 cy, i32 cz en de bitset. Cellen: x en z per CELL m, y per CELL_Y m (voeten).
 */
export const CELL = 2;
export const CELL_Y = 1.5;

const key = (cx: number, cy: number, cz: number) => `${cx},${cy},${cz}`;

export class Visibility {
  enabled = true;
  cells = new Map<string, Uint8Array>();
  bytes = 0;
  private current: Uint8Array | null = null;
  private lastKey = "";
  private allShown = true;
  /** aantal vakken dat nu getekend wordt (voor de cijfers met F1) */
  shown = 0;

  constructor(public world: World) {
    this.shown = world.chunkInstances.length;
  }

  /** Laadt public/world/pvs.bin als die er is (anders tekent alles, met alleen frustum culling). */
  async load(url: string): Promise<boolean> {
    try {
      const r = await fetch(url);
      if (!r.ok) return false;
      const buf = new Uint8Array(await new Response(r.body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
      const dv = new DataView(buf.buffer);
      if (String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) !== "PVS1") return false;
      const n = dv.getUint32(4, true);
      this.bytes = dv.getUint32(8, true);
      if (dv.getUint32(12, true) !== this.world.chunkInstances.length) return false; // oud bestand
      let o = 16;
      for (let i = 0; i < n; i++) {
        const cx = dv.getInt32(o, true), cy = dv.getInt32(o + 4, true), cz = dv.getInt32(o + 8, true);
        o += 12;
        this.cells.set(key(cx, cy, cz), buf.subarray(o, o + this.bytes));
        o += this.bytes;
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Cel waar het oog in staat (voeten ongeveer 1,6 m lager), met een cel speling omhoog en omlaag. */
  private lookup(eye: THREE.Vector3): Uint8Array | null {
    const cx = Math.floor(eye.x / CELL), cz = Math.floor(eye.z / CELL);
    const cy = Math.floor((eye.y - 1.6) / CELL_Y);
    const k = key(cx, cy, cz);
    if (k === this.lastKey) return this.current;
    this.lastKey = k;
    // eigen cel, en die erboven en eronder (springen, bukken, traptreden): alles samen
    let acc: Uint8Array | null = null;
    for (const dy of [0, -1, 1]) {
      const c = this.cells.get(key(cx, cy + dy, cz));
      if (!c) continue;
      if (!acc) acc = new Uint8Array(c);
      else for (let i = 0; i < acc.length; i++) acc[i] |= c[i];
    }
    return acc;
  }

  /** Vaste verzameling vakken in plaats van die van de plek (het titelscherm kijkt van buiten). */
  fixed: Uint8Array | null = null;

  update(eye: THREE.Vector3): void {
    if (!this.cells.size) return;
    const set = this.enabled ? this.fixed ?? this.lookup(eye) : null;
    if (set === this.current && !(set === null && !this.allShown)) return;
    this.current = set;
    const n = this.world.chunkInstances.length;
    if (!set) {
      // buiten elke cel (vliegen, buiten het terrein): alles, alleen frustum culling
      if (!this.allShown) for (let i = 0; i < n; i++) this.world.setChunkVisible(i, true);
      this.allShown = true;
      this.shown = n;
      return;
    }
    this.allShown = false;
    let shown = 0;
    for (let i = 0; i < n; i++) {
      const on = (set[i >> 3] & (1 << (i & 7))) !== 0;
      this.world.setChunkVisible(i, on);
      if (on) shown++;
    }
    this.shown = shown;
  }

  /** Kan een punt (bijv. een docent) nu te zien zijn? (vak van dat punt zichtbaar) */
  isVisible(p: THREE.Vector3): boolean {
    if (!this.current) return true;
    const ci = this.world.chunkAt(p);
    if (ci < 0) return true;
    return (this.current[ci >> 3] & (1 << (ci & 7))) !== 0;
  }
}

// ------------------------------------------------------------------ berekenen (alleen met ?bake)

/**
 * Berekent de zichtbaarheid op deze computer en geeft pvs.bin (ongecomprimeerd) terug.
 * onProgress(0..1) voor de voortgang.
 */
export async function bakeVisibility(world: World, renderer: THREE.WebGLRenderer, onProgress: (f: number, text: string) => void): Promise<Uint8Array> {
  const json = world.pack.json;
  const nChunks = world.chunkInstances.length;
  const bytes = Math.ceil(nChunks / 8);
  const physics = world.physics;
  const [bx0, bz0, bx1, bz1] = json.bounds as number[];

  // 1. plekken waar je kunt staan: per kolom van 1 m alle vloeren met genoeg ruimte erboven
  onProgress(0, "plekken zoeken");
  const points: THREE.Vector3[] = [];
  const from = new THREE.Vector3(), to = new THREE.Vector3();
  for (let x = Math.floor(bx0) - 4 + 0.5; x < bx1 + 4; x += 1) {
    for (let z = Math.floor(bz0) - 4 + 0.5; z < bz1 + 4; z += 1) {
      let top = 40;
      for (let guard = 0; guard < 12; guard++) {
        from.set(x, top, z);
        to.set(x, -12, z);
        const hit = physics.raycast(from, to, 1);
        if (!hit) break;
        const y = hit.point.y;
        if (hit.normal.y > 0.6 || hit.normal.y < -0.6) {
          // ruimte erboven (de speler is 1,7 m)
          const up = physics.raycast(new THREE.Vector3(x, y + 0.05, z), new THREE.Vector3(x, y + 1.8, z), 1);
          if (!up && Math.abs(hit.normal.y) > 0.6) points.push(new THREE.Vector3(x, y, z));
        }
        top = y - 0.05;
      }
    }
  }

  // 2. per cel: de plekken erin
  const cellPts = new Map<string, { c: [number, number, number]; pts: THREE.Vector3[] }>();
  for (const p of points) {
    const c: [number, number, number] = [Math.floor(p.x / CELL), Math.floor(p.y / CELL_Y), Math.floor(p.z / CELL)];
    const k = key(...c);
    let e = cellPts.get(k);
    if (!e) {
      e = { c, pts: [] };
      cellPts.set(k, e);
    }
    e.pts.push(p);
  }

  // 3. tekenen met een kleur per vak
  const scene = new THREE.Scene();
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const S = 64;
  const rt = new THREE.WebGLRenderTarget(S * 6, S, { depthBuffer: true });
  rt.texture.minFilter = rt.texture.magFilter = THREE.NearestFilter;
  // één BatchedMesh met alle vakken, kleur = vaknummer + 1
  let verts = 0, idx = 0, inst = 0;
  for (const list of world.chunkInstances) for (const ci of list) {
    const g = ci.batch;
    void g;
    inst++;
  }
  const geos: { chunk: number; geo: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
  world.chunkGeometries.forEach((list, chunk) => {
    for (const { geo, matrix } of list) {
      verts += geo.attributes.position.count;
      idx += geo.index!.count;
      geos.push({ chunk, geo, m: matrix });
    }
  });
  const bm = new THREE.BatchedMesh(Math.max(1, geos.length), verts, idx, mat);
  bm.perObjectFrustumCulled = true;
  bm.sortObjects = false;
  const col = new THREE.Color();
  for (const g of geos) {
    const gid = bm.addGeometry(g.geo);
    const id = bm.addInstance(gid);
    bm.setMatrixAt(id, g.m);
    const v = g.chunk + 1;
    col.setRGB((v & 255) / 255, ((v >> 8) & 255) / 255, 0);
    bm.setColorAt(id, col);
  }
  void inst;
  scene.add(bm);
  scene.background = new THREE.Color(0, 0, 0);
  const cam = new THREE.PerspectiveCamera(90, 1, 0.05, 300);
  const dirs: [THREE.Vector3, THREE.Vector3][] = [
    [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)],
    [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1)],
  ];
  const pix = new Uint8Array(S * 6 * S * 4);
  const tone = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  const shadows = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  const seen = new Map<string, Uint8Array>();
  const entries = [...cellPts.values()];
  const target = new THREE.Vector3();
  let done = 0;
  for (const e of entries) {
    const bits = new Uint8Array(bytes);
    for (const p of e.pts) {
      for (const h of [1.0, 1.65, 2.2]) {
        cam.position.set(p.x, p.y + h, p.z);
        renderer.setRenderTarget(rt);
        renderer.setScissorTest(true);
        for (let f = 0; f < 6; f++) {
          rt.viewport.set(f * S, 0, S, S);
          rt.scissor.set(f * S, 0, S, S);
          cam.up.copy(dirs[f][1]);
          cam.lookAt(target.copy(cam.position).add(dirs[f][0]));
          cam.updateMatrixWorld();
          renderer.render(scene, cam);
        }
        renderer.setScissorTest(false);
        renderer.readRenderTargetPixels(rt, 0, 0, S * 6, S, pix);
        for (let i = 0; i < pix.length; i += 4) {
          const v = pix[i] + (pix[i + 1] << 8);
          if (v > 0 && v <= nChunks) bits[(v - 1) >> 3] |= 1 << ((v - 1) & 7);
        }
      }
    }
    seen.set(key(...e.c), bits);
    done++;
    if (done % 25 === 0) {
      onProgress(done / entries.length, `${done} van ${entries.length} cellen`);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  renderer.setRenderTarget(null);
  renderer.toneMapping = tone;
  renderer.shadowMap.enabled = shadows;

  // 4. buren erbij (zelfde hoogte): geen vak dat net opduikt als je een stap zet
  const out: Uint8Array[] = [];
  const head = new DataView(new ArrayBuffer(16));
  head.setUint8(0, 80); head.setUint8(1, 86); head.setUint8(2, 83); head.setUint8(3, 49); // PVS1
  head.setUint32(4, seen.size, true);
  head.setUint32(8, bytes, true);
  head.setUint32(12, nChunks, true);
  out.push(new Uint8Array(head.buffer));
  for (const e of entries) {
    const k = key(...e.c);
    const acc = new Uint8Array(seen.get(k)!);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue;
      const nb = seen.get(key(e.c[0] + dx, e.c[1], e.c[2] + dz));
      if (nb) for (let i = 0; i < bytes; i++) acc[i] |= nb[i];
    }
    const c = new DataView(new ArrayBuffer(12));
    c.setInt32(0, e.c[0], true);
    c.setInt32(4, e.c[1], true);
    c.setInt32(8, e.c[2], true);
    out.push(new Uint8Array(c.buffer), acc);
  }
  let len = 0;
  for (const o of out) len += o.length;
  const res = new Uint8Array(len);
  let o = 0;
  for (const a of out) {
    res.set(a, o);
    o += a.length;
  }
  return res;
}
