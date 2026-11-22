class_name VrPanel
extends Node3D
## Een plat scherm in de 3D-wereld voor VR: een SubViewport met 2D erin (HUD, menu, radar),
## getekend op een rechthoek. In een bril bestaat geen "scherm" om tekst op te zetten.
## Met point() en click() wordt het bediend met de laserstraal van een hand.

var viewport: SubViewport
var mesh: MeshInstance3D
## Breedte in meters.
var width := 1.0
var px := Vector2i(1280, 720)
var _mat: ShaderMaterial
var _last_px := Vector2(-1, -1)
var _down := false

const SHADER := "res://shaders/vr_panel.gdshader"
const SHADER_DEPTH := "res://shaders/vr_panel_depth.gdshader"


## priority: hoger komt over lager heen (overlay 100, HUD 110, menu 120).
func setup(p_px: Vector2i, p_width: float, priority: int, see_through_walls := true) -> void:
	px = p_px
	width = p_width
	viewport = SubViewport.new()
	viewport.size = px
	viewport.transparent_bg = true
	viewport.disable_3d = true
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	viewport.gui_embed_subwindows = true
	viewport.process_mode = Node.PROCESS_MODE_ALWAYS
	add_child(viewport)
	mesh = MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(width, width * float(px.y) / float(px.x))
	mesh.mesh = q
	mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_mat = ShaderMaterial.new()
	_mat.shader = load(SHADER if see_through_walls else SHADER_DEPTH)
	_mat.set_shader_parameter("tex", viewport.get_texture())
	_mat.render_priority = priority
	mesh.material_override = _mat
	add_child(mesh)


func height() -> float:
	return width * float(px.y) / float(px.x)


func set_opacity(a: float) -> void:
	_mat.set_shader_parameter("opacity", a)


## Waar een straal het scherm raakt, in pixels; Vector2(-1, -1) als hij mist.
func hit(from: Vector3, dir: Vector3) -> Vector2:
	if not is_visible_in_tree():
		return Vector2(-1, -1)
	var inv := mesh.global_transform.affine_inverse()
	var p0 := inv * from
	var d := inv.basis * dir
	if absf(d.z) < 0.0001:
		return Vector2(-1, -1)
	var t := -p0.z / d.z
	if t <= 0.0:
		return Vector2(-1, -1)
	var h := p0 + d * t
	var w := width
	var hh := height()
	if absf(h.x) > w * 0.5 or absf(h.y) > hh * 0.5:
		return Vector2(-1, -1)
	return Vector2((h.x / w + 0.5) * px.x, (0.5 - h.y / hh) * px.y)


## Wereldpositie van een pixel (voor de stip van de laserstraal).
func pixel_to_world(p: Vector2) -> Vector3:
	var lx := (p.x / px.x - 0.5) * width
	var ly := (0.5 - p.y / px.y) * height()
	return mesh.global_transform * Vector3(lx, ly, 0.0)


## De muis van het scherm naar p (pixels) bewegen.
func point(p: Vector2) -> void:
	if p.x < 0.0:
		if _down:
			click(false)
		_last_px = p
		return
	var ev := InputEventMouseMotion.new()
	ev.position = p
	ev.global_position = p
	ev.relative = p - _last_px if _last_px.x >= 0.0 else Vector2.ZERO
	ev.button_mask = MOUSE_BUTTON_MASK_LEFT if _down else 0
	viewport.push_input(ev, true)
	_last_px = p


func click(pressed: bool) -> void:
	if _last_px.x < 0.0 and pressed:
		return
	_down = pressed
	var ev := InputEventMouseButton.new()
	ev.button_index = MOUSE_BUTTON_LEFT
	ev.pressed = pressed
	ev.position = _last_px
	ev.global_position = _last_px
	ev.button_mask = MOUSE_BUTTON_MASK_LEFT if pressed else 0
	viewport.push_input(ev, true)


## Een toets naar het scherm sturen (menu bedienen met de stick).
func key(code: Key) -> void:
	for pressed in [true, false]:
		var ev := InputEventKey.new()
		ev.keycode = code
		ev.physical_keycode = code
		ev.pressed = pressed
		viewport.push_input(ev, true)
