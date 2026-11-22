class_name AnnotateBoard
extends Node3D
## Digibord om zelf te benoemen, in de lokalen voor klassieke talen: 103 Grieks (Xenophon,
## Anabasis 1.1.1-2) en 104 Latijn (Caesar, De Bello Gallico 1.1). Het spel benoemt niets; de
## speler kleurt zelf in de schoolnotatie: nominativus blauw, genitivus oranje, dativus geel,
## accusativus groen, ablativus roze, vocativus paars, plus bruin. Marker = brede stift over
## het woord (standaardfunctie), pen = dunne streep (andere functie, na een voorzetsel).
##
## Het bord is een SubViewport met 2D (BoardCanvas) op een vlak in de wereld, zodat wat je
## tekent per pagina bewaard blijft en ook in het lokaal te zien is. Vormgeving naar het
## programma op het echte digibord (docs/referentie/78): groot wit vlak, dunne titelbalk,
## smalle kolom met kleuren en gereedschap links.
##
## Bediening: kijk naar het bord en druk E. Op een monitor verschijnt het bord dan groot in
## beeld (in de enge stijl is de 3D-wereld te grof om Grieks te lezen) en teken je met de muis;
## Esc of E stopt. Het spel loopt door. In VR teken je met de wijsstraal en de trekker; de
## trekker naast het bord stopt.

## Teksten per bord: titel en pagina's van één of twee zinnen.
## Latijn: The Latin Library (Caesar, BG 1.1.1-4). Grieks: Perseus (Xenophon, Anabasis 1.1.1-2),
## met de hoge punt (ano teleia) als middenpunt.
const TEXTS := {
	"latijn": {
		"titel": "Caesar, De Bello Gallico 1.1",
		"paginas": [
			"Gallia est omnis divisa in partes tres, quarum unam incolunt Belgae, aliam Aquitani, tertiam qui ipsorum lingua Celtae, nostra Galli appellantur.",
			"Hi omnes lingua, institutis, legibus inter se differunt. Gallos ab Aquitanis Garumna flumen, a Belgis Matrona et Sequana dividit.",
			"Horum omnium fortissimi sunt Belgae, propterea quod a cultu atque humanitate provinciae longissime absunt, minimeque ad eos mercatores saepe commeant atque ea quae ad effeminandos animos pertinent important, proximique sunt Germanis, qui trans Rhenum incolunt, quibuscum continenter bellum gerunt.",
			"Qua de causa Helvetii quoque reliquos Gallos virtute praecedunt, quod fere cotidianis proeliis cum Germanis contendunt, cum aut suis finibus eos prohibent aut ipsi in eorum finibus bellum gerunt.",
		],
	},
	"grieks": {
		"titel": "Xenophon, Anabasis 1.1.1-2",
		"paginas": [
			"Δαρείου καὶ Παρυσάτιδος γίγνονται παῖδες δύο, πρεσβύτερος μὲν Ἀρταξέρξης, νεώτερος δὲ Κῦρος· ἐπεὶ δὲ ἠσθένει Δαρεῖος καὶ ὑπώπτευε τελευτὴν τοῦ βίου, ἐβούλετο τὼ παῖδε ἀμφοτέρω παρεῖναι.",
			"ὁ μὲν οὖν πρεσβύτερος παρὼν ἐτύγχανε· Κῦρον δὲ μεταπέμπεται ἀπὸ τῆς ἀρχῆς ἧς αὐτὸν σατράπην ἐποίησε, καὶ στρατηγὸν δὲ αὐτὸν ἀπέδειξε πάντων ὅσοι ἐς Καστωλοῦ πεδίον ἁθροίζονται.",
			"ἀναβαίνει οὖν ὁ Κῦρος λαβὼν Τισσαφέρνην ὡς φίλον, καὶ τῶν Ἑλλήνων ἔχων ὁπλίτας ἀνέβη τριακοσίους, ἄρχοντα δὲ αὐτῶν Ξενίαν Παρράσιον.",
		],
	},
}
## Lokaalnummer -> tekst.
const ROOMS := {"103": "grieks", "104": "latijn"}
## Kleuren van de schoolnotatie (dezelfde als de Latijn-pagina): legenda, stift, pen.
const COLORS := [
	["nom", Color("#8DD0F2"), Color("#1C8CC9")],
	["gen", Color("#FFB877"), Color("#E5761A")],
	["dat", Color("#FFE766"), Color("#C79C00")],
	["acc", Color("#8FDFA6"), Color("#1E9A52")],
	["abl", Color("#FFA9C4"), Color("#E2447D")],
	["voc", Color("#D2B3F7"), Color("#8750D4")],
	["overig", Color("#DDBE9A"), Color("#8A5A2E")],
]
const MARKER := 0
const PEN := 1
## Beeldvlak van het scherm in meters en in pixels (zelfde verhouding).
const SIZE_M := Vector2(1.74, 1.0)
const PX := Vector2i(1740, 1000)

var text_id := "latijn"
var page := 0
## Per pagina een lijst lijnen: {"tool": MARKER of PEN, "col": index in COLORS, "pts": PackedVector2Array}.
var strokes: Array = []
var tool := MARKER
var color := 0
var active := false
var viewport: SubViewport
var canvas: BoardCanvas
var _player: Node = null
var _overlay: CanvasLayer
var _shown: TextureRect
var _vr_down := true
var _start_pos := Vector3.ZERO


## Welke tekst hoort bij dit lokaal ("" = geen benoembord).
static func text_for(room: Dictionary) -> String:
	return String(ROOMS.get(String(room.get("number", "")), ""))


func page_count() -> int:
	return (TEXTS[text_id]["paginas"] as Array).size()


func page_text() -> String:
	return String(TEXTS[text_id]["paginas"][page])


func title() -> String:
	return String(TEXTS[text_id]["titel"])


func _ready() -> void:
	for i in page_count():
		strokes.append([])
	viewport = SubViewport.new()
	viewport.size = PX
	viewport.disable_3d = true
	viewport.transparent_bg = false
	viewport.render_target_update_mode = SubViewport.UPDATE_ONCE
	add_child(viewport)
	canvas = BoardCanvas.new()
	canvas.board = self
	canvas.size = Vector2(PX)
	viewport.add_child(canvas)

	var quad := MeshInstance3D.new()
	var qm := QuadMesh.new()
	qm.size = SIZE_M
	quad.mesh = qm
	quad.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	# een scherm geeft zelf licht: onbelicht, iets onder vol wit zodat het niet overstraalt
	mat.albedo_texture = viewport.get_texture()
	mat.albedo_color = Color(0.86, 0.87, 0.88)
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR
	quad.material_override = mat
	add_child(quad)

	# voor de kijkstraal van de speler (laag 4, zoals andere dingen om te gebruiken)
	var body := StaticBody3D.new()
	body.collision_layer = 4
	body.collision_mask = 0
	body.set_meta("interactable", self)
	var cs := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(SIZE_M.x + 0.08, SIZE_M.y + 0.08, 0.05)
	cs.shape = box
	cs.position.z = -0.01
	body.add_child(cs)
	add_child(body)
	add_to_group("benoemborden")

	var args := OS.get_cmdline_user_args()
	if args.has("--bordproef"):
		_demo.call_deferred()
	if args.has("--bordscherm"):
		_open_for_shot.call_deferred()


func get_prompt(_p: Node) -> String:
	return "Klaar met het bord" if active else "Bord gebruiken"


func interact(p: Node) -> void:
	if active:
		stop()
	else:
		start(p)


func start(p: Node) -> void:
	if active:
		return
	active = true
	_player = p
	_start_pos = (p as Node3D).global_position
	p.set("board", self)
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	if _in_vr():
		# de trekker die het bord aanzette, tekent nog niet
		_vr_down = true
		return
	_open_overlay()
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func stop() -> void:
	if not active:
		return
	active = false
	canvas.release()
	if _player != null and is_instance_valid(_player):
		_player.set("board", null)
	var vr := _in_vr()
	_player = null
	if _overlay != null:
		_overlay.queue_free()
		_overlay = null
		_shown = null
	viewport.render_target_update_mode = SubViewport.UPDATE_ONCE
	if not vr and not OS.has_feature("headless") and DisplayServer.get_name() != "headless":
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _in_vr() -> bool:
	return _player != null and is_instance_valid(_player) and _player.get("vr") != null


## Na een wijziging één keer opnieuw tekenen (tijdens gebruik tekent hij elk beeld).
func redraw() -> void:
	canvas.queue_redraw()
	if not active:
		viewport.render_target_update_mode = SubViewport.UPDATE_ONCE


func set_page(p: int) -> void:
	page = clampi(p, 0, page_count() - 1)
	redraw()


func clear_page() -> void:
	(strokes[page] as Array).clear()
	redraw()


# ---------------------------------------------------------------- invoer

func _input(event: InputEvent) -> void:
	if not active:
		return
	if _in_vr():
		# in VR is de trekker ook "interact": naast het bord stopt hij, op het bord tekent hij
		if event.is_action_pressed("ui_cancel"):
			stop()
			get_viewport().set_input_as_handled()
		elif event.is_action_pressed("interact"):
			if _vr_hit().x < 0.0:
				stop()
			get_viewport().set_input_as_handled()
		return
	if event.is_action_pressed("ui_cancel") or event.is_action_pressed("interact"):
		stop()
		get_viewport().set_input_as_handled()
		return
	if event is InputEventKey or event is InputEventAction:
		var k := event as InputEventKey
		if k != null and k.pressed and not k.echo:
			if k.keycode == KEY_RIGHT or k.keycode == KEY_PAGEDOWN:
				set_page(page + 1)
			elif k.keycode == KEY_LEFT or k.keycode == KEY_PAGEUP:
				set_page(page - 1)
			elif k.keycode >= KEY_1 and k.keycode < KEY_1 + COLORS.size():
				color = k.keycode - KEY_1
				redraw()
			elif k.keycode == KEY_M:
				tool = MARKER
				redraw()
			elif k.keycode == KEY_P:
				tool = PEN
				redraw()
		# geen toets komt bij de speler terwijl je tekent (1 2 3, F, spatie)
		get_viewport().set_input_as_handled()


func _process(_delta: float) -> void:
	if not active:
		return
	var p := _player as Node3D
	if p == null or not is_instance_valid(p) or bool(p.get("frozen")) or p.get("hidden_in") != null \
			or p.global_position.distance_to(_start_pos) > 1.5:
		stop()
		return
	if _overlay != null:
		_layout_overlay()
	if _in_vr():
		_vr_tick()


## Waar de wijsstraal van de VR-hand het scherm raakt, in pixels; (-1, -1) als hij mist.
func _vr_hit() -> Vector2:
	var rig: Object = _player.get("vr")
	var side: String = rig.call("main_hand")
	var aim: Node3D = rig.get("aim")[side]
	return hit(aim.global_position, -aim.global_basis.z)


func _vr_tick() -> void:
	var rig: Object = _player.get("vr")
	var side: String = rig.call("main_hand")
	var down: bool = float(rig.call("_f", side, "trigger")) > 0.5
	var px := _vr_hit()
	if px.x >= 0.0:
		canvas.hover(px)
	if down and not _vr_down and px.x >= 0.0:
		canvas.press(px)
	elif down and px.x >= 0.0:
		canvas.drag(px)
	elif not down:
		canvas.release()
	_vr_down = down


## Raakpunt van een straal op het scherm, in pixels; (-1, -1) als hij mist.
func hit(from: Vector3, dir: Vector3) -> Vector2:
	var inv := global_transform.affine_inverse()
	var p0 := inv * from
	var d := inv.basis * dir
	if absf(d.z) < 0.0001:
		return Vector2(-1, -1)
	var t := -p0.z / d.z
	if t <= 0.0:
		return Vector2(-1, -1)
	var h := p0 + d * t
	if absf(h.x) > SIZE_M.x * 0.5 or absf(h.y) > SIZE_M.y * 0.5:
		return Vector2(-1, -1)
	return Vector2((h.x / SIZE_M.x + 0.5) * PX.x, (0.5 - h.y / SIZE_M.y) * PX.y)


# ---------------------------------------------------------------- groot in beeld (monitor)

func _open_overlay() -> void:
	_overlay = CanvasLayer.new()
	_overlay.layer = 60
	add_child(_overlay)
	var root := Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_STOP
	_overlay.add_child(root)
	var dim := ColorRect.new()
	dim.color = Color(0.0, 0.0, 0.0, 0.5)
	dim.set_anchors_preset(Control.PRESET_FULL_RECT)
	dim.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(dim)
	# zwarte rand van het scherm, zoals de Samsung in het lokaal
	var bezel := Panel.new()
	bezel.name = "Rand"
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color("#111214")
	sb.set_corner_radius_all(16)
	bezel.add_theme_stylebox_override("panel", sb)
	bezel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(bezel)
	_shown = TextureRect.new()
	_shown.texture = viewport.get_texture()
	_shown.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_shown.stretch_mode = TextureRect.STRETCH_SCALE
	_shown.mouse_filter = Control.MOUSE_FILTER_STOP
	_shown.mouse_default_cursor_shape = Control.CURSOR_CROSS
	_shown.gui_input.connect(_on_shown_input)
	root.add_child(_shown)
	var hint := Label.new()
	hint.name = "Hint"
	hint.text = "Esc of E   klaar"
	hint.add_theme_font_override("font", canvas.ui_font)
	hint.add_theme_font_size_override("font_size", 15)
	hint.add_theme_color_override("font_color", Color(1, 1, 1, 0.6))
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(hint)
	_layout_overlay()
	# het bord groeit uit het midden van het beeld, kort en zonder doorschieten
	root.modulate.a = 0.0
	root.pivot_offset = root.get_viewport_rect().size * 0.5
	root.scale = Vector2(0.97, 0.97)
	var tw := root.create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(root, "modulate:a", 1.0, 0.16)
	tw.tween_property(root, "scale", Vector2.ONE, 0.22)


func _layout_overlay() -> void:
	var s := _overlay.get_viewport().get_visible_rect().size
	var k := minf(s.x * 0.9 / PX.x, s.y * 0.84 / PX.y)
	var sz := Vector2(PX) * k
	var pos := Vector2((s.x - sz.x) * 0.5, (s.y - sz.y) * 0.5 - s.y * 0.015)
	_shown.position = pos
	_shown.size = sz
	var rim := maxf(8.0, sz.y * 0.025)
	var bezel := _shown.get_parent().get_node("Rand") as Control
	bezel.position = pos - Vector2(rim, rim)
	bezel.size = sz + Vector2(rim, rim) * 2.0
	var hint := _shown.get_parent().get_node("Hint") as Control
	hint.position = Vector2(0, pos.y + sz.y + rim + 10.0)
	hint.size = Vector2(s.x, 24)


func _on_shown_input(event: InputEvent) -> void:
	if _shown == null:
		return
	var to_px := func(p: Vector2) -> Vector2: return p / _shown.size * Vector2(PX)
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT:
			if mb.pressed:
				canvas.press(to_px.call(mb.position))
			else:
				canvas.release()
		elif mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			set_page(page + 1)
		elif mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_UP:
			set_page(page - 1)
	elif event is InputEventMouseMotion:
		var mm := event as InputEventMouseMotion
		var p: Vector2 = to_px.call(mm.position)
		canvas.hover(p)
		if mm.button_mask & MOUSE_BUTTON_MASK_LEFT:
			canvas.drag(p)


# ---------------------------------------------------------------- screenshots

## --bordproef: een paar voorbeeldmarkeringen op de eerste pagina, om het bord te bekijken.
func _demo() -> void:
	await get_tree().process_frame
	var plan: Array
	if text_id == "latijn":
		# Gallia onderwerp, unam en aliam lijdend voorwerp, Belgae en Aquitani onderwerp,
		# partes tres na het voorzetsel in: streep in de kleur van de accusativus
		plan = [[0, MARKER, 0], [5, PEN, 3], [6, PEN, 3], [8, MARKER, 3], [10, MARKER, 0], [11, MARKER, 3], [12, MARKER, 0]]
	else:
		# παῖδες δύο onderwerp; Δαρείου καὶ Παρυσάτιδος genitivus van afkomst: streep
		plan = [[0, PEN, 1], [2, PEN, 1], [4, MARKER, 0], [5, MARKER, 0]]
	for step: Array in plan:
		var r := canvas.word_rect(0, int(step[0]))
		var y := r.get_center().y + 4.0 if int(step[1]) == MARKER else r.end.y + 6.0
		var pts := PackedVector2Array()
		for i in 9:
			pts.append(Vector2(lerpf(r.position.x - 2.0, r.end.x + 2.0, i / 8.0), y + sin(i * 1.3) * 1.5))
		(strokes[0] as Array).append({"tool": step[1], "col": step[2], "pts": pts})
	redraw()


## --bordscherm: het dichtstbijzijnde bord groot in beeld, voor een screenshot (--bordpagina=N).
func _open_for_shot() -> void:
	for i in 4:
		await get_tree().physics_frame
	var p := get_tree().current_scene.get("player") as Node3D
	if p != null and p.global_position.distance_to(global_position) < 5.0:
		start(p)
		for a in OS.get_cmdline_user_args():
			if String(a).begins_with("--bordpagina="):
				set_page(int(String(a).get_slice("=", 1)) - 1)
