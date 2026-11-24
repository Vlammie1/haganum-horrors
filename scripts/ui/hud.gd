class_name Hud
extends CanvasLayer
## Zo weinig mogelijk in beeld: een stip, een korte actie bij E, een dunne staminalijn
## die alleen verschijnt als je hem gebruikt, en verhaaltekst in typemachineletter.
## Rechtsonder de hulpmiddelen die je bij je hebt (met hun toets), linksonder het scherm van
## de radar als die aan staat. Rechtsboven hoe lang de poort nog open is (zodra de klok loopt).

const INK := Color(0.93, 0.9, 0.84)

var player: Player
var _dot: ColorRect
var _prompt: Label
var _stamina_back: ColorRect
var _stamina_fill: ColorRect
var _message: Label
var _overlay: ColorRect
var _overlay_mat: ShaderMaterial
var _debug: Label
var _msg_time := 0.0
var _stamina_alpha := 0.0
var _fade := 1.0
var _fade_target := 0.0
var debug_visible := false
var _glitch_t := 0.0
var _glitch_root: Control
var _glitch_flash: ColorRect
var _glitch_bars: Array[ColorRect] = []
var _radar: RadarView
var _tools: VBoxContainer
var _clock: Control
var _clock_time: Label
var _clock_alpha := 0.0
var _clock_left := -1.0
## De laatste twee minuten: rood (het monster komt eraan als de poort dicht is).
const CLOCK_URGENT := 120.0
const CLOCK_RED := Color(0.86, 0.28, 0.24)
## Voor VR: de knop voor de actie (in plaats van E), toetsnamen bij de hulpmiddelen en een
## filter dat toetsen in teksten omzet naar knoppen van de controllers (zie VR.hint).
var interact_key := "E"
var tool_keys := {}
var text_filter := Callable()


func _ready() -> void:
	layer = 10
	var font: Font = load("res://assets/fonts/SpecialElite-Regular.ttf")

	_overlay = ColorRect.new()
	_overlay.set_anchors_preset(Control.PRESET_FULL_RECT)
	_overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_overlay_mat = ShaderMaterial.new()
	_overlay_mat.shader = load("res://shaders/overlay.gdshader")
	_overlay.material = _overlay_mat
	add_child(_overlay)

	_dot = ColorRect.new()
	_dot.color = Color(INK, 0.45)
	_dot.size = Vector2(3, 3)
	_dot.set_anchors_preset(Control.PRESET_CENTER)
	_dot.position = Vector2(-1.5, -1.5)
	_dot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_dot)

	_prompt = Label.new()
	_prompt.add_theme_font_override("font", font)
	_prompt.add_theme_font_size_override("font_size", 20)
	_prompt.add_theme_color_override("font_color", Color(INK, 0.85))
	_prompt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_prompt.set_anchors_preset(Control.PRESET_CENTER)
	_prompt.size = Vector2(400, 30)
	_prompt.position = Vector2(-200, 26)
	add_child(_prompt)

	_stamina_back = ColorRect.new()
	_stamina_back.color = Color(INK, 0.12)
	_stamina_back.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	_stamina_back.size = Vector2(180, 2)
	_stamina_back.position = Vector2(-90, -48)
	add_child(_stamina_back)
	_stamina_fill = ColorRect.new()
	_stamina_fill.color = Color(INK, 0.7)
	_stamina_fill.size = Vector2(180, 2)
	_stamina_back.add_child(_stamina_fill)

	_message = Label.new()
	_message.add_theme_font_override("font", font)
	_message.add_theme_font_size_override("font_size", 26)
	_message.add_theme_color_override("font_color", INK)
	_message.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.8))
	_message.add_theme_constant_override("shadow_offset_x", 0)
	_message.add_theme_constant_override("shadow_offset_y", 2)
	_message.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_message.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_message.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	_message.size = Vector2(900, 80)
	_message.position = Vector2(-450, -150)
	_message.modulate.a = 0.0
	add_child(_message)

	_debug = Label.new()
	_debug.add_theme_font_size_override("font_size", 13)
	_debug.add_theme_color_override("font_color", Color(0.6, 1.0, 0.6))
	_debug.position = Vector2(12, 10)
	_debug.visible = false
	add_child(_debug)

	# storingsflits voor het schrikmoment: witte en rode flitsen met verschoven balken
	_glitch_root = Control.new()
	_glitch_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	_glitch_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_glitch_root.visible = false
	add_child(_glitch_root)
	_glitch_flash = ColorRect.new()
	_glitch_flash.set_anchors_preset(Control.PRESET_FULL_RECT)
	_glitch_flash.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_glitch_root.add_child(_glitch_flash)
	for i in 7:
		var bar := ColorRect.new()
		bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_glitch_root.add_child(bar)
		_glitch_bars.append(bar)

	_radar = RadarView.new()
	_radar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_radar.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	_radar.size = Vector2(170, 170)
	_radar.position = Vector2(28, -198)
	add_child(_radar)

	_tools = VBoxContainer.new()
	_tools.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tools.alignment = BoxContainer.ALIGNMENT_END
	_tools.add_theme_constant_override("separation", 4)
	_tools.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	_tools.size = Vector2(260, 120)
	_tools.position = Vector2(-288, -148)
	add_child(_tools)

	# rechtsboven: hoe lang de poort nog open is
	_clock = Control.new()
	_clock.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_clock.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	_clock.size = Vector2(240, 72)
	_clock.position = Vector2(-268, 26)
	_clock.modulate.a = 0.0
	add_child(_clock)
	var cap := Label.new()
	cap.text = "Poort dicht over"
	cap.add_theme_font_override("font", font)
	cap.add_theme_font_size_override("font_size", 15)
	cap.add_theme_color_override("font_color", Color(INK, 0.5))
	cap.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.7))
	cap.add_theme_constant_override("shadow_offset_y", 2)
	cap.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	cap.size = Vector2(240, 20)
	_clock.add_child(cap)
	_clock_time = Label.new()
	_clock_time.add_theme_font_override("font", font)
	_clock_time.add_theme_font_size_override("font_size", 34)
	_clock_time.add_theme_color_override("font_color", Color(INK, 0.88))
	_clock_time.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.7))
	_clock_time.add_theme_constant_override("shadow_offset_y", 2)
	_clock_time.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_clock_time.position = Vector2(0, 18)
	_clock_time.size = Vector2(240, 44)
	_clock.add_child(_clock_time)

	Events.message.connect(show_message)


func bind_player(p: Player) -> void:
	player = p
	player.prompt_changed.connect(func(t: String):
		if text_filter.is_valid():
			t = text_filter.call(t)
		_prompt.text = (interact_key + "   " + t) if t != "" else "")
	_radar.player = p
	player.tools_changed.connect(_refresh_tools)
	_refresh_tools()


## Lijstje rechtsonder: toets in het groen van de nooduitgang, naam ernaast.
func _refresh_tools() -> void:
	for c in _tools.get_children():
		c.queue_free()
	if player == null:
		return
	for kind in ["radar", "wekker", "drank", "zaklamp"]:
		if not player.has_tool(kind):
			continue
		var info: Dictionary = ToolPickup.KINDS[kind]
		var row := HBoxContainer.new()
		row.alignment = BoxContainer.ALIGNMENT_END
		row.add_theme_constant_override("separation", 12)
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var text := String(info.label)
		var n := int(player.tools.get(kind, 0))
		if n > 1:
			text += "  x%d" % n
		if kind == "radar":
			text += "  aan" if player.radar_on else "  uit"
		row.add_child(UiKit.label(text, UiKit.type_font(), 17, Color(INK, 0.6)))
		row.add_child(UiKit.label(String(tool_keys.get(kind, info.key)), UiKit.type_font(), 17, Color(UiKit.EXIT_GREEN, 0.85)))
		_tools.add_child(row)


func show_message(text: String, duration := 3.5) -> void:
	if text_filter.is_valid():
		text = text_filter.call(text)
	_message.text = text
	_msg_time = duration
	_message.modulate.a = 0.0
	var tw := create_tween()
	tw.tween_property(_message, "modulate:a", 1.0, 0.6)


func fade_to(target: float) -> void:
	_fade_target = target


func set_fade(value: float) -> void:
	_fade = value
	_fade_target = value
	if _overlay_mat != null:
		_overlay_mat.set_shader_parameter("blackness", value)


## Korte, harde beeldstoring (bij het schrikmoment).
func glitch(duration: float) -> void:
	_glitch_t = duration
	_glitch_root.visible = true


func _update_glitch(delta: float) -> void:
	if _glitch_t <= 0.0:
		return
	_glitch_t -= delta
	if _glitch_t <= 0.0:
		_glitch_root.visible = false
		return
	var vp := get_viewport().get_visible_rect().size
	var r := randf()
	if r < 0.18:
		_glitch_flash.color = Color(1, 1, 1, randf_range(0.5, 0.9))
	elif r < 0.4:
		_glitch_flash.color = Color(0.55, 0.0, 0.02, randf_range(0.3, 0.6))
	else:
		_glitch_flash.color = Color(0, 0, 0, randf_range(0.0, 0.35))
	for bar in _glitch_bars:
		bar.visible = randf() < 0.6
		var h := randf_range(4.0, vp.y * 0.08)
		bar.position = Vector2(randf_range(-vp.x * 0.2, vp.x * 0.1), randf() * vp.y)
		bar.size = Vector2(vp.x * randf_range(0.6, 1.3), h)
		bar.color = Color(randf(), randf() * 0.3, randf() * 0.3, randf_range(0.3, 0.8)) if randf() < 0.5 else Color(0, 0, 0, 0.85)


## Seconden tot de poort dicht is (Director.gate_left); negatief = geen klok in beeld.
func set_gate_clock(seconds: float) -> void:
	_clock_left = seconds


## De klok rechtsboven: minuten en seconden, de laatste twee minuten rood en kloppend.
func _update_clock(delta: float) -> void:
	var on := _clock_left >= 0.0
	_clock_alpha = move_toward(_clock_alpha, 1.0 if on else 0.0, delta * (1.2 if on else 2.0))
	_clock.modulate.a = _clock_alpha
	if not on:
		return
	var s := int(ceil(_clock_left))
	_clock_time.text = "%d:%02d" % [int(s / 60.0), s % 60]
	var urgent := _clock_left <= CLOCK_URGENT
	var col := CLOCK_RED if urgent else Color(INK, 0.88)
	if urgent:
		col.a = 0.75 + 0.25 * cos(_clock_left * TAU)
	_clock_time.add_theme_color_override("font_color", col)


func _process(delta: float) -> void:
	_update_glitch(delta)
	_update_clock(delta)
	if _msg_time > 0.0:
		_msg_time -= delta
		if _msg_time <= 0.0:
			create_tween().tween_property(_message, "modulate:a", 0.0, 1.2)

	_fade = move_toward(_fade, _fade_target, delta * 0.6)
	_overlay_mat.set_shader_parameter("blackness", _fade)

	if player == null:
		return
	var frac := player.stamina / player.stamina_max
	_stamina_fill.size.x = 180.0 * frac
	_stamina_fill.color = Color(0.75, 0.2, 0.15, 0.8) if player.exhausted else Color(INK, 0.7)
	var want := 0.0 if frac >= 0.999 else 1.0
	_stamina_alpha = move_toward(_stamina_alpha, want, delta * (3.0 if want > 0.0 else 0.8))
	_stamina_back.modulate.a = _stamina_alpha
	_overlay_mat.set_shader_parameter("exhaustion", clampf(1.0 - frac * 2.5, 0.0, 1.0) if player.exhausted or frac < 0.4 else 0.0)

	if debug_visible:
		var p := player.global_position
		_debug.text = "FPS %d   pos %.1f, %.1f, %.1f   yaw %.0f\nF1 debug  F2 gebouw herladen  F3 vliegen  F4 stijl  F5 licht aan\nnoclip %s" % [
			Engine.get_frames_per_second(), p.x, p.y, p.z, rad_to_deg(player.rotation.y), "aan" if player.noclip else "uit"]


## 0 = ogen dicht, 1 = open.
func set_eyelids(open: float) -> void:
	_overlay_mat.set_shader_parameter("eyelids", open)


func set_overlay(vignette: float, grain: float) -> void:
	_overlay_mat.set_shader_parameter("vignette", vignette)
	_overlay_mat.set_shader_parameter("grain", grain)


func set_debug(on: bool) -> void:
	debug_visible = on
	_debug.visible = on
