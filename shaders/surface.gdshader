// Procedurele oppervlakken in wereldcoördinaten: geen textures nodig, dus geen
// auteursrecht op beeldmateriaal en de indeling kan vrij veranderen zonder UV-werk.
// Later kunnen CC0-textures (ambientCG, Poly Haven) dit per materiaal vervangen.
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

// 0 pleister, 1 natuursteen blokken, 2 tegellambrisering + pleister, 3 planken,
// 4 geblokte tegelvloer, 5 baksteen, 6 hal-vloer (cementtegels met rand), 7 effen geverfd,
// 8 cementtegels met kruismotief, 9 zwart-wit marmer in wisselende stroken
uniform int pattern = 0;
uniform vec3 base_color : source_color = vec3(0.85, 0.78, 0.6);
uniform vec3 accent_color : source_color = vec3(0.3, 0.42, 0.36);
uniform vec3 grout_color : source_color = vec3(0.55, 0.53, 0.48);
uniform vec3 motif_color : source_color = vec3(0.7, 0.45, 0.25);
uniform float motif_strength = 0.0;
uniform vec3 rail_color : source_color = vec3(0.92, 0.9, 0.85);
uniform float emission_strength = 0.0;
uniform float tile_size = 0.15;
uniform float wainscot_height = 1.5;
uniform float floor_y = 0.0;
uniform float roughness_base = 0.85;
uniform float grime = 0.35;

// Echte (CC0) textures, in wereldcoördinaten geprojecteerd. tex_mode 0: textuur geeft alleen
// structuur aan de eigen kleur; 1: textuur is de kleur (getint met base_color).
uniform bool use_tex = false;
uniform sampler2D tex_albedo : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_normal : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_rough : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform bool use_tex2 = false;
uniform sampler2D tex_albedo2 : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float tex_scale = 1.0;
uniform int tex_mode = 0;
uniform float tex_strength = 1.0;
uniform float normal_strength = 1.0;
uniform float bump_strength = 1.0;

global uniform float psx_snap;
global uniform float psx_vertex;

varying vec3 wpos;
varying vec3 wnrm;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnrm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	// enge stijl: hoekpunten springen naar een grof schermraster (wiebelende geometrie)
	vec4 clip = PROJECTION_MATRIX * (MODELVIEW_MATRIX * vec4(VERTEX, 1.0));
	if (psx_vertex > 0.0 && clip.w > 0.0) {
		vec2 res = vec2(psx_vertex * VIEWPORT_SIZE.x / VIEWPORT_SIZE.y, psx_vertex) * 0.5;
		clip.xy = floor(clip.xy / clip.w * res + 0.5) / res * clip.w;
	}
	POSITION = clip;
}

// Reliëf uit een hoogtewaarde via schermafgeleiden: werkt op elk vlak zonder tangenten.
vec3 bump(vec3 n, vec3 pos, float h) {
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

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
			mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float fbm(vec2 p) {
	float v = 0.0;
	float a = 0.5;
	for (int i = 0; i < 4; i++) {
		v += a * noise(p);
		p *= 2.03;
		a *= 0.5;
	}
	return v;
}

// Afstand tot de voeg in een raster; geeft 0 in de voeg, 1 in de tegel.
float grout_mask(vec2 cell_uv, float width) {
	vec2 f = fract(cell_uv);
	vec2 d = min(f, 1.0 - f);
	float m = min(d.x, d.y);
	return smoothstep(width * 0.5, width, m);
}

void fragment() {
	vec3 n = abs(wnrm);
	bool is_floor = n.y > 0.5;
	vec2 uv;
	vec3 ax_u;
	vec3 ax_v;
	if (is_floor) {
		uv = wpos.xz;
		ax_u = vec3(1.0, 0.0, 0.0);
		ax_v = vec3(0.0, 0.0, 1.0);
	} else if (n.x > n.z) {
		uv = vec2(wpos.z, wpos.y);
		ax_u = vec3(0.0, 0.0, 1.0);
		ax_v = vec3(0.0, 1.0, 0.0);
	} else {
		uv = vec2(wpos.x, wpos.y);
		ax_u = vec3(1.0, 0.0, 0.0);
		ax_v = vec3(0.0, 1.0, 0.0);
	}
	vec2 tuv = uv / tex_scale;
	if (psx_snap > 0.0) {
		uv = floor(uv * psx_snap) / psx_snap;
	}
	float local_y = wpos.y - floor_y;

	vec3 col = base_color;
	float rough = roughness_base;
	float relief = 0.0;   // hoogte in meters, voor voegen en randen
	float dark_tile = 0.0;
	float big = fbm(uv * 1.3);
	float fine = fbm(uv * 9.0);

	if (pattern == 0 || pattern == 7) {
		float k = pattern == 0 ? 0.12 : 0.05;
		col *= 1.0 - k + k * 2.0 * big;
		col *= 0.94 + 0.06 * fine;
	} else if (pattern == 1) {
		vec2 b = uv / vec2(0.6, 0.3);
		b.x += step(1.0, mod(floor(b.y), 2.0)) * 0.5;
		float g = grout_mask(b, 0.06);
		float tint = hash(floor(b));
		col *= 0.88 + 0.16 * tint;
		col *= 0.9 + 0.1 * fine;
		col = mix(grout_color, col, g);
		relief = g * 0.004;
	} else if (pattern == 2) {
		float top = wainscot_height;
		if (local_y < top) {
			vec2 t = uv / tile_size;
			float g = grout_mask(t, 0.07);
			float tint = hash(floor(t));
			vec3 tile = accent_color * (0.94 + 0.1 * tint);
			// motief: ruit in het midden en kwartcirkels in de hoeken (vormt cirkels over vier tegels)
			vec2 f = fract(t) - 0.5;
			float diamond = 1.0 - smoothstep(0.16, 0.2, abs(f.x) + abs(f.y));
			float ring = length(abs(f) - 0.5);
			float corner = smoothstep(0.2, 0.17, ring) * smoothstep(0.08, 0.11, ring);
			float petals = 1.0 - smoothstep(0.03, 0.05, abs(abs(f.x) - abs(f.y))) * step(length(f), 0.3) * step(0.2, abs(f.x) + abs(f.y));
			float m = max(max(diamond, corner), (1.0 - petals) * 0.7);
			tile = mix(tile, motif_color, m * motif_strength);
			if (local_y > top - 0.1) {
				// geglazuurde randtegel
				tile = mix(accent_color, motif_color, 0.6 * motif_strength + 0.2);
				g = grout_mask(vec2(uv.x / 0.3, (local_y - top) / 0.1), 0.08);
			} else if (local_y < 0.12) {
				tile = accent_color * 0.45;
			}
			col = mix(grout_color, tile, g);
			rough = mix(0.6, 0.12, g);
			relief = g * 0.003 + (1.0 - smoothstep(0.0, 0.5, length(fract(t) - 0.5))) * 0.0008;
		} else if (local_y < top + 0.06) {
			col = rail_color;
			rough = 0.5;
			relief = 0.01;
		} else {
			col *= 0.94 + 0.06 * big;
			col *= 0.97 + 0.03 * fine;
		}
	} else if (pattern == 3) {
		// planken: lengte langs de eerste as
		float board_w = 0.14;
		float row = floor(uv.y / board_w);
		float offs = hash(vec2(row, 3.1)) * 3.0;
		float seg = floor((uv.x + offs) / 1.8);
		float tint = hash(vec2(row, seg));
		float grain = noise(vec2((uv.x + offs) * 1.2, uv.y * 60.0));
		col *= 0.75 + 0.3 * tint;
		col *= 0.85 + 0.2 * grain;
		float edge = min(fract(uv.y / board_w), 1.0 - fract(uv.y / board_w));
		float edge2 = min(fract((uv.x + offs) / 1.8), 1.0 - fract((uv.x + offs) / 1.8)) * 1.8 / board_w;
		col *= mix(0.45, 1.0, smoothstep(0.0, 0.06, min(edge, edge2)));
		relief = smoothstep(0.0, 0.04, min(edge, edge2)) * 0.002;
	} else if (pattern == 4) {
		vec2 t = uv / tile_size;
		float g = grout_mask(t, 0.05);
		float c = mod(floor(t.x) + floor(t.y), 2.0);
		vec3 tile = mix(base_color, accent_color, c);
		tile *= 0.92 + 0.12 * hash(floor(t));
		col = mix(grout_color, tile, g);
		rough = mix(0.8, 0.45, g);
		relief = g * 0.003;
	} else if (pattern == 5) {
		vec2 b = uv / vec2(0.22, 0.065);
		b.x += step(1.0, mod(floor(b.y), 2.0)) * 0.5;
		float g = grout_mask(b, 0.12);
		float tint = hash(floor(b));
		col *= 0.8 + 0.3 * tint;
		col = mix(grout_color, col, g);
		relief = g * 0.008;
	} else if (pattern == 6) {
		// grote cementtegels in een ruitpatroon met een donkere rand
		vec2 t = uv / tile_size;
		vec2 f = fract(t) - 0.5;
		float diamond = abs(f.x) + abs(f.y);
		float g = grout_mask(t, 0.03);
		vec3 tile = diamond < 0.32 ? accent_color : base_color;
		if (diamond > 0.36 && diamond < 0.4) {
			tile = grout_color;
		}
		tile *= 0.92 + 0.1 * hash(floor(t));
		col = mix(grout_color * 0.7, tile, g);
		rough = 0.4;
		relief = g * 0.002;
	} else if (pattern == 8) {
		vec2 t = uv / tile_size;
		vec2 id = floor(t);
		float g = grout_mask(t, 0.05);
		// plus-vormen van vijf tegels op een verspringend raster
		vec2 c1 = mod(id, 6.0) - 2.0;
		vec2 c2 = mod(id + 3.0, 6.0) - 2.0;
		float p1 = float((c1.x == 0.0 && abs(c1.y) <= 1.0) || (c1.y == 0.0 && abs(c1.x) <= 1.0));
		float p2 = float((c2.x == 0.0 && abs(c2.y) <= 1.0) || (c2.y == 0.0 && abs(c2.x) <= 1.0));
		vec3 tile = mix(base_color, accent_color, max(p1, p2));
		tile *= 0.94 + 0.1 * hash(id);
		col = mix(grout_color, tile, g);
		rough = mix(0.8, 0.35, g);
		relief = g * 0.003;
	} else if (pattern == 9) {
		// rechthoekige stroken zwart en wit, per rij verspringend
		vec2 t = uv / vec2(tile_size * 2.0, tile_size);
		t.x += hash(vec2(floor(t.y), 1.7)) * 2.0;
		vec2 id = floor(t);
		float g = grout_mask(t * vec2(1.0, 1.0), 0.035);
		float dark = step(0.5, hash(id + 3.3));
		dark_tile = dark;
		vec3 tile = mix(base_color, accent_color, dark);
		tile *= 0.9 + 0.12 * fbm(uv * 4.0 + id);
		col = mix(grout_color, tile, g);
		rough = 0.25;
		relief = g * 0.0015;
	}

	// echte textuur erover
	vec3 tex_n = vec3(0.0, 0.0, 1.0);
	if (use_tex) {
		vec3 ta = texture(tex_albedo, tuv).rgb;
		if (use_tex2 && dark_tile > 0.5) {
			ta = texture(tex_albedo2, tuv).rgb;
		}
		if (tex_mode == 1) {
			// volledige kleur uit de textuur, behalve in voegen
			vec3 full = ta * base_color / max(0.0001, dot(base_color, vec3(0.333)));
			if (use_tex2) {
				full = ta;
			}
			float in_tile = (pattern == 9) ? smoothstep(0.0003, 0.0012, relief) : 1.0;
			col = mix(col, full, tex_strength * in_tile);
		} else {
			float lum = dot(ta, vec3(0.299, 0.587, 0.114));
			float avg = dot(textureLod(tex_albedo, vec2(0.5), 10.0).rgb, vec3(0.299, 0.587, 0.114));
			col *= mix(1.0, lum / max(avg, 0.05), tex_strength);
		}
		rough = mix(rough, texture(tex_rough, tuv).r, 0.6 * tex_strength);
		vec2 nxy = texture(tex_normal, tuv).rg * 2.0 - 1.0;
		tex_n = vec3(nxy * normal_strength, sqrt(max(0.0, 1.0 - dot(nxy, nxy))));
	}

	// vuil: donkerder onderaan de muur en in vlekken
	if (!is_floor) {
		float low = 1.0 - smoothstep(0.0, 0.5, local_y);
		col *= 1.0 - grime * 0.45 * low;
	}
	float blotch = smoothstep(0.55, 0.85, fbm(uv * 0.6 + 7.0));
	col *= 1.0 - grime * 0.35 * blotch;
	rough = clamp(rough + blotch * 0.15, 0.0, 1.0);

	ALBEDO = col;
	ROUGHNESS = clamp(rough, 0.04, 1.0);
	EMISSION = col * emission_strength;

	// normaal: textuur (wereldassen van de projectie) en daarna het reliëf van voegen
	vec3 wn = normalize(wnrm);
	vec3 world_n = normalize(ax_u * tex_n.x - ax_v * tex_n.y + wn * tex_n.z);
	vec3 vn = normalize((VIEW_MATRIX * vec4(world_n, 0.0)).xyz);
	if (bump_strength > 0.0 && psx_snap == 0.0) {
		vn = bump(vn, VERTEX, relief * bump_strength);
	}
	NORMAL = vn;
}
