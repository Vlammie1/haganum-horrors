class_name VrHand
extends Node3D
## Een hand in VR (model en houdingen uit Godot XR Tools, CC0/MIT, zie assets/vr/hands/BRONNEN.md).
## Wijsvinger volgt de trekker, de andere vingers de grip. Iets vasthouden (telefoon,
## zaklamp) sluit de hand.

const DIR := "res://assets/vr/hands/"

var side := "L"
## 0 open, 1 dicht.
var trigger := 0.0
var grip := 0.0
## Houdt iets vast: de hand blijft dicht, ook zonder knoppen.
var holding := false

var _skel: Skeleton3D
## bot -> [open, dicht] (Quaternion)
var _poses := {}
var _trigger_s := 0.0
var _grip_s := 0.0


func setup(p_side: String) -> void:
	side = p_side


func _ready() -> void:
	var scene: PackedScene = load(DIR + "Hand_Nails_%s.gltf" % side)
	if scene == null:
		return
	var model := scene.instantiate() as Node3D
	# zelfde plek t.o.v. de grip-houding van de controller als in XR Tools
	model.position = Vector3(-0.03 if side == "L" else 0.03, -0.05, 0.15)
	add_child(model)
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = load(DIR + "hand_albedo.png")
	mat.normal_enabled = true
	mat.normal_scale = 0.25
	mat.normal_texture = load(DIR + "hand_normal.png")
	mat.roughness = 0.75
	mat.roughness_texture = load(DIR + "hand_orm.png")
	mat.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_GREEN
	mat.ao_enabled = true
	mat.ao_texture = load(DIR + "hand_orm.png")
	mat.ao_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_RED
	for m in model.find_children("*", "MeshInstance3D", true, false):
		var mi := m as MeshInstance3D
		mi.material_override = mat
		# geen schaduw: de zaklamp zit in je hand en zou anders je eigen vingers op de muur zetten
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var found := model.find_children("*", "Skeleton3D", true, false)
	if found.is_empty():
		return
	_skel = found[0]
	var open_anim: Animation = load(DIR + "grip_open_%s.res" % side)
	var closed_anim: Animation = load(DIR + "grip_closed_%s.res" % side)
	if open_anim == null or closed_anim == null:
		return
	var open := _rotations(open_anim)
	var closed := _rotations(closed_anim)
	for bone in open:
		if closed.has(bone):
			_poses[bone] = [open[bone], closed[bone]]
	_apply(0.0, 0.0)


## Draaiing per bot op het begin van een houding.
func _rotations(anim: Animation) -> Dictionary:
	var out := {}
	for t in anim.get_track_count():
		if anim.track_get_type(t) != Animation.TYPE_ROTATION_3D:
			continue
		var path := String(anim.track_get_path(t))
		var bone := path.get_slice(":", 1)
		var idx := _skel.find_bone(bone)
		if idx == -1 or anim.track_get_key_count(t) == 0:
			continue
		out[idx] = anim.rotation_track_interpolate(t, 0.0)
	return out


func _process(delta: float) -> void:
	if _skel == null:
		return
	var tg := 1.0 if holding else trigger
	var gr := 1.0 if holding else grip
	var k := clampf(delta * 18.0, 0.0, 1.0)
	_trigger_s = lerpf(_trigger_s, tg, k)
	_grip_s = lerpf(_grip_s, gr, k)
	_apply(_trigger_s, _grip_s)


func _apply(tg: float, gr: float) -> void:
	for idx in _poses:
		var name := _skel.get_bone_name(idx)
		var amount := tg if name.begins_with("Index") else gr
		var p: Array = _poses[idx]
		_skel.set_bone_pose_rotation(idx, (p[0] as Quaternion).slerp(p[1], amount))
