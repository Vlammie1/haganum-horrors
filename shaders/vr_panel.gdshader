// VR: een 2D-scherm (HUD, menu) op een rechthoek in de wereld, altijd zichtbaar (ook als je
// vlak voor een muur staat). Zonder licht, mist of schaduw. Zie ook vr_panel_depth.gdshader.
shader_type spatial;
render_mode unshaded, fog_disabled, shadows_disabled, cull_disabled, depth_test_disabled, depth_draw_never, blend_mix;

uniform sampler2D tex : source_color, filter_linear;
uniform float opacity = 1.0;
// de tonemapper (AgX) maakt wit grijzig; dit compenseert dat zodat tekst helder blijft
uniform float brightness = 1.15;

void fragment() {
	vec4 c = texture(tex, UV);
	ALBEDO = c.rgb * brightness;
	ALPHA = c.a * opacity;
}
