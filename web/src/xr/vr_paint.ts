import { UiKit } from "../ui/ui_kit";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Tekenen op de schermen in de ruimte (VrPanel.painter). In Godot hangen de echte schermen in een
 * SubViewport; hier blijven ze HTML en worden ze elk beeld nagetekend op een canvas. Elke functie
 * geeft een korte beschrijving van wat ze tekende terug: verandert die niet, dan hoeft de textuur
 * niet opnieuw naar de GPU.
 */

const NIGHT_BACK = "rgba(3,4,5,0.82)";

/** Doorzichtigheid van een element, met alle ouders tot en met `stop` erbij. */
function opacity_of(el: Element, stop: Element): number {
  let a = 1;
  for (let e: Element | null = el; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden") return 0;
    a *= Number(cs.opacity);
    if (e === stop) break;
  }
  return a;
}

/**
 * Een menu (titelscherm, pauzemenu) zoals het in HTML staat: elke tekst, het groene streepje en
 * de schuiven op dezelfde plek, in dezelfde letter, kleur en doorzichtigheid. stage is de pagina
 * van 1280 x 720 (.hh-stage).
 */
export function paint_menu(ctx: CanvasRenderingContext2D, w: number, h: number, stage: HTMLElement | null): string {
  ctx.clearRect(0, 0, w, h);
  // Godot: _menu_back (UiKit.NIGHT, 0,82) achter het menu
  ctx.fillStyle = NIGHT_BACK;
  ctx.fillRect(0, 0, w, h);
  if (!stage || !stage.isConnected) return "leeg";
  const r0 = stage.getBoundingClientRect();
  if (r0.width <= 0) return "leeg";
  const sx = w / r0.width;
  const sy = h / r0.height;
  let sig = "";
  const els = stage.querySelectorAll<HTMLElement>(".hh-label, .hh-marker, .hh-slider i, .hh-slider b, .hh-slider u");
  for (const el of Array.from(els)) {
    const rc = el.getBoundingClientRect();
    if (rc.width <= 0 && rc.height <= 0) continue;
    const a = opacity_of(el, stage);
    if (a < 0.01) continue;
    const x = (rc.left - r0.left) * sx;
    const y = (rc.top - r0.top) * sy;
    const ew = rc.width * sx;
    const eh = rc.height * sy;
    const cs = getComputedStyle(el);
    ctx.globalAlpha = a;
    if (el.classList.contains("hh-label")) {
      const text = el.textContent ?? "";
      if (!text) continue;
      ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
      ctx.fillStyle = cs.color;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(text, x, y + eh * 0.5);
      sig += `${text}|${x | 0},${y | 0},${cs.color},${a.toFixed(2)};`;
    } else if (el.classList.contains("hh-marker")) {
      // het streepje van de nooduitgang, met zijn gloed
      ctx.fillStyle = cs.backgroundColor;
      ctx.shadowColor = UiKit.green(0.55);
      ctx.shadowBlur = 11;
      ctx.beginPath();
      ctx.roundRect(x, y, ew, eh, 3);
      ctx.fill();
      ctx.shadowBlur = 0;
      sig += `m${y | 0},${eh | 0},${a.toFixed(2)};`;
    } else {
      ctx.fillStyle = cs.backgroundColor;
      if (el.tagName === "I") ctx.fillRect(x, y, ew, eh);
      else {
        ctx.beginPath();
        ctx.ellipse(x + ew * 0.5, y + eh * 0.5, ew * 0.5, eh * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      sig += `s${x | 0},${y | 0},${ew | 0},${cs.backgroundColor};`;
    }
  }
  ctx.globalAlpha = 1;
  return sig;
}

/** Tekst over een paar regels binnen een breedte (Godot: autowrap). */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const t = line === "" ? word : line + " " + word;
      if (ctx.measureText(t).width > width && line !== "") {
        out.push(line);
        line = word;
      } else line = t;
    }
    out.push(line);
  }
  return out;
}

/**
 * De HUD (src/ui/hud.ts) op het scherm dat je blik volgt (1024 x 576): actie onder het midden,
 * staminalijn onderaan, verhaaltekst daarboven. De stip, het vignet en het zwart zitten in VR
 * niet hier maar in de bol om je ogen (vr_overlay).
 */
export function paint_hud(ctx: CanvasRenderingContext2D, w: number, h: number, hud: any): string {
  ctx.clearRect(0, 0, w, h);
  let sig = "";
  const font = UiKit.type_font();
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  // actie (E of Trekker)
  const prompt = String(hud._prompt?.textContent ?? "");
  if (prompt) {
    ctx.font = `20px ${font}`;
    ctx.fillStyle = UiKit.ink(0.85);
    ctx.fillText(prompt, w * 0.5, h * 0.5 + 26);
    sig += "p" + prompt;
  }
  // stamina
  const sb = hud._stamina_back as HTMLElement | undefined;
  const sa = sb ? Number(sb.style.opacity || 0) : 0;
  if (sb && sa > 0.01) {
    const fill = hud._stamina_fill as HTMLElement;
    const fw = parseFloat(fill.style.width) || 0;
    ctx.globalAlpha = sa;
    ctx.fillStyle = UiKit.ink(0.12);
    ctx.fillRect(w * 0.5 - 90, h - 48, 180, 2);
    ctx.fillStyle = fill.style.background || UiKit.ink(0.7);
    ctx.fillRect(w * 0.5 - 90, h - 48, fw, 2);
    ctx.globalAlpha = 1;
    sig += `s${fw},${sa}`;
  }
  // verhaaltekst (vaagt in en uit met een CSS-overgang: de berekende doorzichtigheid telt)
  const msg = hud._message as HTMLElement | undefined;
  if (msg && msg.textContent) {
    const a = Number(getComputedStyle(msg).opacity);
    if (a > 0.01) {
      ctx.font = `26px ${font}`;
      ctx.globalAlpha = a;
      const lines = wrap(ctx, msg.textContent, 900);
      let y = h - 150;
      for (const line of lines) {
        ctx.fillStyle = "rgba(0,0,0,0.8)";
        ctx.fillText(line, w * 0.5, y + 2);
        ctx.fillStyle = UiKit.INK;
        ctx.fillText(line, w * 0.5, y);
        y += 34;
      }
      ctx.globalAlpha = 1;
      sig += `m${msg.textContent}${a.toFixed(2)}`;
    }
  }
  // F1: cijfers
  if (hud.debug_visible && hud._debug?.textContent) {
    ctx.textAlign = "left";
    ctx.font = "13px ui-monospace, Consolas, monospace";
    ctx.fillStyle = "rgb(153,255,153)";
    let y = 10;
    for (const line of String(hud._debug.textContent).split("\n")) {
      ctx.fillText(line, 12, y);
      y += 18;
    }
    sig += "d" + hud._debug.textContent;
  }
  return sig;
}

/**
 * Om je pols, zoals een horloge (440 x 200): links het scherm van de radar, rechts op een
 * donker paneeltje de hulpmiddelen met hun knop.
 */
export function paint_wrist(ctx: CanvasRenderingContext2D, w: number, h: number, hud: any, player: any): string {
  ctx.clearRect(0, 0, w, h);
  let sig = "";
  if (player?.radar_on && hud._radar?.el) {
    ctx.drawImage(hud._radar.el as HTMLCanvasElement, 12, 12, 176, 176);
    // de radar draait: elk beeld nieuw
    sig += "r" + performance.now();
  }
  ctx.fillStyle = "rgba(3,5,4,0.85)";
  ctx.strokeStyle = UiKit.green(0.25);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(200, 12, 228, 176, 18);
  ctx.fill();
  ctx.stroke();
  const tools = hud._tools as HTMLElement | undefined;
  const rows = tools ? Array.from(tools.children) : [];
  const font = UiKit.type_font();
  ctx.font = `17px ${font}`;
  ctx.textBaseline = "middle";
  const lh = 24;
  let y = 100 - ((rows.length - 1) * lh) / 2;
  for (const row of rows) {
    const [a, b] = Array.from(row.children) as HTMLElement[];
    const text = a?.textContent ?? "";
    const key = b?.textContent ?? "";
    ctx.textAlign = "right";
    ctx.fillStyle = UiKit.green(0.85);
    ctx.fillText(key, 414, y);
    const kw = ctx.measureText(key).width;
    ctx.fillStyle = UiKit.ink(0.6);
    ctx.fillText(text, 414 - kw - 12, y);
    sig += text + key + ";";
    y += lh;
  }
  return sig;
}
