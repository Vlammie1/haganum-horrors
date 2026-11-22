class_name VrRig
extends Node3D
## Alles wat VR anders maakt, op één plek. Het spel zelf (Player, docenten, verhaal) merkt er
## bijna niets van: de speler houdt zijn botsvorm, snelheid, stamina, geluid en zichtbaarheid.
##
##   Kijken      de bril. Het lichaam draait mee met je hoofd, dus "vooruit" is waar je kijkt.
##   Rondlopen   echt lopen in je kamer beweegt het lichaam mee, met botsing: je hoofd gaat
##               niet door muren (en steekt het er toch in, dan wordt het zwart).
##   Hoogte      bukken en liggen werken met de knoppen en ook door echt te bukken; je eigen
##               lengte wordt gemeten, de ooghoogte in het spel blijft die van het spel.
##   Lopen       linker stick (rennen: indrukken), draaien met de rechter stick (stap of vloeiend).
##   Handen      de zaklamp/telefoon zit in je linkerhand, deuren en sleutels pak je door ernaar
##               te wijzen met rechts (of ernaar te kijken), de wekker gooi je uit je hand.
##   Teksten     HUD en menu's op schermen in de wereld, de radar om je pols, zwart/oogleden/
##               flitsen als bol om je ogen (vr_overlay.gdshader).
##   Voelen      trillen bij schrikken, trappen, de radar en als je iets kunt pakken.
##
## De rig hangt onder Main, de oorsprong (XROrigin3D) staat los in de wereld (top_level) en
## wordt elk frame zo gezet dat de camera klopt met het lichaam van de speler.

const SNAP_ANGLES := [30.0, 45.0]
const SMOOTH_TURN := 120.0     # graden per seconde
const PRESS := 0.62            # trekker/grip ingedrukt boven
const RELEASE := 0.4           # en weer los onder
const DEAD := 0.18             # dode zone van de sticks
## Zo ver mag je hoofd van het midden van het lichaam (binnen de botsvorm van 0,3 m).
const HEAD_SLACK := 0.16
## Echt bukken: zoveel lager dan je gemeten lengte.
const PHYS_CROUCH := 0.42
const PHYS_STAND := 0.3

var main: Node
var player: Player
var hud: Hud
var look: Look
var prefs: Dictionary = {}

var origin: Node3D
var cam: Camera3D
## "left"/"right" -> Node3D (XRController3D met houding grip of aim)
var grip := {}
var aim := {}
var hands := {}
var hud_panel: VrPanel
var menu_panel: VrPanel
var wrist_panel: VrPanel

var _overlay_mat: ShaderMaterial
var _laser: MeshInstance3D
var _laser_dot: MeshInstance3D
var _focus_dot: MeshInstance3D
var _ray_holder: Node3D
var _phone: Node3D
var _torch: Node3D
var _menu_back: ColorRect
var _late: Node

var _known := Transform3D()
var _cal := 0.0
var _eye := Player.STAND_EYE
var _body_y := INF
var _phys_crouch := false
var _crouch_on := false
var _sprint_latch := false
var _stick_rest := 0.0
var _turn_ready := true
var _menu_nav_t := 0.0
var _prev := {}
var _axes := {}
var _comfort := 0.0
var _snap_blink := 0.0
var _wall := 0.0
var _hud_dir := Vector3.ZERO
var _hud_follow := false
var _last_shake := 0.0
var _had_focus := false
var _aligned := false
## Menu net geopend: op het volgende frame voor je zetten (als de camera zeker op zijn plek staat).
var _place_menu_next := false
var _xr_focused := false
var _debug_t := 0.0
var _sim_yaw := 0.0
var _sim_pitch := 0.0


func main_hand() -> String:
	return "left" if VR.pref(prefs, "vr_hand") == 1 else "right"


func off_hand() -> String:
	return "right" if main_hand() == "left" else "left"


# ---------------------------------------------------------------- opbouw

func setup(p_main: Node) -> void:
	main = p_main
	player = main.player
	hud = main.hud
	look = main.look
	prefs = UiKit.load_prefs()
	name = "VrRig"
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = -10
	process_physics_priority = -10

	if VR.sim:
		origin = Node3D.new()
		cam = Camera3D.new()
	else:
		origin = XROrigin3D.new()
		cam = XRCamera3D.new()
	origin.name = "Origin"
	origin.top_level = true
	add_child(origin)
	cam.name = "Head"
	cam.near = 0.03
	origin.add_child(cam)
	if VR.sim:
		cam.position = Vector3(0, 1.65, 0)
		cam.fov = 90.0

	for side in ["left", "right"]:
		grip[side] = _controller(side, "grip")
		aim[side] = _controller(side, "aim")
		var h := VrHand.new()
		h.setup("L" if side == "left" else "R")
		(grip[side] as Node3D).add_child(h)
		hands[side] = h

	# de camera van de speler vervangen: alles in het spel dat player.camera gebruikt (zien,
	# horen, het schrikmoment) gebruikt nu je hoofd
	_ray_holder = Node3D.new()
	_ray_holder.top_level = true
	add_child(_ray_holder)
	var old := player.camera
	player._ray.reparent(_ray_holder, false)
	player.camera = cam
	cam.current = true
	old.queue_free()
	player.vr = self
	player.aim_node = aim[main_hand()]
	player.flashlight.position = Vector3(0.0, 0.012, -0.04)

	_build_overlay()
	_build_props()
	_build_panels()
	_build_pointer()

	_late = Node.new()
	_late.name = "VrLate"
	_late.process_mode = Node.PROCESS_MODE_ALWAYS
	_late.process_priority = 10
	_late.process_physics_priority = 10
	_late.set_script(load("res://scripts/vr/vr_late.gd"))
	_late.set("rig", self)
	add_child(_late)

	Events.radar_ping.connect(func(_p: Vector3, _l: float): _pulse(off_hand(), 0.22, 0.035))
	Events.caught.connect(func(_n: String, p: String): _pulse_both(1.0 if p in ["kill", "catch"] else 0.5, 0.35))
	if VR.xr != null:
		VR.xr.pose_recentered.connect(_on_recentered)
		# Meta-menu open of bril af: de sessie verliest de focus (focussed -> visible) en het
		# spel pauzeert. Bij het opstarten komt "visible" ook langs, maar dan nog zonder focus.
		if VR.xr.has_signal("session_focussed"):
			VR.xr.session_focussed.connect(func(): _xr_focused = true)
		if VR.xr.has_signal("session_visible"):
			VR.xr.session_visible.connect(func():
				if _xr_focused and main._title == null:
					main._open_pause()
				_xr_focused = false)
		if VR.xr.has_signal("session_stopping"):
			VR.xr.session_stopping.connect(func(): get_tree().quit())
	apply_prefs(prefs)
	_known = _body_xf()
	_align()


func _controller(side: String, pose: String) -> Node3D:
	if VR.sim:
		# zonder bril: handen vast voor de camera, zodat je ze ziet op een screenshot
		var n := Node3D.new()
		var x := -0.17 if side == "left" else 0.17
		n.position = Vector3(x, -0.3, -0.36) if pose == "grip" else Vector3(x, -0.27, -0.45)
		n.rotation_degrees = Vector3(-20.0 if pose == "grip" else 0.0, 0, 0)
		cam.add_child(n)
		return n
	var c := XRController3D.new()
	c.tracker = &"left_hand" if side == "left" else &"right_hand"
	c.pose = StringName(pose)
	c.name = "%s_%s" % [side, pose]
	# hand (met telefoon en radar) weg als de controller niet gevolgd wordt
	c.show_when_tracked = true
	origin.add_child(c)
	return c


func _build_overlay() -> void:
	var ov := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.25
	sm.height = 0.5
	sm.radial_segments = 32
	sm.rings = 16
	ov.mesh = sm
	ov.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ov.extra_cull_margin = 2.0
	_overlay_mat = ShaderMaterial.new()
	_overlay_mat.shader = load("res://shaders/vr_overlay.gdshader")
	_overlay_mat.render_priority = 100
	ov.material_override = _overlay_mat
	cam.add_child(ov)


## Telefoon en zaklamp in de hand die de lamp vasthoudt.
func _build_props() -> void:
	var holder: Node3D = aim[off_hand()]
	_phone = Node3D.new()
	_phone.position = Vector3(0.0, -0.025, 0.05)
	_phone.rotation_degrees = Vector3(-12, 0, 0)
	holder.add_child(_phone)
	_phone.add_child(_box(Vector3(0.071, 0.148, 0.008), Vector3.ZERO, Color(0.05, 0.05, 0.055), 0.35, 0.6))
	# scherm naar je toe, met de zaklamp-knop zwak verlicht
	var screen := _box(Vector3(0.064, 0.138, 0.001), Vector3(0, 0, 0.0045), Color(0.02, 0.02, 0.03), 0.1, 0.0)
	var smat := screen.material_override as StandardMaterial3D
	smat.emission_enabled = true
	smat.emission = Color(0.12, 0.14, 0.2)
	smat.emission_energy_multiplier = 0.6
	_phone.add_child(screen)
	# camera-eiland op de achterkant, boven
	_phone.add_child(_box(Vector3(0.024, 0.03, 0.003), Vector3(-0.018, 0.05, -0.005), Color(0.02, 0.02, 0.02), 0.2, 0.3))
	_phone.visible = false

	_torch = Node3D.new()
	_torch.position = Vector3(0.0, -0.02, 0.06)
	holder.add_child(_torch)
	var body := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.016
	cyl.bottom_radius = 0.015
	cyl.height = 0.17
	body.mesh = cyl
	body.rotation_degrees = Vector3(90, 0, 0)
	body.material_override = _mat(Color(0.12, 0.12, 0.13), 0.4, 0.8)
	body.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_torch.add_child(body)
	var head := MeshInstance3D.new()
	var hc := CylinderMesh.new()
	hc.top_radius = 0.024
	hc.bottom_radius = 0.017
	hc.height = 0.04
	head.mesh = hc
	head.rotation_degrees = Vector3(-90, 0, 0)
	head.position = Vector3(0, 0, -0.1)
	head.material_override = _mat(Color(0.2, 0.2, 0.21), 0.3, 0.9)
	head.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_torch.add_child(head)
	_torch.visible = false


func _box(size: Vector3, pos: Vector3, col: Color, rough: float, metal: float) -> MeshInstance3D:
	var m := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = size
	m.mesh = b
	m.position = pos
	m.material_override = _mat(col, rough, metal)
	m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return m


func _mat(col: Color, rough: float, metal: float) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.roughness = rough
	m.metallic = metal
	return m


func _build_panels() -> void:
	# HUD: teksten, actie en stamina; volgt je blik op een afstand, rustig (niet vastgeplakt)
	hud_panel = VrPanel.new()
	hud_panel.top_level = true
	add_child(hud_panel)
	hud_panel.setup(Vector2i(1024, 576), 1.4, 110)
	hud.reparent(hud_panel.viewport, false)
	hud._dot.visible = false
	hud._overlay.visible = false
	hud._glitch_root.modulate = Color(1, 1, 1, 0)
	hud.text_filter = func(t: String) -> String: return VR.hint(t, prefs)

	# radar en hulpmiddelen om je pols, zoals een horloge
	wrist_panel = VrPanel.new()
	(grip[off_hand()] as Node3D).add_child(wrist_panel)
	wrist_panel.setup(Vector2i(440, 200), 0.17, 105, false)
	wrist_panel.position = Vector3(0.0, 0.045, 0.16)
	wrist_panel.rotation_degrees = Vector3(-70, 0, 0)
	var back := Panel.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.01, 0.018, 0.014, 0.85)
	sb.set_corner_radius_all(18)
	sb.border_color = Color(UiKit.EXIT_GREEN, 0.25)
	sb.set_border_width_all(2)
	back.add_theme_stylebox_override("panel", sb)
	back.position = Vector2(200, 12)
	back.size = Vector2(228, 176)
	wrist_panel.viewport.add_child(back)
	var radar := hud._radar
	radar.reparent(wrist_panel.viewport, false)
	radar.set_anchors_preset(Control.PRESET_TOP_LEFT)
	radar.position = Vector2(12, 12)
	radar.size = Vector2(176, 176)
	var tools := hud._tools
	tools.reparent(wrist_panel.viewport, false)
	tools.set_anchors_preset(Control.PRESET_TOP_LEFT)
	tools.alignment = BoxContainer.ALIGNMENT_CENTER
	tools.position = Vector2(214, 20)
	tools.size = Vector2(200, 160)
	wrist_panel.visible = false

	# menu's (titelscherm, pauze): een groot scherm dat stil in de ruimte hangt
	menu_panel = VrPanel.new()
	menu_panel.top_level = true
	add_child(menu_panel)
	menu_panel.setup(Vector2i(1280, 720), 2.1, 120)
	_menu_back = ColorRect.new()
	_menu_back.color = Color(UiKit.NIGHT, 0.82)
	_menu_back.size = Vector2(1280, 720)
	_menu_back.mouse_filter = Control.MOUSE_FILTER_IGNORE
	menu_panel.viewport.add_child(_menu_back)
	menu_panel.visible = false


func _build_pointer() -> void:
	_laser = MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = Vector3(0.0025, 0.0025, 1.0)
	_laser.mesh = b
	var lm := StandardMaterial3D.new()
	lm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	lm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	lm.albedo_color = Color(UiKit.EXIT_GREEN, 0.55)
	lm.no_depth_test = true
	lm.render_priority = 121
	_laser.material_override = lm
	_laser.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_laser.top_level = true
	_laser.visible = false
	add_child(_laser)
	_laser_dot = _dot(0.012, Color(UiKit.EXIT_GREEN, 0.95), 122)
	_focus_dot = _dot(0.007, Color(UiKit.INK, 0.7), 90)


func _dot(r: float, col: Color, prio: int) -> MeshInstance3D:
	var d := MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = r
	s.height = r * 2.0
	d.mesh = s
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = col
	m.render_priority = prio
	d.material_override = m
	d.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	d.top_level = true
	d.visible = false
	add_child(d)
	return d


## Instellingen (titelscherm) toepassen.
func apply_prefs(p: Dictionary) -> void:
	prefs = p.duplicate()
	_attach_hand_items()
	VR.apply_rate(prefs)
	main.shadow_lights = VR.shadow_lights(prefs)
	hud.tool_keys = VR.tool_keys(prefs)
	hud.interact_key = "Trekker"
	hud._refresh_tools()
	if look != null:
		look.apply()


## Lamp, telefoon en radar in de lamphand, gooien en wijzen met de hoofdhand.
func _attach_hand_items() -> void:
	var off: Node3D = aim[off_hand()]
	for n in [_phone, _torch]:
		if n.get_parent() != off:
			n.reparent(off, false)
	var g: Node3D = grip[off_hand()]
	if wrist_panel.get_parent() != g:
		wrist_panel.reparent(g, false)
	player.aim_node = aim[main_hand()]
	_prev.clear()


# ---------------------------------------------------------------- menu's

## Een titelscherm of pauzemenu op het menuscherm zetten.
func adopt_menu(n: Node) -> void:
	menu_panel.viewport.add_child(n)
	_place_menu_next = true
	menu_panel.visible = true
	n.tree_exited.connect(_menu_closed)
	_release_all()


func _menu_closed() -> void:
	for c in menu_panel.viewport.get_children():
		if c != _menu_back and not c.is_queued_for_deletion():
			return
	menu_panel.visible = false


func _place_menu() -> void:
	var c := cam.global_transform
	var f := -c.basis.z
	f.y = 0.0
	if f.length() < 0.1:
		f = Vector3.FORWARD
	f = f.normalized()
	var pos := c.origin + f * 1.9 + Vector3.DOWN * 0.08
	menu_panel.global_transform = Transform3D(Basis.looking_at(f, Vector3.UP), pos)


func menu_open() -> bool:
	return menu_panel.visible


# ---------------------------------------------------------------- lichaam en hoofd

func _body_xf() -> Transform3D:
	return Transform3D(Basis(Vector3.UP, player.rotation.y), player.global_position)


## Kijkrichting (alleen draaiing om de verticale as) van een oriëntatie. Kijk je recht naar
## beneden of boven, dan telt de bovenkant van je hoofd.
static func yaw_of(b: Basis) -> float:
	var f := -b.z
	var h := Vector3(f.x, 0.0, f.z)
	if h.length() < 0.35:
		var u := b.y * (1.0 if f.y < 0.0 else -1.0)
		h = Vector3(u.x, 0.0, u.z)
	if h.length() < 0.0001:
		return 0.0
	return atan2(-h.x, -h.z)


## Heeft het spel de speler verplaatst of gedraaid (lopen, kast, stoel, schrikmoment)?
## Dan gaat de wereld van de bril precies zo mee.
func _sync() -> void:
	var now := _body_xf()
	if now.is_equal_approx(_known):
		return
	origin.global_transform = now * _known.affine_inverse() * origin.global_transform
	origin.global_basis = origin.global_basis.orthonormalized()
	_known = now


## De camera boven het lichaam en in de kijkrichting van het lichaam zetten.
func _align() -> void:
	var h := cam.transform
	var yaw := player.rotation.y - yaw_of(h.basis)
	var b := Basis(Vector3.UP, yaw)
	var flat := b * Vector3(h.origin.x, 0.0, h.origin.z)
	var o := player.global_position - flat
	origin.global_transform = Transform3D(b, Vector3(o.x, origin.global_position.y, o.z))
	_known = _body_xf()
	_hud_dir = Vector3.ZERO


## Lengte opnieuw meten: ga staan (of zitten bij Zittend) en kijk recht vooruit.
func calibrate() -> void:
	if cam.position.y > 0.3:
		_cal = cam.position.y


func _on_recentered() -> void:
	calibrate()
	_align()
	if menu_open():
		_place_menu()


func _physics_process(_delta: float) -> void:
	_sync()
	if get_tree().paused:
		return
	# het lichaam kijkt waar jij kijkt (niet in een kast: daar blijf je naar de deur gericht)
	if player.hidden_in == null:
		player.rotation.y = yaw_of(cam.global_basis)
	# echt rondlopen in je kamer
	if not player.frozen and player.hidden_in == null and not player.noclip:
		var d := cam.global_position - player.global_position
		d.y = 0.0
		if d.length() > HEAD_SLACK:
			var want := d - d.normalized() * HEAD_SLACK
			var col := player.move_and_collide(want.limit_length(0.6))
			if col != null:
				var rest := col.get_remainder().slide(col.get_normal())
				rest.y = 0.0
				player.move_and_collide(rest)
			# lukt het niet helemaal (muur), dan gaat het beeld terug: je kijkt niet door muren
			var left := cam.global_position - player.global_position
			left.y = 0.0
			if left.length() > HEAD_SLACK + 0.005:
				origin.global_position -= left - left.normalized() * HEAD_SLACK
	_known = _body_xf()


func late_physics(_delta: float) -> void:
	_sync()


func _turn(angle: float) -> void:
	var pivot := cam.global_position
	var t := origin.global_transform
	t.origin -= pivot
	t = Transform3D(Basis(Vector3.UP, angle), Vector3.ZERO) * t
	t.origin += pivot
	origin.global_transform = t
	if player.hidden_in == null:
		player.rotation.y = yaw_of(cam.global_basis)
	_known = _body_xf()


## Ooghoogte: de echte hoogte van je hoofd, maar nooit hoger dan het spel toestaat (staan,
## bukken, liggen, onder een tafel). Bukt je echt, dan bukt de speler in het spel ook.
func _update_height(delta: float) -> void:
	var h := cam.position.y
	if _cal <= 0.0 and h > 0.3:
		_cal = h
	var seated := VR.pref(prefs, "vr_posture") == 1
	if not seated and h > _cal:
		_cal = h
	var cal := _cal if _cal > 0.0 else 1.6
	var p := h - cal
	if not seated and not player.frozen and player.hidden_in == null:
		if p < -PHYS_CROUCH:
			_phys_crouch = true
		elif p > -PHYS_STAND:
			_phys_crouch = false
	else:
		_phys_crouch = false
	var target := Player.STAND_EYE
	var cap := player._shape.shape as CapsuleShape3D
	if player._prone:
		target = Player.PRONE_EYE
	elif player._crouching and not _phys_crouch:
		target = Player.CROUCH_EYE
	target = minf(target, cap.height - 0.12 + (0.3 if _phys_crouch else 0.0))
	if player.frozen:
		target = player.head.position.y
	elif player.hidden_in != null:
		target = Player.STAND_EYE
	_eye = lerpf(_eye, target, clampf((4.0 if player._prone else 9.0) * delta, 0.0, 1.0))
	var view := maxf(minf(Player.STAND_EYE + p, _eye), 0.2)
	# treden: het lichaam springt een trede omhoog, het beeld glijdt mee
	var by := player.global_position.y
	if _body_y == INF or absf(by - _body_y) > 0.6:
		_body_y = by
	else:
		_body_y = lerpf(_body_y, by, clampf(20.0 * delta, 0.0, 1.0))
	origin.global_position.y = _body_y + view - h


# ---------------------------------------------------------------- elk frame (voor het spel)

func _process(delta: float) -> void:
	if not _aligned and (VR.sim or cam.position.length() > 0.01):
		_aligned = true
		_cal = 0.0
		_align()
	_sync()
	_update_height(delta)
	if _place_menu_next and _aligned:
		_place_menu_next = false
		_place_menu()
	if menu_open():
		_menu_input(delta)
	elif not get_tree().paused:
		_game_input(delta)
	_aim_ray()


## Interactie: eerst waar je rechterhand naar wijst, anders waar je naar kijkt.
func _aim_ray() -> void:
	var ray := player._ray
	if ray == null:
		return
	if player.hidden_in == null and not menu_open() and tracked(main_hand()):
		_ray_holder.global_transform = (aim[main_hand()] as Node3D).global_transform.orthonormalized()
		ray.force_raycast_update()
		if _hits(ray):
			return
	_ray_holder.global_transform = cam.global_transform
	ray.force_raycast_update()


func _hits(ray: RayCast3D) -> bool:
	if not ray.is_colliding():
		return false
	var c := ray.get_collider()
	return c != null and c.has_meta("interactable")


# ---------------------------------------------------------------- knoppen

## Wordt deze hand gevolgd? (In de simulatie altijd.)
func tracked(side: String) -> bool:
	if VR.sim:
		return true
	var c := aim.get(side) as XRController3D
	return c != null and c.get_has_tracking_data()


func _ctl(side: String) -> XRController3D:
	return grip.get(side) as XRController3D


func _f(side: String, n: String) -> float:
	var c := _ctl(side)
	return c.get_float(n) if c != null else 0.0


func _b(side: String, n: String) -> bool:
	var c := _ctl(side)
	return c.is_button_pressed(n) if c != null else false


func _v(side: String, n: String) -> Vector2:
	var c := _ctl(side)
	if c == null:
		return Vector2.ZERO
	var v := c.get_vector2(n)
	var l := v.length()
	if l < DEAD:
		return Vector2.ZERO
	return v / l * minf(1.0, (l - DEAD) / (1.0 - DEAD))


## Net ingedrukt / net losgelaten (met een beetje speling voor trekker en grip).
func _edge(key: String, value: float) -> int:
	var was := bool(_prev.get(key, false))
	var now := value > (RELEASE if was else PRESS)
	_prev[key] = now
	if now and not was:
		return 1
	if was and not now:
		return -1
	return 0


func _send(action: String, pressed := true) -> void:
	var ev := InputEventAction.new()
	ev.action = action
	ev.pressed = pressed
	ev.strength = 1.0 if pressed else 0.0
	Input.parse_input_event(ev)


func _tap(action: String) -> void:
	_send(action, true)
	_send(action, false)


## Een vastgehouden actie (lopen, rennen, bukken) met sterkte; alleen loslaten wat wij indrukten.
func _hold(action: String, strength: float) -> void:
	var had := float(_axes.get(action, 0.0))
	if strength > 0.001:
		Input.action_press(action, strength)
		_axes[action] = strength
	elif had > 0.0:
		Input.action_release(action)
		_axes[action] = 0.0


func _release_all() -> void:
	for a in _axes.keys():
		_hold(a, 0.0)
	_sprint_latch = false
	_crouch_on = false


func _near_face(side: String) -> bool:
	return (grip[side] as Node3D).global_position.distance_to(cam.global_position) < 0.2


func _game_input(delta: float) -> void:
	var m := main_hand()
	var o := off_hand()

	# lopen: linker stick, in de kijkrichting of de richting van je hand
	var s := _v(o, "primary")
	if VR.pref(prefs, "vr_move") == 1 and s != Vector2.ZERO:
		var hf := -(aim[o] as Node3D).global_basis.z
		hf.y = 0.0
		if hf.length() > 0.2:
			var world := Basis(Vector3.UP, atan2(-hf.x, -hf.z)) * Vector3(s.x, 0.0, -s.y)
			var local := player.global_basis.inverse() * world
			s = Vector2(local.x, -local.z)
	_hold("move_forward", maxf(0.0, s.y))
	_hold("move_back", maxf(0.0, -s.y))
	_hold("move_right", maxf(0.0, s.x))
	_hold("move_left", maxf(0.0, -s.x))
	# rennen: stick indrukken, blijft aan tot je de stick even loslaat
	if _edge(o + "_click", 1.0 if _b(o, "primary_click") else 0.0) == 1:
		_sprint_latch = true
	if s.length() < 0.1:
		_stick_rest += delta
		if _stick_rest > 0.25:
			_sprint_latch = false
	else:
		_stick_rest = 0.0
	_hold("sprint", 1.0 if _sprint_latch else 0.0)

	# grip: bij je ogen zet hij de examenbril op of af; anders bukken (lamphand) of op slot
	var og := _edge(o + "_grip", _f(o, "grip"))
	var mg := _edge(m + "_grip", _f(m, "grip"))
	if og == 1 and _near_face(o):
		_tap("bril")
	elif og == 1:
		_crouch_on = true
	if og == -1:
		_crouch_on = false
	if mg == 1:
		_tap("bril" if _near_face(m) else "lock")
	_hold("crouch", 1.0 if (_crouch_on or _phys_crouch) else 0.0)

	if _edge(o + "_trigger", _f(o, "trigger")) == 1:
		_tap("flashlight")
	if _edge(m + "_trigger", _f(m, "trigger")) == 1:
		_tap("interact")
		_pulse(m, 0.12, 0.02)
	# knoppen: links X en Y, rechts A en B (bij linkshandig andersom)
	if _edge(o + "_ax", 1.0 if _b(o, "ax_button") else 0.0) == 1:
		_tap("prone")
	if _edge(o + "_by", 1.0 if _b(o, "by_button") else 0.0) == 1:
		_tap("tool_radar")
	if _edge(m + "_ax", 1.0 if _b(m, "ax_button") else 0.0) == 1:
		_tap("jump")
	if _edge(m + "_by", 1.0 if _b(m, "by_button") else 0.0) == 1:
		_tap("tool_wekker")
	if _edge(m + "_click", 1.0 if _b(m, "primary_click") else 0.0) == 1:
		_tap("tool_drank")
	if _edge("menu", 1.0 if (_b("left", "menu_button") or _b("right", "menu_button")) else 0.0) == 1:
		_tap("ui_cancel")

	# draaien: rechter stick
	var t := _v(m, "primary").x
	var mode := VR.pref(prefs, "vr_turn")
	var turning := 0.0
	if mode == 2:
		if absf(t) > 0.0:
			_turn(-deg_to_rad(SMOOTH_TURN) * t * delta)
			turning = absf(t)
	else:
		if absf(t) > 0.7 and _turn_ready:
			_turn(-deg_to_rad(SNAP_ANGLES[mode]) * signf(t))
			_turn_ready = false
			_snap_blink = 1.0
		elif absf(t) < 0.3:
			_turn_ready = true

	# comfortrand: smaller bij lopen en draaien
	var strength: float = [0.0, 0.6, 1.0][clampi(VR.pref(prefs, "vr_vignette"), 0, 2)]
	var speed := Vector2(player.velocity.x, player.velocity.z).length() / player.sprint_speed
	_snap_blink = maxf(0.0, _snap_blink - delta * 8.0)
	var want := clampf(maxf(speed * 1.2, turning), 0.0, 1.0) * strength
	_comfort = lerpf(_comfort, maxf(want, _snap_blink * strength), clampf(delta * 6.0, 0.0, 1.0))


## Menu's met de controllers: wijzen en trekker, of stick en A/B.
func _menu_input(delta: float) -> void:
	_comfort = 0.0
	var m := main_hand()
	var a: Node3D = aim[m]
	var from := a.global_position
	var dir := -a.global_basis.z.normalized()
	var p := menu_panel.hit(from, dir)
	menu_panel.point(p)
	if p.x >= 0.0:
		var at := menu_panel.pixel_to_world(p)
		_laser.visible = true
		_laser_dot.visible = true
		_laser_dot.global_position = at
		var len := from.distance_to(at)
		_laser.global_transform = Transform3D(Basis.looking_at(dir, Vector3.UP if absf(dir.y) < 0.95 else Vector3.FORWARD), from + dir * len * 0.5)
		_laser.scale = Vector3(1, 1, len)
	else:
		_laser.visible = false
		_laser_dot.visible = false
	var tr := _edge(m + "_trigger", _f(m, "trigger"))
	if tr != 0:
		if p.x >= 0.0:
			menu_panel.click(tr == 1)
		elif tr == 1:
			menu_panel.key(KEY_ENTER)
	# stick: omhoog en omlaag kiest, links en rechts verandert een schuif of keuze
	var s := _v(m, "primary") + _v(off_hand(), "primary")
	_menu_nav_t -= delta
	if s.length() < 0.3:
		_menu_nav_t = 0.0
	elif _menu_nav_t <= 0.0:
		_menu_nav_t = 0.32
		if absf(s.y) > absf(s.x):
			menu_panel.key(KEY_UP if s.y > 0.0 else KEY_DOWN)
		else:
			menu_panel.key(KEY_RIGHT if s.x > 0.0 else KEY_LEFT)
	if _edge(m + "_ax", 1.0 if _b(m, "ax_button") else 0.0) == 1:
		menu_panel.key(KEY_ENTER)
	var back := _edge(m + "_by", 1.0 if _b(m, "by_button") else 0.0) == 1
	if _edge("menu", 1.0 if (_b("left", "menu_button") or _b("right", "menu_button")) else 0.0) == 1:
		back = true
	if back:
		menu_panel.key(KEY_ESCAPE)


# ---------------------------------------------------------------- na het spel (vr_late.gd)

func late_process(delta: float) -> void:
	# zaklamp in je hand in plaats van voor je ogen (zonder gevolgde hand: zoals op een monitor)
	var lamp_aim: Node3D = aim[off_hand()]
	if tracked(off_hand()):
		player._flash_pivot.global_transform = lamp_aim.global_transform.orthonormalized()
	player.aim_node = aim[main_hand()] if tracked(main_hand()) else null
	cam.h_offset = 0.0
	cam.v_offset = 0.0
	var torch := player.has_tool("zaklamp")
	var lit := player.flashlight.visible
	_phone.visible = lit and not torch
	_torch.visible = lit and torch
	(hands[off_hand()] as VrHand).holding = lit
	for side in ["left", "right"]:
		var h := hands[side] as VrHand
		h.trigger = _f(side, "trigger")
		h.grip = _f(side, "grip")
	if not menu_open():
		_laser.visible = false
		_laser_dot.visible = false

	# stip waar je iets kunt pakken, en een tikje in je hand als je ernaar wijst
	var ray := player._ray
	var focus := ray != null and _hits(ray) and not menu_open()
	_focus_dot.visible = focus
	if focus:
		_focus_dot.global_position = ray.get_collision_point()
		if not _had_focus:
			_pulse(main_hand(), 0.1, 0.015)
	_had_focus = focus

	# schrikken, trappen, vallen: trillen
	var sh: float = player._shake
	if sh > _last_shake + 0.04:
		_pulse_both(clampf(sh, 0.2, 1.0), 0.06 + sh * 0.25)
	_last_shake = sh

	wrist_panel.visible = player.radar_on or not player.tools.is_empty()
	if "--vrdebug" in OS.get_cmdline_user_args():
		_debug_t -= delta
		if _debug_t <= 0.0:
			_debug_t = 3.0
			print(debug_state())
	_place_hud(delta)
	_update_overlay(delta)
	_menu_back.visible = menu_open()


func _place_hud(delta: float) -> void:
	var c := cam.global_transform
	var f := -c.basis.z.normalized()
	if _hud_dir == Vector3.ZERO:
		_hud_dir = f
	var ang := _hud_dir.angle_to(f)
	if ang > deg_to_rad(16.0):
		_hud_follow = true
	if _hud_follow:
		_hud_dir = _hud_dir.slerp(f, clampf(delta * 5.0, 0.0, 1.0)).normalized()
		if ang < deg_to_rad(2.0):
			_hud_follow = false
	var up := Vector3.UP if absf(_hud_dir.y) < 0.97 else -c.basis.z
	hud_panel.global_transform = Transform3D(Basis.looking_at(_hud_dir, up), c.origin + _hud_dir * 1.45)
	hud_panel.visible = hud.visible


func _update_overlay(delta: float) -> void:
	var om := hud._overlay_mat
	for k in ["vignette", "grain", "exhaustion", "blackness", "eyelids"]:
		var v: Variant = om.get_shader_parameter(k)
		if v != null:
			_overlay_mat.set_shader_parameter(k, v)
	var flash := Color(0, 0, 0, 0)
	if hud._glitch_root.visible:
		flash = hud._glitch_flash.color
		flash.a *= 0.8
	_overlay_mat.set_shader_parameter("flash", flash)
	_overlay_mat.set_shader_parameter("comfort", _comfort)
	# hoofd in een muur of kast: zwart, zodat je niet door het gebouw kijkt
	var inside := false
	if not menu_open():
		var q := PhysicsShapeQueryParameters3D.new()
		var sp := SphereShape3D.new()
		sp.radius = 0.09
		q.shape = sp
		q.transform = Transform3D(Basis(), cam.global_position)
		q.collision_mask = 1
		q.exclude = [player.get_rid()]
		inside = not player.get_world_3d().direct_space_state.intersect_shape(q, 1).is_empty()
	_wall = move_toward(_wall, 1.0 if inside else 0.0, delta * 6.0)
	_overlay_mat.set_shader_parameter("wall", _wall)


## Eén regel met de toestand van hoofd, handen en overlay (--vrdebug).
func debug_state() -> String:
	var rel := cam.global_position - player.global_position
	var hl := (grip["left"] as Node3D).global_position - cam.global_position
	var hr := (grip["right"] as Node3D).global_position - cam.global_position
	return "VRDEBUG hoofd t.o.v. lichaam %s  oog %.2f  lengte %.2f  hand L %s R %s  muur %.2f  zwart %s  menu %s  fps %d" % [
		str(rel.snapped(Vector3.ONE * 0.01)), rel.y, _cal, str(hl.snapped(Vector3.ONE * 0.01)), str(hr.snapped(Vector3.ONE * 0.01)),
		_wall, str(_overlay_mat.get_shader_parameter("blackness")), str(menu_open()), Engine.get_frames_per_second()]


# ---------------------------------------------------------------- trillen

func _pulse(side: String, amp: float, dur: float) -> void:
	var c := _ctl(side)
	if c != null:
		c.trigger_haptic_pulse(&"haptic", 0.0, clampf(amp, 0.0, 1.0), dur, 0.0)


func _pulse_both(amp: float, dur: float) -> void:
	_pulse("left", amp, dur)
	_pulse("right", amp, dur)


# ---------------------------------------------------------------- simulatie (--vrsim)

func _input(event: InputEvent) -> void:
	if not VR.sim:
		return
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		var sens: float = player.mouse_sensitivity
		_sim_yaw -= event.relative.x * sens
		_sim_pitch = clampf(_sim_pitch - event.relative.y * sens, -1.45, 1.45)
		sim_look(_sim_yaw, _sim_pitch)


## Gesimuleerd hoofd draaien (radialen, t.o.v. de oorsprong).
func sim_look(yaw: float, pitch: float) -> void:
	_sim_yaw = yaw
	_sim_pitch = pitch
	cam.rotation = Vector3(pitch, yaw, 0.0)
