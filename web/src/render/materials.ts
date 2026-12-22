import * as THREE from "three";
import type { Dict } from "../engine/pack";
import { injectVolume, volumeDefines } from "./volumetric";

/**
 * Alle oppervlakken van het gebouw gebruiken één materiaal met één shader. Welk patroon en
 * welke kleuren een hoekpunt krijgt, staat in een tabel (een kleine textuur) op het
 * materiaalnummer van dat hoekpunt. Zo tekent de GPU het hele gebouw met een handvol draw calls.
 */
export const PATTERNS: Record<string, number> = {
  plaster: 0, stone: 1, wainscot: 2, planks: 3, checker: 4, brick: 5, hall: 6, paint: 7, cross: 8, marble: 9,
};
/** Geen procedureel patroon: een gewoon StandardMaterial3D uit Godot (kleur, ruwheid, metaal, gloed). */
export const PATTERN_PLAIN = 20;
/** Het gloeiende deel van een lamp: kleur en sterkte per lamp uit uLampTex (FlickerLight._mat). */
export const PATTERN_LAMP = 21;

const TEXELS_PER_MAT = 8;
const MAX_MATS = 2048;
export const MAX_LAMPS = 1024;

/** Kleur uit Godot (sRGB, zoals in de scripts en materials.json) naar de lineaire werkruimte. */
export function srgb(v: unknown, fb = "#c8bc9c"): THREE.Color {
  if (Array.isArray(v)) return new THREE.Color().setRGB(Number(v[0]), Number(v[1]), Number(v[2]), THREE.SRGBColorSpace);
  return new THREE.Color(typeof v === "string" ? v : fb);
}

/**
 * Alle materialen van de geëxporteerde wereld in één tabel (een kleine textuur): het nummer per
 * hoekpunt wijst een rij aan. Zo tekent de GPU het hele gebouw met één shader en een paar draw calls.
 * Rij i is materiaal i uit world.pack (de nummers in de hoekpunten).
 */
export class MaterialRegistry {
  table = new Float32Array(MAX_MATS * TEXELS_PER_MAT * 4);
  tableTex: THREE.DataTexture;
  /** textuur-id (map in assets/textures) -> laag in de textuurarray */
  texLayers = new Map<string, number>();
  /** per lamp: kleur x sterkte (rgb) en hoe fel de lamp brandt (a, 0..1) */
  lampData = new Float32Array(MAX_LAMPS * 4);
  lampTex: THREE.DataTexture;
  /** materiaalnamen per rij (gebouwmaterialen), voor dag en nacht */
  names: string[] = [];
  defs: Dict[] = [];
  errors: string[] = [];

  constructor(materials: Dict[] = []) {
    this.tableTex = new THREE.DataTexture(this.table, TEXELS_PER_MAT, MAX_MATS, THREE.RGBAFormat, THREE.FloatType);
    this.tableTex.magFilter = THREE.NearestFilter;
    this.tableTex.minFilter = THREE.NearestFilter;
    this.lampTex = new THREE.DataTexture(this.lampData, MAX_LAMPS, 1, THREE.RGBAFormat, THREE.FloatType);
    this.lampTex.magFilter = this.lampTex.minFilter = THREE.NearestFilter;
    materials.forEach((m, i) => this.load(i, m));
    this.tableTex.needsUpdate = true;
  }

  private load(id: number, m: Dict): void {
    this.defs[id] = m;
    if (id >= MAX_MATS) {
      this.errors.push(`Te veel materialen (${id})`);
      return;
    }
    if (m.type === "surface") {
      this.names[id] = String(m.name);
      this.write(id, m.def || {}, Number(m.pattern ?? 0), Number(m.motif_kind ?? 0));
    } else if (m.type === "lamp") {
      this.names[id] = "";
      this.put(id, 0, 0.9, 0.88, 0.8, PATTERN_LAMP);
      this.put(id, 4, 1, 1, 1, 0.5);
    } else {
      this.names[id] = "";
      this.writePlain(id, m);
    }
  }

  private put(id: number, i: number, a: number, b: number, c: number, d: number): void {
    const o = id * TEXELS_PER_MAT * 4 + i * 4;
    this.table[o] = a; this.table[o + 1] = b; this.table[o + 2] = c; this.table[o + 3] = d;
  }

  /** StandardMaterial3D: rij 0 kleur, 1 gloed en metaal, 2 vlaggen, 4.w ruwheid. */
  private writePlain(id: number, m: Dict): void {
    const c = srgb(m.color, "#cccccc");
    this.put(id, 0, c.r, c.g, c.b, PATTERN_PLAIN);
    const e = m.emit ? srgb(m.emit).multiplyScalar(Number(m.emit_e ?? 1)) : new THREE.Color(0, 0, 0);
    this.put(id, 1, e.r, e.g, e.b, Number(m.metal ?? 0));
    this.put(id, 2, m.unshaded ? 1 : 0, m.vcol ? 1 : 0, 0, 0);
    this.put(id, 4, 1, 1, 1, Number(m.rough ?? 1));
    this.put(id, 5, 0, 0, 0, -1);
    this.put(id, 6, -1, 1, 0, 1);
  }

  private layer(asset: unknown): number {
    if (typeof asset !== "string" || !asset) return -1;
    let l = this.texLayers.get(asset);
    if (l === undefined) {
      l = this.texLayers.size;
      this.texLayers.set(asset, l);
    }
    return l;
  }

  /** Gebouwmateriaal (shaders/surface.gdshader): dezelfde velden als in data/materials.json. */
  write(id: number, d: Dict, pattern: number, motif: number): void {
    const f = (v: unknown, fb: number) => (typeof v === "number" ? v : fb);
    const base = srgb(d.base, "#c8bc9c"), acc = srgb(d.accent, "#4f6b5c"), gr = srgb(d.grout, "#8d8a7c");
    const mo = srgb(d.motif, "#a0663a"), rail = srgb(d.rail, "#e9e5da");
    this.put(id, 0, base.r, base.g, base.b, pattern);
    this.put(id, 1, acc.r, acc.g, acc.b, f(d.tile_size, 0.15));
    this.put(id, 2, gr.r, gr.g, gr.b, f(d.wainscot_height, 1.5));
    this.put(id, 3, mo.r, mo.g, mo.b, f(d.motif_strength, 0));
    this.put(id, 4, rail.r, rail.g, rail.b, f(d.roughness, 0.85));
    this.put(id, 5, f(d.grime, 0.35), f(d.emission, 0), f(d.bump, 1), this.layer(d.pbr));
    this.put(id, 6, this.layer(d.pbr2), f(d.pbr_scale, 1), d.pbr_mode === "full" ? 1 : 0, f(d.pbr_strength, 1));
    this.put(id, 7, f(d.normal_strength, 1), motif, 0.5, 0);
  }

  /** Gemiddelde helderheid van de textuur van elk materiaal (na het laden van de textures). */
  setTextureMeans(mean: Map<number, number>): void {
    this.names.forEach((n, id) => {
      if (!n) return;
      const o = id * TEXELS_PER_MAT * 4;
      const m = mean.get(this.table[o + 5 * 4 + 3]);
      if (m !== undefined) this.table[o + 7 * 4 + 2] = Math.max(0.05, m);
    });
    this.tableTex.needsUpdate = true;
  }

  /** Ramen en glas-in-lood: overdag licht, 's nachts donker (BuildingBuilder.set_daylight). */
  setDaylight(day: boolean): void {
    this.names.forEach((n, id) => {
      if (!n) return;
      if (n === "nachtglas" || n === "lichtstraat") {
        const c = srgb(day ? "#e4ecf5" : "#1c2433");
        this.put(id, 0, c.r, c.g, c.b, this.table[id * TEXELS_PER_MAT * 4 + 3]);
        this.table[id * TEXELS_PER_MAT * 4 + 5 * 4 + 1] = day ? 2.5 : 0.25;
      } else if (n === "glas_in_lood") {
        this.table[id * TEXELS_PER_MAT * 4 + 5 * 4 + 1] = day ? 1.1 : 0.06;
      }
    });
    this.tableTex.needsUpdate = true;
  }

  /** Lamp i: kleur (lineair) x gloed, en of hij aan is. */
  setLamp(i: number, color: THREE.Color, emission: number, on: boolean): void {
    const o = i * 4;
    this.lampData[o] = color.r * emission;
    this.lampData[o + 1] = color.g * emission;
    this.lampData[o + 2] = color.b * emission;
    this.lampData[o + 3] = on ? 1 : 0;
    this.lampDirty = true;
  }

  lampDirty = false;

  flushLamps(): void {
    if (this.lampDirty) {
      this.lampTex.needsUpdate = true;
      this.lampDirty = false;
    }
  }

  castsShadow(_name: string): boolean {
    return true;
  }
}

/** Tegelbare ruis (fbm) in één textuur: één opzoeking in plaats van 12 ruisberekeningen per pixel. */
export function makeNoiseTexture(size = 256, period = 32): THREE.DataTexture {
  const hash = (x: number, y: number, seed: number) => {
    const v = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  // waardenruis die naadloos herhaalt over p roostercellen
  const vnoise = (x: number, y: number, p: number, seed: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const h = (a: number, b: number) => hash(((a % p) + p) % p, ((b % p) + p) % p, seed);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0, amp = 0.5;
      for (let o = 0; o < 4; o++) {
        const p = period << o;
        v += amp * vnoise((x / size) * p, (y / size) * p, p, o);
        amp *= 0.5;
      }
      const i = (y * size + x) * 4;
      data[i] = Math.round((v / 0.9375) * 255);
      data[i + 1] = data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Lege textuurarray tot de echte textures binnen zijn (die laden na het eerste beeld). */
function emptyArray(): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(new Uint8Array([128, 128, 255, 200]), 1, 1, 1);
  t.needsUpdate = true;
  return t;
}

export const surfaceUniforms = {
  uMatTable: { value: null as THREE.Texture | null },
  uLampTex: { value: null as THREE.Texture | null },
  uNoise: { value: null as THREE.Texture | null },
  uTexAlbedo: { value: emptyArray() as THREE.Texture },
  uTexNormal: { value: emptyArray() as THREE.Texture },
  uTexReady: { value: 0 },
  uFine: { value: 1 },
  /** Godot: global uniform psx_snap (texels per meter in de enge stijl, anders 0) */
  uPsxSnap: { value: 0 },
  /** Godot: global uniform psx_vertex (schermraster voor de hoekpunten, anders 0) */
  uPsxVertex: { value: 0 },
  /** breedte / hoogte van het 3D-beeld (Godot: VIEWPORT_SIZE.x / VIEWPORT_SIZE.y) */
  uAspect: { value: 16 / 9 },
};

export const SURFACE_VERTEX_PARS = /* glsl */ `
attribute vec4 aMat;
attribute vec4 aCol;
varying vec3 vWPos;
varying vec3 vWNrm;
varying vec4 vCol;
flat varying float vMatId;
flat varying float vLamp;
varying float vFloorY;
uniform float uPsxVertex;
uniform float uAspect;
`;

// aMat: materiaal, vloerhoogte x 100, lampnummer + 1 (uit world.pack, zie web_export.gd)
export const SURFACE_VERTEX = /* glsl */ `
	vec4 hhL = vec4(transformed, 1.0);
	vec3 hhN = objectNormal;
#ifdef USE_BATCHING
	hhL = batchingMatrix * hhL;
	hhN = mat3(batchingMatrix) * hhN;
#endif
#ifdef USE_INSTANCING
	hhL = instanceMatrix * hhL;
	hhN = mat3(instanceMatrix) * hhN;
#endif
	vec4 hhW = modelMatrix * hhL;
	vWPos = hhW.xyz;
	vWNrm = normalize(mat3(modelMatrix) * hhN);
	vMatId = aMat.x;
	vFloorY = aMat.y * 0.01;
	vLamp = aMat.z;
	vCol = aCol;
	// enge stijl: hoekpunten springen naar een grof schermraster (wiebelende geometrie)
	if (uPsxVertex > 0.0 && gl_Position.w > 0.0) {
		vec2 hhRes = vec2(uPsxVertex * uAspect, uPsxVertex) * 0.5;
		gl_Position.xy = floor(gl_Position.xy / gl_Position.w * hhRes + 0.5) / hhRes * gl_Position.w;
	}
`;

export const SURFACE_FRAGMENT_PARS = /* glsl */ `
precision highp sampler2DArray;
varying vec3 vWPos;
varying vec3 vWNrm;
varying vec4 vCol;
flat varying float vMatId;
flat varying float vLamp;
varying float vFloorY;
uniform sampler2D uMatTable;
uniform sampler2D uLampTex;
uniform sampler2D uNoise;
uniform sampler2DArray uTexAlbedo;
uniform sampler2DArray uTexNormal;
uniform float uTexReady;
uniform float uPsxSnap;

vec4 hhM(int i) { return texelFetch(uMatTable, ivec2(i, int(vMatId + 0.5)), 0); }
float hhHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hhNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hhHash(i), hhHash(i + vec2(1.0, 0.0)), f.x), mix(hhHash(i + vec2(0.0, 1.0)), hhHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// fbm van Godot (vier octaven waardenruis, bereik 0..0.9375) uit één tegelbare textuur.
// Met vooraf berekende afgeleiden: zo mag de opzoeking binnen een tak per materiaal staan
// (de D3D-compiler maakt van een tak met afgeleiden anders een vlakke reeks: alle takken altijd).
// Zelf het mipniveau uitrekenen en textureLod: op Intel- en telefoonchips is textureGrad twee tot
// vier keer zo traag, en ruis heeft geen anisotropie nodig.
float hhFbm(vec2 p, vec2 dx, vec2 dy) { return textureLod(uNoise, p / 32.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)) * 64.0 + 1e-8)).r * 0.9375; }
#if HH_FINE
// scherp onder een schuine hoek (anisotroop)
uniform float uFine; // de regelaar (post.ts) kan het uitzetten als het beeld te traag is
#define hhTex(t, p, dx, dy) (uFine > 0.5 ? textureGrad(t, p, dx, dy) : textureLod(t, p, hhLod))
#else
#define hhTex(t, p, dx, dy) textureLod(t, p, hhLod)
#endif
float hhFbmL(vec2 p) { return textureLod(uNoise, p / 32.0, 0.0).r * 0.9375; }
float hhGrout(vec2 cell, float width) {
	vec2 f = fract(cell);
	vec2 d = min(f, 1.0 - f);
	return smoothstep(width * 0.5, width, min(d.x, d.y));
}
`;

// shaders/surface.gdshader van het Godot-spel, regel voor regel (zelfde patronen en getallen).
// Alle afgeleiden (dFdx/dFdy) staan buiten de takken per materiaal; in de takken alleen
// textureGrad en textureLod.
export const SURFACE_FRAGMENT = /* glsl */ `
	vec4 m0 = hhM(0), m1 = hhM(1), m2 = hhM(2), m4 = hhM(4);
	int pattern = int(m0.w + 0.5);
	float metal = 0.0;
	float rough = m4.w;
	float relief = 0.0;   // hoogte in meters, voor voegen en randen
	float bump_strength = 0.0;
	vec3 hhEmission;
	vec3 hhWorldN = normalize(vWNrm);

	vec3 an = abs(vWNrm);
	bool is_floor = an.y > 0.5;
	vec2 uv; vec3 ax_u; vec3 ax_v;
	if (is_floor) { uv = vWPos.xz; ax_u = vec3(1.0, 0.0, 0.0); ax_v = vec3(0.0, 0.0, 1.0); }
	else if (an.x > an.z) { uv = vec2(vWPos.z, vWPos.y); ax_u = vec3(0.0, 0.0, 1.0); ax_v = vec3(0.0, 1.0, 0.0); }
	else { uv = vec2(vWPos.x, vWPos.y); ax_u = vec3(1.0, 0.0, 0.0); ax_v = vec3(0.0, 1.0, 0.0); }
	vec2 dux = dFdx(uv), duy = dFdy(uv);

	if (pattern >= ${PATTERN_PLAIN}) {
		// gewoon Godot-materiaal (StandardMaterial3D) of het gloeiende deel van een lamp
		vec3 c = m0.rgb;
		if (m2.y > 0.5) c *= vCol.rgb;
		vec3 em = m1.rgb;
		metal = m1.w;
		if (pattern == ${PATTERN_LAMP}) {
			vec4 ls = texelFetch(uLampTex, ivec2(int(vLamp + 0.5) - 1, 0), 0);
			c = ls.a > 0.5 ? vec3(0.787, 0.745, 0.604) : vec3(0.033);
			em = ls.rgb;
		}
		if (m2.x > 0.5) { em += c; c = vec3(0.0); }
		diffuseColor.rgb = c;
		hhEmission = em;
	} else {
	vec4 m3 = hhM(3), m5 = hhM(5), m6 = hhM(6), m7 = hhM(7);
	vec3 base_color = m0.rgb, accent_color = m1.rgb, grout_color = m2.rgb, motif_color = m3.rgb, rail_color = m4.rgb;
	float tile_size = m1.w, wainscot_height = m2.w, motif_strength = m3.w;
	float grime = m5.x, emission_strength = m5.y;
	bump_strength = m5.z;
	int motif_kind = int(m7.y + 0.5);
	vec2 tuv = uv / m6.y;
	if (uPsxSnap > 0.0) uv = floor(uv * uPsxSnap) / uPsxSnap;
	float local_y = vWPos.y - vFloorY;

	vec3 col = base_color;
	float dark_tile = 0.0;
	float big = hhFbm(uv * 0.9, dux * 0.9, duy * 0.9);
	// met een echte textuur eroverheen zie je de fijne korrel niet
	bool photo = uTexReady > 0.5 && m5.w >= 0.0;
	float fine = photo ? 0.5 : hhFbm(uv * 9.0, dux * 9.0, duy * 9.0);

	if (pattern == 0 || pattern == 7) {
		float k = pattern == 0 ? 0.12 : 0.05;
		col *= 1.0 - k + k * 2.0 * big;
		col *= 0.94 + 0.06 * fine;
	} else if (pattern == 1) {
		vec2 b = uv / vec2(0.6, 0.3);
		b.x += step(1.0, mod(floor(b.y), 2.0)) * 0.5;
		float g = hhGrout(b, 0.06);
		col *= 0.88 + 0.16 * hhHash(floor(b));
		col *= 0.9 + 0.1 * fine;
		col = mix(grout_color, col, g);
		relief = g * 0.004;
	} else if (pattern == 2) {
		float top = wainscot_height;
		if (local_y < top) {
			vec2 t = uv / tile_size;
			float g = hhGrout(t, 0.07);
			float tint = hhHash(floor(t));
			vec3 tile = accent_color * (0.94 + 0.1 * tint);
			vec2 f = fract(t) - 0.5;
			float lf = length(f);
			if (motif_kind == 1) {
				// achtpuntige ster (vierkant plus ruit) op de even tegels, klein rozetje op de oneven
				vec2 a = abs(f);
				float star = 1.0 - smoothstep(0.2, 0.23, min(max(a.x, a.y), (a.x + a.y) * 0.7071));
				float hole = 1.0 - smoothstep(0.06, 0.08, lf);
				float alt = mod(floor(t.x) + floor(t.y), 2.0);
				float ros = (1.0 - smoothstep(0.1, 0.12, lf)) * smoothstep(0.04, 0.05, lf);
				float ring = smoothstep(0.03, 0.0, abs(lf - 0.36)) * 0.6;
				float mm = alt < 0.5 ? max(star - hole * 0.7, ring) : max(ros, ring);
				tile = mix(tile, alt < 0.5 ? motif_color : mix(motif_color, vec3(0.45, 0.5, 0.55), 0.6), mm * motif_strength);
			} else if (motif_kind == 2) {
				// Delfts: vierpas over vier tegels, wit met een gele rozet, daaromheen dicht blauw met witte bloempjes
				vec2 c = fract(t * 0.5) * 2.0 - 1.0;
				vec2 ac = abs(c);
				float lc = length(c);
				float lobe = min(min(length(ac - vec2(0.42, 0.0)), length(ac - vec2(0.0, 0.42))), lc + 0.12) - 0.4;
				float inside = 1.0 - smoothstep(-0.02, 0.02, lobe);
				float edge = 1.0 - smoothstep(0.0, 0.05, abs(lobe + 0.03));
				vec2 g2 = fract(t * 3.0) - 0.5;
				float dots = 1.0 - smoothstep(0.14, 0.22, length(g2));
				float petals = 0.5 + 0.5 * cos(atan(c.y, c.x) * 8.0);
				float rose = 1.0 - smoothstep(0.18 + 0.08 * petals, 0.24 + 0.08 * petals, lc);
				float heart = 1.0 - smoothstep(0.06, 0.09, lc);
				// ook een rozet op de hoeken van het raster (tussen de vierpassen)
				float corner = 1.0 - smoothstep(0.16, 0.22, length(ac - 1.0));
				vec3 white = vec3(0.93, 0.92, 0.86);
				vec3 yellow = vec3(0.86, 0.66, 0.22);
				vec3 outside = mix(motif_color, white, dots * 0.45);
				vec3 inner = mix(mix(white, motif_color, 0.4 * (1.0 - smoothstep(0.3, 0.5, lc))), yellow, rose * 0.9);
				inner = mix(inner, motif_color, heart);
				vec3 dec = mix(outside, inner, inside);
				dec = mix(dec, motif_color * 0.8, edge);
				dec = mix(dec, yellow * 0.9, corner * 0.8);
				tile = mix(tile, dec * (0.95 + 0.08 * tint), motif_strength);
			} else {
				// ruit in het midden en kwartcirkels in de hoeken (vormt cirkels over vier tegels)
				float diamond = 1.0 - smoothstep(0.16, 0.2, abs(f.x) + abs(f.y));
				float ring = length(abs(f) - 0.5);
				float corner = smoothstep(0.2, 0.17, ring) * smoothstep(0.08, 0.11, ring);
				float petals = 1.0 - smoothstep(0.03, 0.05, abs(abs(f.x) - abs(f.y))) * step(lf, 0.3) * step(0.2, abs(f.x) + abs(f.y));
				float mm = max(max(diamond, corner), (1.0 - petals) * 0.7);
				tile = mix(tile, motif_color, mm * motif_strength);
			}
			if (local_y > top - 0.1) {
				// geglazuurde randtegel
				tile = motif_kind == 2 ? mix(motif_color, vec3(0.05), 0.55) : (motif_kind == 1 ? accent_color * 0.9 : mix(accent_color, motif_color, 0.6 * motif_strength + 0.2));
				g = hhGrout(vec2(uv.x / 0.3, (local_y - top) / 0.1), 0.08);
			} else if (local_y < 0.12) {
				tile = accent_color * 0.45;
			}
			col = mix(grout_color, tile, g);
			rough = mix(0.6, 0.12, g);
			relief = g * 0.003 + (1.0 - smoothstep(0.0, 0.5, lf)) * 0.0008;
		} else if (local_y < top + 0.06) {
			col = rail_color; rough = 0.5; relief = 0.01;
		} else {
			col *= 0.94 + 0.06 * big;
			col *= 0.97 + 0.03 * fine;
		}
	} else if (pattern == 3) {
		// planken: lengte langs de eerste as
		float board_w = 0.14;
		float row = floor(uv.y / board_w);
		float offs = hhHash(vec2(row, 3.1)) * 3.0;
		float seg = floor((uv.x + offs) / 1.8);
		float grain = hhNoise(vec2((uv.x + offs) * 1.2, uv.y * 60.0));
		col *= 0.75 + 0.3 * hhHash(vec2(row, seg));
		col *= 0.85 + 0.2 * grain;
		float edge = min(fract(uv.y / board_w), 1.0 - fract(uv.y / board_w));
		float edge2 = min(fract((uv.x + offs) / 1.8), 1.0 - fract((uv.x + offs) / 1.8)) * 1.8 / board_w;
		col *= mix(0.45, 1.0, smoothstep(0.0, 0.06, min(edge, edge2)));
		relief = smoothstep(0.0, 0.04, min(edge, edge2)) * 0.002;
	} else if (pattern == 4) {
		vec2 t = uv / tile_size;
		float g = hhGrout(t, 0.05);
		vec3 tile = mix(base_color, accent_color, mod(floor(t.x) + floor(t.y), 2.0));
		tile *= 0.92 + 0.12 * hhHash(floor(t));
		col = mix(grout_color, tile, g);
		rough = mix(0.8, 0.45, g);
		relief = g * 0.003;
	} else if (pattern == 5) {
		vec2 b = uv / vec2(0.22, 0.065);
		b.x += step(1.0, mod(floor(b.y), 2.0)) * 0.5;
		float g = hhGrout(b, 0.12);
		col *= 0.8 + 0.3 * hhHash(floor(b));
		col = mix(grout_color, col, g);
		relief = g * 0.008;
	} else if (pattern == 6) {
		// grote cementtegels in een ruitpatroon met een donkere rand
		vec2 t = uv / tile_size;
		vec2 f = fract(t) - 0.5;
		float diamond = abs(f.x) + abs(f.y);
		float g = hhGrout(t, 0.03);
		vec3 tile = diamond < 0.32 ? accent_color : base_color;
		if (diamond > 0.36 && diamond < 0.4) tile = grout_color;
		tile *= 0.92 + 0.1 * hhHash(floor(t));
		col = mix(grout_color * 0.7, tile, g);
		rough = 0.4;
		relief = g * 0.002;
	} else if (pattern == 8) {
		vec2 t = uv / tile_size;
		vec2 id = floor(t);
		float g = hhGrout(t, 0.05);
		// plus-vormen van vijf tegels op een verspringend raster
		vec2 c1 = mod(id, 6.0) - 2.0;
		vec2 c2 = mod(id + 3.0, 6.0) - 2.0;
		float p1 = float((c1.x == 0.0 && abs(c1.y) <= 1.0) || (c1.y == 0.0 && abs(c1.x) <= 1.0));
		float p2 = float((c2.x == 0.0 && abs(c2.y) <= 1.0) || (c2.y == 0.0 && abs(c2.x) <= 1.0));
		vec3 tile = mix(base_color, accent_color, max(p1, p2));
		tile *= 0.94 + 0.1 * hhHash(id);
		col = mix(grout_color, tile, g);
		rough = mix(0.8, 0.35, g);
		relief = g * 0.003;
	} else if (pattern == 9 || pattern == 10) {
		vec2 t, id;
		float g;
		if (pattern == 9) {
			// rechthoekige stroken zwart en wit, per rij verspringend
			t = uv / vec2(tile_size * 2.0, tile_size);
			t.x += hhHash(vec2(floor(t.y), 1.7)) * 2.0;
			id = floor(t);
			g = hhGrout(t, 0.035);
			dark_tile = step(0.5, hhHash(id + 3.3));
			rough = 0.25;
		} else {
			// grijs en wit marmer: witte tegels in paren die per rij een tegel opschuiven (trapjes);
			// op een groter raster wisselt het patroon van richting, zodat het geen strepen worden
			t = uv / tile_size;
			id = floor(t);
			g = hhGrout(t, 0.025);
			float w = step(mod(id.x + id.y, 4.0), 1.5);
			if (mod(floor(id.x / 8.0) + floor(id.y / 8.0), 2.0) > 0.5) w = step(mod(id.x - id.y, 4.0), 1.5);
			dark_tile = 1.0 - w;
			rough = 0.22;
		}
		vec3 tile = mix(base_color, accent_color, dark_tile);
		tile *= 0.9 + 0.12 * hhFbm(uv * 4.0 + id, dux * 4.0, duy * 4.0);
		col = mix(grout_color, tile, g);
		relief = g * 0.0015;
	} else if (pattern == 11) {
		// crème tegels met okerkleurige tegels om en om in schuine banen
		vec2 t = uv / tile_size;
		vec2 id = floor(t);
		float g = hhGrout(t, 0.06);
		float oc = (1.0 - mod(id.x + id.y, 2.0)) * step(mod(id.x - id.y, 10.0), 3.5);
		vec3 tile = mix(base_color, accent_color, oc);
		tile *= 0.93 + 0.1 * hhHash(id);
		col = mix(grout_color, tile, g);
		rough = mix(0.8, 0.3, g);
		relief = g * 0.0025;
	} else if (pattern == 12) {
		// glas-in-lood: lichte ruitjes in groen en geel met gevlochten loodlijnen (cirkels en schuine lijnen)
		vec2 t = uv / tile_size;
		vec2 c = fract(t) - 0.5;
		float circ = abs(length(c) - 0.33);
		vec2 d = fract(t * 0.5 + 0.25) - 0.5;
		float diag = min(abs(d.x + d.y), abs(d.x - d.y));
		float m = 1.0 - smoothstep(0.02, 0.035, min(circ, diag * 0.7));
		vec3 glass = mix(base_color, accent_color, step(0.6, hhHash(floor(t * 2.0))) * 0.7);
		glass *= 0.85 + 0.2 * hhFbm(uv * 6.0, dux * 6.0, duy * 6.0);
		col = mix(glass, grout_color, m);
		rough = 0.1;
		relief = (1.0 - m) * 0.002;
	} else if (pattern == 13) {
		// muurschildering: verweerd landschap met heuvels, cipressen en een vage figuur
		float v = clamp((local_y - wainscot_height) / tile_size, 0.0, 1.0);
		float u = uv.x / tile_size;
		vec3 sky = mix(vec3(0.84, 0.8, 0.66), vec3(0.5, 0.62, 0.76), smoothstep(0.5, 1.0, v));
		float hill = 0.42 + 0.1 * hhFbmL(vec2(u * 1.3, 2.0)) + 0.05 * sin(u * 2.1);
		float hill2 = 0.3 + 0.08 * hhFbmL(vec2(u * 2.2, 5.0));
		vec3 c = sky;
		c = mix(c, vec3(0.62, 0.58, 0.4), smoothstep(hill + 0.01, hill - 0.01, v));
		c = mix(c, vec3(0.7, 0.55, 0.38), smoothstep(hill2 + 0.01, hill2 - 0.01, v));
		// cipressen en boomkruinen als donkere vegen
		float cx = fract(u * 0.9 + 0.3) - 0.5;
		float cyp = (1.0 - smoothstep(0.03, 0.06, abs(cx) * (1.2 + 2.0 * (v - hill)))) * step(hill - 0.05, v) * step(v, hill + 0.38 + 0.1 * hhHash(vec2(floor(u * 0.9 + 0.3), 1.0)));
		c = mix(c, vec3(0.3, 0.38, 0.33), cyp * 0.8);
		float crown = smoothstep(0.62, 0.7, hhFbmL(vec2(u * 3.0, v * 4.0) + 3.0)) * step(hill, v) * step(v, hill + 0.3);
		c = mix(c, vec3(0.42, 0.5, 0.38), crown * 0.7);
		// een lichte, vage figuur in een gewaad
		vec2 fp = vec2(fract(u * 0.35) - 0.5, v - 0.42);
		float fig = 1.0 - smoothstep(0.0, 0.03, length(fp / vec2(0.07, 0.24)) - 1.0);
		float head = 1.0 - smoothstep(0.0, 0.02, length(vec2(fp.x, v - 0.71) / vec2(0.035, 0.05)) - 1.0);
		c = mix(c, vec3(0.88, 0.85, 0.78), max(fig, head) * 0.75);
		// verweerd: vlekkerig en flets
		c = mix(c, vec3(dot(c, vec3(0.33))), 0.1);
		c = (c - 0.6) * 1.35 + 0.55;
		c *= 0.88 + 0.16 * hhFbm(uv * 3.0, dux * 3.0, duy * 3.0);
		// rand en een band eronder voor de tekst
		float edge = min(min(v, 1.0 - v), 1.0) * tile_size;
		col = mix(vec3(0.45, 0.38, 0.3), c, smoothstep(0.02, 0.05, edge));
		rough = 0.9;
	}

	// echte (CC0) textuur erover, zodra die geladen is
	vec3 tex_n = vec3(0.0, 0.0, 1.0);
	float layer = m5.w;
	if (photo) {
		float tex_strength = m6.w;
		vec2 dtx = dux / m6.y, dty = duy / m6.y;
		// de geometrisch gemiddelde rek: iets scherper dan de langste kant, zonder te flikkeren
		float hhLod = 0.25 * log2(dot(dtx, dtx) * dot(dty, dty) * 68719476736.0 + 1e-8);
		vec4 ta = hhTex(uTexAlbedo, vec3(tuv, layer), dtx, dty);
		if (m6.x >= 0.0 && dark_tile > 0.5) ta.rgb = hhTex(uTexAlbedo, vec3(tuv, m6.x), dtx, dty).rgb;
		if (m6.z > 0.5) {
			// volledige kleur uit de textuur, behalve in voegen
			vec3 full = m6.x >= 0.0 ? ta.rgb : ta.rgb * base_color / max(0.0001, dot(base_color, vec3(0.333)));
			float in_tile = (pattern == 9 || pattern == 10) ? smoothstep(0.0003, 0.0012, relief) : 1.0;
			col = mix(col, full, tex_strength * in_tile);
		} else {
			float lum = dot(ta.rgb, vec3(0.299, 0.587, 0.114));
			float avg = m7.z;
			col *= mix(1.0, lum / max(avg, 0.05), tex_strength);
		}
		rough = mix(rough, ta.a, 0.6 * tex_strength);
#if HH_BUMP
		vec2 nxy = hhTex(uTexNormal, vec3(tuv, layer), dtx, dty).rg * 2.0 - 1.0;
		tex_n = vec3(nxy * m7.x, sqrt(max(0.0, 1.0 - dot(nxy, nxy))));
#endif
	}

	// vuil: donkerder onderaan de muur en in vlekken
	if (!is_floor) col *= 1.0 - grime * 0.45 * (1.0 - smoothstep(0.0, 0.5, local_y));
	float blotch = smoothstep(0.55, 0.85, big);
	col *= 1.0 - grime * 0.35 * blotch;
	rough = clamp(rough + blotch * 0.15, 0.0, 1.0);

	diffuseColor.rgb = col;
	hhEmission = col * emission_strength;
	if (pattern == 12) hhEmission *= smoothstep(0.0005, 0.0015, relief);
	// normaal uit de textuur (wereldassen van de projectie); het reliëf van de voegen komt hieronder
	hhWorldN = normalize(ax_u * tex_n.x - ax_v * tex_n.y + hhWorldN * tex_n.z);
	}
	rough = clamp(rough, 0.04, 1.0);
	vec3 hhViewN = pattern >= ${PATTERN_PLAIN} ? normalize(vNormal) : normalize((viewMatrix * vec4(hhWorldN, 0.0)).xyz);
#if HH_BUMP
	// reliëf uit de hoogte via schermafgeleiden (werkt op elk vlak zonder tangenten);
	// de afgeleiden in de gewone stroom, buiten elke tak
	vec3 hhP = -vViewPosition;
	vec3 hhDpx = dFdx(hhP), hhDpy = dFdy(hhP);
	float hhH = relief * bump_strength;
	float hhDhx = dFdx(hhH), hhDhy = dFdy(hhH);
	if (bump_strength > 0.0 && uPsxSnap == 0.0) {
		vec3 r1 = cross(hhDpy, hhViewN);
		vec3 r2 = cross(hhViewN, hhDpx);
		float det = dot(hhDpx, r1);
		vec3 grad = sign(det) * (hhDhx * r1 + hhDhy * r2);
		hhViewN = normalize(abs(det) * hhViewN - grad);
	}
#endif
`;

/** Het ene materiaal voor alle muren, vloeren, trappen en meubels. */
export function makeSurfaceMaterial(reg: MaterialRegistry, noise: THREE.Texture, side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial {
  surfaceUniforms.uMatTable.value = reg.tableTex;
  surfaceUniforms.uLampTex.value = reg.lampTex;
  surfaceUniforms.uNoise.value = noise;
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side });
  m.name = side === THREE.DoubleSide ? "gebouw2" : "gebouw";
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, surfaceUniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + SURFACE_VERTEX_PARS)
      .replace("#include <project_vertex>", "#include <project_vertex>\n" + SURFACE_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + SURFACE_FRAGMENT_PARS)
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + SURFACE_FRAGMENT)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = rough;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metal;")
      .replace("#include <normal_fragment_maps>", "normal = hhViewN;\n#ifdef DOUBLE_SIDED\n normal *= faceDirection;\n#endif")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = hhEmission;");
    injectVolume(shader, "vWPos");
  };
  // reliëf (HH_BUMP) hoort bij de kwaliteit en kan tijdens het spel wisselen
  m.customProgramCacheKey = () => "hh-surface" + side + "|b" + volumeDefines.HH_BUMP + volumeDefines.HH_FINE;
  return m;
}

/** Varying met de wereldpositie voor materialen die geen gebouwmateriaal zijn (glas, lampen, deuren). */
export function withVolume<T extends THREE.Material>(m: T, key: string): T {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vHHW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n vec4 hhw4 = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n hhw4 = instanceMatrix * hhw4;\n#endif\n vHHW = (modelMatrix * hhw4).xyz;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vHHW;");
    injectVolume(shader, "vHHW");
  };
  m.customProgramCacheKey = () => "hh-" + key;
  return m;
}

/** Laadt de kleine WebP-textures (gemaakt door tools/make_textures.py) in twee textuurarrays. */
export async function loadTextureArrays(reg: MaterialRegistry, onDone: () => void): Promise<void> {
  const layers = [...reg.texLayers.entries()].sort((a, b) => a[1] - b[1]);
  if (layers.length === 0) return;
  const S = 512;
  const albedo = new Uint8Array(S * S * 4 * layers.length);
  const normal = new Uint8Array(S * S * 4 * layers.length);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const read = async (url: string): Promise<Uint8ClampedArray | null> => {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const bmp = await createImageBitmap(await res.blob());
      ctx.clearRect(0, 0, S, S);
      ctx.drawImage(bmp, 0, 0, S, S);
      bmp.close();
      return ctx.getImageData(0, 0, S, S).data;
    } catch {
      return null;
    }
  };
  for (const [asset, l] of layers) {
    const [c, r, n] = await Promise.all([read(`tex/${asset}/color.webp`), read(`tex/${asset}/rough.webp`), read(`tex/${asset}/normal.webp`)]);
    const o = l * S * S * 4;
    for (let i = 0; i < S * S; i++) {
      albedo[o + i * 4] = c ? c[i * 4] : 128;
      albedo[o + i * 4 + 1] = c ? c[i * 4 + 1] : 128;
      albedo[o + i * 4 + 2] = c ? c[i * 4 + 2] : 128;
      albedo[o + i * 4 + 3] = r ? r[i * 4] : 200;
      normal[o + i * 4] = n ? n[i * 4] : 128;
      normal[o + i * 4 + 1] = n ? n[i * 4 + 1] : 128;
      normal[o + i * 4 + 2] = n ? n[i * 4 + 2] : 255;
      normal[o + i * 4 + 3] = 255;
    }
  }
  // gemiddelde helderheid per textuur (lineair) in de tabel: scheelt een opzoeking per pixel
  const lin = new Float32Array(256).map((_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
  const mean = layers.map(([, l]) => {
    const o = l * S * S * 4;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < S * S; i += 13, n++) {
      r += lin[albedo[o + i * 4]];
      g += lin[albedo[o + i * 4 + 1]];
      b += lin[albedo[o + i * 4 + 2]];
    }
    return (r * 0.299 + g * 0.587 + b * 0.114) / n;
  });
  reg.setTextureMeans(new Map(layers.map(([, l], i) => [l, mean[i]])));
  const make = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataArrayTexture(data, S, S, layers.length);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = volumeDefines.HH_FINE ? 4 : 1;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  surfaceUniforms.uTexAlbedo.value = make(albedo, true);
  surfaceUniforms.uTexNormal.value = make(normal, false);
  surfaceUniforms.uTexReady.value = 1;
  onDone();
}
