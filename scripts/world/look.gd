class_name Look
extends Node
## Beeldstijl, tijd van de dag en de examenbril op één plek.
##   style "realistisch": volle resolutie, TAA, globale belichting (SDFGI), SSIL, SSR, AgX, automatische belichting.
##   style "eng":         lage resolutie met harde pixels, wiebelende hoekpunten, dithering, VHS-storing, dichte mist.
##   time "dag" of "nacht"; bril: alles zwart-wit.

var settings: Dictionary
var style := "realistisch"
var time := "nacht"
var bril := false
## Pas waar als Mevrouw Kraai je de bril heeft opgezet; daarvoor kun je hem niet op of af zetten.
var bril_owned := false
var worklight := false
var builder: BuildingBuilder
var player: Player
var hud: Hud

var env: Environment
var cam_attr: CameraAttributesPractical
var sun: DirectionalLight3D
var moon: DirectionalLight3D
var sky: Sky
var post: ShaderMaterial
var _post_layer: CanvasLayer


func setup(p_settings: Dictionary) -> void:
	settings = p_settings
	env = Environment.new()
	env.volumetric_fog_albedo = Color(0.85, 0.85, 0.85)
	env.volumetric_fog_ambient_inject = 0.0
	env.glow_enabled = true
	env.adjustment_enabled = true
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.36, 0.52, 0.78)
	sky_mat.sky_horizon_color = Color(0.78, 0.82, 0.86)
	sky_mat.ground_horizon_color = Color(0.6, 0.6, 0.58)
	sky_mat.ground_bottom_color = Color(0.25, 0.24, 0.22)
	sky = Sky.new()
	sky.sky_material = sky_mat
	cam_attr = CameraAttributesPractical.new()
	cam_attr.auto_exposure_scale = 0.35
	cam_attr.auto_exposure_speed = 1.2
	var we := WorldEnvironment.new()
	we.environment = env
	we.camera_attributes = cam_attr
	add_child(we)

	# zon (overdag) en maan (nacht): vallen alleen binnen via ramen en dakramen
	sun = DirectionalLight3D.new()
	sun.name = "Sun"
	sun.light_color = Color(1.0, 0.95, 0.86)
	sun.light_energy = 3.0
	sun.shadow_enabled = true
	sun.shadow_bias = 0.04
	sun.shadow_normal_bias = 1.0
	sun.directional_shadow_max_distance = 60.0
	sun.rotation_degrees = Vector3(-38, 150, 0)
	add_child(sun)
	moon = DirectionalLight3D.new()
	moon.name = "Moon"
	moon.light_color = Color(0.55, 0.65, 0.95)
	moon.light_energy = float(settings.get("moon", 0.45))
	moon.light_volumetric_fog_energy = 2.0
	moon.shadow_enabled = true
	moon.shadow_bias = 0.05
	moon.shadow_normal_bias = 1.0
	moon.directional_shadow_max_distance = 45.0
	moon.rotation_degrees = Vector3(-55, 35, 0)
	add_child(moon)

	# nabewerking onder de HUD
	var layer := CanvasLayer.new()
	layer.layer = 5
	# in VR bestaat geen plat scherm om na te bewerken (VR.apply_look doet de bril via de omgeving)
	layer.visible = not VR.active
	_post_layer = layer
	add_child(layer)
	var rect := ColorRect.new()
	rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	post = ShaderMaterial.new()
	post.shader = load("res://shaders/post.gdshader")
	rect.material = post
	layer.add_child(rect)


## 3D-resolutie in de enge stijl precies gelijk aan het pixelraster van de nabewerking.
## Twee net verschillende rasters (3D op 30% en de nabewerking op 200 lijnen) gaven
## ongelijke pixels: randen en lampen rafelden tot trapjes en strepen.
func _eng_scale() -> float:
	var h := float(get_viewport().get_visible_rect().size.y)
	if h <= 0.0:
		return float(settings.get("eng_scale", 0.3))
	return clampf(float(settings.get("eng_pixel_h", 200.0)) / h, 0.1, 1.0)


func _ready() -> void:
	get_viewport().size_changed.connect(func():
		# in VR bepaalt de kwaliteit de resolutie (VR.apply_look), niet het pixelraster
		if style != "realistisch" and not VR.active:
			get_viewport().scaling_3d_scale = _eng_scale())


func apply() -> void:
	var real := style == "realistisch"
	var day := time == "dag"
	var vp := get_viewport()

	if real:
		vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
		vp.scaling_3d_scale = float(settings.get("real_scale", 1.0))
		if OS.has_feature("web"):
			# website: de 3D op een lagere resolutie, het beeld wordt opgeschaald
			vp.scaling_3d_scale = 0.6
		vp.use_taa = bool(settings.get("taa", true))
		vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED if vp.use_taa else Viewport.SCREEN_SPACE_AA_FXAA
		RenderingServer.global_shader_parameter_set("psx_snap", 0.0)
		RenderingServer.global_shader_parameter_set("psx_vertex", 0.0)
	else:
		# de eenvoudige renderer van de website kent alleen bilineair opschalen
		vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR if OS.has_feature("web") else Viewport.SCALING_3D_MODE_NEAREST
		vp.scaling_3d_scale = _eng_scale()
		vp.use_taa = false
		vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED
		RenderingServer.global_shader_parameter_set("psx_snap", float(settings.get("eng_texels_per_meter", 28.0)))
		# wiebelende hoekpunten rekenen op een raster per scherm; in een bril wiebelt dan elk oog
		# anders, en dat maakt misselijk
		RenderingServer.global_shader_parameter_set("psx_vertex", 0.0 if VR.active else float(settings.get("eng_vertex_grid", 120.0)))

	env.tonemap_mode = Environment.TONE_MAPPER_AGX if real else Environment.TONE_MAPPER_FILMIC
	env.tonemap_exposure = 1.15 if real else 1.25
	env.sdfgi_enabled = real and bool(settings.get("gi", true))
	env.sdfgi_use_occlusion = true
	env.sdfgi_bounce_feedback = 0.6
	env.sdfgi_min_cell_size = 0.1
	env.sdfgi_cascades = 4
	env.sdfgi_energy = 0.8
	env.ssil_enabled = real
	env.ssr_enabled = real
	env.ssr_max_steps = 48
	env.ssao_enabled = bool(settings.get("ssao", true))
	env.ssao_intensity = 1.6 if real else 2.0
	# realistisch: bredere schaduw in hoeken en onder meubels, en licht dat van muren terugkaatst
	env.ssao_radius = 1.4 if real else 1.0
	env.ssao_detail = 0.8
	env.ssao_light_affect = 0.15 if real else 0.0
	env.ssil_intensity = 1.3
	env.ssil_radius = 6.0
	env.glow_intensity = 0.35 if real else 0.4
	env.glow_bloom = 0.02 if real else 0.02
	env.glow_hdr_threshold = 1.0 if real else 1.4
	env.adjustment_saturation = 1.0 if real else 1.0
	env.adjustment_contrast = 1.0 if real else 1.1
	cam_attr.auto_exposure_enabled = real
	if OS.has_feature("web"):
		# website (ook op een chromebook): alles wat veel rekenwerk kost uit
		env.sdfgi_enabled = false
		env.ssil_enabled = false
		env.ssr_enabled = false
		env.ssao_enabled = false
		env.glow_enabled = false
		cam_attr.auto_exposure_enabled = false
		vp.use_taa = false
		vp.msaa_3d = Viewport.MSAA_DISABLED
		vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED

	sun.visible = day
	moon.visible = not day
	if day:
		env.background_mode = Environment.BG_SKY
		env.sky = sky
		env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
		env.ambient_light_energy = 1.0 if real else 0.35
		env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	else:
		env.background_mode = Environment.BG_COLOR
		env.background_color = Color.BLACK
		env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		env.ambient_light_color = Color(0.45, 0.48, 0.6)
		env.ambient_light_energy = float(settings.get("ambient", 0.05)) * (1.0 if real else 0.6)
		env.reflected_light_source = Environment.REFLECTION_SOURCE_DISABLED
	if worklight:
		env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		env.ambient_light_color = Color(1, 1, 1)
		env.ambient_light_energy = 1.2

	env.fog_enabled = not worklight
	env.fog_light_color = Color(0.015, 0.015, 0.02) if not day else Color(0.7, 0.72, 0.75)
	env.fog_density = (0.002 if day else 0.02) if real else (0.02 if day else 0.05)
	env.volumetric_fog_enabled = bool(settings.get("volumetric_fog", true)) and not worklight and not OS.has_feature("web")
	sun.shadow_enabled = not OS.has_feature("web")
	moon.shadow_enabled = not OS.has_feature("web")
	env.volumetric_fog_density = (0.004 if day else 0.015) if real else 0.045
	env.volumetric_fog_length = 40.0 if real else 18.0

	if builder != null:
		builder.set_daylight(day)

	post.set_shader_parameter("scary", not real)
	post.set_shader_parameter("pixel_h", float(settings.get("eng_pixel_h", 200.0)))
	post.set_shader_parameter("levels", 18.0)
	post.set_shader_parameter("saturation", 1.0 if real else 0.95)
	post.set_shader_parameter("tint", Vector3(1, 1, 1) if real else Vector3(1.0, 0.97, 0.92))
	post.set_shader_parameter("grain", 0.015 if real else 0.07)
	post.set_shader_parameter("vignette", 0.25 if real else 0.45)
	post.set_shader_parameter("vhs", 0.0 if real else 1.0)
	post.set_shader_parameter("bw", 1.0 if bril else 0.0)
	if hud != null:
		hud.set_overlay(0.2 if real else 0.55, 0.0 if real else 0.05)
	if player != null:
		player.set_style(real)
	if VR.active:
		var vr_prefs: Dictionary = UiKit.load_prefs()
		var main := get_parent()
		if main != null and main.get("vr_rig") != null:
			vr_prefs = main.vr_rig.prefs
		VR.apply_look(self, vr_prefs)
