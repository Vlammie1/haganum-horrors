class_name Humanoid
extends Node3D
## Mensfiguur voor docenten. Standaard een geriggd CC0-model met echte animaties
## (zie HumanoidModel en assets/models/CREDITS.md), gekleurd naar de "look" in
## data/characters.json. Lukt dat niet, dan een eigen figuur met gelede benen en armen.
## Geen echte personen.
##   look.model (optioneel): business_man, man_in_suit, woman_dress of procedural.
##   Zonder model: dress = woman_dress, coat of grijs haar of kaal = man_in_suit, anders business_man.

var height := 1.85
var outfit := "suit"        # suit, dress, coat
var hair := "short"         # short, bun, bald
var glasses := false
var hunch := 0.0
var skin := Color(0.78, 0.72, 0.66)
var cloth := Color(0.1, 0.1, 0.11)
var cloth2 := Color(0.2, 0.2, 0.21)
var hair_color := Color(0.12, 0.11, 0.1)
var model := ""
## Optioneel, 0 tot 1: hoe opgejaagd de houding is. Negatief = afleiden uit de snelheid.
var agitated := -1.0
## Zit op een stoel (alleen modellen met een zitanimatie).
var seated := false

var _rig: HumanoidModel
var _look := {}

var _hips: Node3D
var _spine: Node3D
var _head: Node3D
var _thigh := [null, null]
var _knee := [null, null]
var _shoulder := [null, null]
var _elbow := [null, null]
var _phase := 0.0
var _idle_t := randf() * 10.0
var _look_tilt := 0.0


func configure(def: Dictionary) -> void:
	height = float(def.get("height", height))
	outfit = String(def.get("outfit", outfit))
	hair = String(def.get("hair", hair))
	glasses = bool(def.get("glasses", glasses))
	hunch = float(def.get("hunch", hunch))
	if def.has("skin"):
		skin = Color(String(def["skin"]))
	if def.has("cloth"):
		cloth = Color(String(def["cloth"]))
	if def.has("cloth2"):
		cloth2 = Color(String(def["cloth2"]))
	if def.has("hair_color"):
		hair_color = Color(String(def["hair_color"]))
	model = String(def.get("model", ""))
	_look = def


func _pick_model() -> String:
	if model != "":
		return model
	if outfit == "dress":
		return "woman_dress"
	if outfit == "coat" or hair == "bald" or hair_color.get_luminance() > 0.3:
		return "man_in_suit"
	return "business_man"


func _ready() -> void:
	var pick := _pick_model()
	if pick != "procedural":
		var look := _look.duplicate()
		look["height"] = height
		var rig := HumanoidModel.new()
		rig.owner_figure = self
		add_child(rig)
		if rig.build(pick, look):
			_rig = rig
			return
		rig.queue_free()
	_build_procedural()


func _build_procedural() -> void:
	var H := height
	var m_skin := _mat(skin, 0.55)
	var m_cloth := _mat(cloth, 0.9)
	var m_cloth2 := _mat(cloth2, 0.85)
	var m_dark := _mat(Color(0.02, 0.02, 0.02), 0.6)
	var m_hair := _mat(hair_color, 0.8)
	var m_shirt := _mat(Color(0.82, 0.8, 0.76), 0.7)

	_hips = Node3D.new()
	_hips.position.y = 0.52 * H
	add_child(_hips)
	# bekken
	_hips.add_child(_mesh(tube([Vector4(-0.06 * H, 0.09 * H, 0.06 * H, 0), Vector4(0.0, 0.1 * H, 0.065 * H, 0), Vector4(0.05 * H, 0.09 * H, 0.06 * H, 0)]), m_cloth2 if outfit != "dress" else m_cloth))

	# benen
	for side in 2:
		var sx := -1.0 if side == 0 else 1.0
		var thigh := Node3D.new()
		thigh.position = Vector3(sx * 0.05 * H, -0.03 * H, 0)
		_hips.add_child(thigh)
		var leg_mat := m_cloth2 if outfit != "dress" else _mat(Color(0.12, 0.1, 0.1), 0.7)
		thigh.add_child(_mesh(tube([Vector4(0, 0.042 * H, 0.045 * H, 0), Vector4(-0.24 * H, 0.03 * H, 0.032 * H, 0)]), leg_mat))
		var knee := Node3D.new()
		knee.position.y = -0.24 * H
		thigh.add_child(knee)
		knee.add_child(_mesh(tube([Vector4(0, 0.03 * H, 0.032 * H, 0), Vector4(-0.22 * H, 0.02 * H, 0.022 * H, 0)]), leg_mat))
		var shoe := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.05 * H, 0.035 * H, 0.14 * H)
		shoe.mesh = bm
		shoe.position = Vector3(0, -0.245 * H, -0.035 * H)
		shoe.material_override = m_dark
		knee.add_child(shoe)
		_thigh[side] = thigh
		_knee[side] = knee

	# romp
	_spine = Node3D.new()
	_spine.position.y = 0.04 * H
	_spine.rotation.x = hunch
	_hips.add_child(_spine)
	var torso_mat := m_cloth
	_spine.add_child(_mesh(tube([
		Vector4(0.0, 0.095 * H, 0.06 * H, 0), Vector4(0.1 * H, 0.085 * H, 0.058 * H, 0),
		Vector4(0.2 * H, 0.1 * H, 0.065 * H, -0.005 * H), Vector4(0.27 * H, 0.11 * H, 0.06 * H, 0),
		Vector4(0.3 * H, 0.06 * H, 0.045 * H, 0)]), torso_mat))
	if outfit == "suit":
		# hemdkraag en das
		_spine.add_child(_mesh(tube([Vector4(0.27 * H, 0.035 * H, 0.03 * H, -0.03 * H), Vector4(0.31 * H, 0.03 * H, 0.028 * H, -0.02 * H)]), m_shirt))
		var tie := MeshInstance3D.new()
		var tb := BoxMesh.new()
		tb.size = Vector3(0.025 * H, 0.16 * H, 0.008 * H)
		tie.mesh = tb
		tie.position = Vector3(0, 0.2 * H, -0.064 * H)
		tie.material_override = _mat(Color(0.25, 0.05, 0.06), 0.6)
		_spine.add_child(tie)
	if outfit == "dress":
		# lange rok tot halverwege de kuit
		_hips.add_child(_mesh(tube([Vector4(0.02 * H, 0.1 * H, 0.068 * H, 0), Vector4(-0.2 * H, 0.13 * H, 0.1 * H, 0), Vector4(-0.4 * H, 0.15 * H, 0.12 * H, 0)]), m_cloth))
	if outfit == "coat":
		# lange jas van de schouders tot onder de knie
		_hips.add_child(_mesh(tube([Vector4(0.03 * H, 0.105 * H, 0.07 * H, 0), Vector4(-0.2 * H, 0.12 * H, 0.085 * H, 0.01 * H), Vector4(-0.36 * H, 0.13 * H, 0.095 * H, 0.015 * H)]), m_cloth))

	# hals en hoofd
	_spine.add_child(_mesh(tube([Vector4(0.29 * H, 0.025 * H, 0.025 * H, 0), Vector4(0.35 * H, 0.022 * H, 0.022 * H, 0.005 * H)]), m_skin))
	_head = Node3D.new()
	_head.position = Vector3(0, 0.36 * H, 0.0)
	_spine.add_child(_head)
	_build_head(H, m_skin, m_dark, m_hair)

	# armen
	for side in 2:
		var sx := -1.0 if side == 0 else 1.0
		var sh := Node3D.new()
		sh.position = Vector3(sx * 0.115 * H, 0.27 * H, 0)
		_spine.add_child(sh)
		sh.add_child(_mesh(tube([Vector4(0, 0.03 * H, 0.032 * H, 0), Vector4(-0.17 * H, 0.024 * H, 0.025 * H, 0)]), torso_mat))
		var el := Node3D.new()
		el.position.y = -0.17 * H
		sh.add_child(el)
		el.add_child(_mesh(tube([Vector4(0, 0.024 * H, 0.025 * H, 0), Vector4(-0.15 * H, 0.018 * H, 0.019 * H, 0)]), torso_mat))
		# hand met lange vingers
		el.add_child(_mesh(tube([Vector4(-0.15 * H, 0.02 * H, 0.012 * H, 0), Vector4(-0.21 * H, 0.016 * H, 0.008 * H, 0), Vector4(-0.25 * H, 0.008 * H, 0.005 * H, 0)]), m_skin))
		_shoulder[side] = sh
		_elbow[side] = el


func _build_head(H: float, m_skin: Material, m_dark: Material, m_hair: Material) -> void:
	var skull := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.06 * H
	sm.height = 0.13 * H
	sm.radial_segments = 16
	sm.rings = 10
	skull.mesh = sm
	skull.scale = Vector3(0.92, 1.0, 1.05)
	skull.position.y = 0.06 * H
	skull.material_override = m_skin
	_head.add_child(skull)
	# kaak, neus, wenkbrauwen, oogkassen en mond: een algemeen, ingevallen gezicht
	var jaw := MeshInstance3D.new()
	var jm := SphereMesh.new()
	jm.radius = 0.045 * H
	jm.height = 0.07 * H
	jaw.mesh = jm
	jaw.position = Vector3(0, 0.025 * H, -0.012 * H)
	jaw.material_override = m_skin
	_head.add_child(jaw)
	var nose := MeshInstance3D.new()
	var nm := PrismMesh.new()
	nm.size = Vector3(0.018 * H, 0.03 * H, 0.02 * H)
	nose.mesh = nm
	nose.position = Vector3(0, 0.055 * H, -0.058 * H)
	nose.rotation.x = -0.3
	nose.material_override = m_skin
	_head.add_child(nose)
	for sx: float in [-1.0, 1.0]:
		var eye := MeshInstance3D.new()
		var em := SphereMesh.new()
		em.radius = 0.017 * H
		em.height = 0.022 * H
		eye.mesh = em
		eye.position = Vector3(sx * 0.022 * H, 0.072 * H, -0.05 * H)
		eye.material_override = m_dark
		_head.add_child(eye)
		var brow := MeshInstance3D.new()
		var bb := BoxMesh.new()
		bb.size = Vector3(0.03 * H, 0.006 * H, 0.012 * H)
		brow.mesh = bb
		brow.position = Vector3(sx * 0.023 * H, 0.086 * H, -0.052 * H)
		brow.rotation.z = sx * -0.25
		brow.material_override = m_hair
		_head.add_child(brow)
		var ear := MeshInstance3D.new()
		var erm := SphereMesh.new()
		erm.radius = 0.012 * H
		erm.height = 0.03 * H
		ear.mesh = erm
		ear.position = Vector3(sx * 0.055 * H, 0.065 * H, 0)
		ear.material_override = m_skin
		_head.add_child(ear)
	var mouth := MeshInstance3D.new()
	var mm := BoxMesh.new()
	mm.size = Vector3(0.034 * H, 0.009 * H, 0.006 * H)
	mouth.mesh = mm
	mouth.position = Vector3(0, 0.032 * H, -0.052 * H)
	mouth.material_override = m_dark
	_head.add_child(mouth)
	match hair:
		"bun":
			var cap := MeshInstance3D.new()
			var cm := SphereMesh.new()
			cm.radius = 0.064 * H
			cm.height = 0.1 * H
			cap.mesh = cm
			cap.position = Vector3(0, 0.085 * H, 0.006 * H)
			cap.material_override = m_hair
			_head.add_child(cap)
			var bun := MeshInstance3D.new()
			var bnm := SphereMesh.new()
			bnm.radius = 0.03 * H
			bnm.height = 0.055 * H
			bun.mesh = bnm
			bun.position = Vector3(0, 0.1 * H, 0.06 * H)
			bun.material_override = m_hair
			_head.add_child(bun)
		"bald":
			# grijze krans rond het achterhoofd
			var fringe := _mesh(tube([Vector4(0.04 * H, 0.061 * H, 0.066 * H, 0.004 * H), Vector4(0.07 * H, 0.06 * H, 0.064 * H, 0.008 * H)]), m_hair)
			_head.add_child(fringe)
		_:
			var cap := MeshInstance3D.new()
			var cm := SphereMesh.new()
			cm.radius = 0.063 * H
			cm.height = 0.085 * H
			cap.mesh = cm
			cap.position = Vector3(0, 0.095 * H, 0.008 * H)
			cap.material_override = m_hair
			_head.add_child(cap)
	if glasses:
		var frame := _mat(Color(0.02, 0.02, 0.02), 0.3)
		for sx: float in [-1.0, 1.0]:
			var g := MeshInstance3D.new()
			var gb := BoxMesh.new()
			gb.size = Vector3(0.034 * H, 0.024 * H, 0.004 * H)
			g.mesh = gb
			g.position = Vector3(sx * 0.022 * H, 0.071 * H, -0.062 * H)
			var lens := StandardMaterial3D.new()
			lens.albedo_color = Color(0.7, 0.75, 0.8, 0.35)
			lens.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			lens.metallic = 0.6
			lens.roughness = 0.05
			g.material_override = lens
			_head.add_child(g)
			var rim := MeshInstance3D.new()
			var rb := BoxMesh.new()
			rb.size = Vector3(0.036 * H, 0.004 * H, 0.006 * H)
			rim.mesh = rb
			rim.position = g.position + Vector3(0, 0.013 * H, 0)
			rim.material_override = frame
			_head.add_child(rim)


func _mat(c: Color, rough: float) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	return m


func _mesh(mesh: Mesh, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	return mi


## Gladde buis langs y door ringen (y, straal x, straal z, verschuiving z), met doppen.
static func tube(rings: Array, seg := 12) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_smooth_group(0)
	var verts: Array[Vector3] = []
	for r: Vector4 in rings:
		for i in seg:
			var a := TAU * i / seg
			verts.append(Vector3(cos(a) * r.y, r.x, sin(a) * r.z + r.w))
	var nr := rings.size()
	for k in nr - 1:
		for i in seg:
			var a := k * seg + i
			var b := k * seg + (i + 1) % seg
			var c := (k + 1) * seg + i
			var d := (k + 1) * seg + (i + 1) % seg
			var down: bool = (rings[k + 1] as Vector4).x < (rings[k] as Vector4).x
			if down:
				st.add_vertex(verts[a]); st.add_vertex(verts[c]); st.add_vertex(verts[b])
				st.add_vertex(verts[b]); st.add_vertex(verts[c]); st.add_vertex(verts[d])
			else:
				st.add_vertex(verts[a]); st.add_vertex(verts[b]); st.add_vertex(verts[c])
				st.add_vertex(verts[b]); st.add_vertex(verts[d]); st.add_vertex(verts[c])
	# doppen
	for k: int in [0, nr - 1]:
		var r: Vector4 = rings[k]
		var center := Vector3(0, r.x, r.w)
		for i in seg:
			var a := verts[k * seg + i]
			var b := verts[k * seg + (i + 1) % seg]
			st.add_vertex(center); st.add_vertex(a); st.add_vertex(b)
	st.index()
	st.generate_normals()
	var mesh := st.commit()
	return mesh


## Loopcyclus: speed in m/s. Bij stilstand ademt de figuur en draait het hoofd soms langzaam.
func animate(delta: float, speed: float, giant := false) -> void:
	if _rig != null:
		_rig.animate(delta, speed, hunch, giant)
		return
	if _hips == null:
		return
	var amp := clampf(speed / 1.6, 0.0, 1.4)
	_phase += delta * speed * (2.6 if giant else 3.4)
	for side in 2:
		var p := _phase + (PI if side == 1 else 0.0)
		(_thigh[side] as Node3D).rotation.x = sin(p) * 0.5 * amp
		(_knee[side] as Node3D).rotation.x = maxf(0.0, -sin(p + 0.6)) * 0.85 * amp
		(_shoulder[side] as Node3D).rotation.x = -sin(p) * 0.35 * amp
		(_elbow[side] as Node3D).rotation.x = -0.15 - maxf(0.0, sin(p)) * 0.3 * amp
	_hips.position.y = 0.52 * height + absf(sin(_phase)) * 0.02 * amp - 0.01 * amp
	_idle_t += delta
	var breath := sin(_idle_t * 1.3) * 0.01
	_spine.rotation.x = hunch + breath + 0.06 * amp
	# hoofd: af en toe een trage, scheve kanteling
	if amp < 0.2:
		_look_tilt = lerpf(_look_tilt, sin(_idle_t * 0.37) * 0.35, delta * 0.8)
	else:
		_look_tilt = lerpf(_look_tilt, 0.0, delta * 3.0)
	_head.rotation = Vector3(0.1, sin(_idle_t * 0.21) * 0.4 * (1.0 - minf(1.0, amp)), _look_tilt)
