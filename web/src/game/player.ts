import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { Door } from "./doors";

/**
 * Speler: een capsule die tegen het botsnet (BVH) duwt, met traptreden opstappen
 * (straal naar beneden), zwaartekracht, rennen met stamina, bukken en springen.
 * Hetzelfde gevoel als scripts/player/player.gd: lopen 3,2 m/s, rennen 5,8 m/s.
 */
const STAND = 1.7;
const CROUCH = 1.05;
const RADIUS = 0.3;
const STEP = 0.38;
const WALK = 3.2;
const RUN = 5.8;
const CROUCH_SPEED = 1.6;
const GRAVITY = 18;

const _tri = new THREE.Vector3();
const _cap = new THREE.Vector3();
const _seg = new THREE.Line3();
const _box = new THREE.Box3();
const _ray = new THREE.Ray();

export class Player {
  /** voeten */
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  height = STAND;
  crouching = false;
  running = false;
  grounded = false;
  stamina = 1;
  fly = false;
  /** gewenste beweging, -1..1 (vooruit, opzij), uit toetsenbord of VR-stick */
  move = new THREE.Vector2();
  /** looprichting als VR die stuurt (anders yaw) */
  moveYaw: number | null = null;
  jumpWanted = false;
  bob = 0;
  stepDistance = 0;
  onStep: (surface: string) => void = () => {};

  constructor(private bvh: MeshBVH, private doorList: Door[]) {}

  get eyeHeight(): number {
    return this.height - 0.12;
  }

  update(dt: number): void {
    dt = Math.min(dt, 0.05);
    // bukken: hoogte vloeiend, alleen omhoog als er ruimte is
    const want = this.crouching ? CROUCH : STAND;
    if (want > this.height && this.blockedAbove(want)) {
      /* blijf gebukt */
    } else this.height += (want - this.height) * Math.min(1, dt * 10);

    const speed = this.crouching ? CROUCH_SPEED : this.running && this.stamina > 0.02 ? RUN : WALK;
    const yaw = this.moveYaw ?? this.yaw;
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const m = this.move.clone();
    if (m.lengthSq() > 1) m.normalize();
    const wish = fwd.multiplyScalar(m.y).add(right.multiplyScalar(m.x)).multiplyScalar(speed);
    const moving = m.lengthSq() > 0.01;
    if (this.running && moving && !this.crouching) this.stamina = Math.max(0, this.stamina - dt / 6);
    else this.stamina = Math.min(1, this.stamina + dt / 9);

    if (this.fly) {
      this.vel.set(wish.x * 2, (this.jumpWanted ? 6 : 0) - (this.crouching ? 6 : 0), wish.z * 2);
      this.pos.addScaledVector(this.vel, dt);
      return;
    }
    const accel = this.grounded ? 14 : 3;
    this.vel.x += (wish.x - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wish.z - this.vel.z) * Math.min(1, accel * dt);
    if (this.grounded && this.jumpWanted && !this.crouching) {
      this.vel.y = 4.6;
      this.grounded = false;
    }
    this.jumpWanted = false;
    this.vel.y -= GRAVITY * dt;

    const before = this.pos.clone();
    this.pos.addScaledVector(this.vel, dt);
    this.pushOut();
    this.groundSnap(dt);

    const hor = Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
    if (this.grounded) {
      this.stepDistance += hor;
      this.bob += hor * 2.2;
      const stride = this.running ? 2.0 : 1.55;
      if (this.stepDistance > stride) {
        this.stepDistance = 0;
        this.onStep("tile");
      }
    }
  }

  private blockedAbove(h: number): boolean {
    _ray.origin.set(this.pos.x, this.pos.y + this.height - 0.05, this.pos.z);
    _ray.direction.set(0, 1, 0);
    const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide);
    return !!hit && hit.distance < h - this.height + 0.1;
  }

  /** Capsule (boven de traphoogte) uit muren en meubels duwen. */
  private pushOut(): void {
    for (let iter = 0; iter < 3; iter++) {
      const bottom = this.pos.y + STEP + RADIUS;
      const top = this.pos.y + Math.max(this.height - RADIUS, STEP + RADIUS + 0.01);
      _seg.start.set(this.pos.x, bottom, this.pos.z);
      _seg.end.set(this.pos.x, top, this.pos.z);
      _box.makeEmpty();
      _box.expandByPoint(_seg.start);
      _box.expandByPoint(_seg.end);
      _box.min.addScalar(-RADIUS);
      _box.max.addScalar(RADIUS);
      let pushed = false;
      this.bvh.shapecast({
        intersectsBounds: (box) => box.intersectsBox(_box),
        intersectsTriangle: (tri) => {
          const dist = tri.closestPointToSegment(_seg, _tri, _cap);
          if (dist < RADIUS) {
            const depth = RADIUS - dist;
            const dir = _cap.clone().sub(_tri);
            dir.y = 0;
            if (dir.lengthSq() < 1e-8) return false;
            dir.normalize();
            _seg.start.addScaledVector(dir, depth);
            _seg.end.addScaledVector(dir, depth);
            pushed = true;
          }
          return false;
        },
      });
      // deuren: bladen als draaiende dozen
      const boxes: { cx: number; cz: number; hx: number; hz: number; yaw: number; y0: number; y1: number }[] = [];
      for (const d of this.doorList) if (Math.abs(d.group.position.x - _seg.start.x) < 3 && Math.abs(d.group.position.z - _seg.start.z) < 3) d.boxes(boxes);
      for (const b of boxes) {
        if (this.pos.y + this.height < b.y0 || this.pos.y > b.y1) continue;
        const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
        const dx = _seg.start.x - b.cx, dz = _seg.start.z - b.cz;
        // naar lokale assen van het blad (draaiing om y)
        const lx = c * dx - s * dz, lz = s * dx + c * dz;
        const qx = Math.max(-b.hx, Math.min(b.hx, lx)), qz = Math.max(-b.hz, Math.min(b.hz, lz));
        const ex = lx - qx, ez = lz - qz;
        const dist = Math.hypot(ex, ez);
        if (dist < RADIUS) {
          let nx = ex, nz = ez;
          if (dist < 1e-5) {
            nx = 0;
            nz = lz >= 0 ? 1 : -1;
          }
          const len = Math.hypot(nx, nz);
          const push = RADIUS - dist;
          const wx = (c * nx + s * nz) / len, wz = (-s * nx + c * nz) / len;
          _seg.start.x += wx * push;
          _seg.start.z += wz * push;
          _seg.end.copy(_seg.start).setY(top);
          pushed = true;
        }
      }
      const dx = _seg.start.x - this.pos.x, dz = _seg.start.z - this.pos.z;
      this.pos.x = _seg.start.x;
      this.pos.z = _seg.start.z;
      if (pushed && dx * this.vel.x + dz * this.vel.z < 0) {
        // snelheid langs de muur laten glijden
        const n = new THREE.Vector2(dx, dz).normalize();
        const v = new THREE.Vector2(this.vel.x, this.vel.z);
        const along = v.sub(n.multiplyScalar(v.dot(n)));
        this.vel.x = along.x;
        this.vel.z = along.y;
      }
      if (!pushed) break;
    }
  }

  /** Grond onder de voeten zoeken: traptreden op en af, vallen, plafond. */
  private groundSnap(dt: number): void {
    let best = -Infinity;
    const offsets = [[0, 0], [0.16, 0], [-0.16, 0], [0, 0.16], [0, -0.16]];
    for (const [ox, oz] of offsets) {
      _ray.origin.set(this.pos.x + ox, this.pos.y + STEP + 0.05, this.pos.z + oz);
      _ray.direction.set(0, -1, 0);
      const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide);
      if (hit && hit.distance < STEP + 0.05 + (this.grounded ? 0.45 : 0.06) + Math.max(0, -this.vel.y * dt)) {
        best = Math.max(best, hit.point.y);
      }
    }
    if (best > -Infinity && this.vel.y <= 0.01) {
      const up = best - this.pos.y;
      // opstappen gaat vloeiend (geen schok per tree)
      this.pos.y = up > 0 ? this.pos.y + Math.min(up, dt * 6 + 0.02) : best;
      this.vel.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    // hoofd tegen het plafond
    if (this.vel.y > 0 && this.blockedAbove(this.height + 0.05)) this.vel.y = 0;
  }
}
