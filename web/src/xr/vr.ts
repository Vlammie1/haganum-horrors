/// <reference types="webxr" />
import * as THREE from "three";
import { Events, G, clampf } from "../engine/core";
import { Audio } from "../engine/audio";
import { lightBoxUniforms, renderConfig, volumeUniforms } from "../render/volumetric";
import { UiKit } from "../ui/ui_kit";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * scripts/vr/vr.gd. VR-modus: het spel in een VR-bril, in de browser met WebXR (de browser van
 * een Meta Quest, of Chrome en Edge op de pc met een bril via Quest Link, Air Link of SteamVR).
 * Het spel zelf blijft hetzelfde; alleen kijken, bewegen, de besturing en waar de teksten
 * verschijnen veranderen (src/xr/vr_rig.ts).
 *
 * Aan met:
 *   - de knop "Spelen in VR" (laadscherm, titelscherm en pauzemenu), als de browser een bril kent
 *   - ?vrsim: dezelfde VR-code met een gewone camera, zonder bril (om te testen; muis kijkt,
 *     toetsen zoals altijd, de handen hangen vast voor de camera)
 *
 * Instellingen van de speler staan met de andere instellingen in localStorage (sleutels vr_*),
 * zie DEFAULTS.
 *
 * Mist: in VR is er geen nabewerking, dus de mist zit dan in de shader van elk materiaal
 * (renderConfig.fogInMaterial). Bij ?vrsim staat dat aan voor de shaders compileren; met een
 * echte bril worden de shaders bij het starten van VR opnieuw gebouwd (dat duurt even, de bril
 * toont dan zijn eigen laadbeeld).
 */

/** Quest, Pico en andere losse brillen: zwakke GPU, dus standaard het lichtste beeld. */
const STANDALONE = typeof navigator !== "undefined" && /oculusbrowser|quest|pico/i.test(navigator.userAgent);

export interface VrQuality {
  name: string;
  /** resolutie ten opzichte van wat de bril aanraadt (framebuffer-schaal, alleen bij het starten) */
  scale: number;
  /** anti-aliasing van het beeld van de bril (Godot: msaa_3d) */
  msaa: boolean;
  /** teruggekaatst licht (Godot: SDFGI; hier de vulling per lamp) */
  gi: boolean;
  /** volumetrische mist (de gewone mist blijft altijd) */
  fog: boolean;
  shadows: number;
  /** vaste foveatie: de randen van het beeld met minder pixels */
  vrs: boolean;
}

export class VR {
  /** VR staat aan (echt of gesimuleerd). */
  static active = false;
  /** Gesimuleerd: geen bril, een gewone camera die de muis volgt. */
  static sim = false;
  /** De WebXR-sessie (Godot: XRInterface). */
  static xr: XRSession | null = null;
  /** Waarom VR niet startte (voor de melding in beeld). */
  static failure = "";
  /** De browser kent een bril (isSessionSupported). */
  static supported = false;

  static readonly DEFAULTS: Record<string, number> = {
    vr_turn: 0, // 0 stap 30 graden, 1 stap 45 graden, 2 vloeiend
    vr_vignette: 1, // comfortrand bij bewegen: 0 uit, 1 licht, 2 sterk
    vr_posture: 0, // 0 staand, 1 zittend
    vr_move: 0, // lopen naar 0 de kijkrichting, 1 de richting van je hand
    vr_hand: 0, // hoofdhand: 0 rechts, 1 links
    vr_quality: STANDALONE ? 0 : 2, // 0 laag, 1 middel, 2 hoog, 3 ultra (op een losse bril standaard laag)
    vr_style: 1, // 0 eng, 1 realistisch (eigen keuze, los van de stijl op het scherm)
    vr_rate: 1, // 0 72 Hz, 1 90 Hz, 2 120 Hz
  };
  static readonly RATES = [72.0, 90.0, 120.0];

  /**
   * Grafische kwaliteit per stand. VR heeft twee beelden van elk ruim 2000 x 2000 pixels op 90 Hz
   * nodig, en in de browser van een Quest rekent een telefoonchip: daar standaard "Laag".
   */
  static readonly QUALITY: VrQuality[] = [
    { name: "Laag", scale: 0.75, msaa: true, gi: false, fog: false, shadows: 2, vrs: true },
    { name: "Middel", scale: 0.9, msaa: true, gi: false, fog: true, shadows: 4, vrs: true },
    { name: "Hoog", scale: 1.0, msaa: true, gi: true, fog: true, shadows: 4, vrs: true },
    { name: "Ultra", scale: 1.0, msaa: true, gi: true, fog: true, shadows: 6, vrs: false },
  ];

  /** De knop "Spelen in VR" (null als de browser geen bril kent). */
  static button: HTMLButtonElement | null = null;
  private static _rig_module: Promise<typeof import("./vr_rig")> | null = null;
  private static _starting = false;

  /** Wil deze start VR? (Godot: --vr, --vrsim; hier ?vrsim. Een echte bril start met de knop.) */
  static wanted(args: URLSearchParams): boolean {
    return args.has("vrsim");
  }

  /**
   * Bij het opstarten (src/main.ts, voor de shaders compileren): ?vrsim meteen aan, en anders de
   * knop "Spelen in VR" als de browser een bril kent.
   */
  static async boot(game: any): Promise<void> {
    if (VR.wanted(G.args)) {
      await VR.start_sim(game);
      return;
    }
    const xr = (navigator as any).xr as XRSystem | undefined;
    if (!xr) return;
    try {
      VR.supported = await xr.isSessionSupported("immersive-vr");
    } catch {
      VR.supported = false;
    }
    if (!VR.supported) return;
    // de rig alvast laden: na het starten van de sessie moet hij er meteen zijn
    VR._rig_module = import("./vr_rig");
    VR._make_button(game);
  }

  /** De knop rechtsonder, zichtbaar op het laadscherm, het titelscherm en in het pauzemenu. */
  private static _make_button(game: any): void {
    const b = document.createElement("button");
    b.textContent = "Spelen in VR";
    Object.assign(b.style, {
      position: "fixed",
      right: "28px",
      bottom: "26px",
      zIndex: "40",
      font: `20px ${UiKit.type_font()}`,
      color: UiKit.INK,
      background: UiKit.night(0.8),
      border: `1px solid ${UiKit.green(0.6)}`,
      borderRadius: "6px",
      padding: "10px 20px",
      cursor: "pointer",
      boxShadow: `0 0 14px 2px ${UiKit.green(0.25)}`,
    });
    b.addEventListener("mousedown", (e) => e.stopPropagation());
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      void VR.start(game);
    });
    document.body.appendChild(b);
    VR.button = b;
    G.add({
      always: true,
      process: () => {
        const load = document.getElementById("load");
        const loading = !!load && load.style.display !== "none";
        const show = !VR.active && !VR._starting && (loading || game._title != null || game._pause != null);
        const d = show ? "" : "none";
        if (b.style.display !== d) b.style.display = d;
      },
    });
  }

  /**
   * Start WebXR (na een klik: de browser eist dat). Geeft false als er geen bril is; het spel
   * loopt dan gewoon op het scherm verder, met een melding.
   */
  static async start(game: any): Promise<boolean> {
    if (VR.active || VR._starting) return false;
    const xr = (navigator as any).xr as XRSystem | undefined;
    if (!xr) return false;
    const prefs = UiKit.load_prefs();
    const q = VR.quality(prefs);
    VR._starting = true;
    let session: XRSession;
    try {
      // meteen in de klik vragen (geen await ervoor), anders weigert de browser
      session = await xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor", "bounded-floor"] });
    } catch (e) {
      VR._starting = false;
      VR.failure = "Geen VR-bril gevonden. Zet de bril aan en verbind hem, en probeer het opnieuw.";
      console.warn("VR: geen sessie.", e);
      Events.say(VR.failure, 8.0);
      return false;
    }
    const r = G.renderer;
    try {
      // mist in de materialen (geen nabewerking in de bril): shaders opnieuw bouwen, terwijl de
      // bril nog zijn eigen laadbeeld toont
      VR.set_fog_in_material(true);
      try {
        await r.compileAsync(G.scene, G.camera);
      } catch {
        /* dan compileert het eerste beeld */
      }
      r.xr.setReferenceSpaceType("local-floor");
      r.xr.setFramebufferScaleFactor(q.scale);
      await VR._set_session(r, session, q.msaa);
    } catch (e) {
      VR._starting = false;
      VR.failure = "VR kon niet starten in deze browser.";
      console.warn("VR: sessie niet gestart.", e);
      Events.say(VR.failure, 8.0);
      void session.end().catch(() => undefined);
      VR.set_fog_in_material(false);
      return false;
    }
    VR.xr = session;
    VR.active = true;
    G.vr = VR;
    VR._starting = false;
    // bril af of sessie gestopt: Godot sluit dan het spel; hier opnieuw laden op het scherm
    session.addEventListener("end", () => location.reload());
    Audio.start();
    const { VrRig } = await (VR._rig_module ?? import("./vr_rig"));
    VR._attach(game, new VrRig());
    return true;
  }

  /** ?vrsim: VR zonder bril (voor de shaders compileren, dus de mist kan meteen in de materialen). */
  static async start_sim(game: any): Promise<void> {
    VR.active = true;
    VR.sim = true;
    G.vr = VR;
    renderConfig.fogInMaterial = true;
    const { VrRig } = await import("./vr_rig");
    VR._attach(game, new VrRig());
  }

  /** De rig aan het spel hangen (Godot: main.gd _ready, als VR.active). */
  private static _attach(game: any, rig: any): void {
    game.vr_rig = rig;
    rig.setup(game);
    // al open menu's (titelscherm, pauze) naar het scherm in de ruimte
    for (const m of [game._title, game._pause]) {
      if (m == null) continue;
      rig.adopt_menu(m);
      if (typeof m._show_page === "function") m._show_page(m._page);
    }
  }

  /**
   * Sessie aan three.js geven. three.js leest de anti-aliasing van het beeld van de bril uit de
   * WebGL-context, en die is zonder anti-aliasing gemaakt (de nabewerking op het scherm doet dat);
   * voor de bril vragen we hem wel aan.
   */
  private static async _set_session(r: THREE.WebGLRenderer, session: XRSession, msaa: boolean): Promise<void> {
    const gl = r.getContext() as any;
    const orig = gl.getContextAttributes;
    gl.getContextAttributes = () => ({ ...orig.call(gl), antialias: msaa });
    try {
      await r.xr.setSession(session);
    } finally {
      gl.getContextAttributes = orig;
    }
  }

  /**
   * Mist in de materialen aan of uit. De shaders hebben een vaste sleutel in de programmacache,
   * dus die krijgt er "+mist" bij: dan bouwt three.js ze opnieuw in plaats van de oude te pakken.
   */
  static set_fog_in_material(on: boolean): void {
    renderConfig.fogInMaterial = on;
    const seen = new Set<THREE.Material>();
    G.scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        if (seen.has(m)) continue;
        seen.add(m);
        if (!Object.prototype.hasOwnProperty.call(m, "customProgramCacheKey")) continue;
        if (!m.userData.hhMistKey) {
          const base = m.customProgramCacheKey;
          m.customProgramCacheKey = () => base.call(m) + (renderConfig.fogInMaterial ? "+mist" : "");
          m.userData.hhMistKey = true;
        }
        m.needsUpdate = true;
      }
    });
  }

  static pref(prefs: Record<string, any>, key: string): number {
    const v = prefs[key];
    return v === undefined || v === null ? VR.DEFAULTS[key] : Math.trunc(Number(v));
  }

  static quality(prefs: Record<string, any>): VrQuality {
    return VR.QUALITY[clampf(VR.pref(prefs, "vr_quality"), 0, VR.QUALITY.length - 1)];
  }

  /**
   * Beeldfrequentie kiezen (als de bril die kent). De natuurkunde loopt in de webversie vast op
   * 60 per seconde (src/engine/core.ts); de speler wordt tussen twee stappen in getekend.
   */
  static apply_rate(prefs: Record<string, any>): void {
    const want = VR.RATES[clampf(VR.pref(prefs, "vr_rate"), 0, VR.RATES.length - 1)];
    const s = VR.xr as (XRSession & { supportedFrameRates?: Float32Array; updateTargetFrameRate?: (r: number) => Promise<void> }) | null;
    if (s == null || !s.supportedFrameRates || !s.updateTargetFrameRate || s.supportedFrameRates.length === 0) return;
    // de dichtstbijzijnde die de bril aankan
    let best = s.supportedFrameRates[0];
    for (const r of s.supportedFrameRates) if (Math.abs(r - want) < Math.abs(best - want)) best = r;
    void s.updateTargetFrameRate(best).catch(() => undefined);
  }

  /** Beeldinstellingen voor VR, na Look.apply. */
  static apply_look(look: any, prefs: Record<string, any>): void {
    const q = VR.quality(prefs);
    const r = G.renderer;
    const env = look.env;
    // vaste foveatie: de randen van het beeld met minder rekenwerk
    if (!VR.sim) r.xr.setFoveation(q.vrs ? 1 : 0);
    // geen nabewerking: de tonemapper van three.js doet wat de nabewerking anders doet
    r.toneMapping = env.tonemap_mode === "agx" ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = Number(env.tonemap_exposure ?? 1.0);
    if (!q.gi) lightBoxUniforms.uGIFill.value = 0;
    if (!q.fog) volumeUniforms.uVolDensity.value = 0;
    // automatische belichting laat menu en teksten meekleuren en voelt in een bril als zweven
    look.cam_attr.auto_exposure_enabled = false;
  }

  /**
   * De beeldstijl in VR. Eng is in de bril zonder wiebelende hoekpunten en zonder grove
   * schermpixels (zie Look.apply); de pixelige textures, mist en kleuren blijven.
   */
  static style_name(prefs: Record<string, any>): string {
    return VR.pref(prefs, "vr_style") === 0 ? "eng" : "realistisch";
  }

  static shadow_lights(prefs: Record<string, any>): number {
    return VR.quality(prefs).shadows;
  }

  // ---------------------------------------------------------------- knoppen en teksten

  /** Namen van de knoppen voor de gekozen hoofdhand. */
  static buttons(prefs: Record<string, any>): Record<string, string> {
    const lefty = VR.pref(prefs, "vr_hand") === 1;
    const main = lefty ? "linker" : "rechter";
    const off = lefty ? "rechter" : "linker";
    return {
      interact: `${main} trekker`,
      lock: `${main} grip`,
      flash: `${off} trekker`,
      crouch: `${off} grip`,
      move: `${off} stick`,
      turn: `${main} stick`,
      prone: lefty ? "Y" : "X",
      radar: lefty ? "X" : "Y",
      jump: !lefty ? "A" : "B",
      wekker: !lefty ? "B" : "A",
      drank: `${main} stick indrukken`,
    };
  }

  /** Besturing voor het scherm Besturing. */
  static controls(prefs: Record<string, any>): [string, string][] {
    const b = VR.buttons(prefs);
    return [
      [VR.cap(b.move), "Lopen (indrukken: rennen)"],
      [VR.cap(b.turn), "Draaien"],
      [VR.cap(b.interact), "Deur, sleutel, kast, labjas"],
      [VR.cap(b.lock), "Deur op slot"],
      ["Grip bij je ogen", "Examenbril op of af"],
      [VR.cap(b.flash), "Zaklamp"],
      [VR.cap(b.crouch), "Bukken (of bukt echt)"],
      [b.prone, "Liggen of weer opstaan"],
      [b.jump, "Springen"],
      [`${b.radar}  ${b.wekker}`, "Radar, wekker gooien"],
      [VR.cap(b.drank), "Energiedrank"],
      ["Menuknop", "Pauze"],
    ];
  }

  static cap(s: string): string {
    return s.substring(0, 1).toUpperCase() + s.substring(1);
  }

  /** Teksten in beeld die een toets noemen, omgezet naar de knoppen van de controllers. */
  static hint(text: string, prefs: Record<string, any>): string {
    const b = VR.buttons(prefs);
    const pairs: [string, string][] = [
      ["WASD om op te staan.", `Duw de ${b.move} naar voren om op te staan.`],
      ["F   zaklamp van je telefoon.", `${VR.cap(b.flash)}   zaklamp van je telefoon.`],
      ["F voor de zaklamp.", `${VR.cap(b.flash)} voor de zaklamp.`],
      ["Met L doe je een deur op slot.", `Met de ${b.lock} doe je een deur op slot.`],
      ["Radar.   1   aan of uit.", `Radar.   ${b.radar}   aan of uit.`],
      ["Wekker.   2   gooien.", `Wekker.   ${b.wekker}   gooien, waar je hand heen wijst.`],
      ["Energiedrank.   3   drinken", `Energiedrank.   ${b.drank}   drinken`],
      ["Zaklamp. F gebruikt nu deze lamp", `Zaklamp. De ${b.flash} gebruikt nu deze lamp`],
      [" F3 vliegen.", ""],
      ["      L   op slot", "      grip   op slot"],
    ];
    for (const [a, c] of pairs) text = text.split(a).join(c);
    return text;
  }

  /** Toetsnamen in het lijstje hulpmiddelen (bij de radar om je pols). */
  static tool_keys(prefs: Record<string, any>): Record<string, string> {
    const b = VR.buttons(prefs);
    return { radar: b.radar, wekker: b.wekker, drank: "stick", zaklamp: "trekker" };
  }
}
