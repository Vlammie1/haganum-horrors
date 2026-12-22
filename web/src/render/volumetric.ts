import * as THREE from "three";

/**
 * Mist en lichtbundels zoals Godot ze tekent: eerst de gewone mist (Environment.fog_*,
 * exponentieel met de afstand), daarna de volumetrische mist (volumetric_fog_*: licht dat in de
 * mist verstrooit, tot volumetric_fog_length meter). Op een scherm rekent één nabewerkingspass dit
 * uit de diepte (post.ts); in VR zit het in de shader van elk materiaal (elk oog zijn eigen straal).
 *
 * Verstrooiing zoals Godot: per meter dichtheid x albedo x lichtenergie x volumetric_fog_energy
 * x fasefunctie (isotroop: 1/4pi). Zo gemeten op de Godot-beelden: de lichtenergie telt in de mist
 * zonder de factor pi die hij op oppervlakken wel krijgt.
 * - Lampen: de gloed rond elke lamp is analytisch (integraal van 1/afstand^2, geen stappen).
 * - Zaklamp en zon of maan: een korte straalmars met de schaduwkaart van het licht, zodat
 *   meubels en kozijnen echte lichtbundels en schaduwstrepen in de mist geven.
 */
export const MAX_FOG_LAMPS = 12;

export const volumeUniforms = {
  /** Godot: fog_light_color (lineair) */
  uFogColor: { value: new THREE.Color(0.015, 0.015, 0.02) },
  /** Godot: fog_density (0 = geen gewone mist) */
  uFogDensity: { value: 0.02 },
  /** Godot: volumetric_fog_density (0 = geen volumetrische mist) */
  uVolDensity: { value: 0.015 },
  /** Godot: volumetric_fog_albedo */
  uVolAlbedo: { value: 0.85 },
  /** Godot: volumetric_fog_length */
  uFogMax: { value: 40.0 },
  uTime: { value: 0 },
  uFrame: { value: 0 },
  /** stappen door de mist die nu gelden (nooit meer dan VOL_STEPS; de regelaar in post.ts) */
  uVolSteps: { value: 64 },
  uLampCount: { value: 0 },
  uLampPos: { value: Array.from({ length: MAX_FOG_LAMPS }, () => new THREE.Vector4()) },
  uLampCol: { value: Array.from({ length: MAX_FOG_LAMPS }, () => new THREE.Vector3()) },
  uLampBoxMin: { value: Array.from({ length: MAX_FOG_LAMPS }, () => new THREE.Vector3()) },
  uLampBoxMax: { value: Array.from({ length: MAX_FOG_LAMPS }, () => new THREE.Vector3()) },
  uFlashOn: { value: 0 },
  uFlashPos: { value: new THREE.Vector3() },
  uFlashDir: { value: new THREE.Vector3(0, 0, -1) },
  uFlashCol: { value: new THREE.Vector3(1, 1, 1) },
  uFlashCos: { value: new THREE.Vector2(0.9, 0.97) },
  uFlashShadow: { value: null as THREE.Texture | null },
  uFlashShadowMat: { value: new THREE.Matrix4() },
  uFlashShadowOn: { value: 0 },
  uMoonOn: { value: 0 },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  /** zon of maan in de mist: kleur (lineair) x energie x volumetric_fog_energy */
  uMoonCol: { value: new THREE.Vector3(0.3, 0.35, 0.5) },
  uMoonShadow: { value: null as THREE.Texture | null },
  uMoonShadowMat: { value: new THREE.Matrix4() },
  uBw: { value: 0 },
};

/** Aantal stappen door de mist per pixel: hangt af van de kwaliteit (0 = alleen de formules). */
export const volumeDefines = { VOL_STEPS: 8, VOL_SHADOW: 1, HH_BUMP: 1, HH_FINE: 1 };

export const VOLUME_PARS = /* glsl */ `
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uVolDensity;
uniform float uVolAlbedo;
uniform float uFogMax;
uniform float uTime;
uniform float uFrame;
uniform int uVolSteps;
uniform int uLampCount;
uniform vec4 uLampPos[${MAX_FOG_LAMPS}];
uniform vec3 uLampCol[${MAX_FOG_LAMPS}];
uniform vec3 uLampBoxMin[${MAX_FOG_LAMPS}];
uniform vec3 uLampBoxMax[${MAX_FOG_LAMPS}];
uniform float uFlashOn;
uniform vec3 uFlashPos;
uniform vec3 uFlashDir;
uniform vec3 uFlashCol;
uniform vec2 uFlashCos;
uniform sampler2D uFlashShadow;
uniform mat4 uFlashShadowMat;
uniform float uFlashShadowOn;
uniform float uMoonOn;
uniform vec3 uMoonDir;
uniform vec3 uMoonCol;
uniform sampler2D uMoonShadow;
uniform mat4 uMoonShadowMat;
uniform float uBw;

float hhDepth(vec4 v) {
	return dot(v, vec4(255.0 / 256.0 / vec3(1.0, 256.0, 65536.0), 1.0 / 16777216.0));
}

float hhShadow(sampler2D map, mat4 m, vec3 p) {
	vec4 sc = m * vec4(p, 1.0);
	sc.xyz /= sc.w;
	if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
	return step(sc.z - 0.002, hhDepth(texture2D(map, sc.xy)));
}

// interleaved gradient noise: verspringt per pixel en per frame, zodat weinig stappen geen banden geven
float hhIgn(vec2 p) {
	p += 5.588238 * mod(uFrame, 64.0);
	return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

// sky = 1 voor de lucht (geen diepte): Godot mengt de lucht helemaal naar de mistkleur (fog_sky_affect 1)
vec3 hhVolume(vec3 col, vec3 wpos, float sky) {
	vec3 ro = cameraPosition;
	vec3 rd = wpos - ro;
	float t = length(rd);
	rd /= max(t, 1e-4);
	// gewone mist (Godot: fog_mode exponentieel)
	if (uFogDensity > 0.0) col = mix(uFogColor, col, sky > 0.5 ? 0.0 : exp(-uFogDensity * t));
	float tm = min(t, uFogMax);
	vec3 scat = vec3(0.0);
	if (uVolDensity > 0.0) {

	// gloed van lampen in de mist: integraal van 1/afstand^2 langs de straal (exact, geen stappen),
	// alleen over het stuk van de straal dat binnen de ruimte van de lamp ligt (geen gloed door muren)
	vec3 ird = 1.0 / (rd + vec3(1e-6));
	for (int i = 0; i < ${MAX_FOG_LAMPS}; i++) {
		if (i >= uLampCount) break;
		vec3 b0 = (uLampBoxMin[i] - ro) * ird;
		vec3 b1 = (uLampBoxMax[i] - ro) * ird;
		vec3 bn = min(b0, b1);
		vec3 bf = max(b0, b1);
		float ta = max(max(bn.x, bn.y), max(bn.z, 0.0));
		float tb = min(min(bf.x, bf.y), min(bf.z, tm));
		if (tb <= ta) continue;
		vec3 L = uLampPos[i].xyz - ro;
		float s = dot(L, rd);
		float h = sqrt(max(dot(L, L) - s * s, 0.0025));
		scat += uLampCol[i] * (atan((tb - s) / h) - atan((ta - s) / h)) / h;
	}

#if VOL_STEPS > 0
	// zaklamp en zon/maan uit: geen stappen (de meeste pixels hebben dan niets te doen)
	if (uFlashOn > 0.5 || uMoonOn > 0.5) {
	int steps = min(VOL_STEPS, uVolSteps);
	float dt = tm / float(steps);
	float j = hhIgn(gl_FragCoord.xy);
	for (int k = 0; k < VOL_STEPS; k++) {
		if (k >= steps) break;
		vec3 p = ro + rd * ((float(k) + j) * dt);
		if (uFlashOn > 0.5) {
			vec3 d = p - uFlashPos;
			float dl = length(d);
			float c = dot(d / max(dl, 1e-3), uFlashDir);
			float cone = smoothstep(uFlashCos.x, uFlashCos.y, c);
			if (cone > 0.0) {
				float vis = 1.0;
#if VOL_SHADOW > 0
				if (uFlashShadowOn > 0.5) vis = hhShadow(uFlashShadow, uFlashShadowMat, p);
#endif
				// vooruit verstrooien (Godot: anisotropie 0,2): de bundel is feller als je erlangs kijkt
				float phase = 0.8 + 0.4 * dot(rd, uFlashDir);
				// vlak bij de lamp (en dus bij je ogen) geen mist: anders kijk je door een wolk
				scat += uFlashCol * cone * vis * phase * smoothstep(0.4, 2.5, dl) * dt / max(dl * dl, 1.0);
			}
		}
#if VOL_SHADOW > 1
		if (uMoonOn > 0.5) scat += uMoonCol * hhShadow(uMoonShadow, uMoonShadowMat, p) * dt;
#endif
	}
	}
#endif
	// volumetrische mist: uitdoving tot volumetric_fog_length, plus het verstrooide licht
	col = col * exp(-uVolDensity * tm) + scat * (uVolDensity * uVolAlbedo * 0.0795775);
	}
	float l = dot(col, vec3(0.299, 0.587, 0.114));
	return mix(col, vec3(l), uBw);
}
`;

/** Grootte van de lamp-pool (aantal echte lichtbronnen); wordt gezet voor de shaders compileren. */
export const renderConfig = {
  poolSize: 6,
  fogLamps: MAX_FOG_LAMPS,
  /**
   * Mist in de shader van elk materiaal (alleen VR: daar is geen nabewerking). Op een scherm doet
   * één pass in de nabewerking de mist (post.ts): kleinere materiaalshaders, die op D3D11 veel
   * sneller compileren, en per pixel één keer rekenen in plaats van voor elke laag overdraw.
   */
  fogInMaterial: false,
};

export const lightBoxUniforms = {
  uLightBoxMin: { value: [] as THREE.Vector3[] },
  uLightBoxMax: { value: [] as THREE.Vector3[] },
  /**
   * Globale belichting (Godot realistisch: SDFGI en SSIL) benaderd: elke lamp geeft in zijn ruimte
   * ook licht van alle kanten, zonder schaduw, zoals het teruggekaatste licht van muren en vloer.
   * 0 = uit (enge stijl).
   */
  uGIFill: { value: 0 },
};

/**
 * Licht van elke lamp uit de pool afsnijden aan de doos van zijn ruimte (in three's eigen lichtlus),
 * met het teruggekaatste licht (uGIFill) erbij.
 */
function patchLightLoop(shader: THREE.WebGLProgramParametersWithUniforms, wpos: string): void {
  const n = renderConfig.poolSize;
  if (n <= 0) return;
  Object.assign(shader.uniforms, lightBoxUniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>\nuniform vec3 uLightBoxMin[${n}];\nuniform vec3 uLightBoxMax[${n}];\nuniform float uGIFill;\n` +
        "float hhInBox(int i, vec3 p) { vec3 a = step(uLightBoxMin[i], p) * step(p, uLightBoxMax[i]); return a.x * a.y * a.z; }",
    )
    .replace(
      "#include <lights_fragment_begin>",
      THREE.ShaderChunk.lights_fragment_begin.replace(
        "getPointLightInfo( pointLight, geometryPosition, directLight );",
        `getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\tdirectLight.color *= hhInBox( UNROLLED_LOOP_INDEX, ${wpos} );\n\t\treflectedLight.indirectDiffuse += directLight.color * uGIFill * BRDF_Lambert( material.diffuseColor );`,
      ),
    );
}

/** Voegt de mist toe aan een standaardmateriaal van three.js (vlak voor de uitvoer). */
export function injectVolume(shader: THREE.WebGLProgramParametersWithUniforms, worldPosVarying: string): void {
  if (shader.fragmentShader.includes("#include <lights_fragment_begin>")) patchLightLoop(shader, worldPosVarying);
  // Godot: light_specular staat op elk licht standaard op 0,5 (de glans is half zo fel als in three.js)
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <lights_physical_pars_fragment>",
    THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      "reflectedLight.directSpecular += irradiance * BRDF_GGX(",
      "reflectedLight.directSpecular += 0.5 * irradiance * BRDF_GGX(",
    ),
  );
  // de stappen door de mist alleen als de mist in het materiaal zit (VR): anders zou elke andere
  // kwaliteit andere shaders geven voor iets dat ze niet gebruiken
  shader.defines = { ...(shader.defines || {}), HH_BUMP: volumeDefines.HH_BUMP, HH_FINE: volumeDefines.HH_FINE };
  if (!renderConfig.fogInMaterial) return;
  shader.defines = { ...shader.defines, ...volumeDefines };
  Object.assign(shader.uniforms, volumeUniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\n" + VOLUME_PARS)
    .replace("#include <opaque_fragment>", `outgoingLight = hhVolume(outgoingLight, ${worldPosVarying}, 0.0);\n#include <opaque_fragment>`);
}

/**
 * Bundel van de zaklamp en het richtingslicht (zon of maan) in de mist bijwerken (elk frame).
 * Zonder tweede argument blijft het richtingslicht zoals het is (Look werkt het zelf bij).
 */
export function syncShadowUniforms(flash: THREE.SpotLight | null, moon?: THREE.DirectionalLight | null): void {
  const u = volumeUniforms;
  if (flash && flash.castShadow && flash.shadow.map) {
    u.uFlashShadow.value = flash.shadow.map.texture;
    u.uFlashShadowMat.value.copy(flash.shadow.matrix);
    u.uFlashShadowOn.value = 1;
  } else {
    u.uFlashShadowOn.value = 0;
  }
  if (moon === undefined) return;
  if (moon && moon.visible && moon.castShadow && moon.shadow.map) {
    u.uMoonShadow.value = moon.shadow.map.texture;
    u.uMoonShadowMat.value.copy(moon.shadow.matrix);
    u.uMoonOn.value = 1;
  } else {
    u.uMoonOn.value = 0;
  }
}
