import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as skeletonClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { clampf, lerpf, randf, randf_range } from "../../engine/core";
import { cylGeo, darkened, gcolor, lightened, mat, meshNode, node, sphereGeo, torusGeo, boxGeo, tube } from "./shapes";
import type { Humanoid } from "./humanoid";

/**
 * scripts/enemies/humanoid_model.gd. Geriggd mensmodel (CC0, Quaternius, zie
 * public/models/CREDITS.md) met echte loop-, ren- en stilstaanimaties. Humanoid kiest het model
 * en de kleuren; dit laadt het, kleurt de materialen, zet accessoires op het hoofd en legt een
 * enge houding over de animatie heen. Lukt laden niet, dan geeft build() false en valt Humanoid
 * terug op de eigen figuur.
 *
 * De modellen staan in public/models (tools/pack_models.mjs haalt de ongebruikte animaties eruit)
 * en worden bij het opstarten één keer geladen; elke docent krijgt een kloon.
 */
export const MODELS: Record<string, { path: string; walk: string; run: string; idle: string; sit?: string; walk_speed: number; run_speed: number }> = {
  business_man: {
    path: "models/business_man.glb",
    walk: "Walk", run: "Run", idle: "Idle_Neutral",
    // natuurlijke snelheid van de animatie in m/s bij een lengte van 1,8 m
    walk_speed: 1.35, run_speed: 3.9,
  },
  man_in_suit: {
    path: "models/man_in_suit.glb",
    walk: "Man_Walk", run: "Man_Run", idle: "Man_Idle", sit: "Man_Sitting",
    walk_speed: 1.45, run_speed: 3.7,
  },
  woman_dress: {
    path: "models/woman_dress.glb",
    walk: "Walk", run: "Run", idle: "Idle_Neutral",
    walk_speed: 1.3, run_speed: 3.8,
  },
};

/** Botten waar de houding overheen komt (niet elk model heeft ze allemaal). */
const SPINE_BONES = ["Abdomen", "Torso", "Chest"];

const RIGHT = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, -1);

/** Knot en bril aan het hoofdbot (zie humanoid_model.gd). */
const FACE: Record<string, { oogh: number; front: number; eye: number }> = {
  // oogh: ooghoogte als deel van nek tot kruin; front: gezicht voor de nekas; eye: halve oogafstand
  woman_dress: { oogh: 0.4, front: 0.68, eye: 0.16 },
  business_man: { oogh: 0.4, front: 0.68, eye: 0.16 },
  man_in_suit: { oogh: 0.55, front: 0.38, eye: 0.15 },
};

const loaded = new Map<string, GLTF | null>();
const loading = new Map<string, Promise<GLTF | null>>();

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();

export class HumanoidModel extends THREE.Object3D {
  /** voor kleuren en maten */
  owner_figure!: Humanoid;
  model_id = "business_man";

  _inst: THREE.Object3D | null = null;
  _anim: THREE.AnimationMixer | null = null;
  _actions: Record<string, THREE.AnimationAction> = {};
  /** walk, run, idle, sit -> clip */
  _names: Record<string, THREE.AnimationClip> = {};
  _cur = "";
  _def!: (typeof MODELS)[string];
  /** naam -> bot */
  _bone: Record<string, THREE.Bone> = {};
  _rest: Record<string, THREE.Quaternion> = {};
  _t = randf() * 10.0;
  _tilt = 0.0;
  _twitch = 0.0;
  _twitch_t = randf_range(3.0, 9.0);
  _lean = 0.0;
  _scale = 1.0;
  _speed_scale = 1.0;

  constructor() {
    super();
    this.rotation.order = "YXZ";
  }

  /** Begint met laden (bij het opstarten van de regie); geeft een belofte per model. */
  static preload(id?: string): Promise<GLTF | null> {
    if (!id) {
      return Promise.all(Object.keys(MODELS).map((k) => HumanoidModel.preload(k))).then(() => null);
    }
    let p = loading.get(id);
    if (!p) {
      const def = MODELS[id] ?? MODELS.business_man;
      p = new GLTFLoader()
        .loadAsync(def.path)
        .then((g) => {
          loaded.set(id, g);
          return g;
        })
        .catch((e) => {
          console.warn("Model niet geladen:", def.path, e);
          loaded.set(id, null);
          return null;
        });
      loading.set(id, p);
    }
    return p;
  }

  /** Is het model er al (true), mislukt (false) of nog onderweg (null)? */
  static ready(id: string): boolean | null {
    if (!loaded.has(id)) return null;
    return loaded.get(id) !== null;
  }

  build(p_model: string, look: Record<string, unknown>): boolean {
    this.model_id = MODELS[p_model] ? p_model : "business_man";
    this._def = MODELS[this.model_id];
    const gltf = loaded.get(this.model_id);
    if (!gltf) return false;
    this._inst = node(skeletonClone(gltf.scene));
    let skinned = false;
    this._inst.traverse((o) => {
      // GLTFLoader haalt punten uit namen ("UpperArm.L" wordt "UpperArmL"); beide namen werken
      if ((o as THREE.Bone).isBone) this._bone[o.name] = o as THREE.Bone;
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned = true;
    });
    if (!skinned) return false;
    const alias = (n: string) => n.replace(/[[\].:/\s]/g, "");
    for (const n of ["Abdomen", "Torso", "Chest", "Neck", "Head", "Head_end", "HeadTop_End", "Foot.L", "Foot.R", "Foot_L", "Foot_R"].concat(
      ...["L", "R"].map((sd) => ["Shoulder", "UpperArm", "LowerArm", "Wrist", "UpperLeg", "LowerLeg", "Foot"].map((b) => `${b}.${sd}`)),
    )) {
      if (!this._bone[n] && this._bone[alias(n)]) this._bone[n] = this._bone[alias(n)];
    }
    // het model kijkt naar +z; een docent loopt naar -z
    this._inst.rotation.y = Math.PI;
    this.add(this._inst);
    this._anim = new THREE.AnimationMixer(this._inst);
    this._find_animations(gltf.animations);
    if (Object.keys(this._names).length < 3) {
      this.remove(this._inst);
      return false;
    }
    for (const [k, b] of Object.entries(this._bone)) this._rest[k] = b.quaternion.clone();
    this._fit_height(Number(look.height ?? 1.85));
    this._smooth_meshes();
    this._recolor(look);
    this._accessories(look);
    if (this.owner_figure.outfit === "dress" && this.model_id === "woman_dress") {
      // lange mouwen: een strenge jurk in plaats van een zomerjurk
      for (const sd of ["L", "R"]) {
        this._sleeve("Shoulder." + sd, "UpperArm." + sd, 0.045, 0.062, this.owner_figure.cloth, 0.3);
        this._sleeve("UpperArm." + sd, "LowerArm." + sd, 0.062, 0.05, this.owner_figure.cloth);
        this._sleeve("LowerArm." + sd, "Wrist." + sd, 0.052, 0.04, this.owner_figure.cloth);
        // donkere panty onder de rok
        this._sleeve("LowerLeg." + sd, "Foot." + sd, 0.058, 0.04, gcolor([0.06, 0.055, 0.055]));
      }
    }
    this._inst.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        // de docent bepaalt zelf of hij te zien is (Teacher._visibility)
        o.frustumCulled = false;
      }
    });
    const idle = this._actions.idle;
    idle.play();
    this._cur = "idle";
    idle.time = randf() * this._names.idle.duration;
    return true;
  }

  _find_animations(clips: THREE.AnimationClip[]): void {
    for (const clip of clips) {
      const short = clip.name.split("|").pop()!;
      for (const key of ["walk", "run", "idle", "sit"] as const) {
        const want = (this._def as Record<string, unknown>)[key];
        if (want !== undefined && short === want) {
          this._names[key] = clip;
          const a = this._anim!.clipAction(clip);
          a.setLoop(THREE.LoopRepeat, Infinity);
          this._actions[key] = a;
        }
      }
    }
  }

  /** Plek van een bot in de ruimte van dit knooppunt. */
  _bone_pos(bname: string): THREE.Vector3 {
    const b = this._bone[bname];
    if (!b) return new THREE.Vector3();
    return this.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
  }

  private _update_rest(): void {
    this.updateWorldMatrix(true, true);
  }

  /**
   * Schaal zo dat de kruin op de gewenste lengte komt. Het hoofdbot zit op de schedelbasis;
   * bij deze modellen ligt de kruin daar ongeveer 0,13 van de lengte boven.
   */
  _fit_height(h: number): void {
    this._update_rest();
    const head = this._bone_pos("Head");
    let low = Infinity;
    for (const b of ["Foot.L", "Foot.R", "Foot_L", "Foot_R"]) if (this._bone[b]) low = Math.min(low, this._bone_pos(b).y);
    if (low === Infinity) low = 0.0;
    const skull = (head.y - low) / 0.86;
    if (skull <= 0.01) return;
    this._scale = h / skull;
    this._inst!.scale.setScalar(this._scale);
    this._update_rest();
  }

  // ---------------------------------------------------------------- uiterlijk

  /** Gedeelde, gladde versies van de modelmeshes (per bronmesh één keer berekend). */
  static _smooth_cache = new Map<string, THREE.BufferGeometry>();

  /**
   * De modellen zijn hoekig belicht (losse normalen per vlak). Normalen middelen over vertices
   * op dezelfde plek geeft ronde vormen: wangen, schouders, plooien.
   */
  _smooth_meshes(): void {
    this._inst!.traverse((o) => {
      const mi = o as THREE.Mesh;
      if (!mi.isMesh) return;
      const key = mi.geometry.uuid;
      let g = HumanoidModel._smooth_cache.get(key);
      if (!g) {
        g = HumanoidModel._smoothed(mi.geometry);
        HumanoidModel._smooth_cache.set(key, g);
      }
      mi.geometry = g;
    });
  }

  static _smoothed(src: THREE.BufferGeometry): THREE.BufferGeometry {
    const out = src.clone();
    const pos = out.getAttribute("position") as THREE.BufferAttribute;
    const old = out.getAttribute("normal") as THREE.BufferAttribute | undefined;
    const n = pos.count;
    const idx = out.index ? (out.index.array as ArrayLike<number>) : Array.from({ length: n }, (_, i) => i);
    // gewogen vlaknormalen per (afgeronde) positie optellen
    const key = (i: number) => `${Math.round(pos.getX(i) * 1e6)},${Math.round(pos.getY(i) * 1e6)},${Math.round(pos.getZ(i) * 1e6)}`;
    const keys: string[] = new Array(n);
    for (let i = 0; i < n; i++) keys[i] = key(i);
    const acc = new Map<string, THREE.Vector3>();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), fn = new THREE.Vector3();
    for (let t = 0; t + 2 < idx.length; t += 3) {
      a.fromBufferAttribute(pos, idx[t]);
      b.fromBufferAttribute(pos, idx[t + 1]);
      c.fromBufferAttribute(pos, idx[t + 2]);
      fn.subVectors(b, a).cross(c.sub(a));
      for (let k = 0; k < 3; k++) {
        const kk = keys[idx[t + k]];
        const s = acc.get(kk);
        if (s) s.add(fn);
        else acc.set(kk, fn.clone());
      }
    }
    const nrm = new Float32Array(n * 3);
    const on = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const v = acc.get(keys[i]);
      if (old) on.fromBufferAttribute(old, i);
      else on.set(0, 1, 0);
      if (!v || v.lengthSq() < 1e-20) {
        nrm.set([on.x, on.y, on.z], i * 3);
        continue;
      }
      const nn = v.clone().normalize();
      // het teken volgt de oude normaal, zodat de winding niet uitmaakt
      if (old && nn.dot(on) < 0) nn.negate();
      nrm.set([nn.x, nn.y, nn.z], i * 3);
    }
    out.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    if (out.getAttribute("tangent")) out.deleteAttribute("tangent");
    return out;
  }

  /** Mouw als afgeronde buis langs een bot, van dit bot tot het volgende. Stralen in meters. */
  _sleeve(bone: string, next_bone: string, r0: number, r1: number, color: THREE.Color, from = -0.05, to = 1.04): void {
    const b = this._bone[bone];
    const nb = this._bone[next_bone];
    if (!b || !nb) return;
    this._update_rest();
    const tip = b.worldToLocal(nb.getWorldPosition(new THREE.Vector3()));
    const length = tip.length();
    // meters naar botruimte: de schaal van skelet en model samen
    _m.copy(this.matrixWorld).invert().multiply(b.matrixWorld);
    const m_per_unit = new THREE.Vector3().setFromMatrixScale(_m).x;
    if (m_per_unit <= 0.0 || length <= 0.0) return;
    const g = tube(
      [
        [from > 0.0 ? from * length : from / m_per_unit, r0 / m_per_unit, r0 / m_per_unit, 0],
        [length * 0.5, ((r0 + r1) * 0.5) / m_per_unit, ((r0 + r1) * 0.5) / m_per_unit, 0],
        [length * to, r1 / m_per_unit, r1 / m_per_unit, 0],
      ],
      10,
    );
    b.add(meshNode(g, mat(color, { rough: 0.85 })));
  }

  _recolor(_look: Record<string, unknown>): void {
    const f = this.owner_figure;
    const skin = f.skin;
    const cloth = f.cloth;
    const cloth2 = f.cloth2;
    const hair = f.hair_color;
    const shirt = gcolor([0.7, 0.68, 0.63]);
    const tie = this.model_id !== "man_in_suit" ? gcolor([0.22, 0.05, 0.06]) : gcolor([0.12, 0.04, 0.05]);
    const black = gcolor([0.015, 0.015, 0.015]);
    // per materiaalnaam in het model: kleur en ruwheid
    const map: Record<string, [THREE.Color, number]> = {
      Suit: [cloth, 0.85], Shirt: [cloth, 0.85], Pants: [cloth2, 0.85],
      LimeGreen: [cloth, 0.8], Black: [black, 0.45], White: [shirt, 0.75],
      Details: [shirt, 0.75], Tie: [tie, 0.6], TieTexture: [tie, 0.6],
      Skin: [skin, 0.62], Hair: [hair, 0.8], Red: [hair, 0.8],
      Eyebrows: [darkened(hair, 0.4), 0.9], Brown: [darkened(hair, 0.3), 0.9],
      // ogen zonder glans: een gezicht dat in de schaduw lijkt te vallen
      Eye: [black, 1.0], Eyes: [black, 1.0], Gold: [lightened(cloth2, 0.15), 0.5],
    };
    const cache = new Map<string, THREE.Material>();
    this._inst!.traverse((o) => {
      const mi = o as THREE.Mesh;
      if (!mi.isMesh) return;
      const one = (src: THREE.Material): THREE.Material => {
        const key = src?.name ?? "";
        const e = map[key];
        if (!e) return src;
        let m = cache.get(key);
        if (!m) {
          // stof en huid vangen licht zacht, zonder plastic glans
          m = mat(e[0], { rough: e[1] });
          cache.set(key, m);
        }
        return m;
      };
      mi.material = Array.isArray(mi.material) ? mi.material.map(one) : one(mi.material);
    });
  }

  _accessories(look: Record<string, unknown>): void {
    const f = this.owner_figure;
    const want_bun = String(look.hair ?? "") === "bun";
    const want_glasses = !!look.glasses;
    const hb = this._bone.Head;
    if (!(want_bun || want_glasses) || !hb) return;
    this._update_rest();
    // van hoofdbotruimte naar de ruimte van dit knooppunt
    const to_local = this.matrixWorld.clone().invert().multiply(hb.matrixWorld);
    const inv = to_local.clone().invert();
    const hp = new THREE.Vector3().setFromMatrixPosition(to_local);
    let top = hp.clone().add(new THREE.Vector3(0, (0.25 * f.height) / 1.8, 0));
    for (const e of ["Head_end", "HeadTop_End"]) if (this._bone[e]) top = this._bone_pos(e);
    // hoofdmaat: nek tot kruin
    const hh = Math.max(0.12, top.y - hp.y);
    const fc = FACE[this.model_id] ?? FACE.business_man;
    const hair_mat = mat(f.hair_color, { rough: 0.85 });
    const place = (o: THREE.Object3D, basis: THREE.Quaternion, at: THREE.Vector3) => {
      hb.add(o);
      const local = new THREE.Matrix4().compose(at, basis, new THREE.Vector3(1, 1, 1));
      const m = inv.clone().multiply(local);
      m.decompose(o.position, o.quaternion, o.scale);
    };
    if (want_bun) {
      // strakke knot hoog op het achterhoofd
      const bun = meshNode(sphereGeo(0.24 * hh, 0.4 * hh, 14, 8), hair_mat);
      place(bun, new THREE.Quaternion().setFromAxisAngle(RIGHT, 0.5), new THREE.Vector3(hp.x, hp.y + 0.68 * hh, hp.z + 0.55 * hh));
    }
    if (want_glasses) {
      const frame = mat(gcolor([0.02, 0.02, 0.02]), { rough: 0.3, metal: 0.5 });
      const lens = mat(gcolor([0.75, 0.8, 0.85]), { rough: 0.02, metal: 0.7, opacity: 0.3 });
      const y = hp.y + fc.oogh * hh;
      const z = hp.z - fc.front * hh;
      const ex = fc.eye * hh;
      const r = 0.11 * hh;
      const face_on = new THREE.Quaternion().setFromAxisAngle(RIGHT, Math.PI * 0.5);
      const none = new THREE.Quaternion();
      for (const sx of [-1.0, 1.0]) {
        place(meshNode(cylGeo(r, r, 0.004, 14), lens), face_on, new THREE.Vector3(hp.x + sx * ex, y, z));
        place(meshNode(torusGeo(r * 0.9, r * 1.12, 14, 4), frame), face_on, new THREE.Vector3(hp.x + sx * ex, y, z));
        // poot naar het oor
        place(meshNode(boxGeo(0.004, 0.004, 0.5 * hh), frame), none, new THREE.Vector3(hp.x + sx * (ex + r * 1.05), y + 0.004, z + 0.25 * hh));
      }
      place(meshNode(boxGeo(2.0 * ex - 2.0 * r, 0.004, 0.004), frame), none, new THREE.Vector3(hp.x, y + 0.2 * r, z));
    }
  }

  // ---------------------------------------------------------------- beweging

  /**
   * speed in m/s. Kiest stilstaan, lopen of rennen, past de afspeelsnelheid aan de pas aan en
   * legt er een houding overheen: voorovergebogen, kantelend hoofd, en bij het jagen een
   * gretige, schokkerige houding. Met pose = false (niet te zien, ver weg) alleen de keuze en de
   * tijd; de botten worden dan pas bijgewerkt als de docent weer in beeld komt.
   */
  animate(delta: number, speed: number, hunch: number, giant: boolean, pose = true): void {
    const size = this.owner_figure.height / 1.8;
    let want = "idle";
    if (speed > 2.3) want = "run";
    else if (speed > 0.15) want = "walk";
    else if (this.owner_figure.seated && this._names.sit) want = "sit";
    if (want !== this._cur) {
      const next = this._actions[want];
      const prev = this._actions[this._cur];
      next.reset();
      next.play();
      if (prev) prev.crossFadeTo(next, 0.3, false);
      this._cur = want;
    }
    if (want === "walk") this._speed_scale = clampf(speed / (this._def.walk_speed * size), 0.45, 1.8) * (giant ? 0.85 : 1.0);
    else if (want === "run") this._speed_scale = clampf(speed / (this._def.run_speed * size), 0.6, 1.5);
    else this._speed_scale = 0.8;
    this._t += delta;

    let chasing = want === "run";
    let eager = chasing ? 1.0 : 0.0;
    if (this.owner_figure.agitated >= 0.0) {
      eager = this.owner_figure.agitated;
      chasing = eager > 0.5;
    }
    this._lean = lerpf(this._lean, 0.32 * eager, clampf(delta * 3.0, 0.0, 1.0));
    // hoofd: stil staan = traag scheef kantelen; jagen = vooruit gestoken en scheef
    let tilt_target = 0.0;
    if (want === "idle") tilt_target = Math.sin(this._t * 0.37) * 0.3;
    else if (chasing) tilt_target = 0.28;
    this._tilt = lerpf(this._tilt, tilt_target, clampf(delta * (chasing ? 2.0 : 0.8), 0.0, 1.0));
    // af en toe een korte schok in het hoofd
    this._twitch_t -= delta;
    if (this._twitch_t <= 0.0) {
      this._twitch = randf_range(-0.35, 0.35);
      this._twitch_t = chasing ? randf_range(1.5, 4.0) : randf_range(4.0, 11.0);
    }
    this._twitch = lerpf(this._twitch, 0.0, clampf(delta * 9.0, 0.0, 1.0));

    if (!pose) {
      this._pending += delta * this._speed_scale;
      return;
    }
    // botten die de houding aanpast eerst terug naar rust, dan de animatie, dan de houding
    for (const b of [...SPINE_BONES, "Neck", "Head", "UpperArm.L", "UpperArm.R", "LowerArm.L", "LowerArm.R"]) {
      if (this._bone[b]) this._bone[b].quaternion.copy(this._rest[b]);
    }
    this._anim!.update(Math.min(1, this._pending) + delta * this._speed_scale);
    this._pending = 0;

    const bend = hunch + this._lean;
    let n = 0;
    for (const b of SPINE_BONES) if (this._bone[b]) n += 1;
    for (const b of SPINE_BONES) if (this._bone[b]) this._rotate_bone(b, RIGHT, -bend / Math.max(1.0, n));
    // het hoofd blijft vooruit kijken ondanks de buiging, zodat het naar voren gestoken lijkt
    this._rotate_bone("Neck", RIGHT, bend * 0.45);
    this._rotate_bone("Head", FORWARD, this._tilt + this._twitch);
    // bij het jagen grijpen de armen naar voren, de onderarmen half gestrekt
    const reach = this._lean / 0.32;
    if (reach > 0.02) {
      for (const sd of ["L", "R"]) {
        this._rotate_bone("UpperArm." + sd, RIGHT, 0.9 * reach);
        this._rotate_bone("LowerArm." + sd, RIGHT, 0.2 * reach);
      }
    }
    if (want === "idle") this._rotate_bone("Head", UP, Math.sin(this._t * 0.21) * 0.35);
    if (want === "sit") {
      // handen op het toetsenbord, hoofd gebogen naar het scherm; af en toe tikt hij een zet in
      const tap = this._t % 7.0 < 1.2 ? Math.max(0.0, Math.sin(this._t * 9.0)) * 0.05 : 0.0;
      for (const sd of ["L", "R"]) {
        this._rotate_bone("UpperArm." + sd, RIGHT, 0.55);
        this._rotate_bone("LowerArm." + sd, RIGHT, 0.9 + tap);
      }
      this._rotate_bone("Head", RIGHT, -0.35 + Math.sin(this._t * 0.3) * 0.05);
    }
  }

  /** animatietijd die nog moet worden ingehaald (als de docent niet te zien was) */
  _pending = 0;

  /**
   * Draait een bot om een as in de ruimte van dit knooppunt (y omhoog, -z vooruit), om het
   * eigen draaipunt, bovenop de huidige animatiehouding.
   */
  _rotate_bone(bname: string, axis_local: THREE.Vector3, angle: number): void {
    const b = this._bone[bname];
    if (!b || Math.abs(angle) < 0.0001) return;
    this.updateWorldMatrix(true, false);
    const axis = _v.copy(axis_local).transformDirection(this.matrixWorld);
    const parent = b.parent!;
    parent.updateWorldMatrix(true, false);
    parent.getWorldQuaternion(_q).invert();
    axis.applyQuaternion(_q).normalize();
    b.quaternion.premultiply(_q2.setFromAxisAngle(axis, angle));
  }
}
