import * as THREE from "three";

/**
 * shaders/vr_overlay.gdshader. VR: wat op een monitor over het hele beeld ligt (overlay.gdshader en
 * de storing bij het schrikmoment), nu als bol om je ogen: vignet, rode rand bij uitputting, zwart,
 * oogleden, flitsen. Plus twee dingen die alleen in VR bestaan: een comfortrand die smaller wordt
 * als je beweegt of draait, en zwart als je hoofd in een muur steekt.
 *
 * (shaders/vr_panel.gdshader en vr_panel_depth.gdshader zijn in src/xr/vr_panel.ts een
 * MeshBasicMaterial zonder tonemapper, met of zonder dieptetest.)
 */
export function makeOverlayMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      vignette: { value: 0.2 },
      grain: { value: 0.0 },
      exhaustion: { value: 0.0 },
      blackness: { value: 0.0 },
      eyelids: { value: 1.0 },
      comfort: { value: 0.0 },
      wall: { value: 0.0 },
      flash: { value: new THREE.Vector4(0, 0, 0, 0) },
      // halve kijkhoek waarop "de rand van het scherm" ligt
      half_fov: { value: 50.0 },
      TIME: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
varying vec3 vView;
void main() {
	vec4 mv = modelViewMatrix * vec4(position, 1.0);
	vView = mv.xyz;
	gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
uniform float vignette;
uniform float grain;
uniform float exhaustion;
uniform float blackness;
uniform float eyelids;
uniform float comfort;
uniform float wall;
uniform vec4 flash;
uniform float half_fov;
uniform float TIME;
varying vec3 vView;

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
	vec3 d = normalize(vView);
	// richting -> schermcoordinaten: (0,0) midden, +-0.5 aan de rand van het gezichtsveld
	float k = 0.5 / tan(radians(half_fov));
	vec2 p = d.xy / max(-d.z, 0.04) * k;
	if (d.z > -0.04) {
		p = normalize(d.xy + vec2(0.0001)) * 4.0;
	}
	vec2 uv = vec2(p.x + 0.5, 0.5 - p.y);
	float dist = length(p * vec2(1.0, 0.8));
	float v = smoothstep(0.35, 0.85, dist) * vignette;
	float n = (hash(uv * 900.0 + fract(TIME * 7.0) * 100.0) - 0.5) * grain;
	float pulse = exhaustion * (0.6 + 0.4 * sin(TIME * 6.0));
	vec3 col = vec3(0.25, 0.0, 0.0) * pulse * smoothstep(0.25, 0.8, dist);
	float a = clamp(v + pulse * 0.35 * smoothstep(0.3, 0.8, dist), 0.0, 1.0);
	a = max(a, blackness);
	// oogleden van boven en onder
	float lid = (1.0 - eyelids) * 0.62;
	float edge = abs(uv.y - 0.5) - (0.5 - lid) + pow(abs(uv.x - 0.5), 2.0) * 0.35 * (1.0 - eyelids);
	a = max(a, smoothstep(-0.04, 0.02, edge) * step(0.001, 1.0 - eyelids));
	// comfortrand: hoe meer comfort, hoe smaller het heldere midden
	float r = mix(1.6, 0.32, comfort);
	a = max(a, smoothstep(r, r + 0.22, length(p)) * step(0.001, comfort));
	a = max(a, wall);
	col = mix(col, flash.rgb, flash.a);
	a = max(a, flash.a);
	gl_FragColor = vec4(col + n, clamp(a + abs(n), 0.0, 1.0));
}`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.BackSide,
    toneMapped: false,
  });
}
