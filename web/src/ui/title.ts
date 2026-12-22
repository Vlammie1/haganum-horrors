import * as THREE from "three";
import { G, Signal, deg_to_rad, randf_range } from "../engine/core";
import { AudioStreamPlayer } from "../engine/audio";
import type { InputEvent } from "../game/input";
import { Sfx } from "../game/sfx";
import { MenuList } from "./menu_list";
import { UiKit, sine_in_out, tween, ui_styles } from "./ui_kit";
import { QUALITY_ORDER } from "../render/quality";
import { Loader } from "./loader";

/* eslint-disable @typescript-eslint/no-explicit-any */

const BASE_H = 720;
/** Camerabaan: van A naar B en terug, heel langzaam, met een lichte handbeweging.
 *  Vanaf het plein schuin langs de lange gevel met de lokalen, verlichte ramen rechts in beeld. */
const CAM_A = new THREE.Vector3(36.0, 1.67, 4.0);
const CAM_B = new THREE.Vector3(34.4, 1.8, 5.3);
const YAW_A = 205.0;
const YAW_B = 199.0;
const PITCH = 15.0;
const CAM_PERIOD = 52.0;

/**
 * scripts/ui/title.gd. Startscherm "Haganum's Horrors". Achter de titel draait het spel zelf: een
 * camera glijdt langzaam langs de school bij nacht, met de enge nabewerking erover. De rest van de
 * wereld staat stil (G.paused) tot je op Spelen drukt.
 * Menu: Spelen, Gebouw verkennen, Instellingen, Besturing (op de website geen Afsluiten).
 */
export class TitleScreen {
  /** mode "play" (het spel) of "explore" (het gebouw zonder docenten of monster). */
  play_pressed = new Signal<[string]>();

  main: any;
  camera: THREE.PerspectiveCamera | null = null;
  /** Alleen voor screenshots: meteen alles in beeld, zonder infaden. */
  instant = false;
  prefs: Record<string, any> = {};

  el: HTMLDivElement;
  private _stage!: HTMLDivElement;
  private _title_big!: HTMLDivElement;
  private _title_ghosts: HTMLDivElement[] = [];
  private _title_small!: HTMLDivElement;
  private _subline!: HTMLDivElement;
  private _menu!: MenuList;
  _page = "main";
  private _page_box!: HTMLDivElement;
  private _controls_box!: HTMLDivElement;
  private _hint!: HTMLDivElement;
  private _black!: HTMLDivElement;
  private _music: AudioStreamPlayer;
  private _t = 0.0;
  private _glitch_in = 4.0;
  private _glitch_left = 0.0;
  private _leaving = false;
  private _proc = { always: true, process: (dt: number) => this._process(dt) };
  private _onResize = () => this._fit();

  setup(p_main: any): void {
    this.main = p_main;
    this.prefs = UiKit.load_prefs();
  }

  constructor() {
    ui_styles();
    this.el = document.createElement("div");
    this.el.className = "hh-layer";
    this.el.style.zIndex = "20";
    this._music = new AudioStreamPlayer(null, -14.0);
  }

  /** Godot: _ready (na setup en add_child) */
  _ready(): void {
    // in VR geen glijdende camera (daar word je zeeziek van)
    if (G.vr == null) {
      this.camera = new THREE.PerspectiveCamera(68.0, innerWidth / innerHeight, 0.05, 300);
      G.scene.add(this.camera);
      this._place_camera(0.0);
    }
    this._build();
    document.body.appendChild(this.el);
    this._music.stream = Sfx.get_stream("muziek_rust");
    this._music.volume_db = -14.0;
    this._music.play();
    addEventListener("resize", this._onResize);
    this._fit();
    G.add(this._proc);
    if (this.instant) this._black.style.opacity = "0";
    else if (Loader.active) this._after_loader();
    else this._intro();
  }

  // ---------------------------------------------------------------- opbouw

  private _build(): void {
    const root = this.el;
    // leesbaarheid: links een donkere waas over het beeld, rechts blijft de school zichtbaar
    const scrim = document.createElement("div");
    scrim.className = "hh-layer";
    scrim.style.background = `linear-gradient(to right, ${UiKit.night(0.86)} 0%, ${UiKit.night(0.5)} 42%, ${UiKit.night(0.0)} 100%)`;
    root.appendChild(scrim);

    this._stage = document.createElement("div");
    this._stage.className = "hh-stage";
    root.appendChild(this._stage);

    const left = 96.0;
    const at = (el: HTMLElement, x: number, y: number) => {
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    };
    this._title_small = UiKit.label("Haganum's", UiKit.title_font(), 64, UiKit.INK);
    at(this._title_small, left + 6, 92);
    this._stage.appendChild(this._title_small);
    // twee spookkopieën achter de grote titel voor een korte storing (rood en blauwgroen)
    for (const c of [[0.85, 0.12, 0.1], [0.2, 0.85, 0.75]]) {
      const ghost = UiKit.label("Horrors", UiKit.title_font(), 172, `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`);
      ghost.style.opacity = "0";
      at(ghost, left - 4, 136);
      this._stage.appendChild(ghost);
      this._title_ghosts.push(ghost);
    }
    this._title_big = UiKit.label("Horrors", UiKit.title_font(), 172, UiKit.INK);
    at(this._title_big, left - 4, 136);
    this._stage.appendChild(this._title_big);

    this._subline = UiKit.label("Nablijven duurt langer dan je denkt.", UiKit.type_font(), 20, UiKit.INK_DIM);
    at(this._subline, left + 8, 352);
    this._stage.appendChild(this._subline);

    this._page_box = document.createElement("div");
    Object.assign(this._page_box.style, { position: "absolute", width: "620px", height: "280px" });
    at(this._page_box, left - 14, 420);
    this._stage.appendChild(this._page_box);

    this._menu = new MenuList();
    this._page_box.appendChild(this._menu.el);
    this._menu.chosen.connect((id) => this._on_chosen(id));
    this._menu.changed.connect((id, v) => this._on_changed(id, v));

    this._controls_box = document.createElement("div");
    this._controls_box.style.display = "none";
    this._page_box.appendChild(this._controls_box);
    const grid = UiKit.controls_grid();
    at(grid, 22, 0);
    this._controls_box.appendChild(grid);

    this._hint = UiKit.label("", UiKit.type_font(), 15, UiKit.INK_FAINT);
    at(this._hint, left + 8, 676);
    this._stage.appendChild(this._hint);

    this._black = document.createElement("div");
    this._black.className = "hh-layer";
    this._black.style.background = "#000";
    root.appendChild(this._black);

    this._show_page("main");
  }

  private _fit(): void {
    const s = innerHeight / BASE_H;
    this._stage.style.transform = `scale(${s})`;
    if (this.camera) {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
    }
  }

  private _intro(): void {
    const fade = (el: HTMLElement, delay: number, dur: number) => {
      el.style.opacity = "0";
      void el.offsetWidth;
      el.style.transition = `opacity ${dur}s linear ${delay}s`;
      el.style.opacity = "1";
    };
    this._black.style.opacity = "1";
    void this._black.offsetWidth;
    this._black.style.transition = "opacity 2.4s ease-in-out";
    this._black.style.opacity = "0";
    fade(this._title_small, 0.9, 1.2);
    fade(this._title_big, 0.9, 1.6);
    fade(this._subline, 2.5, 0.8);
    fade(this._page_box, 3.3, 0.6);
    fade(this._hint, 3.3, 0.6);
  }

  /**
   * Na het laadscherm: de titel staat er al (op precies dezelfde plek), geen zwart. De ondertitel
   * neemt de plek van de laadstap over en het menu komt waar de TL-buis tot een streepje kromp.
   */
  private _after_loader(): void {
    const fade = (el: HTMLElement, delay: number, dur: number) => {
      el.style.opacity = "0";
      void el.offsetWidth;
      el.style.transition = `opacity ${dur}s ease-out ${delay}s`;
      el.style.opacity = "1";
    };
    this._black.style.opacity = "0";
    fade(this._subline, 0.25, 0.6);
    fade(this._page_box, 0.5, 0.35);
    fade(this._hint, 0.6, 0.5);
  }

  // ---------------------------------------------------------------- pagina's

  _show_page(page: string): void {
    this._page = page;
    this._controls_box.style.display = page === "controls" ? "" : "none";
    switch (page) {
      case "main":
        this._menu.selected = 0;
        // op de website geen Afsluiten (een tabblad sluit je zelf)
        this._menu.set_items([
          { id: "play", text: "Spelen" },
          { id: "explore", text: "Gebouw verkennen" },
          { id: "settings", text: "Instellingen" },
          { id: "controls", text: "Besturing" },
        ]);
        this._hint.textContent = "Pijltjes   kiezen          Enter   bevestigen";
        if (G.vr?.active) this._hint.textContent = "Wijzen en trekker   kiezen          Stick   bladeren";
        break;
      case "settings":
        if (G.vr?.active) {
          this._show_vr_settings();
          break;
        }
        this._menu.selected = 0;
        this._menu.set_items([
          { id: "mouse", text: "Muisgevoeligheid", kind: "slider", value: TitleScreen._sens_to_slider(Number(this.prefs.mouse_sensitivity ?? this.main.settings.mouse_sensitivity ?? 0.0025)) },
          { id: "style", text: "Stijl", kind: "choice", options: ["Eng", "Realistisch"], index: String(this.prefs.style ?? this.main.settings.web_style ?? this.main.settings.style ?? "eng") === "realistisch" ? 1 : 0 },
          { id: "quality", text: "Kwaliteit", kind: "choice", options: QUALITY_ORDER.map((q) => q.charAt(0).toUpperCase() + q.slice(1)), index: Math.max(0, QUALITY_ORDER.indexOf(String(G.quality?.name))) },
          { id: "volume", text: "Volume", kind: "slider", value: Number(this.prefs.volume ?? 0.8) },
          { id: "back", text: "Terug" },
        ]);
        this._hint.textContent = "Links en rechts   aanpassen          Esc   terug";
        break;
      case "controls":
        this._menu.selected = 0;
        this._menu.set_items([{ id: "back", text: "Terug" }]);
        this._menu.set_position(0, 196);
        this._hint.textContent = G.vr?.active ? "B   terug" : "Esc   terug";
        break;
    }
    if (page !== "controls") this._menu.set_position(0, 0);
    // de lange VR-instellingen passen alleen zonder de grote titel erboven
    const tall = !!G.vr?.active && page === "settings";
    for (const n of [this._title_small, this._title_big, this._subline, ...this._title_ghosts]) n.style.visibility = tall ? "hidden" : "";
    this._page_box.style.top = `${tall ? 70 : 420}px`;
    this._page_box.style.height = tall ? "600px" : "280px";
  }

  /** Instellingen in VR: comfort, handen, stijl, beeld. De muis doet in VR niet mee; de stijl is een
   *  eigen keuze (vr_style), want de enge stijl ziet er in de bril anders uit. */
  private _show_vr_settings(): void {
    const vr = G.vr;
    const it = (id: string, text: string, options: string[]) => ({ id, text, kind: "choice" as const, options, index: vr.pref(this.prefs, id) });
    this._menu.selected = 0;
    this._menu.set_items([
      it("vr_turn", "Draaien", ["Stap 30°", "Stap 45°", "Vloeiend"]),
      it("vr_vignette", "Comfortrand", ["Uit", "Licht", "Sterk"]),
      it("vr_posture", "Houding", ["Staand", "Zittend"]),
      it("vr_move", "Lopen naar", ["Kijkrichting", "Hand"]),
      it("vr_hand", "Hoofdhand", ["Rechts", "Links"]),
      it("vr_style", "Stijl", ["Eng", "Realistisch"]),
      it("vr_quality", "Beeld", ["Laag", "Middel", "Hoog", "Ultra"]),
      it("vr_rate", "Verversing", ["72 Hz", "90 Hz", "120 Hz"]),
      { id: "volume", text: "Volume", kind: "slider", value: Number(this.prefs.volume ?? 0.8) },
      { id: "vr_height", text: "Lengte meten (sta of zit zoals je speelt)" },
      { id: "back", text: "Terug" },
    ]);
    this._hint.textContent = "Stick links en rechts   aanpassen          B   terug";
  }

  private _on_chosen(id: string): void {
    switch (id) {
      case "play":
        void this._start("play");
        break;
      case "explore":
        void this._start("explore");
        break;
      case "settings":
        this._show_page("settings");
        break;
      case "controls":
        this._show_page("controls");
        break;
      case "vr_height":
        if (this.main.vr_rig != null) {
          this.main.vr_rig.calibrate();
          this._hint.textContent = "Lengte gemeten.";
        }
        break;
      case "back": {
        const from = this._page;
        UiKit.save_prefs(this.prefs);
        this._show_page("main");
        const want = from === "settings" ? "settings" : "controls";
        for (let k = 0; k < this._menu.items.length; k++) if (this._menu.items[k].id === want) this._menu.selected = k;
        this._menu._refresh(true);
        break;
      }
    }
  }

  private _on_changed(id: string, value: number): void {
    switch (id) {
      case "mouse":
        this.prefs.mouse_sensitivity = TitleScreen._slider_to_sens(value);
        break;
      case "style":
        this.prefs.style = value === 1 ? "realistisch" : "eng";
        break;
      case "quality":
        // bewaart zichzelf (src/render/apply_quality.ts); het menu wacht tot de shaders klaar zijn
        this.prefs.quality = QUALITY_ORDER[value];
        this._menu.active = false;
        this._hint.textContent = "Beeld aanpassen…";
        void Promise.resolve(this.main.set_quality?.(QUALITY_ORDER[value])).finally(() => {
          this._menu.active = true;
          this._menu._refresh();
          this._hint.textContent = "Links en rechts   aanpassen          Esc   terug";
        });
        break;
      case "volume":
        this.prefs.volume = value;
        UiKit.apply_volume(value);
        break;
      default:
        if (id.startsWith("vr_")) this.prefs[id] = Math.round(value);
    }
    if (typeof this.main.apply_prefs === "function") this.main.apply_prefs(this.prefs);
  }

  static _sens_to_slider(s: number): number {
    return Math.min(1, Math.max(0, (s - 0.0008) / 0.0052));
  }

  static _slider_to_sens(v: number): number {
    return 0.0008 + v * 0.0052;
  }

  /** Godot: _unhandled_input (eerst het menu, dan Esc voor terug) */
  input(event: InputEvent): void {
    if (this._leaving) return;
    if (this._menu.input(event)) return;
    if (event.type === "key" && event.pressed && event.code === "Escape" && this._page !== "main") this._on_chosen("back");
  }

  private async _start(mode: string): Promise<void> {
    if (this._leaving) return;
    this._leaving = true;
    this._menu.active = false;
    this._menu._refresh();
    UiKit.save_prefs(this.prefs);
    this._black.style.transition = "opacity .9s ease-in-out";
    this._black.style.opacity = "1";
    const db0 = this._music.volume_db;
    await tween(0.9, (t) => this._music.set_volume_db(db0 + (-60.0 - db0) * sine_in_out(t)));
    this._music.stop();
    if (this.camera) {
      G.scene.remove(this.camera);
      this.camera = null;
    }
    G.remove(this._proc);
    removeEventListener("resize", this._onResize);
    this.play_pressed.emit(mode);
    this.el.remove();
  }

  // ---------------------------------------------------------------- beweging

  private _process(delta: number): void {
    this._t += delta;
    this._place_camera(this._t);
    this._update_glitch(delta);
  }

  private _place_camera(t: number): void {
    const cam = this.camera;
    if (cam == null) return;
    const k = 0.5 - 0.5 * Math.cos((t / CAM_PERIOD) * Math.PI * 2);
    cam.position.lerpVectors(CAM_A, CAM_B, k);
    // een hand die de camera vasthoudt: traag en een beetje onrustig
    cam.position.x += Math.sin(t * 0.37) * 0.04;
    cam.position.y += Math.sin(t * 0.53 + 1.0) * 0.03;
    cam.position.z += Math.cos(t * 0.29) * 0.04;
    const yaw = deg_to_rad(YAW_A + (YAW_B - YAW_A) * k + Math.sin(t * 0.21) * 0.6);
    const pitch = deg_to_rad(PITCH + Math.sin(t * 0.17) * 0.4);
    // Godot: Basis.from_euler(Vector3(pitch, yaw, roll)) met de volgorde YXZ
    cam.rotation.set(pitch, yaw, Math.sin(t * 0.13) * 0.004, "YXZ");
    cam.updateMatrixWorld();
  }

  /** Af en toe een korte storing in de titel: hij verspringt en splitst heel even in rood en blauwgroen. */
  private _update_glitch(delta: number): void {
    if (this._glitch_left > 0.0) {
      this._glitch_left -= delta;
      const jump = randf_range(-7.0, 7.0);
      this._title_big.style.left = `${92.0 + jump}px`;
      this._title_ghosts[0].style.left = `${92.0 + jump - 5.0}px`;
      this._title_ghosts[1].style.left = `${92.0 + jump + 5.0}px`;
      for (const gl of this._title_ghosts) gl.style.opacity = String(randf_range(0.35, 0.7));
      if (this._glitch_left <= 0.0) {
        this._title_big.style.left = "92px";
        for (const gl of this._title_ghosts) {
          gl.style.opacity = "0";
          gl.style.left = "92px";
        }
      }
      return;
    }
    this._glitch_in -= delta;
    if (this._glitch_in <= 0.0) {
      this._glitch_in = randf_range(5.0, 11.0);
      this._glitch_left = randf_range(0.08, 0.16);
    }
  }
}
