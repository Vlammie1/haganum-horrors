import * as THREE from "three";
import { AudioStreamPlayer3D } from "../../engine/audio";
import { Events, G, PHYSICS_DT, clampf, deg_to_rad, lerp_angle, lerpf, move_toward, randf_range } from "../../engine/core";
import { NavigationAgent3D, nav } from "../../engine/nav";
import { Sfx } from "../sfx";
import { Humanoid } from "./humanoid";
import { MonsterBody } from "./monster_body";
import { MonsterVoice } from "./monster_voice";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * scripts/enemies/teacher.gd. Docent of monster: patrouilleert door het hele gebouw, hoort
 * geluid, ziet de speler (veel verder als de zaklamp aan is, slechter met een labjas aan), jaagt,
 * zoekt op de laatst geziene plek en straft bij aanraking. Na een straf loopt een docent weg en
 * laat je een tijd met rust. Het monster ("monster": true) is trager dan sprinten, geeft een jacht
 * na een tijd op en laat met geluid horen hoe dichtbij het is.
 * Kasten: docenten maken ze nooit open. Het monster ziet niet in een kast, maar hoort het als er
 * geluid uit komt (schuifelen, een blikje, de radar). Dan loopt het erheen en rukt de kast open.
 * Het allerkleinste geluid (onder CLOSET_MIN) hoort het niet. Gluur je door de kier terwijl het
 * vlakbij naar de kast kijkt, dan kan het je zien (met licht aan veel sneller).
 * Deuren: het monster opent zelf alleen deuren tussen gangen, hallen en trappenhuizen
 * (Door.monster_route). Voor een dichte deur naar een kamer blijft het staan luisteren; hoort het
 * je erachter, of zit het je achterna, dan ramt het hem open (Door.monster_force).
 * Waar je bent weet het alleen door wat het ziet (verder als je licht aan hebt, en schijn je het
 * aan, dan merkt het dat ook van achteren) en wat het hoort (zie Events.make_noise).
 * Verstoppertje: rondzwervend en uit het zicht klapt het monster soms in tot een kind dat met het
 * gezicht naar de muur staat te tellen (hiding). Schijn je erop, kom je te dichtbij, of is het bij
 * tien, dan vouwt het zich open (unfolding, ruim 2,5 s: je voorsprong) en begint de jacht.
 * Gegevens uit data/characters.json. Geen echte personen.
 *
 * In de webversie hangt de docent direct in de scène: position is global_position. Botsing en
 * vloer via G.physics (een staande capsule en een straal omlaag), het pad via NavigationAgent3D
 * (src/engine/nav.ts). Wat niet te zien is (achter een muur, buiten beeld) wordt niet getekend en
 * niet geanimeerd.
 */
export enum State {
  PATROL,
  INVESTIGATE,
  CHASE,
  SCRIPTED,
  COOLDOWN,
}

/** Zachter dan dit uit een kast hoort het monster niet. */
export const CLOSET_MIN = 2.0;
/** Zit het monster je achterna en is het dichterbij dan dit (m), dan laat het een wekker liggen. */
export const LURE_KEEP_CHASE = 10.0;
/** Het monster valt uit als het je ziet en dichterbij is dan dit (m): tot LUNGE_FACTOR keer zo snel. */
export const LUNGE_RANGE = 7.0;
export const LUNGE_FACTOR = 1.35;
/**
 * Tijdens een jacht volgt het monster je ook zonder je te zien (het hoort en ruikt je), zolang je
 * dichterbij bent dan dit en niet in een kast zit.
 */
export const TRACK_RANGE = 10.0;
/** Gluren door de kier: zo dichtbij moet het monster zijn om je te kunnen zien (met licht verder). */
export const PEEK_SEEN = 5.5;
export const PEEK_SEEN_LIGHT = 11.0;
/**
 * Luisteren bij een dichte deur: een geluid achter de deur binnen deze afstand (en minstens zo
 * hard) en het ramt de deur open.
 */
export const DOOR_LISTEN_RANGE = 10.0;
export const DOOR_LISTEN_LOUD = 2.5;
/**
 * Klaar met zoeken: zo lang (s) blijft het monster weg van de plek waar het net zocht. Het kiest
 * dan alleen punten die minstens LEAVE_DIST meter verderop liggen, en stapt even steviger door,
 * zodat je vanuit een kast hoort dat het echt vertrekt.
 */
export const LEAVE_TIME = 45.0;
export const LEAVE_DIST = 20.0;
/**
 * Over tafels en stoelen heen: sta je op een plek waar geen looppad heen gaat (achter een rij
 * tafels, op een tafel) en ziet het monster je van dichterbij dan CLIMB_RANGE, dan klimt het er
 * recht op af, tot CLIMB_HEIGHT hoog. Daarna gaat het dezelfde weg terug.
 */
export const CLIMB_RANGE = 8.0;
export const CLIMB_HEIGHT = 1.15;

/** Ingevouwen: zo dichtbij merkt het je zonder licht, en zo lang mag je erop schijnen. */
const HIDE_NEAR = 2.6;
const HIDE_LIT = 0.8;
const HIDE_LIT_RANGE = 13.0;
/** Zo lang duurt het openvouwen (s). */
const UNFOLD_TIME = 2.7;

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _bot = new THREE.Vector3();
const _top = new THREE.Vector3();
const _normals: THREE.Vector3[] = [];
const _frustum = new THREE.Frustum();
const _pm = new THREE.Matrix4();
const _sphere = new THREE.Sphere();
let _frustumAt = -1;

/** Wereldplek van een object uit een andere vertaling (global_position, of een Object3D). */
export function gp(o: any, out = new THREE.Vector3()): THREE.Vector3 {
  if (!o) return out.set(0, 0, 0);
  const g = o.global_position;
  if (g instanceof THREE.Vector3) return out.copy(g);
  const n: THREE.Object3D | null = o instanceof THREE.Object3D ? o : o.root ?? o.node ?? null;
  if (n) {
    n.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(n.matrixWorld);
  }
  return out.set(0, 0, 0);
}

/** Plek van de camera van de speler (Godot: player.camera.global_position). */
export function cam_pos(player: any, out = new THREE.Vector3()): THREE.Vector3 {
  const c = player?.camera ?? G.camera;
  if (c && c.global_position instanceof THREE.Vector3) return out.copy(c.global_position);
  if (c instanceof THREE.Object3D) {
    c.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(c.matrixWorld);
  }
  return gp(player, out).add(_w.set(0, 1.6, 0));
}

/** Godot: is_instance_valid voor een object van een andere vertaling (deur). */
function is_valid(o: any): boolean {
  return !!o && !o.freed && !(typeof o.is_queued_for_deletion === "function" && o.is_queued_for_deletion());
}

/**
 * Kruist dit pad de opening van deur d: van de ene naar de andere kant van het deurvlak, binnen
 * de breedte van het kozijn?
 */
export function path_crosses(path: THREE.Vector3[], d: any): boolean {
  const e = (d.global_transform as THREE.Matrix4).elements;
  const ox = e[12], oy = e[13], oz = e[14];
  const nl = Math.hypot(e[8], e[10]) || 1.0;
  const nx = e[8] / nl, nz = e[10] / nl;
  const half = Number(d.width ?? 1.0) * 0.5 + 0.35;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const da = (a.x - ox) * nx + (a.z - oz) * nz;
    const db = (b.x - ox) * nx + (b.z - oz) * nz;
    if (da >= 0.0 === db >= 0.0) continue;
    const t = da / (da - db);
    const side = (a.x + (b.x - a.x) * t - ox) * nz - (a.z + (b.z - a.z) * t - oz) * nx;
    if (Math.abs(side) < half && Math.abs(a.y + (b.y - a.y) * t - oy) < 1.8) return true;
  }
  return false;
}

export class Teacher {
  static State = State;
  /** Deuren die docenten net zelf openduwden: het open- en dichtgaan daarvan is geen spoor. */
  static _passed_doors = new Map<any, { pos: THREE.Vector3; t: number }>();

  id = "vos";
  display_name = "Meneer Vos";
  walk_speed = 1.5;
  chase_speed = 3.6;
  hearing = 1.0;
  sight_range = 14.0;
  punishment = "homework";
  giant = false;
  bril = false;
  face_texture = "";
  look_def: Record<string, any> = {};
  /** Mevrouw Kraai: zet bij de eerste keer pakken de examenbril op in plaats van te straffen. */
  gives_bril = false;
  /** Echt monster in plaats van een mens (eigen lichaam, stem en gedrag). */
  monster = false;
  /**
   * Zit achter zijn bureau ("seat" in characters.json): gaat op in zijn bezigheid en merkt je
   * alleen van dichtbij op. Dan staat hij op en wordt hij een gewone docent.
   */
  seated = false;
  /** Zolang dit loopt, negeert de docent de speler (na een straf of een opgegeven jacht). */
  ignore_player = 0.0;
  chase_time = 0.0;
  /** Snelheid tijdens een gescripte gebeurtenis (0 = standaard). */
  scripted_speed = 0.0;
  /** Alleen voor screenshots: vaste jachtigheid van het monster (-1 = vanzelf). */
  force_agitated = -1.0;

  state = State.PATROL;
  home = new THREE.Vector3();
  player: any = null;
  awareness = 0.0;
  last_seen = new THREE.Vector3();
  velocity = new THREE.Vector3();
  collision_layer = 8;
  collision_mask = 1;
  floor_snap_length = 0.4;
  floor_max_angle = deg_to_rad(50.0);

  _agent!: NavigationAgent3D;
  _target = new THREE.Vector3();
  _has_target = false;
  _wait = 0.0;
  _step_dist = 0.0;
  _step_audio!: AudioStreamPlayer3D;
  _sub_audio: AudioStreamPlayer3D | null = null;
  _visual!: THREE.Object3D;
  _body!: any;
  _walk_t = 0.0;
  _gravity = 9.8;
  _door_cd = 0.0;
  _catch_cd = 0.0;
  _stuck_t = 0.0;
  _last_pos = new THREE.Vector3();
  _scripted_done: (() => void) | null = null;
  _voice: MonsterVoice | null = null;
  _agitated = 0.0;
  _passing_player = false;
  /** De kast waar het monster geluid uit hoorde; het gaat hem openmaken. */
  _closet_target: any = null;
  /** Net de jacht kwijt: zolang dit loopt, rent het monster nog naar de laatst geziene plek. */
  _hunt_t = 0.0;
  /** De dichte deur waar het monster voor staat te luisteren, en hoe lang nog. */
  _listen_door: any = null;
  _listen_t = 0.0;
  /** Hier heeft het net gezocht; zolang _leave_t loopt, blijft het daar weg. */
  _leave_from = new THREE.Vector3();
  _leave_t = 0.0;
  /** Klimt nu over het meubilair, en de plek op het looppad waar het straks naar terug moet. */
  _climbing = false;
  _climb_back: THREE.Vector3 | null = null;
  _climb_t = 0.0;
  /** Zo lang mag het teruggaan duren, en hoe vaak het achter elkaar geen stap verder kwam. */
  _back_t = 0.0;
  _stuck_n = 0;
  /** Komt langs bij de kast waar je in zit (de regie stuurt het), zonder te weten dat je er bent. */
  _visiting = false;
  /** Ingevouwen als kind, met het gezicht naar de muur. */
  hiding = false;
  /** Bezig zich open te vouwen; staat zolang stil. */
  unfolding = false;
  _hide_cd = 45.0;
  _lit_t = 0.0;
  _unfold_seen = false;
  /** Staat stil aan het eind van de gang naar je te kijken; is weg zodra je wegkijkt. */
  _stare_t = 0.0;
  _stare_cd = 60.0;

  /** Godot: queue_free() gehad */
  freed = false;
  _on_floor = false;
  _physics_on = true;
  _meta = new Map<string, unknown>();
  _stop: (() => void) | null = null;
  _vis_t = Math.random() * 0.1;
  /** stand bij de vorige fysicastap (om soepel tussen twee stappen in te tekenen) */
  _prev_pos = new THREE.Vector3();
  _prev_yaw = 0;
  _occluded = false;
  private _noise = (pos: THREE.Vector3, loudness: number) => this._on_noise(pos, loudness);
  private _lure = (pos: THREE.Vector3) => this.lure(pos);

  /** De knoop in de scène (Godot: de CharacterBody3D zelf). Oorsprong op de vloer. */
  node = new THREE.Object3D();

  constructor() {
    this.node.rotation.order = "YXZ";
    this.node.name = "docent";
    this.node.userData.teacher = this;
  }

  get position(): THREE.Vector3 {
    return this.node.position;
  }

  get rotation(): THREE.Euler {
    return this.node.rotation;
  }

  get visible(): boolean {
    return this.node.visible;
  }

  set visible(v: boolean) {
    this.node.visible = v;
  }

  /** Godot: add_child */
  add(o: THREE.Object3D): void {
    this.node.add(o);
  }

  updateMatrixWorld(force = false): void {
    this.node.updateMatrixWorld(force);
  }

  get global_position(): THREE.Vector3 {
    return this.position;
  }

  set global_position(p: THREE.Vector3) {
    this.position.copy(p);
  }

  /** Godot: global_transform (basis x, y, z en oorsprong in de wereld) */
  get global_transform(): { basis: { x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 }; origin: THREE.Vector3 } {
    this.node.updateMatrixWorld();
    const e = this.node.matrixWorld;
    return {
      basis: {
        x: new THREE.Vector3().setFromMatrixColumn(e, 0).normalize(),
        y: new THREE.Vector3().setFromMatrixColumn(e, 1).normalize(),
        z: new THREE.Vector3().setFromMatrixColumn(e, 2).normalize(),
      },
      origin: this.position.clone(),
    };
  }

  setup(def: Record<string, any>, p_player: any, p_home: THREE.Vector3): void {
    this.id = String(def.id ?? this.id);
    this.display_name = String(def.display_name ?? this.display_name);
    this.walk_speed = Number(def.walk_speed ?? this.walk_speed);
    this.chase_speed = Number(def.chase_speed ?? this.chase_speed);
    this.hearing = Number(def.hearing ?? this.hearing);
    this.sight_range = Number(def.sight_range ?? this.sight_range);
    this.punishment = String(def.punishment ?? this.punishment);
    this.giant = !!def.giant;
    this.bril = !!def.bril;
    this.face_texture = String(def.face_texture ?? "");
    this.look_def = def.look ?? {};
    this.gives_bril = this.bril;
    this.monster = !!def.monster;
    this.seated = String(def.seat ?? "") !== "";
    this.player = p_player;
    this.home.copy(p_home);
  }

  _ready(): void {
    this.collision_layer = 8;
    this.collision_mask = 1;
    this.floor_snap_length = 0.4;
    this.floor_max_angle = deg_to_rad(50.0);
    const scale_f = this.giant ? 1.18 : 1.0;
    this._build_visual(scale_f);
    if (this.seated) this._body.seated = true;

    this._agent = new NavigationAgent3D(this.node);
    this._agent.path_desired_distance = 0.6;
    this._agent.target_desired_distance = 0.8;
    this._agent.radius = 0.35;
    this._agent.height = 1.9;
    this._agent.path_max_distance = 3.0;

    this._step_audio = new AudioStreamPlayer3D();
    // het monster hoor je pas van dichtbij: je hart gaat eerder tekeer dan je het hoort
    this._step_audio.unit_size = this.giant ? (this.monster ? 4.5 : 9.0) : 3.5;
    this._step_audio.max_distance = this.giant ? (this.monster ? 36.0 : 70.0) : 28.0;
    this._step_audio.node = this.node;
    if (this.monster) {
      this._voice = new MonsterVoice();
      this._voice.player = this.player;
      this._voice.host = this;
      this.add(this._voice);
      this._voice._ready();
    }
    if (this.giant) {
      this._sub_audio = new AudioStreamPlayer3D();
      this._sub_audio.unit_size = this.monster ? 6.0 : 14.0;
      this._sub_audio.max_distance = this.monster ? 40.0 : 90.0;
      this._sub_audio.stream = Sfx.get_stream("sub");
      this._sub_audio.node = this.node;
    }
    Events.noise.connect(this._noise);
    Events.lure.connect(this._lure);
    // de radar piept op de frequentie waar het monster op reageert
    if (this.monster) Events.radar_ping.connect(this._noise);
    this._last_pos.copy(this.position);
    this._stop = G.add({
      physics_process: (dt) => {
        if (this._physics_on) this._physics_process(dt);
      },
      process: (dt) => this._visibility(dt),
    });
  }

  /** Godot: queue_free() */
  queue_free(): void {
    if (this.freed) return;
    this.freed = true;
    this._stop?.();
    Events.noise.disconnect(this._noise);
    Events.lure.disconnect(this._lure);
    Events.radar_ping.disconnect(this._noise);
    this._voice?.stop_all();
    this._step_audio?.stop();
    this._sub_audio?.stop();
    this.node.parent?.remove(this.node);
  }

  is_queued_for_deletion(): boolean {
    return this.freed;
  }

  set_physics_process(on: boolean): void {
    this._physics_on = on;
  }

  set_meta(k: string, v: unknown): void {
    this._meta.set(k, v);
  }

  has_meta(k: string): boolean {
    return this._meta.has(k);
  }

  get_meta(k: string, def: unknown = null): unknown {
    return this._meta.has(k) ? this._meta.get(k) : def;
  }

  /** Godot: add_collision_exception_with. Docenten botsen in de webversie niet met de speler. */
  add_collision_exception_with(_o: unknown): void {}

  remove_collision_exception_with(_o: unknown): void {}

  is_on_floor(): boolean {
    return this._on_floor;
  }

  /** Mensfiguur met eigen kleding en haar (zie "look" in data/characters.json), of het monster. */
  _build_visual(_s: number): void {
    if (this.monster) {
      const mb = new MonsterBody();
      mb.configure(this.look_def);
      mb.on_crack = (part) => this._voice?.crack(part);
      this._body = mb;
      this.add(mb);
      mb._ready();
      this._visual = mb;
      return;
    }
    const hb = new Humanoid();
    hb.configure(this.look_def);
    if (this.giant) {
      hb.height = Math.max(hb.height, 2.1);
      hb.hunch = Math.max(hb.hunch, 0.28);
    }
    this._body = hb;
    this.add(hb);
    hb._ready();
    this._visual = hb;
  }

  // ---------------------------------------------------------------- gedrag

  go_to(p: THREE.Vector3): void {
    // niet elk frame een nieuw pad laten zoeken als het doel nauwelijks verschuift (in een jacht
    // kwam go_to elk frame): tot het nieuwe pad klaar is staat de docent anders even stil
    if (this._has_target && p.distanceTo(this._target) < 0.35) return;
    this._target.copy(p);
    this._has_target = true;
    this._agent.target_position = p;
  }

  scripted_walk(p: THREE.Vector3, done: (() => void) | null = null): void {
    this.state = State.SCRIPTED;
    this._scripted_done = done;
    this.go_to(p);
  }

  release(to_state = State.PATROL): void {
    this.state = to_state;
    this._has_target = false;
  }

  /**
   * Een wekker gaat af: het monster komt erop af, waar in het gebouw het ook is, en snuift daar
   * rond. Zo lok je het weg van waar je moet zijn. Niet als het je nu van dichtbij achternazit.
   */
  lure(pos: THREE.Vector3): void {
    if (!this.monster || this.seated || this.state === State.SCRIPTED || this.ignore_player > 0.0) return;
    if (this.state === State.CHASE && this.player != null && gp(this, _v).distanceTo(gp(this.player, new THREE.Vector3())) < LURE_KEEP_CHASE) return;
    this._closet_target = null;
    this._listen_door = null;
    this._visiting = true;
    this._hunt_t = 0.0;
    this._wait = 0.0;
    this.state = State.INVESTIGATE;
    this.go_to(pos.clone());
  }

  _on_noise(pos: THREE.Vector3, loudness: number): void {
    if (this.freed) return;
    if (this._closet_heard(pos, loudness)) return;
    // het staat bij een dichte deur te luisteren en hoort iets erachter: erdoor
    if (this.monster && this._listen_door && is_valid(this._listen_door) && loudness >= DOOR_LISTEN_LOUD) {
      if (gp(this._listen_door, _v).distanceTo(pos) < DOOR_LISTEN_RANGE && this._behind_door(this._listen_door, pos)) {
        const d = this._listen_door;
        this._listen_door = null;
        this.state = State.INVESTIGATE;
        this._hunt_t = 4.0;
        this.go_to(pos);
        void d.monster_force(this);
        return;
      }
    }
    if (this.seated) {
      // hij zit verdiept in zijn partij: alleen een hard geluid vlakbij haalt hem eruit
      if (this.state !== State.SCRIPTED && this.position.distanceTo(pos) < loudness * this.hearing * 0.35) {
        this.stand_up();
        this.state = State.INVESTIGATE;
        this.go_to(pos);
      }
      return;
    }
    if (this.state === State.SCRIPTED || this.state === State.CHASE || this.state === State.COOLDOWN || this.ignore_player > 0.0) return;
    const d = this.position.distanceTo(pos);
    // geluid vlak naast je (een deur die je zelf openduwde) is geen reden om te gaan kijken;
    // anders blijft een docent eindeloos bij een deur staan die steeds open en dicht gaat
    if (d < 3.0 || this._own_door_noise(pos)) return;
    const dir = this._director();
    if (dir && dir.route_protected(this, pos)) return;
    const floors_apart = Math.abs(this.position.y - pos.y) > 3.0;
    const reach = loudness * this.hearing * (floors_apart ? 0.45 : 1.0);
    if (d <= reach) {
      this.state = State.INVESTIGATE;
      this.go_to(pos);
      this._wait = 0.0;
    }
  }

  /** Het monster hoort geluid uit de kast waar de speler in zit: erheen en openmaken. */
  _closet_heard(pos: THREE.Vector3, loudness: number): boolean {
    if (!this.monster || !this.player || !this.player.hidden_in || this.state === State.SCRIPTED || this.ignore_player > 0.0) return false;
    const spot = this.player.hidden_in;
    const sp = gp(spot);
    const flat = Math.hypot(pos.x - sp.x, pos.z - sp.z);
    if (flat > 1.5 || Math.abs(pos.y - sp.y) > 2.5 || loudness < CLOSET_MIN) return false;
    // zijn eigen gebeuk op een deur naast de kast is geen geluid uit de kast
    if (this._own_door_noise(pos)) return false;
    const floors_apart = Math.abs(this.position.y - pos.y) > 3.0;
    if (this.position.distanceTo(pos) > loudness * this.hearing * (floors_apart ? 0.45 : 1.0)) return false;
    this._closet_target = spot;
    this.state = State.INVESTIGATE;
    this.awareness = 0.0;
    this._wait = 0.0;
    this.go_to(spot.exit_position());
    return true;
  }

  /** Zittend: niet lopen, alleen opkijken als je heel dichtbij komt of met licht in zijn gezicht. */
  _seated_tick(delta: number): void {
    this.velocity.set(0, 0, 0);
    this._body.animate(delta, 0.0, false);
    const pl = this.player;
    if (!pl || this.ignore_player > 0.0 || this.state === State.SCRIPTED || pl.hidden_in) return;
    const d = this.position.distanceTo(gp(pl));
    const reach = 2.5 * (pl.light_visible() ? 2.0 : 1.0) * Math.max(0.3, Number(pl.stealth_factor()));
    if (d > reach) {
      this.awareness = Math.max(0.0, this.awareness - delta);
      return;
    }
    if (G.physics.raycast(_v.copy(this.position).add(_w.set(0, 1.2, 0)), cam_pos(pl), 1)) return;
    this.awareness += delta * 1.5;
    if (this.awareness >= 1.0) {
      this.stand_up();
      this.state = State.CHASE;
      this.chase_time = 0.0;
      this.last_seen.copy(gp(pl));
    }
  }

  /** Opstaan van de stoel: een stap opzij, dan loopt hij als een gewone docent. */
  stand_up(): void {
    if (!this.seated) return;
    this.seated = false;
    this._body.seated = false;
    const side = this.global_transform.basis.x;
    const p = nav().map_get_closest_point(this.position.clone().addScaledVector(side, 0.8));
    if (p.lengthSq() > 0 && p.distanceTo(this.position) < 2.0) this.position.copy(p).add(_w.set(0, 0.05, 0));
    this.home.copy(this.position);
  }

  /** Speltijd in seconden. */
  static _now(): number {
    return G.time;
  }

  _own_door_noise(pos: THREE.Vector3): boolean {
    const now = Teacher._now();
    for (const [k, e] of [...Teacher._passed_doors]) {
      if (now - e.t > 6.0) Teacher._passed_doors.delete(k);
      else if (e.pos.distanceTo(pos) < 1.5) return true;
    }
    return false;
  }

  _physics_process(delta: number): void {
    this._prev_pos.copy(this.position);
    this._prev_yaw = this.rotation.y;
    this._door_cd = Math.max(0.0, this._door_cd - delta);
    this._catch_cd = Math.max(0.0, this._catch_cd - delta);
    this.ignore_player = Math.max(0.0, this.ignore_player - delta);
    this._hunt_t = Math.max(0.0, this._hunt_t - delta);
    this._leave_t = Math.max(0.0, this._leave_t - delta);
    if (this._passing_player && this.ignore_player <= 0.0 && this.player) {
      this.remove_collision_exception_with(this.player);
      this._passing_player = false;
    }
    if (this.seated) {
      this._seated_tick(delta);
      return;
    }
    if (this.monster && this._fold_tick(delta)) return;
    if (this.state !== State.SCRIPTED && this.player) {
      this._perceive(delta);
      this._think(delta);
    }
    if (this._listen_door) this._listen_tick(delta);
    if (this.freed) return;

    if (!this.is_on_floor()) this.velocity.y -= this._gravity * delta;
    let speed = this.walk_speed;
    switch (this.state) {
      case State.CHASE:
        speed = this.chase_speed;
        break;
      case State.SCRIPTED:
        speed = this.scripted_speed > 0.0 ? this.scripted_speed : this.walk_speed * 1.35;
        break;
      case State.INVESTIGATE:
        speed = this.walk_speed * (this.monster ? 1.3 : 1.15);
        if (this.monster && this._hunt_t > 0.0) speed = this.chase_speed * 0.9;
        break;
      case State.COOLDOWN:
        speed = this.walk_speed * 1.2;
        break;
      case State.PATROL:
        if (this.leaving()) speed = this.walk_speed * 1.35;
        break;
    }
    let accel = 8.0;
    if (this.monster) {
      // schokkerig: rukken en stiltes, gemiddeld even snel
      let sf = Number(this._body.speed_factor);
      // heeft het je in het vizier en is het dichtbij, dan valt het uit: zonder stiltes en even
      // sneller dan jij sprint. Op afstand blijft het iets trager, zodat wegrennen (met je
      // stamina) kan.
      if (this.state === State.CHASE && this.player && !this.player.hidden_in) {
        const pd = this.position.distanceTo(gp(this.player));
        if (pd < LUNGE_RANGE) sf = Math.max(sf, 1.15) * lerpf(LUNGE_FACTOR, 1.0, pd / LUNGE_RANGE);
      }
      speed *= sf;
      if (this.state === State.CHASE) accel = 14.0;
    }
    const hv = _v.set(0, 0, 0);
    if (this._has_target) {
      const next = this._agent.get_next_path_position();
      if (this._agent.is_navigation_finished() || this.position.distanceTo(this._target) < 0.9) {
        this._arrived();
      } else {
        const to = _w.subVectors(next, this.position);
        to.y = 0.0;
        if (to.length() < 0.05) {
          to.subVectors(this._target, this.position);
          to.y = 0.0;
        }
        hv.copy(to).normalize().multiplyScalar(speed);
      }
    }
    if (this.monster) this._climb_tick(delta, hv, speed);
    const k = clampf(accel * delta, 0.0, 1.0);
    this.velocity.x = lerpf(this.velocity.x, hv.x, k);
    this.velocity.z = lerpf(this.velocity.z, hv.z, k);
    this._step_up(delta);
    this.move_and_slide();

    const flat = Math.hypot(this.velocity.x, this.velocity.z);
    if (flat > 0.2) {
      const yaw = Math.atan2(-this.velocity.x, -this.velocity.z);
      this.rotation.y = lerp_angle(this.rotation.y, yaw, clampf(6.0 * delta, 0.0, 1.0));
    }
    this._animate(delta, flat);
    if (this.monster) {
      let ag = this.state === State.CHASE ? 1.0 : this.state === State.INVESTIGATE ? 0.45 : 0.0;
      if (this.force_agitated >= 0.0) ag = this.force_agitated;
      this._agitated = move_toward(this._agitated, ag, delta * 1.5);
      this._body.agitated = this._agitated;
      if (this._voice) {
        this._voice.may_mimic = this.state === State.PATROL && this.ignore_player <= 0.0 && !!this.player && !this.player.hidden_in;
        this._voice.update_voice(delta, this._agitated, flat > 0.2);
      }
    }
    this._doors();
    this._unstick(delta);
  }

  /**
   * Bepaalt of het monster over het meubilair moet, en geeft dan de richting (hv) recht op jou
   * af, of terug naar het looppad als het je kwijt is.
   */
  _climb_tick(delta: number, hv: THREE.Vector3, speed: number): void {
    const pl = this.player;
    this._climb_t = Math.max(0.0, this._climb_t - delta);
    let to: THREE.Vector3 | null = null;
    if (this.state === State.CHASE && pl && !pl.hidden_in) {
      if (this._climb_t <= 0.0) {
        this._climb_t = 0.2;
        this._climbing = this._must_climb(gp(pl));
        if (this._climbing && !this._climb_back) this._climb_back = this.position.clone();
        this._back_t = 8.0;
      }
      if (this._climbing) to = gp(pl).sub(this.position);
    } else this._climbing = false;
    if (!to && this._climb_back) {
      // terug naar waar het van het looppad af ging
      to = this._climb_back.clone().sub(this.position);
      to.y = 0.0;
      this._back_t -= delta;
      if (to.length() < 0.4 || this._back_t <= 0.0) {
        this._climb_back = null;
        this._agent.target_position = this._target;
        return;
      }
    }
    if (!to) return;
    to.y = 0.0;
    hv.copy(to).normalize().multiplyScalar(speed * 0.8);
  }

  /** Geen looppad naar p, maar wel dichtbij en vrij zicht boven de tafels langs? */
  _must_climb(p: THREE.Vector3): boolean {
    if (this.position.distanceTo(p) > CLIMB_RANGE || Math.abs(this.position.y - p.y) > 1.8) return false;
    const path = this._agent.get_current_navigation_path();
    const end = path.length ? path[path.length - 1] : this.position;
    if (!this._climb_back && Math.hypot(end.x - p.x, end.z - p.z) < 1.0) return false;
    const y = Math.max(this.position.y, p.y) + 1.35;
    return !G.physics.raycast(_v.set(this.position.x, y, this.position.z), _w.set(p.x, y, p.z), 1);
  }

  /**
   * Godot: move_and_slide met floor_snap. Horizontaal: een staande capsule uit muren en dichte
   * deuren duwen en langs ze glijden; het onderste stuk telt niet, want traptreden en drempels
   * neemt de straal omlaag mee (zie _step_up). Verticaal: vallen, of op de vloer blijven staan.
   */
  move_and_slide(): void {
    const dt = PHYSICS_DT;
    const p = this.position;
    const vel = this.velocity;
    if (this.collision_mask === 0) {
      p.addScaledVector(vel, dt);
      return;
    }
    p.x += vel.x * dt;
    p.z += vel.z * dt;
    const r = 0.32;
    const climb = this._climbing || this._climb_back != null;
    const lift = climb ? CLIMB_HEIGHT : 0.4;
    _bot.set(p.x, p.y + lift + r, p.z);
    _top.set(p.x, p.y + Math.max(1.9 - r, lift + r + 0.05), p.z);
    _normals.length = 0;
    const push = G.physics.pushCapsule(_bot, _top, r, this.collision_mask, true, _normals);
    if (push.lengthSq() > 0) {
      p.add(push);
      for (const n of _normals) {
        const vn = vel.x * n.x + vel.z * n.z;
        if (vn < 0) {
          vel.x -= n.x * vn;
          vel.z -= n.z * vn;
        }
      }
    }
    // vloer: een straal van kniehoogte omlaag (opstappen tot 0,4 m, vastklikken tot floor_snap_length)
    const snap = climb ? CLIMB_HEIGHT : this._on_floor ? this.floor_snap_length : 0.0;
    const fall = Math.max(0, -vel.y * dt);
    _bot.set(p.x, p.y + lift, p.z);
    _top.set(p.x, p.y - Math.max(snap, fall) - 0.01, p.z);
    const hit = vel.y <= 0.01 ? G.physics.raycast(_bot, _top, this.collision_mask) : null;
    if (hit && Math.abs(hit.normal.y) >= Math.cos(this.floor_max_angle)) {
      p.y = climb ? move_toward(p.y, hit.point.y, 4.5 * dt) : hit.point.y;
      vel.y = 0;
      this._on_floor = true;
    } else {
      p.y += vel.y * dt;
      this._on_floor = false;
    }
  }

  _arrived(): void {
    this._has_target = false;
    if (this.state === State.SCRIPTED) {
      this.state = State.COOLDOWN;
      if (this._scripted_done) {
        const cb = this._scripted_done;
        this._scripted_done = null;
        cb();
      }
    } else if (this.state === State.INVESTIGATE) {
      if (this._visiting) {
        // langs de kast: snuiven, rondkijken, en weer verder
        this._visiting = false;
        this._wait = randf_range(2.0, 3.5);
        this._voice?.sniff();
        return;
      }
      if (this._closet_target) {
        const spot = this._closet_target;
        this._closet_target = null;
        const dir = this._director();
        if (spot && !spot.freed && dir && dir.monster_open_closet) {
          void dir.monster_open_closet(this, spot);
          return;
        }
      }
      this._wait = randf_range(2.5, 4.5);
    } else if (this.state === State.PATROL) {
      // even blijven staan en luisteren, dan verder
      this._wait = randf_range(1.5, 6.0);
      if (this.monster && this._hide_cd <= 0.0 && Math.random() < 0.6) this.hide_as_child();
    } else if (this.state === State.COOLDOWN) {
      this._wait = randf_range(1.0, 3.0);
    }
  }

  _think(delta: number): void {
    switch (this.state) {
      case State.PATROL:
        if (!this._has_target) {
          this._wait -= delta;
          if (this._wait <= 0.0) this._pick_patrol_point();
        }
        break;
      case State.INVESTIGATE:
        if (!this._has_target) {
          this._wait -= delta;
          this.rotation.y += delta * 0.8;
          if (this._wait <= 0.0) {
            this.state = State.PATROL;
            this._closet_target = null;
            this._visiting = false;
            this._leave_here();
          }
        }
        break;
      case State.CHASE: {
        this.chase_time += delta;
        this.go_to(this.last_seen);
        // in een kast pakt niemand je zomaar; het monster trekt hem alleen open als het je hoorde
        const can_reach = !this.player.hidden_in;
        if (can_reach && this.position.distanceTo(gp(this.player)) < (this.giant ? 1.5 : 1.25) && this._catch_cd <= 0.0 && this.awareness > 0.5 && this._can_grab()) this._catch();
        else if (this.monster && this.chase_time > 22.0) {
          // het monster geeft de jacht op en zwerft een tijd ergens anders heen
          this.give_up(14.0);
        }
        break;
      }
      case State.COOLDOWN:
        if (!this._has_target) {
          this._wait -= delta;
          if (this._wait <= 0.0) {
            // nog uit de buurt blijven: verder weg lopen
            if (this.ignore_player > 0.0) this._walk_far();
            else this.state = State.PATROL;
          }
        }
        break;
    }
  }

  /** Het zoeken is klaar: hier is niets, dus een tijd ergens ver weg verder. */
  _leave_here(): void {
    if (!this.monster) return;
    this._leave_from.copy(this.position);
    this._leave_t = LEAVE_TIME;
    this._wait = 0.0;
  }

  /** Loopt het monster nu weg van de plek waar het net zocht? */
  leaving(): boolean {
    return this._leave_t > 0.0 && this.position.distanceTo(this._leave_from) < LEAVE_DIST;
  }

  _pick_patrol_point(): void {
    const dir = this._director();
    if (dir) {
      const p: THREE.Vector3 | null = dir.patrol_target(this);
      if (p) {
        this.go_to(p);
        return;
      }
    }
    const n = nav();
    const builder = dir?.builder ?? G.main?.builder;
    for (let i = 0; i < 12; i++) {
      const p = n.map_get_random_point(1, false);
      const inside = !builder || builder.is_indoor(p);
      if (p.lengthSq() > 0 && inside && Math.abs(p.y - this.home.y) < 1.5 && p.distanceTo(this.home) < 40.0) {
        // niet naar een plek waar het toch niet bij kan (dan bleef het voor een dichte deur hangen)
        if (this.monster && dir && !dir._reachable(this.position, p, [], true)) continue;
        this.go_to(p);
        return;
      }
    }
    this.go_to(this.home);
    this._wait = 2.0;
  }

  _director(): any {
    return G.director;
  }

  /** Wegwandelen naar een punt ver van de speler, en een tijd geen interesse tonen. */
  walk_away(seconds: number): void {
    // niet vast komen te zitten tegen de speler die in de weg staat
    if (this.player) {
      this.add_collision_exception_with(this.player);
      this._passing_player = true;
    }
    this.state = State.COOLDOWN;
    this.awareness = 0.0;
    this.chase_time = 0.0;
    this.ignore_player = Math.max(this.ignore_player, seconds);
    this._walk_far();
  }

  _walk_far(): void {
    const dir = this._director();
    let p: THREE.Vector3 | null = null;
    if (dir) p = dir.far_point(this, 22.0);
    if (!p) p = this.home;
    this.go_to(p);
  }

  /** Jacht opgeven en een tijd ergens anders gaan zoeken. */
  give_up(seconds: number): void {
    this.walk_away(seconds);
  }

  /** Niet door een muur of een dichte deur heen grijpen. */
  _can_grab(): boolean {
    const from = new THREE.Vector3(this.position.x, this.position.y + 1.5, this.position.z);
    return !G.physics.raycast(from, cam_pos(this.player), 1);
  }

  /** Zien: binnen het zichtveld, vrije zichtlijn, en afhankelijk van licht, bukken en verstoppen. */
  _perceive(delta: number): void {
    const pl = this.player;
    const eye = new THREE.Vector3(this.position.x, this.position.y + 1.9, this.position.z);
    const target = cam_pos(pl);
    const to = target.clone().sub(eye);
    const dist = to.length();
    let seen = false;
    if (this.ignore_player > 0.0) {
      this.awareness = 0.0;
      return;
    }
    let reach = this.sight_range * (pl.light_visible?.() ? 1.0 : 0.45);
    // staand 1, gebukt 0,7, liggend 0,4, onder een tafel 0,2 (zie Player.stealth_factor)
    if (typeof pl.stealth_factor === "function") reach *= Math.max(0.15, Number(pl.stealth_factor()));
    else if (pl.is_crouching?.()) reach *= 0.7;
    const disguised = !!pl.lab_coat && !this.monster;
    if (disguised) reach *= 0.6;
    // niemand kijkt in een kast (het monster hoort je hooguit, zie _closet_heard); gluur je door
    // de kier, dan kan het monster je van dichtbij zien, met licht aan van veel verder
    let peek_seen = false;
    if (pl.hidden_in) {
      reach = 0.0;
      const spot = pl.hidden_in;
      const sp = gp(spot);
      const front = spot.exit_position().sub(sp);
      front.y = 0.0;
      const from_spot = this.position.clone().sub(sp);
      from_spot.y = 0.0;
      // alleen wie voor de kast staat, ziet iets door de kier of de spleten
      const in_front = front.normalize().dot(from_spot.normalize()) > 0.3;
      if (this.monster && in_front && !!pl.peeking) {
        reach = pl.light_visible() ? PEEK_SEEN_LIGHT : PEEK_SEEN;
        peek_seen = true;
      } else if (this.monster && in_front && pl.light_visible()) {
        // licht in een dichte kast schijnt door de spleten
        reach = 3.0;
        peek_seen = true;
      }
    }
    // schijn je het monster aan, dan merkt het dat ook als het de andere kant op kijkt
    const lit = this.monster && !pl.hidden_in && this._lit_by_flashlight(dist);
    // zit je in een kast, dan telt vlak naast je staan niet: alleen de kier of licht verraadt je
    const close = !pl.hidden_in;
    if (dist < reach || (dist < 1.6 && close) || lit) {
      const fwd = this.global_transform.basis.z.negate();
      const facing = fwd.dot(to.clone().normalize());
      if (facing > (peek_seen ? 0.6 : 0.35) || (dist < 2.0 && close) || lit) {
        // de kast zelf houdt de blik niet tegen: je oog zit achter de kier
        const exclude = peek_seen ? [pl.hidden_in.body_rid()] : [];
        if (!G.physics.raycast(eye, target, 1 | 2, exclude)) seen = true;
      }
    }
    if (seen && peek_seen) {
      // een oog achter een kier: het duurt even voor het dat doorheeft
      this.awareness = Math.min(1.2, this.awareness + (delta * (pl.light_visible() ? 0.9 : 0.45)) / (0.6 + dist * 0.12));
      if (this.awareness >= 1.0 && !this._closet_target && this.state !== State.SCRIPTED) {
        const spot = pl.hidden_in;
        this._closet_target = spot;
        this.state = State.INVESTIGATE;
        this._wait = 0.0;
        this._voice?.scream();
        this.go_to(spot.exit_position());
      }
      return;
    }
    if (seen) {
      const gain = lit && this.facing_away(target) ? 1.6 : 1.0;
      this.awareness = Math.min(1.5, this.awareness + (delta / (0.25 + dist * 0.06)) * (disguised ? 0.5 : 1.0) * gain);
      if (this.awareness >= 1.0) {
        if (this.state !== State.CHASE) {
          this.chase_time = 0.0;
          this._voice?.scream();
        }
        this.state = State.CHASE;
        this.last_seen.copy(gp(pl));
      }
    } else if (this.monster && this.state === State.CHASE && !pl.hidden_in && dist < TRACK_RANGE) {
      // het jaagt: ook om een hoek of in het donker volgt het je op het gehoor
      this.last_seen.copy(gp(pl));
      this.awareness = Math.max(this.awareness - delta * 0.1, 0.6);
    } else {
      this.awareness = Math.max(0.0, this.awareness - delta * (this.monster ? 0.6 : 0.35));
      if (this.state === State.CHASE && this.awareness < 0.4) {
        // kwijt: zoek op de laatst geziene plek (het monster rent er nog even naartoe)
        this.state = State.INVESTIGATE;
        if (this.monster) this._hunt_t = 6.0;
        this.go_to(this.last_seen);
      }
    }
  }

  // ---------------------------------------------------------------- verstoppertje

  /** Ziet de speler dit punt nu (binnen beeld en zonder muur ertussen)? */
  _player_sees(p: THREE.Vector3, margin = 0.35): boolean {
    if (!this.player) return false;
    const cam: THREE.Object3D = this.player.camera ?? G.camera;
    cam.updateWorldMatrix(true, false);
    const fwd = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 2).negate().normalize();
    if (fwd.dot(p.clone().sub(cam_pos(this.player)).normalize()) < margin) return false;
    return this._free_line(p);
  }

  /** Geen muur tussen de ogen van de speler en het punt op hoogte p? */
  _free_line(p: THREE.Vector3): boolean {
    return !G.physics.raycast(p, cam_pos(this.player), 1);
  }

  private _up(y: number): THREE.Vector3 {
    return this.position.clone().addScaledVector(UP, y);
  }

  /**
   * Klapt in tot een kind en gaat met het gezicht naar de dichtstbijzijnde muur staan tellen.
   * Alleen als de speler het niet ziet gebeuren. force: ook zonder muur in de buurt (tests).
   */
  hide_as_child(force = false): boolean {
    if (this.hiding || this.unfolding || this.state !== State.PATROL || !this.player) return false;
    if (!force && (this.ignore_player > 0.0 || this.player.hidden_in || this._free_line(this._up(1.2)))) return false;
    const from = this._up(1.0);
    let best = 3.0;
    let wall: { point: THREE.Vector3; normal: THREE.Vector3 } | null = null;
    for (let k = 0; k < 16; k++) {
      const dir = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, (Math.PI * 2 * k) / 16);
      const hit = G.physics.raycast(from, from.clone().addScaledVector(dir, 3.0), 1);
      if (!hit || hit.box || Math.abs(hit.normal.y) > 0.2) continue;
      const d = from.distanceTo(hit.point);
      if (d < best) {
        best = d;
        const n = hit.normal.clone().setY(0).normalize();
        if (n.dot(dir) > 0) n.negate();
        wall = { point: hit.point.clone(), normal: n };
      }
    }
    if (!wall && !force) return false;
    if (wall) {
      // de armen steunen tegen de muur
      this.rotation.y = Math.atan2(wall.normal.x, wall.normal.z);
      const stand = wall.point.clone().addScaledVector(wall.normal, 0.4).setY(this.position.y);
      const low = this._up(0.4);
      if (!G.physics.raycast(low, stand.clone().setY(low.y), 1)) this.position.copy(stand);
    }
    this.hiding = true;
    this._hide_cd = randf_range(70.0, 130.0);
    this._lit_t = 0.0;
    this._has_target = false;
    this.velocity.set(0, 0, 0);
    this.awareness = 0.0;
    this._body.set_unfold(0.0);
    this._body.counting = true;
    this._voice?.start_count();
    return true;
  }

  /** Openvouwen, en daarna doen wat state zegt. */
  unfold_now(): void {
    if (!this.hiding) return;
    this.hiding = false;
    this.unfolding = true;
    const mb = this._body as MonsterBody;
    mb.counting = false;
    mb.unfold_time = UNFOLD_TIME;
    mb.unfold_target = 1.0;
    this._unfold_seen = !!this.player && this.position.distanceTo(gp(this.player)) < 16.0 && this._free_line(this._up(1.1));
  }

  /** Ingevouwen, bezig met openvouwen of starend: dan loopt het niet. Geeft true zolang dat duurt. */
  _fold_tick(delta: number): boolean {
    this._hide_cd -= delta;
    const mb = this._body as MonsterBody;
    const pl = this.player;
    if (this.state === State.SCRIPTED && (this.hiding || this.unfolding)) {
      // een scène neemt het over
      this.hiding = false;
      this.unfolding = false;
      mb.counting = false;
      mb.set_unfold(1.0);
    }
    if (this.hiding) {
      this.velocity.set(0, 0, 0);
      mb.agitated = 0.0;
      mb.animate(delta, 0.0);
      const done = this._voice?.count_tick(delta) ?? false;
      if (this.state !== State.PATROL) {
        // een wekker, een kast of een geluid: het spel is uit
        this.unfold_now();
        return true;
      }
      if (pl && this.ignore_player <= 0.0 && !pl.hidden_in) {
        const d = this.position.distanceTo(gp(pl));
        const lit = d < HIDE_LIT_RANGE && this._lit_by_flashlight(d) && this._free_line(this._up(1.1));
        this._lit_t = lit ? this._lit_t + delta : Math.max(0.0, this._lit_t - delta * 0.5);
        if (this._lit_t > HIDE_LIT || (d < HIDE_NEAR && this._free_line(this._up(1.1)))) {
          this.state = State.CHASE;
          this.chase_time = 0.0;
          this.awareness = 1.5;
          this.last_seen.copy(gp(pl));
          this.unfold_now();
          return true;
        }
      }
      if (done) {
        this._voice?.say("nablijver_gezien", 2.0, 40.0, true);
        this.unfold_now();
      }
      return true;
    }
    if (this.unfolding) {
      this.velocity.set(0, 0, 0);
      this._agitated = 0.0;
      mb.animate(delta, 0.0);
      if (this.state === State.CHASE && pl) {
        // draait zich langzaam naar je toe terwijl het langer wordt
        const to = gp(pl).clone().sub(this.position);
        this.rotation.y = lerp_angle(this.rotation.y, Math.atan2(-to.x, -to.z), clampf(delta * 1.6, 0.0, 1.0));
        this.last_seen.copy(gp(pl));
      }
      if (mb.unfold >= 1.0) {
        this.unfolding = false;
        if (this.state === State.CHASE) this._voice?.scream();
        else if (this.state === State.PATROL && this._unfold_seen && pl) {
          // het heeft uitgeteld waar je bij stond: nu komt het zoeken
          this._voice?.say("nablijver_ikkom", 3.0, 40.0);
          this.state = State.INVESTIGATE;
          this.go_to(gp(pl).clone());
        }
        this._wait = 0.4;
      }
      return true;
    }
    return this._stare_tick(delta);
  }

  /** Aan het eind van een lange gang: het staat daar alleen maar. Kijk je weg, dan is het weg. */
  _stare_tick(delta: number): boolean {
    this._stare_cd -= delta;
    const pl = this.player;
    if (this._stare_t <= 0.0) {
      if (this._stare_cd > 0.0 || this.state !== State.PATROL || this.ignore_player > 0.0 || !pl || pl.hidden_in || this._climbing) return false;
      const d = this.position.distanceTo(gp(pl));
      if (d < 15.0 || d > 34.0 || !this._player_sees(this._up(1.9), 0.75)) return false;
      this._stare_cd = randf_range(80.0, 140.0);
      this._stare_t = randf_range(4.0, 7.0);
    }
    this._stare_t -= delta;
    if (this.state !== State.PATROL) {
      this._stare_t = 0.0;
      return false;
    }
    this.velocity.set(0, 0, 0);
    const to = gp(pl).clone().sub(this.position);
    this.rotation.y = lerp_angle(this.rotation.y, Math.atan2(-to.x, -to.z), clampf(delta * 5.0, 0.0, 1.0));
    this._body.agitated = 0.0;
    this._body.animate(delta, 0.0);
    if (this._voice) {
      this._voice.may_mimic = false;
      this._voice.update_voice(delta, 0.0, false);
    }
    if (to.length() < 12.0) {
      // je loopt ernaartoe: dan is het gewoon het monster
      this._stare_t = 0.0;
      return false;
    }
    if (!this._player_sees(this._up(1.4), 0.45)) {
      this._stare_t = 0.0;
      const p: THREE.Vector3 | null = this._director()?.far_point(this, 18.0) ?? null;
      if (p && !this._player_sees(p.clone().addScaledVector(UP, 1.4), 0.2)) {
        this.position.copy(p).addScaledVector(UP, 0.05);
        this._prev_pos.copy(this.position);
        this._last_pos.copy(this.position);
        this._has_target = false;
        this._wait = 2.0;
      }
    }
    return true;
  }

  /** Valt de bundel van de zaklamp op het monster (binnen bereik en binnen de lichtkegel)? */
  _lit_by_flashlight(dist: number): boolean {
    const pl = this.player;
    if (!pl.light_visible?.()) return false;
    const fl = pl.flashlight;
    if (!fl || dist > fl.spot_range * 0.9) return false;
    // Godot: fl.global_position en -fl.global_transform.basis.z (hier: de lamp wijst naar zijn target)
    const l: THREE.SpotLight = fl.light;
    l.updateWorldMatrix(true, false);
    l.target.updateWorldMatrix(true, false);
    const from = new THREE.Vector3().setFromMatrixPosition(l.matrixWorld);
    const fwd = new THREE.Vector3().setFromMatrixPosition(l.target.matrixWorld).sub(from).normalize();
    const to_me = this.position.clone().addScaledVector(UP, 1.4).sub(from);
    return fwd.dot(to_me.normalize()) > Math.cos(deg_to_rad(fl.spot_angle * 0.8));
  }

  /** Kijkt het monster nu van p af? */
  facing_away(p: THREE.Vector3): boolean {
    const to = p.clone().sub(this.position);
    to.y = 0.0;
    return this.global_transform.basis.z.negate().dot(to.normalize()) < 0.2;
  }

  /** Ligt p aan de andere kant van de deur dan het monster? */
  _behind_door(d: any, p: THREE.Vector3): boolean {
    const m: THREE.Matrix4 = d.global_transform;
    const n = new THREE.Vector3().setFromMatrixColumn(m, 2).normalize();
    const dp = gp(d);
    const me = _w.subVectors(this.position, dp).dot(n);
    const it = _w.subVectors(p, dp).dot(n);
    return Math.sign(me) !== Math.sign(it) || Math.abs(it) < 0.3;
  }

  /**
   * Wil het monster nu door een dichte deur heen? Alleen als het jaagt, je net kwijt is of
   * geluid uit een kast hoorde.
   */
  wants_in(): boolean {
    return this.state === State.CHASE || this._hunt_t > 0.0 || this._closet_target != null;
  }

  /**
   * Langs de kast lopen waar de speler in zit (de regie kiest de plek): het weet niet dat je
   * er bent, het snuift wat rond en loopt weer verder.
   */
  visit(p: THREE.Vector3): void {
    if (this.state !== State.PATROL || this.seated) return;
    this._visiting = true;
    this.state = State.INVESTIGATE;
    this._wait = 0.0;
    this.go_to(p);
  }

  /** Voor een dichte deur staan luisteren, dan een andere kant op. */
  _listen_tick(delta: number): void {
    const d = this._listen_door;
    if (!is_valid(d) || d.is_open || this.state === State.CHASE || this.state === State.SCRIPTED) {
      this._listen_door = null;
      return;
    }
    this.velocity.x = 0.0;
    this.velocity.z = 0.0;
    this._has_target = false;
    const to = gp(d).sub(this.position);
    to.y = 0.0;
    if (to.length() > 0.1) this.rotation.y = lerp_angle(this.rotation.y, Math.atan2(-to.x, -to.z), clampf(4.0 * delta, 0.0, 1.0));
    this._listen_t -= delta;
    if (this._listen_t <= 0.0) {
      this._listen_door = null;
      this.state = State.PATROL;
      this._leave_here();
      this._wait = 0.5;
    }
  }

  _catch(): void {
    this._catch_cd = 6.0;
    let p = this.punishment;
    if (this.gives_bril && !this.player_owns_bril()) p = "bril";
    else if (this.bril && !this.player_has_bril()) p = "kill";
    Events.caught.emit(this.display_name, p);
    if (p !== "kill" && p !== "catch") {
      // straf gegeven: weglopen en de speler minstens 20 seconden met rust laten
      this.walk_away(randf_range(22.0, 30.0));
    }
  }

  player_owns_bril(): boolean {
    return !!G.look && !!G.look.bril_owned;
  }

  player_has_bril(): boolean {
    return !!G.look && !!G.look.bril;
  }

  // ---------------------------------------------------------------- lichaam

  _animate(delta: number, speed: number): void {
    if (speed > 0.15) {
      this._step_dist += speed * delta;
      const stride = this.giant ? 1.3 : 0.75;
      if (this._step_dist >= stride) {
        this._step_dist = 0.0;
        this._footstep();
      }
    }
    this._body.animate(delta, speed, this.giant);
  }

  _footstep(): void {
    if (this.giant && this.player) {
      // elke dreunende stap laat het beeld schudden: hoe dichterbij, hoe harder
      const pp = gp(this.player);
      const d = this.position.distanceTo(pp);
      const near = clampf(1.0 - d / (this.monster ? 18.0 : 30.0), 0.0, 1.0);
      let amount = Math.pow(near, 1.5) * (this.state === State.CHASE ? 1.1 : 0.8);
      if (Math.abs(this.position.y - pp.y) > 3.0) amount *= 0.5;
      if (amount > 0.03) this.player.shake?.(amount);
    }
    const sa = this._step_audio;
    if (this.monster) {
      sa.stream = MonsterVoice.load_wav("monster_stap_" + (Math.floor(Math.random() * 3) + 1));
      sa.pitch_scale = randf_range(0.85, 1.05);
      sa.volume_db = this.state === State.CHASE ? 4.0 : 0.0;
      // stilte: het loopt op zijn tenen
      if (this._voice && this._voice.hush > 0.0) return;
      sa.play();
      if (this._sub_audio) {
        this._sub_audio.pitch_scale = randf_range(0.9, 1.1);
        this._sub_audio.volume_db = 2.0;
        this._sub_audio.play();
      }
    } else if (this.giant) {
      sa.stream = Sfx.get_stream("giant");
      sa.pitch_scale = randf_range(0.42, 0.5);
      sa.volume_db = 6.0;
      sa.play();
      this._sub_audio!.pitch_scale = randf_range(0.9, 1.1);
      this._sub_audio!.volume_db = 8.0;
      this._sub_audio!.play();
    } else {
      sa.stream = Sfx.get_stream("step_teacher");
      sa.pitch_scale = randf_range(0.85, 1.0);
      sa.volume_db = this.state === State.CHASE ? -4.0 : -9.0;
      sa.play();
    }
  }

  _doors(): void {
    if (this._door_cd > 0.0) return;
    // alleen deuren openen als je ergens heen wilt, niet als je stilstaat
    if (!this._has_target) return;
    this._door_cd = 0.25;
    const builder = this._director()?.builder ?? G.main?.builder;
    if (!builder) return;
    for (const d of builder.doors) {
      if (!d || d.freed || typeof d.teacher_pass !== "function") continue;
      if (!d.is_open && gp(d, _v).distanceTo(this.position) < 1.4) {
        if (this.monster && !d.monster_route && !d.broken && !this._director()?.door_out(this.position, d)) {
          if (this._monster_at_door(d)) return;
          continue;
        }
        Teacher._passed_doors.set(d, { pos: gp(d), t: Teacher._now() });
        d.teacher_pass(this);
      }
    }
  }

  /**
   * Het monster staat voor een dichte deur naar een kamer. Wil het erdoor (jacht, kast), dan
   * ramt het hem open; anders blijft het even staan luisteren en gaat dan ergens anders heen.
   * Geeft false als het pad niet door deze deur gaat (het loopt er alleen langs).
   */
  _monster_at_door(d: any): boolean {
    if (!this._behind_door(d, this._target) || !this._path_through(d)) return false;
    if (this.wants_in()) {
      // eerst onthouden dat het deze deur zelf was: het gebeuk telt dan niet als spoor
      Teacher._passed_doors.set(d, { pos: gp(d), t: Teacher._now() });
      void d.monster_force(this);
      return true;
    }
    if (this._listen_door === d) return true;
    this._listen_door = d;
    this._listen_t = randf_range(2.5, 4.5);
    this._visiting = false;
    this._has_target = false;
    this._voice?.sniff();
    return true;
  }

  /**
   * Gaat de rest van het pad echt door deze deuropening? Alleen kijken aan welke kant het doel
   * ligt is te weinig: in een gang bleef het monster dan bij elke lokaaldeur staan waar het
   * langsliep, en bij de deur waar het net zelf uit kwam.
   */
  _path_through(d: any): boolean {
    return path_crosses([this.position, ...this._agent.remaining_path()], d);
  }

  /**
   * Godot: opstappen op een trede (test_move omhoog en vooruit). Hier doet move_and_slide dat
   * met de straal omlaag vanaf kniehoogte; niets extra nodig.
   */
  _step_up(_delta: number): void {}

  /** Vastgelopen: na een paar seconden zonder voortgang een nieuw doel kiezen. */
  _unstick(delta: number): void {
    if (!this._has_target) {
      this._stuck_t = 0.0;
      this._last_pos.copy(this.position);
      return;
    }
    this._stuck_t += delta;
    if (this._stuck_t > 3.0) {
      if (this.position.distanceTo(this._last_pos) < 0.5 && this.state !== State.SCRIPTED) {
        this._stuck_n += 1;
        if (this.monster && this._stuck_n >= 2) {
          // klem tussen de meubels: een ander doel kiezen helpt dan niet, eroverheen klimmen wel
          this._stuck_n = 0;
          this._climb_back = this._agent.get_next_path_position().clone();
          this._back_t = 4.0;
        }
        this._has_target = false;
        if (this.state === State.CHASE) this.state = State.INVESTIGATE;
      } else this._stuck_n = 0;
      this._stuck_t = 0.0;
      this._last_pos.copy(this.position);
    }
  }

  // ---------------------------------------------------------------- zichtbaarheid (alleen web)

  /**
   * Elk beeld: niet tekenen wat buiten beeld of achter een muur staat (een paar stralen per
   * seconde), en de botten alleen bijwerken als de docent te zien is of dichtbij staat.
   */
  _visibility(dt: number): void {
    const cam = G.camera;
    if (!cam) return;
    if (_frustumAt !== G.realTime) {
      _frustumAt = G.realTime;
      cam.updateMatrixWorld();
      _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_pm);
    }
    const cp = _v.setFromMatrixPosition(cam.matrixWorld);
    const h = this.monster ? 2.4 : 1.9;
    _sphere.center.copy(this.position).addScaledVector(UP, h * 0.5);
    _sphere.radius = this.monster ? 2.2 : 1.3;
    const d = cp.distanceTo(_sphere.center);
    let vis = d < 90 && _frustum.intersectsSphere(_sphere);
    if (vis && d > 4) {
      this._vis_t -= dt;
      if (this._vis_t <= 0) {
        this._vis_t = 0.12 + Math.random() * 0.06;
        // zichtbaar als de kruin, de borst of de voeten vrij te zien zijn
        this._occluded = true;
        for (const y of [h * 0.95, h * 0.55, 0.25]) {
          _w.copy(this.position).addScaledVector(UP, y);
          if (!G.physics.raycast(cp, _w, 1)) {
            this._occluded = false;
            break;
          }
        }
      }
      vis = !this._occluded;
    }
    this.visible = vis;
    if (this._body && "pose_visible" in this._body) this._body.pose_visible = vis || d < 10;
    this._interpolate();
  }

  /**
   * Soepel beeld als het scherm vaker ververst dan de fysica (60 keer per seconde): het lijf
   * tekenen tussen de vorige en de huidige stap in. Alleen het lijf schuift; de docent zelf (en
   * alles wat de regie met hem doet) blijft op de echte plek.
   */
  _interpolate(): void {
    const b = this._body as THREE.Object3D | undefined;
    if (!b) return;
    const k = 1 - G.physics_alpha;
    const jump = this._prev_pos.distanceToSquared(this.position) > 1.0;
    if (!this._physics_on || this.seated || jump || k <= 0) {
      b.position.set(0, 0, 0);
      b.rotation.y = 0;
      return;
    }
    // verschil naar de assen van de docent (die alleen om y draait tijdens het lopen)
    _w.subVectors(this._prev_pos, this.position).multiplyScalar(k);
    const yaw = this.rotation.y;
    const c = Math.cos(-yaw), s = Math.sin(-yaw);
    b.position.set(_w.x * c + _w.z * s, _w.y, -_w.x * s + _w.z * c);
    let dy = this._prev_yaw - yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    b.rotation.y = dy * k;
  }
}
