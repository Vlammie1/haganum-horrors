// VR: een 2D-scherm (HUD, menu) op een rechthoek in de wereld, met gewone diepte (de radar om je pols:
// je hand kan ervoor zitten). Zonder licht, mist of schaduw.
shader_type spatial;
render_mode unshaded, fog_disabled, shadows_disabled, cull_disabled, depth_draw_never, blend_mix;

uniform sampler2D tex : source_color, filter_linear;
uniform float opacity = 1.0;
// de tonemapper (AgX) maakt wit grijzig; dit compenseert dat zodat tekst helder blijft
uniform float brightness = 1.15;

void fragment() {
	vec4 c = texture(tex, UV);
	ALBEDO = c.rgb * brightness;
	ALPHA = c.a * opacity;
}
