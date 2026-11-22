// Procedurele oppervlakken in wereldcoördinaten: geen textures nodig, dus geen
// auteursrecht op beeldmateriaal en de indeling kan vrij veranderen zonder UV-werk.
// Later kunnen CC0-textures (ambientCG, Poly Haven) dit per materiaal vervangen.
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

// 0 pleister, 1 natuursteen blokken, 2 tegellambrisering + pleister, 3 planken,
// 4 geblokte tegelvloer, 5 baksteen, 6 hal-vloer (cementtegels met rand), 7 effen geverfd,
// 8 cementtegels met kruismotief, 9 zwart-wit marmer in wisselende stroken,
// 10 halvloer (grijs-wit geblokt marmer), 11 gangvloer (crème met okerkleurige blokjes in
// schuine banen), 12 glas-in-lood (gevlochten loodlijnen, eigen licht)
uniform int pattern = 0;
// motief van de tegellambrisering: 0 ruit en kwartcirkels, 1 achtpuntige ster (gangen),
// 2 Delfts (blauw met gele rozetten in een vierpasraster, hal en trappenhuis)
uniform int motif_kind = 0;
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
			vec2 f = fract(t) - 0.5;
			if (motif_kind == 1) {
				// achtpuntige ster (vierkant plus ruit) op de even tegels, klein rozetje op de oneven
				vec2 a = abs(f);
				float sq = max(a.x, a.y);
				float di = (a.x + a.y) * 0.7071;
				float star = 1.0 - smoothstep(0.2, 0.23, min(sq, di));
				float hole = 1.0 - smoothstep(0.06, 0.08, length(f));
				float alt = mod(floor(t.x) + floor(t.y), 2.0);
				float ros = (1.0 - smoothstep(0.1, 0.12, length(f))) * smoothstep(0.04, 0.05, length(f));
				float ring = smoothstep(0.03, 0.0, abs(length(f) - 0.36)) * 0.6;
				float m = alt < 0.5 ? max(star - hole * 0.7, ring) : max(ros, ring);
				tile = mix(tile, alt < 0.5 ? motif_color : mix(motif_color, vec3(0.45, 0.5, 0.55), 0.6), m * motif_strength);
			} else if (motif_kind == 2) {
				// Delfts: vierpas over vier tegels, wit met een gele rozet, daaromheen dicht blauw met witte bloempjes
				vec2 c = fract(t * 0.5) * 2.0 - 1.0;
				vec2 ac = abs(c);
				float lobe = min(min(length(ac - vec2(0.42, 0.0)), length(ac - vec2(0.0, 0.42))), length(c) + 0.12) - 0.4;
				float inside = 1.0 - smoothstep(-0.02, 0.02, lobe);
				float edge = 1.0 - smoothstep(0.0, 0.05, abs(lobe + 0.03));
				vec2 g2 = fract(t * 3.0) - 0.5;
				float dots = 1.0 - smoothstep(0.14, 0.22, length(g2));
				float petals = 0.5 + 0.5 * cos(atan(c.y, c.x) * 8.0);
				float rose = 1.0 - smoothstep(0.18 + 0.08 * petals, 0.24 + 0.08 * petals, length(c));
				float heart = 1.0 - smoothstep(0.06, 0.09, length(c));
				// ook een rozet op de hoeken van het raster (tussen de vierpassen)
				float corner = 1.0 - smoothstep(0.16, 0.22, length(ac - 1.0));
				vec3 white = vec3(0.93, 0.92, 0.86);
				vec3 blue = motif_color;
				vec3 yellow = vec3(0.86, 0.66, 0.22);
				vec3 outside = mix(blue, white, dots * 0.45);
				vec3 inner = mix(mix(white, blue, 0.4 * (1.0 - smoothstep(0.3, 0.5, length(c)))), yellow, rose * 0.9);
				inner = mix(inner, blue, heart);
				vec3 dec = mix(outside, inner, inside);
				dec = mix(dec, blue * 0.8, edge);
				dec = mix(dec, yellow * 0.9, corner * 0.8);
				tile = mix(tile, dec * (0.95 + 0.08 * tint), motif_strength);
			} else {
				// motief: ruit in het midden en kwartcirkels in de hoeken (vormt cirkels over vier tegels)
				float diamond = 1.0 - smoothstep(0.16, 0.2, abs(f.x) + abs(f.y));
				float ring = length(abs(f) - 0.5);
				float corner = smoothstep(0.2, 0.17, ring) * smoothstep(0.08, 0.11, ring);
				float petals = 1.0 - smoothstep(0.03, 0.05, abs(abs(f.x) - abs(f.y))) * step(length(f), 0.3) * step(0.2, abs(f.x) + abs(f.y));
				float m = max(max(diamond, corner), (1.0 - petals) * 0.7);
				tile = mix(tile, motif_color, m * motif_strength);
			}
			if (local_y > top - 0.1) {
				// geglazuurde randtegel
				tile = motif_kind == 2 ? mix(motif_color, vec3(0.05), 0.55) : (motif_kind == 1 ? accent_color * 0.9 : mix(accent_color, motif_color, 0.6 * motif_strength + 0.2));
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
	} else if (pattern == 10) {
		// grijs en wit marmer: witte tegels in paren die per rij een tegel opschuiven (trapjes)
		vec2 t = uv / tile_size;
		vec2 id = floor(t);
		float g = grout_mask(t, 0.025);
		float w = step(mod(id.x + id.y, 4.0), 1.5);
		// op een groter raster wisselt het patroon van richting, zodat het geen strepen worden
		if (mod(floor(id.x / 8.0) + floor(id.y / 8.0), 2.0) > 0.5) {
			w = step(mod(id.x - id.y, 4.0), 1.5);
		}
		float dark = 1.0 - w;
		dark_tile = dark;
		vec3 tile = mix(base_color, accent_color, dark);
		tile *= 0.9 + 0.12 * fbm(uv * 4.0 + id);
		col = mix(grout_color, tile, g);
		rough = 0.22;
		relief = g * 0.0015;
	} else if (pattern == 11) {
		// crème tegels met okerkleurige tegels om en om in schuine banen
		vec2 t = uv / tile_size;
		vec2 id = floor(t);
		float g = grout_mask(t, 0.06);
		float chk = 1.0 - mod(id.x + id.y, 2.0);
		float band = step(mod(id.x - id.y, 10.0), 3.5);
		float oc = chk * band;
		vec3 tile = mix(base_color, accent_color, oc);
		tile *= 0.93 + 0.1 * hash(id);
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
		float lead = min(circ, diag * 0.7);
		float m = 1.0 - smoothstep(0.02, 0.035, lead);
		float tint = hash(floor(t * 2.0));
		vec3 glass = mix(base_color, accent_color, step(0.6, tint) * 0.7);
		glass *= 0.85 + 0.2 * fbm(uv * 6.0);
		col = mix(glass, grout_color, m);
		rough = 0.1;
		relief = (1.0 - m) * 0.002;
	} else if (pattern == 13) {
		float v = clamp((local_y - wainscot_height) / tile_size, 0.0, 1.0);
		float u = uv.x / tile_size;
		vec3 sky = mix(vec3(0.84, 0.8, 0.66), vec3(0.5, 0.62, 0.76), smoothstep(0.5, 1.0, v));
		float hill = 0.42 + 0.1 * fbm(vec2(u * 1.3, 2.0)) + 0.05 * sin(u * 2.1);
		float hill2 = 0.3 + 0.08 * fbm(vec2(u * 2.2, 5.0));
		vec3 c = sky;
		c = mix(c, vec3(0.62, 0.58, 0.4), smoothstep(hill + 0.01, hill - 0.01, v));
		c = mix(c, vec3(0.7, 0.55, 0.38), smoothstep(hill2 + 0.01, hill2 - 0.01, v));
		// cipressen en boomkruinen als donkere vegen
		float cx = fract(u * 0.9 + 0.3) - 0.5;
		float cyp = (1.0 - smoothstep(0.03, 0.06, abs(cx) * (1.2 + 2.0 * (v - hill)))) * step(hill - 0.05, v) * step(v, hill + 0.38 + 0.1 * hash(vec2(floor(u * 0.9 + 0.3), 1.0)));
		c = mix(c, vec3(0.3, 0.38, 0.33), cyp * 0.8);
		float crown = smoothstep(0.62, 0.7, fbm(vec2(u * 3.0, v * 4.0) + 3.0)) * step(hill, v) * step(v, hill + 0.3);
		c = mix(c, vec3(0.42, 0.5, 0.38), crown * 0.7);
		// een lichte, vage figuur in een gewaad
		vec2 fp = vec2(fract(u * 0.35) - 0.5, v - 0.42);
		float fig = 1.0 - smoothstep(0.0, 0.03, length(fp / vec2(0.07, 0.24)) - 1.0);
		float head = 1.0 - smoothstep(0.0, 0.02, length(vec2(fp.x, v - 0.71) / vec2(0.035, 0.05)) - 1.0);
		c = mix(c, vec3(0.88, 0.85, 0.78), max(fig, head) * 0.75);
		// verweerd: vlekkerig en flets
		c = mix(c, vec3(dot(c, vec3(0.33))), 0.1);
		c = (c - 0.6) * 1.35 + 0.55;
		c *= 0.88 + 0.16 * fbm(uv * 3.0);
		// rand en een band eronder voor de tekst
		float edge = min(min(v, 1.0 - v), 1.0) * tile_size;
		c = mix(vec3(0.45, 0.38, 0.3), c, smoothstep(0.02, 0.05, edge));
		col = c;
		rough = 0.9;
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
			float in_tile = (pattern == 9 || pattern == 10) ? smoothstep(0.0003, 0.0012, relief) : 1.0;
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
	if (pattern == 12) {
		EMISSION *= smoothstep(0.0005, 0.0015, relief);
	}

	// normaal: textuur (wereldassen van de projectie) en daarna het reliëf van voegen
	vec3 wn = normalize(wnrm);
	vec3 world_n = normalize(ax_u * tex_n.x - ax_v * tex_n.y + wn * tex_n.z);
	vec3 vn = normalize((VIEW_MATRIX * vec4(world_n, 0.0)).xyz);
	if (bump_strength > 0.0 && psx_snap == 0.0) {
		vn = bump(vn, VERTEX, relief * bump_strength);
	}
	NORMAL = vn;
}
