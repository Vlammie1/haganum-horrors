import * as THREE from "three";
import { VOLUME_PARS, volumeDefines, volumeUniforms } from "./volumetric";
import { surfaceUniforms } from "./materials";
import { bakedConfig, flashConfig } from "./lightmap";
import type { Quality } from "./quality";

/**
 * Nabewerking op een plat scherm (in VR rendert three.js direct naar de bril).
 * De volgorde is die van Godot:
 *   3D-beeld (HDR) -> SSAO -> mist en volumetrische mist (uit de diepte) -> belichting
 *   (vast of automatisch) -> tonemapping (AgX of Filmic) -> glow (softlight) -> contrast en
 *   verzadiging (Environment.adjustment_*) -> shaders/post.gdshader (enge stijl: grof raster,
 *   dithering, VHS; bril: zwart-wit; tint, korrel, vignet) -> shaders/overlay.gdshader (vignet,
 *   korrel, rode rand bij uitputting, zwart, oogleden).
 * Alles na de mist zit in één eindpass; glow, SSAO en de belichting zijn kleine passes op lage resolutie.
 */
const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// Godot glow, eerste stap: feedback = max(smoothstep(drempel, drempel + hdr_scale, helderste kanaal), bloom)
const GLOW_IN_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform vec3 uGlow; // drempel, bloom, belichting
uniform sampler2D tExposure;
uniform float uAutoExp;
varying vec2 vUv;
vec3 pick(vec2 uv) {
	vec3 c = texture2D(tSrc, uv).rgb;
	float l = max(c.r, max(c.g, c.b));
	float f = max(smoothstep(uGlow.x, uGlow.x + 2.0, l), uGlow.y);
	return min(c * f, vec3(12.0));
}
void main() {
	vec3 c = pick(vUv) * 4.0;
	c += pick(vUv + uTexel * vec2(-1.0, -1.0));
	c += pick(vUv + uTexel * vec2(1.0, -1.0));
	c += pick(vUv + uTexel * vec2(-1.0, 1.0));
	c += pick(vUv + uTexel * vec2(1.0, 1.0));
	float e = uGlow.z;
	if (uAutoExp > 0.5) e *= texture2D(tExposure, vec2(0.5)).r;
	gl_FragColor = vec4(c / 8.0 * e, 1.0);
}
`;

const DOWN_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
	vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
	c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
	gl_FragColor = vec4(c / 8.0, 1.0);
}
`;

const UP_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
	vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-2.0, 0.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(2.0, 0.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(0.0, -2.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(0.0, 2.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb * 2.0;
	c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb * 2.0;
	c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb * 2.0;
	c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb * 2.0;
	gl_FragColor = vec4(c / 12.0, 1.0);
}
`;

/**
 * SSAO op halve resolutie, alleen uit de diepte (de normaal uit de buren). Godot: ssao_radius in
 * meters, ssao_intensity, ssao_power 1,5. Acht monsters op een spiraal die per pixel draait.
 */
const SSAO_FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uProjInv;
uniform mat4 uProj;
uniform vec2 uTexel;
uniform vec2 uParams; // straal (m), sterkte
varying vec2 vUv;
vec3 viewPos(vec2 uv) {
	float z = texture2D(tDepth, uv).r;
	vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
	return v.xyz / v.w;
}
void main() {
	float z0 = texture2D(tDepth, vUv).r;
	if (z0 >= 1.0) { gl_FragColor = vec4(1.0); return; }
	vec3 p = viewPos(vUv);
	vec3 px = viewPos(vUv + vec2(uTexel.x, 0.0)) - p;
	vec3 nx = p - viewPos(vUv - vec2(uTexel.x, 0.0));
	vec3 py = viewPos(vUv + vec2(0.0, uTexel.y)) - p;
	vec3 ny = p - viewPos(vUv - vec2(0.0, uTexel.y));
	// de kortste buur aan elke kant: geen valse normalen op randen
	vec3 dx = abs(px.z) < abs(nx.z) ? px : nx;
	vec3 dy = abs(py.z) < abs(ny.z) ? py : ny;
	vec3 n = normalize(cross(dx, dy));
	float radius = uParams.x;
	// straal op het scherm (in uv) voor deze diepte
	float sr = radius * uProj[1][1] * 0.5 / max(-p.z, 0.1);
	sr = min(sr, 0.15);
	float ang = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831;
	float occ = 0.0;
	float aspect = uTexel.y / uTexel.x;
	for (int i = 0; i < 8; i++) {
		float f = (float(i) + 0.5) / 8.0;
		float a = ang + float(i) * 2.39996;
		vec2 off = vec2(cos(a), sin(a) * aspect) * sr * f;
		vec3 q = viewPos(vUv + off) - p;
		float d = length(q);
		float ndl = dot(q, n) / max(d, 1e-4);
		// alleen wat boven het vlak ligt telt, en minder naarmate het verder weg is
		occ += max(ndl - 0.06, 0.0) * clamp(1.0 - d / radius, 0.0, 1.0);
	}
	occ = occ / 8.0 * uParams.y;
	float ao = pow(clamp(1.0 - occ, 0.0, 1.0), 1.5);
	gl_FragColor = vec4(ao, ao, ao, 1.0);
}
`;

/**
 * Automatische belichting (Godot: CameraAttributesPractical.auto_exposure_*). Gemiddelde
 * helderheid van een klein beeld, en daarnaar langzaam bijsturen (auto_exposure_speed).
 * Uitkomst: vermenigvuldiging voor de belichting (in een textuur van 1x1).
 */
const LUM_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform sampler2D tPrev;
uniform vec4 uExp; // schaal, snelheid x dt, kleinste en grootste gemiddelde helderheid
varying vec2 vUv;
void main() {
	float s = 0.0;
	for (int y = 0; y < 8; y++) {
		for (int x = 0; x < 8; x++) {
			vec3 c = texture2D(tSrc, (vec2(float(x), float(y)) + 0.5) / 8.0).rgb;
			s += max(c.r, max(c.g, c.b));
		}
	}
	// Godot: helderste kanaal, gewoon gemiddeld, begrensd tussen min en max (uit de gevoeligheid)
	float target = uExp.x / clamp(s / 64.0, uExp.z, uExp.w);
	float prev = texture2D(tPrev, vec2(0.5)).r;
	if (prev <= 0.0) prev = target;
	gl_FragColor = vec4(mix(prev, target, clamp(uExp.y, 0.0, 1.0)), 0.0, 0.0, 1.0);
}
`;

/** Van licht naar beeld: tonemapping, sRGB en glow. */
const TONE = /* glsl */ `
uniform sampler2D tBloom;
uniform sampler2D tExposure;
uniform float uGlow;      // glow_intensity (0 = uit)
uniform float uExposure;  // tonemap_exposure
uniform float uAutoExp;
uniform float uFilmic;    // 1 = Filmic (enge stijl), 0 = AgX
${THREE.ShaderChunk.tonemapping_pars_fragment}
vec3 toSrgb(vec3 c) {
	c = max(c, 0.0);
	return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
// Godot: tonemap_filmic (white 1,0)
vec3 hhFilmic(vec3 c) {
	const float A = 0.22 * 4.0, B = 0.30 * 2.0, C = 0.10, D = 0.20, E = 0.01, F = 0.30;
	vec3 t = ((c * (A * c + C * B) + D * E) / (c * (A * c + B) + D * F)) - E / F;
	float w = ((1.0 * (A + C * B) + D * E) / (1.0 * (A + B) + D * F)) - E / F;
	return t / w;
}
// AgXToneMapping komt uit three.js zelf (toneMappingExposure staat op 1)
vec3 hhTonemap(vec3 c) {
	return uFilmic > 0.5 ? hhFilmic(max(c, 0.0)) : AgXToneMapping(c);
}
// Godot: glow_blend_mode softlight (in sRGB, na de tonemapping)
vec3 hhSoftlight(vec3 c, vec3 g) {
	c = clamp(c, 0.0, 1.0);
	vec3 lo = c + g * (4.0 * c * (4.0 * c + 1.0) * (c - 1.0) + 7.0 * c);
	vec3 hi = c + g * (sqrt(c) - c);
	return mix(hi, lo, step(c, vec3(0.25)));
}
`;

/**
 * SSAO, mist en volumetrische mist op de 3D-resolutie (niet per schermpixel: in de enge stijl is
 * het 3D-beeld maar 200 lijnen hoog, en met de VHS-kleurrand las de eindpass het beeld drie keer).
 * Hier ook meteen de tonemapping: de eindpass (op schermresolutie) leest dan een klein 8-bits beeld,
 * met in alfa de helderheid om randen mee glad te strijken.
 */
const FOG_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tAO;
uniform mat4 uInvViewProj;
uniform float uFogPost;
uniform vec2 uTexel;
HH_TONE
uniform float uSky;       // 1 = nachtlucht met maan
uniform vec3 uMoonAt;
uniform float uAO;        // hoeveel de SSAO het licht dempt (0 = uit)
varying vec2 vUv;
void main() {
	vec3 col = texture2D(tScene, vUv).rgb;
	if (uAO > 0.0) col *= mix(1.0, texture2D(tAO, vUv).r, uAO);
	if (uFogPost > 0.5) {
		float z = texture2D(tDepth, vUv).r;
		// een kier van een pixel tussen twee vlakken (daar zie je wat erachter ligt): dichten met de buren
		float dz = 1.0 - z;
		for (int i = 0; i < 2; i++) {
			vec2 o = i == 0 ? vec2(uTexel.x, 0.0) : vec2(0.0, uTexel.y);
			float a = 1.0 - texture2D(tDepth, vUv + o).r, b = 1.0 - texture2D(tDepth, vUv - o).r;
			// (1 - z) is ongeveer omgekeerd evenredig met de afstand
			if (min(a, b) > dz * 1.015 + 1e-6 && abs(a - b) < 0.12 * a) {
				z = 1.0 - min(a, b);
				col = 0.5 * (texture2D(tScene, vUv + o).rgb + texture2D(tScene, vUv - o).rgb);
				break;
			}
		}
		vec4 w = uInvViewProj * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
		vec3 wp = w.xyz / w.w;
		if (z >= 1.0 && uSky > 0.0) {
			// nacht: donkerblauw naar boven, een zweem stadslicht aan de horizon, en de maan met een krans
			vec3 rd = normalize(wp - uCamPos);
			float h = clamp(rd.y, 0.0, 1.0);
			col = mix(vec3(0.035, 0.030, 0.034), vec3(0.006, 0.009, 0.020), sqrt(h));
			float m = max(dot(rd, uMoonAt), 0.0);
			col += vec3(0.9, 0.95, 1.0) * (smoothstep(0.99955, 0.99975, m) * 2.2 + 0.05 * pow(m, 180.0) + 0.012 * pow(m, 12.0));
		} else col = hhVolume(col, wp, step(1.0, z));
	}
	float e = uExposure;
	if (uAutoExp > 0.5) e *= texture2D(tExposure, vec2(0.5)).r;
	col = toSrgb(hhTonemap(col * e));
	if (uGlow > 0.0) col = hhSoftlight(col, toSrgb(hhTonemap(texture2D(tBloom, vUv).rgb * uGlow)));
	// een halve stap ruis: anders geven 8 bits strepen in het donker
	col += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
	gl_FragColor = vec4(col, dot(col, vec3(0.299, 0.587, 0.114)));
}
`;

const FINAL_FRAG = /* glsl */ `
uniform sampler2D tFogged;
uniform float uTime;
uniform float uBw;
uniform vec2 uSrc;        // een pixel van het 3D-beeld
uniform vec2 uSmooth;     // randen gladstrijken (0 of 1), verscherpen
uniform vec2 uAdjust;     // contrast, verzadiging (Environment.adjustment_*)
// shaders/post.gdshader
uniform float uScary;
uniform vec2 uPixelRes;
uniform float uLevels;
uniform float uSaturation;
uniform vec3 uTint;
uniform float uGrain;
uniform float uVignette;
uniform float uVhs;
// shaders/overlay.gdshader (de HUD)
uniform vec2 uOverlay;    // vignet, korrel
uniform float uExhaust;
uniform float uFear;      // 0..1: hoe dichtbij het monster is, klopt met je hart mee
uniform float uBlack;
uniform float uEyelids;
uniform vec2 uScreen;     // schermgrootte in pixels
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float bayer4(vec2 p) {
	int x = int(mod(p.x, 4.0));
	int y = int(mod(p.y, 4.0));
	int i = x + y * 4;
	float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
	return m[i] / 16.0 - 0.5;
}
vec3 hhScene(vec2 uv) {
	return texture2D(tFogged, uv).rgb;
}
/**
 * Realistische stijl: trapjes langs randen gladstrijken (FXAA, de korte versie) en het beeld iets
 * verscherpen, zodat een lagere 3D-resolutie niet wazig oogt.
 */
vec3 hhSmooth(vec2 uv) {
	vec4 m = texture2D(tFogged, uv);
	float nw = texture2D(tFogged, uv + vec2(-0.5, -0.5) * uSrc).a, ne = texture2D(tFogged, uv + vec2(0.5, -0.5) * uSrc).a;
	float sw = texture2D(tFogged, uv + vec2(-0.5, 0.5) * uSrc).a, se = texture2D(tFogged, uv + vec2(0.5, 0.5) * uSrc).a;
	float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se)));
	if (hi - lo > max(0.035, hi * 0.11)) {
		vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
		float r = max((nw + ne + sw + se) * 0.03125, 0.0078125);
		d = clamp(d / (min(abs(d.x), abs(d.y)) + r), -6.0, 6.0) * uSrc;
		vec3 a = 0.5 * (texture2D(tFogged, uv - d / 6.0).rgb + texture2D(tFogged, uv + d / 6.0).rgb);
		vec4 b = 0.25 * (texture2D(tFogged, uv - d * 0.5) + texture2D(tFogged, uv + d * 0.5));
		b.rgb += 0.5 * a;
		float lb = dot(b.rgb, vec3(0.299, 0.587, 0.114));
		return lb < lo || lb > hi ? a : b.rgb;
	}
	float avg = 0.25 * (nw + ne + sw + se);
	return m.rgb * clamp(1.0 + uSmooth.y * (m.a - avg) / max(m.a, 0.04), 0.8, 1.25);
}

void main() {
	vec2 uv = vUv;
	vec3 col;
	float band = 0.0;
	if (uScary > 0.5) {
		// VHS: rustig beeld met af en toe een korte storing
		float line = floor(uv.y * uPixelRes.y);
		float burst = step(0.94, hash(vec2(floor(uTime * 3.0), 7.1)));
		float jitter = (hash(vec2(line, floor(uTime * 15.0))) - 0.5) * 0.004 * burst;
		float bandPos = fract(uTime * 0.045);
		band = smoothstep(0.03, 0.0, abs(uv.y - bandPos));
		uv.x += (jitter + band * (hash(vec2(line, uTime)) - 0.5) * 0.006) * uVhs;
		vec2 puv = (floor(uv * uPixelRes) + 0.5) / uPixelRes;
		float ca = (0.0007 + 0.0015 * burst) * uVhs;
		col = hhScene(puv);
		col.r = mix(col.r, hhScene(puv + vec2(ca, 0.0)).r, step(1e-5, ca));
		col.b = mix(col.b, hhScene(puv - vec2(ca, 0.0)).b, step(1e-5, ca));
		uv = puv;
	} else {
		col = uSmooth.x > 0.5 ? hhSmooth(uv) : hhScene(uv);
	}
	col = mix(vec3(0.5), col, uAdjust.x);
	col = mix(vec3(dot(col, vec3(1.0 / 3.0))), col, uAdjust.y);
	uv = vUv;
	if (uScary > 0.5) {
		// beperkte kleuren met geordende dithering op het grove raster
		col = floor(col * uLevels + bayer4(floor(uv * uPixelRes)) + 0.5) / uLevels;
		col *= 0.93 + 0.07 * sin(uv.y * uPixelRes.y * 6.2831);
		col += band * 0.03 * uVhs;
	}
	float l = dot(col, vec3(0.299, 0.587, 0.114));
	col = mix(vec3(l), col, uSaturation * (1.0 - uBw));
	col *= uTint;
	col += (hash(uv * 731.0 + fract(uTime) * 97.0) - 0.5) * uGrain;
	col *= 1.0 - smoothstep(0.35, 0.95, length((vUv - 0.5) * vec2(1.25, 1.0))) * uVignette;

	// je hart: de randen worden donker en trekken weg naar rood, slag voor slag
	if (uFear > 0.0) {
		float ring = smoothstep(0.22, 0.78, length((vUv - 0.5) * vec2(1.1, 0.95))) * uFear;
		col = mix(col, vec3(dot(col, vec3(0.45, 0.4, 0.15))) * vec3(0.5, 0.06, 0.05), ring * 0.75);
	}

	// overlay.gdshader: een laag erover met alfa
	vec2 ou = vUv - 0.5;
	float d = length(ou * vec2(1.0, 0.8));
	float v = smoothstep(0.35, 0.85, d) * uOverlay.x;
	float n = (hash(floor(vUv * uScreen) / uScreen * 900.0 + fract(uTime * 7.0) * 100.0) - 0.5) * uOverlay.y;
	float pulse = uExhaust * (0.6 + 0.4 * sin(uTime * 6.0));
	vec3 oc = vec3(0.25, 0.0, 0.0) * pulse * smoothstep(0.25, 0.8, d);
	float a = clamp(v + pulse * 0.35 * smoothstep(0.3, 0.8, d), 0.0, 1.0);
	a = max(a, uBlack);
	float lid = (1.0 - uEyelids) * 0.62;
	float edge = abs((1.0 - vUv.y) - 0.5) - (0.5 - lid) + pow(abs(vUv.x - 0.5), 2.0) * 0.35 * (1.0 - uEyelids);
	a = max(a, smoothstep(-0.04, 0.02, edge) * step(0.001, 1.0 - uEyelids));
	a = clamp(a + abs(n), 0.0, 1.0);
	col = mix(col, oc + n, a);
	gl_FragColor = vec4(col, 1.0);
}
`;

/** Laag van de objecten die in de dieptevoorpass meedoen (muren, vloeren, grond). */
export const DEPTH_LAYER = 1;

/** Wat de nabewerking van de omgeving moet weten (Godot: Environment en CameraAttributes); Look zet het. */
export interface PostEnv {
  tonemap: "agx" | "filmic";
  exposure: number;
  auto_exposure: boolean;
  auto_exposure_scale: number;
  auto_exposure_speed: number;
  /** kleinste gemiddelde helderheid waar de belichting naar toe regelt: hoger = het donker blijft donker */
  auto_exposure_min?: number;
  /** nachtlucht tekenen: richting naar de maan */
  sky?: THREE.Vector3 | null;
  glow: boolean;
  glow_intensity: number;
  glow_bloom: number;
  glow_hdr_threshold: number;
  contrast: number;
  saturation: number;
  ssao: boolean;
  ssao_intensity: number;
  ssao_radius: number;
  /** hoeveel van het licht op een pixel gemiddeld omgevingslicht is (daarop werkt SSAO) */
  ssao_ambient_share: number;
  ssao_light_affect: number;
}

/** shaders/post.gdshader: dezelfde parameters. */
export interface PostParams {
  scary: boolean;
  pixel_h: number;
  levels: number;
  saturation: number;
  tint: [number, number, number];
  grain: number;
  vignette: number;
  vhs: number;
  bw: number;
}

/**
 * shaders/overlay.gdshader: vignet en korrel. Alleen zonder HUD (de HUD tekent die zelf boven het
 * canvas, Hud.set_overlay). Zwart, uitputting en oogleden zet de HUD direct in de uniforms
 * (final.uniforms.uBlack, uExhaust, uEyelids).
 */
export interface Overlay {
  vignette: number;
  grain: number;
}

export class PostChain {
  scene: THREE.WebGLRenderTarget;
  /** 3D-beeld met SSAO en mist, op dezelfde resolutie */
  private fogged: THREE.WebGLRenderTarget;
  private fog: THREE.ShaderMaterial;
  private mips: THREE.WebGLRenderTarget[] = [];
  private aoTarget: THREE.WebGLRenderTarget;
  private lumSmall: THREE.WebGLRenderTarget;
  private expTargets: THREE.WebGLRenderTarget[];
  private expIndex = 0;
  private quad: THREE.Mesh;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private glowIn: THREE.ShaderMaterial;
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private copy: THREE.ShaderMaterial;
  private ssao: THREE.ShaderMaterial;
  private lum: THREE.ShaderMaterial;
  final: THREE.ShaderMaterial;
  /** glow (bloom) mag: hangt af van de kwaliteit */
  bloomOn = true;
  /** randen gladstrijken en verscherpen (realistische stijl) */
  smooth = true;
  /** SSAO mag: hangt af van de kwaliteit (vanaf "midden") */
  ssaoOn = true;
  /**
   * Eerst alleen de diepte van muren en vloeren tekenen (goedkoop), daarna de dure materiaalshader
   * alleen op de pixels die echt zichtbaar zijn. In een gebouw bedekken kamers en gangen elkaar
   * vaak meerdere keren; dit scheelt op een zwakke GPU het grootste deel van het werk.
   * Niet in de enge stijl: daar schuiven de hoekpunten in de shader.
   */
  prepass = true;
  private depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  /** breedte en hoogte van het 3D-beeld */
  w = 1;
  h = 1;
  env: PostEnv = {
    tonemap: "agx", exposure: 1.15, auto_exposure: false, auto_exposure_scale: 0.35, auto_exposure_speed: 1.2,
    glow: true, glow_intensity: 0.35, glow_bloom: 0.02, glow_hdr_threshold: 1.0, contrast: 1, saturation: 1,
    ssao: false, ssao_intensity: 1.6, ssao_radius: 1.4, ssao_ambient_share: 0.5, ssao_light_affect: 0.15,
  };
  params: PostParams = { scary: false, pixel_h: 200, levels: 18, saturation: 1, tint: [1, 1, 1], grain: 0.015, vignette: 0.25, vhs: 0, bw: 0 };
  overlay: Overlay = { vignette: 0, grain: 0 };
  /** 3D-resolutie in de realistische stijl (dynamisch: zie updateScale); ?res=x zet hem vast */
  scale = 1;
  private fixedScale = Number(new URLSearchParams(location.search).get("res")) || 0;
  private quality: Quality | null = null;
  private lastT = 0;
  private frameMs = 16;
  private slowT = 0;
  private fastT = 0;
  private screen = new THREE.Vector2();
  private legacy: { scale: number; scary: boolean; pixelH: number } | null = null;
  /** kleinste gemiddelde helderheid voor de automatische belichting */
  static MIN_LUM = 0.01;
  /** Look heeft de stijl gezet; daarna telt alleen post.params (niet de argumenten van setSize) */
  styled = false;

  constructor(private renderer: THREE.WebGLRenderer) {
    const opts = { type: THREE.HalfFloatType, depthBuffer: true, samples: 0 };
    this.scene = new THREE.WebGLRenderTarget(1, 1, opts);
    this.scene.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.fogged = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    for (let i = 0; i < 5; i++) {
      const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
      this.mips.push(t);
    }
    this.aoTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.aoTarget.texture.minFilter = this.aoTarget.texture.magFilter = THREE.LinearFilter;
    this.lumSmall = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, depthBuffer: false });
    this.lumSmall.texture.minFilter = this.lumSmall.texture.magFilter = THREE.LinearFilter;
    this.expTargets = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false }));
    const fs = (frag: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) =>
      new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra });
    this.glowIn = fs(GLOW_IN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGlow: { value: new THREE.Vector3(1, 0.02, 1) }, tExposure: { value: null }, uAutoExp: { value: 0 } });
    this.down = fs(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.copy = fs(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.up = fs(UP_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending });
    this.ssao = fs(SSAO_FRAG, {
      tDepth: { value: this.scene.depthTexture }, uProjInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() },
      uTexel: { value: new THREE.Vector2() }, uParams: { value: new THREE.Vector2(1.4, 1.6) },
    });
    this.lum = fs(LUM_FRAG, { tSrc: { value: this.lumSmall.texture }, tPrev: { value: null }, uExp: { value: new THREE.Vector4(0.35, 0.05, 0.1, 8) } });
    // de pass zelf tekent met een eigen camera: de mist rekent vanaf de echte camera (uCamPos)
    const volume = "uniform vec3 uCamPos;\n#define cameraPosition uCamPos\n" + VOLUME_PARS;
    this.fog = fs(FOG_FRAG.replace("HH_TONE", TONE).replace("varying vec2 vUv;", "varying vec2 vUv;\n" + volume), {
      ...volumeUniforms,
      tScene: { value: this.scene.texture },
      tDepth: { value: this.scene.depthTexture },
      tAO: { value: this.aoTarget.texture },
      uInvViewProj: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() },
      uFogPost: { value: 1 },
      uTexel: { value: new THREE.Vector2() },
      uSky: { value: 0 },
      uMoonAt: { value: new THREE.Vector3(0, 1, 0) },
      uAO: { value: 0 },
      tBloom: { value: this.mips[2].texture },
      tExposure: { value: this.expTargets[0].texture },
      uGlow: { value: 0 },
      uExposure: { value: 1.15 },
      uAutoExp: { value: 0 },
      uFilmic: { value: 0 },
      toneMappingExposure: { value: 1 },
    });
    this.fog.defines = { ...volumeDefines };
    this.fog.toneMapped = false;
    this.final = fs(FINAL_FRAG, {
      tFogged: { value: this.fogged.texture },
      uSrc: { value: new THREE.Vector2() },
      uSmooth: { value: new THREE.Vector2(1, 0.6) },
      uAdjust: { value: new THREE.Vector2(1, 1) },
      uScary: { value: 0 }, uPixelRes: { value: new THREE.Vector2(356, 200) }, uLevels: { value: 18 }, uTime: { value: 0 }, uBw: { value: 0 },
      uSaturation: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uVignette: { value: 0.25 }, uGrain: { value: 0.015 }, uVhs: { value: 0 },
      uOverlay: { value: new THREE.Vector2(0.2, 0) }, uBlack: { value: 0 }, uExhaust: { value: 0 }, uFear: { value: 0 }, uEyelids: { value: 1 }, uScreen: { value: new THREE.Vector2(1, 1) },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.final);
    this.quad.frustumCulled = false;
  }

  /** Kwaliteit: grenzen van de dynamische resolutie, glow en SSAO. */
  setQuality(q: Quality): void {
    this.quality = q;
    this.scale = this.fixedScale || q.startScale;
    this.ssaoOn = q.ssao;
    this.setDetail(3);
    // stappen door de mist (volumeDefines) kunnen per kwaliteit anders zijn
    const d = this.fog.defines as Record<string, number>;
    if (d.VOL_STEPS !== volumeDefines.VOL_STEPS || d.VOL_SHADOW !== volumeDefines.VOL_SHADOW) {
      this.fog.defines = { ...volumeDefines };
      this.fog.needsUpdate = true;
    }
  }

  /**
   * Oude aanroep (schermgrootte, schaal, stijl, pixelraster). Zodra Look de stijl gezet heeft
   * (styled) gelden alleen post.params en de dynamische resolutie; tot dan deze waarden.
   */
  setSize(_screenW: number, _screenH: number, scale = 1, scary = false, pixelH = 200): void {
    this.legacy = { scale, scary, pixelH };
  }

  /**
   * De regelaar: het spel moet op elke stand soepel lopen. De gekozen kwaliteit is een bovengrens.
   * Zakt het beeld onder 55 fps, dan om en om de 3D-resolutie omlaag (realistische stijl) en het
   * fijne werk (detail 3 tot 0: textures onder een schuine hoek, glans van lampen, stappen door de
   * mist, glow en gladde randen, hoe vaak de schaduw van de zaklamp ververst). Dat zijn allemaal
   * getallen voor de shader: er wordt niets opnieuw gecompileerd, dus het hapert niet. Loopt het een
   * tijd ruim boven 58 fps, dan voorzichtig weer omhoog. Is de processor de rem en niet de
   * videokaart, dan helpt minder resolutie niet en blijft het beeld scherp.
   */
  detail = 3;
  /** JavaScript-tijd per beeld (ms, gemiddeld; main.ts) */
  cpuMs = 0;
  private updateScale(dtMs: number): void {
    const q = this.quality;
    if (!q || this.fixedScale) return;
    const scary = this.params.scary;
    const dt = Math.min(dtMs, 100) / 1000;
    this.frameMs += (Math.min(dtMs, 100) - this.frameMs) * 0.1;
    if (this.frameMs > 18.5) {
      this.slowT += dt;
      this.fastT = Math.min(this.fastT, 0);
    } else if (this.frameMs < 17.4) {
      this.fastT += dt;
      this.slowT = 0;
    }
    // veel te traag: sneller en grover omlaag; daarna een tijd niet meer omhoog (geen heen-en-weer)
    const crawling = this.frameMs > 30;
    if (this.slowT > (crawling ? 0.15 : 0.35)) {
      this.slowT = 0;
      // eerst wat je nauwelijks ziet, dan resolutie tot 70%, dan het fijne werk, dan de rest
      const lower = (min: number) => {
        if (scary || this.scale <= min || this.cpuMs > this.frameMs * 0.75) return false;
        this.scale = Math.max(min, this.scale - (crawling ? 0.1 : 0.05));
        this.fastT = -8;
        return true;
      };
      if (this.detail === 3) this.setDetail(2);
      else if (lower(Math.max(q.minScale, 0.7))) return;
      else if (this.detail === 2) this.setDetail(1);
      else if (lower(q.minScale)) return;
      else if (this.detail === 1) this.setDetail(0);
      this.fastT = -8;
    } else if (this.fastT > 2.5) {
      this.fastT = 0;
      const higher = (max: number) => {
        if (scary || this.scale >= max) return false;
        this.scale = Math.min(max, this.scale + 0.05);
        return true;
      };
      if (this.detail === 0) this.setDetail(1);
      else if (this.detail === 1 && !higher(Math.min(q.maxScale, 0.7))) this.setDetail(2);
      else if (this.detail === 2 && !higher(q.maxScale)) this.setDetail(3);
      else if (this.detail === 3) higher(q.maxScale);
    }
  }

  private setDetail(d: number): void {
    this.detail = d;
    const q = this.quality;
    if (!q) return;
    bakedConfig.spec = Math.min(q.glans, [0, 0, 1, 3][d]);
    volumeUniforms.uVolSteps.value = Math.max(2, Math.round(q.volSteps * [0.4, 0.6, 0.8, 1][d]));
    surfaceUniforms.uFine.value = d === 3 ? 1 : 0;
    this.bloomOn = q.bloom && d > 0;
    this.smooth = q.name !== "laag" || d > 1;
    flashConfig.every = d > 1 ? 1 : d === 1 ? 2 : 3;
  }

  /** 3D-resolutie: in de enge stijl precies het pixelraster (zoals Look._eng_scale in Godot), anders schaal x scherm. */
  private resize(): void {
    this.renderer.getSize(this.screen);
    const sw = Math.max(1, this.screen.x), sh = Math.max(1, this.screen.y);
    let scary = this.params.scary, pixelH = this.params.pixel_h, scale = this.scale;
    if (!this.styled && this.legacy) ({ scary, pixelH, scale } = this.legacy);
    let w: number, h: number;
    if (scary) {
      const s = Math.min(1, Math.max(0.1, pixelH / sh));
      w = Math.max(1, Math.round(sw * s));
      h = Math.max(1, Math.round(sh * s));
    } else {
      w = Math.max(1, Math.round(sw * scale));
      h = Math.max(1, Math.round(sh * scale));
    }
    this.fog.uniforms.uTexel.value.set(1 / w, 1 / h);
    const filter = scary ? THREE.NearestFilter : THREE.LinearFilter;
    this.scene.texture.minFilter = this.scene.texture.magFilter = filter;
    this.fogged.texture.minFilter = this.fogged.texture.magFilter = filter;
    if (w !== this.w || h !== this.h) {
      this.w = w;
      this.h = h;
      this.scene.setSize(w, h);
      this.fogged.setSize(w, h);
      this.aoTarget.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
      let mw = w, mh = h;
      for (const m of this.mips) {
        mw = Math.max(1, mw >> 1);
        mh = Math.max(1, mh >> 1);
        m.setSize(mw, mh);
      }
    }
    const u = this.final.uniforms;
    u.uScary.value = scary ? 1 : 0;
    u.uSrc.value.set(1 / w, 1 / h);
    u.uSmooth.value.set(scary || !this.smooth ? 0 : 1, w < sw ? 0.7 : 0.35);
    // Godot: pixelraster van de nabewerking op pixel_h lijnen over het hele scherm
    u.uPixelRes.value.set((pixelH * sw) / sh, pixelH);
    u.uScreen.value.set(sw, sh);
    surfaceUniforms.uAspect.value = w / h;
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.cam);
  }

  private syncUniforms(dtS: number): void {
    const u = this.final.uniforms, e = this.env, p = this.params, o = this.overlay, f = this.fog.uniforms;
    f.uExposure.value = e.exposure;
    f.uSky.value = e.sky ? 1 : 0;
    if (e.sky) f.uMoonAt.value.copy(e.sky);
    f.uFilmic.value = e.tonemap === "filmic" ? 1 : 0;
    u.uAdjust.value.set(e.contrast, e.saturation);
    f.uGlow.value = this.bloomOn && e.glow ? e.glow_intensity : 0;
    f.uAO.value = this.ssaoOn && e.ssao ? Math.min(1, e.ssao_light_affect + (1 - e.ssao_light_affect) * e.ssao_ambient_share) : 0;
    f.uAutoExp.value = e.auto_exposure ? 1 : 0;
    u.uLevels.value = p.levels;
    u.uSaturation.value = p.saturation;
    u.uTint.value.set(p.tint[0], p.tint[1], p.tint[2]);
    u.uGrain.value = p.grain;
    u.uVignette.value = p.vignette;
    u.uVhs.value = p.vhs;
    u.uBw.value = p.bw;
    u.uOverlay.value.set(o.vignette, o.grain);
    this.glowIn.uniforms.uGlow.value.set(e.glow_hdr_threshold, e.glow_bloom, e.exposure);
    this.glowIn.uniforms.uAutoExp.value = f.uAutoExp.value;
    this.ssao.uniforms.uParams.value.set(e.ssao_radius, e.ssao_intensity);
    // Godot: belichting = schaal / gemiddelde helderheid; die helderheid ligt tussen
    // min_sensitivity en max_sensitivity x 12,5 / 100 / 100 (0 en 800 ISO: 0 en 1). Een ondergrens
    // van 0 kan hier niet (oneindig fel in het donker); MIN_LUM is gekozen op de Godot-beelden.
    this.lum.uniforms.uExp.value.set(e.auto_exposure_scale, 1 - Math.exp(-e.auto_exposure_speed * dtS), e.auto_exposure_min ?? PostChain.MIN_LUM, 1);
  }

  /**
   * Opwarmen (achter het laadscherm): elke pass één keer, ook die van de andere stijl en van een
   * hogere kwaliteit (dieptevoorpass, SSAO, glow, belichting), zodat wisselen later niet hapert.
   * Daarna staat alles weer zoals het was, met de beginresolutie.
   */
  warm(scene: THREE.Scene, camera: THREE.Camera): void {
    const p = this.params, e = this.env;
    const keep = { scary: p.scary, prepass: this.prepass, bloom: this.bloomOn, ssao: this.ssaoOn, essao: e.ssao, glow: e.glow, auto: e.auto_exposure };
    this.prepass = this.bloomOn = this.ssaoOn = e.ssao = e.glow = e.auto_exposure = true;
    for (const scary of [!keep.scary, keep.scary]) {
      p.scary = scary;
      this.render(scene, camera, 0);
    }
    p.scary = keep.scary;
    this.prepass = keep.prepass;
    this.bloomOn = keep.bloom;
    this.ssaoOn = keep.ssao;
    e.ssao = keep.essao;
    e.glow = keep.glow;
    e.auto_exposure = keep.auto;
    this.lastT = 0;
    this.frameMs = 16;
    this.slowT = this.fastT = 0;
    if (this.quality) this.scale = this.fixedScale || this.quality.startScale;
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number): void {
    const r = this.renderer;
    const now = performance.now();
    const dtMs = this.lastT ? now - this.lastT : 16;
    this.lastT = now;
    this.updateScale(dtMs);
    this.resize();
    this.syncUniforms(dtMs / 1000);
    const u = this.final.uniforms;

    r.setRenderTarget(this.scene);
    if (this.prepass && u.uScary.value < 0.5) {
      r.clear();
      const sm = r.shadowMap;
      const auto = sm.autoUpdate;
      sm.autoUpdate = false;
      const mask = camera.layers.mask;
      camera.layers.set(DEPTH_LAYER);
      scene.overrideMaterial = this.depthMat;
      r.autoClear = false;
      r.render(scene, camera);
      scene.overrideMaterial = null;
      camera.layers.mask = mask;
      sm.autoUpdate = auto;
      r.render(scene, camera);
      r.autoClear = true;
    } else {
      r.render(scene, camera);
    }
    camera.updateMatrixWorld();
    const pc = camera as THREE.PerspectiveCamera;

    const f = this.fog.uniforms;
    if (f.uAO.value > 0) {
      this.ssao.uniforms.uProjInv.value.copy(pc.projectionMatrixInverse);
      this.ssao.uniforms.uProj.value.copy(pc.projectionMatrix);
      this.ssao.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
      this.pass(this.ssao, this.aoTarget);
    }

    if (f.uAutoExp.value > 0) {
      // gemiddelde helderheid: eerst naar 8x8 (via de glowketen niet: die heeft een drempel)
      this.copy.uniforms.tSrc.value = this.scene.texture;
      this.copy.uniforms.uTexel.value.set(0.5 / 8, 0.5 / 8);
      this.pass(this.copy, this.lumSmall);
      const prev = this.expTargets[this.expIndex];
      this.expIndex = 1 - this.expIndex;
      const next = this.expTargets[this.expIndex];
      this.lum.uniforms.tPrev.value = prev.texture;
      this.pass(this.lum, next);
      f.tExposure.value = next.texture;
      this.glowIn.uniforms.tExposure.value = next.texture;
    }

    if (f.uGlow.value > 0) {
      // Godot: glow_levels 3 en 5 (1/8 en 1/32 van het beeld), elk met gewicht 1
      let src: THREE.Texture = this.scene.texture;
      for (let i = 0; i < this.mips.length; i++) {
        const m = i === 0 ? this.glowIn : this.down;
        m.uniforms.tSrc.value = src;
        m.uniforms.uTexel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height);
        this.pass(m, this.mips[i]);
        src = this.mips[i].texture;
      }
      // niveau 5 omhoog naar niveau 4 (vervangen), dan bij niveau 3 optellen
      this.up.blending = THREE.NoBlending;
      this.up.uniforms.tSrc.value = this.mips[4].texture;
      this.up.uniforms.uTexel.value.set(0.5 / this.mips[4].width, 0.5 / this.mips[4].height);
      this.pass(this.up, this.mips[3]);
      this.up.blending = THREE.AdditiveBlending;
      this.up.uniforms.tSrc.value = this.mips[3].texture;
      this.up.uniforms.uTexel.value.set(0.5 / this.mips[3].width, 0.5 / this.mips[3].height);
      r.autoClear = false;
      this.pass(this.up, this.mips[2]);
      r.autoClear = true;
    }

    f.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, pc.projectionMatrixInverse);
    f.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    this.pass(this.fog, this.fogged);
    u.uTime.value = time;
    this.pass(this.final, null);
  }
}
