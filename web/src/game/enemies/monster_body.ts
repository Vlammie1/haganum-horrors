import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clampf, lerpf, move_toward, randf, randf_range } from "../../engine/core";
import { boxGeo, cylGeo, gcolor, lightened, mat, meshNode, node, prewarm, sphereGeo, torusGeo, tube } from "./shapes";
import { withVolume } from "../../render/materials";

/**
 * scripts/enemies/monster_body.gd. Het monster: te lang en uitgemergeld, donkere natte huid, een
 * kromme rug met uitstekende ribben en wervels, armen tot op de grond met lange klauwvingers,
 * benen met een knie die achteruit buigt, en een schedel met zwak oplichtende ogen en een kaak die
 * veel te ver openvalt over rijen tanden. Het beweegt met rukken: even stil, dan ineens verder.
 * Soms draait het hoofd rond, soms loopt het op handen en voeten.
 * Alles procedureel; geen echt wezen of persoon.
 * Zelfde aanroep als Humanoid: configure(look), height, hunch, animate(delta, speed, giant).
 *
 * Opbouw zoals in Godot (dezelfde knopen en maten). Daarna gaan alle losse vormen per materiaal
 * samen in één SkinnedMesh met de bewegende knopen als botten: vijf draw calls in plaats van
 * een paar honderd.
 */
const TAU = Math.PI * 2;
const PI = Math.PI;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class MonsterBody extends THREE.Object3D {
  height = 2.7;
  hunch = 0.85;
  skin = gcolor([0.085, 0.08, 0.075]);
  eye_color = gcolor([0.95, 0.88, 0.62]);
  /** 0 = rustig zwerven, 1 = jagen: leunt voorover, armen naar voren, kaak open. */
  agitated = 0.0;
  /** Schrikmoment: kaak helemaal open, hoofd trilt. */
  screaming = false;
  /** Hoe hard het lijf nu beweegt (voor de schokkerige gang); de docent leest dit uit. */
  speed_factor = 1.0;
  /** Als dit gezet is, kijkt de kop recht naar dit punt (schrikmoment). */
  face_target: THREE.Vector3 | null = null;

  _s = 1.0;
  _hips!: THREE.Object3D;
  _spine!: THREE.Object3D;
  _neck!: THREE.Object3D;
  _head!: THREE.Object3D;
  _jaw!: THREE.Object3D;
  _thigh: THREE.Object3D[] = [];
  _shin: THREE.Object3D[] = [];
  _foot: THREE.Object3D[] = [];
  _arm: THREE.Object3D[] = [];
  _fore: THREE.Object3D[] = [];
  _hand: THREE.Object3D[] = [];
  _fingers: THREE.Object3D[][] = [[], []];
  _eye_mat!: THREE.MeshBasicMaterial;
  _eye_energy = 2.2;
  _phase = 0.0;
  _t = randf() * 10.0;
  _twitch_t = 0.0;
  _head_target = new THREE.Vector3();
  _jaw_pulse = 0.0;
  _spin = 0.0;
  _spin_left = 0.0;
  _crawl = 0.0;
  _crawl_target = 0.0;
  _crawl_t = 6.0;
  /** Rukken: het lijf staat even stil en springt dan naar de nieuwe houding. */
  _hold = 0.0;
  _burst = 0.0;
  _pose: Record<string, number> = {};
  private _bones: THREE.Bone[] = [];
  private _built = false;

  constructor() {
    super();
    this.rotation.order = "YXZ";
  }

  configure(def: Record<string, unknown>): void {
    this.height = Number(def.height ?? this.height);
    this.hunch = Number(def.hunch ?? this.hunch);
    if (def.skin) this.skin = gcolor(String(def.skin));
    if (def.eyes) this.eye_color = gcolor(String(def.eyes));
  }

  /** Bewegende knoop: wordt een bot van de SkinnedMesh. */
  private _bone(): THREE.Object3D {
    const b = new THREE.Bone();
    b.rotation.order = "YXZ";
    this._bones.push(b);
    return b;
  }

  _ready(): void {
    if (this._built) return;
    this._built = true;
    this._s = this.height / 2.3;
    const s = this._s;
    const m_skin = mat(this.skin, { rough: 0.48, specular: 0.5, clearcoat: 0.45, clearcoatRough: 0.28 });
    const m_bone = mat(lightened(this.skin, 0.12), { rough: 0.55, clearcoat: 0.25 });
    const m_dark = mat(gcolor([0.09, 0.0, 0.01]), { rough: 0.1, clearcoat: 1.0 });
    const m_teeth = mat(gcolor([0.72, 0.68, 0.56]), { rough: 0.25 });
    const m_claw = mat(gcolor([0.16, 0.14, 0.12]), { rough: 0.15, specular: 0.9 });
    // Godot: onbelicht, met gloed; de kleur zelf telt mee in de nabewerking (bloei)
    this._eye_mat = withVolume(new THREE.MeshBasicMaterial({ color: this.eye_color.clone() }), "basic");

    this._hips = this._bone();
    this._hips.position.y = 1.12 * s;
    this.add(this._hips);
    this._hips.add(meshNode(tube([[-0.08 * s, 0.1 * s, 0.07 * s, 0], [0.0, 0.13 * s, 0.08 * s, 0], [0.07 * s, 0.09 * s, 0.065 * s, 0]], 10, true), m_skin));
    this._hips.add(this._ball(V(0, 0.02 * s, 0.08 * s), 0.05 * s, m_bone));

    // benen: dij naar voren, scheen naar achteren (knie buigt verkeerd om), lange middenvoet
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? -1.0 : 1.0;
      const thigh = this._bone();
      thigh.position.set(sx * 0.12 * s, -0.02 * s, 0);
      this._hips.add(thigh);
      thigh.add(meshNode(tube([[0, 0.06 * s, 0.055 * s, 0], [-0.2 * s, 0.045 * s, 0.045 * s, 0], [-0.52 * s, 0.026 * s, 0.03 * s, 0]], 10, true), m_skin));
      thigh.add(this._ball(V(0, -0.52 * s, 0.01 * s), 0.042 * s, m_bone));
      const shin = this._bone();
      shin.position.y = -0.52 * s;
      thigh.add(shin);
      shin.add(meshNode(tube([[0, 0.03 * s, 0.032 * s, 0], [-0.3 * s, 0.018 * s, 0.022 * s, 0.01 * s], [-0.55 * s, 0.015 * s, 0.017 * s, 0]], 10, true), m_skin));
      const foot = this._bone();
      foot.position.y = -0.55 * s;
      shin.add(foot);
      foot.add(this._ball(V(0, 0, 0), 0.028 * s, m_bone));
      foot.add(meshNode(tube([[0, 0.02 * s, 0.02 * s, 0], [-0.3 * s, 0.014 * s, 0.026 * s, 0]], 10, true), m_skin));
      for (let k = 0; k < 3; k++) {
        const toe = node();
        toe.position.set((k - 1) * 0.025 * s, -0.3 * s, 0);
        toe.rotation.set(1.35, 0, (k - 1) * 0.3);
        foot.add(toe);
        toe.add(meshNode(tube([[0, 0.011 * s, 0.011 * s, 0], [-0.1 * s, 0.007 * s, 0.007 * s, 0]], 6, true), m_skin));
        toe.add(this._claw(V(0, -0.1 * s, 0), 0.007 * s, 0.09 * s, m_claw));
      }
      this._thigh[side] = thigh;
      this._shin[side] = shin;
      this._foot[side] = foot;
    }

    // romp: smalle taille, uitstekende ribben, wervels als stekels op de rug
    this._spine = this._bone();
    this._spine.position.y = 0.06 * s;
    this._hips.add(this._spine);
    this._spine.add(
      meshNode(
        tube(
          [
            [0.0, 0.1 * s, 0.07 * s, 0], [0.2 * s, 0.06 * s, 0.045 * s, 0],
            [0.42 * s, 0.13 * s, 0.1 * s, 0.01 * s], [0.65 * s, 0.16 * s, 0.1 * s, 0.01 * s],
            [0.84 * s, 0.18 * s, 0.075 * s, 0.02 * s], [0.92 * s, 0.06 * s, 0.05 * s, 0.01 * s],
          ],
          10,
          true,
        ),
        m_skin,
      ),
    );
    for (let k = 0; k < 8; k++) {
      const r = (0.12 + 0.035 * Math.sin((k / 7.0) * PI)) * s;
      const rib = meshNode(torusGeo(r, r + 0.016 * s, 16, 6), m_bone);
      rib.position.set(0, (0.36 + k * 0.06) * s, 0.012 * s);
      rib.scale.set(1.0, 1.0, 0.72);
      rib.rotation.x = 0.3;
      this._spine.add(rib);
    }
    for (let k = 0; k < 11; k++) {
      const spike = this._claw(V(0, (0.02 + k * 0.085) * s, 0.08 * s), 0.016 * s, (0.05 + 0.03 * Math.sin(k * 0.9)) * s, m_bone);
      spike.rotation.x = -(PI * 0.5 + 0.4);
      this._spine.add(spike);
    }

    // armen: hangen tot op de grond, vijf lange vingers met klauwen
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? -1.0 : 1.0;
      const arm = this._bone();
      arm.position.set(sx * 0.21 * s, 0.82 * s, 0);
      this._spine.add(arm);
      arm.add(this._ball(V(0, 0, 0), 0.055 * s, m_bone));
      arm.add(meshNode(tube([[0, 0.042 * s, 0.042 * s, 0], [-0.3 * s, 0.026 * s, 0.028 * s, 0], [-0.7 * s, 0.02 * s, 0.022 * s, 0]], 10, true), m_skin));
      const fore = this._bone();
      fore.position.y = -0.7 * s;
      arm.add(fore);
      fore.add(this._ball(V(0, 0, 0), 0.03 * s, m_bone));
      fore.add(meshNode(tube([[0, 0.022 * s, 0.022 * s, 0], [-0.4 * s, 0.016 * s, 0.018 * s, 0], [-0.72 * s, 0.013 * s, 0.015 * s, 0]], 10, true), m_skin));
      const hand = this._bone();
      hand.position.y = -0.72 * s;
      fore.add(hand);
      hand.add(meshNode(tube([[0, 0.018 * s, 0.032 * s, 0], [-0.09 * s, 0.014 * s, 0.045 * s, 0]], 8, true), m_skin));
      const fingers: THREE.Object3D[] = [];
      for (let k = 0; k < 5; k++) {
        const f = this._bone();
        f.position.set(0, -0.09 * s, (k - 2.0) * 0.02 * s);
        f.rotation.z = sx * (k - 2.0) * 0.07;
        hand.add(f);
        const len1 = (0.2 + 0.03 * (2.0 - Math.abs(k - 2.0))) * s;
        f.add(meshNode(tube([[0, 0.008 * s, 0.008 * s, 0], [-len1, 0.006 * s, 0.006 * s, 0]], 6, true), m_skin));
        f.add(this._ball(V(0, -len1, 0), 0.008 * s, m_bone));
        const tip = node();
        tip.position.y = -len1;
        f.add(tip);
        tip.add(meshNode(tube([[0, 0.006 * s, 0.006 * s, 0], [-0.13 * s, 0.004 * s, 0.004 * s, 0]], 6, true), m_skin));
        tip.add(this._claw(V(0, -0.13 * s, 0), 0.006 * s, 0.11 * s, m_claw));
        fingers.push(f);
      }
      this._arm[side] = arm;
      this._fore[side] = fore;
      this._hand[side] = hand;
      this._fingers[side] = fingers;
    }

    // nek en schedel
    this._neck = this._bone();
    this._neck.position.y = 0.9 * s;
    this._spine.add(this._neck);
    this._neck.add(meshNode(tube([[0, 0.042 * s, 0.042 * s, 0], [0.42 * s, 0.032 * s, 0.035 * s, 0]], 10, true), m_skin));
    for (let k = 0; k < 5; k++) this._neck.add(this._ball(V(0, (0.04 + k * 0.085) * s, 0.035 * s), 0.018 * s, m_bone));
    this._head = this._bone();
    this._head.position.y = 0.42 * s;
    this._head.scale.setScalar(1.1);
    this._neck.add(this._head);
    // schedel ligt langs -z (naar voren): smal, lang, met een bult achteraan
    const skull = node();
    skull.rotation.x = -PI * 0.5;
    this._head.add(skull);
    skull.add(
      meshNode(
        tube(
          [
            [-0.09 * s, 0.05 * s, 0.06 * s, 0.03 * s], [-0.02 * s, 0.09 * s, 0.1 * s, 0.03 * s],
            [0.06 * s, 0.1 * s, 0.1 * s, 0.01 * s], [0.15 * s, 0.08 * s, 0.075 * s, 0.0],
            [0.25 * s, 0.05 * s, 0.045 * s, -0.01 * s], [0.3 * s, 0.025 * s, 0.025 * s, -0.02 * s],
          ],
          10,
          true,
        ),
        m_skin,
      ),
    );
    // vier ogen die zwak oplichten, scheef en ongelijk
    const eyes = [V(-0.05, 0.05, -0.15), V(0.05, 0.05, -0.15), V(-0.07, 0.03, -0.1), V(0.065, 0.025, -0.095)];
    eyes.forEach((e, k) => this._head.add(this._ball(e.clone().multiplyScalar(s), (k < 2 ? 0.016 : 0.01) * s, this._eye_mat)));
    // bek: zwart-rood binnenin, kaak die veel te ver open kan
    this._head.add(meshNode(boxGeo(0.1 * s, 0.04 * s, 0.24 * s), m_dark, V(0, -0.04 * s, -0.12 * s)));
    this._jaw = this._bone();
    this._jaw.position.set(0, -0.035 * s, 0.03 * s);
    this._head.add(this._jaw);
    const jaw_mesh = node();
    jaw_mesh.rotation.x = -PI * 0.5;
    this._jaw.add(jaw_mesh);
    jaw_mesh.add(meshNode(tube([[0.0, 0.065 * s, 0.03 * s, -0.02 * s], [0.2 * s, 0.05 * s, 0.024 * s, -0.025 * s], [0.32 * s, 0.02 * s, 0.014 * s, -0.025 * s]], 10, true), m_skin));
    this._jaw.add(meshNode(boxGeo(0.09 * s, 0.02 * s, 0.26 * s), m_dark, V(0, 0.0, -0.14 * s)));
    // te veel tanden: twee rijen boven en onder
    for (let row = 0; row < 2; row++)
      for (let k = 0; k < 13; k++) {
        const u = k / 12.0;
        const z = -(0.04 + u * 0.24) * s - row * 0.012 * s;
        const w = (0.05 - u * 0.032) * s - row * 0.012 * s;
        for (let side = 0; side < 2; side++) {
          const sx = side === 0 ? -1.0 : 1.0;
          const upper = this._claw(V(sx * w, -0.045 * s, z), (0.006 - row * 0.002) * s, (0.05 + 0.02 * Math.sin(k * 2.3)) * s, m_teeth);
          upper.rotation.set(0, 0, sx * 0.15);
          this._head.add(upper);
          const lower = this._claw(V(sx * w * 0.92, 0.005 * s, z), (0.005 - row * 0.0015) * s, (0.04 + 0.02 * Math.cos(k * 1.7)) * s, m_teeth);
          lower.rotation.set(PI, 0, -sx * 0.15);
          this._jaw.add(lower);
        }
      }
    this._head_target.set(0, 0, 0);
    this._skin_up();
  }

  /**
   * Alle vormen per materiaal samenvoegen tot één SkinnedMesh; elk hoekpunt hangt helemaal aan
   * de dichtstbijzijnde bewegende knoop erboven (een bot).
   */
  private _skin_up(): void {
    this.updateMatrixWorld(true);
    const inv = this.matrixWorld.clone().invert();
    const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const meshes: THREE.Mesh[] = [];
    this.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const m = new THREE.Matrix4();
    for (const mi of meshes) {
      let b: THREE.Object3D | null = mi.parent;
      while (b && !(b as THREE.Bone).isBone) b = b.parent;
      const bi = b ? this._bones.indexOf(b as THREE.Bone) : 0;
      const g = (mi.geometry.index ? mi.geometry.toNonIndexed() : mi.geometry.clone()) as THREE.BufferGeometry;
      for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
      m.multiplyMatrices(inv, mi.matrixWorld);
      g.applyMatrix4(m);
      const n = g.getAttribute("position").count;
      const si = new Uint16Array(n * 4);
      const sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        si[i * 4] = bi;
        sw[i * 4] = 1;
      }
      g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw, 4));
      const mm = mi.material as THREE.Material;
      if (!groups.has(mm)) groups.set(mm, []);
      groups.get(mm)!.push(g);
      mi.parent!.remove(mi);
      mi.geometry.dispose();
    }
    const skel = new THREE.Skeleton(this._bones);
    for (const [mm, list] of groups) {
      const g = mergeGeometries(list, false)!;
      const sm = new THREE.SkinnedMesh(g, mm);
      sm.castShadow = true;
      sm.receiveShadow = true;
      // de docent bepaalt zelf of het lijf te zien is (Teacher._visibility)
      sm.frustumCulled = false;
      this.add(sm);
      sm.bind(skel, sm.matrixWorld);
    }
    prewarm(this);
  }

  /** Loopcyclus, rukken en schokken. speed in m/s. agitated (0..1) maakt het wezen jachtiger. */
  animate(delta: number, speed: number, _giant = false): void {
    if (!this._built) this._ready();
    this._t += delta;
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
    this._hold = Math.max(0.0, this._hold - delta);
    const amp = clampf(speed / 1.4, 0.0, 1.7);
    this._phase += delta * speed * 2.0;
    const ag = this.screaming ? 1.0 : this.agitated;

    // soms op handen en voeten, vaker als het jaagt
    this._crawl_t -= delta;
    if (this._crawl_t <= 0.0) {
      this._crawl_t = randf_range(4.0, 10.0);
      this._crawl_target = randf() < (this.agitated > 0.5 ? 0.45 : 0.2) ? 1.0 : 0.0;
    }
    if (this.screaming) this._crawl_target = 0.0;
    this._crawl = move_toward(this._crawl, this._crawl_target, delta * 1.6);
    const cr = this._crawl;

    let pose: Record<string, number> = {};
    for (let side = 0; side < 2; side++) {
      const p = this._phase + (side === 1 ? PI : 0.0);
      const sx = side === 0 ? -1.0 : 1.0;
      pose["thigh" + side] = 0.6 + Math.sin(p) * 0.42 * amp + ag * 0.15 + cr * 0.5;
      pose["shin" + side] = -1.35 - Math.max(0.0, Math.sin(p + 1.3)) * 0.55 * amp - cr * 0.4;
      pose["foot" + side] = 0.78 + Math.max(0.0, -Math.sin(p + 0.4)) * 0.4 * amp;
      // armen: slap slingerend, grijpend bij de jacht, of als voorpoten op de grond
      const walk_arm = this.hunch * 0.85 - Math.sin(p) * 0.28 * amp + ag * (0.9 + 0.15 * Math.sin(this._t * 9.0 + side));
      const crawl_arm = 0.55 + Math.sin(p + PI) * 0.5 * amp;
      pose["arm" + side] = lerpf(walk_arm, crawl_arm, cr);
      pose["armz" + side] = sx * (0.1 + 0.05 * Math.sin(this._t * 0.7 + side) + cr * 0.15 + (this.screaming ? 0.5 : 0.0));
      pose["fore" + side] = lerpf(0.2 + ag * 0.35, 0.9 + Math.max(0.0, Math.sin(p)) * 0.4 * amp, cr) + (this.screaming ? 0.8 : 0.0);
    }
    pose.hips_y = 1.12 * this._s - 0.06 * this._s * ag - 0.38 * this._s * cr + Math.abs(Math.sin(this._phase)) * 0.05 * amp;
    pose.spine_x = -(this.hunch + 0.18 * ag + 0.55 * cr + Math.sin(this._t * 1.1) * 0.03) + (this.screaming ? 0.6 : 0.0);
    pose.spine_z = Math.sin(this._phase * 0.5) * 0.07 * amp + Math.sin(this._t * 0.5) * 0.04;
    pose.neck_x = -0.35 + 0.25 * ag + 0.7 * cr;

    // met rukken: tijdens een stilte blijft de vorige houding staan
    if (this._hold > 0.0 && Object.keys(this._pose).length && !this.screaming) pose = this._pose;
    else this._pose = pose;
    for (let side = 0; side < 2; side++) {
      this._thigh[side].rotation.x = pose["thigh" + side];
      this._shin[side].rotation.x = pose["shin" + side];
      this._foot[side].rotation.x = pose["foot" + side];
      this._arm[side].rotation.x = pose["arm" + side];
      this._arm[side].rotation.z = pose["armz" + side];
      this._fore[side].rotation.x = pose["fore" + side];
      const fingers = this._fingers[side];
      for (let k = 0; k < fingers.length; k++) {
        fingers[k].rotation.x = 0.35 + 0.3 * Math.sin(this._t * (3.0 + k) + k * 1.7) * (0.4 + ag) - ag * 0.25 - (this.screaming ? 0.5 : 0.0);
      }
    }
    this._hips.position.y = pose.hips_y;
    this._spine.rotation.x = pose.spine_x;
    this._spine.rotation.z = pose.spine_z;
    this._neck.rotation.x = pose.neck_x;

    // hoofd: lange stiltes en dan een plotselinge schok; soms draait het helemaal rond
    this._twitch_t -= delta;
    if (this._twitch_t <= 0.0) {
      this._twitch_t = ag > 0.5 ? randf_range(0.2, 0.8) : randf_range(0.7, 2.8);
      this._head_target.set(randf_range(-0.35, 0.45), randf_range(-0.8, 0.8) * (1.0 - ag * 0.5), randf_range(-0.9, 0.9));
      if (randf() < 0.3) this._jaw_pulse = 1.0;
      if (randf() < 0.12 && this._spin_left === 0.0) this._spin_left = TAU * (randf() < 0.5 ? 1.0 : -1.0);
    }
    if (this._spin_left !== 0.0) {
      const step = Math.sign(this._spin_left) * Math.min(Math.abs(this._spin_left), delta * 9.0);
      this._spin += step;
      this._spin_left -= step;
      if (Math.abs(this._spin_left) < 0.001) {
        this._spin_left = 0.0;
        this._spin = 0.0;
      }
    }
    const base = V(0.9 - 0.1 * ag - 0.6 * this._crawl, 0.0, this._spin);
    let want = base.add(this._head_target);
    if (this.screaming) want = V(0.95 + randf_range(-0.06, 0.06), randf_range(-0.08, 0.08), randf_range(-0.12, 0.12));
    const k = clampf(delta * 26.0, 0.0, 1.0);
    const hr = this._head.rotation;
    hr.set(lerpf(hr.x, want.x, k), lerpf(hr.y, want.y, k), lerpf(hr.z, want.z, k));
    if (this.face_target) {
      const hp = this._head.getWorldPosition(new THREE.Vector3());
      const dir = this.face_target.clone().sub(hp);
      if (dir.length() > 0.01) {
        // Godot: Basis.looking_at(dir), dan de snuit omhoog zodat de wijd open bek recht naar de camera gaapt
        const lm = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir.normalize(), new THREE.Vector3(0, 1, 0));
        const q = new THREE.Quaternion().setFromRotationMatrix(lm);
        const bx = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
        q.premultiply(new THREE.Quaternion().setFromAxisAngle(bx, 0.8 + randf_range(-0.05, 0.05)));
        const bz = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
        q.premultiply(new THREE.Quaternion().setFromAxisAngle(bz, randf_range(-0.1, 0.1)));
        // naar de ruimte van de nek
        this._neck.updateWorldMatrix(true, false);
        const pq = this._neck.getWorldQuaternion(new THREE.Quaternion());
        this._head.quaternion.copy(pq.invert().multiply(q));
      }
    }
    this._jaw_pulse = Math.max(0.0, this._jaw_pulse - delta * 1.2);
    let jaw = 0.08 + ag * 0.6 + this._jaw_pulse * 0.9 + 0.08 * Math.sin(this._t * 13.0) * ag;
    if (this.screaming) jaw = 1.65 + 0.08 * Math.sin(this._t * 40.0);
    this._jaw.rotation.x = -jaw;
    // ogen: zwak, en flakkerend als het jaagt
    this._eye_energy = 1.6 + ag * 1.6 + (ag > 0.5 ? 0.8 * Math.sin(this._t * 23.0) : 0.0);
    // onbelicht: albedo plus gloed
    this._eye_mat.color.copy(this.eye_color).multiplyScalar(1 + this._eye_energy);
  }

  /** Kaak wijd open (bij een grom of gil). */
  open_jaw(amount = 1.0): void {
    this._jaw_pulse = Math.max(this._jaw_pulse, amount * 1.5);
  }

  /** Plek van het hoofd in de wereld (voor het schrikmoment en het eten). */
  head_position(): THREE.Vector3 {
    if (this._head) {
      this._head.updateWorldMatrix(true, false);
      return this._head.getWorldPosition(new THREE.Vector3());
    }
    return this.getWorldPosition(new THREE.Vector3()).add(V(0, 2, 0));
  }

  /** Midden van de open bek (tussen bovenkaak en onderkaak), voor het schrikmoment. */
  mouth_position(): THREE.Vector3 {
    if (!this._head || !this._jaw) return this.head_position();
    this._jaw.updateWorldMatrix(true, false);
    const upper = this._head.localToWorld(V(0, -0.04 * this._s, -0.16 * this._s));
    const lower = this._jaw.localToWorld(V(0, 0.0, -0.16 * this._s));
    return upper.add(lower).multiplyScalar(0.5);
  }

  hand_position(): THREE.Vector3 {
    if (this._hand[1]) {
      this._hand[1].updateWorldMatrix(true, false);
      return this._hand[1].getWorldPosition(new THREE.Vector3());
    }
    return this.getWorldPosition(new THREE.Vector3()).add(V(0, 1, 0));
  }

  // ---------------------------------------------------------------- vormen

  private _ball(pos: THREE.Vector3, r: number, m: THREE.Material): THREE.Mesh {
    return meshNode(sphereGeo(r, r * 2.0, 8, 5), m, pos);
  }

  /** Spits kegeltje (klauw, tand, stekel): de basis zit op pos, de punt wijst langs -y. */
  private _claw(pos: THREE.Vector3, r: number, h: number, m: THREE.Material): THREE.Object3D {
    const holder = node();
    holder.position.copy(pos);
    const mi = meshNode(cylGeo(r, 0.0, h, 5), m);
    mi.position.y = -h * 0.5;
    holder.add(mi);
    return holder;
  }
}
