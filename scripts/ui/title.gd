class_name TitleScreen
extends CanvasLayer
## Startscherm "Haganum's Horrors". Achter de titel draait het spel zelf: een camera glijdt
## langzaam langs de school bij nacht, met de enge nabewerking erover. De rest van de wereld
## staat stil (de boom is gepauzeerd) tot je op Spelen drukt.
## Menu: Spelen, Gebouw verkennen, Instellingen, Besturing, Afsluiten.

## mode "play" (het spel) of "explore" (het gebouw zonder docenten of monster).
signal play_pressed(mode: String)

const BASE := Vector2(1280, 720)
## Camerabaan: van A naar B en terug, heel langzaam, met een lichte handbeweging.
## Vanaf het plein schuin langs de lange gevel met de lokalen, verlichte ramen rechts in beeld.
const CAM_A := Vector3(36.0, 1.67, 4.0)
const CAM_B := Vector3(34.4, 1.8, 5.3)
const YAW_A := 205.0
const YAW_B := 199.0
const PITCH := 15.0
const CAM_PERIOD := 52.0

var main: Node
var camera: Camera3D
## Alleen voor screenshots: meteen alles in beeld, zonder infaden.
var instant := false
var prefs: Dictionary = {}

var _stage: Control
var _title_big: Label
var _title_ghosts: Array[Label] = []
var _title_small: Label
var _subline: Label
var _menu: MenuList
var _page := "main"
var _page_box: Control
var _controls_box: Control
var _hint: Label
var _black: ColorRect
var _music: AudioStreamPlayer
var _t := 0.0
var _glitch_in := 4.0
var _glitch_left := 0.0
var _leaving := false


func setup(p_main: Node) -> void:
	main = p_main
	prefs = UiKit.load_prefs()


func _ready() -> void:
	layer = 20
	process_mode = Node.PROCESS_MODE_ALWAYS
	# in VR geen glijdende camera (daar word je zeeziek van): je staat al in de school,
	# het menu hangt voor je in de ruimte
	if not VR.active:
		camera = Camera3D.new()
		camera.fov = 68.0
		camera.near = 0.05
		main.add_child(camera)
		camera.current = true
		_place_camera(0.0)
	_build()
	_music = AudioStreamPlayer.new()
	_music.process_mode = Node.PROCESS_MODE_ALWAYS
	_music.stream = MonsterVoice.load_wav("muziek_rust", true)
	_music.volume_db = -14.0
	add_child(_music)
	if _music.stream != null:
		_music.play()
	get_viewport().size_changed.connect(_fit)
	_fit()
	if instant:
		_black.color.a = 0.0
	else:
		_intro()


# ---------------------------------------------------------------- opbouw

func _build() -> void:
	var root := Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)

	# leesbaarheid: links een donkere waas over het beeld, rechts blijft de school zichtbaar
	var scrim := TextureRect.new()
	scrim.set_anchors_preset(Control.PRESET_FULL_RECT)
	scrim.mouse_filter = Control.MOUSE_FILTER_IGNORE
	scrim.stretch_mode = TextureRect.STRETCH_SCALE
	var g := Gradient.new()
	g.set_color(0, Color(UiKit.NIGHT, 0.86))
	g.set_color(1, Color(UiKit.NIGHT, 0.0))
	g.add_point(0.42, Color(UiKit.NIGHT, 0.5))
	var gt := GradientTexture2D.new()
	gt.gradient = g
	gt.fill_from = Vector2(0, 0)
	gt.fill_to = Vector2(1, 0)
	gt.width = 256
	gt.height = 4
	scrim.texture = gt
	root.add_child(scrim)

	_stage = Control.new()
	_stage.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_stage.size = BASE
	root.add_child(_stage)

	var left := 96.0
	_title_small = UiKit.label("Haganum's", UiKit.title_font(), 64, UiKit.INK)
	_title_small.position = Vector2(left + 6, 92)
	_stage.add_child(_title_small)
	# twee spookkopieën achter de grote titel voor een korte storing (rood en blauwgroen)
	for c in [Color(0.85, 0.12, 0.1, 0.0), Color(0.2, 0.85, 0.75, 0.0)]:
		var ghost := UiKit.label("Horrors", UiKit.title_font(), 172, c)
		ghost.position = Vector2(left - 4, 136)
		_stage.add_child(ghost)
		_title_ghosts.append(ghost)
	_title_big = UiKit.label("Horrors", UiKit.title_font(), 172, UiKit.INK)
	_title_big.position = Vector2(left - 4, 136)
	_stage.add_child(_title_big)

	_subline = UiKit.label("Nablijven duurt langer dan je denkt.", UiKit.type_font(), 20, UiKit.INK_DIM)
	_subline.position = Vector2(left + 8, 352)
	_stage.add_child(_subline)

	_page_box = Control.new()
	_page_box.position = Vector2(left - 14, 420)
	_page_box.size = Vector2(620, 280)
	_page_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_stage.add_child(_page_box)

	_menu = MenuList.new()
	_page_box.add_child(_menu)
	_menu.chosen.connect(_on_chosen)
	_menu.changed.connect(_on_changed)

	_controls_box = Control.new()
	_controls_box.visible = false
	_controls_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_page_box.add_child(_controls_box)
	var grid := UiKit.controls_grid()
	grid.position = Vector2(22, 0)
	_controls_box.add_child(grid)

	_hint = UiKit.label("", UiKit.type_font(), 15, UiKit.INK_FAINT)
	_hint.position = Vector2(left + 8, 676)
	_stage.add_child(_hint)

	_black = ColorRect.new()
	_black.set_anchors_preset(Control.PRESET_FULL_RECT)
	_black.color = Color(0, 0, 0, 1)
	_black.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(_black)

	_show_page("main")


func _fit() -> void:
	var vp := get_viewport().get_visible_rect().size
	var s := vp.y / BASE.y
	_stage.scale = Vector2(s, s)
	_stage.position = Vector2.ZERO


func _intro() -> void:
	for n in [_title_small, _title_big, _subline, _page_box, _hint]:
		(n as CanvasItem).modulate.a = 0.0
	var tw := create_tween()
	tw.tween_property(_black, "color:a", 0.0, 2.4).set_trans(Tween.TRANS_SINE)
	var tw2 := create_tween()
	tw2.tween_interval(0.9)
	tw2.tween_property(_title_small, "modulate:a", 1.0, 1.2)
	tw2.parallel().tween_property(_title_big, "modulate:a", 1.0, 1.6)
	tw2.tween_property(_subline, "modulate:a", 1.0, 0.8)
	tw2.tween_property(_page_box, "modulate:a", 1.0, 0.6)
	tw2.parallel().tween_property(_hint, "modulate:a", 1.0, 0.6)


# ---------------------------------------------------------------- pagina's

func _show_page(page: String) -> void:
	_page = page
	_controls_box.visible = page == "controls"
	match page:
		"main":
			_menu.selected = 0
			_menu.set_items([
				{"id": "play", "text": "Spelen"},
				{"id": "explore", "text": "Gebouw verkennen"},
				{"id": "settings", "text": "Instellingen"},
				{"id": "controls", "text": "Besturing"},
				{"id": "quit", "text": "Afsluiten"},
			])
			# op de website: geen verkenmodus (alleen het spel) en geen Afsluiten
			if OS.has_feature("web"):
				_menu.set_items(_menu.items.filter(func(it): return String(it.id) not in ["explore", "quit"]))
			_hint.text = "Pijltjes   kiezen          Enter   bevestigen"
			if VR.active:
				_hint.text = "Wijzen en trekker   kiezen          Stick   bladeren"
		"settings" when VR.active:
			_show_vr_settings()
			_menu.selected = 0
			_menu.set_items([
				{"id": "mouse", "text": "Muisgevoeligheid", "kind": "slider", "value": _sens_to_slider(float(prefs.get("mouse_sensitivity", main.settings.get("mouse_sensitivity", 0.0025))))},
				{"id": "style", "text": "Stijl", "kind": "choice", "options": ["Eng", "Realistisch"], "index": 1 if String(prefs.get("style", main.settings.get("style", "eng"))) == "realistisch" else 0},
				{"id": "volume", "text": "Volume", "kind": "slider", "value": float(prefs.get("volume", 0.8))},
				{"id": "back", "text": "Terug"},
			])
			_hint.text = "Links en rechts   aanpassen          Esc   terug"
		"controls":
			_menu.selected = 0
			_menu.set_items([{"id": "back", "text": "Terug"}])
			_menu.position = Vector2(0, 196)
			_hint.text = "B   terug" if VR.active else "Esc   terug"
	if page != "controls":
		_menu.position = Vector2.ZERO
	# de lange VR-instellingen passen alleen zonder de grote titel erboven
	var tall := VR.active and page == "settings"
	for n in [_title_small, _title_big, _subline]:
		(n as CanvasItem).visible = not tall
	for g in _title_ghosts:
		g.visible = not tall
	_page_box.position.y = 70.0 if tall else 420.0


func _on_chosen(id: String) -> void:
	match id:
		"play":
			_start("play")
		"explore":
			_start("explore")
		"settings":
			_show_page("settings")
		"controls":
			_show_page("controls")
		"quit":
			get_tree().quit()
		"vr_height":
			if main.get("vr_rig") != null:
				main.vr_rig.calibrate()
				_hint.text = "Lengte gemeten."
		"back":
			var from := _page
			UiKit.save_prefs(prefs)
			_show_page("main")
			var want := "settings" if from == "settings" else "controls"
			for k in _menu.items.size():
				if String(_menu.items[k].id) == want:
					_menu.selected = k
			_menu._refresh(true)


func _on_changed(id: String, value: Variant) -> void:
	match id:
		"mouse":
			prefs["mouse_sensitivity"] = _slider_to_sens(float(value))
		"style":
			prefs["style"] = "realistisch" if int(value) == 1 else "eng"
		"volume":
			prefs["volume"] = float(value)
			UiKit.apply_volume(float(value))
		_ when String(id).begins_with("vr_"):
			prefs[id] = int(value)
	if main.has_method("apply_prefs"):
		main.apply_prefs(prefs)


## Instellingen in VR: comfort, handen, stijl, beeld. De muis doet in VR niet mee; de stijl is een
## eigen keuze (vr_style), want de enge stijl ziet er in de bril anders uit.
func _show_vr_settings() -> void:
	var it := func(id: String, text: String, options: Array) -> Dictionary:
		return {"id": id, "text": text, "kind": "choice", "options": options, "index": VR.pref(prefs, id)}
	_menu.selected = 0
	_menu.set_items([
		it.call("vr_turn", "Draaien", ["Stap 30°", "Stap 45°", "Vloeiend"]),
		it.call("vr_vignette", "Comfortrand", ["Uit", "Licht", "Sterk"]),
		it.call("vr_posture", "Houding", ["Staand", "Zittend"]),
		it.call("vr_move", "Lopen naar", ["Kijkrichting", "Hand"]),
		it.call("vr_hand", "Hoofdhand", ["Rechts", "Links"]),
		it.call("vr_style", "Stijl", ["Eng", "Realistisch"]),
		it.call("vr_quality", "Beeld", ["Laag", "Middel", "Hoog", "Ultra"]),
		it.call("vr_rate", "Verversing", ["72 Hz", "90 Hz", "120 Hz"]),
		{"id": "volume", "text": "Volume", "kind": "slider", "value": float(prefs.get("volume", 0.8))},
		{"id": "vr_height", "text": "Lengte meten (sta of zit zoals je speelt)"},
		{"id": "back", "text": "Terug"},
	])
	_hint.text = "Stick links en rechts   aanpassen          B   terug"


static func _sens_to_slider(s: float) -> float:
	return clampf((s - 0.0008) / 0.0052, 0.0, 1.0)


static func _slider_to_sens(v: float) -> float:
	return 0.0008 + v * 0.0052


func _unhandled_input(event: InputEvent) -> void:
	if _leaving:
		return
	if event is InputEventKey and event.pressed and (event as InputEventKey).physical_keycode == KEY_ESCAPE:
		if _page != "main":
			_on_chosen("back")
			get_viewport().set_input_as_handled()


func _start(mode: String) -> void:
	if _leaving:
		return
	_leaving = true
	_menu.active = false
	UiKit.save_prefs(prefs)
	var tw := create_tween()
	tw.tween_property(_black, "color:a", 1.0, 0.9).set_trans(Tween.TRANS_SINE)
	tw.parallel().tween_property(_music, "volume_db", -60.0, 0.9)
	await tw.finished
	if camera != null:
		camera.queue_free()
	play_pressed.emit(mode)
	queue_free()


# ---------------------------------------------------------------- beweging

func _process(delta: float) -> void:
	_t += delta
	_place_camera(_t)
	_update_glitch(delta)


func _place_camera(t: float) -> void:
	if camera == null or not is_instance_valid(camera):
		return
	var k := 0.5 - 0.5 * cos(t / CAM_PERIOD * TAU)
	var pos := CAM_A.lerp(CAM_B, k)
	# een hand die de camera vasthoudt: traag en een beetje onrustig
	pos += Vector3(sin(t * 0.37) * 0.04, sin(t * 0.53 + 1.0) * 0.03, cos(t * 0.29) * 0.04)
	camera.global_position = pos
	var yaw := deg_to_rad(lerpf(YAW_A, YAW_B, k) + sin(t * 0.21) * 0.6)
	var pitch := deg_to_rad(PITCH + sin(t * 0.17) * 0.4)
	camera.global_basis = Basis.from_euler(Vector3(pitch, yaw, sin(t * 0.13) * 0.004))


## Af en toe een korte storing in de titel: hij verspringt en splitst heel even in rood en blauwgroen.
func _update_glitch(delta: float) -> void:
	if _glitch_left > 0.0:
		_glitch_left -= delta
		var jump := randf_range(-7.0, 7.0)
		_title_big.position.x = 92.0 + jump
		_title_ghosts[0].position.x = 92.0 + jump - 5.0
		_title_ghosts[1].position.x = 92.0 + jump + 5.0
		for gl in _title_ghosts:
			var c: Color = gl.get_theme_color("font_color")
			c.a = randf_range(0.35, 0.7)
			gl.add_theme_color_override("font_color", c)
		if _glitch_left <= 0.0:
			_title_big.position.x = 92.0
			for gl in _title_ghosts:
				var c: Color = gl.get_theme_color("font_color")
				c.a = 0.0
				gl.add_theme_color_override("font_color", c)
				gl.position.x = 92.0
		return
	_glitch_in -= delta
	if _glitch_in <= 0.0:
		_glitch_in = randf_range(5.0, 11.0)
		_glitch_left = randf_range(0.08, 0.16)


func _wav_loop(path: String) -> AudioStream:
	var abs_path := path
	if not FileAccess.file_exists(abs_path):
		return null
	var w := AudioStreamWAV.load_from_file(abs_path)
	if w != null:
		Director.loop_whole(w)
	return w
