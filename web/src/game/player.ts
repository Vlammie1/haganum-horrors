import * as THREE from "three";
import { Events, G, Signal, clampf, deg_to_rad, isInteractable, lerpf, move_toward, randf_range } from "../engine/core";
import type { Hit } from "../engine/physics";
import { AudioStreamPlayer, AudioStreamPlayer3D } from "../engine/audio";
import { volumeUniforms } from "../render/volumetric";
import { flashConfig, updateTorch } from "../render/lightmap";
import { Input, InputEvent, MOUSE_MODE_CAPTURED, is_action_pressed } from "./input";
import { Sfx } from "./sfx";
import { AlarmClock, Door, SeatSet } from "./world/index";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * scripts/player/player.gd. First-person speler: WASD, muis, sprint met stamina, bukken, liggen,
 * springen, zaklamp (telefoon), interactie met E, deuren op slot met L, treden op stappen,
 * verstoppen in kasten (en half onder een tafel), sleutels, strafwerk, een telefoon die kan
 * worden afgepakt en hulpmiddelen die in het gebouw liggen (radar, wekker, energiedrank,
 * zaklamp; zie ToolPickup). Zitten op een stoel (SeatSet) en tekenen op het benoembord.
 *
 * De speler is zelf een Object3D in de scène (Godot: CharacterBody3D): position is de plek van
 * de voeten, rotation.y de kijkrichting. Botsen gaat via G.physics met een capsule, zoals
 * move_and_slide in Godot (laag-masker 1 | 2: muren en deuren).
 */

const MASK = 1 | 2;
/** floor_max_angle 50 graden */
const FLOOR_COS = Math.cos(deg_to_rad(50));
const FLOOR_SNAP = 0.35;
const RADIUS = 0.3;
/** de capsule raakt de vloer niet: anders duwt elke naad in de vloer je terug */
const FOOT_MARGIN = 0.02;
const GRAVITY = 9.8;

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler(0, 0, 0, "YXZ");
const _in = { x: 0, y: 0 };
const _normals: THREE.Vector3[] = [];
const OFFSETS: [number, number][] = [[0, 0], [0.18, 0], [-0.18, 0], [0, 0.18], [0, -0.18]];

/** Godot: Transform3D van iets uit de wereld (Matrix4, of een object met een knoop). */
export function xf_of(o: any): THREE.Matrix4 {
  if (o instanceof THREE.Matrix4) return o;
  const gt = o?.global_transform;
  if (gt instanceof THREE.Matrix4) return gt;
  if (gt && gt.origin && gt.basis) return _m.makeBasis(gt.basis.x, gt.basis.y, gt.basis.z).setPosition(gt.origin);
  const n: THREE.Object3D | undefined = o instanceof THREE.Object3D ? o : (o?.node ?? o?.root);
  if (n instanceof THREE.Object3D) {
    n.updateWorldMatrix(true, false);
    return n.matrixWorld;
  }
  return _m.identity();
}

/**
 * De zaklamp (Godot: SpotLight3D "Flashlight"). Aan en uit met `visible` zoals in Godot; de
 * lichtbron zelf blijft altijd in de scène (een lamp erbij of eraf laat three.js alle shaders
 * opnieuw bouwen), uit is intensiteit 0 en geen schaduwkaart.
 */
export class Flashlight {
  light: THREE.SpotLight;
  /** Godot: light_color (sRGB zoals in Godot) */
  light_color = new THREE.Color();
  light_energy = 3.2;
  spot_range = 30.0;
  spot_angle = 26.0;
  spot_angle_attenuation = 1.6;
  // weinig afval met de afstand: de bundel draagt ver de gang in
  spot_attenuation = 0.7;
  light_volumetric_fog_energy = 0.35;
  private _on = false;
  private _n = 99;
  private _last_dir = new THREE.Vector3();
  private _last_pos = new THREE.Vector3();

  constructor() {
    this.light = new THREE.SpotLight(0xffffff, 0, 30, deg_to_rad(26), 0.5, 0.7);
    const size = Number(G.quality?.flashShadowSize ?? 1024);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(size, size);
    this.light.shadow.camera.near = 0.15;
    this.light.shadow.camera.far = 24;
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.02;
    this.light.shadow.radius = G.quality?.softShadows === false ? 0 : 1;
    this.light.shadow.autoUpdate = false;
    this.set_color(0.92, 0.95, 1.0);
  }

  /** Andere kwaliteit tijdens het spel: grootte en zachtheid van de schaduw. */
  set_quality(size: number, soft: boolean): void {
    const s = this.light.shadow;
    if (s.mapSize.x !== size) {
      s.map?.dispose();
      s.map = null;
      s.mapSize.set(size, size);
    }
    s.radius = soft ? 1 : 0;
    s.needsUpdate = true;
  }

  get visible(): boolean {
    return this._on;
  }
  set visible(on: boolean) {
    this._on = on;
    if (on) this.light.shadow.needsUpdate = true;
  }

  /** Godot: position (plek van de lamp ten opzichte van de draaipunt) */
  get position(): THREE.Vector3 {
    return this.light.position;
  }

  set_color(r: number, g: number, b: number): void {
    this.light_color.setRGB(r, g, b, THREE.SRGBColorSpace);
  }

  /** Elk beeld: de eigenschappen naar three.js en naar de mist (volumetric.ts). */
  sync(): void {
    const l = this.light;
    l.color.copy(this.light_color);
    l.intensity = this._on ? this.light_energy * Math.PI : 0;
    l.distance = this.spot_range;
    l.angle = deg_to_rad(this.spot_angle);
    l.decay = this.spot_attenuation;
    volumeUniforms.uFlashOn.value = this._on ? 1 : 0;
    if (!this._on) return;
    // de schaduw volgt elk beeld, of op een trage computer om de paar beelden
    // (flashConfig), maar altijd meteen als je je snel omdraait
    const u = volumeUniforms;
    this._n++;
    if (this._n >= flashConfig.every || u.uFlashDir.value.dot(this._last_dir) < 0.9995 || u.uFlashPos.value.distanceToSquared(this._last_pos) > 0.01) {
      this._n = 0;
      l.shadow.needsUpdate = true;
      this._last_dir.copy(u.uFlashDir.value);
      this._last_pos.copy(u.uFlashPos.value);
    }
    l.updateWorldMatrix(true, false);
    l.target.updateWorldMatrix(true, false);
    l.getWorldPosition(u.uFlashPos.value);
    l.target.getWorldPosition(_v);
    u.uFlashDir.value.subVectors(_v, u.uFlashPos.value).normalize();
    u.uFlashCol.value.set(l.color.r, l.color.g, l.color.b).multiplyScalar(this.light_energy * this.light_volumetric_fog_energy);
    u.uFlashCos.value.set(Math.cos(l.angle), Math.cos(l.angle * (1 - l.penumbra)));
  }
}

/** Godot: RayCast3D van de camera (2,2 m vooruit, lagen 1 | 2 | 4). */
export class PlayerRay {
  hit: Hit | null = null;
  target_position = new THREE.Vector3(0, 0, -2.2);
  collision_mask = 1 | 2 | 4;
  is_colliding(): boolean {
    return this.hit !== null;
  }
  /** Godot: get_collider(); hier het object achter de doos (DynBox.owner), of null */
  get_collider(): any {
    return this.hit?.box?.owner ?? null;
  }
  /** de doos die geraakt werd (Godot: get_collider_shape) */
  get_collider_shape(): any {
    return this.hit?.box ?? null;
  }
  get_collision_point(): THREE.Vector3 | null {
    return this.hit?.point ?? null;
  }
}

export class Player extends THREE.Object3D {
  prompt_changed = new Signal<[string]>();
  phone_lost = new Signal<[]>();
  tools_changed = new Signal<[]>();

  walk_speed = 2.7;
  sprint_speed = 4.8;
  crouch_speed = 1.4;
  prone_speed = 0.65;
  jump_velocity = 4.3;
  stamina_max = 100.0;
  stamina_drain = 20.0;
  stamina_regen = 13.0;
  mouse_sensitivity = 0.0025;

  static readonly STAND_EYE = 1.62;
  static readonly CROUCH_EYE = 0.95;
  static readonly PRONE_EYE = 0.32;
  static readonly STAND_HEIGHT = 1.75;
  static readonly CROUCH_HEIGHT = 1.1;
  static readonly PRONE_HEIGHT = 0.6;
  static readonly STEP_HEIGHT = 0.32;
  /**
   * In de lucht klim je over iets dat tot zo hoog boven je voeten uitsteekt (een stoel, een bank):
   * je trekt je benen op, zoals bij een echte sprong eroverheen.
   */
  static readonly VAULT_HEIGHT = 0.62;
  /** Ooghoogte op een stoel. */
  static readonly SIT_EYE = 1.15;

  stamina = 100.0;
  exhausted = false;
  noclip = false;
  frozen = false;
  keys: string[] = [];
  has_phone = true;
  /** Labjas uit het scheikundelokaal: docenten herkennen je minder snel. */
  lab_coat = false;
  hidden_in: any = null;
  /** Strafwerk: tijdelijk trager. */
  slow_time = 0.0;
  /** Alleen voor tests: loop vanzelf naar dit punt (null: uit). */
  autopilot: THREE.Vector3 | null = null;
  /** Hulpmiddelen: soort -> aantal (zie ToolPickup.KINDS). */
  tools: Record<string, number> = {};
  radar_on = false;
  /** Afstand tot het monster volgens de radar (Infinity als het er niet is). */
  radar_monster_dist = Infinity;
  /** Energiedrank: zolang dit loopt, kost rennen geen stamina. */
  boost_time = 0.0;
  /** Een radarpiepje in de kast galmt: het monster hoort het van verder. */
  static readonly RADAR_LOUD = 4.5;
  static readonly RADAR_LOUD_HIDDEN = 13.0;
  private _radar_t = 0.0;
  /** In de kast: schuifelen of bukken maakt geluid dat het monster hoort (boven Teacher.CLOSET_MIN);
   *  stilzitten, rondkijken en gluren door de kier niet. */
  static readonly CLOSET_SHUFFLE = 3.0;
  static readonly HIDE_SPEED = 0.5;
  /** Hoever je in de kast kunt schuifelen (kast-coördinaten: x opzij, z van deur naar achterwand). */
  static readonly HIDE_ROOM = new THREE.Vector3(0.17, 0.0, 0.09);
  /** Waar je ogen zijn als je door de kier gluurt (bij de vrije kant van de deur). */
  static readonly PEEK_POS = new THREE.Vector3(0.2, 0.0, -0.17);
  /** Gluurt de speler nu door de kier? */
  peeking = false;
  /** Zit op een stoel (SeatSet): oog op zithoogte, rondkijken kan, WASD of E om op te staan.
   *  Je blijft gewoon zichtbaar. */
  seated = false;
  private _seat_xf = new THREE.Matrix4();
  private _seat_lock = 0.0;
  /** Het benoembord waarop je tekent (AnnotateBoard); zolang loop je niet. */
  board: any = null;
  private _hide_offset = new THREE.Vector3();
  private _hide_eye = Player.STAND_EYE;
  private _hide_noise_t = 0.0;
  private _hide_moving = false;
  _peek_w = 0.0;
  private _radar_audio: AudioStreamPlayer;
  private _radar_tip_said = false;

  head: THREE.Object3D;
  camera: THREE.PerspectiveCamera;
  flashlight: Flashlight;
  _flash_pivot: THREE.Object3D;
  _ray = new PlayerRay();
  /** Godot: CollisionShape3D met een CapsuleShape3D */
  _shape = { disabled: false, shape: { radius: RADIUS, height: 1.75 }, position: { y: 0.875 } };
  private _step_player: AudioStreamPlayer3D;

  velocity = new THREE.Vector3();
  _pitch = 0.0;
  private _crouching = false;
  /** Liggen op de grond (Z of X schakelt): heel laag, heel traag, bijna geruisloos. */
  private _prone = false;
  /** Liggend onder een tafel of bank: half verstopt. */
  private _under_cover = false;
  private _air_time = 0.0;
  /** Net gesprongen (tot de landing): alleen dan klim je in de lucht ergens overheen. */
  private _jumped = false;
  private _cover_t = 0.0;
  private _regen_delay = 0.0;
  private _step_dist = 0.0;
  private _bob_t = 0.0;
  private _shake = 0.0;
  _focus: any = null;
  _prompt = "";
  /**
   * Zaklamp: bereik, hoek en sterkte van de huidige stijl (set_style); de gevonden zaklamp schijnt
   * even breed maar veel verder (_apply_flashlight).
   */
  private _flash_range = 30.0;
  private _flash_angle = 26.0;
  private _flash_energy = 3.2;
  private _hide_return = new THREE.Vector3();
  /** ?zit: bij het eerste beeld op de dichtstbijzijnde stoel gaan zitten (voor screenshots). */
  private _shot_sit = false;
  /** VR (src/xr): de bril kijkt, niet de muis. */
  vr: any = null;
  /** Waar de wekker uit gegooid wordt (in VR je hand); anders de camera. */
  aim_node: THREE.Object3D | null = null;

  private _on_floor = false;
  /** plek en ooghoogte na de vorige fysicastap (om tussen twee stappen soepel te tekenen) */
  private _prev_pos = new THREE.Vector3();
  private _prev_head = new THREE.Vector3();
  private _cur_pos = new THREE.Vector3();
  private _cur_head = new THREE.Vector3();
  private _interp = false;
  private _shake_x = 0;
  private _shake_y = 0;

  constructor(camera: THREE.PerspectiveCamera) {
    super();
    this.name = "Player";
    this.rotation.order = "YXZ";
    this.head = new THREE.Object3D();
    this.head.name = "Head";
    this.head.rotation.order = "YXZ";
    this.head.position.y = Player.STAND_EYE;
    this.add(this.head);
    this.camera = camera;
    camera.near = 0.05;
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
    camera.updateProjectionMatrix();
    this.head.add(camera);

    // zaklamp volgt de camera met een kleine vertraging, dat voelt als een hand
    this._flash_pivot = new THREE.Object3D();
    G.scene.add(this._flash_pivot);
    this.flashlight = new Flashlight();
    this.flashlight.light.name = "Flashlight";
    this.flashlight.position.set(0.18, -0.15, -0.1);
    this.flashlight.light.target.position.set(0.18, -0.15, -10.1);
    this._flash_pivot.add(this.flashlight.light, this.flashlight.light.target);

    this._step_player = new AudioStreamPlayer3D();
    this._step_player.unit_size = 2.0;
    const stepNode = new THREE.Object3D();
    stepNode.position.y = 0.05;
    this.add(stepNode);
    this._step_player.node = stepNode;
    this._radar_audio = new AudioStreamPlayer(null, -12.0);
    this._shot_sit = G.args.has("zit");

    G.add({
      physics_process: (dt) => this._physics_process(dt),
      process: (dt) => this._process(dt),
    });
  }

  /** Godot: global_position (de speler hangt direct in de scène) */
  get global_position(): THREE.Vector3 {
    return this.position;
  }
  set global_position(p: THREE.Vector3) {
    this.position.copy(p);
    this._prev_pos.copy(p);
  }

  private _gt = { origin: new THREE.Vector3(), basis: { x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() } };
  /** Godot: global_transform (origin en de drie assen van de basis) */
  get global_transform(): { origin: THREE.Vector3; basis: { x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 } } {
    const yaw = this.rotation.y;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this._gt.origin.copy(this.position);
    this._gt.basis.x.set(c, 0, -s);
    this._gt.basis.y.set(0, 1, 0);
    this._gt.basis.z.set(s, 0, c);
    return this._gt;
  }

  /** Godot: get_rid() (om de speler uit te sluiten bij een straal; de speler zit niet in G.physics) */
  get_rid(): this {
    return this;
  }

  is_on_floor(): boolean {
    return this._on_floor;
  }

  _unhandled_input(event: InputEvent): void {
    if (event.type === "mouse_motion" && Input.mouse_mode === MOUSE_MODE_CAPTURED && this.vr == null) {
      this.rotation.y += -event.relative_x * this.mouse_sensitivity;
      this._pitch = clampf(this._pitch - event.relative_y * this.mouse_sensitivity, deg_to_rad(-85), deg_to_rad(85));
      this.head.rotation.x = this._pitch;
    } else if (this.frozen) {
      return;
    } else if (is_action_pressed(event, "flashlight")) {
      this.toggle_flashlight();
    } else if (is_action_pressed(event, "interact")) {
      if (this.seated) this.stand_up();
      else if (this.hidden_in != null) this.hidden_in.interact(this);
      else if (this._focus != null) this._focus.interact(this);
    } else if (is_action_pressed(event, "lock")) {
      if (this.hidden_in == null && this._focus != null && typeof this._focus.toggle_player_lock === "function") this._focus.toggle_player_lock(this);
    } else if (is_action_pressed(event, "prone")) {
      this.toggle_prone();
    } else if (is_action_pressed(event, "jump")) {
      this._try_jump();
    } else if (is_action_pressed(event, "tool_radar")) {
      this.toggle_radar();
    } else if (is_action_pressed(event, "tool_wekker")) {
      this.throw_alarm();
    } else if (is_action_pressed(event, "tool_drank")) {
      this.drink();
    }
  }

  private _cam_pos(out: THREE.Vector3): THREE.Vector3 {
    this.camera.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(this.camera.matrixWorld);
  }

  toggle_flashlight(): void {
    const torch = this.has_tool("zaklamp");
    if (!this.has_phone && !torch) {
      Events.say("Je telefoon is afgepakt.", 2.0);
      return;
    }
    this.flashlight.visible = !this.flashlight.visible;
    this._apply_flashlight();
    Sfx.play_at(this, torch ? "key" : "cloth", this._cam_pos(_v), -20.0, torch ? 1.6 : 1.3);
  }

  /** Een docent neemt de telefoon in beslag. */
  lose_phone(): void {
    if (!this.has_phone) return;
    this.has_phone = false;
    this.flashlight.visible = false;
    this.phone_lost.emit();
  }

  /** Telefoon teruggevonden: de zaklamp werkt weer. */
  regain_phone(): void {
    if (this.has_phone) return;
    this.has_phone = true;
    Events.say("Je hebt je telefoon terug. F voor de zaklamp.", 3.0);
  }

  /** De vier sleutels die de deuren naar buiten openen: één op elke verdieping. */
  static readonly FLOOR_KEYS = ["sleutel_tweede", "sleutel_eerste", "sleutel_begane_grond", "sleutel_kelder"];

  /** Hoeveel van de vier sleutels je hebt. */
  floor_keys(): number {
    return Player.FLOOR_KEYS.filter((k) => this.keys.includes(k)).length;
  }

  add_key(key_id: string, label: string): void {
    if (!this.keys.includes(key_id)) this.keys.push(key_id);
    if (key_id === Door.MASTER_KEY) Events.say(`${label} gevonden. Met L doe je een deur op slot.`, 4.0);
    else if (Player.FLOOR_KEYS.includes(key_id) && this.floor_keys() >= Player.FLOOR_KEYS.length) Events.say(`${label} gevonden. Je hebt ze alle vier: naar buiten, en door de poort.`, 4.5);
    else Events.say(`${label} gevonden.`, 2.5);
  }

  has_key(key_id: string): boolean {
    return this.keys.includes(key_id);
  }

  /** Zie je de telefoon in zijn hand? Dan neemt een docent hem in beslag. */
  phone_visible(): boolean {
    return this.has_phone && this.flashlight.visible && !this.has_tool("zaklamp");
  }

  /** Brandt er licht (telefoon of zaklamp)? Dan zien docenten je van veel verder. */
  light_visible(): boolean {
    return this.flashlight.visible;
  }

  // ---------------------------------------------------------------- hulpmiddelen

  has_tool(kind: string): boolean {
    return (this.tools[kind] ?? 0) > 0;
  }

  add_tool(kind: string): void {
    this.tools[kind] = (this.tools[kind] ?? 0) + 1;
    this.tools_changed.emit();
    switch (kind) {
      case "radar":
        Events.say("Radar.   1   aan of uit. Het monster hoort het piepen, ook in een kast.", 5.0);
        break;
      case "wekker":
        Events.say("Wekker.   2   gooien. Gaat hij af, dan komt het monster erop af, waar het ook is.", 5.0);
        break;
      case "drank":
        Events.say("Energiedrank.   3   drinken: een tijd rennen zonder moe te worden.", 4.5);
        break;
      case "zaklamp":
        Events.say("Zaklamp. F gebruikt nu deze lamp: hij schijnt veel verder en niemand kan hem afpakken.", 4.5);
        this._apply_flashlight();
        break;
    }
  }

  private _use_tool(kind: string): boolean {
    if (!this.has_tool(kind)) return false;
    if (kind === "wekker" || kind === "drank") {
      this.tools[kind] = this.tools[kind] - 1;
      if (this.tools[kind] <= 0) delete this.tools[kind];
      this.tools_changed.emit();
    }
    return true;
  }

  toggle_radar(): void {
    if (!this.has_tool("radar")) return;
    this.radar_on = !this.radar_on;
    this._radar_t = 0.4;
    Sfx.play_at(this, "key", this._cam_pos(_v), -18.0, 1.8);
    this.tools_changed.emit();
    if (this.radar_on && !this._radar_tip_said) {
      this._radar_tip_said = true;
      Events.say("Hoe sneller het piept, hoe dichterbij het monster.", 3.5);
    }
  }

  throw_alarm(): void {
    if (!this.has_tool("wekker")) return;
    if (this.hidden_in != null && this._peek_w < 0.7) {
      Events.say("Duw de deur eerst op een kier (Q).", 1.5);
      return;
    }
    this._use_tool("wekker");
    const src: THREE.Object3D = this.aim_node ?? this.camera;
    src.updateWorldMatrix(true, false);
    const fwd = new THREE.Vector3().setFromMatrixColumn(src.matrixWorld, 2).negate().normalize();
    const pos = new THREE.Vector3().setFromMatrixPosition(src.matrixWorld).addScaledVector(fwd, src !== this.camera ? 0.15 : 0.45);
    if (this.hidden_in != null) {
      // door de kier naar buiten: begint net voor de kastdeur
      const hx = xf_of(this.hidden_in);
      pos.set(0.22, 1.35, -0.45).applyMatrix4(hx);
      _w.setFromMatrixColumn(hx, 2).normalize();
      fwd.addScaledVector(_w, -0.5).normalize();
    }
    const lin = fwd.clone().multiplyScalar(9.0).addScaledVector(UP, 2.5).addScaledVector(this.velocity, 0.5);
    AlarmClock.spawn(pos, lin, new THREE.Vector3(randf_range(-8, 8), randf_range(-8, 8), randf_range(-8, 8)));
    Sfx.play_at(this, "cloth", this._cam_pos(_v), -10.0, 1.4);
  }

  drink(): void {
    if (!this._use_tool("drank")) return;
    this._radar_audio.stream = Sfx.get_stream("blikje");
    this._radar_audio.volume_db = -6.0;
    this._radar_audio.pitch_scale = 1.0;
    this._radar_audio.play();
    // het sissen van het blikje is te horen, ook in een kast
    Events.make_noise(this.position, 3.5);
    this.stamina = this.stamina_max;
    this.exhausted = false;
    this.boost_time = 25.0;
    Events.say("Je voelt je hart bonken. Rennen gaat even vanzelf.", 3.0);
  }

  /** Radar: zoekt het monster en piept, sneller naarmate het dichterbij is. Het monster hoort
   *  elk piepje (Events.radar_ping); in de kast galmt het, zodat het van verder te horen is. */
  private _update_radar(delta: number): void {
    this.radar_monster_dist = Infinity;
    if (!this.radar_on) return;
    const dir = G.director;
    if (dir != null && dir.teachers) {
      for (const t of dir.teachers) {
        if (t && t.monster && t.global_position) this.radar_monster_dist = Math.min(this.radar_monster_dist, t.global_position.distanceTo(this.position));
      }
    }
    const d = this.radar_monster_dist;
    const interval = d > 45.0 ? 2.4 : lerpf(0.28, 2.0, clampf((d - 4.0) / 40.0, 0.0, 1.0));
    this._radar_t -= delta;
    if (this._radar_t > 0.0) return;
    this._radar_t = interval;
    this._radar_audio.stream = Sfx.get_stream("radar_piep");
    this._radar_audio.volume_db = d > 45.0 ? -14.0 : -9.0;
    this._radar_audio.pitch_scale = d > 45.0 ? 1.0 : lerpf(1.25, 1.0, clampf(d / 40.0, 0.0, 1.0));
    this._radar_audio.play();
    Events.radar_ping.emit(this.position.clone(), this.hidden_in != null ? Player.RADAR_LOUD_HIDDEN : Player.RADAR_LOUD);
  }

  // ---------------------------------------------------------------- verstoppen

  enter_hide(spot: any): void {
    this.hidden_in = spot;
    this._prone = false;
    this._hide_return.copy(this.position);
    this._shape.disabled = true;
    this.velocity.set(0, 0, 0);
    const eye = xf_of(spot.eye_transform());
    this.global_position = _v.setFromMatrixPosition(eye).addScaledVector(UP, -Player.STAND_EYE);
    _e.setFromRotationMatrix(eye, "YXZ");
    this.rotation.y = _e.y;
    this._pitch = 0.0;
    this.head.rotation.x = 0.0;
    this._hide_offset.set(0, 0, 0);
    this._hide_eye = this.head.position.y;
    this._hide_noise_t = 0.0;
    this._hide_moving = false;
    this._peek_w = 0.0;
    this.peeking = false;
  }

  leave_hide(): void {
    if (this.hidden_in == null) return;
    // terug naar waar je stond toen je erin kroop; staat daar nu iets (of was dat in een muur),
    // dan de plek recht voor de kast, en anders een vrije plek eromheen
    const spot = this.hidden_in;
    spot.set_crack(0.0);
    this.peeking = false;
    const front: THREE.Vector3 = spot.exit_position().clone();
    const cands: THREE.Vector3[] = [this._hide_return.clone(), front.clone()];
    for (let k = 0; k < 8; k++) cands.push(front.clone().add(new THREE.Vector3(Math.cos((k * Math.PI * 2) / 8), 0, Math.sin((k * Math.PI * 2) / 8)).multiplyScalar(0.6)));
    this.hidden_in = null;
    this._shape.disabled = false;
    this._shape.shape.height = Player.STAND_HEIGHT;
    this._shape.position.y = this._shape.shape.height * 0.5;
    this._move_to_free(cands);
  }

  /** Naar de eerste plek uit de lijst waar je staand past (anders de eerste). */
  private _move_to_free(cands: THREE.Vector3[]): void {
    for (const c of cands) {
      _a.copy(c).addScaledVector(UP, 0.05);
      if (!this.test_move(_a, _b.set(0, 0.01, 0)) && !this.test_move(_a, _b.set(0, 0, 0))) {
        this.global_position = _a;
        return;
      }
    }
    this.global_position = _a.copy(cands[0]).addScaledVector(UP, 0.05);
  }

  // ---------------------------------------------------------------- zitten

  /** Gaan zitten: xf is de plek op de vloer onder de zitting, -z kijkt naar de tafel of het bord.
   *  Het oog zakt rustig naar zithoogte, zoals bij het wakker worden in het begin. */
  sit(xf: any): void {
    if (this.hidden_in != null || this.noclip || this.frozen) return;
    this.seated = true;
    this._prone = false;
    this._crouching = false;
    this._seat_xf.copy(xf_of(xf));
    this._seat_lock = 0.35;
    this.velocity.set(0, 0, 0);
    const fwd = _w.setFromMatrixColumn(this._seat_xf, 2).negate();
    // het hoofd zit iets achter het midden van de zitting, boven de heupen
    this.global_position = _v.setFromMatrixPosition(this._seat_xf).addScaledVector(fwd, -0.06);
    this.rotation.y = Math.atan2(-fwd.x, -fwd.z);
    this._pitch = deg_to_rad(-6.0);
    this.head.rotation.x = this._pitch;
    Sfx.play_at(this, "cloth", _v.copy(this.position).addScaledVector(UP, 0.5), -16.0, 0.9);
  }

  /** Opstaan, naar een vrije plek naast de stoel (of erachter); nooit door een muur heen. */
  stand_up(): void {
    if (!this.seated) return;
    this.seated = false;
    const o = new THREE.Vector3().setFromMatrixPosition(this._seat_xf);
    const side = new THREE.Vector3().setFromMatrixColumn(this._seat_xf, 0).normalize();
    const back = new THREE.Vector3().setFromMatrixColumn(this._seat_xf, 2).normalize();
    let cands: THREE.Vector3[] = [];
    for (const d of [0.62, 1.2, 1.8, 2.4]) {
      cands.push(o.clone().addScaledVector(side, d));
      cands.push(o.clone().addScaledVector(side, -d));
    }
    for (const d of [0.0, 0.6, -0.6]) cands.push(o.clone().addScaledVector(back, 0.8).addScaledVector(side, d));
    cands = cands.filter((c) => this._reachable(o, c));
    cands.push(o);
    this._move_to_free(cands);
    Sfx.play_at(this, "cloth", _v.copy(this.position).addScaledVector(UP, 0.5), -16.0, 1.0);
  }

  /** Is c vanaf de stoel bereikbaar zonder door een muur te gaan, en staat er vloer? */
  private _reachable(from: THREE.Vector3, c: THREE.Vector3): boolean {
    const ph = G.physics;
    if (ph.raycast(_a.copy(from).addScaledVector(UP, 1.1), _b.copy(c).addScaledVector(UP, 1.1), 1 | 2)) return false;
    return ph.raycast(_a.copy(c).addScaledVector(UP, 0.5), _b.copy(c).addScaledVector(UP, -0.3), 1) !== null;
  }

  private _seat_tick(delta: number): void {
    this.velocity.set(0, 0, 0);
    this._seat_lock -= delta;
    this.head.position.y = lerpf(this.head.position.y, Player.SIT_EYE, clampf(5.0 * delta, 0.0, 1.0));
    this.head.position.x = 0.0;
    this.head.rotation.z = lerpf(this.head.rotation.z, 0.0, clampf(4.0 * delta, 0.0, 1.0));
    const input = Input.get_vector("move_left", "move_right", "move_forward", "move_back", _in);
    if (this._seat_lock <= 0.0 && Math.hypot(input.x, input.y) > 0.2) this.stand_up();
  }

  // ---------------------------------------------------------------- bewegen

  _physics_process(delta: number): void {
    this._prev_pos.copy(this.position);
    this._prev_head.copy(this.head.position);
    this._physics_step(delta);
    this.updateMatrixWorld(true);
  }

  private _physics_step(delta: number): void {
    if (this.noclip) {
      this._noclip_move(delta);
      return;
    }
    if (this.frozen) {
      this.velocity.set(0, 0, 0);
      return;
    }
    if (this.hidden_in != null) {
      this.velocity.set(0, 0, 0);
      this._hide_tick(delta);
      return;
    }
    if (this.seated) {
      this._seat_tick(delta);
      return;
    }
    this.slow_time = Math.max(0.0, this.slow_time - delta);
    this.boost_time = Math.max(0.0, this.boost_time - delta);
    const input = Input.get_vector("move_left", "move_right", "move_forward", "move_back", _in);
    if (this.board != null) {
      input.x = 0;
      input.y = 0;
    }
    // transform.basis * Vector3(input.x, 0, input.y)
    const yaw = this.rotation.y;
    const dir = _w.set(input.x * Math.cos(yaw) + input.y * Math.sin(yaw), 0, -input.x * Math.sin(yaw) + input.y * Math.cos(yaw));
    if (dir.lengthSq() > 0) dir.normalize();
    if (this.autopilot != null) {
      const to = _v.subVectors(this.autopilot, this.position);
      to.y = 0.0;
      if (to.length() > 0.05) dir.copy(to).normalize();
      else dir.set(0, 0, 0);
    }

    this._crouching = this._prone || Input.is_action_pressed("crouch") || (this._crouching && !this._can_stand());
    const wants_sprint = Input.is_action_pressed("sprint") && input.y < 0.0 && !this._crouching;
    const sprinting = wants_sprint && !this.exhausted && this.stamina > 0.0 && this.slow_time <= 0.0;
    let speed = this._prone ? this.prone_speed : this._crouching ? this.crouch_speed : sprinting ? this.sprint_speed : this.walk_speed;
    if (this.slow_time > 0.0) speed *= 0.55;

    // stamina
    if (sprinting && dir.length() > 0.1 && this.boost_time <= 0.0) {
      this.stamina = Math.max(0.0, this.stamina - this.stamina_drain * delta);
      this._regen_delay = 1.0;
      if (this.stamina <= 0.0) this.exhausted = true;
    } else {
      this._regen_delay = Math.max(0.0, this._regen_delay - delta);
      if (this._regen_delay <= 0.0) this.stamina = Math.min(this.stamina_max, this.stamina + this.stamina_regen * delta);
    }
    if (this.exhausted && this.stamina > 35.0) this.exhausted = false;

    const was_air = this._air_time;
    if (!this.is_on_floor()) {
      this.velocity.y -= GRAVITY * delta;
      this._air_time += delta;
    } else {
      this._air_time = 0.0;
    }
    const accel = this.is_on_floor() ? 10.0 : 2.0;
    this.velocity.x = lerpf(this.velocity.x, dir.x * speed, clampf(accel * delta, 0.0, 1.0));
    this.velocity.z = lerpf(this.velocity.z, dir.z * speed, clampf(accel * delta, 0.0, 1.0));
    this._step_up(delta);
    if (this._jumped && !this.is_on_floor() && dir.length() > 0.1) this._vault(dir, delta);
    this.move_and_slide(delta);
    if (this.is_on_floor()) {
      if (was_air > 0.35) this._land(was_air);
      if (was_air > 0.05) this._jumped = false;
    }

    // staan, bukken, liggen: ooghoogte en botsvorm (de botsvorm groeit pas als er ruimte is)
    let eye = this._prone ? Player.PRONE_EYE : this._crouching ? Player.CROUCH_EYE : Player.STAND_EYE;
    const want_h = this._prone ? Player.PRONE_HEIGHT : this._crouching ? Player.CROUCH_HEIGHT : Player.STAND_HEIGHT;
    const cap = this._shape.shape;
    const next_h = lerpf(cap.height, want_h, clampf((this._prone ? 5.0 : 10.0) * delta, 0.0, 1.0));
    if (next_h <= cap.height || this._clear_above(next_h + 0.05)) cap.height = next_h;
    this._shape.position.y = cap.height * 0.5;
    eye = Math.min(eye, cap.height - 0.12);
    // half verstopt: liggend met iets vlak boven je (tafel, bank, bed)
    this._cover_t -= delta;
    if (this._cover_t <= 0.0) {
      this._cover_t = 0.2;
      this._under_cover = this._prone && !this._clear_above(1.05);
    }

    // hoofdbeweging en voetstappen
    const hspeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.is_on_floor() && hspeed > 0.3) {
      this._bob_t += delta * hspeed * 2.4;
      this._step_dist += hspeed * delta;
      const stride = this._prone ? 0.5 : this._crouching ? 0.55 : sprinting ? 0.85 : 0.68;
      if (this._step_dist >= stride) {
        this._step_dist = 0.0;
        if (this._prone) this._crawl_sound();
        else this._footstep(sprinting);
      }
    } else {
      this._bob_t = lerpf(this._bob_t, Math.round(this._bob_t / Math.PI) * Math.PI, clampf(6.0 * delta, 0.0, 1.0));
    }
    const bob = Math.sin(this._bob_t) * 0.035 * clampf(hspeed / this.walk_speed, 0.0, 1.6);
    const eye_speed = this._prone || this.head.position.y < Player.CROUCH_EYE - 0.05 ? 4.5 : 10.0;
    this.head.position.y = lerpf(this.head.position.y, eye, clampf(eye_speed * delta, 0.0, 1.0)) + bob * 0.25;
    this.head.position.x = Math.cos(this._bob_t * 0.5) * 0.02 * clampf(hspeed / this.walk_speed, 0.0, 1.6);
    // liggend kantelt het hoofd een fractie, zoals op je onderarmen
    this.head.rotation.z = lerpf(this.head.rotation.z, this._prone ? deg_to_rad(3.0) : 0.0, clampf(4.0 * delta, 0.0, 1.0));
  }

  /** In de kast: een klein beetje schuifelen en bukken (dat hoort het monster), gluren door een
   *  kier met Q of de rechtermuisknop (stil). Rondkijken kan altijd en is ook stil. */
  private _hide_tick(delta: number): void {
    const spot = this.hidden_in;
    const sxf = xf_of(spot);
    this.peeking = Input.is_action_pressed("peek") && !spot.ripped;
    spot.set_crack(this.peeking ? 1.0 : 0.0);
    this._peek_w = move_toward(this._peek_w, this.peeking ? 1.0 : 0.0, delta * 3.0);
    const input = Input.get_vector("move_left", "move_right", "move_forward", "move_back", _in);
    const bx = this._hide_offset.x, bz = this._hide_offset.z;
    if (!this.peeking) {
      const yaw = this.rotation.y;
      // dir in de wereld, dan naar kast-coördinaten (sb.inverse() * dir)
      _v.set(input.x * Math.cos(yaw) + input.y * Math.sin(yaw), 0, -input.x * Math.sin(yaw) + input.y * Math.cos(yaw));
      _q.setFromRotationMatrix(sxf).invert();
      _v.applyQuaternion(_q);
      this._hide_offset.x += _v.x * Player.HIDE_SPEED * delta;
      this._hide_offset.z += _v.z * Player.HIDE_SPEED * delta;
      this._hide_offset.x = clampf(this._hide_offset.x, -Player.HIDE_ROOM.x, Player.HIDE_ROOM.x);
      this._hide_offset.z = clampf(this._hide_offset.z, -0.07, Player.HIDE_ROOM.z);
    }
    const want_eye = Input.is_action_pressed("crouch") ? Player.CROUCH_EYE + 0.1 : Player.STAND_EYE;
    const eye_before = this._hide_eye;
    this._hide_eye = move_toward(this._hide_eye, want_eye, delta * 2.2);
    const moved = Math.hypot(this._hide_offset.x - bx, this._hide_offset.z - bz);
    const moving = moved > 0.0004 || Math.abs(eye_before - this._hide_eye) > 0.0004;
    if (moving) {
      if (!this._hide_moving) this._hide_noise_t = 0.12;
      this._hide_noise_t -= delta;
      if (this._hide_noise_t <= 0.0) {
        this._hide_noise_t = 0.45;
        // schuifelen tegen de metalen wanden: het monster hoort het
        Events.make_noise(_a.setFromMatrixPosition(sxf).addScaledVector(UP, 1), Player.CLOSET_SHUFFLE);
        Sfx.play_at(this, "cloth", this._cam_pos(_v), -14.0, randf_range(0.8, 1.0), 12.0);
      }
    }
    this._hide_moving = moving;
    const off = _a.copy(this._hide_offset).lerp(Player.PEEK_POS, this._peek_w);
    this.position.set(off.x, 0.0, 0.02 + off.z).applyMatrix4(sxf);
    this.head.position.y = this._hide_eye;
    this.head.position.x = 0.0;
  }

  /** Godot: test_move(Transform3D(basis, from), motion): botst de capsule onderweg ergens tegen? */
  test_move(from: THREE.Vector3, motion: THREE.Vector3): boolean {
    const len = motion.length();
    const steps = len < 1e-6 ? 0 : Math.max(1, Math.ceil(len / 0.08));
    for (let i = steps === 0 ? 0 : 1; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps;
      if (this._overlap(from.x + motion.x * t, from.y + motion.y * t, from.z + motion.z * t)) return true;
    }
    return false;
  }

  private _ob = new THREE.Vector3();
  private _ot = new THREE.Vector3();
  /** Staat de capsule (voeten op x, y, z) ergens in? Net boven de voeten, zodat de vloer niet telt. */
  private _overlap(x: number, y: number, z: number): boolean {
    const h = this._shape.shape.height;
    this._ob.set(x, y + RADIUS + FOOT_MARGIN, z);
    this._ot.set(x, y + Math.max(h - RADIUS, RADIUS + FOOT_MARGIN), z);
    return G.physics.overlapCapsule(this._ob, this._ot, RADIUS, MASK);
  }

  /**
   * Over iets heen springen: hang je in de lucht tegen iets lages aan (stoel, bank, lage kast)
   * en past het een stukje hoger wel, dan kom je erop of eroverheen.
   */
  private _vault(dir: THREE.Vector3, _delta: number): void {
    if (this.velocity.y < -2.5 || this._air_time > 0.9) return;
    const probe = _b.copy(dir).normalize().multiplyScalar(0.18);
    const p = this.position;
    if (!this.test_move(p, probe)) return;
    // hoe hoog moet je? in stapjes van 10 cm tot VAULT_HEIGHT
    let h = 0.1;
    while (h <= Player.VAULT_HEIGHT + 0.001) {
      if (this.test_move(p, _a.set(0, h, 0))) return;
      _v.copy(p);
      _v.y += h;
      if (!this.test_move(_v, probe)) {
        p.y += h;
        this.velocity.y = Math.max(this.velocity.y, 1.2);
        return;
      }
      h += 0.1;
    }
  }

  /** Op een trede stappen: als de beweging vooruit botst, kijk of het een treetje hoger wel past. */
  private _step_up(delta: number): void {
    if (!this.is_on_floor()) return;
    const mx = this.velocity.x * delta, mz = this.velocity.z * delta;
    const ml = Math.hypot(mx, mz);
    if (ml < 0.0005) return;
    const pl = Math.max(ml, 0.12);
    const probe = _a.set((mx / ml) * pl, 0, (mz / ml) * pl);
    const p = this.position;
    if (!this.test_move(p, probe)) return;
    const up = Player.STEP_HEIGHT;
    if (this.test_move(p, _b.set(0, up, 0))) return;
    _v.copy(p);
    _v.y += up;
    if (this.test_move(_v, probe)) return;
    // zoek de bovenkant van de trede
    _v.add(probe);
    const top = this._floor_y(_v.x, _v.y, _v.z, 0.0, up);
    if (top > -Infinity) {
      const drop = _v.y - top;
      const climb = up - drop;
      if (climb > 0.02 && climb <= up) p.y += climb + 0.01;
    }
  }

  /** Hoogste vloer (vlak genoeg om op te staan) onder de capsule, tussen y + above en y - below. */
  private _floor_y(x: number, y: number, z: number, above: number, below: number): number {
    let best = -Infinity;
    const ph = G.physics;
    for (const [ox, oz] of OFFSETS) {
      _q2.identity();
      const hit = ph.raycast(this._ob.set(x + ox, y + above, z + oz), this._ot.set(x + ox, y - below, z + oz), MASK);
      if (hit && Math.abs(hit.normal.y) >= FLOOR_COS && hit.point.y > best) best = hit.point.y;
    }
    return best;
  }

  /** Godot: move_and_slide(): eerst opzij (langs muren glijden), dan omhoog of omlaag (vloer, plafond). */
  move_and_slide(delta: number): void {
    const p = this.position;
    const v = this.velocity;
    const was_floor = this._on_floor;
    if (this._shape.disabled) {
      p.addScaledVector(v, delta);
      this._on_floor = false;
      return;
    }
    const h = this._shape.shape.height;
    p.x += v.x * delta;
    p.z += v.z * delta;
    _normals.length = 0;
    this._ob.set(p.x, p.y + RADIUS + FOOT_MARGIN, p.z);
    this._ot.set(p.x, p.y + Math.max(h - RADIUS, RADIUS + FOOT_MARGIN), p.z);
    const push = G.physics.pushCapsule(this._ob, this._ot, RADIUS, MASK, true, _normals, [], FLOOR_COS);
    p.x += push.x;
    p.z += push.z;
    for (const n of _normals) {
      const vn = v.x * n.x + v.z * n.z;
      if (vn < 0) {
        v.x -= n.x * vn;
        v.z -= n.z * vn;
      }
    }
    // omhoog: hoofd tegen het plafond
    const dy = v.y * delta;
    p.y += dy;
    if (v.y > 0) {
      this._ot.set(p.x, p.y + Math.max(h - RADIUS, RADIUS + FOOT_MARGIN), p.z);
      if (G.physics.overlapCapsule(this._ot, this._ot, RADIUS - 0.01, MASK)) {
        p.y -= dy;
        v.y = 0;
      }
    }
    // vloer: vastklikken als je erop stond (trap af), anders landen
    this._on_floor = false;
    if (v.y <= 0) {
      const reach = was_floor ? FLOOR_SNAP : 0.02;
      const fy = this._floor_y(p.x, p.y, p.z, Player.STEP_HEIGHT + 0.02, reach + 0.05);
      if (fy > -Infinity && fy >= p.y - reach) {
        p.y = fy;
        v.y = 0;
        this._on_floor = true;
      }
    }
    if (v.y < -30) v.y = -30;
  }

  _process(delta: number): void {
    // camerabeving
    this._shake = Math.max(0.0, this._shake - delta * 1.8);
    this._shake_x = randf_range(-1.0, 1.0) * this._shake * 0.06;
    this._shake_y = randf_range(-1.0, 1.0) * this._shake * 0.06;
    // in VR zet de bril de camera (src/xr/vr_rig.ts zet de beving op nul, zoals h_offset in Godot)
    if (this.vr == null) this.camera.position.set(this._shake_x, this._shake_y, 0);
    this._update_focus();
    this._update_radar(delta);
    if (this._shot_sit) {
      this._shot_sit = false;
      void this._sit_for_shot();
    }
  }

  /**
   * Vlak voor het tekenen (main_game.ts): de speler tussen de vorige en de huidige fysicastap
   * zetten (soepel beeld als het scherm sneller ververst dan 60 keer per seconde), en de
   * zaklamp soepel achter de camera aan. Na het tekenen zet render_end alles terug.
   */
  render_begin(delta: number, alpha: number): void {
    this._cur_pos.copy(this.position);
    this._cur_head.copy(this.head.position);
    this._interp = this.hidden_in == null && !this.seated && this._prev_pos.distanceToSquared(this._cur_pos) < 1.0;
    if (this._interp) {
      this.position.lerpVectors(this._prev_pos, this._cur_pos, alpha);
      this.head.position.lerpVectors(this._prev_head, this._cur_head, alpha);
    }
    this.updateMatrixWorld(true);
    // zaklamp volgt soepel
    this.camera.updateWorldMatrix(true, false);
    this._flash_pivot.position.setFromMatrixPosition(this.camera.matrixWorld);
    this.camera.getWorldQuaternion(_q);
    this._flash_pivot.quaternion.slerp(_q, clampf(14.0 * delta, 0.0, 1.0));
    this._flash_pivot.updateMatrixWorld(true);
    this.flashlight.sync();
    const f = this.flashlight;
    if (f.visible && G.world?.light) updateTorch(delta, f.light_energy, f.light.color, f.spot_range, f.spot_attenuation, f.light.angle, f.light.shadow.mapSize.x);
  }

  render_end(): void {
    if (!this._interp) return;
    this.position.copy(this._cur_pos);
    this.head.position.copy(this._cur_head);
    this.updateMatrixWorld(true);
  }

  _update_focus(): void {
    let found: any = null;
    if (this.hidden_in != null) found = this.hidden_in;
    else if (this.board != null) found = this.board;
    else {
      // de kijkstraal (Godot: RayCast3D aan de camera; in VR eerst uit je hand, zie VrRig._aim_ray)
      if (this.vr != null) this.vr._aim_ray();
      else {
        this.camera.updateWorldMatrix(true, false);
        const from = _a.setFromMatrixPosition(this.camera.matrixWorld);
        const to = _b.copy(this._ray.target_position).applyMatrix4(this.camera.matrixWorld);
        this._ray.hit = G.physics.raycast(from, to, this._ray.collision_mask);
      }
      const col = this._ray.get_collider();
      if (col != null && isInteractable(col)) found = col;
    }
    this._focus = found;
    let text = "";
    if (found != null && typeof found.get_prompt === "function") text = String(found.get_prompt(this) ?? "");
    if (this.seated) text = "Opstaan";
    if (text !== this._prompt) {
      this._prompt = text;
      this.prompt_changed.emit(text);
    }
  }

  /** Opgenomen voetstappen per vloersoort, zacht en steeds iets anders. */
  private _footstep(sprinting: boolean): void {
    let surface = "tile";
    const hit = G.physics.raycast(_a.copy(this.position).addScaledVector(UP, 0.3), _b.copy(this.position).addScaledVector(UP, -0.4));
    if (hit) {
      const s = hit.box ? String((hit.box.owner as any)?.surface ?? "") : G.physics.surfaceOf(hit);
      if (s) surface = s;
    }
    const bank_name = ({ wood: "step_wood", grass: "step_grass", carpet: "step_carpet" } as Record<string, string>)[surface] ?? "step_tile";
    this._step_player.stream = Sfx.get_stream(bank_name);
    this._step_player.pitch_scale = randf_range(0.9, 1.08);
    const base = this._crouching ? -27.0 : sprinting ? -15.0 : -21.0;
    this._step_player.volume_db = base + randf_range(-2.0, 1.5);
    this._step_player.play();
    const loud = this._crouching ? 1.5 : sprinting ? 14.0 : 5.0;
    Events.make_noise(this.position, loud);
    Events.player_step.emit(bank_name);
  }

  private _can_stand(): boolean {
    return this._clear_above(Player.STAND_HEIGHT + 0.1);
  }

  /** Is er tot deze hoogte boven de voeten niets in de weg? Vijf stralen rond het midden,
   *  zodat een tafelrand ook telt. */
  private _clear_above(h: number): boolean {
    const p = this.position;
    for (const [ox, oz] of OFFSETS) {
      if (G.physics.raycast(_a.set(p.x + ox, p.y + 0.25, p.z + oz), _b.set(p.x + ox, p.y + h, p.z + oz), 1 | 2)) return false;
    }
    return true;
  }

  /** Gaan liggen of weer opstaan (tot gebukt, en staan als er ruimte is). */
  toggle_prone(): void {
    if (this.frozen || this.hidden_in != null || this.seated) return;
    if (this._prone) {
      if (this._clear_above(Player.CROUCH_HEIGHT + 0.05)) this._prone = false;
      else Events.say("Hier kun je niet opstaan.", 1.2);
    } else if (this.is_on_floor()) {
      this._prone = true;
      Sfx.play_at(this, "cloth", _v.copy(this.position).addScaledVector(UP, 0.3), -14.0, 0.8);
    }
  }

  /** Bukken of liggen: docenten zien je slechter. */
  is_crouching(): boolean {
    return this._crouching || this._prone;
  }

  is_prone(): boolean {
    return this._prone;
  }

  /** Liggend onder een tafel of bank. */
  is_under_cover(): boolean {
    return this._under_cover;
  }

  /** Hoe goed je te zien bent: 1 staand, 0,7 gebukt, 0,4 liggend, 0,2 liggend onder een tafel,
   *  0 in een kast. Docenten kunnen hun zichtafstand hiermee vermenigvuldigen. */
  stealth_factor(): number {
    if (this.hidden_in != null) return 0.0;
    if (this._prone) return this._under_cover ? 0.2 : 0.4;
    if (this._crouching) return 0.7;
    return 1.0;
  }

  /** Springen: alleen van de vloer, niet gebukt of liggend; kost wat stamina. */
  _try_jump(): void {
    if (this.frozen || this.hidden_in != null || this.seated || this.board != null || this.noclip || !this.is_on_floor() || this._prone || this._crouching) return;
    if (this.stamina < 8.0) return;
    this.stamina = Math.max(0.0, this.stamina - 6.0);
    this._regen_delay = 0.6;
    this.velocity.y = this.jump_velocity;
    this._on_floor = false;
    this._air_time = 0.0;
    this._jumped = true;
  }

  /** Landen na een sprong of val: hoorbaar voor docenten in de buurt. */
  private _land(air: number): void {
    const heavy = clampf((air - 0.35) / 0.6, 0.0, 1.0);
    this._step_player.stream = Sfx.get_stream("step_tile");
    this._step_player.pitch_scale = randf_range(0.75, 0.85);
    this._step_player.volume_db = -12.0 + heavy * 6.0;
    this._step_player.play();
    Events.make_noise(this.position, 9.0 + heavy * 8.0);
    this.shake(0.12 + heavy * 0.25);
  }

  /** Kruipen: zacht geschuif van kleding. */
  private _crawl_sound(): void {
    Sfx.play_at(this, "cloth", _v.copy(this.position).addScaledVector(UP, 0.2), -26.0, randf_range(0.7, 0.9), 8.0);
    Events.make_noise(this.position, 0.8);
  }

  private _noclip_move(delta: number): void {
    const input = Input.get_vector("move_left", "move_right", "move_forward", "move_back", _in);
    this.camera.getWorldQuaternion(_q);
    const dir = _v.set(input.x, 0, input.y).applyQuaternion(_q);
    if (Input.is_action_pressed("jump")) dir.y += 1;
    if (Input.is_action_pressed("crouch")) dir.y -= 1;
    const spd = Input.is_action_pressed("sprint") ? 12.0 : 5.0;
    this.position.addScaledVector(dir, spd * delta);
    this.velocity.set(0, 0, 0);
  }

  set_noclip(on: boolean): void {
    this.noclip = on;
    this._shape.disabled = on;
  }

  use_stamina(amount: number): boolean {
    if (this.stamina < amount * 0.5) return false;
    this.stamina = Math.max(0.0, this.stamina - amount);
    this._regen_delay = 1.0;
    if (this.stamina <= 0.0) this.exhausted = true;
    return true;
  }

  shake(amount: number): void {
    this._shake = Math.max(this._shake, amount);
  }

  /** Realistisch: brede, heldere telefoonlamp. Eng: smallere bundel. Beide dragen ver. */
  set_style(realistic: boolean): void {
    this._flash_angle = realistic ? 30.0 : 22.0;
    this._flash_range = realistic ? 30.0 : 26.0;
    this._flash_energy = realistic ? 2.8 : 4.8;
    this._apply_flashlight();
  }

  /**
   * Telefoon of gevonden zaklamp. De zaklamp is warmer, sterker en reikt veel verder, met
   * dezelfde bundelbreedte: verder kijken zonder dat het licht uitwaaiert. In three.js is
   * spot_range de distance en spot_attenuation de decay van de SpotLight (Flashlight.sync).
   */
  _apply_flashlight(): void {
    const torch = this.has_tool("zaklamp");
    if (torch) this.flashlight.set_color(1.0, 0.9, 0.75);
    else this.flashlight.set_color(0.92, 0.95, 1.0);
    this.flashlight.spot_angle = this._flash_angle;
    this.flashlight.spot_range = this._flash_range * (torch ? 1.6 : 1.0);
    this.flashlight.light_energy = this._flash_energy * (torch ? 1.6 : 1.0);
    this.flashlight.spot_attenuation = torch ? 0.55 : 0.7;
  }

  look_at_yaw_pitch(yaw_deg: number, pitch_deg: number): void {
    this.rotation.y = deg_to_rad(yaw_deg);
    this._pitch = deg_to_rad(pitch_deg);
    this.head.rotation.x = this._pitch;
  }

  /** ?zit: op de dichtstbijzijnde stoel, meteen op zithoogte (screenshot). */
  private async _sit_for_shot(): Promise<void> {
    for (let i = 0; i < 3; i++) await G.frame();
    const near = SeatSet.nearest_seat(this.position);
    if (near.length === 0) return;
    this.sit(near[0].seat_global(near[1]));
    this.head.position.y = Player.SIT_EYE;
  }
}

