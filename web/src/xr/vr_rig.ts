/// <reference types="webxr" />
import * as THREE from "three";
import { Events, G, clampf, deg_to_rad, isInteractable, lerpf, move_toward, type Processor } from "../engine/core";
import { Input, MOUSE_MODE_CAPTURED, type InputEvent } from "../game/input";
import { Player } from "../game/player";
import { UiKit } from "../ui/ui_kit";
import { makeOverlayMaterial } from "./shaders";
import { VR } from "./vr";
import { VrHand } from "./vr_hand";
import { VrLate } from "./vr_late";
import { VrPanel } from "./vr_panel";
import { paint_hud, paint_menu, paint_wrist } from "./vr_paint";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * scripts/vr/vr_rig.gd. Alles wat VR anders maakt, op één plek. Het spel zelf (Player, docenten,
 * verhaal) merkt er bijna niets van: de speler houdt zijn botsvorm, snelheid, stamina, geluid en
 * zichtbaarheid.
 *
 *   Kijken      de bril. Het lichaam draait mee met je hoofd, dus "vooruit" is waar je kijkt.
 *   Rondlopen   echt lopen in je kamer beweegt het lichaam mee, met botsing: je hoofd gaat
 *               niet door muren (en steekt het er toch in, dan wordt het zwart).
 *   Hoogte      bukken en liggen werken met de knoppen en ook door echt te bukken; je eigen
 *               lengte wordt gemeten, de ooghoogte in het spel blijft die van het spel.
 *   Lopen       linker stick (rennen: indrukken), draaien met de rechter stick (stap of vloeiend).
 *   Handen      de zaklamp/telefoon zit in je linkerhand, deuren en sleutels pak je door ernaar
 *               te wijzen met rechts (of ernaar te kijken), de wekker gooi je uit je hand.
 *   Teksten     HUD en menu's op schermen in de wereld, de radar om je pols, zwart/oogleden/
 *               flitsen als bol om je ogen (shaders.ts, vr_overlay).
 *   Voelen      trillen bij schrikken, trappen, de radar en als je iets kunt pakken.
 *
 * De oorsprong (Godot: XROrigin3D) hangt los in de scène en wordt elk beeld zo gezet dat de
 * camera klopt met het lichaam van de speler. De camera is een kind van de oorsprong; three.js
 * zet zijn houding uit de bril (renderer.xr.updateCamera).
 *
 * Volgorde zoals in Godot: process() en physics_process() lopen voor de speler (process_priority
 * -10, hier vooraan in de lijst van G), VrLate erna, en render() vlak voor het tekenen
 * (main_game.ts frame), na Player.render_begin.
 */

const SNAP_ANGLES = [30.0, 45.0];
const SMOOTH_TURN = 120.0; // graden per seconde
const PRESS = 0.62; // trekker/grip ingedrukt boven
const RELEASE = 0.4; // en weer los onder
const DEAD = 0.18; // dode zone van de sticks
/** Zo ver mag je hoofd van het midden van het lichaam (binnen de botsvorm van 0,3 m). */
const HEAD_SLACK = 0.16;
/** Echt bukken: zoveel lager dan je gemeten lengte. */
const PHYS_CROUCH = 0.42;
const PHYS_STAND = 0.3;

/** Godot-kleuren (sRGB) van UiKit */
const EXIT_GREEN = new THREE.Color().setRGB(0.2, 0.89, 0.48, THREE.SRGBColorSpace);
const INK = new THREE.Color().setRGB(0.93, 0.9, 0.84, THREE.SRGBColorSpace);

/** Godot-knoppen van een controller -> xr-standard gamepad van WebXR */
const BUTTONS: Record<string, number> = { trigger: 0, grip: 1, primary_click: 3, ax_button: 4, by_button: 5 };

const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _px = new THREE.Vector2();
const _ob = new THREE.Vector3();
const _ot = new THREE.Vector3();

type Side = "left" | "right";

/** Godot: Basis.looking_at(f, up) als quaternion (-Z wijst naar f). */
function looking_at(f: THREE.Vector3, up: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  return out.setFromRotationMatrix(_m2.lookAt(ZERO, f, up));
}

export class VrRig {
  main: any;
  player!: Player;
  hud: any;
  look: any;
  prefs: Record<string, any> = {};

  origin!: THREE.Group;
  cam!: THREE.PerspectiveCamera;
  /** "left"/"right" -> Object3D met de houding grip of aim van de controller */
  grip: Record<Side, THREE.Object3D> = {} as any;
  aim: Record<Side, THREE.Object3D> = {} as any;
  hands: Record<Side, VrHand> = {} as any;
  hud_panel!: VrPanel;
  menu_panel!: VrPanel;
  wrist_panel!: VrPanel;

  private _overlay_mat!: THREE.ShaderMaterial;
  private _laser!: THREE.Mesh;
  private _laser_dot!: THREE.Mesh;
  private _focus_dot!: THREE.Mesh;
  private _phone!: THREE.Object3D;
  private _torch!: THREE.Object3D;
  private _late!: VrLate;
  /** open menu's (titelscherm, pauze): de HTML staat onzichtbaar in de pagina, het scherm tekent hem na */
  private _menus: any[] = [];
  /** gevolgde handen en hun controller (WebXR) */
  private _tracked: Record<Side, boolean> = { left: false, right: false };
  private _sources: Record<Side, XRInputSource | null> = { left: null, right: null };

  private _known = new THREE.Matrix4();
  private _cal = 0.0;
  private _eye = Player.STAND_EYE;
  private _body_y = Infinity;
  private _phys_crouch = false;
  private _crouch_on = false;
  private _sprint_latch = false;
  private _stick_rest = 0.0;
  private _turn_ready = true;
  private _menu_nav_t = 0.0;
  private _prev = new Map<string, boolean>();
  private _axes = new Map<string, number>();
  private _comfort = 0.0;
  private _snap_blink = 0.0;
  private _wall = 0.0;
  private _hud_dir = new THREE.Vector3();
  private _hud_follow = false;
  private _last_shake = 0.0;
  private _had_focus = false;
  private _aligned = false;
  /** Menu net geopend: op het volgende beeld voor je zetten (als de camera zeker op zijn plek staat). */
  private _place_menu_next = false;
  private _debug_t = 0.0;
  private _sim_yaw = 0.0;
  private _sim_pitch = 0.0;

  main_hand(): Side {
    return VR.pref(this.prefs, "vr_hand") === 1 ? "left" : "right";
  }

  off_hand(): Side {
    return this.main_hand() === "left" ? "right" : "left";
  }

  // ---------------------------------------------------------------- opbouw

  setup(p_main: any): void {
    this.main = p_main;
    this.player = this.main.player;
    this.hud = this.main.hud;
    this.look = this.main.look;
    this.prefs = UiKit.load_prefs();

    this.origin = new THREE.Group();
    this.origin.name = "Origin";
    G.scene.add(this.origin);
    this.cam = new THREE.PerspectiveCamera(VR.sim ? 90.0 : 75.0, innerWidth / innerHeight, 0.03, 300);
    this.cam.name = "Head";
    this.origin.add(this.cam);
    if (VR.sim) this.cam.position.set(0, 1.65, 0);

    for (const side of ["left", "right"] as Side[]) {
      this.grip[side] = this._controller(side, "grip");
      this.aim[side] = this._controller(side, "aim");
      const h = new VrHand();
      h.setup(side === "left" ? "L" : "R");
      this.grip[side].add(h);
      this.hands[side] = h;
    }

    // de camera van de speler vervangen: alles in het spel dat player.camera of G.camera gebruikt
    // (zien, horen, het schrikmoment) gebruikt nu je hoofd
    const old = this.player.camera;
    old.parent?.remove(old);
    this.player.camera = this.cam;
    G.camera = this.cam;
    this.player.vr = this;
    this.player.aim_node = this.aim[this.main_hand()];
    this.player.flashlight.position.set(0.0, 0.012, -0.04);
    this.player.flashlight.light.target.position.set(0.0, 0.012, -10.04);

    this._build_overlay();
    this._build_props();
    this._build_panels();
    this._build_pointer();

    // Godot: process_priority -10 (voor de speler) en VrLate met 10 (erna)
    const early: Processor = { always: true, process: (dt) => this._process(dt), physics_process: (dt) => this._physics_process(dt) };
    G.add(early);
    const procs = (G as any).procs as Processor[];
    procs.splice(procs.indexOf(early), 1);
    procs.unshift(early);
    this._late = new VrLate();
    this._late.rig = this;
    G.add(this._late);

    // muis in de simulatie (Godot: _input, voor de rest van het spel)
    const handler = Input.handler;
    Input.handler = (ev) => {
      this._input(ev);
      handler?.(ev);
    };

    Events.radar_ping.connect(() => this._pulse(this.off_hand(), 0.22, 0.035));
    Events.caught.connect((_n, p) => this._pulse_both(p === "kill" || p === "catch" ? 1.0 : 0.5, 0.35));
    const s = VR.xr;
    if (s != null) {
      // Meta-menu open of bril af: de sessie verliest de focus en het spel pauzeert
      s.addEventListener("visibilitychange", () => {
        if (s.visibilityState !== "visible" && this.main._title == null) this.main._open_pause?.();
      });
      s.addEventListener("inputsourceschange", () => this._update_sources());
      this._update_sources();
    }

    // Godot: Look.apply roept aan het eind VR.apply_look aan
    const look = this.look;
    const base_apply = look.apply.bind(look);
    look.apply = () => {
      base_apply();
      VR.apply_look(look, this.prefs);
    };
    // VR heeft een eigen stijlkeuze: de enge stijl ziet er in een bril anders uit dan op een scherm
    look.style = G.args.get("style") ?? VR.style_name(this.prefs);
    this.apply_prefs(this.prefs);
    this._body_xf(this._known);
    this._align();
  }

  private _controller(side: Side, pose: "grip" | "aim"): THREE.Object3D {
    const n = new THREE.Object3D();
    n.name = `${side}_${pose}`;
    if (VR.sim) {
      // zonder bril: handen vast voor de camera, zodat je ze ziet op een screenshot
      const x = side === "left" ? -0.17 : 0.17;
      if (pose === "grip") n.position.set(x, -0.3, -0.36);
      else n.position.set(x, -0.27, -0.45);
      n.rotation.set(deg_to_rad(pose === "grip" ? -20.0 : 0.0), 0, 0);
      this.cam.add(n);
      return n;
    }
    // hand (met telefoon en radar) weg als de controller niet gevolgd wordt
    n.visible = false;
    this.origin.add(n);
    return n;
  }

  private _build_overlay(): void {
    this._overlay_mat = makeOverlayMaterial();
    const ov = new THREE.Mesh(new THREE.SphereGeometry(0.25, 32, 16), this._overlay_mat);
    ov.renderOrder = 100;
    ov.frustumCulled = false;
    ov.castShadow = false;
    this.cam.add(ov);
  }

  /** Telefoon en zaklamp in de hand die de lamp vasthoudt. */
  private _build_props(): void {
    const holder = this.aim[this.off_hand()];
    this._phone = new THREE.Object3D();
    this._phone.position.set(0.0, -0.025, 0.05);
    this._phone.rotation.set(deg_to_rad(-12), 0, 0);
    holder.add(this._phone);
    this._phone.add(this._box([0.071, 0.148, 0.008], [0, 0, 0], [0.05, 0.05, 0.055], 0.35, 0.6));
    // scherm naar je toe, met de zaklamp-knop zwak verlicht
    const screen = this._box([0.064, 0.138, 0.001], [0, 0, 0.0045], [0.02, 0.02, 0.03], 0.1, 0.0);
    const smat = screen.material as THREE.MeshStandardMaterial;
    smat.emissive.setRGB(0.12, 0.14, 0.2, THREE.SRGBColorSpace);
    smat.emissiveIntensity = 0.6;
    this._phone.add(screen);
    // camera-eiland op de achterkant, boven
    this._phone.add(this._box([0.024, 0.03, 0.003], [-0.018, 0.05, -0.005], [0.02, 0.02, 0.02], 0.2, 0.3));
    this._phone.visible = false;

    this._torch = new THREE.Object3D();
    this._torch.position.set(0.0, -0.02, 0.06);
    holder.add(this._torch);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.015, 0.17, 16), this._mat([0.12, 0.12, 0.13], 0.4, 0.8));
    body.rotation.set(deg_to_rad(90), 0, 0);
    this._torch.add(body);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.017, 0.04, 16), this._mat([0.2, 0.2, 0.21], 0.3, 0.9));
    head.rotation.set(deg_to_rad(-90), 0, 0);
    head.position.set(0, 0, -0.1);
    this._torch.add(head);
    this._torch.visible = false;
  }

  private _box(size: number[], pos: number[], col: number[], rough: number, metal: number): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), this._mat(col, rough, metal));
    m.position.set(pos[0], pos[1], pos[2]);
    return m;
  }

  private _mat(col: number[], rough: number, metal: number): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ roughness: rough, metalness: metal });
    m.color.setRGB(col[0], col[1], col[2], THREE.SRGBColorSpace);
    return m;
  }

  private _build_panels(): void {
    const hud = this.hud;
    // HUD: teksten, actie en stamina; volgt je blik op een afstand, rustig (niet vastgeplakt)
    this.hud_panel = new VrPanel();
    G.scene.add(this.hud_panel);
    this.hud_panel.setup([1024, 576], 1.4, 110);
    this.hud_panel.painter = (ctx, w, h) => paint_hud(ctx, w, h, hud);
    // de HUD over het canvas is in VR weg (Godot hangt hem in het scherm); hij werkt verder gewoon
    hud.el.style.opacity = "0";
    hud.text_filter = (t: string) => VR.hint(t, this.prefs);

    // radar en hulpmiddelen om je pols, zoals een horloge
    this.wrist_panel = new VrPanel();
    this.grip[this.off_hand()].add(this.wrist_panel);
    this.wrist_panel.setup([440, 200], 0.17, 105, false);
    this.wrist_panel.position.set(0.0, 0.045, 0.16);
    this.wrist_panel.rotation.set(deg_to_rad(-70), 0, 0);
    this.wrist_panel.painter = (ctx, w, h) => paint_wrist(ctx, w, h, hud, this.player);
    this.wrist_panel.visible = false;

    // menu's (titelscherm, pauze): een groot scherm dat stil in de ruimte hangt
    this.menu_panel = new VrPanel();
    G.scene.add(this.menu_panel);
    this.menu_panel.setup([1280, 720], 2.1, 120);
    this.menu_panel.painter = (ctx, w, h) => paint_menu(ctx, w, h, this.menu_panel.stage);
    this.menu_panel.visible = false;
  }

  private _build_pointer(): void {
    const lm = new THREE.MeshBasicMaterial({ color: EXIT_GREEN, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, toneMapped: false });
    this._laser = new THREE.Mesh(new THREE.BoxGeometry(0.0025, 0.0025, 1.0), lm);
    this._laser.renderOrder = 121;
    this._laser.frustumCulled = false;
    this._laser.visible = false;
    G.scene.add(this._laser);
    this._laser_dot = this._dot(0.012, EXIT_GREEN, 0.95, 122);
    this._focus_dot = this._dot(0.007, INK, 0.7, 90);
  }

  private _dot(r: number, col: THREE.Color, a: number, prio: number): THREE.Mesh {
    const m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: a, depthWrite: false, toneMapped: false });
    const d = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), m);
    d.renderOrder = prio;
    d.visible = false;
    G.scene.add(d);
    return d;
  }

  /** Instellingen (titelscherm) toepassen. */
  apply_prefs(p: Record<string, any>): void {
    this.prefs = { ...p };
    this._attach_hand_items();
    VR.apply_rate(this.prefs);
    this.main.shadow_lights = VR.shadow_lights(this.prefs);
    this.hud.tool_keys = VR.tool_keys(this.prefs);
    this.hud.interact_key = "Trekker";
    this.hud._refresh_tools?.();
    if (this.look != null) {
      if (!G.args.has("style")) this.look.style = VR.style_name(this.prefs);
      this.look.apply();
    }
  }

  /** Lamp, telefoon en radar in de lamphand, gooien en wijzen met de hoofdhand. */
  private _attach_hand_items(): void {
    const off = this.aim[this.off_hand()];
    for (const n of [this._phone, this._torch]) if (n.parent !== off) off.add(n);
    const g = this.grip[this.off_hand()];
    if (this.wrist_panel.parent !== g) g.add(this.wrist_panel);
    this.player.aim_node = this.aim[this.main_hand()];
    this._prev.clear();
  }

  // ---------------------------------------------------------------- menu's

  /** Een titelscherm of pauzemenu op het menuscherm zetten. */
  adopt_menu(n: any): void {
    if (!this._menus.includes(n)) this._menus.push(n);
    // de HTML blijft (voor de bediening), maar onzichtbaar: het scherm in de ruimte toont hem
    if (n.el) n.el.style.opacity = "0";
    this._place_menu_next = true;
    this.menu_panel.visible = true;
    this._release_all();
  }

  /** Godot: tree_exited van een menu. Weg uit de pagina is dicht. */
  private _menu_closed(): void {
    this._menus = this._menus.filter((n) => n.el?.isConnected);
    const top = this._menus[this._menus.length - 1];
    this.menu_panel.stage = top ? (top.el.querySelector(".hh-stage") as HTMLElement | null) : null;
    this.menu_panel.visible = this._menus.length > 0;
  }

  private _place_menu(): void {
    this._cam_world();
    const c = this.cam.matrixWorld;
    const f = _v.setFromMatrixColumn(c, 2).negate();
    f.y = 0.0;
    if (f.length() < 0.1) f.set(0, 0, -1);
    f.normalize();
    const pos = _p.setFromMatrixPosition(c).addScaledVector(f, 1.9);
    pos.y -= 0.08;
    this.menu_panel.position.copy(pos);
    looking_at(f, UP, this.menu_panel.quaternion);
    this.menu_panel.updateMatrixWorld(true);
  }

  menu_open(): boolean {
    return this.menu_panel.visible;
  }

  // ---------------------------------------------------------------- lichaam en hoofd

  /** Transform van het lichaam: alleen de draaiing om de verticale as, op de plek van de voeten. */
  private _body_xf(out: THREE.Matrix4): THREE.Matrix4 {
    return out.makeRotationY(this.player.rotation.y).setPosition(this.player.position);
  }

  /** Wereldmatrix van de oorsprong en de camera bijwerken (na elke verandering). */
  private _cam_world(): void {
    this.origin.updateMatrixWorld(true);
  }

  /**
   * Kijkrichting (alleen draaiing om de verticale as) van een oriëntatie. Kijk je recht naar
   * beneden of boven, dan telt de bovenkant van je hoofd.
   */
  static yaw_of(m: THREE.Matrix4): number {
    const e = m.elements;
    const fx = -e[8], fy = -e[9], fz = -e[10];
    let hx = fx, hz = fz;
    const len = Math.hypot(fx, fy, fz) || 1;
    if (Math.hypot(hx, hz) / len < 0.35) {
      const s = fy < 0.0 ? 1.0 : -1.0;
      hx = e[4] * s;
      hz = e[6] * s;
    }
    if (Math.hypot(hx, hz) < 0.0001) return 0.0;
    return Math.atan2(-hx, -hz);
  }

  private _set_origin(m: THREE.Matrix4): void {
    m.decompose(this.origin.position, this.origin.quaternion, _w);
    this.origin.scale.set(1, 1, 1);
    this._cam_world();
  }

  /**
   * Heeft het spel de speler verplaatst of gedraaid (lopen, kast, stoel, schrikmoment)?
   * Dan gaat de wereld van de bril precies zo mee.
   */
  private _sync(): void {
    const now = this._body_xf(_m);
    if (now.equals(this._known)) return;
    this.origin.updateMatrix();
    const o = _m2.copy(this._known).invert().premultiply(now).multiply(this.origin.matrix);
    this._set_origin(o);
    this._known.copy(now);
  }

  /** De camera boven het lichaam en in de kijkrichting van het lichaam zetten. */
  private _align(): void {
    this.cam.updateMatrix();
    const h = this.cam.matrix;
    const yaw = this.player.rotation.y - VrRig.yaw_of(h);
    const flat = _v.set(this.cam.position.x, 0.0, this.cam.position.z).applyAxisAngle(UP, yaw);
    const o = _p.copy(this.player.position).sub(flat);
    this.origin.quaternion.setFromAxisAngle(UP, yaw);
    this.origin.position.set(o.x, this.origin.position.y, o.z);
    this._cam_world();
    this._body_xf(this._known);
    this._hud_dir.set(0, 0, 0);
  }

  /** Lengte opnieuw meten: ga staan (of zitten bij Zittend) en kijk recht vooruit. */
  calibrate(): void {
    if (this.cam.position.y > 0.3) this._cal = this.cam.position.y;
  }

  _physics_process(_delta: number): void {
    this._sync();
    if (G.paused) return;
    const player = this.player;
    this._cam_world();
    // het lichaam kijkt waar jij kijkt (niet in een kast: daar blijf je naar de deur gericht)
    if (player.hidden_in == null) player.rotation.y = VrRig.yaw_of(this.cam.matrixWorld);
    // echt rondlopen in je kamer
    if (!player.frozen && player.hidden_in == null && !player.noclip) {
      const head = _w.setFromMatrixPosition(this.cam.matrixWorld);
      const d = _v.subVectors(head, player.position);
      d.y = 0.0;
      if (d.length() > HEAD_SLACK) {
        const want = d.clone().sub(d.clone().normalize().multiplyScalar(HEAD_SLACK));
        if (want.length() > 0.6) want.setLength(0.6);
        this._move_and_slide(want);
        player.updateMatrixWorld(true);
        // lukt het niet helemaal (muur), dan gaat het beeld terug: je kijkt niet door muren
        const left = _v.subVectors(head, player.position);
        left.y = 0.0;
        if (left.length() > HEAD_SLACK + 0.005) {
          this.origin.position.sub(left.sub(left.clone().normalize().multiplyScalar(HEAD_SLACK)));
          this._cam_world();
        }
      }
    }
    this._body_xf(this._known);
  }

  /**
   * Godot: move_and_collide en daarna de rest langs de muur (slide). Het lichaam schuift in
   * kleine stappen mee met je hoofd en wordt uit muren en deuren geduwd.
   */
  private _move_and_slide(motion: THREE.Vector3): void {
    const player: any = this.player;
    const p = player.position as THREE.Vector3;
    const r = 0.3;
    const h = Number(player._shape.shape.height);
    const steps = Math.max(1, Math.ceil(motion.length() / 0.1));
    for (let i = 0; i < steps; i++) {
      p.x += motion.x / steps;
      p.z += motion.z / steps;
      _ob.set(p.x, p.y + r + 0.02, p.z);
      _ot.set(p.x, p.y + Math.max(h - r, r + 0.02), p.z);
      const push = G.physics.pushCapsule(_ob, _ot, r, 1 | 2, true);
      p.x += push.x;
      p.z += push.z;
    }
  }

  late_physics(_delta: number): void {
    this._sync();
  }

  private _turn(angle: number): void {
    this._cam_world();
    const pivot = _p.setFromMatrixPosition(this.cam.matrixWorld);
    this.origin.updateMatrix();
    const t = _m.makeTranslation(-pivot.x, -pivot.y, -pivot.z).multiply(this.origin.matrix);
    t.premultiply(_m2.makeRotationY(angle));
    t.premultiply(_m2.makeTranslation(pivot.x, pivot.y, pivot.z));
    this._set_origin(t);
    if (this.player.hidden_in == null) this.player.rotation.y = VrRig.yaw_of(this.cam.matrixWorld);
    this._body_xf(this._known);
  }

  /**
   * Ooghoogte: de echte hoogte van je hoofd, maar nooit hoger dan het spel toestaat (staan,
   * bukken, liggen, onder een tafel). Bukt je echt, dan bukt de speler in het spel ook.
   */
  private _update_height(delta: number): void {
    const player: any = this.player;
    const h = this.cam.position.y;
    if (this._cal <= 0.0 && h > 0.3) this._cal = h;
    const seated = VR.pref(this.prefs, "vr_posture") === 1;
    if (!seated && h > this._cal) this._cal = h;
    const cal = this._cal > 0.0 ? this._cal : 1.6;
    const p = h - cal;
    if (!seated && !player.frozen && player.hidden_in == null) {
      if (p < -PHYS_CROUCH) this._phys_crouch = true;
      else if (p > -PHYS_STAND) this._phys_crouch = false;
    } else this._phys_crouch = false;
    let target = Player.STAND_EYE;
    const cap = player._shape.shape;
    if (player._prone) target = Player.PRONE_EYE;
    else if (player._crouching && !this._phys_crouch) target = Player.CROUCH_EYE;
    target = Math.min(target, cap.height - 0.12 + (this._phys_crouch ? 0.3 : 0.0));
    if (player.frozen) target = player.head.position.y;
    else if (player.hidden_in != null) target = Player.STAND_EYE;
    this._eye = lerpf(this._eye, target, clampf((player._prone ? 4.0 : 9.0) * delta, 0.0, 1.0));
    const view = Math.max(Math.min(Player.STAND_EYE + p, this._eye), 0.2);
    // treden: het lichaam springt een trede omhoog, het beeld glijdt mee
    const by = player.position.y;
    if (this._body_y === Infinity || Math.abs(by - this._body_y) > 0.6) this._body_y = by;
    else this._body_y = lerpf(this._body_y, by, clampf(20.0 * delta, 0.0, 1.0));
    this.origin.position.y = this._body_y + view - h;
    this._cam_world();
  }

  // ---------------------------------------------------------------- elk beeld (voor het spel)

  /** Houding van hoofd en handen uit de bril voor dit beeld. */
  private _update_poses(): void {
    if (VR.sim) {
      this.cam.position.set(0, 1.65, 0);
      this.cam.rotation.set(this._sim_pitch, this._sim_yaw, 0.0, "YXZ");
      if (this.cam.aspect !== innerWidth / innerHeight) {
        this.cam.aspect = innerWidth / innerHeight;
        this.cam.updateProjectionMatrix();
      }
      this._cam_world();
      return;
    }
    const r = G.renderer;
    this._cam_world();
    r.xr.updateCamera(this.cam);
    const frame = r.xr.getFrame();
    const ref = r.xr.getReferenceSpace();
    for (const side of ["left", "right"] as Side[]) {
      const src = this._sources[side];
      let ok = false;
      if (frame && ref && src) {
        const ap = frame.getPose(src.targetRaySpace, ref);
        if (ap) {
          _m.fromArray(ap.transform.matrix).decompose(this.aim[side].position, this.aim[side].quaternion, _w);
          ok = true;
        }
        const gp = src.gripSpace ? frame.getPose(src.gripSpace, ref) : null;
        if (gp) _m.fromArray(gp.transform.matrix).decompose(this.grip[side].position, this.grip[side].quaternion, _w);
        else if (ap) {
          this.grip[side].position.copy(this.aim[side].position);
          this.grip[side].quaternion.copy(this.aim[side].quaternion);
        }
      }
      this._tracked[side] = ok;
      this.grip[side].visible = ok;
      this.aim[side].visible = ok;
    }
    this._cam_world();
  }

  private _update_sources(): void {
    this._sources = { left: null, right: null };
    const s = VR.xr;
    if (s == null) return;
    for (const src of Array.from(s.inputSources)) {
      if (src.handedness === "left" || src.handedness === "right") this._sources[src.handedness] = src;
    }
  }

  _process(delta: number): void {
    this._update_poses();
    if (!this._aligned && (VR.sim || this.cam.position.length() > 0.01)) {
      this._aligned = true;
      this._cal = 0.0;
      this._align();
    }
    this._sync();
    this._update_height(delta);
    this._menu_closed();
    if (this._place_menu_next && this._aligned) {
      this._place_menu_next = false;
      this._place_menu();
    }
    if (this.menu_open()) this._menu_input(delta);
    else if (!G.paused) this._game_input(delta);
  }

  /** Interactie: eerst waar je rechterhand naar wijst, anders waar je naar kijkt (Player._update_focus). */
  _aim_ray(): void {
    const ray: any = this.player._ray;
    if (ray == null) return;
    const m = this.main_hand();
    if (this.player.hidden_in == null && !this.menu_open() && this.tracked(m)) {
      this._cast(ray, this.aim[m]);
      if (this._hits(ray)) return;
    }
    this._cast(ray, this.cam);
  }

  private _cast(ray: any, from: THREE.Object3D): void {
    from.updateWorldMatrix(true, false);
    const a = _ob.setFromMatrixPosition(from.matrixWorld);
    const b = _ot.copy(ray.target_position).applyMatrix4(from.matrixWorld);
    ray.hit = G.physics.raycast(a, b, ray.collision_mask);
  }

  private _hits(ray: any): boolean {
    if (!ray.is_colliding()) return false;
    return isInteractable(ray.get_collider());
  }

  // ---------------------------------------------------------------- knoppen

  /** Wordt deze hand gevolgd? (In de simulatie altijd.) */
  tracked(side: Side): boolean {
    if (VR.sim) return true;
    return this._tracked[side];
  }

  private _pad(side: Side): Gamepad | null {
    return this._sources[side]?.gamepad ?? null;
  }

  private _f(side: Side, n: string): number {
    const b = this._pad(side)?.buttons[BUTTONS[n]];
    return b ? b.value : 0.0;
  }

  private _b(side: Side, n: string): boolean {
    // de menuknop van de Quest zit niet in WebXR (de bril houdt hem zelf); Meta-knop pauzeert
    if (n === "menu_button") return false;
    const b = this._pad(side)?.buttons[BUTTONS[n]];
    return !!b && b.pressed;
  }

  /** Stick van een controller (y omhoog is vooruit, zoals in Godot), met dode zone. */
  private _v(side: Side, out: THREE.Vector2): THREE.Vector2 {
    out.set(0, 0);
    const pad = this._pad(side);
    if (!pad) return out;
    const ax = pad.axes;
    // xr-standard: assen 2 en 3 zijn de stick (0 en 1 een touchpad, als die er is)
    const i = ax.length >= 4 ? 2 : 0;
    out.set(ax[i] ?? 0, -(ax[i + 1] ?? 0));
    const l = out.length();
    if (l < DEAD) return out.set(0, 0);
    return out.multiplyScalar((1 / l) * Math.min(1.0, (l - DEAD) / (1.0 - DEAD)));
  }

  /** Net ingedrukt / net losgelaten (met een beetje speling voor trekker en grip). */
  private _edge(key: string, value: number): number {
    const was = this._prev.get(key) ?? false;
    const now = value > (was ? RELEASE : PRESS);
    this._prev.set(key, now);
    if (now && !was) return 1;
    if (was && !now) return -1;
    return 0;
  }

  private _send(action: string, pressed = true): void {
    Input.parse_action(action, pressed);
  }

  private _tap(action: string): void {
    this._send(action, true);
    this._send(action, false);
  }

  /** Een vastgehouden actie (lopen, rennen, bukken) met sterkte; alleen loslaten wat wij indrukten. */
  private _hold(action: string, strength: number): void {
    const had = this._axes.get(action) ?? 0.0;
    if (strength > 0.001) {
      Input.action_press(action, strength);
      this._axes.set(action, strength);
    } else if (had > 0.0) {
      Input.action_release(action);
      this._axes.set(action, 0.0);
    }
  }

  private _release_all(): void {
    for (const a of Array.from(this._axes.keys())) this._hold(a, 0.0);
    this._sprint_latch = false;
    this._crouch_on = false;
  }

  private _near_face(side: Side): boolean {
    this.grip[side].updateWorldMatrix(true, false);
    return _v.setFromMatrixPosition(this.grip[side].matrixWorld).distanceTo(_w.setFromMatrixPosition(this.cam.matrixWorld)) < 0.2;
  }

  private _game_input(delta: number): void {
    const m = this.main_hand();
    const o = this.off_hand();
    const player: any = this.player;

    // lopen: linker stick, in de kijkrichting of de richting van je hand
    const s = this._v(o, new THREE.Vector2());
    if (VR.pref(this.prefs, "vr_move") === 1 && (s.x !== 0 || s.y !== 0)) {
      this.aim[o].updateWorldMatrix(true, false);
      const hf = _v.setFromMatrixColumn(this.aim[o].matrixWorld, 2).negate();
      hf.y = 0.0;
      if (hf.length() > 0.2) {
        const world = _w.set(s.x, 0.0, -s.y).applyAxisAngle(UP, Math.atan2(-hf.x, -hf.z));
        const local = world.applyAxisAngle(UP, -player.rotation.y);
        s.set(local.x, -local.z);
      }
    }
    this._hold("move_forward", Math.max(0.0, s.y));
    this._hold("move_back", Math.max(0.0, -s.y));
    this._hold("move_right", Math.max(0.0, s.x));
    this._hold("move_left", Math.max(0.0, -s.x));
    // rennen: stick indrukken, blijft aan tot je de stick even loslaat
    if (this._edge(o + "_click", this._b(o, "primary_click") ? 1.0 : 0.0) === 1) this._sprint_latch = true;
    if (s.length() < 0.1) {
      this._stick_rest += delta;
      if (this._stick_rest > 0.25) this._sprint_latch = false;
    } else this._stick_rest = 0.0;
    this._hold("sprint", this._sprint_latch ? 1.0 : 0.0);

    // grip: bij je ogen zet hij de examenbril op of af; anders bukken (lamphand) of op slot
    const og = this._edge(o + "_grip", this._f(o, "grip"));
    const mg = this._edge(m + "_grip", this._f(m, "grip"));
    if (og === 1 && this._near_face(o)) this._tap("bril");
    else if (og === 1) this._crouch_on = true;
    if (og === -1) this._crouch_on = false;
    if (mg === 1) this._tap(this._near_face(m) ? "bril" : "lock");
    this._hold("crouch", this._crouch_on || this._phys_crouch ? 1.0 : 0.0);

    if (this._edge(o + "_trigger", this._f(o, "trigger")) === 1) this._tap("flashlight");
    if (this._edge(m + "_trigger", this._f(m, "trigger")) === 1) {
      this._tap("interact");
      this._pulse(m, 0.12, 0.02);
    }
    // knoppen: links X en Y, rechts A en B (bij linkshandig andersom)
    if (this._edge(o + "_ax", this._b(o, "ax_button") ? 1.0 : 0.0) === 1) this._tap("prone");
    if (this._edge(o + "_by", this._b(o, "by_button") ? 1.0 : 0.0) === 1) this._tap("tool_radar");
    if (this._edge(m + "_ax", this._b(m, "ax_button") ? 1.0 : 0.0) === 1) this._tap("jump");
    if (this._edge(m + "_by", this._b(m, "by_button") ? 1.0 : 0.0) === 1) this._tap("tool_wekker");
    if (this._edge(m + "_click", this._b(m, "primary_click") ? 1.0 : 0.0) === 1) this._tap("tool_drank");
    if (this._edge("menu", this._b("left", "menu_button") || this._b("right", "menu_button") ? 1.0 : 0.0) === 1) this._tap("ui_cancel");

    // draaien: rechter stick
    const t = this._v(m, _px).x;
    const mode = VR.pref(this.prefs, "vr_turn");
    let turning = 0.0;
    if (mode === 2) {
      if (Math.abs(t) > 0.0) {
        this._turn(-deg_to_rad(SMOOTH_TURN) * t * delta);
        turning = Math.abs(t);
      }
    } else {
      if (Math.abs(t) > 0.7 && this._turn_ready) {
        this._turn(-deg_to_rad(SNAP_ANGLES[clampf(mode, 0, 1)]) * Math.sign(t));
        this._turn_ready = false;
        this._snap_blink = 1.0;
      } else if (Math.abs(t) < 0.3) this._turn_ready = true;
    }

    // comfortrand: smaller bij lopen en draaien
    const strength = [0.0, 0.6, 1.0][clampf(VR.pref(this.prefs, "vr_vignette"), 0, 2)];
    const speed = Math.hypot(player.velocity.x, player.velocity.z) / player.sprint_speed;
    this._snap_blink = Math.max(0.0, this._snap_blink - delta * 8.0);
    const want = clampf(Math.max(speed * 1.2, turning), 0.0, 1.0) * strength;
    this._comfort = lerpf(this._comfort, Math.max(want, this._snap_blink * strength), clampf(delta * 6.0, 0.0, 1.0));
  }

  /** Menu's met de controllers: wijzen en trekker, of stick en A/B. */
  private _menu_input(delta: number): void {
    this._comfort = 0.0;
    const m = this.main_hand();
    const a = this.aim[m];
    a.updateWorldMatrix(true, false);
    const from = new THREE.Vector3().setFromMatrixPosition(a.matrixWorld);
    const dir = new THREE.Vector3().setFromMatrixColumn(a.matrixWorld, 2).negate().normalize();
    const p = this.tracked(m) ? this.menu_panel.hit(from, dir, _px) : _px.set(-1, -1);
    this.menu_panel.point(p);
    if (p.x >= 0.0) {
      const at = this.menu_panel.pixel_to_world(p, new THREE.Vector3());
      this._laser.visible = true;
      this._laser_dot.visible = true;
      this._laser_dot.position.copy(at);
      const len = from.distanceTo(at);
      looking_at(dir, Math.abs(dir.y) < 0.95 ? UP : new THREE.Vector3(0, 0, -1), this._laser.quaternion);
      this._laser.position.copy(from).addScaledVector(dir, len * 0.5);
      this._laser.scale.set(1, 1, len);
    } else {
      this._laser.visible = false;
      this._laser_dot.visible = false;
    }
    const tr = this._edge(m + "_trigger", this._f(m, "trigger"));
    if (tr !== 0) {
      if (p.x >= 0.0) this.menu_panel.click(tr === 1);
      else if (tr === 1) this.menu_panel.key("Enter");
    }
    // stick: omhoog en omlaag kiest, links en rechts verandert een schuif of keuze
    const s = this._v(m, new THREE.Vector2()).add(this._v(this.off_hand(), new THREE.Vector2()));
    this._menu_nav_t -= delta;
    if (s.length() < 0.3) this._menu_nav_t = 0.0;
    else if (this._menu_nav_t <= 0.0) {
      this._menu_nav_t = 0.32;
      if (Math.abs(s.y) > Math.abs(s.x)) this.menu_panel.key(s.y > 0.0 ? "ArrowUp" : "ArrowDown");
      else this.menu_panel.key(s.x > 0.0 ? "ArrowRight" : "ArrowLeft");
    }
    if (this._edge(m + "_ax", this._b(m, "ax_button") ? 1.0 : 0.0) === 1) this.menu_panel.key("Enter");
    let back = this._edge(m + "_by", this._b(m, "by_button") ? 1.0 : 0.0) === 1;
    if (this._edge("menu", this._b("left", "menu_button") || this._b("right", "menu_button") ? 1.0 : 0.0) === 1) back = true;
    if (back) this.menu_panel.key("Escape");
  }

  // ---------------------------------------------------------------- na het spel (vr_late)

  late_process(delta: number): void {
    const player: any = this.player;
    // zaklamp in je hand: zie render (Player.render_begin zet hem anders voor je ogen)
    player.aim_node = this.tracked(this.main_hand()) ? this.aim[this.main_hand()] : null;
    const torch = player.has_tool("zaklamp");
    const lit = player.flashlight.visible;
    this._phone.visible = lit && !torch;
    this._torch.visible = lit && torch;
    this.hands[this.off_hand()].holding = lit;
    for (const side of ["left", "right"] as Side[]) {
      const h = this.hands[side];
      h.trigger = this._f(side, "trigger");
      h.grip = this._f(side, "grip");
      h._process(delta);
    }
    if (!this.menu_open()) {
      this._laser.visible = false;
      this._laser_dot.visible = false;
    }

    // stip waar je iets kunt pakken, en een tikje in je hand als je ernaar wijst
    const ray = player._ray;
    const focus = ray != null && !G.paused && this._hits(ray) && !this.menu_open();
    this._focus_dot.visible = focus;
    if (focus) {
      this._focus_dot.position.copy(ray.get_collision_point());
      if (!this._had_focus) this._pulse(this.main_hand(), 0.1, 0.015);
    }
    this._had_focus = focus;

    // schrikken, trappen, vallen: trillen
    const sh = Number(player._shake);
    if (sh > this._last_shake + 0.04) this._pulse_both(clampf(sh, 0.2, 1.0), 0.06 + sh * 0.25);
    this._last_shake = sh;

    this.wrist_panel.visible = player.radar_on || Object.values(player.tools as Record<string, number>).some((n) => n > 0);
    if (G.args.has("vrdebug")) {
      this._debug_t -= delta;
      if (this._debug_t <= 0.0) {
        this._debug_t = 3.0;
        console.log(this.debug_state());
      }
    }
    this._update_overlay(delta);
    this.hud_panel.visible = this.hud.visible;
    this.hud_panel.redraw();
    this.wrist_panel.redraw();
    this.menu_panel.redraw();
  }

  /**
   * Tekenen (main_game.ts frame, na Player.render_begin): het lichaam staat nu tussen twee
   * fysicastappen in, de bril gaat mee (soepel lopen ook als de bril sneller ververst dan 60 Hz).
   */
  render(dt: number): void {
    const player: any = this.player;
    this._sync();
    this._place_hud(dt);
    // zaklamp in je hand in plaats van voor je ogen (zonder gevolgde hand: zoals op een monitor)
    const off = this.off_hand();
    if (this.tracked(off)) {
      const a = this.aim[off];
      a.updateWorldMatrix(true, false);
      a.matrixWorld.decompose(player._flash_pivot.position, player._flash_pivot.quaternion, _w);
      player._flash_pivot.updateMatrixWorld(true);
      player.flashlight.sync();
    }
    this._overlay_mat.uniforms.TIME.value = G.realTime;
    const r = G.renderer;
    r.setRenderTarget(null);
    r.render(G.scene, this.cam);
  }

  private _place_hud(delta: number): void {
    this._cam_world();
    const c = this.cam.matrixWorld;
    const f = _v.setFromMatrixColumn(c, 2).negate().normalize();
    if (this._hud_dir.lengthSq() === 0) this._hud_dir.copy(f);
    const ang = this._hud_dir.angleTo(f);
    if (ang > deg_to_rad(16.0)) this._hud_follow = true;
    if (this._hud_follow) {
      // Godot: slerp van twee richtingen
      const k = clampf(delta * 5.0, 0.0, 1.0);
      _q.setFromUnitVectors(this._hud_dir, f);
      _q.slerpQuaternions(new THREE.Quaternion(), _q.clone(), k);
      this._hud_dir.applyQuaternion(_q).normalize();
      if (ang < deg_to_rad(2.0)) this._hud_follow = false;
    }
    const up = Math.abs(this._hud_dir.y) < 0.97 ? UP : _w.setFromMatrixColumn(c, 2).negate();
    looking_at(this._hud_dir, up, this.hud_panel.quaternion);
    this.hud_panel.position.setFromMatrixPosition(c).addScaledVector(this._hud_dir, 1.45);
    this.hud_panel.updateMatrixWorld(true);
  }

  private _update_overlay(delta: number): void {
    const hud = this.hud;
    const u = this._overlay_mat.uniforms;
    u.vignette.value = Number(hud._vignette?.style.opacity || 0);
    u.grain.value = Number(hud._grain_amt ?? 0);
    u.exhaustion.value = hud.visible ? Number(hud._exhaustion ?? 0) : 0;
    u.blackness.value = hud.visible ? Number(hud._fade ?? 0) : 0;
    u.eyelids.value = Number(hud._eyelids ?? 1);
    const flash = u.flash.value as THREE.Vector4;
    flash.set(0, 0, 0, 0);
    if (hud._glitch_root && hud._glitch_root.style.display !== "none") {
      // rgba(r, g, b, a) van de flits in de HUD
      const n = String(hud._glitch_flash?.style.background ?? "").match(/[\d.]+/g);
      if (n && n.length >= 3) {
        const col = new THREE.Color().setRGB(Number(n[0]) / 255, Number(n[1]) / 255, Number(n[2]) / 255, THREE.SRGBColorSpace);
        flash.set(col.r, col.g, col.b, (n.length >= 4 ? Number(n[3]) : 1) * 0.8);
      }
    }
    u.comfort.value = this._comfort;
    // hoofd in een muur of kast: zwart, zodat je niet door het gebouw kijkt
    let inside = false;
    if (!this.menu_open()) inside = G.physics.overlapSphere(_p.setFromMatrixPosition(this.cam.matrixWorld), 0.09, 1);
    this._wall = move_toward(this._wall, inside ? 1.0 : 0.0, delta * 6.0);
    u.wall.value = this._wall;
  }

  /** Eén regel met de toestand van hoofd, handen en overlay (?vrdebug). */
  debug_state(): string {
    this._cam_world();
    const head = new THREE.Vector3().setFromMatrixPosition(this.cam.matrixWorld);
    const rel = head.clone().sub(this.player.position);
    const hand = (s: Side) => {
      this.grip[s].updateWorldMatrix(true, false);
      const v = new THREE.Vector3().setFromMatrixPosition(this.grip[s].matrixWorld).sub(head);
      return `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
    };
    return `VRDEBUG hoofd t.o.v. lichaam (${rel.x.toFixed(2)}, ${rel.y.toFixed(2)}, ${rel.z.toFixed(2)})  oog ${rel.y.toFixed(2)}  lengte ${this._cal.toFixed(2)}  hand L ${hand("left")} R ${hand("right")}  muur ${this._wall.toFixed(2)}  zwart ${Number(this._overlay_mat.uniforms.blackness.value).toFixed(2)}  menu ${this.menu_open()}`;
  }

  // ---------------------------------------------------------------- trillen

  private _pulse(side: Side, amp: number, dur: number): void {
    const pad: any = this._pad(side);
    if (!pad) return;
    const a = clampf(amp, 0.0, 1.0);
    try {
      if (pad.hapticActuators?.[0]?.pulse) void pad.hapticActuators[0].pulse(a, dur * 1000);
      else if (pad.vibrationActuator?.playEffect) void pad.vibrationActuator.playEffect("dual-rumble", { duration: dur * 1000, strongMagnitude: a, weakMagnitude: a });
    } catch {
      /* geen trilmotor */
    }
  }

  private _pulse_both(amp: number, dur: number): void {
    this._pulse("left", amp, dur);
    this._pulse("right", amp, dur);
  }

  // ---------------------------------------------------------------- simulatie (?vrsim)

  private _input(event: InputEvent): void {
    if (!VR.sim) return;
    if (event.type === "mouse_motion" && Input.mouse_mode === MOUSE_MODE_CAPTURED) {
      const sens = this.player.mouse_sensitivity;
      this._sim_yaw -= event.relative_x * sens;
      this._sim_pitch = clampf(this._sim_pitch - event.relative_y * sens, -1.45, 1.45);
      this.sim_look(this._sim_yaw, this._sim_pitch);
    }
  }

  /** Gesimuleerd hoofd draaien (radialen, t.o.v. de oorsprong). */
  sim_look(yaw: number, pitch: number): void {
    this._sim_yaw = yaw;
    this._sim_pitch = pitch;
    this.cam.rotation.set(pitch, yaw, 0.0, "YXZ");
  }
}
