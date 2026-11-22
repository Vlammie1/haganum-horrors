import * as THREE from "three";
import { Dict, num, str } from "../data";
import { basisAxisAngle, basisFromAxes } from "./batch";
import { BuildingBuilder } from "./builder";

/** Vertaling van scripts/building/stair_builder.gd: bordestrap, rechte trap en wenteltrap. */
const RISE = 0.175;
const SPIRAL_RISE = 0.19;
const RAIL_H = 0.92;
const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;

/** Godot Transform3D: basis (kolommen) + oorsprong. */
class Xf {
  constructor(public basis = new THREE.Matrix3(), public origin = new THREE.Vector3()) {}
  apply(v: THREE.Vector3): THREE.Vector3 {
    return v.clone().applyMatrix3(this.basis).add(this.origin);
  }
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const wrap = (v: number, lo: number, hi: number) => {
  const r = hi - lo;
  return lo + ((((v - lo) % r) + r) % r);
};
const fposmod = (v: number, m: number) => ((v % m) + m) % m;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mul = (a: THREE.Matrix3, b: THREE.Matrix3) => new THREE.Matrix3().multiplyMatrices(a, b);

export class StairBuilder {
  private xf = new Xf();
  private stone = "balustrade";
  private wood = "leuning_hout";

  constructor(private b: BuildingBuilder) {}

  buildAll(): void {
    for (const st of this.b.data.stairs || []) {
      const lo = this.b.levelById(str(st.level, ""));
      const hi = this.b.levelById(str(st.to, ""));
      if (!lo || !hi || lo === hi) continue;
      const e0 = num(lo.elevation, 0), e1 = num(hi.elevation, 0);
      if (e1 <= e0) continue;
      this.b.begin(`trap/${st.id}`, e0);
      const type = str(st.type, "switchback");
      if (type === "spiral") {
        const mids: number[] = [];
        for (const l of this.b.levels) {
          const e = num(l.elevation, 0);
          if (e > e0 + 0.01 && e < e1 - 0.01) mids.push(e - e0);
        }
        this.spiral(st, e1 - e0, mids);
      } else if (type === "straight") this.straight(st, e1 - e0);
      else this.switchback(st, e1 - e0);
    }
  }

  // ---------------------------------------------------------------- bordestrap

  private switchback(st: Dict, rise: number): void {
    const rc: number[] = st.rect;
    const [x0, z0, w, d] = rc;
    const start = str(st.start, w >= d ? "west" : "north");
    const runX = start === "west" || start === "east";
    const L = runX ? w : d;
    const W = runX ? d : w;
    const mat = str(st.material, "traptrede");
    this.xf = this.frame(x0, z0, w, d, start);
    const fw = Math.min(num(st.flight_width, 2.4), (W - 0.3) * 0.5);
    const m = !!st.mirror;
    const V = (v: number) => (m ? W - v : v);
    const S = m ? -1 : 1;
    const va = fw, vb = W - fw;
    const n = Math.max(2, Math.ceil(rise / RISE));
    const r = rise / n;
    const n1 = Math.ceil(n / 2);
    const n2 = n - n1;
    let landing = Math.min(Math.max(num(st.landing, fw + 0.1), 1.2), 3.2);
    let g = Math.min(0.3, (L - landing) / n1);
    if (g < 0.24) {
      landing = Math.max(1, L - n1 * 0.24);
      g = Math.min(0.3, (L - landing) / n1);
    }
    const topU = L - landing;
    const a0 = topU - n1 * g;
    const endU = topU - n2 * g;
    const mid = n1 * r;
    const levelId = str(st.level, ""), toId = str(st.to, "");
    const onHole = (this.b.floorHoles[levelId] || []).some(
      (h) => h[0] < rc[0] + rc[2] && h[0] + h[2] > rc[0] && h[1] < rc[1] + rc[3] && h[1] + h[3] > rc[1],
    );
    const continues = this.stairStartsHere(st);

    for (let i = 0; i < n1; i++) {
      const u = a0 + i * g;
      const top = (i + 1) * r;
      this.lb(mat, true, u, u + g, V(0), V(fw), Math.max(-0.05, top - r - 0.1), top);
      this.lb(mat, false, u - 0.025, u, V(0), V(fw), top - 0.04, top);
    }
    this.slope(mat, true, a0, 0, topU, mid, V(0), V(fw), -0.24, 0);
    this.lb(mat, true, topU, L, 0, W, mid - 0.32, mid);
    this.lb(mat, false, topU - 0.025, topU, 0, W, mid - 0.04, mid);
    for (let j = 0; j < n2; j++) {
      const u1 = topU - j * g;
      const top = mid + (j + 1) * r;
      this.lb(mat, true, u1 - g, u1, V(vb), V(W), top - r - 0.1, top);
      this.lb(mat, false, u1 - g - 0.025, u1 - g, V(vb), V(W), top - 0.04, top);
    }
    this.slope(mat, true, endU, rise - r, topU, mid - r, V(vb), V(W), -0.24, 0);
    if (endU > 0.02) {
      this.lb(mat, true, 0, endU, V(vb), V(W), rise - 0.22, rise);
      this.lb(mat, false, 0, endU, V(vb - 0.025), V(vb), rise - 0.04, rise);
    }
    if (onHole && a0 > 0.02) {
      this.lb(mat, true, 0, a0, V(0), V(fw), -0.22, 0);
      this.railLine(new THREE.Vector2(0, V(va - 0.07)), new THREE.Vector2(a0, V(va - 0.07)), 0, true, true);
    }
    const noseA0 = r;
    this.slopedBalustrade(a0, noseA0, topU, mid, V(va - 0.07), g);
    this.slopedBalustrade(endU, rise, topU, mid, V(vb + 0.07), g);
    this.railLine(new THREE.Vector2(topU + 0.07, V(va - 0.07)), new THREE.Vector2(topU + 0.07, V(vb + 0.07)), mid, true, false);
    this.newel(topU + 0.07, V(va - 0.07), mid);
    this.newel(topU + 0.07, V(vb + 0.07), mid);
    this.newel(a0 - 0.02, V(va - 0.07), 0);
    if (endU > 0.02) this.railLine(new THREE.Vector2(0, V(vb + 0.07)), new THREE.Vector2(endU, V(vb + 0.07)), rise, true, false);
    this.newel(endU, V(vb + 0.07), rise);

    for (const side of [[0, -1, a0, noseA0, topU, mid], [W, 1, endU, rise, topU, mid]]) {
      const vl = V(side[0]);
      const s = side[1] * S;
      const inward = vl - s * 0.07;
      if (this.edgeOpen(levelId, true, vl, s, side[2], side[4])) this.slopedBalustrade(side[2], side[3], side[4], side[5], inward, g);
      else this.wallRail(side[2], side[3], side[4], side[5], vl - s * (this.b.wallT * 0.5 + 0.07), s);
    }
    if (this.edgeOpen(levelId, false, L, 1, 0, W, mid)) this.railLine(new THREE.Vector2(L - 0.07, 0), new THREE.Vector2(L - 0.07, W), mid, true, false);

    const y = rise;
    if (this.edgeOpen(toId, true, 0, -1, 0, L, y)) this.railLine(new THREE.Vector2(0, 0.07), new THREE.Vector2(L, 0.07), y, true, false);
    if (this.edgeOpen(toId, true, W, 1, 0, L, y)) this.railLine(new THREE.Vector2(0, W - 0.07), new THREE.Vector2(L, W - 0.07), y, true, false);
    if (this.edgeOpen(toId, false, L, 1, 0, W, y)) this.railLine(new THREE.Vector2(L - 0.07, 0), new THREE.Vector2(L - 0.07, W), y, true, false);
    if (this.edgeOpen(toId, false, 0, -1, V(va), V(vb), y)) {
      this.railLine(new THREE.Vector2(0.07, V(va - 0.07)), new THREE.Vector2(0.07, V(vb + 0.07)), y, true, false);
      this.newel(0.07, V(vb + 0.07), y);
      this.newel(0.07, V(va - 0.07), y);
    }
    if (!continues && this.edgeOpen(toId, false, 0, -1, V(0), V(va), y)) {
      this.railLine(new THREE.Vector2(0.07, V(0)), new THREE.Vector2(0.07, V(va)), y, true, false);
    }
  }

  // ---------------------------------------------------------------- rechte trap

  private straight(st: Dict, rise: number): void {
    const rc: number[] = st.rect;
    const [, , w, d] = rc;
    const start = str(st.start, w >= d ? "west" : "north");
    const runX = start === "west" || start === "east";
    const L = runX ? w : d;
    const W = runX ? d : w;
    const mat = str(st.material, "traptrede");
    this.xf = this.frame(rc[0], rc[1], w, d, start);
    const n = Math.max(2, Math.ceil(rise / RISE));
    const r = rise / n;
    const bottom = 1.2;
    const topLand = num(st.top_landing, 0.5);
    const g = Math.min(Math.max((L - bottom - topLand) / n, 0.22), 0.32);
    const uEnd = bottom + n * g;
    for (let i = 0; i < n; i++) {
      const u = bottom + i * g;
      const top = (i + 1) * r;
      this.lb(mat, true, u, u + g, 0, W, 0, top);
      this.lb(mat, false, u - 0.025, u, 0, W, top - 0.04, top);
    }
    if (uEnd < L - 0.02) this.lb(mat, true, uEnd, L, 0, W, rise - 0.25, rise);
    const off = this.b.wallT * 0.5 + 0.07;
    if (st.balustrade) {
      this.slopedBalustrade(bottom, r, uEnd, rise, 0.08, g);
      this.newel(bottom - 0.02, 0.08, 0);
    } else this.wallRail(bottom, r, uEnd, rise, off, -1);
    this.wallRail(bottom, r, uEnd, rise, W - off, 1);
  }

  private stairStartsHere(st: Dict): boolean {
    return (this.b.data.stairs || []).some(
      (o: Dict) => o !== st && str(o.level, "") === str(st.to, "") && JSON.stringify(o.rect) === JSON.stringify(st.rect),
    );
  }

  private frame(x0: number, z0: number, w: number, d: number, start: string): Xf {
    switch (start) {
      case "west":
        return new Xf(basisFromAxes(v3(1, 0, 0), UP, v3(0, 0, 1)), v3(x0, 0, z0));
      case "east":
        return new Xf(basisFromAxes(v3(-1, 0, 0), UP, v3(0, 0, -1)), v3(x0 + w, 0, z0 + d));
      case "north":
        return new Xf(basisFromAxes(v3(0, 0, 1), UP, v3(-1, 0, 0)), v3(x0 + w, 0, z0));
      default:
        return new Xf(basisFromAxes(v3(0, 0, -1), UP, v3(1, 0, 0)), v3(x0, 0, z0 + d));
    }
  }

  private edgeOpen(levelId: string, alongU: boolean, line: number, s: number, from: number, to: number, y = 0): boolean {
    const level = this.b.levelById(levelId);
    if (!level) return false;
    for (const f of [0.2, 0.5, 0.8]) {
      const c = lerp(from, to, f);
      const pin = alongU ? v3(c, y, line - s * 0.35) : v3(line - s * 0.35, y, c);
      const pout = alongU ? v3(c, y, line + s * 0.35) : v3(line + s * 0.35, y, c);
      const win = this.xf.apply(pin), wout = this.xf.apply(pout);
      for (const rm of level.rooms || []) {
        if (rm.type === "outdoor") continue;
        const rr = rm.rect || [0, 0, 0, 0];
        if (BuildingBuilder.inRect(rr, win.x, win.z) && BuildingBuilder.inRect(rr, wout.x, wout.z)) return true;
      }
    }
    return false;
  }

  private lb(mat: string, collide: boolean, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number): void {
    const size = v3(Math.abs(u1 - u0), y1 - y0, Math.abs(v1 - v0));
    if (size.x < 0.005 || size.y < 0.005 || size.z < 0.005) return;
    this.b.box(mat, collide, this.xf.apply(v3((u0 + u1) * 0.5, (y0 + y1) * 0.5, (v0 + v1) * 0.5)), size, this.xf.basis);
  }

  private slope(mat: string, collide: boolean, ua: number, ya: number, ub: number, yb: number, v0: number, v1: number, lo: number, hi: number): void {
    if (ub < ua) {
      [ua, ub] = [ub, ua];
      [ya, yb] = [yb, ya];
    }
    const du = ub - ua, dy = yb - ya;
    const length = Math.sqrt(du * du + dy * dy);
    if (length < 0.01) return;
    const theta = Math.atan2(dy, du);
    const thick = (hi - lo) * Math.cos(theta);
    const c = v3((ua + ub) * 0.5, (ya + yb) * 0.5 + (lo + hi) * 0.5, (v0 + v1) * 0.5);
    const basis = mul(this.xf.basis, basisAxisAngle(v3(0, 0, 1), theta));
    this.b.box(mat, collide, this.xf.apply(c), v3(length, thick, Math.abs(v1 - v0)), basis);
  }

  private slopedBalustrade(ua: number, ya: number, ub: number, yb: number, v: number, g: number): void {
    this.slope(this.stone, false, ua, ya, ub, yb, v - 0.09, v + 0.09, -0.5, 0.1);
    this.slope(this.stone, false, ua, ya, ub, yb, v - 0.1, v + 0.1, RAIL_H - 0.02, RAIL_H + 0.07);
    this.slope(this.wood, false, ua, ya, ub, yb, v - 0.05, v + 0.05, RAIL_H + 0.07, RAIL_H + 0.11);
    const theta = Math.abs(Math.atan2(yb - ya, ub - ua));
    const over = (RAIL_H + 0.65) * 0.5 * Math.sin(Math.min(theta, Math.PI - theta));
    const dir = Math.sign(ub - ua);
    if (Math.abs(ub - ua) > 2 * over + 0.1) {
      const t = over / Math.abs(ub - ua);
      this.slope("", true, ua + dir * over, lerp(ya, yb, t), ub - dir * over, lerp(yb, ya, t), v - 0.08, v + 0.08, -0.5, RAIL_H + 0.15);
    }
    const lo = Math.min(ua, ub), hi = Math.max(ua, ub);
    const count = Math.max(1, Math.round((hi - lo) / (g * 0.5)));
    for (let i = 0; i < count; i++) {
      const u = lo + ((i + 0.5) * (hi - lo)) / count;
      const line = lerp(ya, yb, (u - ua) / (ub - ua));
      const y0 = line + 0.08, y1 = line + RAIL_H - 0.02;
      this.lb(this.stone, false, u - 0.035, u + 0.035, v - 0.035, v + 0.035, y0, y1);
      this.lb(this.stone, false, u - 0.055, u + 0.055, v - 0.055, v + 0.055, y0 + 0.1, y0 + 0.32);
    }
  }

  private railLine(p0: THREE.Vector2, p1: THREE.Vector2, y: number, collide: boolean, lowBase: boolean): void {
    const alongU = Math.abs(p1.x - p0.x) >= Math.abs(p1.y - p0.y);
    const a0 = alongU ? Math.min(p0.x, p1.x) : Math.min(p0.y, p1.y);
    const a1 = alongU ? Math.max(p0.x, p1.x) : Math.max(p0.y, p1.y);
    if (a1 - a0 < 0.05) return;
    const line = alongU ? p0.y : p0.x;
    const blk = (s0: number, s1: number, t0: number, t1: number, y0: number, y1: number, mat: string, col: boolean) => {
      if (alongU) this.lb(mat, col, s0, s1, t0, t1, y0, y1);
      else this.lb(mat, col, t0, t1, s0, s1, y0, y1);
    };
    const base = lowBase ? -0.04 : 0;
    blk(a0, a1, line - 0.1, line + 0.1, y + base, y + 0.14, this.stone, collide);
    blk(a0, a1, line - 0.1, line + 0.1, y + RAIL_H - 0.02, y + RAIL_H + 0.07, this.stone, collide);
    blk(a0, a1, line - 0.05, line + 0.05, y + RAIL_H + 0.07, y + RAIL_H + 0.11, this.wood, false);
    if (collide) {
      const c = alongU ? v3((a0 + a1) * 0.5, y + RAIL_H * 0.5, line) : v3(line, y + RAIL_H * 0.5, (a0 + a1) * 0.5);
      const size = alongU ? v3(a1 - a0, RAIL_H, 0.12) : v3(0.12, RAIL_H, a1 - a0);
      this.b.col(this.xf.apply(c), size, this.xf.basis);
    }
    const n = Math.max(1, Math.floor((a1 - a0) / 0.17));
    for (let i = 0; i < n; i++) {
      const c = a0 + ((i + 0.5) * (a1 - a0)) / n;
      blk(c - 0.035, c + 0.035, line - 0.035, line + 0.035, y + 0.14, y + RAIL_H - 0.02, this.stone, false);
      blk(c - 0.055, c + 0.055, line - 0.055, line + 0.055, y + 0.24, y + 0.46, this.stone, false);
    }
  }

  private newel(u: number, v: number, y: number): void {
    this.lb(this.stone, false, u - 0.12, u + 0.12, v - 0.12, v + 0.12, y - 0.3, y + RAIL_H + 0.12);
    this.lb(this.stone, false, u - 0.15, u + 0.15, v - 0.15, v + 0.15, y + RAIL_H + 0.12, y + RAIL_H + 0.2);
  }

  private wallRail(ua: number, ya: number, ub: number, yb: number, v: number, s: number): void {
    this.slope(this.wood, false, ua, ya, ub, yb, v - 0.03, v + 0.03, RAIL_H - 0.06, RAIL_H);
    const lo = Math.min(ua, ub), hi = Math.max(ua, ub);
    const n = Math.max(2, Math.floor((hi - lo) / 1.2) + 1);
    for (let i = 0; i < n; i++) {
      const u = lerp(lo + 0.15, hi - 0.15, i / (n - 1));
      const line = lerp(ya, yb, (u - ua) / (ub - ua));
      this.lb("radiator", false, u - 0.015, u + 0.015, Math.min(v, v + s * 0.08), Math.max(v, v + s * 0.08), line + RAIL_H - 0.09, line + RAIL_H - 0.05);
    }
  }

  // ---------------------------------------------------------------- wenteltrap

  private spiral(st: Dict, rise: number, mids: number[]): void {
    const rc: number[] = st.rect;
    const cx = rc[0] + rc[2] * 0.5, cz = rc[1] + rc[3] * 0.5;
    const halfX = rc[2] * 0.5, halfZ = rc[3] * 0.5;
    const R = Math.min(halfX, halfZ) - 0.18;
    const Rw = R + 0.09;
    const mat = str(st.material, "traptrede");
    const dirs: Record<string, number> = { north: -Math.PI * 0.5, south: Math.PI * 0.5, west: Math.PI, east: 0 };
    const aStart = dirs[str(st.start, "south")] ?? Math.PI * 0.5;
    const aEnd = dirs[str(st.end, str(st.start, "south"))] ?? Math.PI * 0.5;
    let n = Math.max(4, Math.ceil(rise / SPIRAL_RISE));
    if (mids.length) {
      let bestN = n, bestErr = 99;
      for (let cand = n; cand < n + 30; cand++) {
        const rr = rise / cand;
        let err = 0;
        for (const m of mids) err += Math.abs(m / rr - Math.round(m / rr)) * rr;
        if (err < bestErr - 0.001) {
          bestErr = err;
          bestN = cand;
        }
        if (err < 0.01) break;
      }
      n = bestN;
    }
    const r = rise / n;
    const base = fposmod(aEnd - aStart, TAU);
    let turns = Math.max(0, Math.round((n * TAU / 16 - base) / TAU));
    const aMid = dirs[str(st.mid_exit, str(st.end, "east"))] ?? 0;
    if (mids.length) {
      let bestT = turns, bestE = 99;
      for (let t = 0; t < 8; t++) {
        const tot = base + t * TAU;
        if (tot < Math.PI) continue;
        const dTry = tot / n;
        if (dTry < 0.2 || dTry > 0.5) continue;
        let eSum = 0;
        for (const m of mids) {
          const im = Math.round(m / r) - 1;
          eSum += Math.abs(wrap(aStart + (im + 0.5) * dTry - aMid, -Math.PI, Math.PI));
        }
        if (eSum < bestE) {
          bestE = eSum;
          bestT = t;
        }
      }
      turns = bestT;
    }
    let total = base + turns * TAU;
    if (total < Math.PI) total += TAU;
    const da = total / n;
    const exits: number[][] = mids.map((m) => [aStart + (Math.round(m / r) - 1 + 0.5) * da, m]);
    const inner = 0.17;
    const center = v3(cx, 0, cz);
    const yaw = (a: number) => basisAxisAngle(UP, a);

    const stepW = 2 * R * Math.sin(Math.min(da, 1.2) * 0.5) * 1.12;
    for (let i = 0; i < n; i++) {
      const ang = aStart + (i + 0.5) * da;
      const mid = (inner + R) * 0.5;
      const top = (i + 1) * r;
      const hgt = r + 0.12;
      this.b.box(mat, true, v3(cx + Math.cos(ang) * mid, top - hgt * 0.5, cz + Math.sin(ang) * mid), v3(R - inner + 0.05, hgt, stepW), yaw(-ang));
    }
    for (let k = 0; k < 2; k++) this.b.box(this.stone, true, v3(cx, (rise + 1.1) * 0.5, cz), v3(inner * 2, rise + 1.1, inner * 2), yaw(k * Math.PI * 0.25));
    this.b.box(this.stone, false, v3(cx, rise + 1.15, cz), v3(inner * 2.6, 0.1, inner * 2.6));

    const nseg = 32;
    const segW = 2 * (Rw + 0.07) * Math.sin(Math.PI / nseg) * 1.08;
    const deg = (x: number) => (x * Math.PI) / 180;
    for (let k = 0; k < nseg; k++) {
      const phi = ((k + 0.5) * TAU) / nseg;
      const cuts: number[][] = [];
      if (Math.abs(wrap(phi - aStart, -Math.PI, Math.PI)) < deg(46)) cuts.push([0, 2.3]);
      for (const ex of exits) if (Math.abs(wrap(phi - ex[0], -Math.PI, Math.PI)) < deg(40)) cuts.push([ex[1] - 0.2, ex[1] + 2.3]);
      cuts.sort((p, q) => p[0] - q[0]);
      const spans: number[][] = [];
      let cur = 0;
      for (const c of cuts) {
        if (c[0] > cur) spans.push([cur, c[0]]);
        cur = Math.max(cur, c[1]);
      }
      if (cur < rise) spans.push([cur, rise]);
      for (const [y0, y1] of spans) {
        if (y1 - y0 < 0.05) continue;
        this.b.box("trap_muur_rond", true, v3(cx + Math.cos(phi) * Rw, (y0 + y1) * 0.5, cz + Math.sin(phi) * Rw), v3(0.14, y1 - y0, segW), yaw(-phi));
      }
    }

    for (let i = 0; i < n; i++) {
      const t0 = aStart + i * da, t1 = aStart + (i + 1) * da;
      const y0 = (i + 1) * r + RAIL_H - 0.04;
      const y1 = i === n - 1 ? y0 : (i + 2) * r + RAIL_H - 0.04;
      const pa = v3(cx + Math.cos(t0) * (R - 0.04), y0, cz + Math.sin(t0) * (R - 0.04));
      const pb = v3(cx + Math.cos(t1) * (R - 0.04), y1, cz + Math.sin(t1) * (R - 0.04));
      const atExit = exits.some((ex) => Math.abs(wrap(t0 - ex[0], -Math.PI, Math.PI)) < deg(40) && Math.abs(y0 - RAIL_H - ex[1]) < 1);
      const aboveWall = y0 > rise - 0.05;
      if ((Math.abs(wrap(t0 - aStart, -Math.PI, Math.PI)) > deg(46) || y0 > 2.3) && !atExit && !aboveWall) {
        this.beam(this.wood, pa, pb, 0.055);
        if (i % 3 === 0) this.beam("radiator", pa.clone().setY(pa.y - 0.06), v3(cx + Math.cos(t0) * (Rw - 0.07), y0 - 0.06, cz + Math.sin(t0) * (Rw - 0.07)), 0.025);
      }
      const qa = v3(cx + Math.cos(t0) * (inner + 0.1), y0 - 0.05, cz + Math.sin(t0) * (inner + 0.1));
      const qb = v3(cx + Math.cos(t1) * (inner + 0.1), y1 - 0.05, cz + Math.sin(t1) * (inner + 0.1));
      this.beam(this.wood, qa, qb, 0.035);
    }

    const y = rise;
    for (let k = 0; k < nseg; k++) {
      const phi0 = (k * TAU) / nseg, phi1 = ((k + 1) * TAU) / nseg;
      const phi = (phi0 + phi1) * 0.5;
      const rel = wrap(phi - aEnd, -Math.PI, Math.PI);
      if (rel > -deg(62) && rel < deg(4)) continue;
      const pa = v3(cx + Math.cos(phi0) * Rw, y, cz + Math.sin(phi0) * Rw);
      const pb = v3(cx + Math.cos(phi1) * Rw, y, cz + Math.sin(phi1) * Rw);
      const up = (p: THREE.Vector3, h: number) => p.clone().setY(p.y + h);
      this.beam(this.stone, up(pa, 0.07), up(pb, 0.07), 0.16, 0.14);
      this.beam(this.stone, up(pa, RAIL_H + 0.02), up(pb, RAIL_H + 0.02), 0.18, 0.09);
      this.beam(this.wood, up(pa, RAIL_H + 0.09), up(pb, RAIL_H + 0.09), 0.09, 0.05);
      const pm = pa.clone().add(pb).multiplyScalar(0.5);
      this.b.box(this.stone, false, up(pm, RAIL_H * 0.5 + 0.07), v3(0.07, RAIL_H - 0.12, 0.07), yaw(-phi));
      this.b.col(up(pm, RAIL_H * 0.5 + 0.05), v3(0.14, RAIL_H + 0.1, pa.distanceTo(pb) + 0.05), yaw(-phi));
    }
    const dir = v3(Math.cos(aEnd + 0.05), 0, Math.sin(aEnd + 0.05));
    this.xf = new Xf(basisFromAxes(dir, UP, dir.clone().cross(UP)), center);
    this.railLine(new THREE.Vector2(inner + 0.02, 0), new THREE.Vector2(Rw, 0), y, true, false);

    const floorMat = this.roomFloor(str(st.to, ""), center, mat);
    const collarLen = 2 * (Rw + 0.27) * Math.sin(Math.PI / nseg) * 1.06;
    const strip = 0.08;
    const nx = Math.ceil((halfX * 2) / strip);
    const outer = Rw + 0.07;
    for (const yy of [rise, ...mids]) {
      for (let k = 0; k < nseg; k++) {
        const phi = ((k + 0.5) * TAU) / nseg;
        this.b.box(floorMat, true, v3(cx + Math.cos(phi) * (Rw + 0.095), yy - 0.1, cz + Math.sin(phi) * (Rw + 0.095)), v3(0.35, 0.2, collarLen), yaw(-phi));
      }
      for (let i = 0; i < nx; i++) {
        const xa = -halfX + i * strip;
        const xb = Math.min(halfX, xa + strip);
        let m = Math.min(Math.abs(xa), Math.abs(xb));
        if (xa < 0 && xb > 0) m = 0;
        const h = m < outer ? Math.sqrt(outer * outer - m * m) : 0;
        if (halfZ - h < 0.02) continue;
        for (const sgn of [-1, 1]) {
          this.b.box(floorMat, true, v3(cx + (xa + xb) * 0.5, yy - 0.1, cz + (h + halfZ) * 0.5 * sgn), v3(xb - xa, 0.2, halfZ - h));
        }
      }
    }
  }

  private roomFloor(levelId: string, p: THREE.Vector3, fallback: string): string {
    const level = this.b.levelById(levelId);
    for (const rm of level?.rooms || []) if (BuildingBuilder.inRect(rm.rect || [0, 0, 0, 0], p.x, p.z)) return str(rm.floor, fallback);
    return fallback;
  }

  private beam(mat: string, pa: THREE.Vector3, pb: THREE.Vector3, thick: number, tall = -1): void {
    const dir = pb.clone().sub(pa);
    const length = dir.length();
    if (length < 0.01) return;
    const x = dir.clone().divideScalar(length);
    let up = UP.clone().sub(x.clone().multiplyScalar(x.dot(UP)));
    if (up.length() < 0.01) up = v3(1, 0, 0);
    up.normalize();
    const z = x.clone().cross(up);
    this.b.box(mat, false, pa.clone().add(pb).multiplyScalar(0.5), v3(length + thick * 0.5, tall > 0 ? tall : thick, thick), basisFromAxes(x, up, z));
  }
}
