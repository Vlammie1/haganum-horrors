import * as THREE from "three";
import { Dict, num, str } from "../data";
import { MaterialRegistry } from "../render/materials";
import { Batch, Colliders, basisAxisAngle, basisFromAxes } from "./batch";

/**
 * Bouwt de wereld uit data/building.json, zoals scripts/building/building_builder.gd in Godot.
 * Alles is een doos (box) met materiaal en eventueel botsing. Dozen worden per brok
 * (ruimte, trap, ramen per verdieping) samengevoegd tot één mesh.
 */
export const SIDES = ["north", "south", "west", "east"] as const;
const GLASS = new Set(["nachtglas", "glas"]);
const UP = new THREE.Vector3(0, 1, 0);

export interface Opening {
  kind: "door" | "window";
  axis: string;
  x: number;
  z: number;
  width: number;
  y0: number;
  y1: number;
  frame?: string;
  glass?: string;
}

export interface LampDef {
  pos: THREE.Vector3;
  fixture: string;
  state: string;
  group: string;
  color: THREE.Color;
  energy: number;
  range: number;
  rot: number;
  hang: number;
  shadow: boolean;
}

export interface DoorDef {
  def: Dict;
  pos: THREE.Vector3;
  axis: string;
  width: number;
  height: number;
  matId: number;
  elev: number;
}

export interface SignDef {
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  works: boolean;
}

/** Eenvoudig deterministisch toeval (zelfde zaad = zelfde uitkomst). */
export class Rng {
  private s: number;
  constructor(seed: number | string) {
    let h = 2166136261;
    const text = String(seed);
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    this.s = h >>> 0 || 1;
  }
  next(): number {
    let x = this.s;
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    this.s = x;
    return x / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
}

export class BuildingBuilder {
  data: Dict;
  defaults: Dict;
  wallT: number;
  reg: MaterialRegistry;
  batches = new Map<string, Batch>();
  glass = new Map<string, Batch>();
  colliders = new Colliders();
  lamps: LampDef[] = [];
  doors: DoorDef[] = [];
  signs: SignDef[] = [];
  floorHoles: Record<string, number[][]> = {};
  ceilingHoles: Record<string, number[][]> = {};
  errors: string[] = [];
  boxCount = 0;

  /** Huidige brok en verdiepingshoogte (alles in _box is relatief aan deze hoogte). */
  private chunk = "";
  elev = 0;

  constructor(data: Dict, reg: MaterialRegistry) {
    this.data = data;
    this.reg = reg;
    this.defaults = data.defaults || {};
    this.wallT = num(this.defaults.wall_thickness, 0.25);
  }

  get levels(): Dict[] {
    return this.data.levels || [];
  }

  levelById(id: string): Dict | null {
    return this.levels.find((l) => str(l.id, "") === id) || null;
  }

  begin(chunk: string, elev: number): void {
    this.chunk = chunk;
    this.elev = elev;
  }

  /** Een doos: wereld-x/z, y relatief aan de huidige verdieping. */
  box(mat: string, collide: boolean, center: THREE.Vector3, size: THREE.Vector3, basis?: THREE.Matrix3): void {
    if (size.x < 0.001 || size.y < 0.001 || size.z < 0.001) return;
    const c = new THREE.Vector3(center.x, center.y + this.elev, center.z);
    if (mat) {
      this.boxCount++;
      const glass = GLASS.has(mat);
      const map = glass ? this.glass : this.batches;
      const key = glass ? `glas@${this.elev}` : this.chunk;
      let b = map.get(key);
      if (!b) {
        b = new Batch();
        map.set(key, b);
      }
      b.box(glass ? 0 : this.reg.id(mat), this.elev, c, size, basis);
    }
    if (collide) this.colliders.box(c, size, basis);
  }

  /** Alleen botsing, zonder beeld. */
  col(center: THREE.Vector3, size: THREE.Vector3, basis?: THREE.Matrix3): void {
    this.box("", true, center, size, basis);
  }

  build(): void {
    this.computeHoles();
    for (const level of this.levels) this.buildLevel(level);
  }

  levelPoint(levelId: string, xz: number[], y = 0): THREE.Vector3 {
    const l = this.levelById(levelId);
    return new THREE.Vector3(xz[0], num(l?.elevation, 0) + y, xz[1]);
  }

  // ------------------------------------------------------------ gaten voor trappen

  private computeHoles(): void {
    for (const st of this.data.stairs || []) {
      const lo = this.levelById(str(st.level, ""));
      const hi = this.levelById(str(st.to, ""));
      if (!lo || !hi || st.holes === false) continue;
      const e0 = num(lo.elevation, 0), e1 = num(hi.elevation, 0);
      for (const l of this.levels) {
        const e = num(l.elevation, 0);
        const id = str(l.id, "");
        if (e > e0 + 0.01 && e <= e1 + 0.01) (this.floorHoles[id] ||= []).push(st.rect);
        if (e >= e0 - 0.01 && e < e1 - 0.01) (this.ceilingHoles[id] ||= []).push(st.rect);
      }
    }
  }

  static subtractRects(base: number[], holes: number[][]): number[][] {
    let pieces = [base];
    for (const h of holes) {
      const hx0 = h[0], hz0 = h[1], hx1 = h[0] + h[2], hz1 = h[1] + h[3];
      const next: number[][] = [];
      for (const p of pieces) {
        const [x0, z0, x1, z1] = p;
        if (hx1 <= x0 || hx0 >= x1 || hz1 <= z0 || hz0 >= z1) {
          next.push(p);
          continue;
        }
        if (hz0 > z0) next.push([x0, z0, x1, hz0]);
        if (hz1 < z1) next.push([x0, hz1, x1, z1]);
        const mz0 = Math.max(z0, hz0), mz1 = Math.min(z1, hz1);
        if (hx0 > x0) next.push([x0, mz0, hx0, mz1]);
        if (hx1 < x1) next.push([hx1, mz0, x1, mz1]);
      }
      pieces = next;
    }
    return pieces;
  }

  private slab(mat: string, x0: number, z0: number, w: number, d: number, y: number, holes: number[][]): void {
    for (const p of BuildingBuilder.subtractRects([x0, z0, x0 + w, z0 + d], holes)) {
      const pw = p[2] - p[0], pd = p[3] - p[1];
      if (pw > 0.01 && pd > 0.01) this.box(mat, true, new THREE.Vector3(p[0] + pw * 0.5, y, p[1] + pd * 0.5), new THREE.Vector3(pw, 0.2, pd));
    }
  }

  static inHoles(holes: number[][] | undefined, x: number, z: number): boolean {
    return (holes || []).some((h) => x > h[0] && x < h[0] + h[2] && z > h[1] && z < h[1] + h[3]);
  }

  static inRect(rc: number[], x: number, z: number): boolean {
    return x > rc[0] && x < rc[0] + rc[2] && z > rc[1] && z < rc[1] + rc[3];
  }

  // ------------------------------------------------------------ verdiepingen

  private buildLevel(level: Dict): void {
    const elev = num(level.elevation, 0);
    const openings = this.collectOpenings(level);
    for (const room of level.rooms || []) this.buildRoom(room, level, openings);
    for (const d of level.doors || []) this.addDoor(d, elev);
    this.begin(`ramen@${level.id}`, elev);
    this.buildWindows(openings, level.rooms || []);
    for (const l of level.lights || []) this.addLamp(l, level);
    for (const l of this.autoLights(level)) this.addLamp(l, level);
    if (level.emergency_lights !== false) this.emergencySigns(level);
  }

  collectOpenings(level: Dict): Opening[] {
    const out: Opening[] = [];
    for (const d of level.doors || []) {
      const at = d.at || [0, 0];
      out.push({
        kind: "door", axis: str(d.axis, "x"), x: at[0], z: at[1],
        width: num(d.width, num(this.defaults.door_width, 1)), y0: 0, y1: num(d.height, num(this.defaults.door_height, 2.15)),
      });
    }
    for (const w of level.windows || []) {
      const at = w.at || [0, 0];
      const axis = str(w.axis, "x");
      const count = num(w.count, 1), step = num(w.step, 2.5);
      for (let i = 0; i < count; i++) {
        out.push({
          kind: "window", axis, x: at[0] + (axis === "x" ? step * i : 0), z: at[1] + (axis === "z" ? step * i : 0),
          width: num(w.width, 1.3), y0: num(w.sill, 1), y1: num(w.top, 3), frame: str(w.frame, "kozijn"), glass: str(w.glass, "nachtglas"),
        });
      }
    }
    return out;
  }

  private buildRoom(room: Dict, level: Dict, openings: Opening[]): void {
    const [x0, z0, w, d] = room.rect || [0, 0, 4, 4];
    const elev = num(level.elevation, 0);
    let h = num(room.height, num(level.height, 3.2));
    const ceiling: Dict = room.ceiling || { type: "flat" };
    let ctype = str(ceiling.type, "flat");
    const openSides: string[] = room.open_sides || [];
    const wallMat = str(room.wall, "pleister");
    const floorMat = str(room.floor, "planken");
    const ceilMat = str(ceiling.material, "plafond");
    const levelId = str(level.id, "");
    this.begin(`ruimte@${levelId}/${room.id}`, elev);
    if (room.type === "outdoor") {
      ctype = "none";
      h = num(room.height, 2.6);
    }
    if (room.floor_slab !== false) this.slab(floorMat, x0, z0, w, d, -0.1, this.floorHoles[levelId] || []);
    const knee = num(ceiling.knee_height, h);
    const ridge = num(ceiling.ridge_height, h);
    const ridgeAxis = str(ceiling.ridge_axis, "x");
    for (const side of SIDES) {
      if (openSides.includes(side)) continue;
      let wallH = h;
      if (ctype === "pitched") {
        const alongRidge = (side === "north" || side === "south") === (ridgeAxis === "x");
        wallH = alongRidge ? knee : ridge;
      }
      this.buildWall(side, x0, z0, w, d, wallH, wallMat, openings);
    }
    for (const side of room.balustrade || []) {
      this.balustrade(String(side), x0, z0, w, d, (room.balustrade_gaps || {})[String(side)] || []);
    }
    if (ctype === "flat") this.slab(ceilMat, x0, z0, w, d, h + 0.1, this.ceilingHoles[levelId] || []);
    else if (ctype === "pitched") this.pitchedRoof(ceiling, x0, z0, w, d, knee, ridge);
  }

  private buildWall(side: string, x0: number, z0: number, w: number, d: number, wallH: number, mat: string, openings: Opening[]): void {
    const t = this.wallT;
    const alongX = side === "north" || side === "south";
    let line = 0, center = 0, a = 0, b = 0;
    if (side === "north") { line = z0; center = z0 + t * 0.5; a = x0; b = x0 + w; }
    else if (side === "south") { line = z0 + d; center = z0 + d - t * 0.5; a = x0; b = x0 + w; }
    else if (side === "west") { line = x0; center = x0 + t * 0.5; a = z0 + t; b = z0 + d - t; }
    else { line = x0 + w; center = x0 + w - t * 0.5; a = z0 + t; b = z0 + d - t; }

    const holes: number[][] = [];
    for (const o of openings) {
      if ((o.axis === "x") !== alongX) continue;
      const across = alongX ? o.z : o.x;
      const along = alongX ? o.x : o.z;
      if (Math.abs(across - line) > t + 0.01 || along < a || along > b) continue;
      holes.push([along - o.width * 0.5, along + o.width * 0.5, o.y0, Math.min(o.y1, wallH)]);
    }
    holes.sort((p, q) => p[0] - q[0]);
    let cursor = a;
    const solid: number[][] = [];
    for (const hole of holes) {
      this.wallPiece(alongX, center, cursor, hole[0], 0, wallH, mat);
      this.wallPiece(alongX, center, hole[0], hole[1], 0, hole[2], mat);
      this.wallPiece(alongX, center, hole[0], hole[1], hole[3], wallH, mat);
      solid.push([cursor, hole[0]]);
      if (hole[2] > 0.3) solid.push([hole[0], hole[1], hole[2]]);
      cursor = hole[1];
    }
    this.wallPiece(alongX, center, cursor, b, 0, wallH, mat);
    solid.push([cursor, b]);

    // plint en lambriseringslijst
    const mdef = this.reg.def(mat);
    const inward = side === "north" || side === "west" ? 1 : -1;
    const face = center + inward * t * 0.5;
    const hasDado = mdef.dado ?? mdef.pattern === "wainscot";
    const dadoY = hasDado ? num(mdef.wainscot_height, 0) : 0;
    for (const seg of solid) {
      const [s0, s1] = seg;
      if (s1 - s0 < 0.05) continue;
      const topLimit = seg.length > 2 ? seg[2] : 99;
      if (mdef.plinth !== false && topLimit >= 99) this.trim(alongX, face, inward, s0, s1, 0.06, 0.12, 0.018, "plint");
      if (dadoY > 0 && dadoY < topLimit && dadoY < wallH) this.trim(alongX, face, inward, s0, s1, dadoY + 0.03, 0.06, 0.03, "lijst");
    }
  }

  private wallPiece(alongX: boolean, center: number, s: number, e: number, y0: number, y1: number, mat: string): void {
    if (e - s < 0.01 || y1 - y0 < 0.01) return;
    const mid = (s + e) * 0.5;
    const pos = alongX ? new THREE.Vector3(mid, (y0 + y1) * 0.5, center) : new THREE.Vector3(center, (y0 + y1) * 0.5, mid);
    const size = alongX ? new THREE.Vector3(e - s, y1 - y0, this.wallT) : new THREE.Vector3(this.wallT, y1 - y0, e - s);
    this.box(mat, true, pos, size);
  }

  private trim(alongX: boolean, face: number, inward: number, s0: number, s1: number, y: number, h: number, depth: number, mat: string): void {
    const mid = (s0 + s1) * 0.5;
    const c = face + inward * depth * 0.5;
    if (alongX) this.box(mat, false, new THREE.Vector3(mid, y, c), new THREE.Vector3(s1 - s0, h, depth));
    else this.box(mat, false, new THREE.Vector3(c, y, mid), new THREE.Vector3(depth, h, s1 - s0));
  }

  private pitchedRoof(c: Dict, x0: number, z0: number, w: number, d: number, knee: number, ridge: number): void {
    const mat = str(c.material, "plafond");
    const beamMat = str(c.beam_material, "balk");
    const alongX = str(c.ridge_axis, "x") === "x";
    const t = this.wallT;
    const span = alongX ? d : w;
    const length = alongX ? w : d;
    const run = span * 0.5 - t;
    const rise = ridge - knee;
    const slopeLen = Math.sqrt(run * run + rise * rise);
    const angle = Math.atan2(rise, run);
    const thick = 0.15;
    const spacing = num(c.beam_spacing, 3);
    const count = Math.floor((length - 1) / spacing);
    const start = (length - count * spacing) * 0.5;
    const corner = new THREE.Vector3(x0, knee, z0);
    const sky: Dict = c.skylights || {};
    const skySize: number[] = sky.size || [0.9, 1.3];
    const skyEvery = num(sky.every, 2);
    const skyAt = num(sky.at, 0.45);
    const skySides: string[] = sky.sides || [];
    const BACK = new THREE.Vector3(0, 0, 1), RIGHT = new THREE.Vector3(1, 0, 0);

    for (const sgn of [-1, 1]) {
      const sideName = sgn < 0 ? (alongX ? "north" : "west") : alongX ? "south" : "east";
      const U0 = alongX ? RIGHT.clone() : BACK.clone();
      const horiz = (alongX ? BACK : RIGHT).clone().multiplyScalar(-sgn);
      const V = horiz.multiplyScalar(Math.cos(angle)).add(UP.clone().multiplyScalar(Math.sin(angle))).normalize();
      const foot = corner.clone().add((alongX ? BACK : RIGHT).clone().multiplyScalar(sgn < 0 ? t : span - t));
      let U = U0.clone();
      let N = V.clone().cross(U);
      if (N.y < 0) {
        U = U.negate();
        N = N.negate();
      }
      const basis = basisFromAxes(U, N, V);
      const holes: number[][] = [];
      if (skySides.includes(sideName)) {
        for (let i = 0; i < count; i++) {
          if (i % skyEvery !== 0) continue;
          const uc = start + spacing * (i + 0.5);
          const vc = slopeLen * skyAt;
          holes.push([uc - skySize[0] * 0.5, uc + skySize[0] * 0.5, vc - skySize[1] * 0.5, vc + skySize[1] * 0.5]);
        }
      }
      const piece = (u0: number, u1: number, v0: number, v1: number, m: string, th: number, col: boolean) => {
        if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return;
        const center = foot.clone()
          .add(U0.clone().multiplyScalar((u0 + u1) * 0.5))
          .add(V.clone().multiplyScalar((v0 + v1) * 0.5))
          .add(N.clone().multiplyScalar(th * 0.5));
        this.box(m, col, center, new THREE.Vector3(u1 - u0, th, v1 - v0), basis);
      };
      let cursor = 0;
      for (const hole of holes) {
        piece(cursor, hole[0], 0, slopeLen + 0.2, mat, thick, true);
        piece(hole[0], hole[1], 0, hole[2], mat, thick, true);
        piece(hole[0], hole[1], hole[3], slopeLen + 0.2, mat, thick, true);
        piece(hole[0], hole[1], hole[2], hole[3], str(sky.glass, "nachtglas"), 0.03, false);
        const fm = str(sky.frame, "kozijn");
        piece(hole[0] - 0.06, hole[0], hole[2], hole[3], fm, 0.2, false);
        piece(hole[1], hole[1] + 0.06, hole[2], hole[3], fm, 0.2, false);
        cursor = hole[1];
      }
      piece(cursor, length, 0, slopeLen + 0.2, mat, thick, true);
      if (c.beams !== false) {
        for (let i = 0; i <= count; i++) {
          const p = start + i * spacing;
          const center = foot.clone().add(U0.clone().multiplyScalar(p)).add(V.clone().multiplyScalar(slopeLen * 0.5)).sub(N.clone().multiplyScalar(0.1));
          this.box(beamMat, false, center, new THREE.Vector3(0.16, 0.2, slopeLen), basis);
        }
      }
    }
    if (c.beams === false) return;
    const tieY = knee + rise * num(c.tie_height, 0.5);
    const inset = ((tieY - knee) / rise) * run;
    const tieLen = span - 2 * t - 2 * inset;
    const braceY = tieY + (ridge - tieY) * 0.55;
    const braceOff = ((ridge - braceY) / rise) * run;
    for (let i = 0; i <= count; i++) {
      const p = start + i * spacing;
      const mid = alongX ? new THREE.Vector3(x0 + p, 0, z0 + d * 0.5) : new THREE.Vector3(x0 + w * 0.5, 0, z0 + p);
      const across = alongX ? BACK : RIGHT;
      this.box(beamMat, false, mid.clone().setY(tieY), alongX ? new THREE.Vector3(0.18, 0.22, tieLen) : new THREE.Vector3(tieLen, 0.22, 0.18));
      this.box(beamMat, false, mid.clone().setY((tieY + ridge) * 0.5), new THREE.Vector3(0.16, ridge - tieY, 0.16));
      for (const s of [-1, 1]) {
        const a = mid.clone().setY(tieY + 0.1);
        const bp = mid.clone().add(across.clone().multiplyScalar(braceOff * s)).setY(braceY);
        const dir = bp.clone().sub(a);
        const yAxis = dir.clone().normalize();
        const xAxis = alongX ? RIGHT.clone() : BACK.clone();
        const zAxis = xAxis.clone().cross(yAxis).normalize();
        this.box(beamMat, false, a.clone().add(bp).multiplyScalar(0.5), new THREE.Vector3(0.12, dir.length(), 0.12), basisFromAxes(xAxis, yAxis, zAxis));
      }
    }
    this.box(beamMat, false, new THREE.Vector3(x0 + w * 0.5, ridge - 0.12, z0 + d * 0.5), alongX ? new THREE.Vector3(w, 0.22, 0.18) : new THREE.Vector3(0.18, 0.22, d));
  }

  private balustrade(side: string, x0: number, z0: number, w: number, d: number, gaps: number[][]): void {
    const alongX = side === "north" || side === "south";
    const line = side === "north" ? z0 : side === "south" ? z0 + d : side === "west" ? x0 : x0 + w;
    let a0 = (alongX ? x0 : z0) + this.wallT * 0.5;
    let a1 = (alongX ? x0 + w : z0 + d) - this.wallT * 0.5;
    let pieces: number[][] = [[a0, a1]];
    for (const g of gaps) {
      const next: number[][] = [];
      for (const p of pieces) {
        if (g[1] <= p[0] || g[0] >= p[1]) next.push(p);
        else {
          if (g[0] > p[0]) next.push([p[0], g[0]]);
          if (g[1] < p[1]) next.push([g[1], p[1]]);
        }
      }
      pieces = next;
    }
    for (const p of pieces) {
      [a0, a1] = p;
      const length = a1 - a0;
      if (length <= 0.2) continue;
      const mid = (a0 + a1) * 0.5;
      const at = (a: number, y: number) => (alongX ? new THREE.Vector3(a, y, line) : new THREE.Vector3(line, y, a));
      const sz = (l: number, h: number, t: number) => (alongX ? new THREE.Vector3(l, h, t) : new THREE.Vector3(t, h, l));
      this.box("balustrade", false, at(mid, 0.08), sz(length, 0.16, 0.3));
      this.box("balustrade", false, at(mid, 0.97), sz(length, 0.1, 0.26));
      this.box("leuning_hout", false, at(mid, 1.05), sz(length, 0.06, 0.12));
      const n = Math.floor(length / 0.26);
      for (let i = 0; i < n; i++) this.box("balustrade", false, at(a0 + ((i + 0.5) * length) / n, 0.54), sz(0.08, 0.76, 0.08));
      this.col(at(mid, 0.6), sz(length, 1.2, 0.3));
    }
  }

  // ------------------------------------------------------------ ramen

  static insideRoom(rooms: Dict[], x: number, z: number): boolean {
    return rooms.some((r) => BuildingBuilder.inRect(r.rect || [0, 0, 0, 0], x, z));
  }

  private buildWindows(openings: Opening[], rooms: Dict[]): void {
    const t = this.wallT;
    for (const o of openings) {
      if (o.kind !== "window") continue;
      const alongX = o.axis === "x";
      const nx = alongX ? 0 : 1, nz = alongX ? 1 : 0;
      if (!BuildingBuilder.insideRoom(rooms, o.x + nx * 0.6, o.z + nz * 0.6) && !BuildingBuilder.insideRoom(rooms, o.x - nx * 0.6, o.z - nz * 0.6)) continue;
      const c = new THREE.Vector3(o.x, (o.y0 + o.y1) * 0.5, o.z);
      const wdt = o.width, hgt = o.y1 - o.y0, depth = t * 2;
      const f = o.frame || "kozijn";
      const parts: [number[], number[]][] = [
        [[0, hgt * 0.5 - 0.04, 0], [wdt, 0.08, depth]],
        [[0, -hgt * 0.5 + 0.04, 0], [wdt, 0.08, depth + 0.1]],
        [[-wdt * 0.5 + 0.04, 0, 0], [0.08, hgt, depth]],
        [[wdt * 0.5 - 0.04, 0, 0], [0.08, hgt, depth]],
        [[0, 0, 0], [0.06, hgt, 0.08]],
        [[0, hgt * 0.18, 0], [wdt, 0.06, 0.08]],
      ];
      for (const [off, size] of parts) {
        const o3 = alongX ? new THREE.Vector3(off[0], off[1], off[2]) : new THREE.Vector3(off[2], off[1], off[0]);
        const s3 = alongX ? new THREE.Vector3(size[0], size[1], size[2]) : new THREE.Vector3(size[2], size[1], size[0]);
        this.box(f, false, c.clone().add(o3), s3);
      }
      this.box(o.glass || "nachtglas", false, c, alongX ? new THREE.Vector3(wdt, hgt, 0.02) : new THREE.Vector3(0.02, hgt, wdt));
      this.col(c, alongX ? new THREE.Vector3(wdt, hgt, 0.2) : new THREE.Vector3(0.2, hgt, wdt));
      for (const sgn of [-1, 1]) {
        if (!BuildingBuilder.insideRoom(rooms, o.x + nx * sgn * 0.6, o.z + nz * sgn * 0.6)) continue;
        const face = new THREE.Vector3(o.x + nx * sgn * t, 0, o.z + nz * sgn * t);
        const n = new THREE.Vector3(nx * sgn, 0, nz * sgn);
        this.box("kozijn", false, face.clone().addScaledVector(n, 0.08).setY(o.y0 + 0.02), alongX ? new THREE.Vector3(wdt + 0.12, 0.04, 0.2) : new THREE.Vector3(0.2, 0.04, wdt + 0.12));
        if (o.y0 >= 0.75) this.radiator(face.clone().addScaledVector(n, 0.09), Math.min(wdt, 1.4), Math.min(o.y0 - 0.3, 0.6), alongX);
      }
    }
  }

  private radiator(base: THREE.Vector3, width: number, height: number, alongX: boolean): void {
    const y0 = 0.12;
    const count = Math.floor(width / 0.06);
    for (let i = 0; i < count; i++) {
      const off = -width * 0.5 + ((i + 0.5) * width) / count;
      const p = base.clone().add(alongX ? new THREE.Vector3(off, y0 + height * 0.5, 0) : new THREE.Vector3(0, y0 + height * 0.5, off));
      this.box("radiator", false, p, alongX ? new THREE.Vector3(0.035, height, 0.09) : new THREE.Vector3(0.09, height, 0.035));
    }
    for (const yy of [y0 + 0.03, y0 + height - 0.03]) {
      this.box("radiator", false, base.clone().setY(yy), alongX ? new THREE.Vector3(width, 0.04, 0.05) : new THREE.Vector3(0.05, 0.04, width));
    }
  }

  // ------------------------------------------------------------ deuren

  private addDoor(def: Dict, elev: number): void {
    if (def.opening) return;
    const at = def.at || [0, 0];
    this.doors.push({
      def,
      pos: new THREE.Vector3(at[0], elev, at[1]),
      axis: str(def.axis, "x"),
      width: num(def.width, num(this.defaults.door_width, 1)),
      height: num(def.height, num(this.defaults.door_height, 2.15)),
      matId: this.reg.id(str(def.material, str(this.defaults.door_material, "deur"))),
      elev,
    });
  }

  // ------------------------------------------------------------ lampen

  private autoLights(level: Dict): Dict[] {
    if (level.auto_lights === false) return [];
    const placed: Dict[] = level.lights || [];
    const out: Dict[] = [];
    const h = num(level.height, 3.6);
    const rng = new Rng(str(level.id, ""));
    for (const room of level.rooms || []) {
      const [x0, z0, w, d] = room.rect || [0, 0, 1, 1];
      const hasLight = placed.some((l) => BuildingBuilder.inRect([x0, z0, w, d], (l.at || [0, 0])[0], (l.at || [0, 0])[1]));
      const t = str(room.type, "room");
      if (hasLight || t === "outdoor" || t === "exam_attic") continue;
      if (str((room.ceiling || {}).type, "flat") === "none") continue;
      const rh = num(room.height, h);
      const pts: number[][] = [];
      let fixture = "tube";
      let shadowEvery = 2;
      if (t === "corridor" || t === "stairwell") {
        fixture = "dome";
        const longX = w >= d;
        const length = longX ? w : d;
        const n = Math.max(1, Math.round(length / 6));
        const shift = t === "stairwell" ? ((num(level.index, 0) % 3) - 1) * 0.8 : 0;
        for (let i = 0; i < n; i++) {
          const f = (i + 0.5) / n;
          pts.push([x0 + (longX ? f * w : w * 0.5 + shift), z0 + (longX ? d * 0.5 + shift : f * d)]);
        }
      } else if (t === "hall") {
        fixture = "globe";
        const nx = Math.max(1, Math.floor(w / 5)), nz = Math.max(1, Math.floor(d / 5));
        for (let gx = 0; gx < nx; gx++) for (let gz = 0; gz < nz; gz++) pts.push([x0 + ((gx + 0.5) * w) / nx, z0 + ((gz + 0.5) * d) / nz]);
      } else if (w * d > 60) {
        const nx = Math.max(2, Math.round(w / 4.5)), nz = Math.max(2, Math.round(d / 4.5));
        shadowEvery = 5;
        for (let gx = 0; gx < nx; gx++) for (let gz = 0; gz < nz; gz++) pts.push([x0 + ((gx + 0.5) * w) / nx, z0 + ((gz + 0.5) * d) / nz]);
      } else if (w * d > 20) {
        pts.push([x0 + w * 0.5, z0 + d * 0.33], [x0 + w * 0.5, z0 + d * 0.67]);
      } else {
        pts.push([x0 + w * 0.5, z0 + d * 0.5]);
      }
      pts.forEach((p, i) => {
        const roll = rng.next();
        const state = roll < 0.05 ? "flicker" : roll < 0.12 ? "dead" : "on";
        out.push({
          at: [p[0], p[1], rh - (fixture === "dome" ? 1.0 : 0.12)], fixture, state,
          group: state === "flicker" && rng.next() < 0.5 ? "" : "blackout",
          hang: 0.9, energy: 1, range: 8, shadow: i % shadowEvery === 0,
          rot: w >= d ? 0 : 90, color: fixture === "tube" ? "#f3efe6" : "#ffe2b8",
        });
      });
    }
    return out;
  }

  private ceilingAbove(level: Dict, x: number, z: number): number {
    const e0 = num(level.elevation, 0);
    const sorted = [...this.levels].sort((p, q) => num(p.elevation, 0) - num(q.elevation, 0));
    for (const l of sorted) {
      const e = num(l.elevation, 0);
      if (e < e0 - 0.01) continue;
      for (const r of l.rooms || []) {
        if (r.type === "outdoor" || str((r.ceiling || {}).type, "flat") === "none") continue;
        if (BuildingBuilder.inRect(r.rect || [0, 0, 0, 0], x, z) && !BuildingBuilder.inHoles(this.ceilingHoles[str(l.id, "")], x, z)) {
          return e + num(r.height, num(l.height, 3.2));
        }
      }
    }
    return Infinity;
  }

  private addLamp(def: Dict, level: Dict): void {
    const at = def.at || [0, 0, 3];
    const elev = num(level.elevation, 0);
    const y = at.length > 2 ? at[2] : num(level.height, 3.2) - 0.4;
    const fixture = str(def.fixture, "bulb");
    let hang = num(def.hang, 0.9);
    if (["dome", "bulb", ""].includes(fixture) && BuildingBuilder.inHoles(this.ceilingHoles[str(level.id, "")], at[0], at[1])) {
      const top = this.ceilingAbove(level, at[0], at[1]);
      if (top === Infinity) return;
      hang = top - elev - y;
    }
    this.lamps.push({
      pos: new THREE.Vector3(at[0], elev + y, at[1]),
      fixture, state: str(def.state, "on"), group: str(def.group, ""),
      color: new THREE.Color(str(def.color, "#ffd194")), energy: num(def.energy, 1), range: num(def.range, 8),
      rot: num(def.rot, 0), hang, shadow: def.shadow !== false,
    });
  }

  // ------------------------------------------------------------ noodverlichting

  static roomTypeAt(rooms: Dict[], x: number, z: number): string {
    const r = rooms.find((rm) => BuildingBuilder.inRect(rm.rect || [0, 0, 0, 0], x, z));
    return r ? str(r.type, "") : "";
  }

  private emergencySigns(level: Dict): void {
    const rooms: Dict[] = level.rooms || [];
    const rng = new Rng(str(level.id, "") + "11");
    const done = new Set<string>();
    this.begin(`nood@${level.id}`, num(level.elevation, 0));
    for (const d of level.doors || []) {
      if (d.opening) continue;
      const at = d.at || [0, 0];
      const axis = str(d.axis, "x");
      const nx = axis === "x" ? 0 : 1, nz = axis === "x" ? 1 : 0;
      const dh = num(d.height, num(this.defaults.door_height, 2.15));
      for (const sgn of [-1, 1]) {
        const rt = BuildingBuilder.roomTypeAt(rooms, at[0] + nx * sgn * 0.6, at[1] + nz * sgn * 0.6);
        if (!["corridor", "stairwell", "hall"].includes(rt)) continue;
        const key = `${at[0].toFixed(1)}_${at[1].toFixed(1)}_${sgn}`;
        if (done.has(key)) continue;
        done.add(key);
        const n = new THREE.Vector3(nx * sgn, 0, nz * sgn);
        const pos = new THREE.Vector3(at[0], dh + 0.24, at[1]).addScaledVector(n, this.wallT + 0.05);
        const basis = basisFromAxes(UP.clone().cross(n), UP, n);
        this.box("lijst", false, pos.clone().addScaledVector(n, -0.02), new THREE.Vector3(0.38, 0.16, 0.05), basis);
        this.signs.push({ pos: pos.clone().setY(pos.y + this.elev), normal: n, works: rng.next() > 0.08 });
      }
    }
  }

  /** Draaiing om de y-as als basis (Godot: Basis(Vector3.UP, a)). */
  static yaw(a: number): THREE.Matrix3 {
    return basisAxisAngle(UP, a);
  }
}
