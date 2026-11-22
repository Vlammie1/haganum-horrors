import * as THREE from "three";

/**
 * Mist en lichtbundels in de shader van elk materiaal zelf (geen nabewerking).
 * Daardoor werkt het in VR precies zo als op een scherm: elk oog rekent zijn eigen straal.
 *
 * - Lampen: de lichtgloed in de mist rond elke lamp is analytisch (formule, geen stappen).
 * - Zaklamp en maan: een korte straalmars door de mist, met de schaduwkaart van de lamp,
 *   zodat meubels en kozijnen echte lichtbundels en schaduwstrepen in de mist geven.
 */
export const MAX_FOG_LAMPS = 12;

export const volumeUniforms = {
  uFogColor: { value: new THREE.Color(0.015, 0.015, 0.02) },
  uFogDensity: { value: 0.05 },
  uScatter: { value: 1.0 },
  uFogMax: { value: 22.0 },
  uTime: { value: 0 },
  uFrame: { value: 0 },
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
  uMoonCol: { value: new THREE.Vector3(0.3, 0.35, 0.5) },
  uMoonShadow: { value: null as THREE.Texture | null },
  uMoonShadowMat: { value: new THREE.Matrix4() },
  uBw: { value: 0 },
};

/** Aantal stappen door de mist per pixel: hangt af van de kwaliteit (0 = alleen de formules). */
export const volumeDefines = { VOL_STEPS: 8, VOL_SHADOW: 1, HH_BUMP: 1 };

export const VOLUME_PARS = /* glsl */ `
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uScatter;
uniform float uFogMax;
uniform float uTime;
uniform float uFrame;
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

vec3 hhVolume(vec3 col, vec3 wpos) {
	vec3 ro = cameraPosition;
	vec3 rd = wpos - ro;
	float t = length(rd);
	rd /= max(t, 1e-4);
	float tm = min(t, uFogMax);
	vec3 scat = vec3(0.0);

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
		float a = (atan((tb - s) / h) - atan((ta - s) / h)) / h;
		scat += uLampCol[i] * a * 0.015;
	}

#if VOL_STEPS > 0
	// zaklamp en maan uit: geen stappen (de meeste pixels hebben dan niets te doen)
	if (uFlashOn > 0.5 || uMoonOn > 0.5) {
	float dt = tm / float(VOL_STEPS);
	float j = hhIgn(gl_FragCoord.xy);
	for (int k = 0; k < VOL_STEPS; k++) {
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
				// vooruit verstrooien: de bundel is feller als je erlangs kijkt
				float phase = 0.6 + 0.8 * max(dot(rd, uFlashDir), 0.0);
				// vlak bij de lamp (en dus bij je ogen) geen mist: anders kijk je door een wolk
				scat += uFlashCol * cone * vis * phase * smoothstep(0.4, 2.5, dl) * dt / (1.0 + dl * dl * 0.2) * 0.07;
			}
		}
#if VOL_SHADOW > 1
		if (uMoonOn > 0.5) {
			scat += uMoonCol * hhShadow(uMoonShadow, uMoonShadowMat, p) * dt * 0.05;
		}
#endif
	}
	}
#endif

	float trans = exp(-uFogDensity * t);
	col = col * trans + uFogColor * (1.0 - trans) + scat * uScatter * uFogDensity * 6.0;
	float l = dot(col, vec3(0.299, 0.587, 0.114));
	return mix(col, vec3(l), uBw);
}
`;

/** Grootte van de lamp-pool (aantal echte lichtbronnen); wordt gezet voor de shaders compileren. */
export const renderConfig = { poolSize: 6, fogLamps: MAX_FOG_LAMPS };

export const lightBoxUniforms = {
  uLightBoxMin: { value: [] as THREE.Vector3[] },
  uLightBoxMax: { value: [] as THREE.Vector3[] },
};

/** Licht van elke lamp uit de pool afsnijden aan de doos van zijn ruimte (in three's eigen lichtlus). */
function patchLightLoop(shader: THREE.WebGLProgramParametersWithUniforms, wpos: string): void {
  const n = renderConfig.poolSize;
  if (n <= 0) return;
  Object.assign(shader.uniforms, lightBoxUniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>\nuniform vec3 uLightBoxMin[${n}];\nuniform vec3 uLightBoxMax[${n}];\n` +
        "float hhInBox(int i, vec3 p) { vec3 a = step(uLightBoxMin[i], p) * step(p, uLightBoxMax[i]); return a.x * a.y * a.z; }",
    )
    .replace(
      "#include <lights_fragment_begin>",
      THREE.ShaderChunk.lights_fragment_begin.replace(
        "getPointLightInfo( pointLight, geometryPosition, directLight );",
        `getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\tdirectLight.color *= hhInBox( UNROLLED_LOOP_INDEX, ${wpos} );`,
      ),
    );
}

/** Voegt de mist toe aan een standaardmateriaal van three.js (vlak voor de uitvoer). */
export function injectVolume(shader: THREE.WebGLProgramParametersWithUniforms, worldPosVarying: string): void {
  if (shader.fragmentShader.includes("#include <lights_fragment_begin>")) patchLightLoop(shader, worldPosVarying);
  Object.assign(shader.uniforms, volumeUniforms);
  shader.defines = { ...(shader.defines || {}), ...volumeDefines };
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\n" + VOLUME_PARS)
    .replace("#include <opaque_fragment>", `outgoingLight = hhVolume(outgoingLight, ${worldPosVarying});\n#include <opaque_fragment>`);
}

/** Bundel van de zaklamp en de maan in de mist bijwerken (elk frame). */
export function syncShadowUniforms(flash: THREE.SpotLight | null, moon: THREE.DirectionalLight | null): void {
  const u = volumeUniforms;
  if (flash && flash.castShadow && flash.shadow.map) {
    u.uFlashShadow.value = flash.shadow.map.texture;
    u.uFlashShadowMat.value.copy(flash.shadow.matrix);
    u.uFlashShadowOn.value = 1;
  } else {
    u.uFlashShadowOn.value = 0;
  }
  if (moon && moon.visible && moon.castShadow && moon.shadow.map) {
    u.uMoonShadow.value = moon.shadow.map.texture;
    u.uMoonShadowMat.value.copy(moon.shadow.matrix);
    u.uMoonOn.value = 1;
  } else {
    u.uMoonOn.value = 0;
  }
}
