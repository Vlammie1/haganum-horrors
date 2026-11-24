/**
 * Het laadscherm (index.html, #load): het titelscherm voordat het wakker wordt. De titel staat al
 * op zijn plek, de stap typt zich op de plek van de ondertitel, en waar straks het menu komt vult
 * een TL-buis in het groen van de nooduitgang zich. Klaar: de buis flikkert aan en krimpt tot het
 * groene streepje voor "Spelen", en de wazige foto van de school wordt het echte beeld.
 */
const $ = (id: string) => document.getElementById(id);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

let typed = "";
let typing = 0;
let shown = 0;

function root(): HTMLElement | null {
  return $("load");
}

/** De stap letter voor letter typen (typemachine, zoals de rest van het spel). */
function typeText(text: string): void {
  if (text === typed) return;
  typed = text;
  const el = $("status");
  if (!el) return;
  const run = ++typing;
  let i = 0;
  const tick = () => {
    if (run !== typing) return;
    i++;
    el.textContent = text.slice(0, i);
    if (i < text.length) setTimeout(tick, 22);
  };
  el.textContent = "";
  tick();
}

export const Loader = {
  /** Staat het laadscherm er nog? (het titelscherm komt dan zonder zwart in beeld) */
  get active(): boolean {
    const r = root();
    return !!r && r.style.display !== "none";
  },

  /** Stap en voortgang (0 tot 1). */
  step(text: string, frac: number): void {
    typeText(text);
    const f = Math.max(shown, Math.min(1, frac));
    shown = f;
    const bar = $("bar");
    if (bar) bar.style.width = `${(f * 100).toFixed(1)}%`;
    const pct = $("pct");
    if (pct) pct.textContent = `${Math.round(f * 100)}%`;
  },

  /** Laden mislukt: zeggen wat je kunt doen (rood is fout). */
  fail(text: string): void {
    root()?.classList.add("fout");
    typing++;
    typed = text;
    const el = $("status");
    if (el) el.textContent = text;
  },

  /** Alles is binnen: de buis vol, en hij springt aan zoals een TL-buis. */
  async complete(): Promise<void> {
    const r = root();
    if (!r) return;
    // een fout die het laden niet tegenhield (bijvoorbeeld één geluid): toch gewoon door
    r.classList.remove("fout");
    this.step(typed, 1);
    await wait(260);
    r.classList.add("done", "lit");
    await wait(520);
  },

  /**
   * Weg met het laadscherm. Met het titelscherm eronder: de buis krimpt tot het groene streepje
   * van het menu en de foto wordt het echte beeld. Zonder titelscherm: rustig uitfaden.
   */
  async reveal(toTitle: boolean): Promise<void> {
    const r = root();
    if (!r) return;
    if (toTitle) {
      r.classList.add("collapse");
      await wait(80);
      r.classList.add("reveal");
      // het menu van het titelscherm verschijnt nu op dezelfde plek (TitleScreen: na het laadscherm)
      await wait(520);
      r.querySelectorAll<HTMLElement>(".t, .tube").forEach((e) => (e.style.transition = "opacity .25s"));
      r.querySelectorAll<HTMLElement>(".t, .tube").forEach((e) => (e.style.opacity = "0"));
      await wait(900);
    } else {
      r.classList.add("out");
      await wait(720);
    }
    r.style.display = "none";
  },
};

// een fout tijdens het laden: niet eeuwig een halve buis laten staan
const onError = () => {
  if (!Loader.active || root()?.classList.contains("done")) return;
  Loader.fail("Het laden is mislukt. Herlaad de pagina, of probeer een andere browser.");
};
addEventListener("error", onError);
addEventListener("unhandledrejection", onError);
