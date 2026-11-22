import * as THREE from "three";
import { Dict, building, materialLibrary } from "../data";
import { BUILTIN_MATERIALS } from "./builtin_materials";
import { injectVolume } from "./volumetric";

/**
 * Alle oppervlakken van het gebouw gebruiken één materiaal met één shader. Welk patroon en
 * welke kleuren een hoekpunt krijgt, staat in een tabel (een kleine textuur) op het
 * materiaalnummer van dat hoekpunt. Zo tekent de GPU het hele gebouw met een handvol draw calls.
 */
export const PATTERNS: Record<string, number> = {
  plaster: 0, stone: 1, wainscot: 2, planks: 3, checker: 4, brick: 5, hall: 6, paint: 7, cross: 8, marble: 9,
};

const TEXELS_PER_MAT = 8;
const MAX_MATS = 256;

export class MaterialRegistry {
  names: string[] = [];
  ids = new Map<string, number>();
  table = new Float32Array(MAX_MATS * TEXELS_PER_MAT * 4);
  tableTex: THREE.DataTexture;
  /** textuur-id (map in assets/textures) -> laag in de textuurarray */
  texLayers = new Map<string, number>();
  errors: string[] = [];

  constructor() {
    this.tableTex = new THREE.DataTexture(this.table, TEXELS_PER_MAT, MAX_MATS, THREE.RGBAFormat, THREE.FloatType);
    this.tableTex.magFilter = THREE.NearestFilter;
    this.tableTex.minFilter = THREE.NearestFilter;
  }

  def(name: string): Dict {
    if (materialLibrary[name] && typeof materialLibrary[name] === "object") return materialLibrary[name];
    const defs = (building.materials || {}) as Dict;
    if (defs[name]) return defs[name];
    return BUILTIN_MATERIALS[name] || {};
  }

  id(name: string): number {
    const known = this.ids.get(name);
    if (known !== undefined) return known;
    const d = this.def(name);
    if (Object.keys(d).length === 0) this.errors.push(`Onbekend materiaal: ${name}`);
    const id = this.names.length;
    if (id >= MAX_MATS) return 0;
    this.names.push(name);
    this.ids.set(name, id);
    this.write(id, d);
    return id;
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

  private write(id: number, d: Dict): void {
    const c = (v: unknown, fb: string) => new THREE.Color(typeof v === "string" ? v : fb).convertSRGBToLinear();
    const f = (v: unknown, fb: number) => (typeof v === "number" ? v : fb);
    const o = id * TEXELS_PER_MAT * 4;
    const t = this.table;
    const put = (i: number, a: number, b: number, cc: number, dd: number) => {
      t[o + i * 4] = a; t[o + i * 4 + 1] = b; t[o + i * 4 + 2] = cc; t[o + i * 4 + 3] = dd;
    };
    const base = c(d.base, "#c8bc9c"), acc = c(d.accent, "#4f6b5c"), gr = c(d.grout, "#8d8a7c");
    const mo = c(d.motif, "#a0663a"), rail = c(d.rail, "#e9e5da");
    put(0, base.r, base.g, base.b, PATTERNS[String(d.pattern ?? "plaster")] ?? 0);
    put(1, acc.r, acc.g, acc.b, f(d.tile_size, 0.15));
    put(2, gr.r, gr.g, gr.b, f(d.wainscot_height, 1.5));
    put(3, mo.r, mo.g, mo.b, f(d.motif_strength, 0));
    put(4, rail.r, rail.g, rail.b, f(d.roughness, 0.85));
    put(5, f(d.grime, 0.35), f(d.emission, 0), f(d.bump, 1), this.layer(d.pbr));
    put(6, this.layer(d.pbr2), f(d.pbr_scale, 1), d.pbr_mode === "full" ? 1 : 0, f(d.pbr_strength, 1));
    put(7, f(d.normal_strength, 1), 0, 0, 0);
    this.tableTex.needsUpdate = true;
  }

  castsShadow(name: string): boolean {
    return this.def(name).cast_shadow !== false;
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
  uNoise: { value: null as THREE.Texture | null },
  uTexAlbedo: { value: emptyArray() as THREE.Texture },
  uTexNormal: { value: emptyArray() as THREE.Texture },
  uTexReady: { value: 0 },
  uPsxSnap: { value: 0 },
};

const SURFACE_VERTEX_PARS = /* glsl */ `
attribute vec2 aMat;
varying vec3 vWPos;
varying vec3 vWNrm;
flat varying float vMatId;
varying float vFloorY;
`;

const SURFACE_VERTEX = /* glsl */ `
	vec4 hhW = modelMatrix * vec4(transformed, 1.0);
	vWPos = hhW.xyz;
	vWNrm = normalize(mat3(modelMatrix) * objectNormal);
	vMatId = aMat.x;
	vFloorY = aMat.y;
`;

const SURFACE_FRAGMENT_PARS = /* glsl */ `
precision highp sampler2DArray;
varying vec3 vWPos;
varying vec3 vWNrm;
flat varying float vMatId;
varying float vFloorY;
uniform sampler2D uMatTable;
uniform sampler2D uNoise;
uniform sampler2DArray uTexAlbedo;
uniform sampler2DArray uTexNormal;
uniform float uTexReady;
uniform float uPsxSnap;

vec4 hhM(int i) { return texelFetch(uMatTable, ivec2(i, int(vMatId + 0.5)), 0); }
float hhHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hhFbm(vec2 p) { return texture2D(uNoise, p / 32.0).r; }
float hhGrout(vec2 cell, float width) {
	vec2 f = fract(cell);
	vec2 d = min(f, 1.0 - f);
	return smoothstep(width * 0.5, width, min(d.x, d.y));
}
vec3 hhBump(vec3 n, vec3 pos, float h) {
	vec3 dpdx = dFdx(pos);
	vec3 dpdy = dFdy(pos);
	float dhdx = dFdx(h);
	float dhdy = dFdy(h);
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
	return normalize(abs(det) * n - grad);
}
`;

// Dezelfde patronen als shaders/surface.gdshader in het Godot-spel.
const SURFACE_FRAGMENT = /* glsl */ `
	vec4 m0 = hhM(0), m1 = hhM(1), m2 = hhM(2), m3 = hhM(3), m4 = hhM(4), m5 = hhM(5), m6 = hhM(6), m7 = hhM(7);
	int pattern = int(m0.w + 0.5);
	vec3 base_color = m0.rgb, accent_color = m1.rgb, grout_color = m2.rgb, motif_color = m3.rgb, rail_color = m4.rgb;
	float tile_size = m1.w, wainscot_height = m2.w, motif_strength = m3.w;
	float grime = m5.x, emission_strength = m5.y, bump_strength = m5.z;

	vec3 an = abs(vWNrm);
	bool is_floor = an.y > 0.5;
	vec2 uv; vec3 ax_u; vec3 ax_v;
	if (is_floor) { uv = vWPos.xz; ax_u = vec3(1.0, 0.0, 0.0); ax_v = vec3(0.0, 0.0, 1.0); }
	else if (an.x > an.z) { uv = vec2(vWPos.z, vWPos.y); ax_u = vec3(0.0, 0.0, 1.0); ax_v = vec3(0.0, 1.0, 0.0); }
	else { uv = vec2(vWPos.x, vWPos.y); ax_u = vec3(1.0, 0.0, 0.0); ax_v = vec3(0.0, 1.0, 0.0); }
	vec2 tuv = uv / m6.y;
	if (uPsxSnap > 0.0) uv = floor(uv * uPsxSnap) / uPsxSnap;
	float local_y = vWPos.y - vFloorY;

	vec3 col = base_color;
	float rough = m4.w;
	float relief = 0.0;
	float dark_tile = 0.0;
	float big = hhFbm(uv * 1.3);
	float fine = hhFbm(uv * 9.0);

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
			vec3 tile = accent_color * (0.94 + 0.1 * hhHash(floor(t)));
			vec2 f = fract(t) - 0.5;
			float diamond = 1.0 - smoothstep(0.16, 0.2, abs(f.x) + abs(f.y));
			float ring = length(abs(f) - 0.5);
			float corner = smoothstep(0.2, 0.17, ring) * smoothstep(0.08, 0.11, ring);
			float petals = 1.0 - smoothstep(0.03, 0.05, abs(abs(f.x) - abs(f.y))) * step(length(f), 0.3) * step(0.2, abs(f.x) + abs(f.y));
			float mm = max(max(diamond, corner), (1.0 - petals) * 0.7);
			tile = mix(tile, motif_color, mm * motif_strength);
			if (local_y > top - 0.1) {
				tile = mix(accent_color, motif_color, 0.6 * motif_strength + 0.2);
				g = hhGrout(vec2(uv.x / 0.3, (local_y - top) / 0.1), 0.08);
			} else if (local_y < 0.12) {
				tile = accent_color * 0.45;
			}
			col = mix(grout_color, tile, g);
			rough = mix(0.6, 0.12, g);
			relief = g * 0.003;
		} else if (local_y < top + 0.06) {
			col = rail_color; rough = 0.5; relief = 0.01;
		} else {
			col *= 0.94 + 0.06 * big;
			col *= 0.97 + 0.03 * fine;
		}
	} else if (pattern == 3) {
		float board_w = 0.14;
		float row = floor(uv.y / board_w);
		float offs = hhHash(vec2(row, 3.1)) * 3.0;
		float seg = floor((uv.x + offs) / 1.8);
		float grain = hhFbm(vec2((uv.x + offs) * 1.2, uv.y * 60.0));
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
		vec2 c1 = mod(id, 6.0) - 2.0;
		vec2 c2 = mod(id + 3.0, 6.0) - 2.0;
		float p1 = float((c1.x == 0.0 && abs(c1.y) <= 1.0) || (c1.y == 0.0 && abs(c1.x) <= 1.0));
		float p2 = float((c2.x == 0.0 && abs(c2.y) <= 1.0) || (c2.y == 0.0 && abs(c2.x) <= 1.0));
		vec3 tile = mix(base_color, accent_color, max(p1, p2));
		tile *= 0.94 + 0.1 * hhHash(id);
		col = mix(grout_color, tile, g);
		rough = mix(0.8, 0.35, g);
		relief = g * 0.003;
	} else if (pattern == 9) {
		vec2 t = uv / vec2(tile_size * 2.0, tile_size);
		t.x += hhHash(vec2(floor(t.y), 1.7)) * 2.0;
		vec2 id = floor(t);
		float g = hhGrout(t, 0.035);
		float dark = step(0.5, hhHash(id + 3.3));
		dark_tile = dark;
		vec3 tile = mix(base_color, accent_color, dark);
		tile *= 0.9 + 0.12 * hhFbm(uv * 4.0 + id);
		col = mix(grout_color, tile, g);
		rough = 0.25;
		relief = g * 0.0015;
	}

	// echte (CC0) textuur erover, zodra die geladen is
	vec3 tex_n = vec3(0.0, 0.0, 1.0);
	float layer = m5.w;
	if (uTexReady > 0.5 && layer >= 0.0) {
		float tex_strength = m6.w;
		vec4 ta = texture(uTexAlbedo, vec3(tuv, layer));
		if (m6.x >= 0.0 && dark_tile > 0.5) ta.rgb = texture(uTexAlbedo, vec3(tuv, m6.x)).rgb;
		if (m6.z > 0.5) {
			vec3 full = ta.rgb * base_color / max(0.0001, dot(base_color, vec3(0.333)));
			if (m6.x >= 0.0) full = ta.rgb;
			float in_tile = (pattern == 9) ? smoothstep(0.0003, 0.0012, relief) : 1.0;
			col = mix(col, full, tex_strength * in_tile);
		} else {
			float lum = dot(ta.rgb, vec3(0.299, 0.587, 0.114));
			float avg = dot(textureLod(uTexAlbedo, vec3(0.5, 0.5, layer), 10.0).rgb, vec3(0.299, 0.587, 0.114));
			col *= mix(1.0, lum / max(avg, 0.05), tex_strength);
		}
		rough = mix(rough, ta.a, 0.6 * tex_strength);
		vec2 nxy = texture(uTexNormal, vec3(tuv, layer)).rg * 2.0 - 1.0;
		tex_n = vec3(nxy * m7.x, sqrt(max(0.0, 1.0 - dot(nxy, nxy))));
	}

	if (!is_floor) col *= 1.0 - grime * 0.45 * (1.0 - smoothstep(0.0, 0.5, local_y));
	float blotch = smoothstep(0.55, 0.85, hhFbm(uv * 0.6 + 7.0));
	col *= 1.0 - grime * 0.35 * blotch;
	rough = clamp(rough + blotch * 0.15, 0.04, 1.0);

	diffuseColor.rgb = col;
	vec3 hhEmission = col * emission_strength;
	vec3 hhWorldN = normalize(ax_u * tex_n.x - ax_v * tex_n.y + normalize(vWNrm) * tex_n.z);
	vec3 hhViewN = normalize((viewMatrix * vec4(hhWorldN, 0.0)).xyz);
#if HH_BUMP
	if (bump_strength > 0.0 && uPsxSnap == 0.0) hhViewN = hhBump(hhViewN, -vViewPosition, relief * bump_strength);
#endif
`;

/** Het ene materiaal voor alle muren, vloeren, trappen en meubels. */
export function makeSurfaceMaterial(reg: MaterialRegistry, noise: THREE.Texture): THREE.MeshStandardMaterial {
  surfaceUniforms.uMatTable.value = reg.tableTex;
  surfaceUniforms.uNoise.value = noise;
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.name = "gebouw";
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, surfaceUniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + SURFACE_VERTEX_PARS)
      .replace("#include <project_vertex>", "#include <project_vertex>\n" + SURFACE_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + SURFACE_FRAGMENT_PARS)
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + SURFACE_FRAGMENT)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = rough;")
      .replace("#include <normal_fragment_maps>", "normal = hhViewN;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = hhEmission;");
    injectVolume(shader, "vWPos");
  };
  m.customProgramCacheKey = () => "hh-surface";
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
  const make = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataArrayTexture(data, S, S, layers.length);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  surfaceUniforms.uTexAlbedo.value = make(albedo, true);
  surfaceUniforms.uTexNormal.value = make(normal, false);
  surfaceUniforms.uTexReady.value = 1;
  onDone();
}
