import * as THREE from "three";
import type { MeshRec, WorldPack } from "../engine/pack";
import { G } from "../engine/core";
import { SURFACE_FRAGMENT, SURFACE_FRAGMENT_PARS, SURFACE_VERTEX, SURFACE_VERTEX_PARS, surfaceUniforms, type MaterialRegistry } from "./materials";
import { volumeDefines, volumeUniforms } from "./volumetric";
import type { Lamp, LampSystem } from "./lights";

/**
 * Vooraf uitgerekend licht (tools/bake_light.mjs): per plek op elke muur, vloer en tafel staat in
 * een lichtkaart hoeveel licht er valt van alle lampen en de maan, met zachte schaduw en het licht
 * dat de rest van de ruimte terugkaatst. Er zijn twee kaarten: alles aan (A) en na de stroomstoring
 * (B), en daarbij hoe ingesloten de plek is (donker in hoeken en onder tafels).
 *
 * Een pixel leest dus één keer licht uit een plaat, in plaats van vier tot tien lampen, de maan met
 * een schaduwkaart en SSAO uit te rekenen. Per beeld blijft alleen over wat echt beweegt:
 *  - de zaklamp, met schaduw en met het licht dat de verlichte plek weer de ruimte in kaatst;
 *  - een paar losse lampen die nu anders branden dan in de kaart (flikkeren, even aanspringen, even
 *    uitvallen): die komen erbij of gaan eraf (uDyn, negatief licht kan);
 *  - de glans van de dichtste lampen op gladde vloeren en tegels (uSpec, hangt van de kwaliteit af).
 *
 * Past licht.pack niet bij de wereld (nieuwe export, nog niet opnieuw uitgerekend) of in VR, dan is
 * er geen lichtkaart en rekent het spel zoals eerst alle lampen uit (materials.ts, volumetric.ts).
 */
export interface LightPack {
  w: number;
  h: number;
  rangeA: number;
  rangeB: number;
  static: number;
  /** welke vakken de camera van het titelscherm ziet (bitset, base64) */
  titel: string;
  meshes: { uv: [number, number]; icount?: number; idx?: [number, number] }[];
  blob: Uint8Array;
}

const MAX_DYN = 4;
const MAX_SPEC = 3;

const v3s = (n: number) => Array.from({ length: n }, () => new THREE.Vector3());

export const lightUniforms = {
  uLmA: { value: null as THREE.Texture | null },
  /** B in rgb, hoe vrij de plek ligt in a */
  uLmB: { value: null as THREE.Texture | null },
  uLmSize: { value: new THREE.Vector2(1, 1) },
  /** hoeveel van A en B, elk maal zijn bereik */
  uLmMix: { value: new THREE.Vector2(0, 0) },
  /** licht van alle kanten waar de plek vrij ligt (nacht: een zweem; dag of werklicht: veel) */
  uLmAmbient: { value: new THREE.Vector3() },
  uDynN: { value: 0 },
  uDynPos: { value: Array.from({ length: MAX_DYN }, () => new THREE.Vector4()) },
  uDynCol: { value: v3s(MAX_DYN) },
  uDynMin: { value: v3s(MAX_DYN) },
  uDynMax: { value: v3s(MAX_DYN) },
  uSpecN: { value: 0 },
  uSpecPos: { value: Array.from({ length: MAX_SPEC }, () => new THREE.Vector4()) },
  uSpecCol: { value: v3s(MAX_SPEC) },
  /** de plek waar de zaklamp op schijnt, als bron van teruggekaatst licht */
  uBouncePos: { value: new THREE.Vector4(0, 0, 0, 1) },
  uBounceDir: { value: new THREE.Vector3(0, 1, 0) },
  uBounceCol: { value: new THREE.Vector3() },
  /** bereik, afval en sterkte x kleur van de zaklamp */
  uTorch: { value: new THREE.Vector4(30, 0.7, 0, 0) },
  uTorchCol: { value: new THREE.Vector3() },
  uFlashTexel: { value: 1 / 512 },
};

/** Vingerafdruk van de wereld: dezelfde berekening als in tools/bake_light.mjs. */
function worldMark(json: WorldPack["json"]): string {
  let h = 2166136261;
  const add = (x: number) => {
    h = Math.imul(h ^ (Math.round(x * 100) | 0), 16777619);
  };
  const rec = (r: MeshRec) => {
    add(r.count);
    add(r.icount);
    for (let k = 0; k < 3; k++) add(r.origin[k]);
  };
  for (const c of json.chunks) for (const b of c.batches) rec(b);
  for (const m of json.meshes) for (const p of m.parts) rec(p);
  for (const l of json.lamps) for (let k = 0; k < 3; k++) add(l.pos[k]);
  return (h >>> 0).toString(16);
}

/** Laadt licht.pack en de platen; null als ze er niet zijn of bij een andere wereld horen. */
export async function loadLight(base: string, pack: Promise<WorldPack> | WorldPack): Promise<LightPack | null> {
  try {
    const image = async (name: string): Promise<ImageBitmap> => {
      const r = await fetch(`${base}licht_${name}.webp`);
      if (!r.ok) throw new Error(name);
      return createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    };
    const [res, ...img] = await Promise.all([fetch(base + "licht.pack"), image("a"), image("b"), image("kleur"), image("o")]);
    if (!res.ok || !res.body) return null;
    const raw = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    if (String.fromCharCode(raw[0], raw[1], raw[2], raw[3]) !== "HHL1") return null;
    const jlen = new DataView(raw.buffer).getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + jlen)));
    let start = 8 + jlen;
    while (start % 4) start++;
    if (head.merk !== worldMark((await pack).json)) {
      console.warn("LICHT: licht.pack hoort bij een andere wereld (node tools/bake_light.mjs); lampen per beeld");
      return null;
    }
    const u = lightUniforms;
    [u.uLmA.value, u.uLmB.value] = textures(img, head.w, head.h);
    u.uLmSize.value.set(head.w, head.h);
    return { ...head, blob: raw.subarray(start) } as LightPack;
  } catch (e) {
    console.warn("LICHT: geen lichtkaart, lampen per beeld", e);
    return null;
  }
}

/**
 * De grijze platen (helderheid van A en B, vier keer kleur onder elkaar, en hoe vrij een plek ligt)
 * samenvoegen tot twee gewone kleurentextures. Per strook van 256 rijen: anders staat er even een
 * paar honderd MB in het geheugen, te veel voor een chromebook met 4 GB.
 */
function textures([ya, yb, kl, o]: ImageBitmap[], w: number, h: number): THREE.Texture[] {
  const A = new Uint8Array(w * h * 4), B = new Uint8Array(w * h * 4);
  const S = 256;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = S;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  const read = (img: ImageBitmap, y: number, n: number) => {
    ctx.drawImage(img, 0, y, w, n, 0, 0, w, n);
    return ctx.getImageData(0, 0, w, n).data;
  };
  for (let y = 0; y < h; y += S) {
    const n = Math.min(S, h - y);
    const p = [read(ya, y, n), read(kl, y, n), read(kl, y + h, n), read(yb, y, n), read(kl, y + 2 * h, n), read(kl, y + 3 * h, n), read(o, y, n)];
    let q = y * w * 4;
    for (let i = 0; i < w * n * 4; i += 4, q += 4) {
      let l = p[0][i], co = p[1][i] - 128, cg = p[2][i] - 128;
      A[q] = clamp8(l - cg + co);
      A[q + 1] = clamp8(l + cg);
      A[q + 2] = clamp8(l - cg - co);
      A[q + 3] = 255;
      l = p[3][i];
      co = p[4][i] - 128;
      cg = p[5][i] - 128;
      B[q] = clamp8(l - cg + co);
      B[q + 1] = clamp8(l + cg);
      B[q + 2] = clamp8(l - cg - co);
      B[q + 3] = p[6][i];
    }
  }
  for (const im of [ya, yb, kl, o]) im.close();
  return [A, B].map((d) => {
    const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    // na het uploaden is de kopie in het gewone geheugen niet meer nodig
    t.onUpdate = () => {
      t.image = { data: null as unknown as Uint8Array, width: w, height: h };
      t.onUpdate = () => undefined;
    };
    t.needsUpdate = true;
    return t;
  });
}

const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

const VERTEX = /* glsl */ `
#include <common>
#include <batching_pars_vertex>
attribute vec2 aLm;
varying vec2 vLm;
uniform vec2 uLmSize;
${SURFACE_VERTEX_PARS}
void main() {
	#include <batching_vertex>
	vec3 transformed = position;
	vec3 objectNormal = normal;
	vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
	gl_Position = projectionMatrix * modelViewMatrix * mvPosition;
	${SURFACE_VERTEX}
	vLm = aLm / 8.0 / uLmSize;
}
`;

const FRAGMENT = /* glsl */ `
varying vec2 vLm;
uniform sampler2D uLmA;
uniform sampler2D uLmB;
uniform vec2 uLmMix;
uniform vec3 uLmAmbient;
uniform int uDynN;
uniform vec4 uDynPos[${MAX_DYN}];
uniform vec3 uDynCol[${MAX_DYN}];
uniform vec3 uDynMin[${MAX_DYN}];
uniform vec3 uDynMax[${MAX_DYN}];
uniform int uSpecN;
uniform vec4 uSpecPos[${MAX_SPEC}];
uniform vec3 uSpecCol[${MAX_SPEC}];
uniform vec4 uBouncePos;
uniform vec3 uBounceDir;
uniform vec3 uBounceCol;
uniform vec4 uTorch;
uniform vec3 uTorchCol;
uniform float uFlashOn;
uniform vec3 uFlashPos;
uniform vec3 uFlashDir;
uniform vec2 uFlashCos;
uniform sampler2D uFlashShadow;
uniform mat4 uFlashShadowMat;
uniform float uFlashShadowOn;
uniform float uFlashTexel;
${SURFACE_FRAGMENT_PARS}

float hhUnpack(vec4 v) { return dot(v, vec4(255.0 / 256.0 / vec3(1.0, 256.0, 65536.0), 1.0 / 16777216.0)); }
float hhTap(vec2 uv, float z) { return step(z, hhUnpack(textureLod(uFlashShadow, uv, 0.0))); }

// schaduw van de zaklamp: vier keer lezen, bilineair gewogen (zachte rand van een texel)
float hhTorchShadow(vec3 p) {
	if (uFlashShadowOn < 0.5) return 1.0;
	vec4 sc = uFlashShadowMat * vec4(p, 1.0);
	sc.xyz /= sc.w;
	if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
	float z = sc.z - 0.0004;
	vec2 st = sc.xy / uFlashTexel - 0.5;
	vec2 f = fract(st);
	vec2 c = (floor(st) + 0.5) * uFlashTexel;
	float a = mix(hhTap(c, z), hhTap(c + vec2(uFlashTexel, 0.0), z), f.x);
	float b = mix(hhTap(c + vec2(0.0, uFlashTexel), z), hhTap(c + vec2(uFlashTexel), z), f.x);
	return mix(a, b, f.y);
}

// glans (GGX met de benadering voor telefoons: geen aparte zichtbaarheidsterm)
float hhGlans(vec3 N, vec3 V, vec3 L, float rough) {
	vec3 H = normalize(V + L);
	float nh = max(dot(N, H), 0.0), lh = max(dot(L, H), 0.05);
	float a = rough * rough, a2 = a * a;
	float d = nh * nh * (a2 - 1.0) + 1.0;
	return a2 / (d * d * lh * lh * (rough + 0.5) * 4.0);
}

void main() {
	vec4 diffuseColor = vec4(1.0);
	vec3 vNormal = (viewMatrix * vec4(vWNrm, 0.0)).xyz;
	vec3 vViewPosition = -(viewMatrix * vec4(vWPos, 1.0)).xyz;
	${SURFACE_FRAGMENT}
#ifdef HH_DOUBLE
	if (!gl_FrontFacing) hhViewN = -hhViewN;
#endif
	vec3 N = normalize((vec4(hhViewN, 0.0) * viewMatrix).xyz);
	vec3 V = normalize(cameraPosition - vWPos);
	vec3 alb = diffuseColor.rgb * (1.0 - metal);
	vec3 f0 = mix(vec3(0.04), diffuseColor.rgb, metal);

	// het licht uit de kaart (opgeslagen als wortel)
	vec4 lb = textureLod(uLmB, vLm, 0.0);
	float ao = lb.a;
	vec3 E = lb.rgb * lb.rgb * uLmMix.y;
	if (uLmMix.x > 0.0) {
		vec3 la = textureLod(uLmA, vLm, 0.0).rgb;
		E += la * la * uLmMix.x;
	}
	// lampen die nu anders branden dan in de kaart
	for (int i = 0; i < ${MAX_DYN}; i++) {
		if (i >= uDynN) break;
		vec3 L = uDynPos[i].xyz - vWPos;
		float d2 = dot(L, L), r = uDynPos[i].w;
		if (d2 > r * r) continue;
		vec3 bx = step(uDynMin[i], vWPos) * step(vWPos, uDynMax[i]);
		if (bx.x * bx.y * bx.z < 0.5) continue;
		float d = sqrt(d2);
		float f = 1.0 - d2 * d2 / (r * r * r * r);
		// een derde komt als teruggekaatst licht van alle kanten
		E += uDynCol[i] * (f * f / pow(max(d, 0.35), 1.4)) * (max(dot(N, L) / d, 0.0) * mix(0.6, 1.0, ao) + 0.3 * ao);
	}
	E = max(E, vec3(0.0));
	E += uLmAmbient * ao * (0.75 + 0.25 * N.y);
	vec3 col = alb * E;

	// de kamer weerspiegelt vaag in gladde vlakken, het meest als je er schuin over kijkt
	float nv = max(dot(N, V), 0.0);
	float fr = pow(1.0 - nv, 5.0);
	col += E * 0.45 * ao * (f0 + (max(vec3(1.0 - rough), f0) - f0) * fr);
	if (uSpecN > 0 && rough < 0.75) {
		float lit = smoothstep(0.0, 0.35, max(E.r, max(E.g, E.b)));
		for (int i = 0; i < ${MAX_SPEC}; i++) {
			if (i >= uSpecN) break;
			vec3 L = uSpecPos[i].xyz - vWPos;
			float d2 = dot(L, L), r = uSpecPos[i].w;
			if (d2 > r * r) continue;
			float d = sqrt(d2);
			L /= d;
			float f = 1.0 - d2 * d2 / (r * r * r * r);
			col += uSpecCol[i] * f0 * (f * f * lit * max(dot(N, L), 0.0) * min(hhGlans(N, V, L, rough), 40.0) / pow(max(d, 0.5), 1.4));
		}
	}

	if (uFlashOn > 0.5) {
		vec3 L = uFlashPos - vWPos;
		float d2 = dot(L, L), d = sqrt(d2);
		L /= d;
		float c = dot(-L, uFlashDir);
		// een echte lamp: fel midden, zachte rand, en een zwakke waas daarbuiten
		float edge = smoothstep(uFlashCos.x, uFlashCos.y, c);
		edge *= edge;
		float core = smoothstep(uFlashCos.y, 1.0, c);
		float beam = edge * (0.42 + 0.58 * core * core) + 0.018 * smoothstep(0.55, 1.0, c);
		if (beam > 0.0 && d < uTorch.x) {
			float ndl = dot(N, L);
			if (ndl > 0.0) {
				float f = 1.0 - d2 * d2 / (uTorch.x * uTorch.x * uTorch.x * uTorch.x);
				float e = beam * f * f * pow(max(d, 1.4), -uTorch.y);
				if (edge > 0.0) e *= hhTorchShadow(vWPos + hhWorldN * (0.006 + 0.004 * d));
				col += uTorchCol * e * ndl * (alb + f0 * min(hhGlans(N, V, L, rough), 40.0));
			}
		}
		// wat de verlichte plek de ruimte in kaatst
		vec3 B = uBouncePos.xyz - vWPos;
		float b2 = dot(B, B), rr = uBouncePos.w * uBouncePos.w;
		vec3 Bn = B / sqrt(max(b2, 1e-4));
		float ff = (max(dot(N, Bn), 0.0) * 0.8 + 0.2) * (max(dot(uBounceDir, -Bn), 0.0) * 0.8 + 0.2) * rr / (b2 + rr);
		col += alb * uBounceCol * ff * ao;
	}
	gl_FragColor = vec4(col + hhEmission, 1.0);
}
`;

/** Het materiaal voor alle vaste geometrie en de objecten, met het licht uit de kaart. */
export function makeBakedMaterial(reg: MaterialRegistry, noise: THREE.Texture, side: THREE.Side): THREE.ShaderMaterial {
  surfaceUniforms.uMatTable.value = reg.tableTex;
  surfaceUniforms.uLampTex.value = reg.lampTex;
  surfaceUniforms.uNoise.value = noise;
  const vu = volumeUniforms;
  const m = new THREE.ShaderMaterial({
    name: side === THREE.DoubleSide ? "licht2" : "licht",
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side,
    defines: { ...(side === THREE.DoubleSide ? { HH_DOUBLE: 1 } : {}), HH_BUMP: volumeDefines.HH_BUMP, HH_FINE: volumeDefines.HH_FINE },
    uniforms: {
      ...surfaceUniforms,
      ...lightUniforms,
      uFlashOn: vu.uFlashOn, uFlashPos: vu.uFlashPos, uFlashDir: vu.uFlashDir, uFlashCos: vu.uFlashCos,
      uFlashShadow: vu.uFlashShadow, uFlashShadowMat: vu.uFlashShadowMat, uFlashShadowOn: vu.uFlashShadowOn,
    },
  });
  // de achterkanten die je nooit ziet zijn weggelaten: de schaduw komt dus van de voorkanten
  m.shadowSide = side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide;
  return m;
}

// ------------------------------------------------------------------ elk beeld

/** Hoeveel lampen glans geven (kwaliteit; render/quality.ts). */
export const bakedConfig = { spec: 2 };
/** Om de hoeveel beelden de schaduw van de zaklamp ververst. */
export const flashConfig = { every: 1 };

/** Omgevingslicht zonder lampen (Look.apply zet het). */
export const ambientConfig = { night: new THREE.Vector3() };

const _p = new THREE.Vector3();
let power = 1;

/** Welke lampen erbij of eraf moeten ten opzichte van de kaart, en hoeveel van A en B. */
export function updateBaked(sys: LampSystem, dt: number, eye: THREE.Vector3): void {
  const u = lightUniforms;
  const L = G.world.light!;
  // hoeveel van de lampen die bij de storing uitvallen, branden er nog?
  let lit = 0, all = 0;
  for (const l of sys.lamps) {
    if (l.group !== "blackout" || l.rec.state !== "on" || l._out > 0 || l._flare > 0) continue;
    all++;
    lit += l.cold ? (l.dying > 0 ? l.level : 0) : 1;
  }
  const want = all ? lit / all : 1;
  power += (want - power) * Math.min(1, dt * 14);
  if (power < 0.004) power = 0;
  if (power > 0.996) power = 1;
  // branden de lampen, dan is er ook wat licht op donkere spullen (kasten moet je kunnen vinden)
  u.uLmAmbient.value.copy(ambientConfig.night).addScalar(power * 0.035);
  u.uLmMix.value.set(power * L.rangeA, (1 - power) * L.rangeB);

  const dyn: [number, Lamp, number][] = [];
  const spec: [number, Lamp][] = [];
  const steady = power === 0 || power === 1;
  for (const l of sys.active) {
    const d2 = l.pos.distanceToSquared(eye);
    if (l.id < 0) {
      dyn.push([l.level * l.energy / (1 + d2), l, l.level * l.energy]);
      continue;
    }
    if (l.level > 0.3) spec.push([(l.level * l.energy) / (1 + d2), l]);
    // in A brandt alles wat niet kapot was, in B alleen de noodlampen
    const inMap = l.rec.state === "dead" ? 0 : power === 1 ? 1 : l.group === "blackout" ? 0 : 1;
    const delta = l.level - inMap;
    if (steady && Math.abs(delta) > 0.04) dyn.push([(Math.abs(delta) * l.energy) / (1 + d2), l, delta * l.energy]);
  }
  dyn.sort((a, b) => b[0] - a[0]);
  spec.sort((a, b) => b[0] - a[0]);
  const n = Math.min(MAX_DYN, dyn.length);
  for (let i = 0; i < n; i++) {
    const [, l, e] = dyn[i];
    u.uDynPos.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.range);
    u.uDynCol.value[i].set(l.linear.r, l.linear.g, l.linear.b).multiplyScalar(e);
    u.uDynMin.value[i].copy(l.box.min);
    u.uDynMax.value[i].copy(l.box.max);
  }
  u.uDynN.value = n;
  const s = Math.min(MAX_SPEC, bakedConfig.spec, spec.length);
  for (let i = 0; i < s; i++) {
    const l = spec[i][1];
    u.uSpecPos.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.range);
    u.uSpecCol.value[i].set(l.linear.r, l.linear.g, l.linear.b).multiplyScalar(l.level * l.energy);
  }
  u.uSpecN.value = s;
}

let bounceT = 0;
const _bp = new THREE.Vector3(), _bn = new THREE.Vector3(0, 1, 0);
let bounceD = 3, first = true;

/** Zaklamp: sterkte voor de shader, en de plek waar hij op schijnt als bron van teruggekaatst licht. */
export function updateTorch(dt: number, energy: number, color: THREE.Color, range: number, decay: number, angle: number, shadowSize: number): void {
  const u = lightUniforms, v = volumeUniforms;
  u.uTorch.value.set(range, decay, 0, 0);
  u.uTorchCol.value.set(color.r, color.g, color.b).multiplyScalar(energy);
  u.uFlashTexel.value = 1 / shadowSize;
  bounceT -= dt;
  if (bounceT <= 0 || first) {
    bounceT = 0.05;
    const from = v.uFlashPos.value;
    _p.copy(from).addScaledVector(v.uFlashDir.value, 14);
    const hit = G.physics.raycast(from, _p, 1 | 2);
    if (hit) {
      _bp.copy(hit.point);
      _bn.copy(hit.normal);
      if (_bn.dot(v.uFlashDir.value) > 0) _bn.negate();
      bounceD = hit.point.distanceTo(from);
    } else {
      _bp.copy(_p);
      _bn.copy(v.uFlashDir.value).negate();
      bounceD = 14;
    }
  }
  const k = first ? 1 : Math.min(1, dt * 12);
  first = false;
  const r = Math.max(0.25, bounceD * Math.tan(angle * 0.62));
  const b = u.uBouncePos.value;
  // iets voor het vlak: anders licht alleen de plek zelf op
  b.x += (_bp.x + _bn.x * 0.25 - b.x) * k;
  b.y += (_bp.y + _bn.y * 0.25 - b.y) * k;
  b.z += (_bp.z + _bn.z * 0.25 - b.z) * k;
  b.w += (r - b.w) * k;
  u.uBounceDir.value.lerp(_bn, k).normalize();
  // ongeveer een derde kaatst terug (de muren zijn licht, meubels en vloer donkerder)
  const f = Math.max(0, 1 - Math.pow(bounceD / range, 4));
  const e = energy * 0.34 * f * f * Math.pow(Math.max(bounceD, 0.6), -decay);
  u.uBounceCol.value.set(color.r, color.g, color.b).multiplyScalar(e);
}
