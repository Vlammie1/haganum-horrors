import * as THREE from "three";
import { clampf, lerpf, randf } from "../../engine/core";
import { HumanoidModel } from "./humanoid_model";
import { boxGeo, gcolor, luminance, mat, meshNode, node, prewarm, prismGeo, sphereGeo, tube } from "./shapes";

/**
 * scripts/enemies/humanoid.gd. Mensfiguur voor docenten. Standaard een geriggd CC0-model met
 * echte animaties (zie HumanoidModel en public/models/CREDITS.md), gekleurd naar de "look" in
 * data/characters.json. Lukt dat niet, dan een eigen figuur met gelede benen en armen.
 * Geen echte personen.
 *   look.model (optioneel): business_man, man_in_suit, woman_dress of procedural.
 *   Zonder model: dress = woman_dress, coat of grijs haar of kaal = man_in_suit, anders business_man.
 */
const PI = Math.PI;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class Humanoid extends THREE.Object3D {
  height = 1.85;
  /** suit, dress, coat */
  outfit = "suit";
  /** short, bun, bald */
  hair = "short";
  glasses = false;
  hunch = 0.0;
  skin = gcolor([0.78, 0.72, 0.66]);
  cloth = gcolor([0.1, 0.1, 0.11]);
  cloth2 = gcolor([0.2, 0.2, 0.21]);
  hair_color = gcolor([0.12, 0.11, 0.1]);
  model = "";
  /** Optioneel, 0 tot 1: hoe opgejaagd de houding is. Negatief = afleiden uit de snelheid. */
  agitated = -1.0;
  /** Zit op een stoel (alleen modellen met een zitanimatie). */
  seated = false;
  /** Teacher zet dit: false als de docent niet te zien is (dan alleen de tijd bijhouden). */
  pose_visible = true;

  _rig: HumanoidModel | null = null;
  _look: Record<string, unknown> = {};

  _hips: THREE.Object3D | null = null;
  _spine!: THREE.Object3D;
  _head!: THREE.Object3D;
  _thigh: THREE.Object3D[] = [];
  _knee: THREE.Object3D[] = [];
  _shoulder: THREE.Object3D[] = [];
  _elbow: THREE.Object3D[] = [];
  _phase = 0.0;
  _idle_t = randf() * 10.0;
  _look_tilt = 0.0;
  private _waiting = false;

  constructor() {
    super();
    this.rotation.order = "YXZ";
  }

  configure(def: Record<string, unknown>): void {
    this.height = Number(def.height ?? this.height);
    this.outfit = String(def.outfit ?? this.outfit);
    this.hair = String(def.hair ?? this.hair);
    this.glasses = !!(def.glasses ?? this.glasses);
    this.hunch = Number(def.hunch ?? this.hunch);
    if (def.skin) this.skin = gcolor(String(def.skin));
    if (def.cloth) this.cloth = gcolor(String(def.cloth));
    if (def.cloth2) this.cloth2 = gcolor(String(def.cloth2));
    if (def.hair_color) this.hair_color = gcolor(String(def.hair_color));
    this.model = String(def.model ?? "");
    this._look = def;
  }

  _pick_model(): string {
    if (this.model !== "") return this.model;
    if (this.outfit === "dress") return "woman_dress";
    if (this.outfit === "coat" || this.hair === "bald" || luminance(this.hair_color) > 0.3) return "man_in_suit";
    return "business_man";
  }

  _ready(): void {
    const pick = this._pick_model();
    if (pick !== "procedural") {
      const st = HumanoidModel.ready(pick);
      if (st === null) {
        // het model komt nog binnen: dan bouwen (in Godot laadt het meteen)
        if (!this._waiting) {
          this._waiting = true;
          void HumanoidModel.preload(pick).then(() => {
            this._waiting = false;
            this._ready();
          });
        }
        return;
      }
      if (st) {
        const look = { ...this._look, height: this.height };
        const rig = new HumanoidModel();
        rig.owner_figure = this;
        this.add(rig);
        if (rig.build(pick, look)) {
          this._rig = rig;
          prewarm(rig);
          return;
        }
        this.remove(rig);
      }
    }
    this._build_procedural();
  }

  _build_procedural(): void {
    const H = this.height;
    const m_skin = mat(this.skin, { rough: 0.55 });
    const m_cloth = mat(this.cloth, { rough: 0.9 });
    const m_cloth2 = mat(this.cloth2, { rough: 0.85 });
    const m_dark = mat(gcolor([0.02, 0.02, 0.02]), { rough: 0.6 });
    const m_hair = mat(this.hair_color, { rough: 0.8 });
    const m_shirt = mat(gcolor([0.82, 0.8, 0.76]), { rough: 0.7 });

    const hips = node();
    this._hips = hips;
    hips.position.y = 0.52 * H;
    this.add(hips);
    // bekken
    hips.add(meshNode(tube([[-0.06 * H, 0.09 * H, 0.06 * H, 0], [0.0, 0.1 * H, 0.065 * H, 0], [0.05 * H, 0.09 * H, 0.06 * H, 0]]), this.outfit !== "dress" ? m_cloth2 : m_cloth));

    // benen
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? -1.0 : 1.0;
      const thigh = node();
      thigh.position.set(sx * 0.05 * H, -0.03 * H, 0);
      hips.add(thigh);
      const leg_mat = this.outfit !== "dress" ? m_cloth2 : mat(gcolor([0.12, 0.1, 0.1]), { rough: 0.7 });
      thigh.add(meshNode(tube([[0, 0.042 * H, 0.045 * H, 0], [-0.24 * H, 0.03 * H, 0.032 * H, 0]]), leg_mat));
      const knee = node();
      knee.position.y = -0.24 * H;
      thigh.add(knee);
      knee.add(meshNode(tube([[0, 0.03 * H, 0.032 * H, 0], [-0.22 * H, 0.02 * H, 0.022 * H, 0]]), leg_mat));
      knee.add(meshNode(boxGeo(0.05 * H, 0.035 * H, 0.14 * H), m_dark, V(0, -0.245 * H, -0.035 * H)));
      this._thigh[side] = thigh;
      this._knee[side] = knee;
    }

    // romp
    this._spine = node();
    this._spine.position.y = 0.04 * H;
    this._spine.rotation.x = this.hunch;
    hips.add(this._spine);
    const torso_mat = m_cloth;
    this._spine.add(
      meshNode(
        tube([
          [0.0, 0.095 * H, 0.06 * H, 0], [0.1 * H, 0.085 * H, 0.058 * H, 0],
          [0.2 * H, 0.1 * H, 0.065 * H, -0.005 * H], [0.27 * H, 0.11 * H, 0.06 * H, 0],
          [0.3 * H, 0.06 * H, 0.045 * H, 0],
        ]),
        torso_mat,
      ),
    );
    if (this.outfit === "suit") {
      // hemdkraag en das
      this._spine.add(meshNode(tube([[0.27 * H, 0.035 * H, 0.03 * H, -0.03 * H], [0.31 * H, 0.03 * H, 0.028 * H, -0.02 * H]]), m_shirt));
      this._spine.add(meshNode(boxGeo(0.025 * H, 0.16 * H, 0.008 * H), mat(gcolor([0.25, 0.05, 0.06]), { rough: 0.6 }), V(0, 0.2 * H, -0.064 * H)));
    }
    if (this.outfit === "dress") {
      // lange rok tot halverwege de kuit
      hips.add(meshNode(tube([[0.02 * H, 0.1 * H, 0.068 * H, 0], [-0.2 * H, 0.13 * H, 0.1 * H, 0], [-0.4 * H, 0.15 * H, 0.12 * H, 0]]), m_cloth));
    }
    if (this.outfit === "coat") {
      // lange jas van de schouders tot onder de knie
      hips.add(meshNode(tube([[0.03 * H, 0.105 * H, 0.07 * H, 0], [-0.2 * H, 0.12 * H, 0.085 * H, 0.01 * H], [-0.36 * H, 0.13 * H, 0.095 * H, 0.015 * H]]), m_cloth));
    }

    // hals en hoofd
    this._spine.add(meshNode(tube([[0.29 * H, 0.025 * H, 0.025 * H, 0], [0.35 * H, 0.022 * H, 0.022 * H, 0.005 * H]]), m_skin));
    this._head = node();
    this._head.position.set(0, 0.36 * H, 0.0);
    this._spine.add(this._head);
    this._build_head(H, m_skin, m_dark, m_hair);

    // armen
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? -1.0 : 1.0;
      const sh = node();
      sh.position.set(sx * 0.115 * H, 0.27 * H, 0);
      this._spine.add(sh);
      sh.add(meshNode(tube([[0, 0.03 * H, 0.032 * H, 0], [-0.17 * H, 0.024 * H, 0.025 * H, 0]]), torso_mat));
      const el = node();
      el.position.y = -0.17 * H;
      sh.add(el);
      el.add(meshNode(tube([[0, 0.024 * H, 0.025 * H, 0], [-0.15 * H, 0.018 * H, 0.019 * H, 0]]), torso_mat));
      // hand met lange vingers
      el.add(meshNode(tube([[-0.15 * H, 0.02 * H, 0.012 * H, 0], [-0.21 * H, 0.016 * H, 0.008 * H, 0], [-0.25 * H, 0.008 * H, 0.005 * H, 0]]), m_skin));
      this._shoulder[side] = sh;
      this._elbow[side] = el;
    }
    this.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    prewarm(this);
  }

  _build_head(H: number, m_skin: THREE.Material, m_dark: THREE.Material, m_hair: THREE.Material): void {
    const hd = this._head;
    const skull = meshNode(sphereGeo(0.06 * H, 0.13 * H, 16, 10), m_skin);
    skull.scale.set(0.92, 1.0, 1.05);
    skull.position.y = 0.06 * H;
    hd.add(skull);
    // kaak, neus, wenkbrauwen, oogkassen en mond: een algemeen, ingevallen gezicht
    hd.add(meshNode(sphereGeo(0.045 * H, 0.07 * H), m_skin, V(0, 0.025 * H, -0.012 * H)));
    const nose = meshNode(prismGeo(0.018 * H, 0.03 * H, 0.02 * H), m_skin, V(0, 0.055 * H, -0.058 * H));
    nose.rotation.x = -0.3;
    hd.add(nose);
    for (const sx of [-1.0, 1.0]) {
      hd.add(meshNode(sphereGeo(0.017 * H, 0.022 * H), m_dark, V(sx * 0.022 * H, 0.072 * H, -0.05 * H)));
      const brow = meshNode(boxGeo(0.03 * H, 0.006 * H, 0.012 * H), m_hair, V(sx * 0.023 * H, 0.086 * H, -0.052 * H));
      brow.rotation.z = sx * -0.25;
      hd.add(brow);
      hd.add(meshNode(sphereGeo(0.012 * H, 0.03 * H), m_skin, V(sx * 0.055 * H, 0.065 * H, 0)));
    }
    hd.add(meshNode(boxGeo(0.034 * H, 0.009 * H, 0.006 * H), m_dark, V(0, 0.032 * H, -0.052 * H)));
    if (this.hair === "bun") {
      hd.add(meshNode(sphereGeo(0.064 * H, 0.1 * H), m_hair, V(0, 0.085 * H, 0.006 * H)));
      hd.add(meshNode(sphereGeo(0.03 * H, 0.055 * H), m_hair, V(0, 0.1 * H, 0.06 * H)));
    } else if (this.hair === "bald") {
      // grijze krans rond het achterhoofd
      hd.add(meshNode(tube([[0.04 * H, 0.061 * H, 0.066 * H, 0.004 * H], [0.07 * H, 0.06 * H, 0.064 * H, 0.008 * H]]), m_hair));
    } else {
      hd.add(meshNode(sphereGeo(0.063 * H, 0.085 * H), m_hair, V(0, 0.095 * H, 0.008 * H)));
    }
    if (this.glasses) {
      const frame = mat(gcolor([0.02, 0.02, 0.02]), { rough: 0.3 });
      const lens = mat(gcolor([0.7, 0.75, 0.8]), { rough: 0.05, metal: 0.6, opacity: 0.35 });
      for (const sx of [-1.0, 1.0]) {
        const g = meshNode(boxGeo(0.034 * H, 0.024 * H, 0.004 * H), lens, V(sx * 0.022 * H, 0.071 * H, -0.062 * H));
        hd.add(g);
        hd.add(meshNode(boxGeo(0.036 * H, 0.004 * H, 0.006 * H), frame, g.position.clone().add(V(0, 0.013 * H, 0))));
      }
    }
  }

  /** Loopcyclus: speed in m/s. Bij stilstand ademt de figuur en draait het hoofd soms langzaam. */
  animate(delta: number, speed: number, giant = false): void {
    if (this._rig) {
      this._rig.animate(delta, speed, this.hunch, giant, this.pose_visible);
      return;
    }
    if (!this._hips) return;
    const amp = clampf(speed / 1.6, 0.0, 1.4);
    this._phase += delta * speed * (giant ? 2.6 : 3.4);
    for (let side = 0; side < 2; side++) {
      const p = this._phase + (side === 1 ? PI : 0.0);
      this._thigh[side].rotation.x = Math.sin(p) * 0.5 * amp;
      this._knee[side].rotation.x = Math.max(0.0, -Math.sin(p + 0.6)) * 0.85 * amp;
      this._shoulder[side].rotation.x = -Math.sin(p) * 0.35 * amp;
      this._elbow[side].rotation.x = -0.15 - Math.max(0.0, Math.sin(p)) * 0.3 * amp;
    }
    this._hips.position.y = 0.52 * this.height + Math.abs(Math.sin(this._phase)) * 0.02 * amp - 0.01 * amp;
    this._idle_t += delta;
    const breath = Math.sin(this._idle_t * 1.3) * 0.01;
    this._spine.rotation.x = this.hunch + breath + 0.06 * amp;
    // hoofd: af en toe een trage, scheve kanteling
    if (amp < 0.2) this._look_tilt = lerpf(this._look_tilt, Math.sin(this._idle_t * 0.37) * 0.35, delta * 0.8);
    else this._look_tilt = lerpf(this._look_tilt, 0.0, delta * 3.0);
    this._head.rotation.set(0.1, Math.sin(this._idle_t * 0.21) * 0.4 * (1.0 - Math.min(1.0, amp)), this._look_tilt);
  }
}
