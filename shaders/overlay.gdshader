// Vignet, filmkorrel en een rode rand bij uitputting. Ligt over het hele beeld.
shader_type canvas_item;

uniform float vignette = 0.55;
uniform float grain = 0.06;
uniform float exhaustion = 0.0;
uniform float blackness = 0.0;
uniform float eyelids = 1.0;

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void fragment() {
	vec2 uv = UV - 0.5;
	float d = length(uv * vec2(1.0, 0.8));
	float v = smoothstep(0.35, 0.85, d) * vignette;
	float n = (hash(UV * 900.0 + fract(TIME * 7.0) * 100.0) - 0.5) * grain;
	float pulse = exhaustion * (0.6 + 0.4 * sin(TIME * 6.0));
	vec3 col = vec3(0.25, 0.0, 0.0) * pulse * smoothstep(0.25, 0.8, d);
	float a = clamp(v + pulse * 0.35 * smoothstep(0.3, 0.8, d), 0.0, 1.0);
	a = max(a, blackness);
	// oogleden: van boven en onder dicht, met een zachte, ronde rand
	float lid = (1.0 - eyelids) * 0.62 + 0.0;
	float edge = abs(UV.y - 0.5) - (0.5 - lid) + pow(abs(UV.x - 0.5), 2.0) * 0.35 * (1.0 - eyelids);
	a = max(a, smoothstep(-0.04, 0.02, edge) * step(0.001, 1.0 - eyelids));
	COLOR = vec4(col + n, a + abs(n));
}
