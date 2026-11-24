import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";

/**
 * Botsing en kijkstralen, zoals Godot's fysica maar alleen wat het spel gebruikt:
 * - vast: alle botsvormen van de wereld (dozen en driehoeken uit world.pack) in één BVH,
 *   met per driehoek de botslaag (collision_layer van het StaticBody3D in Godot);
 * - beweeglijk: dozen die aan een Object3D hangen (deurbladen, kastdeuren, hekken, de wekker).
 *
 * Lagen zijn bitmaskers zoals in Godot: laag 1 = 1, laag 2 = 2, laag 3 = 4, laag 4 = 8.
 */
export interface Hit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  layer: number;
  /** de doos die geraakt werd (null bij de vaste wereld) */
  box: DynBox | null;
  /** driehoek van de vaste wereld (BVH-index; -1 of ontbreekt bij een doos), zie surfaceOf */
  tri?: number;
}

export class DynBox {
  /** halve maat in lokale assen van `node` (na `local`) */
  half = new THREE.Vector3();
  /** plek van de doos binnen node */
  local = new THREE.Matrix4();
  world = new THREE.Matrix4();
  inv = new THREE.Matrix4();
  enabled = true;
  center = new THREE.Vector3();
  radius = 0;
  /** waar de doos bij hoort (deur, kast): voor E en voor docenten */
  owner: unknown = null;
  constructor(public node: THREE.Object3D, local: THREE.Matrix4, half: THREE.Vector3, public layer: number) {
    this.local.copy(local);
    this.half.copy(half);
    this.radius = half.length();
    this.update();
  }
  /** Na het bewegen van node (of een ouder): nieuwe wereldstand. */
  update(): void {
    this.node.updateWorldMatrix(true, false);
    this.world.multiplyMatrices(this.node.matrixWorld, this.local);
    this.inv.copy(this.world).invert();
    this.center.setFromMatrixPosition(this.world);
    const s = new THREE.Vector3().setFromMatrixScale(this.world);
    this.radius = this.half.clone().multiply(s).length();
  }
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _ray = new THREE.Ray();
const _box = new THREE.Box3();
const _seg = new THREE.Line3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _m3 = new THREE.Matrix3();
const _n = new THREE.Vector3();

export class Physics {
  bvh: MeshBVH;
  /** botslaag per driehoek van de BVH */
  triLayer: Uint32Array;
  dyn: DynBox[] = [];
  geometry: THREE.BufferGeometry;
  /** aantal vaste dozen (hun driehoeken komen eerst, 12 per doos) */
  private nBox = 0;
  /** vloersoort per oorspronkelijke driehoek (index in surfaceNames), zie setSurfaces */
  private triSurf: Uint8Array | null = null;
  private surfaceNames: string[] = [""];

  constructor(boxes: Float32Array, tris: { layer: number; tris: Float32Array }[]) {
    const nBox = boxes.length / 13;
    this.nBox = nBox;
    let nTri = nBox * 12;
    for (const t of tris) nTri += t.tris.length / 9;
    const pos = new Float32Array(nTri * 9);
    const layer = new Uint32Array(nTri);
    let o = 0;
    let ti = 0;
    // 12 driehoeken per doos uit middelpunt en drie halve assen
    const F = [
      [1, 1, 1, 1, -1, 1, 1, -1, -1, 1, 1, -1], // +x
      [-1, 1, -1, -1, -1, -1, -1, -1, 1, -1, 1, 1], // -x
      [-1, 1, -1, -1, 1, 1, 1, 1, 1, 1, 1, -1], // +y
      [-1, -1, 1, -1, -1, -1, 1, -1, -1, 1, -1, 1], // -y
      [-1, 1, 1, -1, -1, 1, 1, -1, 1, 1, 1, 1], // +z
      [1, 1, -1, 1, -1, -1, -1, -1, -1, -1, 1, -1], // -z
    ];
    const corner = (b: number, sx: number, sy: number, sz: number, out: number[]) => {
      const i = b * 13;
      out[0] = boxes[i] + boxes[i + 3] * sx + boxes[i + 6] * sy + boxes[i + 9] * sz;
      out[1] = boxes[i + 1] + boxes[i + 4] * sx + boxes[i + 7] * sy + boxes[i + 10] * sz;
      out[2] = boxes[i + 2] + boxes[i + 5] * sx + boxes[i + 8] * sy + boxes[i + 11] * sz;
    };
    const q: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let b = 0; b < nBox; b++) {
      const l = boxes[b * 13 + 12];
      for (const f of F) {
        for (let k = 0; k < 4; k++) corner(b, f[k * 3], f[k * 3 + 1], f[k * 3 + 2], q[k]);
        for (const [a, c, d] of [[0, 1, 2], [0, 2, 3]]) {
          pos.set(q[a], o); pos.set(q[c], o + 3); pos.set(q[d], o + 6);
          o += 9;
          layer[ti++] = l;
        }
      }
    }
    for (const t of tris) {
      this.triCounts.push(t.tris.length / 9);
      pos.set(t.tris, o);
      o += t.tris.length;
      for (let k = 0; k < t.tris.length / 9; k++) layer[ti++] = t.layer;
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    // de BVH herschikt driehoeken via een index; laag per driehoek volgt via die index
    const idx = new Uint32Array(nTri * 3);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    this.geometry.setIndex(new THREE.BufferAttribute(idx, 1));
    this.bvh = new MeshBVH(this.geometry, { maxLeafTris: 8 });
    this.triLayer = layer;
  }

  /** Laag van driehoek i (na het herschikken door de BVH: eerste hoekpunt / 3). */
  layerOf(tri: number): number {
    const idx = this.geometry.index!.array as Uint32Array;
    return this.triLayer[Math.floor(idx[tri * 3] / 3)];
  }

  addBox(node: THREE.Object3D, local: THREE.Matrix4, half: THREE.Vector3, layer: number, owner: unknown = null): DynBox {
    const b = new DynBox(node, local, half, layer);
    b.owner = owner;
    this.dyn.push(b);
    return b;
  }

  removeBox(b: DynBox): void {
    const i = this.dyn.indexOf(b);
    if (i >= 0) this.dyn.splice(i, 1);
  }

  /** Eerste raak van `from` naar `to` (Godot: intersect_ray). exclude: dozen of eigenaars om over te slaan. */
  raycast(from: THREE.Vector3, to: THREE.Vector3, mask = 0xffffffff, exclude: unknown[] = []): Hit | null {
    const dir = _v.subVectors(to, from);
    const len = dir.length();
    if (len < 1e-6) return null;
    dir.divideScalar(len);
    _ray.set(from, dir);
    let best: Hit | null = null;
    // vast: alle driehoeken langs de straal, de dichtstbijzijnde met een passende laag
    const hits = this.bvh.raycast(_ray, THREE.DoubleSide, 0, len);
    for (const h of hits) {
      if (h.faceIndex === undefined || h.faceIndex === null) continue;
      const l = this.layerOf(h.faceIndex);
      if (!(l & mask)) continue;
      if (!best || h.distance < best.distance) {
        best = { point: h.point.clone(), normal: h.face ? h.face.normal.clone() : new THREE.Vector3(0, 1, 0), distance: h.distance, layer: l, box: null, tri: h.faceIndex };
      }
    }
    for (const b of this.dyn) {
      if (!b.enabled || !(b.layer & mask)) continue;
      if (exclude.includes(b) || (b.owner && exclude.includes(b.owner))) continue;
      // snelle afwijzing met een bol
      _w.subVectors(b.center, from);
      const along = _w.dot(dir);
      if (along < -b.radius || along > len + b.radius) continue;
      if (_w.lengthSq() - along * along > b.radius * b.radius) continue;
      const t = this.rayBox(b, from, dir, len);
      if (t !== null && (!best || t.distance < best.distance)) best = t;
    }
    return best;
  }

  private rayBox(b: DynBox, from: THREE.Vector3, dir: THREE.Vector3, len: number): Hit | null {
    const o = _a.copy(from).applyMatrix4(b.inv);
    const d = _b.copy(dir).multiplyScalar(len).transformDirection(b.inv).multiplyScalar(1);
    // transformDirection normaliseert; schaal terugzetten via een tweede punt
    const end = _p1.copy(from).addScaledVector(dir, len).applyMatrix4(b.inv);
    d.subVectors(end, o);
    let tmin = 0, tmax = 1;
    let axis = -1, sign = 1;
    for (let i = 0; i < 3; i++) {
      const oi = o.getComponent(i), di = d.getComponent(i), h = b.half.getComponent(i);
      if (Math.abs(di) < 1e-9) {
        if (oi < -h || oi > h) return null;
        continue;
      }
      let t0 = (-h - oi) / di, t1 = (h - oi) / di;
      let s = -1;
      if (t0 > t1) {
        const tmp = t0; t0 = t1; t1 = tmp; s = 1;
      }
      if (t0 > tmin) {
        tmin = t0; axis = i; sign = s;
      }
      tmax = Math.min(tmax, t1);
      if (tmin > tmax) return null;
    }
    if (axis < 0) return null; // begint in de doos
    const n = new THREE.Vector3().setComponent(axis, sign);
    _m3.getNormalMatrix(b.world);
    n.applyMatrix3(_m3).normalize();
    return { point: from.clone().addScaledVector(dir, tmin * len), normal: n, distance: tmin * len, layer: b.layer, box: b };
  }

  /**
   * Duwt een staande capsule (as van `bottom` naar `top`, straal r) uit alles in `mask`.
   * Geeft de verplaatsing terug (horizontaal als `flat`), en vult `normals` met de
   * richtingen waarin geduwd werd (voor glijden langs muren).
   */
  // floorCos: driehoeken die minstens zo vlak liggen (|normaal.y| >= floorCos) slaat hij over;
  // vloeren en hellingen doet de speler zelf (zoals is_on_floor in Godot)
  pushCapsule(bottom: THREE.Vector3, top: THREE.Vector3, r: number, mask: number, flat = true, normals?: THREE.Vector3[], exclude: unknown[] = [], floorCos = 2): THREE.Vector3 {
    const total = new THREE.Vector3();
    _seg.start.copy(bottom);
    _seg.end.copy(top);
    for (let iter = 0; iter < 3; iter++) {
      let pushed = false;
      _box.makeEmpty();
      _box.expandByPoint(_seg.start);
      _box.expandByPoint(_seg.end);
      _box.min.addScalar(-r);
      _box.max.addScalar(r);
      this.bvh.shapecast({
        intersectsBounds: (box) => box.intersectsBox(_box),
        intersectsTriangle: (tri, i) => {
          if (!(this.layerOf(i) & mask)) return false;
          if (floorCos <= 1 && Math.abs(tri.getNormal(_n).y) >= floorCos) return false;
          const dist = tri.closestPointToSegment(_seg, _p1, _p2);
          if (dist < r) {
            const dir = _p2.clone().sub(_p1);
            if (flat) dir.y = 0;
            if (dir.lengthSq() < 1e-10) {
              tri.getNormal(dir);
              if (flat) dir.y = 0;
              if (dir.lengthSq() < 1e-10) return false;
            }
            dir.normalize();
            const depth = r - dist;
            _seg.start.addScaledVector(dir, depth);
            _seg.end.addScaledVector(dir, depth);
            total.addScaledVector(dir, depth);
            normals?.push(dir);
            pushed = true;
          }
          return false;
        },
      });
      for (const b of this.dyn) {
        if (!b.enabled || !(b.layer & mask)) continue;
        if (exclude.includes(b) || (b.owner && exclude.includes(b.owner))) continue;
        if (b.center.distanceTo(_seg.start) > b.radius + r + _seg.distance()) continue;
        const d = this.segmentBoxPush(b, r, flat);
        if (d) {
          _seg.start.add(d);
          _seg.end.add(d);
          total.add(d);
          normals?.push(d.clone().normalize());
          pushed = true;
        }
      }
      if (!pushed) break;
    }
    return total;
  }

  /** Dichtste punt van het lijnstuk bij de doos; duwt het lijnstuk eruit als het te dichtbij is. */
  private segmentBoxPush(b: DynBox, r: number, flat: boolean): THREE.Vector3 | null {
    const s = _a.copy(_seg.start).applyMatrix4(b.inv);
    const e = _b.copy(_seg.end).applyMatrix4(b.inv);
    // afstand is convex langs het lijnstuk: gulden snede
    const clampPt = (t: number, out: THREE.Vector3) => {
      out.lerpVectors(s, e, t);
      const q = out.clone().clamp(_w.copy(b.half).negate(), b.half);
      return { d: out.distanceToSquared(q), q };
    };
    let lo = 0, hi = 1;
    const g = 0.381966;
    for (let i = 0; i < 18; i++) {
      const m1 = lo + (hi - lo) * g, m2 = hi - (hi - lo) * g;
      if (clampPt(m1, _p1).d < clampPt(m2, _p2).d) hi = m2;
      else lo = m1;
    }
    const t = (lo + hi) / 2;
    const p = new THREE.Vector3().lerpVectors(s, e, t);
    const q = p.clone().clamp(_w.copy(b.half).negate(), b.half);
    // terug naar de wereld
    const pw = p.clone().applyMatrix4(b.world);
    const qw = q.clone().applyMatrix4(b.world);
    let dir = pw.clone().sub(qw);
    let dist = dir.length();
    if (dist >= r) return null;
    if (dist < 1e-6) {
      // middelpunt in de doos: naar de dichtstbijzijnde zijkant
      let best = Infinity, ax = 0, sg = 1;
      for (let i = 0; i < 3; i++) {
        const h = b.half.getComponent(i), v = p.getComponent(i);
        if (h - v < best) { best = h - v; ax = i; sg = 1; }
        if (v + h < best) { best = v + h; ax = i; sg = -1; }
      }
      dir = new THREE.Vector3().setComponent(ax, sg);
      _m3.getNormalMatrix(b.world);
      dir.applyMatrix3(_m3);
      dist = -best;
    }
    if (flat) dir.y = 0;
    if (dir.lengthSq() < 1e-10) return null;
    dir.normalize();
    return dir.multiplyScalar(r - dist);
  }

  /** Staat er iets in `mask` binnen de bol? (Godot: intersect_shape met een bol) */
  overlapSphere(c: THREE.Vector3, r: number, mask: number): boolean {
    let hit = false;
    const sphere = new THREE.Sphere(c, r);
    this.bvh.shapecast({
      intersectsBounds: (box) => sphere.intersectsBox(box),
      intersectsTriangle: (tri, i) => {
        if (!(this.layerOf(i) & mask)) return false;
        tri.closestPointToPoint(c, _p1);
        if (_p1.distanceToSquared(c) < r * r) {
          hit = true;
          return true;
        }
        return false;
      },
    });
    if (hit) return true;
    for (const b of this.dyn) {
      if (!b.enabled || !(b.layer & mask)) continue;
      const l = _a.copy(c).applyMatrix4(b.inv);
      const q = l.clone().clamp(_w.copy(b.half).negate(), b.half);
      if (q.applyMatrix4(b.world).distanceToSquared(c) < r * r) return true;
    }
    return false;
  }

  /**
   * Vloersoorten uit world.pack (colliders.box_surf: [eerste doos, aantal, soort], en per
   * driehoeksvorm tris[i].surface), voor de voetstappen. Zonder gegevens is alles "".
   */
  setSurfaces(boxSurf: [number, number, string][] | undefined, triSurf: (string | undefined)[]): void {
    const n = this.triLayer.length;
    const codes = new Uint8Array(n);
    const code = (s: string | undefined): number => {
      if (!s) return 0;
      let i = this.surfaceNames.indexOf(s);
      if (i < 0) {
        i = this.surfaceNames.length;
        this.surfaceNames.push(s);
      }
      return i;
    };
    for (const [first, count, s] of boxSurf || []) codes.fill(code(s), first * 12, (first + count) * 12);
    // de driehoeksvormen volgen op de dozen, in dezelfde volgorde als in de constructor
    let o = this.nBox * 12;
    for (let k = 0; k < triSurf.length; k++) {
      const cnt = this.triCounts[k] ?? 0;
      codes.fill(code(triSurf[k]), o, o + cnt);
      o += cnt;
    }
    this.triSurf = codes;
  }

  /** aantal driehoeken per driehoeksvorm (voor setSurfaces) */
  private triCounts: number[] = [];

  /** Vloersoort van een raak in de vaste wereld ("" als onbekend of een doos). */
  surfaceOf(hit: Hit): string {
    if (!this.triSurf || hit.tri === undefined || hit.tri < 0) return "";
    const idx = this.geometry.index!.array as Uint32Array;
    return this.surfaceNames[this.triSurf[Math.floor(idx[hit.tri * 3] / 3)]] || "";
  }

  /**
   * Raakt een staande capsule (as van `bottom` naar `top`, straal r) iets in `mask`?
   * Godot: test_move / intersect_shape met een capsule. Zonder te duwen.
   */
  overlapCapsule(bottom: THREE.Vector3, top: THREE.Vector3, r: number, mask: number, exclude: unknown[] = []): boolean {
    _seg.start.copy(bottom);
    _seg.end.copy(top);
    _box.makeEmpty();
    _box.expandByPoint(_seg.start);
    _box.expandByPoint(_seg.end);
    _box.min.addScalar(-r);
    _box.max.addScalar(r);
    let hit = false;
    this.bvh.shapecast({
      intersectsBounds: (box) => box.intersectsBox(_box),
      intersectsTriangle: (tri, i) => {
        if (!(this.layerOf(i) & mask)) return false;
        if (tri.closestPointToSegment(_seg, _p1, _p2) < r) {
          hit = true;
          return true;
        }
        return false;
      },
    });
    if (hit) return true;
    for (const b of this.dyn) {
      if (!b.enabled || !(b.layer & mask)) continue;
      if (exclude.length && (exclude.includes(b) || (b.owner && exclude.includes(b.owner)))) continue;
      if (b.center.distanceTo(_seg.start) > b.radius + r + _seg.distance()) continue;
      _seg.start.copy(bottom);
      _seg.end.copy(top);
      if (this.segmentBoxPush(b, r, false)) return true;
    }
    return false;
  }
}
