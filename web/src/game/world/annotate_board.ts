import * as THREE from "three";
import { G, Processor, gpos } from "../../engine/core";
import type { ObjInstance } from "../../engine/world";
import { withVolume } from "../../render/materials";
import { add_to_group } from "./common";
import { BoardCanvas, Stroke, Vec2 } from "./board_canvas";

/**
 * scripts/world/annotate_board.gd. Digibord om zelf te benoemen, in de lokalen voor klassieke
 * talen: 103 Grieks (Xenophon, Anabasis 1.1.1-2) en 104 Latijn (Caesar, De Bello Gallico 1.1).
 * Het spel benoemt niets; de speler kleurt zelf in de schoolnotatie: nominativus blauw,
 * genitivus oranje, dativus geel, accusativus groen, ablativus roze, vocativus paars, plus bruin.
 * Marker = brede stift over het woord (standaardfunctie), pen = dunne streep (andere functie, na
 * een voorzetsel).
 *
 * Het bord is een canvas (BoardCanvas) als textuur op het vlak in de wereld, zodat wat je tekent
 * per pagina bewaard blijft en ook in het lokaal te zien is. Vormgeving naar het programma op
 * het echte digibord: groot wit vlak, dunne titelbalk, smalle kolom met kleuren en gereedschap links.
 *
 * Bediening: kijk naar het bord en druk E. Op een monitor verschijnt het bord dan groot in beeld
 * en teken je met de muis; Esc of E stopt. Het spel loopt door. In VR teken je met de wijsstraal
 * en de trekker; de trekker naast het bord stopt.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type ColorRow = [string, string, string];

const SIZE_M = new THREE.Vector2(1.74, 1.0);
const PX: Vec2 = [1740, 1000];

export class AnnotateBoard implements Processor {
  /**
   * Teksten per bord: titel en pagina's van één of twee zinnen.
   * Latijn: The Latin Library (Caesar, BG 1.1.1-4). Grieks: Perseus (Xenophon, Anabasis 1.1.1-2),
   * met de hoge punt (ano teleia) als middenpunt.
   */
  static readonly TEXTS: Record<string, { titel: string; paginas: string[] }> = {
    latijn: {
      titel: "Caesar, De Bello Gallico 1.1",
      paginas: [
        "Gallia est omnis divisa in partes tres, quarum unam incolunt Belgae, aliam Aquitani, tertiam qui ipsorum lingua Celtae, nostra Galli appellantur.",
        "Hi omnes lingua, institutis, legibus inter se differunt. Gallos ab Aquitanis Garumna flumen, a Belgis Matrona et Sequana dividit.",
        "Horum omnium fortissimi sunt Belgae, propterea quod a cultu atque humanitate provinciae longissime absunt, minimeque ad eos mercatores saepe commeant atque ea quae ad effeminandos animos pertinent important, proximique sunt Germanis, qui trans Rhenum incolunt, quibuscum continenter bellum gerunt.",
        "Qua de causa Helvetii quoque reliquos Gallos virtute praecedunt, quod fere cotidianis proeliis cum Germanis contendunt, cum aut suis finibus eos prohibent aut ipsi in eorum finibus bellum gerunt.",
      ],
    },
    grieks: {
      titel: "Xenophon, Anabasis 1.1.1-2",
      paginas: [
        "Δαρείου καὶ Παρυσάτιδος γίγνονται παῖδες δύο, πρεσβύτερος μὲν Ἀρταξέρξης, νεώτερος δὲ Κῦρος· ἐπεὶ δὲ ἠσθένει Δαρεῖος καὶ ὑπώπτευε τελευτὴν τοῦ βίου, ἐβούλετο τὼ παῖδε ἀμφοτέρω παρεῖναι.",
        "ὁ μὲν οὖν πρεσβύτερος παρὼν ἐτύγχανε· Κῦρον δὲ μεταπέμπεται ἀπὸ τῆς ἀρχῆς ἧς αὐτὸν σατράπην ἐποίησε, καὶ στρατηγὸν δὲ αὐτὸν ἀπέδειξε πάντων ὅσοι ἐς Καστωλοῦ πεδίον ἁθροίζονται.",
        "ἀναβαίνει οὖν ὁ Κῦρος λαβὼν Τισσαφέρνην ὡς φίλον, καὶ τῶν Ἑλλήνων ἔχων ὁπλίτας ἀνέβη τριακοσίους, ἄρχοντα δὲ αὐτῶν Ξενίαν Παρράσιον.",
      ],
    },
  };
  /** Lokaalnummer -> tekst. */
  static readonly ROOMS: Record<string, string> = { "103": "grieks", "104": "latijn" };
  /** Kleuren van de schoolnotatie (dezelfde als de Latijn-pagina): legenda, stift, pen. */
  static readonly COLORS: ColorRow[] = [
    ["nom", "#8DD0F2", "#1C8CC9"],
    ["gen", "#FFB877", "#E5761A"],
    ["dat", "#FFE766", "#C79C00"],
    ["acc", "#8FDFA6", "#1E9A52"],
    ["abl", "#FFA9C4", "#E2447D"],
    ["voc", "#D2B3F7", "#8750D4"],
    ["overig", "#DDBE9A", "#8A5A2E"],
  ];
  static readonly MARKER = 0;
  static readonly PEN = 1;
  /** Beeldvlak van het scherm in meters en in pixels (zelfde verhouding). */
  static readonly SIZE_M = SIZE_M;
  static readonly PX = PX;

  text_id = "latijn";
  page = 0;
  /** Per pagina een lijst lijnen: {tool: MARKER of PEN, col: index in COLORS, pts}. */
  strokes: Stroke[][] = [];
  tool = AnnotateBoard.MARKER;
  color = 0;
  active = false;
  canvas: BoardCanvas;
  tex: THREE.CanvasTexture;
  _player: any = null;
  _overlay: HTMLDivElement | null = null;
  _shown: HTMLElement | null = null;
  _vr_down = true;
  _start_pos = new THREE.Vector3();
  private stop_proc: (() => void) | null = null;
  private dirty = false;
  private onKey = (e: KeyboardEvent) => this._input(e);

  /** Welke tekst hoort bij dit lokaal ("" = geen benoembord). */
  static text_for(room: Record<string, unknown>): string {
    return AnnotateBoard.ROOMS[String(room.number ?? "")] ?? "";
  }

  page_count(): number {
    return AnnotateBoard.TEXTS[this.text_id].paginas.length;
  }

  page_text(): string {
    return AnnotateBoard.TEXTS[this.text_id].paginas[this.page];
  }

  title(): string {
    return AnnotateBoard.TEXTS[this.text_id].titel;
  }

  constructor(public inst: ObjInstance) {
    this.text_id = String(inst.vars.text_id ?? "latijn");
    if (!AnnotateBoard.TEXTS[this.text_id]) this.text_id = "latijn";
    for (let i = 0; i < this.page_count(); i++) this.strokes.push([]);
    this.canvas = new BoardCanvas(PX[0], PX[1], AnnotateBoard.COLORS.length);
    this.canvas.board = this;
    this.tex = new THREE.CanvasTexture(this.canvas.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    // de UV's van het vlak uit de export volgen Godot (v naar beneden)
    this.tex.flipY = false;
    this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    // het scherm uit de export krijgt het canvas als textuur: onbelicht, iets onder vol wit
    // zodat het niet overstraalt
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, color: new THREE.Color().setRGB(0.86, 0.87, 0.88, THREE.SRGBColorSpace) });
    withVolume(mat, "board");
    let replaced = false;
    inst.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.parent && inst.nodes.includes(o.parent) && o.parent !== inst.root) {
        (o as THREE.Mesh).material = mat;
        (o as THREE.Mesh).castShadow = false;
        replaced = true;
      }
    });
    if (!replaced) {
      this.tex.flipY = true;
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(SIZE_M.x, SIZE_M.y), mat);
      inst.root.add(quad);
    }
    add_to_group(this, "benoemborden");
    this.canvas._draw();
    this.tex.needsUpdate = true;
    if (G.args.has("bordproef")) void this._demo();
    if (G.args.has("bordscherm")) void this._open_for_shot();
  }

  /** Godot: global_position */
  get global_position(): THREE.Vector3 {
    return gpos(this.inst.root);
  }

  get_prompt(_p: any): string {
    return this.active ? "Klaar met het bord" : "Bord gebruiken";
  }

  interact(p: any): void {
    if (this.active) this.stop();
    else this.start(p);
  }

  start(p: any): void {
    if (this.active) return;
    this.active = true;
    this._player = p;
    const pp = p?.global_position;
    if (pp instanceof THREE.Vector3) this._start_pos.copy(pp);
    if (p) p.board = this;
    this.stop_proc = G.add(this);
    if (this._in_vr()) {
      // de trekker die het bord aanzette, tekent nog niet
      this._vr_down = true;
      addEventListener("keydown", this.onKey, true);
      return;
    }
    this._open_overlay();
    addEventListener("keydown", this.onKey, true);
    // Godot: Input.mouse_mode = MOUSE_MODE_VISIBLE
    if (document.pointerLockElement) document.exitPointerLock();
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.canvas.release();
    if (this._player) this._player.board = null;
    const vr = this._in_vr();
    this._player = null;
    removeEventListener("keydown", this.onKey, true);
    this.stop_proc?.();
    this.stop_proc = null;
    if (this._overlay) {
      this._overlay.remove();
      this._overlay = null;
      this._shown = null;
      removeEventListener("resize", this.onResize);
    }
    // Godot: Input.mouse_mode = MOUSE_MODE_CAPTURED
    if (!vr && G.renderer) {
      try {
        void (G.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => undefined);
      } catch {
        /* zonder gebruikersactie weigert de browser; de volgende klik vangt de muis weer */
      }
    }
  }

  _in_vr(): boolean {
    return this._player != null && this._player.vr != null;
  }

  /** Na een wijziging één keer opnieuw tekenen (Godot: queue_redraw, UPDATE_ONCE). */
  redraw(): void {
    if (this.dirty) return;
    this.dirty = true;
    queueMicrotask(() => {
      this.dirty = false;
      this.canvas._draw();
      this.tex.needsUpdate = true;
    });
  }

  set_page(p: number): void {
    this.page = Math.min(Math.max(p, 0), this.page_count() - 1);
    this.redraw();
  }

  clear_page(): void {
    this.strokes[this.page].length = 0;
    this.redraw();
  }

  // ---------------------------------------------------------------- invoer

  /** Godot: _input. Toetsen gaan niet naar de speler zolang je tekent (set_input_as_handled). */
  _input(e: KeyboardEvent): void {
    if (!this.active) return;
    e.stopImmediatePropagation();
    if (e.repeat) {
      e.preventDefault();
      return;
    }
    if (this._in_vr()) {
      if (e.code === "Escape") this.stop();
      return;
    }
    if (e.code === "Escape" || e.code === "KeyE") {
      e.preventDefault();
      this.stop();
      return;
    }
    if (e.code === "ArrowRight" || e.code === "PageDown") this.set_page(this.page + 1);
    else if (e.code === "ArrowLeft" || e.code === "PageUp") this.set_page(this.page - 1);
    else if (/^Digit[1-9]$/.test(e.code) && Number(e.code.slice(5)) <= AnnotateBoard.COLORS.length) {
      this.color = Number(e.code.slice(5)) - 1;
      this.redraw();
    } else if (e.code === "KeyM") {
      this.tool = AnnotateBoard.MARKER;
      this.redraw();
    } else if (e.code === "KeyP") {
      this.tool = AnnotateBoard.PEN;
      this.redraw();
    }
    e.preventDefault();
  }

  process(_delta: number): void {
    if (!this.active) return;
    const p = this._player;
    const pp = p?.global_position;
    if (!p || p.frozen || p.hidden_in != null || (pp instanceof THREE.Vector3 && pp.distanceTo(this._start_pos) > 1.5)) {
      this.stop();
      return;
    }
    if (this._in_vr()) this._vr_tick();
  }

  /** Waar de wijsstraal van de VR-hand het scherm raakt, in pixels; (-1, -1) als hij mist. */
  _vr_hit(): Vec2 {
    const rig = this._player.vr;
    const side: string = rig.main_hand();
    const aim: THREE.Object3D = rig.aim[side];
    aim.updateWorldMatrix(true, false);
    const dir = new THREE.Vector3().setFromMatrixColumn(aim.matrixWorld, 2).negate().normalize();
    return this.hit(gpos(aim), dir);
  }

  _vr_tick(): void {
    const rig = this._player.vr;
    const side: string = rig.main_hand();
    const down = Number(rig._f(side, "trigger")) > 0.5;
    const px = this._vr_hit();
    // in VR is de trekker ook "interact": naast het bord stopt hij, op het bord tekent hij
    if (down && !this._vr_down && px[0] < 0.0) {
      this.stop();
      return;
    }
    if (px[0] >= 0.0) this.canvas.hover(px);
    if (down && !this._vr_down && px[0] >= 0.0) this.canvas.press(px);
    else if (down && px[0] >= 0.0) this.canvas.drag(px);
    else if (!down) this.canvas.release();
    this._vr_down = down;
  }

  /** Raakpunt van een straal op het scherm, in pixels; (-1, -1) als hij mist. */
  hit(from: THREE.Vector3, dir: THREE.Vector3): Vec2 {
    this.inst.root.updateWorldMatrix(true, false);
    const inv = this.inst.root.matrixWorld.clone().invert();
    const p0 = from.clone().applyMatrix4(inv);
    const d = dir.clone().transformDirection(inv);
    if (Math.abs(d.z) < 0.0001) return [-1, -1];
    const t = -p0.z / d.z;
    if (t <= 0.0) return [-1, -1];
    const h = p0.addScaledVector(d, t);
    if (Math.abs(h.x) > SIZE_M.x * 0.5 || Math.abs(h.y) > SIZE_M.y * 0.5) return [-1, -1];
    return [(h.x / SIZE_M.x + 0.5) * PX[0], (0.5 - h.y / SIZE_M.y) * PX[1]];
  }

  // ---------------------------------------------------------------- groot in beeld (monitor)

  private onResize = () => this._layout_overlay();

  _open_overlay(): void {
    const root = document.createElement("div");
    root.className = "hh-benoembord";
    root.style.cssText = "position:fixed;inset:0;z-index:60;opacity:0;transform:scale(0.97);transform-origin:50% 50%;transition:opacity 0.16s cubic-bezier(0.33,1,0.68,1),transform 0.22s cubic-bezier(0.33,1,0.68,1);";
    const dim = document.createElement("div");
    dim.style.cssText = "position:absolute;inset:0;background:rgba(0,0,0,0.5);pointer-events:none;";
    root.appendChild(dim);
    // zwarte rand van het scherm, zoals de Samsung in het lokaal
    const bezel = document.createElement("div");
    bezel.dataset.rol = "rand";
    bezel.style.cssText = "position:absolute;background:#111214;border-radius:16px;pointer-events:none;";
    root.appendChild(bezel);
    const shown = this.canvas.canvas;
    shown.style.cssText = "position:absolute;cursor:crosshair;display:block;";
    root.appendChild(shown);
    const hint = document.createElement("div");
    hint.dataset.rol = "hint";
    hint.textContent = "Esc of E   klaar";
    hint.style.cssText = `position:absolute;left:0;width:100%;height:24px;text-align:center;white-space:pre;font:15px ${this.canvas.ui_font};color:rgba(255,255,255,0.6);pointer-events:none;`;
    root.appendChild(hint);
    document.body.appendChild(root);
    this._overlay = root;
    this._shown = shown;
    const to_px = (e: MouseEvent): Vec2 => {
      const r = shown.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * PX[0], ((e.clientY - r.top) / r.height) * PX[1]];
    };
    shown.onmousedown = (e) => {
      if (e.button === 0) this.canvas.press(to_px(e));
      e.preventDefault();
    };
    shown.onmouseup = (e) => {
      if (e.button === 0) this.canvas.release();
    };
    shown.onmouseleave = () => this.canvas.hover([-1, -1]);
    shown.onmousemove = (e) => {
      const p = to_px(e);
      this.canvas.hover(p);
      if (e.buttons & 1) this.canvas.drag(p);
    };
    shown.onwheel = (e) => {
      e.preventDefault();
      if (e.deltaY > 0) this.set_page(this.page + 1);
      else if (e.deltaY < 0) this.set_page(this.page - 1);
    };
    root.oncontextmenu = (e) => e.preventDefault();
    this._layout_overlay();
    addEventListener("resize", this.onResize);
    // het bord groeit uit het midden van het beeld, kort en zonder doorschieten
    requestAnimationFrame(() => {
      root.style.opacity = "1";
      root.style.transform = "scale(1)";
    });
  }

  _layout_overlay(): void {
    if (!this._overlay || !this._shown) return;
    const sx = innerWidth, sy = innerHeight;
    const k = Math.min((sx * 0.9) / PX[0], (sy * 0.84) / PX[1]);
    const w = PX[0] * k, h = PX[1] * k;
    const x = (sx - w) * 0.5, y = (sy - h) * 0.5 - sy * 0.015;
    Object.assign(this._shown.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    const rim = Math.max(8.0, h * 0.025);
    const bezel = this._overlay.querySelector<HTMLElement>("[data-rol=rand]")!;
    Object.assign(bezel.style, { left: `${x - rim}px`, top: `${y - rim}px`, width: `${w + rim * 2}px`, height: `${h + rim * 2}px` });
    const hint = this._overlay.querySelector<HTMLElement>("[data-rol=hint]")!;
    hint.style.top = `${y + h + rim + 10.0}px`;
  }

  // ---------------------------------------------------------------- screenshots

  /** ?bordproef: een paar voorbeeldmarkeringen op de eerste pagina, om het bord te bekijken. */
  async _demo(): Promise<void> {
    await G.frame();
    let plan: number[][];
    if (this.text_id === "latijn") {
      // Gallia onderwerp, unam en aliam lijdend voorwerp, Belgae en Aquitani onderwerp,
      // partes tres na het voorzetsel in: streep in de kleur van de accusativus
      plan = [[0, 0, 0], [5, 1, 3], [6, 1, 3], [8, 0, 3], [10, 0, 0], [11, 0, 3], [12, 0, 0]];
    } else {
      // παῖδες δύο onderwerp; Δαρείου καὶ Παρυσάτιδος genitivus van afkomst: streep
      plan = [[0, 1, 1], [2, 1, 1], [4, 0, 0], [5, 0, 0]];
    }
    for (const step of plan) {
      const r = this.canvas.word_rect(0, step[0]);
      const y = step[1] === AnnotateBoard.MARKER ? r.y + r.h / 2 + 4.0 : r.y + r.h + 6.0;
      const pts: Vec2[] = [];
      for (let i = 0; i < 9; i++) pts.push([r.x - 2.0 + ((r.w + 4.0) * i) / 8.0, y + Math.sin(i * 1.3) * 1.5]);
      this.strokes[0].push({ tool: step[1], col: step[2], pts });
    }
    this.redraw();
  }

  /** ?bordscherm: het dichtstbijzijnde bord groot in beeld, voor een screenshot (&bordpagina=N). */
  async _open_for_shot(): Promise<void> {
    for (let i = 0; i < 4; i++) await G.frame();
    const p = G.player;
    const pp = p?.global_position;
    if (pp instanceof THREE.Vector3 && pp.distanceTo(this.global_position) < 5.0) {
      this.start(p);
      const n = G.args.get("bordpagina");
      if (n) this.set_page(Number(n) - 1);
    }
  }
}
