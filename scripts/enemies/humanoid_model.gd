class_name HumanoidModel
extends Node3D
## Geriggd mensmodel (CC0, Quaternius, zie assets/models/CREDITS.md) met echte loop-, ren- en
## stilstaanimaties. Humanoid kiest het model en de kleuren; dit script laadt het, kleurt de
## materialen, zet accessoires op het hoofd en legt een enge houding over de animatie heen.
## Lukt laden niet, dan geeft build() false en valt Humanoid terug op de eigen figuur.

const MODELS := {
	"business_man": {
		"path": "res://assets/models/quaternius_business_man/business_man.glb",
		"walk": "Walk", "run": "Run", "idle": "Idle_Neutral",
		# natuurlijke snelheid van de animatie in m/s bij een lengte van 1,8 m
		"walk_speed": 1.35, "run_speed": 3.9,
	},
	"man_in_suit": {
		"path": "res://assets/models/quaternius_man_in_suit/man_in_suit.glb",
		"walk": "Man_Walk", "run": "Man_Run", "idle": "Man_Idle", "sit": "Man_Sitting",
		"walk_speed": 1.45, "run_speed": 3.7,
	},
	"woman_dress": {
		"path": "res://assets/models/quaternius_woman_dress/woman_dress.glb",
		"walk": "Walk", "run": "Run", "idle": "Idle_Neutral",
		"walk_speed": 1.3, "run_speed": 3.8,
	},
}

## Botten waar de houding overheen komt (niet elk model heeft ze allemaal).
const SPINE_BONES := ["Abdomen", "Torso", "Chest"]

var owner_figure: Humanoid        # voor kleuren en maten
var model_id := "business_man"

var _inst: Node3D
var _skel: Skeleton3D
var _anim: AnimationPlayer
var _names := {}                  # walk, run, idle -> volledige animatienaam
var _cur := ""
var _def: Dictionary
var _skel_basis_inv := Basis()    # modelruimte naar skeletruimte (alleen draaiing)
var _bone := {}                   # naam -> index
var _t := randf() * 10.0
var _tilt := 0.0
var _twitch := 0.0
var _twitch_t := randf_range(3.0, 9.0)
var _lean := 0.0
var _scale := 1.0


func build(p_model: String, look: Dictionary) -> bool:
	model_id = p_model if MODELS.has(p_model) else "business_man"
	_def = MODELS[model_id]
	var ps := load(String(_def.path)) as PackedScene
	if ps == null:
		return false
	_inst = ps.instantiate() as Node3D
	if _inst == null:
		return false
	_skel = _inst.find_child("Skeleton3D", true, false) as Skeleton3D
	_anim = _inst.find_child("AnimationPlayer", true, false) as AnimationPlayer
	if _skel == null or _anim == null:
		_inst.free()
		return false
	# het model kijkt naar +z; een docent loopt naar -z
	_inst.rotation.y = PI
	add_child(_inst)
	for i in _skel.get_bone_count():
		_bone[_skel.get_bone_name(i)] = i
	_find_animations()
	if _names.size() < 3:
		_inst.queue_free()
		return false
	_anim.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
	_fit_height(float(look.get("height", 1.85)))
	_skel_basis_inv = _skel_to_local().basis.orthonormalized().inverse()
	_smooth_meshes()
	_recolor(look)
	_accessories(look)
	if owner_figure.outfit == "dress" and model_id == "woman_dress":
		# lange mouwen: een strenge jurk in plaats van een zomerjurk
		for sd in ["L", "R"]:
			_sleeve("Shoulder." + sd, "UpperArm." + sd, 0.045, 0.062, owner_figure.cloth, 0.3)
			_sleeve("UpperArm." + sd, "LowerArm." + sd, 0.062, 0.05, owner_figure.cloth)
			_sleeve("LowerArm." + sd, "Wrist." + sd, 0.052, 0.04, owner_figure.cloth)
			# donkere panty onder de rok
			_sleeve("LowerLeg." + sd, "Foot." + sd, 0.058, 0.04, Color(0.06, 0.055, 0.055))
	_anim.play(_names.idle)
	_cur = "idle"
	_anim.seek(randf() * _anim.current_animation_length, true)
	return true


func _find_animations() -> void:
	for full in _anim.get_animation_list():
		var short := String(full).get_slice("|", String(full).get_slice_count("|") - 1)
		for key in ["walk", "run", "idle", "sit"]:
			if _def.has(key) and short == String(_def[key]):
				_names[key] = full
				var a := _anim.get_animation(full)
				a.loop_mode = Animation.LOOP_LINEAR


## Schaal zo dat de kruin op de gewenste lengte komt. Het hoofdbot zit op de schedelbasis;
## bij deze modellen ligt de kruin daar ongeveer 0,13 van de lengte boven.
func _fit_height(h: float) -> void:
	var m := _skel_to_local()
	var head := _bone_pos(m, "Head")
	var low := INF
	for b in ["Foot.L", "Foot.R", "Foot_L", "Foot_R"]:
		if _bone.has(b):
			low = minf(low, _bone_pos(m, b).y)
	if low == INF:
		low = 0.0
	var skull := (head.y - low) / 0.86
	if skull <= 0.01:
		return
	_scale = h / skull
	_inst.scale = Vector3.ONE * _scale


func _bone_pos(m: Transform3D, bname: String) -> Vector3:
	if not _bone.has(bname):
		return Vector3.ZERO
	return m * _skel.get_bone_global_rest(int(_bone[bname])).origin


## Transformatie van skeletruimte naar de ruimte van dit knooppunt.
func _skel_to_local() -> Transform3D:
	var t := Transform3D.IDENTITY
	var n: Node = _skel
	while n != null and n != self:
		if n is Node3D:
			t = (n as Node3D).transform * t
		n = n.get_parent()
	return t


# ---------------------------------------------------------------- uiterlijk

## Gedeelde, gladde versies van de modelmeshes (per bronmesh één keer berekend).
static var _smooth_cache := {}


## De modellen zijn hoekig belicht (losse normalen per vlak). Normalen middelen over
## vertices op dezelfde plek geeft ronde vormen: wangen, schouders, plooien.
func _smooth_meshes() -> void:
	for mi in _skel.find_children("*", "MeshInstance3D", true, false):
		var src := (mi as MeshInstance3D).mesh as ArrayMesh
		if src == null:
			continue
		var key := src.get_instance_id()
		if not _smooth_cache.has(key):
			_smooth_cache[key] = _smoothed(src)
		(mi as MeshInstance3D).mesh = _smooth_cache[key]


static func _smoothed(src: ArrayMesh) -> ArrayMesh:
	var out := ArrayMesh.new()
	for s in src.get_surface_count():
		var arr := src.surface_get_arrays(s)
		var verts: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
		var idx: PackedInt32Array = arr[Mesh.ARRAY_INDEX] if arr[Mesh.ARRAY_INDEX] != null else PackedInt32Array()
		if idx.is_empty():
			idx.resize(verts.size())
			for i in verts.size():
				idx[i] = i
		# gewogen vlaknormalen per (afgeronde) positie optellen
		var acc := {}
		for t in range(0, idx.size(), 3):
			var a := verts[idx[t]]
			var b := verts[idx[t + 1]]
			var c := verts[idx[t + 2]]
			var fn := (b - a).cross(c - a)
			for k in 3:
				var key := _pkey(verts[idx[t + k]])
				acc[key] = acc.get(key, Vector3.ZERO) + fn
		var old: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
		var nrm := PackedVector3Array()
		nrm.resize(verts.size())
		for i in verts.size():
			var n: Vector3 = acc.get(_pkey(verts[i]), Vector3.ZERO)
			if n.length_squared() < 1e-20:
				nrm[i] = old[i] if old.size() > i else Vector3.UP
				continue
			n = n.normalized()
			# het teken volgt de oude normaal, zodat de winding niet uitmaakt
			if old.size() > i and n.dot(old[i]) < 0.0:
				n = -n
			nrm[i] = n
		arr[Mesh.ARRAY_NORMAL] = nrm
		arr[Mesh.ARRAY_TANGENT] = null
		var flags := src.surface_get_format(s) & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS
		out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, flags)
		out.surface_set_material(s, src.surface_get_material(s))
	return out


static func _pkey(v: Vector3) -> Vector3i:
	return Vector3i(roundi(v.x * 1e6), roundi(v.y * 1e6), roundi(v.z * 1e6))


## Mouw als afgeronde buis langs een bot, van dit bot tot het volgende. Stralen in meters.
func _sleeve(bone: String, next_bone: String, r0: float, r1: float, color: Color, from := -0.05, to := 1.04) -> void:
	if not (_bone.has(bone) and _bone.has(next_bone)):
		return
	var bi := int(_bone[bone])
	var rest := _skel.get_bone_global_rest(bi)
	var tip := _skel.get_bone_global_rest(int(_bone[next_bone])).origin
	var length := rest.origin.distance_to(tip)
	# meters naar botruimte: de schaal van skelet en model samen
	var m_per_unit := (_skel_to_local() * rest).basis.get_scale().x
	if m_per_unit <= 0.0 or length <= 0.0:
		return
	var att := BoneAttachment3D.new()
	att.bone_name = bone
	_skel.add_child(att)
	att.transform = rest
	var mi := MeshInstance3D.new()
	mi.mesh = Humanoid.tube([
		Vector4(from * length if from > 0.0 else from / m_per_unit, r0 / m_per_unit, r0 / m_per_unit, 0),
		Vector4(length * 0.5, (r0 + r1) * 0.5 / m_per_unit, (r0 + r1) * 0.5 / m_per_unit, 0),
		Vector4(length * to, r1 / m_per_unit, r1 / m_per_unit, 0)], 10)
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = 0.85
	mi.material_override = m
	att.add_child(mi)

func _recolor(look: Dictionary) -> void:
	var f := owner_figure
	var skin: Color = f.skin
	var cloth: Color = f.cloth
	var cloth2: Color = f.cloth2
	var hair: Color = f.hair_color
	var shirt := Color(0.7, 0.68, 0.63)
	var tie := Color(0.22, 0.05, 0.06) if model_id != "man_in_suit" else Color(0.12, 0.04, 0.05)
	var black := Color(0.015, 0.015, 0.015)
	# per materiaalnaam in het model: kleur en ruwheid
	var map := {
		"Suit": [cloth, 0.85], "Shirt": [cloth, 0.85], "Pants": [cloth2, 0.85],
		"LimeGreen": [cloth, 0.8], "Black": [black, 0.45], "White": [shirt, 0.75],
		"Details": [shirt, 0.75], "Tie": [tie, 0.6], "TieTexture": [tie, 0.6],
		"Skin": [skin, 0.62], "Hair": [hair, 0.8], "Red": [hair, 0.8],
		"Eyebrows": [hair.darkened(0.4), 0.9], "Brown": [hair.darkened(0.3), 0.9],
		# ogen zonder glans: een gezicht dat in de schaduw lijkt te vallen
		"Eye": [black, 1.0], "Eyes": [black, 1.0], "Gold": [cloth2.lightened(0.15), 0.5],
	}
	var cache := {}
	for mi in _skel.find_children("*", "MeshInstance3D", true, false):
		var mesh := (mi as MeshInstance3D).mesh
		for s in mesh.get_surface_count():
			var src := mesh.surface_get_material(s)
			var key := src.resource_name if src != null else ""
			if not map.has(key):
				continue
			if not cache.has(key):
				var m := StandardMaterial3D.new()
				m.albedo_color = map[key][0]
				m.roughness = map[key][1]
				# stof en huid vangen licht zacht, zonder plastic glans
				m.specular_mode = BaseMaterial3D.SPECULAR_SCHLICK_GGX
				if key == "Skin":
					m.rim_enabled = true
					m.rim = 0.25
					m.rim_tint = 0.6
				if key in ["Suit", "Shirt", "Pants", "LimeGreen"]:
					m.rim_enabled = true
					m.rim = 0.35
					m.rim_tint = 0.2
				cache[key] = m
			(mi as MeshInstance3D).set_surface_override_material(s, cache[key])


## Knot en bril aan het hoofdbot. De plek volgt de hoofdmaat van het model: het hoofdbot zit
## onder in de nek, Head_end op de kruin. Fracties zijn per model nagemeten in proefbeelden.
const FACE := {
	# oogh: ooghoogte als deel van nek tot kruin; front: gezicht voor de nekas; eye: halve oogafstand
	"woman_dress": {"oogh": 0.4, "front": 0.68, "eye": 0.16},
	"business_man": {"oogh": 0.4, "front": 0.68, "eye": 0.16},
	"man_in_suit": {"oogh": 0.55, "front": 0.38, "eye": 0.15},
}


func _accessories(look: Dictionary) -> void:
	var f := owner_figure
	var want_bun := String(look.get("hair", "")) == "bun"
	var want_glasses := bool(look.get("glasses", false))
	if not (want_bun or want_glasses) or not _bone.has("Head"):
		return
	var att := BoneAttachment3D.new()
	att.bone_name = "Head"
	_skel.add_child(att)
	var head_rest := _skel.get_bone_global_rest(int(_bone["Head"]))
	att.transform = head_rest
	# van hoofdbotruimte naar de ruimte van dit knooppunt
	var m := _skel_to_local()
	var to_local := m * head_rest
	var inv := to_local.affine_inverse()
	var hp := to_local.origin
	var top := hp + Vector3.UP * 0.25 * f.height / 1.8
	for e in ["Head_end", "HeadTop_End"]:
		if _bone.has(e):
			top = m * _skel.get_bone_global_rest(int(_bone[e])).origin
	var hh := maxf(0.12, top.y - hp.y)      # hoofdmaat: nek tot kruin
	var fc: Dictionary = FACE.get(model_id, FACE.business_man)
	var hair_mat := StandardMaterial3D.new()
	hair_mat.albedo_color = f.hair_color
	hair_mat.roughness = 0.85
	if want_bun:
		# strakke knot hoog op het achterhoofd
		var bun := MeshInstance3D.new()
		var sm := SphereMesh.new()
		sm.radius = 0.24 * hh
		sm.height = 0.4 * hh
		sm.radial_segments = 14
		sm.rings = 8
		bun.mesh = sm
		bun.material_override = hair_mat
		_place(att, bun, inv, Transform3D(Basis(Vector3.RIGHT, 0.5), Vector3(hp.x, hp.y + 0.68 * hh, hp.z + 0.55 * hh)))
	if want_glasses:
		var frame := StandardMaterial3D.new()
		frame.albedo_color = Color(0.02, 0.02, 0.02)
		frame.roughness = 0.3
		frame.metallic = 0.5
		var lens := StandardMaterial3D.new()
		lens.albedo_color = Color(0.75, 0.8, 0.85, 0.3)
		lens.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		lens.roughness = 0.02
		lens.metallic = 0.7
		var y := hp.y + float(fc.oogh) * hh
		var z := hp.z - float(fc.front) * hh
		var ex := float(fc.eye) * hh
		var r := 0.11 * hh
		var face_on := Basis(Vector3.RIGHT, PI * 0.5)
		for sx: float in [-1.0, 1.0]:
			var g := MeshInstance3D.new()
			var cyl := CylinderMesh.new()
			cyl.top_radius = r
			cyl.bottom_radius = r
			cyl.height = 0.004
			cyl.radial_segments = 14
			g.mesh = cyl
			g.material_override = lens
			_place(att, g, inv, Transform3D(face_on, Vector3(hp.x + sx * ex, y, z)))
			var rim := MeshInstance3D.new()
			var tm := TorusMesh.new()
			tm.inner_radius = r * 0.9
			tm.outer_radius = r * 1.12
			tm.rings = 14
			tm.ring_segments = 4
			rim.mesh = tm
			rim.material_override = frame
			_place(att, rim, inv, Transform3D(face_on, Vector3(hp.x + sx * ex, y, z)))
			# poot naar het oor
			var arm := MeshInstance3D.new()
			var am := BoxMesh.new()
			am.size = Vector3(0.004, 0.004, 0.5 * hh)
			arm.mesh = am
			arm.material_override = frame
			_place(att, arm, inv, Transform3D(Basis(), Vector3(hp.x + sx * (ex + r * 1.05), y + 0.004, z + 0.25 * hh)))
		var bridge := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(2.0 * ex - 2.0 * r, 0.004, 0.004)
		bridge.mesh = bm
		bridge.material_override = frame
		_place(att, bridge, inv, Transform3D(Basis(), Vector3(hp.x, y + 0.2 * r, z)))


## Zet een accessoire op een plek in de ruimte van dit knooppunt, maar hang hem aan het hoofdbot.
func _place(att: Node3D, n: Node3D, inv_head: Transform3D, local_t: Transform3D) -> void:
	att.add_child(n)
	n.transform = inv_head * local_t


# ---------------------------------------------------------------- beweging

## speed in m/s. Kiest stilstaan, lopen of rennen, past de afspeelsnelheid aan de pas aan en
## legt er een houding overheen: voorovergebogen, kantelend hoofd, en bij het jagen een
## gretige, schokkerige houding.
func animate(delta: float, speed: float, hunch: float, giant: bool) -> void:
	var size := owner_figure.height / 1.8
	var want := "idle"
	if speed > 2.3:
		want = "run"
	elif speed > 0.15:
		want = "walk"
	elif owner_figure.seated and _names.has("sit"):
		want = "sit"
	if want != _cur:
		_anim.play(_names[want], 0.3)
		_cur = want
	match want:
		"walk":
			_anim.speed_scale = clampf(speed / (float(_def.walk_speed) * size), 0.45, 1.8) * (0.85 if giant else 1.0)
		"run":
			_anim.speed_scale = clampf(speed / (float(_def.run_speed) * size), 0.6, 1.5)
		_:
			_anim.speed_scale = 0.8
	# botten die de houding aanpast eerst terug naar rust, dan de animatie, dan de houding
	for b in SPINE_BONES + ["Neck", "Head", "UpperArm.L", "UpperArm.R", "LowerArm.L", "LowerArm.R"]:
		if _bone.has(b):
			_skel.reset_bone_pose(int(_bone[b]))
	_anim.advance(delta)
	_t += delta

	var chasing := want == "run"
	var eager := 1.0 if chasing else 0.0
	if owner_figure.agitated >= 0.0:
		eager = owner_figure.agitated
		chasing = eager > 0.5
	_lean = lerpf(_lean, 0.32 * eager, clampf(delta * 3.0, 0.0, 1.0))
	# hoofd: stil staan = traag scheef kantelen; jagen = vooruit gestoken en scheef
	var tilt_target := 0.0
	if want == "idle":
		tilt_target = sin(_t * 0.37) * 0.3
	elif chasing:
		tilt_target = 0.28
	_tilt = lerpf(_tilt, tilt_target, clampf(delta * (2.0 if chasing else 0.8), 0.0, 1.0))
	# af en toe een korte schok in het hoofd
	_twitch_t -= delta
	if _twitch_t <= 0.0:
		_twitch = randf_range(-0.35, 0.35)
		_twitch_t = randf_range(1.5, 4.0) if chasing else randf_range(4.0, 11.0)
	_twitch = lerpf(_twitch, 0.0, clampf(delta * 9.0, 0.0, 1.0))

	var bend := hunch + _lean
	var n := 0
	for b in SPINE_BONES:
		if _bone.has(b):
			n += 1
	for b in SPINE_BONES:
		if _bone.has(b):
			_rotate_bone(b, Vector3.RIGHT, -bend / maxf(1.0, n))
	# het hoofd blijft vooruit kijken ondanks de buiging, zodat het naar voren gestoken lijkt
	_rotate_bone("Neck", Vector3.RIGHT, bend * 0.45)
	_rotate_bone("Head", Vector3.FORWARD, _tilt + _twitch)
	# bij het jagen grijpen de armen naar voren, de onderarmen half gestrekt
	var reach := _lean / 0.32
	if reach > 0.02:
		for sd in ["L", "R"]:
			_rotate_bone("UpperArm." + sd, Vector3.RIGHT, 0.9 * reach)
			_rotate_bone("LowerArm." + sd, Vector3.RIGHT, 0.2 * reach)
	if want == "idle":
		_rotate_bone("Head", Vector3.UP, sin(_t * 0.21) * 0.35)
	if want == "sit":
		# handen op het toetsenbord, hoofd gebogen naar het scherm; af en toe tikt hij een zet in
		var tap := maxf(0.0, sin(_t * 9.0)) * 0.05 if fmod(_t, 7.0) < 1.2 else 0.0
		for sd in ["L", "R"]:
			_rotate_bone("UpperArm." + sd, Vector3.RIGHT, 0.55)
			_rotate_bone("LowerArm." + sd, Vector3.RIGHT, 0.9 + tap)
		_rotate_bone("Head", Vector3.RIGHT, -0.35 + sin(_t * 0.3) * 0.05)


## Draait een bot om een as in de ruimte van dit knooppunt (y omhoog, -z vooruit),
## om het eigen draaipunt, bovenop de huidige animatiehouding.
func _rotate_bone(bname: String, axis_local: Vector3, angle: float) -> void:
	if not _bone.has(bname) or absf(angle) < 0.0001:
		return
	var idx := int(_bone[bname])
	var axis_skel := (_skel_basis_inv * axis_local).normalized()
	var parent := _skel.get_bone_parent(idx)
	var pb := Basis()
	if parent >= 0:
		pb = _skel.get_bone_global_pose(parent).basis.orthonormalized()
	var axis_parent := (pb.inverse() * axis_skel).normalized()
	var q := Quaternion(axis_parent, angle) * _skel.get_bone_pose_rotation(idx)
	_skel.set_bone_pose_rotation(idx, q)
