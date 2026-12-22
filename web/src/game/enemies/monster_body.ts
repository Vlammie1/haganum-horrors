import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as skeletonClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { clampf, lerpf, move_toward, randf, randf_range } from "../../engine/core";
import { gcolor, mat, prewarm } from "./shapes";
import bonesJson from "../../../../data/nablijver.json";

/**
 * scripts/enemies/monster_body.gd. De Nablijver: een leerling die nooit naar huis mocht. Ingevouwen
 * staat er een kind in een ouderwets schooluniform, met nat haar voor het gezicht. Opengevouwen
 * (unfold 1) worden vingers, armen, rug, nek en benen veel te lang; hoofd en kleren blijven
 * kindermaat. Het lichaam komt uit tools/maak_nablijver.py (een net met botten, geen echt kind of
 * persoon als voorbeeld). Elk bot heeft een korte en een lange plek (data/nablijver.json); de huid
 * rekt mee. De houdingen zijn dezelfde als in Godot; pas ze samen aan.
 */
const PI = Math.PI;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const { sin, cos, max, abs, acos, atan2, floor } = Math;

const MODEL = "models/nablijver.glb";
/** Openvouwen gaat van de vingers naar de benen: [begin, eind] op de schaal van unfold. */
const STAGES = [[0.0, 0.4], [0.12, 0.58], [0.34, 0.76], [0.52, 0.88], [0.62, 1.0]];
const POPS = 3;

let loading: Promise<THREE.Object3D | null> | null = null;
let model: THREE.Object3D | null = null;

function smoothstep(a: number, b: number, x: number): number {
  const t = clampf((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function stage_for(bone: string): number {
  if (/^f\d/.test(bone)) return 0;
  if (/^(arm|fore|hand)/.test(bone)) return 1;
  if (bone === "belly" || bone === "chest") return 2;
  if (bone === "neck" || bone === "head") return 3;
  return 4;
}

function material(part: string): THREE.Material {
  const white = gcolor([1, 1, 1]);
  let m: THREE.MeshStandardMaterial;
  // wasachtig en klam
  if (part === "huid") m = mat(white, { rough: 0.48, specular: 0.5, clearcoat: 0.35, clearcoatRough: 0.28 });
  else if (part === "haar") {
    m = mat(white, { rough: 0.62, specular: 0.18 });
    m.side = THREE.DoubleSide;
  }
  // ogen, tanden en schoenen: geen eigen licht, alleen een doffe weerkaatsing van je lamp
  else if (part === "nat") m = mat(white, { rough: 0.14, specular: 0.6 });
  else m = mat(white, { rough: 0.95 });
  m.vertexColors = true;
  return m;
}

export class MonsterBody extends THREE.Object3D {
  height = 2.7;
  hunch = 0.85;
  /** 0 = rustig zwerven, 1 = jagen: leunt voorover, armen naar voren, mond open. */
  agitated = 0.0;
  /** Schrikmoment: mond helemaal open, hoofd trilt. */
  screaming = false;
  /** Hoe hard het lijf nu beweegt (voor de schokkerige gang); de docent leest dit uit. */
  speed_factor = 1.0;
  /** Als dit gezet is, kijkt het gezicht recht naar dit punt (schrikmoment, kast). */
  face_target: THREE.Vector3 | null = null;
  /** 0 = kind, 1 = helemaal opengevouwen. animate() schuift hier in unfold_time seconden naartoe. */
  unfold = 1.0;
  unfold_target = 1.0;
  unfold_time = 2.6;
  /** Staat met het gezicht in de armen tegen de muur, zoals bij verstoppertje. */
  counting = false;
  /** Een hand om de rand van een kastdeur (0..1). */
  reach = 0.0;
  /** Er schiet een gewricht door bij het openvouwen (Godot: signal cracked). */
  on_crack: ((part: number) => void) | null = null;

  _s = 1.0;
  _b: Record<string, THREE.Object3D> = {};
  private _short: Record<string, THREE.Vector3> = {};
  private _long: Record<string, THREE.Vector3> = {};
  private _stage_of: Record<string, number> = {};
  private _names: string[] = [];
  private _pops = [0, 0, 0, 0, 0];
  _phase = 0.0;
  _t = randf() * 10.0;
  _twitch_t = 0.0;
  _head_target = V();
  _head_rot = V();
  _jaw_pulse = 0.0;
  _snap = 0.0;
  _crawl = 0.0;
  _crawl_target = 0.0;
  _crawl_t = 6.0;
  _count = 0.0;
  /** Rukken: het lijf staat even stil en springt dan naar de nieuwe houding. */
  _hold = 0.0;
  _burst = 0.0;
  private _pose: Pose | null = null;
  private _hair = V();
  _built = false;

  constructor() {
    super();
    this.rotation.order = "YXZ";
  }

  configure(def: Record<string, unknown>): void {
    this.height = Number(def.height ?? this.height);
    this.hunch = Number(def.hunch ?? this.hunch);
  }

  /** Begint met laden (bij het opstarten van de regie). */
  static preload(): Promise<THREE.Object3D | null> {
    loading ??= new GLTFLoader()
      .loadAsync(MODEL)
      .then((g) => (model = g.scene))
      .catch((e) => {
        console.warn("Model niet geladen:", MODEL, e);
        return null;
      });
    return loading;
  }

  _ready(): void {
    this._s = this.height / 2.7;
    this.scale.setScalar(this._s);
    if (model) this._build();
    else void MonsterBody.preload().then(() => this._build());
  }

  private _build(): void {
    if (this._built || !model) return;
    this._built = true;
    const inst = skeletonClone(model);
    for (const d of bonesJson.bones) {
      const b = inst.getObjectByName(d.name)!;
      b.rotation.order = "YXZ";
      this._b[d.name] = b;
      this._short[d.name] = V(...(d.kort as [number, number, number]));
      this._long[d.name] = V(...(d.lang as [number, number, number]));
      this._stage_of[d.name] = stage_for(d.name);
      this._names.push(d.name);
    }
    inst.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      sm.material = material((sm.material as THREE.Material).name);
      sm.castShadow = true;
      sm.receiveShadow = true;
      // de docent bepaalt zelf of het lijf te zien is (Teacher._visibility)
      sm.frustumCulled = false;
    });
    this.add(inst);
    this.animate(1 / 60, 0);
    prewarm(this);
  }

  /** Hoe ver dit deel open is: in schokken, met elke schok een knak. */
  private _stage(k: number): number {
    const [a, b] = STAGES[k];
    const x = clampf((this.unfold - a) / (b - a), 0, 1) * POPS;
    const n = floor(x);
    if (n >= POPS) return 1.0;
    const f = smoothstep(0.0, 0.42, x - n);
    return (n + f * (1.0 + 0.16 * sin(f * PI))) / POPS;
  }

  /** Loopcyclus, rukken en schokken. speed in m/s. agitated (0..1) maakt het wezen jachtiger. */
  animate(delta: number, speed: number, _giant = false): void {
    if (this.unfold !== this.unfold_target) {
      this.unfold = move_toward(this.unfold, this.unfold_target, delta / max(0.05, this.unfold_time));
      for (let k = 0; k < 5; k++) {
        const [a, b] = STAGES[k];
        const n = floor(clampf((this.unfold - a) / (b - a), 0, 1) * POPS);
        if (n !== this._pops[k]) {
          this._pops[k] = n;
          this._snap = 1.0;
          this.on_crack?.(k);
        }
      }
    }
    this._t += delta;
    const t = this._t;
    const u = this.unfold;
    // schokkerig: korte uitbarstingen van beweging met stiltes ertussen
    this._burst -= delta;
    if (this._burst <= 0.0) {
      if (this.speed_factor > 0.5) {
        this.speed_factor = 0.05;
        this._burst = randf_range(0.12, 0.45) * (this.agitated > 0.5 ? 0.6 : 1.0);
        this._hold = this._burst;
      } else {
        // gemiddeld iets onder 1, zodat de jacht trager blijft dan sprinten
        this.speed_factor = this.agitated > 0.5 ? randf_range(1.1, 1.3) : randf_range(1.25, 1.45);
        this._burst = randf_range(0.35, 0.95);
      }
    }
    this._hold = max(0.0, this._hold - delta);
    this._snap = max(0.0, this._snap - delta * 5.0);
    const amp = clampf(speed / 1.6, 0.0, 1.25);
    this._phase += delta * speed * lerpf(6.0, 3.1, u);
    const ph = this._phase;
    const scr = this.screaming;
    const ag = (scr ? 1.0 : this.agitated) * u;
    // het model is nog onderweg: het gedrag loopt door, er is alleen nog niets te zien
    if (!this._built) return;
    const S = this._short, L = this._long;

    // soms op handen en voeten, vaker als het jaagt
    this._crawl_t -= delta;
    if (this._crawl_t <= 0.0) {
      this._crawl_t = randf_range(4.0, 10.0);
      this._crawl_target = randf() < (this.agitated > 0.5 ? 0.45 : 0.12) ? 1.0 : 0.0;
    }
    if (scr || u < 0.99 || this.reach > 0.0 || speed < 0.1) this._crawl_target = 0.0;
    this._crawl = move_toward(this._crawl, this._crawl_target, delta * 1.6);
    this._count = move_toward(this._count, this.counting && u < 0.3 ? 1.0 : 0.0, delta * 2.2);
    const cr = smoothstep(0.0, 1.0, this._crawl);

    const r: Record<string, THREE.Vector3> = {};
    const breath = sin(t * (1.1 + ag * 2.4));
    let lean = lerpf(0.1, this.hunch + 0.12 * ag, u) + 0.55 * cr + breath * 0.02;
    if (scr) lean = this.hunch * 0.55;
    r.belly = V(-lean * 0.42, sin(ph) * 0.1 * amp, sin(ph * 0.5) * 0.04 * amp * u + sin(t * 0.5) * 0.03 * u);
    r.chest = V(-lean * 0.58, -sin(ph) * 0.14 * amp, sin(t * 0.37) * 0.05 * u);
    const neck_x = lerpf(-0.12, -0.42 + 0.12 * ag, u) + 0.35 * cr;
    r.neck = V(neck_x, 0.0, sin(t * 0.63) * 0.07 * u);
    let drop = 0.0;
    for (let side = 0; side < 2; side++) {
      const p = ph + (side === 1 ? PI : 0.0);
      const sx = side === 0 ? -1.0 : 1.0;
      const n = "lr"[side];
      const bend = lerpf(0.02, 0.34 + 0.12 * ag, u) + cr * 0.95;
      const thigh = bend + sin(p) * lerpf(0.42, 0.44, u) * amp;
      const shin = -bend * lerpf(1.6, 1.75, u) - max(0.0, cos(p)) * 0.75 * amp - cr * 0.25;
      r["thigh_" + n] = V(thigh, 0.0, sx * (0.03 + 0.05 * u + cr * 0.28));
      r["shin_" + n] = V(shin, 0.0, 0.0);
      r["foot_" + n] = V(-(thigh + shin) - max(0.0, -sin(p)) * 0.35 * amp, 0.0, 0.0);
      const l1 = lerpf(-S["shin_" + n].y, -L["shin_" + n].y, this._stage(4));
      const l2 = lerpf(-S["foot_" + n].y, -L["foot_" + n].y, this._stage(4));
      drop = max(drop, l1 * cos(thigh) + l2 * cos(thigh + shin));
      // armen: slap langs het lijf, grijpend bij de jacht, of als voorpoten op de grond
      const hang = -sx * 0.36;
      const a = V(lean - sin(p) * lerpf(0.35, 0.22, u) * amp, 0.0, hang + sx * 0.05 * sin(t * 0.7 + side));
      const f = V(lerpf(0.1, 0.22, u) + max(0.0, -sin(p)) * 0.2 * amp, 0.0, 0.0);
      a.x += ag * (0.75 + 0.12 * sin(t * 7.0 + side * 2.0));
      a.z += sx * 0.1 * ag;
      f.x += ag * 0.55;
      const h = V(-0.15 - 0.35 * ag, 0.0, 0.0);
      if (u < 1.0 && u > 0.0) {
        // de armen zijn eerder lang dan de benen: de ellebogen steken naar achteren uit, zodat de
        // handen niet door de vloer gaan
        const al = lerpf(S["fore_" + n].length() + S["hand_" + n].length(), 1.36, this._stage(1)) + lerpf(0.13, 0.32, this._stage(0));
        const fold = acos(clampf((this._shoulder_height(lean) - 0.06) / al, 0.25, 1.0));
        a.x -= fold;
        f.x += fold * 2.0;
      }
      if (cr > 0.0) {
        // voorpoten: de elleboog buigt zo ver dat de hand op de vloer komt
        const sw = sin(p + PI) * 0.42 * amp;
        const need = clampf(this._shoulder_height(lean) / max(0.5, cos(sw)), 0.5, 1.4);
        const half = acos(clampf(need / 1.42, -1.0, 1.0));
        a.lerp(V(lean + sw - half, 0.0, hang + sx * 0.34), cr);
        f.lerp(V(half * 2.0, 0.0, -sx * 0.3), cr);
        h.lerp(V(1.1 - half, 0.0, 0.0), cr);
      }
      if (this._count > 0.0) {
        // verstoppertje: onderarmen voor de ogen, voorhoofd ertegen
        const c = smoothstep(0.0, 1.0, this._count);
        a.lerp(V(1.95 + lean, 0.0, -sx * 0.52), c);
        f.lerp(V(1.15, 0.0, -sx * 1.05), c);
        h.lerp(V(0.0, 0.0, -sx * 0.2), c);
      }
      if (scr) {
        // handen aan weerszijden van je hoofd
        a.set(1.55 + lean + 0.05 * sin(t * 31.0 + side), 0.0, sx * 0.55);
        f.set(0.5, 0.0, -sx * 0.55);
        h.set(0.35, 0.0, -sx * 0.4);
      }
      if (this.reach > 0.0 && side === 1) {
        a.lerp(V(1.25 + lean, 0.0, sx * 0.05), this.reach);
        f.lerp(V(0.35, 0.0, -sx * 0.15), this.reach);
        h.lerp(V(-0.2, 0.0, 0.0), this.reach);
      }
      r["arm_" + n] = a;
      r["fore_" + n] = f;
      r["hand_" + n] = h;
    }
    let pose: Pose = { r, lean: lean - neck_x, hips_y: drop + 0.09 + abs(sin(ph)) * 0.012 * amp };

    // met rukken: tijdens een stilte blijft de vorige houding staan
    if (this._hold > 0.0 && this._pose && !scr && u > 0.99 && speed > 0.05) pose = this._pose;
    else this._pose = pose;

    for (const name of this._names) {
      const b = this._b[name];
      b.position.lerpVectors(S[name], L[name], this._stage(this._stage_of[name]));
      if (name === "hips") b.position.set(0, pose.hips_y, 0);
      const e = pose.r[name];
      if (e) b.rotation.set(e.x, e.y, e.z);
    }
    for (let side = 0; side < 2; side++) {
      const n = "lr"[side];
      const sx = side === 0 ? -1.0 : 1.0;
      for (let k = 0; k < 5; k++) {
        const wob = sin(t * (1.7 + k * 0.6) + k * 1.7 + side) * (0.05 + 0.16 * ag) * u;
        let curl = lerpf(0.16, 0.3 - 0.22 * ag, u) + wob - (scr ? 0.18 : 0.0);
        if (this.reach > 0.0 && side === 1) curl = lerpf(curl, 0.75, this.reach);
        if (k === 0) curl *= 0.4;
        // de vingers krommen naar de handpalm (naar het lijf toe): om de z-as
        this._b[`f${k}a_${n}`].rotation.set(0, 0, -sx * curl);
        this._b[`f${k}b_${n}`].rotation.set(0, 0, -sx * curl * 1.35);
      }
    }
    this._animate_head(delta, ag, u, pose);
  }

  /** Hoogte van de schouders boven de vloer bij deze buiging. */
  private _shoulder_height(lean: number): number {
    const k = this._stage(2);
    return this._b.hips.position.y + lerpf(0.08, 0.2, k) + lerpf(0.14, 0.4, k) * cos(lean * 0.42) + 0.14 * cos(lean);
  }

  private _animate_head(delta: number, ag: number, u: number, pose: Pose): void {
    const t = this._t;
    const scr = this.screaming;
    // lange stiltes en dan een plotselinge schok; als kind staat het hoofd stil
    this._twitch_t -= delta;
    if (this._twitch_t <= 0.0) {
      this._twitch_t = ag > 0.5 ? randf_range(0.25, 0.9) : randf_range(1.2, 4.0);
      this._head_target.set(randf_range(-0.2, 0.25), randf_range(-0.7, 0.7) * (1.0 - ag * 0.7), randf_range(-0.75, 0.75)).multiplyScalar(u);
      if (randf() < 0.18 * u) this._jaw_pulse = 0.5;
    }
    let want = V(pose.lean * 0.92 - 0.1).add(this._head_target);
    if (u < 0.99) {
      // bij het openvouwen schokt het hoofd mee; als kind hangt het iets voorover
      const j = this._snap * sin(t * 60.0);
      want = V(lerpf(-0.22, pose.lean * 0.92 - 0.1, u) + 0.12 * j, sin(u * PI) * 0.5, sin(u * PI) * 0.8 + 0.35 * j);
    }
    want.lerp(V(-0.3), this._count);
    const hr = this._head_rot.lerp(want, clampf(delta * (u > 0.5 ? 24.0 : 9.0), 0.0, 1.0));
    const head = this._b.head;
    head.rotation.set(hr.x, hr.y, hr.z);
    this.updateWorldMatrix(true, true);
    if (this.face_target) {
      const dir = this.face_target.clone().sub(this.head_position());
      if (dir.length() > 0.01) {
        const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(V(), dir.normalize(), V(0, 1, 0)));
        const turn = (axis: THREE.Vector3, a: number) => q.premultiply(new THREE.Quaternion().setFromAxisAngle(axis.applyQuaternion(q), a));
        if (scr) {
          turn(V(1, 0, 0), randf_range(-0.04, 0.04));
          turn(V(0, 0, 1), 0.12 * sin(t * 9.0) + randf_range(-0.07, 0.07));
        } else turn(V(0, 0, 1), 0.35);
        // naar de ruimte van de nek
        head.quaternion.copy(this._b.neck.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
        head.updateWorldMatrix(false, true);
      }
    }

    this._jaw_pulse = max(0.0, this._jaw_pulse - delta * 1.2);
    let jaw = (0.05 + ag * 0.42 + 0.05 * sin(t * 13.0) * ag) * u + this._jaw_pulse * 0.7;
    if (scr) jaw = 1.12 + 0.07 * sin(t * 40.0);
    jaw = clampf(jaw, 0.0, 1.2);
    const jb = this._b.jaw;
    jb.rotation.set(-jaw, 0, 0);
    // voorbij een gewone mond zakt de hele kaak uit het gezicht
    jb.position.copy(this._short.jaw).add(V(0.0, -0.045 * jaw * jaw, 0.006 * jaw));

    // nat haar: hangt recht naar beneden, ook als het hoofd voorover hangt, en sleept na
    const g = V(0, -1, 0).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()).invert());
    const hang = V(clampf(atan2(-g.z, -g.y), -0.04, 1.25), clampf(atan2(g.x, -g.y), -0.7, 0.7), scr ? 0.36 : 0.1 * u + 0.22 * ag);
    const hh = this._hair.lerp(hang, clampf(delta * 7.0, 0.0, 1.0));
    this._b.hair_l.rotation.set(hh.x, 0, hh.y - hh.z);
    this._b.hair_r.rotation.set(hh.x, 0, hh.y + hh.z);
    this._b.hair_b.rotation.set(clampf(atan2(-g.z, -g.y), -1.0, 0.06), 0, hh.y);
  }

  /** Meteen in deze stand zetten, zonder openvouwen (0 = kind, 1 = lang). */
  set_unfold(v: number): void {
    this.unfold = v;
    this.unfold_target = v;
    this._pops.fill(v >= 1.0 ? POPS : 0);
  }

  /** Mond wijd open (bij een grom of gil). */
  open_jaw(amount = 1.0): void {
    this._jaw_pulse = max(this._jaw_pulse, amount * 1.3);
  }

  private _bone_point(bone: string, x = 0, y = 0, z = 0): THREE.Vector3 {
    const b = this._b[bone];
    if (!b) return this.getWorldPosition(V()).add(V(0, bone === "hand_r" ? 1 : 2, 0));
    b.updateWorldMatrix(true, false);
    return b.localToWorld(V(x, y, z));
  }

  /** Plek van het hoofd in de wereld (voor het schrikmoment en het eten). */
  head_position(): THREE.Vector3 {
    return this._bone_point("head", 0, 0.08, -0.02);
  }

  /** Midden van de open mond (tussen boven- en onderlip), voor het schrikmoment. */
  mouth_position(): THREE.Vector3 {
    return this._bone_point("head", 0, 0.035, -0.085).add(this._bone_point("jaw", 0, -0.022, -0.075)).multiplyScalar(0.5);
  }

  hand_position(): THREE.Vector3 {
    return this._bone_point("hand_r");
  }
}

interface Pose {
  r: Record<string, THREE.Vector3>;
  lean: number;
  hips_y: number;
}
