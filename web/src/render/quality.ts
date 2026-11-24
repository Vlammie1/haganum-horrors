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
}

export const QUALITIES: Record<string, Quality> = {
  laag: { name: "laag", pool: 4, lampShadows: 0, lampShadowSize: 256, flashShadowSize: 512, moonShadow: 0, volSteps: 5, volShadow: 1, bloom: false, ssao: false, minScale: 0.35, maxScale: 0.8, textures: false, bump: false, fogLamps: 4, startScale: 0.5 },
  midden: { name: "midden", pool: 6, lampShadows: 0, lampShadowSize: 256, flashShadowSize: 1024, moonShadow: 1024, volSteps: 8, volShadow: 2, bloom: true, ssao: true, minScale: 0.5, maxScale: 1.0, textures: true, bump: true, fogLamps: 6, startScale: 0.7 },
  hoog: { name: "hoog", pool: 8, lampShadows: 1, lampShadowSize: 512, flashShadowSize: 1024, moonShadow: 2048, volSteps: 12, volShadow: 2, bloom: true, ssao: true, minScale: 0.6, maxScale: 1.0, textures: true, bump: true, fogLamps: 10, startScale: 0.85 },
  ultra: { name: "ultra", pool: 10, lampShadows: 2, lampShadowSize: 1024, flashShadowSize: 2048, moonShadow: 2048, volSteps: 20, volShadow: 2, bloom: true, ssao: true, minScale: 0.75, maxScale: 1.5, textures: true, bump: true, fogLamps: 12, startScale: 1.0 },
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
  if (forced && QUALITIES[forced]) return { quality: QUALITIES[forced], gpu };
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
  return { quality: QUALITIES[name], gpu };
}
