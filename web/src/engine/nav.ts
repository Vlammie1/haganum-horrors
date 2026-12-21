import * as THREE from "three";
import { G } from "./core";

/**
 * Navigatie zoals Godot's NavigationServer3D, maar alleen wat het spel gebruikt:
 * - het net komt uit world.pack (`nav`: hoekpunten en bolle veelhoeken, door Godot gebakken);
 * - `map_get_closest_point`, `map_get_path` (A* over de veelhoeken, dan een trekkoord door de
 *   doorgangen), `map_get_random_point`;
 * - `NavigationAgent3D`: pad volgen, doel bereikt, opnieuw zoeken als het doel verschuift of als
 *   de agent te ver van zijn pad raakt.
 * Is het doel niet bereikbaar, dan eindigt het pad (net als in Godot) op het bereikbare stuk net
 * dat het dichtst bij het doel ligt.
 */
export interface NavData {
  verts: number[];
  polys: number[][];
  cell: number;
  agent_radius: number;
  agent_height?: number;
}

/** Rastermaat (m) voor het zoeken van de dichtstbijzijnde veelhoek. */
const GRID = 2;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Vector3();

/** Dichtste punt op driehoek abc bij p (Ericson, Real-Time Collision Detection 5.1.5). */
function closestOnTri(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const acx = c.x - a.x, acy = c.y - a.y, acz = c.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return out.copy(a);
  const bpx = p.x - b.x, bpy = p.y - b.y, bpz = p.z - b.z;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return out.copy(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return out.set(a.x + abx * v, a.y + aby * v, a.z + abz * v);
  }
  const cpx = p.x - c.x, cpy = p.y - c.y, cpz = p.z - c.z;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return out.copy(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return out.set(a.x + acx * w, a.y + acy * w, a.z + acz * w);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return out.set(b.x + (c.x - b.x) * w, b.y + (c.y - b.y) * w, b.z + (c.z - b.z) * w);
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return out.set(a.x + abx * v + acx * w, a.y + aby * v + acy * w, a.z + abz * v + acz * w);
}

/** Dichtste punt op lijnstuk ab bij p. */
function closestOnSeg(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  let t = l2 > 1e-12 ? ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return out.set(a.x + dx * t, a.y + dy * t, a.z + dz * t);
}

/** > 0 als b links ligt van de richting o naar a (van boven gezien, y omhoog, -z vooruit). */
function side(o: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  return (a.z - o.z) * (b.x - o.x) - (a.x - o.x) * (b.z - o.z);
}

const same = (a: THREE.Vector3, b: THREE.Vector3) => a.distanceToSquared(b) < 1e-8;

/** Eenvoudige binaire hoop op f-waarde. */
class Heap {
  ids: number[] = [];
  f: number[] = [];
  clear(): void {
    this.ids.length = 0;
    this.f.length = 0;
  }
  get size(): number {
    return this.ids.length;
  }
  push(id: number, f: number): void {
    const ids = this.ids, fs = this.f;
    let i = ids.length;
    ids.push(id);
    fs.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fs[p] <= f) break;
      ids[i] = ids[p];
      fs[i] = fs[p];
      i = p;
    }
    ids[i] = id;
    fs[i] = f;
  }
  pop(): number {
    const ids = this.ids, fs = this.f;
    const top = ids[0];
    const lastId = ids.pop()!;
    const lastF = fs.pop()!;
    const n = ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && fs[c + 1] < fs[c]) c++;
        if (fs[c] >= lastF) break;
        ids[i] = ids[c];
        fs[i] = fs[c];
        i = c;
      }
      ids[i] = lastId;
      fs[i] = lastF;
    }
    return top;
  }
}

export class NavMesh {
  readonly v: THREE.Vector3[] = [];
  readonly polys: number[][];
  /** per veelhoek: buren en de twee hoekpunten van de gedeelde rand */
  readonly nb: { to: number; a: number; b: number }[][];
  readonly centroid: THREE.Vector3[] = [];
  readonly bmin: THREE.Vector3[] = [];
  readonly bmax: THREE.Vector3[] = [];
  /** oppervlakte per veelhoek (voor willekeurige punten) */
  readonly area: Float64Array;
  private gx0 = 0;
  private gz0 = 0;
  private gw = 0;
  private gh = 0;
  private grid: number[][] = [];
  // A*-werkgeheugen (per veelhoek), met een stempel in plaats van leegmaken
  private stamp: Uint32Array;
  private closed: Uint32Array;
  private gen = 1;
  private g: Float64Array;
  private parent: Int32Array;
  private entry: Float32Array;
  private heap = new Heap();
  private visitStamp: Uint32Array;
  private visitGen = 1;
  /** Godot: map_get_iteration_id (0 = nog geen net) */
  iteration = 0;
  /** tijd (ms) die de paden dit beeld kostten; zie NavigationAgent3D */
  spentMs = 0;

  constructor(public data: NavData) {
    const vs = data.verts;
    for (let i = 0; i < vs.length; i += 3) this.v.push(new THREE.Vector3(vs[i], vs[i + 1], vs[i + 2]));
    this.polys = data.polys;
    const n = this.polys.length;
    this.nb = Array.from({ length: n }, () => []);
    this.area = new Float64Array(n);
    // hoekpunten op dezelfde plek tellen als één (randen van buren delen dan dezelfde sleutel)
    const canon = new Map<string, number>();
    const cid = new Int32Array(this.v.length);
    this.v.forEach((p, i) => {
      const k = `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${Math.round(p.z * 100)}`;
      let c = canon.get(k);
      if (c === undefined) {
        c = canon.size;
        canon.set(k, c);
      }
      cid[i] = c;
    });
    const edges = new Map<number, [number, number, number][]>();
    const M = canon.size + 1;
    let minx = Infinity, minz = Infinity, maxx = -Infinity, maxz = -Infinity;
    for (let p = 0; p < n; p++) {
      const poly = this.polys[p];
      const c = new THREE.Vector3();
      const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
      const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      for (const i of poly) {
        c.add(this.v[i]);
        lo.min(this.v[i]);
        hi.max(this.v[i]);
      }
      c.divideScalar(poly.length);
      this.centroid.push(c);
      this.bmin.push(lo);
      this.bmax.push(hi);
      minx = Math.min(minx, lo.x);
      minz = Math.min(minz, lo.z);
      maxx = Math.max(maxx, hi.x);
      maxz = Math.max(maxz, hi.z);
      let ar = 0;
      for (let k = 1; k + 1 < poly.length; k++) {
        _a.subVectors(this.v[poly[k]], this.v[poly[0]]);
        _b.subVectors(this.v[poly[k + 1]], this.v[poly[0]]);
        ar += _c.crossVectors(_a, _b).length() * 0.5;
      }
      this.area[p] = ar;
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k], b = poly[(k + 1) % poly.length];
        const ca = cid[a], cb = cid[b];
        if (ca === cb) continue;
        const key = Math.min(ca, cb) * M + Math.max(ca, cb);
        let list = edges.get(key);
        if (!list) edges.set(key, (list = []));
        list.push([p, a, b]);
      }
    }
    for (const list of edges.values()) {
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const [p, a, b] = list[i];
          const [q] = list[j];
          if (p === q) continue;
          this.nb[p].push({ to: q, a, b });
          this.nb[q].push({ to: p, a: list[j][1], b: list[j][2] });
        }
    }
    // raster voor het zoeken
    if (n > 0) {
      this.gx0 = Math.floor(minx / GRID);
      this.gz0 = Math.floor(minz / GRID);
      this.gw = Math.floor(maxx / GRID) - this.gx0 + 1;
      this.gh = Math.floor(maxz / GRID) - this.gz0 + 1;
      this.grid = Array.from({ length: this.gw * this.gh }, () => []);
      for (let p = 0; p < n; p++) {
        const x0 = Math.floor(this.bmin[p].x / GRID) - this.gx0, x1 = Math.floor(this.bmax[p].x / GRID) - this.gx0;
        const z0 = Math.floor(this.bmin[p].z / GRID) - this.gz0, z1 = Math.floor(this.bmax[p].z / GRID) - this.gz0;
        for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.grid[z * this.gw + x].push(p);
      }
      this.iteration = 1;
    }
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.g = new Float64Array(n);
    this.parent = new Int32Array(n);
    this.entry = new Float32Array(n * 3);
    this.visitStamp = new Uint32Array(n);
  }

  /** Dichtste punt op veelhoek p bij q (in 3D). */
  closestOnPoly(p: number, q: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const poly = this.polys[p];
    let best = Infinity;
    const v0 = this.v[poly[0]];
    for (let k = 1; k + 1 < poly.length; k++) {
      closestOnTri(q, v0, this.v[poly[k]], this.v[poly[k + 1]], _q);
      const d = _q.distanceToSquared(q);
      if (d < best) {
        best = d;
        out.copy(_q);
      }
    }
    return out;
  }

  /** Dichtstbijzijnde veelhoek en punt; -1 als het net leeg is. */
  closest(q: THREE.Vector3, out: THREE.Vector3): number {
    const n = this.polys.length;
    if (n === 0) {
      out.set(0, 0, 0);
      return -1;
    }
    this.visitGen++;
    if (this.visitGen > 0xfffffff0) {
      this.visitStamp.fill(0);
      this.visitGen = 1;
    }
    const vg = this.visitGen;
    let best = Infinity;
    let bestP = -1;
    const cx = Math.floor(q.x / GRID) - this.gx0;
    const cz = Math.floor(q.z / GRID) - this.gz0;
    const maxR = Math.max(this.gw, this.gh) + Math.max(Math.abs(cx), Math.abs(cz));
    const tmp = new THREE.Vector3();
    for (let r = 0; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) {
        const z = cz + dz;
        if (z < 0 || z >= this.gh) continue;
        const edge = dz === -r || dz === r;
        for (let dx = -r; dx <= r; dx += edge ? 1 : 2 * r) {
          const x = cx + dx;
          if (x >= 0 && x < this.gw) {
            for (const p of this.grid[z * this.gw + x]) {
              if (this.visitStamp[p] === vg) continue;
              this.visitStamp[p] = vg;
              // snel afwijzen met de omhullende doos
              const lo = this.bmin[p], hi = this.bmax[p];
              const ex = Math.max(lo.x - q.x, 0, q.x - hi.x);
              const ey = Math.max(lo.y - q.y, 0, q.y - hi.y);
              const ez = Math.max(lo.z - q.z, 0, q.z - hi.z);
              if (ex * ex + ey * ey + ez * ez >= best) continue;
              this.closestOnPoly(p, q, tmp);
              const d = tmp.distanceToSquared(q);
              if (d < best) {
                best = d;
                bestP = p;
                out.copy(tmp);
              }
            }
          }
          if (r === 0) break;
        }
      }
      // alles buiten ring r ligt minstens r rastervakken weg
      const reach = r * GRID;
      if (bestP >= 0 && best <= reach * reach) break;
    }
    return bestP;
  }

  /** Godot: map_get_closest_point */
  map_get_closest_point(q: THREE.Vector3): THREE.Vector3 {
    const out = new THREE.Vector3();
    this.closest(q, out);
    return out;
  }

  /** Godot: map_get_random_point (niet gelijkmatig: eerst een willekeurige veelhoek). */
  map_get_random_point(_layers = 1, uniformly = false): THREE.Vector3 {
    const n = this.polys.length;
    if (n === 0) return new THREE.Vector3();
    let p = Math.floor(Math.random() * n);
    if (uniformly) {
      let total = 0;
      for (let i = 0; i < n; i++) total += this.area[i];
      let r = Math.random() * total;
      for (p = 0; p < n - 1; p++) {
        r -= this.area[p];
        if (r <= 0) break;
      }
    }
    const poly = this.polys[p];
    // willekeurige driehoek van de waaier (naar oppervlakte), dan een punt daarin
    const tris: number[] = [];
    let sum = 0;
    for (let k = 1; k + 1 < poly.length; k++) {
      _a.subVectors(this.v[poly[k]], this.v[poly[0]]);
      _b.subVectors(this.v[poly[k + 1]], this.v[poly[0]]);
      sum += _c.crossVectors(_a, _b).length();
      tris.push(sum);
    }
    let r = Math.random() * sum;
    let k = 0;
    while (k < tris.length - 1 && r > tris[k]) k++;
    let u = Math.random(), w = Math.random();
    if (u + w > 1) {
      u = 1 - u;
      w = 1 - w;
    }
    const a = this.v[poly[0]], b = this.v[poly[k + 1]], c = this.v[poly[k + 2]];
    return new THREE.Vector3().copy(a).addScaledVector(_a.subVectors(b, a), u).addScaledVector(_b.subVectors(c, a), w);
  }

  /**
   * Godot: map_get_path(map, from, to, optimize). Begint op het dichtste punt van het net bij
   * from. Is to niet bereikbaar, dan eindigt het pad op het bereikbare stuk net dat het dichtst
   * bij to ligt. Leeg als from niet op of bij het net ligt.
   */
  map_get_path(from: THREE.Vector3, to: THREE.Vector3, optimize = true): THREE.Vector3[] {
    const t0 = performance.now();
    const res = this.findPath(from, to, optimize);
    this.spentMs += performance.now() - t0;
    return res;
  }

  private findPath(from: THREE.Vector3, to: THREE.Vector3, optimize: boolean): THREE.Vector3[] {
    const sp = new THREE.Vector3();
    const ep = new THREE.Vector3();
    const s = this.closest(from, sp);
    const e = this.closest(to, ep);
    if (s < 0) return [];
    if (s === e) return [sp, ep];
    this.gen++;
    if (this.gen > 0xfffffff0) {
      this.stamp.fill(0);
      this.closed.fill(0);
      this.gen = 1;
    }
    const gen = this.gen;
    const heap = this.heap;
    heap.clear();
    const ent = this.entry;
    const open = (p: number, g: number, par: number, x: number, y: number, z: number) => {
      this.stamp[p] = gen;
      this.g[p] = g;
      this.parent[p] = par;
      ent[p * 3] = x;
      ent[p * 3 + 1] = y;
      ent[p * 3 + 2] = z;
      const dx = x - ep.x, dy = y - ep.y, dz = z - ep.z;
      heap.push(p, g + Math.sqrt(dx * dx + dy * dy + dz * dz));
    };
    open(s, 0, -1, sp.x, sp.y, sp.z);
    let found = false;
    const pos = new THREE.Vector3();
    const pt = new THREE.Vector3();
    while (heap.size) {
      const cur = heap.pop();
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      if (cur === e) {
        found = true;
        break;
      }
      pos.set(ent[cur * 3], ent[cur * 3 + 1], ent[cur * 3 + 2]);
      const gc = this.g[cur];
      for (const l of this.nb[cur]) {
        if (this.closed[l.to] === gen) continue;
        closestOnSeg(pos, this.v[l.a], this.v[l.b], pt);
        const ng = gc + pos.distanceTo(pt);
        if (this.stamp[l.to] !== gen || ng < this.g[l.to]) open(l.to, ng, cur, pt.x, pt.y, pt.z);
      }
    }
    let target = e;
    if (!found) {
      // het bereikbare stuk net dat het dichtst bij het doel ligt
      let best = Infinity;
      target = s;
      const tmp = new THREE.Vector3();
      for (let p = 0; p < this.polys.length; p++) {
        if (this.closed[p] !== gen) continue;
        // snel afwijzen met de omhullende doos
        const lo = this.bmin[p], hi = this.bmax[p];
        const ex = Math.max(lo.x - to.x, 0, to.x - hi.x);
        const ey = Math.max(lo.y - to.y, 0, to.y - hi.y);
        const ez = Math.max(lo.z - to.z, 0, to.z - hi.z);
        if (ex * ex + ey * ey + ez * ez >= best) continue;
        this.closestOnPoly(p, to, tmp);
        const d = tmp.distanceToSquared(to);
        if (d < best) {
          best = d;
          target = p;
          ep.copy(tmp);
        }
      }
      if (target === s) return [sp, ep];
    }
    // veelhoeken van begin tot eind
    const chain: number[] = [];
    for (let p = target; p >= 0; p = this.parent[p]) chain.push(p);
    chain.reverse();
    if (!optimize) {
      const out = [sp];
      for (let i = 1; i < chain.length; i++) out.push(new THREE.Vector3(ent[chain[i] * 3], ent[chain[i] * 3 + 1], ent[chain[i] * 3 + 2]));
      out.push(ep);
      return out;
    }
    return this.funnel(chain, sp, ep);
  }

  /** Trekkoord door de doorgangen tussen de veelhoeken (simple stupid funnel). */
  private funnel(chain: number[], start: THREE.Vector3, end: THREE.Vector3): THREE.Vector3[] {
    const left: THREE.Vector3[] = [start];
    const right: THREE.Vector3[] = [start];
    const mid = new THREE.Vector3();
    for (let i = 0; i + 1 < chain.length; i++) {
      const p = chain[i], q = chain[i + 1];
      const l = this.nb[p].find((x) => x.to === q)!;
      const a = this.v[l.a], b = this.v[l.b];
      mid.addVectors(a, b).multiplyScalar(0.5);
      // a links van de lijn van het midden van p naar het midden van de rand?
      if (side(this.centroid[p], mid, a) > 0) {
        left.push(a);
        right.push(b);
      } else {
        left.push(b);
        right.push(a);
      }
    }
    left.push(end);
    right.push(end);
    const pts: THREE.Vector3[] = [start.clone()];
    let apex = start, L = start, R = start;
    let ai = 0, li = 0, ri = 0;
    const n = left.length;
    for (let i = 1; i < n; i++) {
      const l = left[i], r = right[i];
      // rechterkant naar binnen?
      if (side(apex, R, r) >= 0) {
        if (same(apex, R) || side(apex, L, r) < 0) {
          R = r;
          ri = i;
        } else {
          // over de linkerkant heen: die hoek wordt het nieuwe beginpunt
          apex = L;
          ai = li;
          if (!same(pts[pts.length - 1], apex)) pts.push(apex.clone());
          L = R = apex;
          li = ri = ai;
          i = ai;
          continue;
        }
      }
      // linkerkant naar binnen?
      if (side(apex, L, l) <= 0) {
        if (same(apex, L) || side(apex, R, l) > 0) {
          L = l;
          li = i;
        } else {
          apex = R;
          ai = ri;
          if (!same(pts[pts.length - 1], apex)) pts.push(apex.clone());
          L = R = apex;
          li = ri = ai;
          i = ai;
          continue;
        }
      }
    }
    if (!same(pts[pts.length - 1], end)) pts.push(end.clone());
    return pts;
  }
}

let _nav: NavMesh | null = null;

/** Het navigatienet van de wereld (uit world.pack), één keer opgebouwd. */
export function nav(): NavMesh {
  if (!_nav) {
    const d = (G.world?.pack?.json?.nav ?? { verts: [], polys: [], cell: 0.15, agent_radius: 0.3 }) as NavData;
    _nav = new NavMesh(d);
    // rekentijd per beeld bijhouden (voor de agents)
    G.add({
      always: true,
      process: () => {
        _nav!.spentMs = 0;
      },
    });
  }
  return _nav;
}

/** Godot: NavigationServer3D, voor zover het spel het gebruikt. */
export const NavigationServer3D = {
  map_get_closest_point: (_map: unknown, p: THREE.Vector3): THREE.Vector3 => nav().map_get_closest_point(p),
  map_get_path: (_map: unknown, from: THREE.Vector3, to: THREE.Vector3, optimize = true): THREE.Vector3[] => nav().map_get_path(from, to, optimize),
  map_get_random_point: (_map: unknown, layers = 1, uniformly = false): THREE.Vector3 => nav().map_get_random_point(layers, uniformly),
  map_get_iteration_id: (_map?: unknown): number => nav().iteration,
};

/** Zoveel ms per beeld mogen de agents samen aan paden besteden; daarna wacht een agent een beeld. */
const PATH_BUDGET_MS = 4;

/**
 * Godot: NavigationAgent3D (zonder ontwijken; de docenten gebruiken dat niet). Hangt aan een
 * Object3D waarvan `position` de wereldplek is (de docent hangt direct in de scène).
 */
export class NavigationAgent3D {
  path_desired_distance = 1;
  target_desired_distance = 1;
  radius = 0.5;
  height = 1;
  path_max_distance = 5;
  private _target = new THREE.Vector3();
  private path: THREE.Vector3[] = [];
  private idx = 0;
  private finished = true;
  private dirty = false;
  private reached = false;

  constructor(public owner: THREE.Object3D) {}

  get target_position(): THREE.Vector3 {
    return this._target;
  }

  set target_position(p: THREE.Vector3) {
    this._target.copy(p);
    this.dirty = true;
    this.finished = false;
    this.reached = false;
  }

  /** Godot: get_current_navigation_path */
  get_current_navigation_path(): THREE.Vector3[] {
    return this.path;
  }

  /** Het stuk pad dat nog gelopen moet worden. */
  remaining_path(): THREE.Vector3[] {
    return this.path.slice(this.idx);
  }

  private repath(): boolean {
    const n = nav();
    if (n.spentMs > PATH_BUDGET_MS) return false;
    this.path = n.map_get_path(this.owner.position, this._target, true);
    this.idx = this.path.length > 1 ? 1 : 0;
    this.dirty = false;
    return true;
  }

  /** Te ver van het stuk pad waar de agent op zit (Godot: path_max_distance)? */
  private offPath(o: THREE.Vector3): boolean {
    if (this.path.length < 2 || this.idx === 0) return false;
    closestOnSeg(o, this.path[this.idx - 1], this.path[this.idx], _q);
    return _q.distanceTo(o) > this.path_max_distance;
  }

  /** Godot: get_next_path_position. Schuift door naar het volgende punt als dit dichtbij is. */
  get_next_path_position(): THREE.Vector3 {
    const o = this.owner.position;
    if (this.finished && !this.dirty) return this.path.length ? this.path[this.path.length - 1] : o;
    if (this.dirty || this.offPath(o)) {
      if (!this.repath() && !this.path.length) return o;
    }
    if (!this.path.length) {
      this.finished = true;
      return o;
    }
    while (o.distanceTo(this.path[this.idx]) < this.path_desired_distance) {
      if (this.idx >= this.path.length - 1) {
        this.finished = true;
        this.reached = o.distanceTo(this._target) < this.target_desired_distance;
        break;
      }
      this.idx++;
    }
    return this.path[this.idx];
  }

  /** Godot: is_navigation_finished */
  is_navigation_finished(): boolean {
    return this.finished && !this.dirty;
  }

  /** Godot: is_target_reached */
  is_target_reached(): boolean {
    return this.reached;
  }

  /** Godot: is_target_reachable */
  is_target_reachable(): boolean {
    if (!this.path.length) return false;
    return this.path[this.path.length - 1].distanceTo(this._target) <= this.target_desired_distance;
  }
}
