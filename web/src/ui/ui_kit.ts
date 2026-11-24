import { Audio } from "../engine/audio";
import { G } from "../engine/core";

/**
 * scripts/ui/ui_kit.gd. Gedeelde vormgeving van titelscherm en pauzemenu.
 * Concept: de school bij nacht, met als enige kleur het groen van de nooduitgang.
 * Titels in Gloock (OFL, hoog contrast, zoals gebeiteld in een gevelsteen), menu in de
 * typemachineletter van het spel (SpecialElite, zoals strafwerk).
 * Instellingen van de speler staan in localStorage (Godot: user://instellingen.json).
 */

/** Godot-kleur (0..1, sRGB) als CSS. */
export const rgba = (r: number, g: number, b: number, a = 1): string => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;

export const UiKit = {
  INK: rgba(0.93, 0.9, 0.84),
  INK_DIM: rgba(0.93, 0.9, 0.84, 0.5),
  INK_FAINT: rgba(0.93, 0.9, 0.84, 0.32),
  EXIT_GREEN: rgba(0.2, 0.89, 0.48),
  NIGHT: rgba(0.012, 0.014, 0.02),
  /** INK of EXIT_GREEN met een andere doorzichtigheid */
  ink: (a: number): string => rgba(0.93, 0.9, 0.84, a),
  green: (a: number): string => rgba(0.2, 0.89, 0.48, a),
  night: (a: number): string => rgba(0.012, 0.014, 0.02, a),
  PREFS_PATH: "hh_instellingen",

  title_font(): string {
    return "Gloock, Georgia, serif";
  },

  type_font(): string {
    return "SpecialElite, 'Courier New', monospace";
  },

  /** Godot: Label met font, grootte en kleur; position: absolute, zet left/top zelf. */
  label(text: string, font: string, size: number, color: string): HTMLDivElement {
    const l = document.createElement("div");
    l.className = "hh-label";
    l.textContent = text;
    l.style.fontFamily = font;
    l.style.fontSize = `${size}px`;
    l.style.color = color;
    return l;
  },

  /** Toetsen en wat ze doen, voor het scherm Besturing. */
  controls(): [string, string][] {
    // in VR de knoppen van de controllers (src/xr/vr.ts)
    if (G.vr?.active) return G.vr.controls(UiKit.load_prefs());
    return [
      ["W A S D", "Lopen"],
      ["Muis", "Kijken"],
      ["Shift", "Rennen"],
      ["Ctrl of C", "Bukken (vasthouden)"],
      ["Z of X", "Liggen of weer opstaan"],
      ["Spatie", "Springen"],
      ["E", "Deur, sleutel, kast, labjas, bord, stoel"],
      ["L", "Deur op slot (met sleutel of loper)"],
      ["F", "Zaklamp (telefoon of gevonden zaklamp)"],
      ["1  2  3", "Radar, wekker gooien, energiedrank"],
      ["G", "Examenbril op of af"],
      ["F4", "Stijl: eng of realistisch"],
      ["F7", "Kwaliteit"],
      ["Esc", "Pauze"],
    ];
  },

  /** Wat je moet doen, voor het opdrachtscherm bij de start (Hud.show_briefing). */
  briefing_lines(minutes: number): string {
    return (
      "Vind de vier sleutels. Op elke verdieping ligt er één:\n" +
      "de tweede, de eerste, de begane grond en de kelder bij de aula.\n" +
      `Ontsnap daarmee binnen ${minutes} minuten uit het Haganum,\n` +
      "door de poort naar de straat. Daarna gaat hij dicht."
    );
  },

  /** Hulpmiddelen die je onderweg vindt: soort, toets en wat het doet. */
  briefing_tools(): [string, string, string][] {
    return [
      ["radar", "1", "Radar: piept sneller als het monster dichtbij is"],
      ["wekker", "2", "Wekker: gooi hem weg, het monster gaat erop af"],
      ["drank", "3", "Energiedrank: even rennen zonder moe te worden"],
      ["zaklamp", "F", "Zaklamp: je telefoon, of een echte als je die vindt"],
    ];
  },

  /** Toets in het groen, uitleg ernaast; twee paren naast elkaar zodat het laag blijft. */
  controls_grid(): HTMLDivElement {
    const g = document.createElement("div");
    g.className = "hh-grid";
    for (const [key, what] of UiKit.controls()) {
      const k = UiKit.label(key, UiKit.type_font(), 18, UiKit.EXIT_GREEN);
      const v = UiKit.label(what, UiKit.type_font(), 18, UiKit.INK_DIM);
      v.style.minWidth = "330px";
      g.append(k, v);
    }
    return g;
  },

  load_prefs(): Record<string, unknown> {
    try {
      const d = JSON.parse(localStorage.getItem(UiKit.PREFS_PATH) || "{}");
      return d && typeof d === "object" && !Array.isArray(d) ? d : {};
    } catch {
      return {};
    }
  },

  save_prefs(prefs: Record<string, unknown>): void {
    try {
      localStorage.setItem(UiKit.PREFS_PATH, JSON.stringify(prefs, null, 2));
    } catch {
      /* privévenster of vol: dan niet bewaren */
    }
  },

  /** Volume 0 tot 1 op de hoofdbus (Godot: linear_to_db, dus de versterking is v). */
  apply_volume(v: number): void {
    Audio.master.gain.value = v <= 0.001 ? 0 : Math.max(v, 0.0001);
  },
};

let styled = false;

/** De gedeelde CSS van de schermen boven het canvas (één keer). */
export function ui_styles(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = `
.hh-layer { position: fixed; inset: 0; pointer-events: none; overflow: hidden; user-select: none; -webkit-user-select: none; }
.hh-label { position: absolute; white-space: pre; line-height: normal; pointer-events: none; }
.hh-stage { position: absolute; left: 0; top: 0; width: 1280px; height: 720px; transform-origin: 0 0; }
.hh-grid { position: absolute; width: max-content; display: grid; grid-template-columns: auto auto auto auto; column-gap: 22px; row-gap: 8px; align-items: start; }
.hh-grid .hh-label { position: static; line-height: 19px; }
.hh-menu { position: absolute; display: flex; flex-direction: column; gap: 6px; }
.hh-row { position: relative; width: 520px; pointer-events: auto; cursor: default; }
.hh-row .hh-label { transition: left .22s cubic-bezier(.215,.61,.355,1), color .22s; }
.hh-marker { position: absolute; left: 0; width: 5px; border-radius: 3px; background: ${UiKit.EXIT_GREEN}; box-shadow: 0 0 11px 4px ${UiKit.green(0.55)}; opacity: 0; transform: scaleY(.3); transition: opacity .22s, transform .22s; pointer-events: none; }
.hh-instant, .hh-instant * { transition: none !important; }
.hh-slider { position: absolute; width: 200px; height: 20px; pointer-events: auto; }
.hh-slider i { position: absolute; left: 0; top: 9px; height: 2px; border-radius: 1px; }
.hh-slider b { position: absolute; top: 4px; width: 12px; height: 12px; margin-left: -6px; border-radius: 50%; }
.hh-slider u { position: absolute; top: -1px; width: 22px; height: 22px; margin-left: -11px; border-radius: 50%; background: ${UiKit.green(0.18)}; }
`;
  document.head.appendChild(s);
}

/**
 * Godot: create_tween().tween_method(...) voor een waarde die geen CSS is (geluid, camera):
 * step(t) met t van 0 naar 1 (lineair) over dur seconden. Loopt ook als het spel stilstaat.
 */
export function tween(dur: number, step: (t: number) => void): Promise<void> {
  return new Promise((resolve) => {
    let t = 0;
    const p = {
      always: true,
      process: (dt: number) => {
        t += dt;
        const k = dur <= 0 ? 1 : Math.min(1, t / dur);
        step(k);
        if (k >= 1) {
          G.remove(p);
          resolve();
        }
      },
    };
    G.add(p);
  });
}

/** Godot: Tween.TRANS_SINE met EASE_IN_OUT */
export const sine_in_out = (t: number): number => 0.5 - 0.5 * Math.cos(Math.PI * t);
