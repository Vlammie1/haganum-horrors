import * as THREE from "three";
import { Events, G, randf, randf_range, shuffle } from "../engine/core";
import { AudioStreamPlayer, AudioStreamPlayer3D, Audio } from "../engine/audio";
import type { World } from "../engine/world";
import type { Visibility } from "../engine/visibility";
import type { Lamp, LampSystem } from "../render/lights";
import type { PostChain } from "../render/post";
import type { Quality } from "../render/quality";
import { Director } from "./director";
import { Input, InputEvent, MOUSE_MODE_CAPTURED, MOUSE_MODE_VISIBLE, is_action_pressed } from "./input";
import { Look } from "./look";
import { Player } from "./player";
import { Sfx } from "./sfx";
import { Door, Pickup, create_world_objects } from "./world/index";
import { Hud } from "../ui/hud";
import { PauseMenu } from "../ui/pause";
import { TitleScreen } from "../ui/title";
import { UiKit } from "../ui/ui_kit";
import { Loader } from "../ui/loader";
import { applyQuality, nextQuality } from "../render/apply_quality";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface Platform {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  post: PostChain;
  quality: Quality;
  gpu: string;
  lamps: LampSystem;
  world: World;
  vis: Visibility;
  timings: [string, number][];
  t0: number;
}

const DEFAULT_BUILDING = "res://data/building.json";
const STYLES = ["realistisch", "eng"];

/**
 * Wat in Godot BuildingBuilder is, voor zover de rest van het spel het gebruikt: de deuren,
 * lampen, kasten, sleutels en de poort (de vertalingen uit src/game/world), de verdiepingen uit
 * building.json en alle overige scriptvariabelen van de bouwer uit de export (G.extra.builder).
 */
export class BuilderView {
  [k: string]: any;
  data: any;
  errors: string[] = [];
  private _doors: any[] | null = null;
  constructor() {
    const ex = G.extra.builder || {};
    for (const k of Object.keys(ex)) if (!["doors", "lights", "gate", "hides", "pickups", "errors"].includes(k)) this[k] = ex[k];
    this.data = G.building;
  }
  /** Door-vertalingen (builder.doors) */
  get doors(): any[] {
    if (!this._doors) this._doors = ((G.extra.builder?.doors || []) as any[]).map((r) => G.ref(r)).filter((d) => d && typeof d === "object" && !(d instanceof THREE.Object3D));
    return this._doors;
  }
  /** de lampen (Godot: FlickerLight; hier Lamp uit src/render/lights.ts) */
  get lights(): Lamp[] {
    return G.lamps.lamps;
  }
  get gate(): any {
    return G.ref(G.extra.builder?.gate);
  }
  get hides(): any[] {
    return ((G.extra.builder?.hides || []) as any[]).map((r) => G.ref(r)).filter(Boolean);
  }
  get pickups(): any[] {
    return ((G.extra.builder?.pickups || []) as any[]).map((r) => G.ref(r)).filter(Boolean);
  }
  level_by_id(level_id: string): any {
    for (const level of this.data.levels || []) if (String(level.id ?? "") === level_id) return level;
    return {};
  }
  level_point(level_id: string, xz: number[], y = 0.0): THREE.Vector3 {
    for (const level of this.data.levels || []) if (String(level.id ?? "") === level_id) return new THREE.Vector3(Number(xz[0]), Number(level.elevation ?? 0) + y, Number(xz[1]));
    this.errors.push(`Onbekende verdieping: ${level_id}`);
    return new THREE.Vector3(Number(xz[0]), y, Number(xz[1]));
  }
}

/** Blijft bewaard over een herlaadbeurt (Godot: static var in main.gd). */
const session = {
  get(k: string): boolean {
    try {
      return sessionStorage.getItem("hh_" + k) === "1";
    } catch {
      return false;
    }
  },
  set(k: string, v: boolean): void {
    try {
      sessionStorage.setItem("hh_" + k, v ? "1" : "0");
    } catch {
      /* geen opslag: dan niet bewaren */
    }
  },
};

/**
 * Een aanroep naar een ander onderdeel (regie, beeld) die het spel niet mag laten vastlopen als
 * daar iets misgaat: de fout komt in de console en het spel gaat door, zoals in Godot een
 * scriptfout alleen die functie stopt.
 */
function safe(what: string, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    console.error(`FOUT in ${what}:`, e);
  }
}

const nextAnimationFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * scripts/main.gd. Start het spel: instellingen, beeldstijl, speler, HUD en het begin van het
 * verhaal. De school zelf komt kant-en-klaar uit world.pack (src/main.ts laadt hem).
 *
 * URL-parameters in plaats van de opties op de commandoregel:
 *   ?nointro              meteen spelen, zonder verhaal en stroomstoring
 *   ?verkennen            het gebouw zonder docenten of monster, licht aan, alle sleutels
 *   ?style=realistisch|eng   ?time=dag|nacht   ?bril (zwart-wit)
 *   ?pos=x,y,z  ?look=yaw,pitch  ?fov=graden   ?zit (op de dichtstbijzijnde stoel)
 *   ?title                titelscherm tonen (ook als het anders niet zou komen)
 *   ?titlepage=settings|controls
 *   ?noteachers           zonder docenten en monster
 *
 * Zonder opties start het spel met het titelscherm "Haganum's Horrors".
 */
export class MainGame {
  static readonly DEFAULT_BUILDING = DEFAULT_BUILDING;
  static readonly STYLES = STYLES;

  settings: Record<string, any> = {};
  building_path = DEFAULT_BUILDING;
  building_data: Record<string, any> = {};
  builder!: BuilderView;
  building_root: THREE.Object3D;
  player!: Player;
  hud!: Hud;
  look!: Look;
  director!: Director;
  _args: URLSearchParams;
  private _drone!: AudioStreamPlayer;
  private _shadow_t = 0.0;
  /** Zoveel lampen tegelijk met schaduw (de dichtstbijzijnde); op de website 0 (lights.ts kiest zelf). */
  shadow_lights = 0;
  /** VR: hoofd, handen, schermen in de wereld (src/xr). null zonder VR. */
  vr_rig: any = null;
  _title: TitleScreen | null = null;
  _pause: PauseMenu | null = null;
  /** het spel loopt (na het titelscherm): dan pauzeert het als de muis losraakt */
  private _playing = false;
  private _hum = new Map<Lamp, AudioStreamPlayer3D>();
  private _announced = new Set<any>();
  private _camPos = new THREE.Vector3();

  /** Opnieuw beginnen met R slaat het titelscherm over. */
  static get skip_title(): boolean {
    return session.get("skip_title");
  }
  static set skip_title(v: boolean) {
    session.set("skip_title", v);
  }
  /** Verkennen: gekozen op het titelscherm (of ?verkennen); blijft gelden bij R. */
  static get explore_mode(): boolean {
    return session.get("explore_mode");
  }
  static set explore_mode(v: boolean) {
    session.set("explore_mode", v);
  }

  constructor(private p: Platform) {
    this._args = G.args;
    this.building_root = G.scene;
  }

  /** Godot: _ready tot aan het titelscherm of het spel (dat doet loaded, als het laadscherm weg is). */
  async ready(): Promise<void> {
    const t0 = performance.now();
    if (this._args.has("verkennen")) MainGame.explore_mode = true;
    // alleen R bewaart verkennen; een gewone start begint gewoon
    else if (!MainGame.skip_title) MainGame.explore_mode = false;
    this._setup_input();
    this.settings = G.settings;
    this._setup_audio();
    this.look = new Look();
    G.look = this.look;
    this.look.setup(this.settings);
    this._build_world();
    this._spawn_player();
    this.hud = new Hud();
    G.hud = this.hud;
    this.hud.bind_player(this.player);
    const look = this.look as any;
    look.player = this.player;
    look.hud = this.hud;
    // instellingen van de speler (titelscherm) gaan voor data/settings.json, URL-opties weer voor die
    const prefs = UiKit.load_prefs();
    if ("mouse_sensitivity" in prefs) this.player.mouse_sensitivity = Number(prefs.mouse_sensitivity);
    if ("volume" in prefs) UiKit.apply_volume(Number(prefs.volume));
    const st = String(this._args.get("style") ?? prefs.style ?? this.settings.web_style ?? this.settings.style ?? "eng");
    look.style = ({ psx: "eng", clean: "realistisch" } as Record<string, string>)[st] ?? st;
    look.time = String(this._args.get("time") ?? this.settings.time ?? "nacht");
    look.bril = this._args.has("bril");
    look.bril_owned = look.bril;
    safe("look.apply", () => look.apply());
    this.director = new Director();
    G.director = this.director;
    const dir = this.director as any;
    safe("director.setup", () => dir.setup(this, this.player, this.builder, this.look, this.hud));
    if (!this._args.has("noteachers")) {
      safe("director.bake_navigation", () => dir.bake_navigation(this.building_root));
      // komt het verhaal, dan verschijnt het monster pas na de stroomstoring
      safe("director.spawn_teachers", () => dir.spawn_teachers(!this._intro_planned()));
    }
    Events.blackout.connect(() => G.lamps.blackout());
    G.lamps.onPop = (pos, db = -6.0, pitch = randf_range(0.8, 1.2), max_d = 30.0) => Sfx.play_at(null, "pop", pos, db, pitch, max_d);
    // een lamp die even aanspringt, bromt meteen (Godot: _hum.play in FlickerLight.flare)
    G.lamps.onHum = (l, on, db) => {
      if (on) this._hum_start(l, db);
      else this._hum_stop(l);
    };
    G.add({ process: (dt) => this._process(dt) });
    this.p.timings.push(["spel", performance.now() - t0]);
  }

  /** Het laadscherm is weg: titelscherm of meteen spelen. */
  loaded(): void {
    // het laadscherm gaat over in het titelscherm (src/ui/loader.ts), of faadt uit naar het spel
    if (this._title_wanted()) {
      this._show_title();
      void Loader.reveal(true);
      return;
    }
    void Loader.reveal(false);
    MainGame.skip_title = false;
    this._begin_play();
  }

  /** Het titelscherm verschijnt bij een gewone start, niet na R of met ?nointro of ?verkennen. */
  private _title_wanted(): boolean {
    if (this._args.has("title")) return true;
    if (MainGame.skip_title || this._args.has("nointro") || this._args.has("verkennen")) return false;
    return this.building_path === DEFAULT_BUILDING;
  }

  /** Titelscherm: de wereld staat stil, een eigen camera glijdt langs de school. */
  private _show_title(): void {
    this.hud.visible = false;
    this.player.frozen = true;
    G.paused = true;
    Input.mouse_mode = MOUSE_MODE_VISIBLE;
    this._title = new TitleScreen();
    this._title.setup(this);
    this._add_ui(this._title);
    this._title.play_pressed.connect((mode) => this._on_title_play(mode));
    const page = this._args.get("titlepage");
    if (page) this._title._show_page(page);
  }

  /** Titelscherm en pauzemenu: gewoon over het beeld, of in VR op een scherm in de ruimte. */
  private _add_ui(n: any): void {
    if (this.vr_rig != null && typeof this.vr_rig.adopt_menu === "function") this.vr_rig.adopt_menu(n);
    n._ready();
  }

  private _on_title_play(mode: string): void {
    this._title = null;
    MainGame.explore_mode = mode === "explore";
    G.paused = false;
    this.hud.visible = true;
    this.player.frozen = false;
    this._begin_play();
  }

  /** Het spel begint: muis vast, achtergrondgeluid, verhaal (of meteen spelen). */
  private _begin_play(): void {
    this._playing = true;
    Input.mouse_mode = MOUSE_MODE_CAPTURED;
    if (this.vr_rig != null) this.vr_rig.calibrate?.();
    this._drone.play();
    void G.frame().then(() => this._place_master_key());
    if (this.building_path === DEFAULT_BUILDING) {
      const dir = this.director as any;
      void G.frame().then(() => {
        safe("director.spread_tools", () => dir.spread_tools());
        safe("director.spread_keys", () => dir.spread_keys());
      });
    }
    if (MainGame.explore_mode) {
      this._begin_explore();
      return;
    }
    if (this._args.has("nointro") || this.building_path !== DEFAULT_BUILDING) {
      this.hud.set_fade(0.0);
      return;
    }
    safe("director.intro", () => (this.director as any).intro());
  }

  /** Verkennen: geen docenten of monster, geen verhaal, het licht blijft aan en je hebt alle
   *  sleutels (ook de loper). De hulpmiddelen liggen er wel, zodat je ze kunt uitproberen. */
  private _begin_explore(): void {
    const dir = this.director as any;
    safe("director.clear_teachers", () => dir.clear_teachers());
    dir.explore = true;
    this.hud.set_fade(1.0);
    this.hud.fade_to(0.0);
    const keys = this.player.keys;
    for (const d of this.builder.doors) {
      if (d.key_id && d.key_id !== "" && !keys.includes(d.key_id)) keys.push(d.key_id);
      for (const k of d.keys_needed || []) if (!keys.includes(String(k))) keys.push(String(k));
    }
    if (!keys.includes(Door.MASTER_KEY)) keys.push(Door.MASTER_KEY);
    Events.say("Verkennen: geen monster. Je hebt alle sleutels. F3 vliegen.", 5.0);
  }

  /** Stijl op het scherm: "eng" of "realistisch" (pauzemenu, titelscherm, F4). Blijft bewaard. */
  set_style(style: string): void {
    const look = this.look as any;
    if (G.vr != null || look.style === style) return;
    look.style = style;
    look.apply();
    const prefs = UiKit.load_prefs();
    prefs.style = style;
    UiKit.save_prefs(prefs);
  }

  /**
   * Kwaliteit (pauzemenu, titelscherm, F7). De shaders worden meteen klaargezet; zolang dat duurt
   * staat het spel stil (G.warming) en het laatste beeld blijft staan.
   */
  async set_quality(name: string): Promise<void> {
    if (G.vr != null || G.quality?.name === name) return;
    G.warming = true;
    try {
      // eerst de melding laten tekenen, dan pas het zware werk
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await applyQuality(name);
    } finally {
      G.warming = false;
    }
  }

  /** Instellingen uit het titelscherm meteen toepassen. */
  apply_prefs(prefs: Record<string, any>): void {
    const look = this.look as any;
    if ("mouse_sensitivity" in prefs) this.player.mouse_sensitivity = Number(prefs.mouse_sensitivity);
    if ("style" in prefs && String(prefs.style) !== look.style && G.vr == null) {
      look.style = String(prefs.style);
      look.apply();
    }
    if ("volume" in prefs) UiKit.apply_volume(Number(prefs.volume));
    if (this.vr_rig != null) this.vr_rig.apply_prefs?.(prefs);
  }

  private _open_pause(): void {
    if (this._pause != null || this._title != null || (this.director as any).over) return;
    G.paused = true;
    Input.mouse_mode = MOUSE_MODE_VISIBLE;
    const pm = new PauseMenu();
    this._pause = pm;
    this._add_ui(pm);
    pm.resumed.connect(() => this._close_pause());
    pm.to_title.connect(async () => {
      // eerst zwart met een melding, dan pas herladen (dat duurt even)
      pm.queue_free();
      this._pause = null;
      this.hud.always = true;
      this.hud.set_fade(1.0);
      Events.say("Laden...", 10.0);
      await nextAnimationFrame();
      await nextAnimationFrame();
      MainGame.skip_title = false;
      MainGame.explore_mode = false;
      location.reload();
    });
  }

  private _close_pause(): void {
    if (this._pause == null) return;
    this._pause.queue_free();
    this._pause = null;
    G.paused = false;
    Input.mouse_mode = MOUSE_MODE_CAPTURED;
  }

  /** De loper (past op elke gewone deur om hem op slot te doen) ligt op een tafel in een lokaal
   *  op de 2e of 1e verdieping dat je kunt bereiken. */
  private async _place_master_key(): Promise<void> {
    const dir = this.director as any;
    if (this.building_path !== DEFAULT_BUILDING || dir == null) return;
    await G.timer(0.5);
    if (typeof dir._room_points !== "function" || typeof dir._surface_in_room !== "function") return;
    const options: any[] = [];
    const lvl = this.builder.level_by_id("tweede");
    const lvl1 = this.builder.level_by_id("eerste");
    for (const pt of dir._room_points(false) as any[]) {
      const elev = Number(pt.elev ?? 0.0);
      const on_upper = (Object.keys(lvl).length > 0 && Math.abs(elev - Number(lvl.elevation ?? -99.0)) < 0.5) || (Object.keys(lvl1).length > 0 && Math.abs(elev - Number(lvl1.elevation ?? -99.0)) < 0.5);
      if (String(pt.type ?? "") === "classroom" && on_upper) options.push(pt);
    }
    shuffle(options);
    // eerst lokalen die je over het navigatienet kunt bereiken, daarna (als dat niets oplevert) de rest
    const reachable: any[] = [];
    const rest: any[] = [];
    for (const pt of options) {
      if (typeof dir._room_reachable !== "function" || dir._room_reachable(pt.room, Number(pt.elev))) reachable.push(pt);
      else rest.push(pt);
    }
    for (const pt of [...reachable, ...rest]) {
      const spot = dir._surface_in_room(pt.room, Number(pt.elev)) as THREE.Vector3 | null;
      if (!spot || !isFinite(spot.x)) continue;
      Pickup.spawn(Door.MASTER_KEY, "Loper", spot);
      const label = typeof (Director as any).room_label === "function" ? (Director as any).room_label(pt.room) : String(pt.room?.id ?? pt.room);
      console.log("LOPER:", label, spot.clone().round());
      return;
    }
  }

  // ---------------------------------------------------------------- opbouw

  private _setup_input(): void {
    Input.init(this.p.renderer.domElement);
    Input.handler = (ev) => this._input(ev);
    // Esc laat de muis los zonder dat de pagina de toets ziet: dan het pauzemenu
    document.addEventListener("pointerlockchange", () => {
      if (!document.pointerLockElement && this._playing && this.vr_rig == null) this._open_pause();
    });
  }

  private _setup_audio(): void {
    // de bus "World" met galm maakt src/engine/audio.ts
    this._drone = new AudioStreamPlayer(Sfx.get_stream("drone"), -20.0);
  }

  private _build_world(): void {
    this.building_data = G.building;
    this.builder = new BuilderView();
    // de school staat er al (world.pack); hier de vertalingen van de objecten met spellogica
    create_world_objects();
    const pack = this.p.world.pack.json as any;
    G.physics.setSurfaces(pack.colliders?.box_surf, (pack.colliders?.tris || []).map((t: any) => t.surface));
    (this.look as any).builder = this.builder;
  }

  private _spawn_player(): void {
    const player = new Player(G.camera);
    this.player = player;
    G.player = player;
    G.scene.add(player);
    player.mouse_sensitivity = Number(this.settings.mouse_sensitivity ?? 0.0025);
    player.camera.fov = Number(this._args.get("fov") ?? this.settings.fov ?? 75.0);
    player.camera.updateProjectionMatrix();
    const spawn = this.building_data.spawn || {};
    player.global_position = this.builder.level_point(String(spawn.level ?? ""), spawn.at ?? [0, 0], 0.05);
    player.look_at_yaw_pitch(Number(spawn.yaw ?? 0.0), 0.0);
    const pos = this._args.get("pos");
    if (pos) {
      const q = pos.split(",").map(Number);
      player.global_position = new THREE.Vector3(q[0], q[1], q[2]);
    }
    const lk = this._args.get("look");
    if (lk) {
      const l = lk.split(",").map(Number);
      player.look_at_yaw_pitch(l[0], l.length > 1 ? l[1] : 0.0);
    }
    player.updateMatrixWorld(true);
  }

  /**
   * Godot: add_child(n) voor iets dat tijdens het spel ontstaat: de knoop (n.root, n.node of n
   * zelf) in de scène, _ready aanroepen, en _process/_physics_process laten lopen.
   */
  add_child(n: any): void {
    const o: THREE.Object3D | null = n instanceof THREE.Object3D ? n : (n?.root ?? n?.node ?? null);
    if (o instanceof THREE.Object3D && !o.parent) G.scene.add(o);
    if (typeof n?._ready === "function") n._ready();
    if (typeof n?._process === "function" || typeof n?._physics_process === "function") {
      G.add({
        process: typeof n._process === "function" ? (dt) => n._process(dt) : undefined,
        physics_process: typeof n._physics_process === "function" ? (dt) => n._physics_process(dt) : undefined,
      });
    }
  }

  // ---------------------------------------------------------------- verhaal

  private _process(delta: number): void {
    // brom: alleen de vier dichtstbijzijnde lampen (binnen 8 m). Schaduw kiest lights.ts zelf
    // (op de website zijn er geen lampschaduwen, net als in Godot op het web).
    this._shadow_t -= delta;
    if (this._shadow_t <= 0.0) {
      this._shadow_t = 0.4;
      this._update_hum();
    }
    for (const [l, h] of this._hum) h.set_volume_db(l._flare > 0.0 ? -20.0 : l.is_lit() ? -24.0 : -40.0);

    // melding zodra de zolderdeur kapot is (één keer)
    for (const d of this.builder.doors) {
      if (d.broken && !this._announced.has(d)) {
        this._announced.add(d);
        void G.timer(1.2).then(() => Events.say("Naar beneden. Zoek de wenteltrap.", 3.5));
      }
    }
  }

  private _near: [number, Lamp][] = [];
  private _update_hum(): void {
    const pp = this.player.position;
    const near = this._near;
    near.length = 0;
    for (const l of G.lamps.lamps) {
      if (!l.is_lit()) continue;
      const d = l.pos.distanceToSquared(pp);
      if (d < 22.0 * 22.0) near.push([d, l]);
    }
    near.sort((a, b) => a[0] - b[0]);
    const humming = new Set<Lamp>();
    for (let i = 0; i < Math.min(near.length, 4); i++) if (near[i][0] < 64.0) humming.add(near[i][1]);
    // Godot: set_hum(on): on = on and (state != "dead" or _flare > 0)
    const can_hum = (l: Lamp) => l.state !== "dead" || l._flare > 0.0;
    for (const [l] of this._hum) {
      if (!humming.has(l) || !can_hum(l)) this._hum_stop(l);
    }
    for (const l of humming) {
      if (this._hum.has(l) || !can_hum(l)) continue;
      this._hum_start(l, -24.0, randf() * 1.5);
    }
  }

  private _hum_start(l: Lamp, db: number, from = randf()): void {
    const old = this._hum.get(l);
    if (old) {
      old.set_volume_db(db);
      return;
    }
    const h = new AudioStreamPlayer3D(Sfx.get_stream("hum"), db);
    h.max_distance = 7.0;
    h.unit_size = 1.5;
    h.global_position = l.pos;
    h.play(from);
    l.hum = true;
    this._hum.set(l, h);
  }

  private _hum_stop(l: Lamp): void {
    const h = this._hum.get(l);
    if (!h) return;
    h.stop();
    l.hum = false;
    this._hum.delete(l);
  }

  /** Alle invoer: menu's eerst, dan (als het spel loopt) de speler en dan main.gd zelf. */
  private _input(ev: InputEvent): void {
    // geluid mag pas na een klik of toets
    if (ev.type !== "mouse_motion") Audio.start();
    if (this._pause) {
      this._pause.input(ev);
      return;
    }
    if (this._title) {
      this._title.input(ev);
      return;
    }
    if (G.paused) return;
    if (this.vr_rig == null || ev.type !== "mouse_motion") this.player._unhandled_input(ev);
    this._unhandled_input(ev);
  }

  private _unhandled_input(event: InputEvent): void {
    const look = this.look as any;
    if (event.type === "mouse_button" && event.pressed && Input.mouse_mode !== MOUSE_MODE_CAPTURED) {
      Input.mouse_mode = MOUSE_MODE_CAPTURED;
    } else if (is_action_pressed(event, "ui_cancel")) {
      void G.frame().then(() => this._open_pause());
    } else if (is_action_pressed(event, "debug")) {
      this.hud.set_debug(!this.hud.debug_visible);
    } else if (is_action_pressed(event, "reload_building")) {
      // het gebouw opnieuw inlezen kan alleen in Godot (de school komt hier kant-en-klaar uit world.pack)
    } else if (is_action_pressed(event, "noclip")) {
      this.player.set_noclip(!this.player.noclip);
    } else if (is_action_pressed(event, "toggle_style") && G.vr == null) {
      this.set_style(STYLES[(STYLES.indexOf(look.style) + 1) % STYLES.length]);
      Events.say(`Stijl: ${look.style === "eng" ? "Eng" : "Realistisch"}`, 1.4);
    } else if (is_action_pressed(event, "cycle_quality") && G.vr == null && !G.warming) {
      const name = nextQuality(String(G.quality?.name ?? "midden"));
      const label = name.charAt(0).toUpperCase() + name.slice(1);
      Events.say(`Kwaliteit: ${label}`, 2.0);
      void this.set_quality(name);
    } else if (is_action_pressed(event, "toggle_time")) {
      look.time = look.time === "nacht" ? "dag" : "nacht";
      look.apply();
      Events.say(look.time.charAt(0).toUpperCase() + look.time.slice(1), 1.2);
    } else if (is_action_pressed(event, "bril")) {
      if (!look.bril_owned) Events.say("Je hebt geen bril.", 1.5);
      else {
        look.bril = !look.bril;
        look.apply();
        Events.say(look.bril ? "Bril op." : "Bril af. Pas op voor Mevrouw Kraai.", 1.8);
      }
    } else if (is_action_pressed(event, "worklight")) {
      look.worklight = !look.worklight;
      look.apply();
    } else if (is_action_pressed(event, "restart")) {
      MainGame.skip_title = true;
      this._playing = false;
      location.reload();
    }
  }

  /** Loopt het verhaal (wakker worden, stroomstoring) bij deze start? */
  private _intro_planned(): boolean {
    if (this._args.has("nointro")) return false;
    return this.building_path === DEFAULT_BUILDING;
  }

  // ---------------------------------------------------------------- tekenen

  /** De camera waar nu door gekeken wordt (het titelscherm heeft een eigen camera). */
  current_camera(): THREE.Camera {
    // in VR kijk je altijd door de bril, ook op het titelscherm
    if (this.vr_rig != null) return G.camera;
    return this._title?.camera ?? G.camera;
  }

  /** Elk beeld, na G.tick: tekenen. */
  frame(dt: number): void {
    const cam = this.current_camera() as THREE.PerspectiveCamera;
    const playing = this._title == null;
    if (playing) this.player.render_begin(dt, G.physics_alpha);
    cam.updateMatrixWorld();
    this._camPos.setFromMatrixPosition(cam.matrixWorld);
    this.p.lamps.update(G.paused ? 0 : dt, this._camPos);
    // VR: geen nabewerking, three.js tekent direct naar de bril (src/xr/vr_rig.ts)
    if (this.vr_rig != null) {
      this.vr_rig.render(dt);
      if (playing) this.player.render_end();
      return;
    }
    const look = this.look as any;
    const scary = look.style !== "realistisch";
    this.p.post.setSize(innerWidth, innerHeight, Number(look.render_scale ?? 1), scary, Number(this.settings.eng_pixel_h ?? 200));
    this.p.post.render(G.scene, cam, G.realTime);
    if (playing) this.player.render_end();
  }
}
