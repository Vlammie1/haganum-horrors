/**
 * Kwaliteitsniveaus. Alle effecten bestaan op elk niveau; alleen hoeveel werk ze kosten verschilt.
 * Het spel kiest zelf een niveau (op grond van de GPU) en past daarna de resolutie per frame aan
 * om de framerate vast te houden. ?q=laag|midden|hoog|ultra in de URL kiest zelf.
 */
export interface Quality {
  name: string;
  /** echte lichtbronnen tegelijk */
  pool: number;
  /** daarvan met schaduw (kubusschaduw, duur) */
  lampShadows: number;
  lampShadowSize: number;
  flashShadowSize: number;
  /** maanschaduw: maanlicht valt alleen door ramen naar binnen, met lichtbundels in de mist */
  moonShadow: number;
  /** stappen door de mist per pixel */
  volSteps: number;
  /** 0 = geen schaduw in de mist, 1 = zaklamp, 2 = zaklamp en maan */
  volShadow: number;
  /** glow (Godot: Environment.glow_*) */
  bloom: boolean;
  /** SSAO op halve resolutie in de nabewerking */
  ssao: boolean;
  /** grenzen voor de dynamische resolutie (realistische stijl) */
  minScale: number;
  maxScale: number;
  textures: boolean;
  /** reliëf (bump) in de muurshader */
  bump: boolean;
  /** lampen met gloed in de mist (per pixel uitgerekend) */
  fogLamps: number;
  /** eerste stap van de dynamische resolutie */
  startScale: number;
  /** zachte schaduwrand (17 keer uitlezen per licht per pixel) in plaats van 4 keer (src/render/shadows.ts) */
  softShadows: boolean;
  /** textures scherp onder een schuine hoek (anisotroop; traag op Intel- en telefoonchips) */
  fine: boolean;
  /** met de lichtkaart: van zoveel lampen de glans op gladde vloeren en tegels */
  glans: number;
}

/**
 * Met het vooraf uitgerekende licht (render/lightmap.ts) hoeven er geen lampen, maanschaduw en SSAO
 * per pixel meer bij: die zitten in de kaart, op elke kwaliteit. De pool is dan alleen nog voor het
 * monster, posters en glas.
 */
export function withLightmap(q: Quality): Quality {
  return { ...q, pool: 3, lampShadows: 0, moonShadow: 0, ssao: false, volShadow: Math.min(1, q.volShadow), softShadows: false, textures: true, bump: q.name !== "laag", minScale: Math.min(q.minScale, 0.5), maxScale: Math.max(1, q.maxScale), startScale: Math.max(0.6, q.startScale), bloom: true, flashShadowSize: Math.min(1024, q.flashShadowSize), volSteps: Math.min(12, q.volSteps) };
}

export const QUALITIES: Record<string, Quality> = {
  laag: { name: "laag", pool: 4, lampShadows: 0, lampShadowSize: 256, flashShadowSize: 512, moonShadow: 0, volSteps: 5, volShadow: 1, bloom: false, ssao: false, minScale: 0.35, maxScale: 0.8, textures: false, bump: false, fogLamps: 4, startScale: 0.5, softShadows: false, fine: false, glans: 0 },
  midden: { name: "midden", pool: 6, lampShadows: 0, lampShadowSize: 256, flashShadowSize: 1024, moonShadow: 1024, volSteps: 8, volShadow: 2, bloom: true, ssao: true, minScale: 0.5, maxScale: 1.0, textures: true, bump: true, fogLamps: 6, startScale: 0.7, softShadows: false, fine: false, glans: 1 },
  hoog: { name: "hoog", pool: 8, lampShadows: 1, lampShadowSize: 512, flashShadowSize: 1024, moonShadow: 2048, volSteps: 12, volShadow: 2, bloom: true, ssao: true, minScale: 0.6, maxScale: 1.0, textures: true, bump: true, fogLamps: 10, startScale: 0.85, softShadows: true, fine: true, glans: 2 },
  ultra: { name: "ultra", pool: 10, lampShadows: 2, lampShadowSize: 1024, flashShadowSize: 2048, moonShadow: 2048, volSteps: 20, volShadow: 2, bloom: true, ssao: true, minScale: 0.75, maxScale: 1.5, textures: true, bump: true, fogLamps: 12, startScale: 1.0, softShadows: true, fine: true, glans: 3 },
};

export const QUALITY_ORDER = ["laag", "midden", "hoog", "ultra"];

/** Eerste schatting uit de naam van de GPU. Daarna stuurt de framerate bij. */
export function detectQuality(gl: WebGL2RenderingContext | WebGLRenderingContext, xr: boolean): { quality: Quality; gpu: string } {
  const params = new URLSearchParams(location.search);
  let gpu = "onbekend";
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch {
    /* sommige browsers geven de naam niet */
  }
  const forced = params.get("q");
  if (forced && QUALITIES[forced]) return { quality: withOverrides(QUALITIES[forced], params), gpu };
  // zelf gekozen in het spel (pauzemenu of F7): bewaard bij de instellingen (UiKit.PREFS_PATH)
  const saved = savedQuality();
  if (saved && !xr) return { quality: withOverrides(QUALITIES[saved], params), gpu };
  const g = gpu.toLowerCase();
  const ua = navigator.userAgent;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const weakPc = (nav.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory || 8) <= 4;
  let name = "hoog";
  // goedkope chromebooks, telefoons, tablets, software-rendering en Quest: altijd de lichtste stand
  if (/oculusbrowser|quest|pico/i.test(ua)) name = "laag";
  else if (/swiftshader|llvmpipe|software/.test(g)) name = "laag";
  else if (/mali|adreno|powervr|apple gpu|videocore|tegra/.test(g) || /CrOS|Android/.test(ua)) name = "laag";
  else if (/uhd|hd graphics|intel\(r\) hd|gma/.test(g)) name = "laag";
  else if (/intel|iris/.test(g)) name = weakPc ? "laag" : "midden";
  else if (weakPc) name = "midden";
  else if (/rtx|radeon rx|rx [5-9]|apple m[2-9]/.test(g)) name = "ultra";
  if (xr && name === "ultra") name = "hoog";
  return { quality: withOverrides(QUALITIES[name], params), gpu };
}

function savedQuality(): string | null {
  try {
    const q = JSON.parse(localStorage.getItem("hh_instellingen") || "{}").quality;
    return typeof q === "string" && QUALITIES[q] ? q : null;
  } catch {
    return null;
  }
}

/** Meten: losse onderdelen van een niveau aanpassen, ?qset=bump:0,pool:4,volSteps:5 */
function withOverrides(q: Quality, params: URLSearchParams): Quality {
  const set = params.get("qset");
  if (!set) return q;
  const out = { ...q } as Record<string, unknown>;
  for (const part of set.split(",")) {
    const [k, v] = part.split(":");
    if (!(k in out)) continue;
    out[k] = typeof out[k] === "boolean" ? v === "1" || v === "true" : Number(v);
  }
  return out as unknown as Quality;
}
