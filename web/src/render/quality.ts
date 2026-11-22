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
  bloom: boolean;
  /** grenzen voor de dynamische resolutie (realistische stijl) */
  minScale: number;
  maxScale: number;
  textures: boolean;
}

export const QUALITIES: Record<string, Quality> = {
  laag: { name: "laag", pool: 4, lampShadows: 0, lampShadowSize: 256, flashShadowSize: 512, moonShadow: 0, volSteps: 6, volShadow: 1, bloom: true, minScale: 0.45, maxScale: 0.8, textures: true },
  midden: { name: "midden", pool: 6, lampShadows: 0, lampShadowSize: 256, flashShadowSize: 1024, moonShadow: 1024, volSteps: 8, volShadow: 2, bloom: true, minScale: 0.55, maxScale: 1.0, textures: true },
  hoog: { name: "hoog", pool: 8, lampShadows: 1, lampShadowSize: 512, flashShadowSize: 1024, moonShadow: 2048, volSteps: 12, volShadow: 2, bloom: true, minScale: 0.6, maxScale: 1.0, textures: true },
  ultra: { name: "ultra", pool: 10, lampShadows: 2, lampShadowSize: 1024, flashShadowSize: 2048, moonShadow: 2048, volSteps: 20, volShadow: 2, bloom: true, minScale: 0.75, maxScale: 1.5, textures: true },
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
  let name = "hoog";
  if (/oculusbrowser|quest|pico/i.test(ua)) name = "laag";
  else if (/swiftshader|llvmpipe|software/.test(g)) name = "laag";
  else if (/mali|adreno|powervr|apple gpu/.test(g) || /CrOS/.test(ua)) name = "midden";
  else if (/intel|uhd|iris/.test(g)) name = "midden";
  else if (/rtx|radeon rx|rx [5-9]|apple m[2-9]/.test(g)) name = "ultra";
  if (xr && name === "ultra") name = "hoog";
  return { quality: QUALITIES[name], gpu };
}
