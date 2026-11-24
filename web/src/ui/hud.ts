import { Events, G, Signal, move_toward, rad_to_deg, randf, randf_range } from "../engine/core";
import type { Player } from "../game/player";
import { ToolPickup } from "../game/world/index";
import { RadarView } from "./radar_view";
import { UiKit, rgba, ui_styles } from "./ui_kit";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** ToolPickup.KINDS (scripts/world/tool_pickup.gd), als de vertaling daar nog niet is */
const KINDS_FALLBACK: Record<string, { label: string; key: string }> = {
  radar: { label: "Radar", key: "1" },
  wekker: { label: "Wekker", key: "2" },
  drank: { label: "Energiedrank", key: "3" },
  zaklamp: { label: "Zaklamp", key: "F" },
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * scripts/ui/hud.gd. Zo weinig mogelijk in beeld: een stip, een korte actie bij E, een dunne
 * staminalijn die alleen verschijnt als je hem gebruikt, en verhaaltekst in typemachineletter.
 * Rechtsonder de hulpmiddelen die je bij je hebt (met hun toets), linksonder het scherm van de
 * radar als die aan staat. Rechtsboven hoe lang de poort nog open is (zodra de klok loopt),
 * bovenin het midden de vier sleutels (tweede, eerste, begane grond, kelder): leeg tot je hem hebt.
 *
 * De laag over het beeld (shaders/overlay.gdshader): zwart en de rode rand bij uitputting zitten
 * in de nabewerking (uBlack, uExhaust in src/render/post.ts), het vignet, de korrel en de
 * oogleden zijn lagen hier boven het canvas.
 */
export class Hud {
  static readonly INK = UiKit.INK;

  player: Player | null = null;
  el: HTMLDivElement;
  private _dot: HTMLDivElement;
  private _prompt: HTMLDivElement;
  private _stamina_back: HTMLDivElement;
  private _stamina_fill: HTMLDivElement;
  private _message: HTMLDivElement;
  private _debug: HTMLDivElement;
  private _vignette: HTMLDivElement;
  private _grain!: HTMLDivElement;
  private _lids: HTMLCanvasElement;
  private _black: HTMLDivElement;
  private _msg_time = 0.0;
  private _stamina_alpha = 0.0;
  private _fade = 1.0;
  private _fade_target = 0.0;
  debug_visible = false;
  private _glitch_t = 0.0;
  private _glitch_root: HTMLDivElement;
  private _glitch_flash: HTMLDivElement;
  private _glitch_bars: HTMLDivElement[] = [];
  private _radar: RadarView;
  private _tools: HTMLDivElement;
  private _clock: HTMLDivElement;
  private _clock_time: HTMLDivElement;
  private _clock_alpha = 0.0;
  private _clock_left = -1.0;
  private _clock_text = "";
  private _keys_row: HTMLDivElement;
  private _key_slots: HTMLImageElement[] = [];
  private _keys_have = [false, false, false, false];
  private _keys_on = false;
  private _keys_alpha = 0;
  private _brief: HTMLDivElement | null = null;
  private _brief_t = 0;
  private _brief_fit: (() => void) | null = null;
  /** Het opdrachtscherm is weg (Enter of na BRIEF_SECONDS). */
  briefing_closed = new Signal<[]>();
  static readonly BRIEF_SECONDS = 22.0;
  static readonly KEY_EMPTY = "ui/sleutel_leeg.png";
  static readonly KEY_GOLD = "ui/sleutel_goud.png";
  /** De laatste twee minuten: rood (het monster komt eraan als de poort dicht is). */
  static readonly CLOCK_URGENT = 120.0;
  static readonly CLOCK_RED = rgba(0.86, 0.28, 0.24);
  private _exhaustion = 0;
  private _eyelids = 1;
  private _grain_amt = 0;
  private _visible = true;
  /** Godot: process_mode ALWAYS (bij teruggaan naar het titelscherm) */
  always = false;
  /** Voor VR: de knop voor de actie (in plaats van E), toetsnamen bij de hulpmiddelen en een
   *  filter dat toetsen in teksten omzet naar knoppen van de controllers (zie VR.hint). */
  interact_key = "E";
  tool_keys: Record<string, string> = {};
  text_filter: ((t: string) => string) | null = null;
  // wat er nu in beeld staat (alleen de DOM aanraken als het verandert)
  private _shown_stamina = -1;
  private _shown_stamina_red = false;
  private _shown_stamina_alpha = -1;
  private _shown_fade = -1;

  constructor() {
    ui_styles();
    const L = (cls = "hh-layer") => {
      const d = document.createElement("div");
      d.className = cls;
      return d;
    };
    this.el = L();
    this.el.style.zIndex = "10";
    document.body.appendChild(this.el);

    // vignet (Godot: smoothstep(0.35, 0.85, lengte van (uv - 0.5) * (1, 0.8)))
    this._vignette = L();
    this._vignette.style.background = `radial-gradient(100vw 125vh at 50% 50%, rgba(0,0,0,0) 35%, rgba(0,0,0,.156) 47.5%, rgba(0,0,0,.5) 60%, rgba(0,0,0,.844) 72.5%, #000 85%)`;
    this._vignette.style.opacity = "0";
    this.el.appendChild(this._vignette);
    // filmkorrel: een tegel ruis die elk beeld verspringt
    {
      const tile = document.createElement("canvas");
      tile.width = tile.height = 256;
      const g = tile.getContext("2d")!;
      const img = g.createImageData(256, 256);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() < 0.5 ? 0 : 255;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = Math.floor(Math.random() * 255);
      }
      g.putImageData(img, 0, 0);
      this._grain = L();
      Object.assign(this._grain.style, { inset: "-256px", backgroundImage: `url(${tile.toDataURL()})`, display: "none", willChange: "transform" });
      this.el.appendChild(this._grain);
    }
    // oogleden (alleen bij het wakker worden): klein getekend en opgerekt
    this._lids = document.createElement("canvas");
    this._lids.width = 160;
    this._lids.height = 90;
    Object.assign(this._lids.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "none" });
    this.el.appendChild(this._lids);
    // zwart als er geen nabewerking is (VR)
    this._black = L();
    this._black.style.background = "#000";
    this._black.style.display = "none";
    this.el.appendChild(this._black);

    this._dot = document.createElement("div");
    Object.assign(this._dot.style, { position: "absolute", left: "calc(50% - 1.5px)", top: "calc(50% - 1.5px)", width: "3px", height: "3px", background: UiKit.ink(0.45) });
    this.el.appendChild(this._dot);

    this._prompt = UiKit.label("", UiKit.type_font(), 20, UiKit.ink(0.85));
    Object.assign(this._prompt.style, { left: "calc(50% - 200px)", top: "calc(50% + 26px)", width: "400px", textAlign: "center" });
    this.el.appendChild(this._prompt);

    this._stamina_back = document.createElement("div");
    Object.assign(this._stamina_back.style, { position: "absolute", left: "calc(50% - 90px)", top: "calc(100% - 48px)", width: "180px", height: "2px", background: UiKit.ink(0.12), opacity: "0" });
    this.el.appendChild(this._stamina_back);
    this._stamina_fill = document.createElement("div");
    Object.assign(this._stamina_fill.style, { position: "absolute", left: "0", top: "0", width: "180px", height: "2px", background: UiKit.ink(0.7) });
    this._stamina_back.appendChild(this._stamina_fill);

    this._message = UiKit.label("", UiKit.type_font(), 26, UiKit.INK);
    Object.assign(this._message.style, { left: "calc(50% - 450px)", top: "calc(100% - 150px)", width: "900px", textAlign: "center", whiteSpace: "pre-wrap", textShadow: "0 2px 0 rgba(0,0,0,0.8)", opacity: "0" });
    this.el.appendChild(this._message);

    this._debug = document.createElement("div");
    Object.assign(this._debug.style, { position: "absolute", left: "12px", top: "10px", font: "13px/1.35 ui-monospace, Consolas, monospace", color: rgba(0.6, 1.0, 0.6), whiteSpace: "pre", display: "none" });
    this.el.appendChild(this._debug);

    // storingsflits voor het schrikmoment: witte en rode flitsen met verschoven balken
    this._glitch_root = L();
    this._glitch_root.style.display = "none";
    this.el.appendChild(this._glitch_root);
    this._glitch_flash = L();
    this._glitch_root.appendChild(this._glitch_flash);
    for (let i = 0; i < 7; i++) {
      const bar = document.createElement("div");
      bar.style.position = "absolute";
      this._glitch_root.appendChild(bar);
      this._glitch_bars.push(bar);
    }

    this._radar = new RadarView();
    Object.assign(this._radar.el.style, { left: "28px", top: "calc(100% - 198px)" });
    this.el.appendChild(this._radar.el);

    this._tools = document.createElement("div");
    Object.assign(this._tools.style, { position: "absolute", left: "calc(100% - 288px)", top: "calc(100% - 148px)", width: "260px", height: "120px", display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: "4px" });
    this.el.appendChild(this._tools);

    // rechtsboven: hoe lang de poort nog open is
    this._clock = document.createElement("div");
    Object.assign(this._clock.style, { position: "absolute", left: "calc(100% - 268px)", top: "26px", width: "240px", height: "72px", opacity: "0" });
    this.el.appendChild(this._clock);
    const cap = UiKit.label("Poort dicht over", UiKit.type_font(), 15, UiKit.ink(0.5));
    Object.assign(cap.style, { left: "0", top: "0", width: "240px", textAlign: "right", textShadow: "0 2px 0 rgba(0,0,0,0.7)" });
    this._clock.appendChild(cap);
    this._clock_time = UiKit.label("", UiKit.type_font(), 34, UiKit.ink(0.88));
    Object.assign(this._clock_time.style, { left: "0", top: "18px", width: "240px", textAlign: "right", textShadow: "0 2px 0 rgba(0,0,0,0.7)", fontVariantNumeric: "tabular-nums" });
    this._clock.appendChild(this._clock_time);

    // bovenin het midden: de vier sleutels, van links naar rechts tweede, eerste, begane grond,
    // kelder (Player.FLOOR_KEYS). Leeg tot je hem hebt, dan goud. Geen tekst.
    this._keys_row = document.createElement("div");
    Object.assign(this._keys_row.style, { position: "absolute", left: "50%", top: "28px", transform: "translateX(-50%)", display: "flex", gap: "14px", opacity: "0" });
    for (let i = 0; i < 4; i++) {
      const img = document.createElement("img");
      img.src = Hud.KEY_EMPTY;
      img.alt = "";
      Object.assign(img.style, { width: "72px", height: "36px", transition: "transform .45s cubic-bezier(.215,.61,.355,1)" });
      this._keys_row.appendChild(img);
      this._key_slots.push(img);
    }
    this.el.appendChild(this._keys_row);
    // de gouden sleutel alvast laden, zodat hij meteen verschijnt
    new Image().src = Hud.KEY_GOLD;

    Events.message.connect((t, d) => this.show_message(t, d));
    G.add({ process: (dt) => this._process(dt), always: false });
    // het zwart moet ook doorlopen als de HUD op ALWAYS staat (teruggaan naar het titelscherm)
    G.add({ process: (dt) => this.always && G.paused && this._process(dt), always: true });
  }

  /** Godot: visible (de hele laag; de titel verbergt de HUD) */
  get visible(): boolean {
    return this._visible;
  }
  set visible(on: boolean) {
    this._visible = on;
    this.el.style.display = on ? "" : "none";
    this._push_overlay();
  }

  bind_player(p: Player): void {
    this.player = p;
    p.prompt_changed.connect((t: string) => {
      if (this.text_filter) t = this.text_filter(t);
      this._prompt.textContent = t !== "" ? this.interact_key + "   " + t : "";
    });
    this._radar.player = p;
    p.tools_changed.connect(() => this._refresh_tools());
    this._refresh_tools();
  }

  /** Lijstje rechtsonder: toets in het groen van de nooduitgang, naam ernaast. */
  private _refresh_tools(): void {
    this._tools.replaceChildren();
    const p = this.player;
    if (p == null) return;
    const KINDS: Record<string, { label: string; key: string }> = ToolPickup.KINDS ?? KINDS_FALLBACK;
    for (const kind of ["radar", "wekker", "drank", "zaklamp"]) {
      if (!p.has_tool(kind)) continue;
      const info = KINDS[kind] ?? KINDS_FALLBACK[kind];
      const row = document.createElement("div");
      Object.assign(row.style, { display: "flex", justifyContent: "flex-end", gap: "12px" });
      let text = String(info.label);
      const n = p.tools[kind] ?? 0;
      if (n > 1) text += `  x${n}`;
      if (kind === "radar") text += p.radar_on ? "  aan" : "  uit";
      const a = UiKit.label(text, UiKit.type_font(), 17, UiKit.ink(0.6));
      const b = UiKit.label(String(this.tool_keys[kind] ?? info.key), UiKit.type_font(), 17, UiKit.green(0.85));
      a.style.position = b.style.position = "static";
      row.append(a, b);
      this._tools.appendChild(row);
    }
  }

  show_message(text: string, duration = 3.5): void {
    if (this.text_filter) text = this.text_filter(text);
    const m = this._message;
    m.textContent = text;
    this._msg_time = duration;
    m.style.transition = "none";
    m.style.opacity = "0";
    void m.offsetWidth;
    m.style.transition = "opacity .6s linear";
    m.style.opacity = "1";
  }

  fade_to(target: number): void {
    this._fade_target = target;
  }

  set_fade(value: number): void {
    this._fade = value;
    this._fade_target = value;
    this._push_overlay();
  }

  /** Korte, harde beeldstoring (bij het schrikmoment). */
  glitch(duration: number): void {
    this._glitch_t = duration;
    this._glitch_root.style.display = "";
  }

  private _update_glitch(delta: number): void {
    if (this._glitch_t <= 0.0) return;
    this._glitch_t -= delta;
    if (this._glitch_t <= 0.0) {
      this._glitch_root.style.display = "none";
      return;
    }
    const vx = innerWidth, vy = innerHeight;
    const r = randf();
    if (r < 0.18) this._glitch_flash.style.background = rgba(1, 1, 1, randf_range(0.5, 0.9));
    else if (r < 0.4) this._glitch_flash.style.background = rgba(0.55, 0.0, 0.02, randf_range(0.3, 0.6));
    else this._glitch_flash.style.background = rgba(0, 0, 0, randf_range(0.0, 0.35));
    for (const bar of this._glitch_bars) {
      bar.style.display = randf() < 0.6 ? "" : "none";
      const h = randf_range(4.0, vy * 0.08);
      bar.style.left = `${randf_range(-vx * 0.2, vx * 0.1)}px`;
      bar.style.top = `${randf() * vy}px`;
      bar.style.width = `${vx * randf_range(0.6, 1.3)}px`;
      bar.style.height = `${h}px`;
      bar.style.background = randf() < 0.5 ? rgba(randf(), randf() * 0.3, randf() * 0.3, randf_range(0.3, 0.8)) : "rgba(0,0,0,0.85)";
    }
  }

  /** De vier sleutels bovenin tonen (vanaf het opdrachtscherm, niet bij verkennen). */
  set_keys_visible(on: boolean): void {
    this._keys_on = on;
  }

  /** Bovenin: elke sleutel die je hebt wordt goud, met een kort opveren. */
  private _update_keys(delta: number): void {
    const a = move_toward(this._keys_alpha, this._keys_on ? 1.0 : 0.0, delta * 1.5);
    if (a !== this._keys_alpha) {
      this._keys_alpha = a;
      this._keys_row.style.opacity = a.toFixed(3);
    }
    const p = this.player as any;
    if (p == null) return;
    const ids: string[] = (p.constructor as any).FLOOR_KEYS ?? [];
    ids.forEach((id, i) => {
      const have = p.keys.includes(id);
      if (have === this._keys_have[i]) return;
      this._keys_have[i] = have;
      const slot = this._key_slots[i];
      slot.src = have ? Hud.KEY_GOLD : Hud.KEY_EMPTY;
      if (have) {
        slot.style.transition = "none";
        slot.style.transform = "scale(1.35)";
        void slot.offsetWidth;
        slot.style.transition = "transform .45s cubic-bezier(.215,.61,.355,1)";
        slot.style.transform = "scale(1)";
      }
    });
  }

  /**
   * Bij de start: wat je moet doen (de sleutels, de poort, de tijd) en wat je onderweg vindt. Je
   * kunt intussen gewoon rondlopen. Enter, of na BRIEF_SECONDS, en het verdwijnt.
   */
  show_briefing(minutes: number): void {
    this.hide_briefing(false);
    const layer = document.createElement("div");
    layer.className = "hh-layer";
    Object.assign(layer.style, { opacity: "0", transition: "opacity .6s linear" });
    // leesbaarheid: links een donkere waas over het beeld, zoals op het titelscherm
    const scrim = document.createElement("div");
    scrim.className = "hh-layer";
    scrim.style.background = `linear-gradient(to right, ${UiKit.night(0.88)} 0%, ${UiKit.night(0.55)} 42%, ${UiKit.night(0.0)} 100%)`;
    layer.appendChild(scrim);
    const stage = document.createElement("div");
    stage.className = "hh-stage";
    layer.appendChild(stage);
    const box = document.createElement("div");
    Object.assign(box.style, { position: "absolute", left: "96px", top: "50%", transform: "translateY(-50%)", display: "flex", flexDirection: "column", gap: "10px" });
    stage.appendChild(box);
    const block = (el: HTMLElement) => {
      el.style.position = "static";
      box.appendChild(el);
      return el;
    };
    block(UiKit.label("Opdracht", UiKit.title_font(), 64, UiKit.INK));
    const body = block(UiKit.label(UiKit.briefing_lines(minutes), UiKit.type_font(), 21, UiKit.INK));
    body.style.lineHeight = "1.55";
    body.style.marginBottom = "10px";
    block(UiKit.label("Onderweg", UiKit.type_font(), 17, UiKit.INK_DIM));
    const grid = document.createElement("div");
    Object.assign(grid.style, { display: "grid", gridTemplateColumns: "auto auto", columnGap: "18px", rowGap: "6px", justifyContent: "start" });
    for (const [kind, key, what] of UiKit.briefing_tools()) {
      const k = UiKit.label(String(this.tool_keys[kind] ?? key), UiKit.type_font(), 19, UiKit.EXIT_GREEN);
      const v = UiKit.label(what, UiKit.type_font(), 19, UiKit.INK_DIM);
      k.style.position = v.style.position = "static";
      grid.append(k, v);
    }
    box.appendChild(grid);
    const hint = block(UiKit.label(G.vr?.active ? "" : "Enter   verder", UiKit.type_font(), 15, UiKit.INK_FAINT));
    hint.style.marginTop = "14px";
    this.el.insertBefore(layer, this._message);
    const fit = () => (stage.style.transform = `scale(${innerHeight / 720})`);
    fit();
    addEventListener("resize", fit);
    this._brief_fit = fit;
    this._brief = layer;
    this._brief_t = Hud.BRIEF_SECONDS;
    void layer.offsetWidth;
    layer.style.opacity = "1";
    addEventListener("keydown", this._brief_key, true);
  }

  private _brief_key = (e: KeyboardEvent) => {
    if (this._brief && (e.code === "Enter" || e.code === "NumpadEnter") && !e.repeat && !G.paused) {
      e.preventDefault();
      e.stopPropagation();
      this.hide_briefing();
    }
  };

  hide_briefing(emit = true): void {
    const b = this._brief;
    if (!b) return;
    this._brief = null;
    removeEventListener("keydown", this._brief_key, true);
    if (this._brief_fit) removeEventListener("resize", this._brief_fit);
    this._brief_fit = null;
    b.style.transition = "opacity .5s linear";
    b.style.opacity = "0";
    setTimeout(() => b.remove(), 520);
    if (emit) this.briefing_closed.emit();
  }

  /** Seconden tot de poort dicht is (Director.gate_left); negatief = geen klok in beeld. */
  set_gate_clock(seconds: number): void {
    this._clock_left = seconds;
  }

  /** De klok rechtsboven: minuten en seconden, de laatste twee minuten rood en kloppend. */
  private _update_clock(delta: number): void {
    const on = this._clock_left >= 0.0;
    const a = move_toward(this._clock_alpha, on ? 1.0 : 0.0, delta * (on ? 1.2 : 2.0));
    if (a !== this._clock_alpha) {
      this._clock_alpha = a;
      this._clock.style.opacity = a.toFixed(3);
    }
    if (!on) return;
    const s = Math.ceil(this._clock_left);
    const text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    if (text !== this._clock_text) {
      this._clock_text = text;
      this._clock_time.textContent = text;
    }
    const urgent = this._clock_left <= Hud.CLOCK_URGENT;
    this._clock_time.style.color = urgent ? Hud.CLOCK_RED : UiKit.ink(0.88);
    this._clock_time.style.opacity = urgent ? (0.75 + 0.25 * Math.cos(this._clock_left * Math.PI * 2)).toFixed(3) : "1";
  }

  _process(delta: number): void {
    this._update_glitch(delta);
    this._update_clock(delta);
    this._update_keys(delta);
    if (this._brief) {
      this._brief_t -= delta;
      if (this._brief_t <= 0.0) this.hide_briefing();
    }
    if (this._msg_time > 0.0) {
      this._msg_time -= delta;
      if (this._msg_time <= 0.0) {
        this._message.style.transition = "opacity 1.2s linear";
        this._message.style.opacity = "0";
      }
    }
    this._fade = move_toward(this._fade, this._fade_target, delta * 0.6);
    this._radar._process(delta);
    if (this._grain_amt > 0 && this._visible) {
      // de korrel verspringt elk beeld (alleen een verschuiving: geen nieuwe tekening)
      this._grain.style.transform = `translate(${Math.floor(randf() * 256)}px, ${Math.floor(randf() * 256)}px)`;
    }

    const p = this.player;
    if (p != null) {
      const frac = p.stamina / p.stamina_max;
      const w = Math.round(180.0 * frac);
      if (w !== this._shown_stamina) {
        this._shown_stamina = w;
        this._stamina_fill.style.width = `${w}px`;
      }
      if (p.exhausted !== this._shown_stamina_red) {
        this._shown_stamina_red = p.exhausted;
        this._stamina_fill.style.background = p.exhausted ? rgba(0.75, 0.2, 0.15, 0.8) : UiKit.ink(0.7);
      }
      const want = frac >= 0.999 ? 0.0 : 1.0;
      this._stamina_alpha = move_toward(this._stamina_alpha, want, delta * (want > 0.0 ? 3.0 : 0.8));
      const sa = Math.round(this._stamina_alpha * 100) / 100;
      if (sa !== this._shown_stamina_alpha) {
        this._shown_stamina_alpha = sa;
        this._stamina_back.style.opacity = String(sa);
      }
      this._exhaustion = p.exhausted || frac < 0.4 ? Math.min(1, Math.max(0, 1.0 - frac * 2.5)) : 0.0;

      if (this.debug_visible) {
        const q = p.position;
        const fps = Math.round(1 / Math.max(delta, 1e-4));
        this._debug.textContent = `FPS ${fps}   pos ${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}   yaw ${rad_to_deg(p.rotation.y).toFixed(0)}\nF1 debug  F2 gebouw herladen  F3 vliegen  F4 stijl  F5 licht aan\nnoclip ${p.noclip ? "aan" : "uit"}`;
      }
    }
    this._push_overlay();
  }

  /** Zwart en uitputting naar de nabewerking (of, zonder nabewerking, een zwarte laag). */
  private _push_overlay(): void {
    const on = this._visible;
    const u = G.post?.final?.uniforms;
    const black = on ? this._fade : 0;
    if (u?.uBlack) {
      u.uBlack.value = black;
      u.uExhaust.value = on ? this._exhaustion : 0;
    } else {
      const b = Math.round(black * 1000) / 1000;
      if (b !== this._shown_fade) {
        this._shown_fade = b;
        this._black.style.display = b > 0 ? "" : "none";
        this._black.style.opacity = String(b);
      }
    }
  }

  /** 0 = ogen dicht, 1 = open. */
  set_eyelids(open: number): void {
    if (Math.abs(open - this._eyelids) < 0.002 && (open < 0.999) === (this._lids.style.display !== "none")) return;
    this._eyelids = open;
    if (open >= 0.999) {
      this._lids.style.display = "none";
      return;
    }
    this._lids.style.display = "";
    const g = this._lids.getContext("2d")!;
    const W = this._lids.width, H = this._lids.height;
    const img = g.createImageData(W, H);
    const lid = (1.0 - open) * 0.62;
    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H;
      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W;
        // oogleden: van boven en onder dicht, met een zachte, ronde rand
        const edge = Math.abs(v - 0.5) - (0.5 - lid) + Math.pow(Math.abs(u - 0.5), 2.0) * 0.35 * (1.0 - open);
        const a = smooth(-0.04, 0.02, edge);
        img.data[(y * W + x) * 4 + 3] = Math.round(a * 255);
      }
    }
    g.putImageData(img, 0, 0);
  }

  set_overlay(vignette: number, grain: number): void {
    this._vignette.style.opacity = String(vignette);
    this._grain_amt = grain;
    this._grain.style.display = grain > 0 ? "" : "none";
    this._grain.style.opacity = String(Math.min(1, grain * 0.5));
  }

  set_debug(on: boolean): void {
    this.debug_visible = on;
    this._debug.style.display = on ? "" : "none";
  }
}
