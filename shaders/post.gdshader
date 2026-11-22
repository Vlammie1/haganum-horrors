// Nabewerking over het 3D-beeld (onder de HUD).
// Enge stijl: grove pixels, beperkte kleuren met dithering, VHS-storing, korrel en vignet.
// Bril: alles zwart-wit, in beide stijlen.
shader_type canvas_item;

uniform sampler2D screen : hint_screen_texture, filter_nearest;
uniform bool scary = false;
uniform float pixel_h = 200.0;
uniform float levels = 20.0;
uniform float saturation = 1.0;
uniform float bw = 0.0;
uniform float vhs = 1.0;
uniform float grain = 0.05;
uniform float vignette = 0.35;
uniform vec3 tint = vec3(1.0);

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

float bayer4(vec2 p) {
	int x = int(mod(p.x, 4.0));
	int y = int(mod(p.y, 4.0));
	int i = x + y * 4;
	float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
	return m[i] / 16.0 - 0.5;
}

void fragment() {
	vec2 uv = SCREEN_UV;
	vec2 res = vec2(pixel_h * SCREEN_PIXEL_SIZE.y / SCREEN_PIXEL_SIZE.x, pixel_h);
	vec3 col;
	if (scary) {
		// VHS: rustig beeld met af en toe een korte storing. Geen constante lijnverspringing meer:
		// die liet randen en lampen rafelen en trok lichtvlekken uit tot horizontale strepen.
		float line = floor(uv.y * res.y);
		float burst_t = floor(TIME * 3.0);
		float burst = step(0.94, hash(vec2(burst_t, 7.1)));
		float jitter = (hash(vec2(line, floor(TIME * 15.0))) - 0.5) * 0.004 * burst;
		float band_pos = fract(TIME * 0.045);
		float band = smoothstep(0.03, 0.0, abs(uv.y - band_pos));
		uv.x += (jitter + band * (hash(vec2(line, TIME)) - 0.5) * 0.006) * vhs;
		vec2 puv = (floor(uv * res) + 0.5) / res;
		float ca = (0.0007 + 0.0015 * burst) * vhs;
		col.r = texture(screen, puv + vec2(ca, 0.0)).r;
		col.g = texture(screen, puv).g;
		col.b = texture(screen, puv - vec2(ca, 0.0)).b;
		// beperkte kleuren met geordende dithering op het grove raster
		col = floor(col * levels + bayer4(floor(uv * res)) + 0.5) / levels;
		col *= 0.93 + 0.07 * sin(uv.y * res.y * 6.2831);
		col += band * 0.03 * vhs;
	} else {
		col = texture(screen, uv).rgb;
	}
	float l = dot(col, vec3(0.299, 0.587, 0.114));
	col = mix(vec3(l), col, saturation * (1.0 - bw));
	col *= tint;
	col += (hash(uv * 731.0 + fract(TIME) * 97.0) - 0.5) * grain;
	float v = smoothstep(0.35, 0.95, length((SCREEN_UV - 0.5) * vec2(1.25, 1.0)));
	col *= 1.0 - v * vignette;
	COLOR = vec4(col, 1.0);
}
