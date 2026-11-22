class_name MonsterBody
extends Node3D
## Het monster: te lang en uitgemergeld, donkere natte huid, een kromme rug met uitstekende
## ribben en wervels, armen tot op de grond met lange klauwvingers, benen met een knie die
## achteruit buigt, en een schedel met zwak oplichtende ogen en een kaak die veel te ver
## openvalt over rijen tanden. Het beweegt met rukken: even stil, dan ineens verder. Soms
## draait het hoofd rond, soms loopt het op handen en voeten.
## Alles procedureel; geen echt wezen of persoon.
## Zelfde aanroep als Humanoid: configure(look), height, hunch, animate(delta, speed, giant).

var height := 2.7
var hunch := 0.85
var skin := Color(0.085, 0.08, 0.075)
var eye_color := Color(0.95, 0.88, 0.62)
## 0 = rustig zwerven, 1 = jagen: leunt voorover, armen naar voren, kaak open.
var agitated := 0.0
## Schrikmoment: kaak helemaal open, hoofd trilt.
var screaming := false
## Hoe hard het lijf nu beweegt (voor de schokkerige gang); de docent leest dit uit.
var speed_factor := 1.0
## Als dit gezet is, kijkt de kop recht naar dit punt (schrikmoment).
var face_target := Vector3.INF

var _s := 1.0
var _hips: Node3D
var _spine: Node3D
var _neck: Node3D
var _head: Node3D
var _jaw: Node3D
var _thigh := [null, null]
var _shin := [null, null]
var _foot := [null, null]
var _arm := [null, null]
var _fore := [null, null]
var _hand := [null, null]
var _fingers := [[], []]
var _eye_mat: StandardMaterial3D
var _phase := 0.0
var _t := randf() * 10.0
var _twitch_t := 0.0
var _head_target := Vector3.ZERO
var _jaw_pulse := 0.0
var _spin := 0.0
var _spin_left := 0.0
var _crawl := 0.0
var _crawl_target := 0.0
var _crawl_t := 6.0
## Rukken: het lijf staat even stil en springt dan naar de nieuwe houding.
var _hold := 0.0
var _burst := 0.0
var _pose := {}


func configure(def: Dictionary) -> void:
	height = float(def.get("height", height))
	hunch = float(def.get("hunch", hunch))
	if def.has("skin"):
		skin = Color(String(def["skin"]))
	if def.has("eyes"):
		eye_color = Color(String(def["eyes"]))


func _ready() -> void:
	_s = height / 2.3
	var s := _s
	var m_skin := StandardMaterial3D.new()
	m_skin.albedo_color = skin
	m_skin.roughness = 0.22
	m_skin.metallic_specular = 0.7
	m_skin.rim_enabled = true
	m_skin.rim = 0.6
	m_skin.rim_tint = 0.4
	m_skin.clearcoat_enabled = true
	m_skin.clearcoat = 1.0
	m_skin.clearcoat_roughness = 0.08
	var m_bone := StandardMaterial3D.new()
	m_bone.albedo_color = skin.lightened(0.12)
	m_bone.roughness = 0.3
	m_bone.clearcoat_enabled = true
	m_bone.clearcoat = 0.8
	var m_dark := StandardMaterial3D.new()
	m_dark.albedo_color = Color(0.09, 0.0, 0.01)
	m_dark.roughness = 0.1
	m_dark.clearcoat_enabled = true
	m_dark.clearcoat = 1.0
	var m_teeth := StandardMaterial3D.new()
	m_teeth.albedo_color = Color(0.72, 0.68, 0.56)
	m_teeth.roughness = 0.25
	var m_claw := StandardMaterial3D.new()
	m_claw.albedo_color = Color(0.16, 0.14, 0.12)
	m_claw.roughness = 0.15
	m_claw.metallic_specular = 0.9
	_eye_mat = StandardMaterial3D.new()
	_eye_mat.albedo_color = eye_color
	_eye_mat.emission_enabled = true
	_eye_mat.emission = eye_color
	_eye_mat.emission_energy_multiplier = 2.2
	_eye_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED

	_hips = Node3D.new()
	_hips.position.y = 1.12 * s
	add_child(_hips)
	_hips.add_child(_mesh(tube([Vector4(-0.08 * s, 0.1 * s, 0.07 * s, 0), Vector4(0.0, 0.13 * s, 0.08 * s, 0), Vector4(0.07 * s, 0.09 * s, 0.065 * s, 0)]), m_skin))
	_hips.add_child(_ball(Vector3(0, 0.02 * s, 0.08 * s), 0.05 * s, m_bone))

	# benen: dij naar voren, scheen naar achteren (knie buigt verkeerd om), lange middenvoet
	for side in 2:
		var sx := -1.0 if side == 0 else 1.0
		var thigh := Node3D.new()
		thigh.position = Vector3(sx * 0.12 * s, -0.02 * s, 0)
		_hips.add_child(thigh)
		thigh.add_child(_mesh(tube([Vector4(0, 0.06 * s, 0.055 * s, 0), Vector4(-0.2 * s, 0.045 * s, 0.045 * s, 0), Vector4(-0.52 * s, 0.026 * s, 0.03 * s, 0)]), m_skin))
		thigh.add_child(_ball(Vector3(0, -0.52 * s, 0.01 * s), 0.042 * s, m_bone))
		var shin := Node3D.new()
		shin.position.y = -0.52 * s
		thigh.add_child(shin)
		shin.add_child(_mesh(tube([Vector4(0, 0.03 * s, 0.032 * s, 0), Vector4(-0.3 * s, 0.018 * s, 0.022 * s, 0.01 * s), Vector4(-0.55 * s, 0.015 * s, 0.017 * s, 0)]), m_skin))
		var foot := Node3D.new()
		foot.position.y = -0.55 * s
		shin.add_child(foot)
		foot.add_child(_ball(Vector3.ZERO, 0.028 * s, m_bone))
		foot.add_child(_mesh(tube([Vector4(0, 0.02 * s, 0.02 * s, 0), Vector4(-0.3 * s, 0.014 * s, 0.026 * s, 0)]), m_skin))
		for k in 3:
			var toe := Node3D.new()
			toe.position = Vector3((k - 1) * 0.025 * s, -0.3 * s, 0)
			toe.rotation = Vector3(1.35, 0, (k - 1) * 0.3)
			foot.add_child(toe)
			toe.add_child(_mesh(tube([Vector4(0, 0.011 * s, 0.011 * s, 0), Vector4(-0.1 * s, 0.007 * s, 0.007 * s, 0)], 6), m_skin))
			toe.add_child(_claw(Vector3(0, -0.1 * s, 0), 0.007 * s, 0.09 * s, m_claw))
		_thigh[side] = thigh
		_shin[side] = shin
		_foot[side] = foot

	# romp: smalle taille, uitstekende ribben, wervels als stekels op de rug
	_spine = Node3D.new()
	_spine.position.y = 0.06 * s
	_hips.add_child(_spine)
	_spine.add_child(_mesh(tube([
		Vector4(0.0, 0.1 * s, 0.07 * s, 0), Vector4(0.2 * s, 0.06 * s, 0.045 * s, 0),
		Vector4(0.42 * s, 0.13 * s, 0.1 * s, 0.01 * s), Vector4(0.65 * s, 0.16 * s, 0.1 * s, 0.01 * s),
		Vector4(0.84 * s, 0.18 * s, 0.075 * s, 0.02 * s), Vector4(0.92 * s, 0.06 * s, 0.05 * s, 0.01 * s)]), m_skin))
	for k in 8:
		var rib := MeshInstance3D.new()
		var tm := TorusMesh.new()
		var r := (0.12 + 0.035 * sin(float(k) / 7.0 * PI)) * s
		tm.inner_radius = r
		tm.outer_radius = r + 0.016 * s
		tm.rings = 16
		tm.ring_segments = 6
		rib.mesh = tm
		rib.material_override = m_bone
		rib.position = Vector3(0, (0.36 + k * 0.06) * s, 0.012 * s)
		rib.scale = Vector3(1.0, 1.0, 0.72)
		rib.rotation.x = 0.3
		_spine.add_child(rib)
	for k in 11:
		var spike := _claw(Vector3(0, (0.02 + k * 0.085) * s, 0.08 * s), 0.016 * s, (0.05 + 0.03 * sin(k * 0.9)) * s, m_bone)
		spike.rotation.x = -(PI * 0.5 + 0.4)
		_spine.add_child(spike)

	# armen: hangen tot op de grond, vijf lange vingers met klauwen
	for side in 2:
		var sx := -1.0 if side == 0 else 1.0
		var arm := Node3D.new()
		arm.position = Vector3(sx * 0.21 * s, 0.82 * s, 0)
		_spine.add_child(arm)
		arm.add_child(_ball(Vector3.ZERO, 0.055 * s, m_bone))
		arm.add_child(_mesh(tube([Vector4(0, 0.042 * s, 0.042 * s, 0), Vector4(-0.3 * s, 0.026 * s, 0.028 * s, 0), Vector4(-0.7 * s, 0.02 * s, 0.022 * s, 0)]), m_skin))
		var fore := Node3D.new()
		fore.position.y = -0.7 * s
		arm.add_child(fore)
		fore.add_child(_ball(Vector3.ZERO, 0.03 * s, m_bone))
		fore.add_child(_mesh(tube([Vector4(0, 0.022 * s, 0.022 * s, 0), Vector4(-0.4 * s, 0.016 * s, 0.018 * s, 0), Vector4(-0.72 * s, 0.013 * s, 0.015 * s, 0)]), m_skin))
		var hand := Node3D.new()
		hand.position.y = -0.72 * s
		fore.add_child(hand)
		hand.add_child(_mesh(tube([Vector4(0, 0.018 * s, 0.032 * s, 0), Vector4(-0.09 * s, 0.014 * s, 0.045 * s, 0)], 8), m_skin))
		var fingers: Array = []
		for k in 5:
			var f := Node3D.new()
			f.position = Vector3(0, -0.09 * s, (k - 2.0) * 0.02 * s)
			f.rotation.z = sx * (k - 2.0) * 0.07
			hand.add_child(f)
			var len1 := (0.2 + 0.03 * (2.0 - absf(k - 2.0))) * s
			f.add_child(_mesh(tube([Vector4(0, 0.008 * s, 0.008 * s, 0), Vector4(-len1, 0.006 * s, 0.006 * s, 0)], 6), m_skin))
			f.add_child(_ball(Vector3(0, -len1, 0), 0.008 * s, m_bone))
			var tip := Node3D.new()
			tip.position.y = -len1
			f.add_child(tip)
			tip.add_child(_mesh(tube([Vector4(0, 0.006 * s, 0.006 * s, 0), Vector4(-0.13 * s, 0.004 * s, 0.004 * s, 0)], 6), m_skin))
			tip.add_child(_claw(Vector3(0, -0.13 * s, 0), 0.006 * s, 0.11 * s, m_claw))
			fingers.append(f)
		_arm[side] = arm
		_fore[side] = fore
		_hand[side] = hand
		_fingers[side] = fingers

	# nek en schedel
	_neck = Node3D.new()
	_neck.position.y = 0.9 * s
	_spine.add_child(_neck)
	_neck.add_child(_mesh(tube([Vector4(0, 0.042 * s, 0.042 * s, 0), Vector4(0.42 * s, 0.032 * s, 0.035 * s, 0)], 10), m_skin))
	for k in 5:
		_neck.add_child(_ball(Vector3(0, (0.04 + k * 0.085) * s, 0.035 * s), 0.018 * s, m_bone))
	_head = Node3D.new()
	_head.position.y = 0.42 * s
	_head.scale = Vector3.ONE * 1.1
	_neck.add_child(_head)
	# schedel ligt langs -z (naar voren): smal, lang, met een bult achteraan
	var skull := Node3D.new()
	skull.rotation.x = -PI * 0.5
	_head.add_child(skull)
	skull.add_child(_mesh(tube([
		Vector4(-0.09 * s, 0.05 * s, 0.06 * s, 0.03 * s), Vector4(-0.02 * s, 0.09 * s, 0.1 * s, 0.03 * s),
		Vector4(0.06 * s, 0.1 * s, 0.1 * s, 0.01 * s), Vector4(0.15 * s, 0.08 * s, 0.075 * s, 0.0),
		Vector4(0.25 * s, 0.05 * s, 0.045 * s, -0.01 * s), Vector4(0.3 * s, 0.025 * s, 0.025 * s, -0.02 * s)]), m_skin))
	# vier ogen die zwak oplichten, scheef en ongelijk
	var eyes := [Vector3(-0.05, 0.05, -0.15), Vector3(0.05, 0.05, -0.15), Vector3(-0.07, 0.03, -0.1), Vector3(0.065, 0.025, -0.095)]
	for k in eyes.size():
		var e: Vector3 = eyes[k] * s
		_head.add_child(_ball(e, (0.016 if k < 2 else 0.01) * s, _eye_mat))
	# bek: zwart-rood binnenin, kaak die veel te ver open kan
	_head.add_child(_mesh_at(_box_mesh(Vector3(0.1, 0.04, 0.24) * s), m_dark, Vector3(0, -0.04 * s, -0.12 * s)))
	_jaw = Node3D.new()
	_jaw.position = Vector3(0, -0.035 * s, 0.03 * s)
	_head.add_child(_jaw)
	var jaw_mesh := Node3D.new()
	jaw_mesh.rotation.x = -PI * 0.5
	_jaw.add_child(jaw_mesh)
	jaw_mesh.add_child(_mesh(tube([Vector4(0.0, 0.065 * s, 0.03 * s, -0.02 * s), Vector4(0.2 * s, 0.05 * s, 0.024 * s, -0.025 * s), Vector4(0.32 * s, 0.02 * s, 0.014 * s, -0.025 * s)]), m_skin))
	_jaw.add_child(_mesh_at(_box_mesh(Vector3(0.09, 0.02, 0.26) * s), m_dark, Vector3(0, 0.0, -0.14 * s)))
	# te veel tanden: twee rijen boven en onder
	for row in 2:
		for k in 13:
			var u := float(k) / 12.0
			var z := -(0.04 + u * 0.24) * s - row * 0.012 * s
			var w := (0.05 - u * 0.032) * s - row * 0.012 * s
			for side in 2:
				var sx := -1.0 if side == 0 else 1.0
				var upper := _claw(Vector3(sx * w, -0.045 * s, z), (0.006 - row * 0.002) * s, (0.05 + 0.02 * sin(k * 2.3)) * s, m_teeth)
				upper.rotation = Vector3(0, 0, sx * 0.15)
				_head.add_child(upper)
				var lower := _claw(Vector3(sx * w * 0.92, 0.005 * s, z), (0.005 - row * 0.0015) * s, (0.04 + 0.02 * cos(k * 1.7)) * s, m_teeth)
				lower.rotation = Vector3(PI, 0, -sx * 0.15)
				_jaw.add_child(lower)
	_head_target = Vector3.ZERO


## Loopcyclus, rukken en schokken. speed in m/s. agitated (0..1) maakt het wezen jachtiger.
func animate(delta: float, speed: float, _giant := false) -> void:
	_t += delta
	# schokkerig: korte uitbarstingen van beweging met stiltes ertussen
	_burst -= delta
	if _burst <= 0.0:
		if speed_factor > 0.5:
			speed_factor = 0.05
			_burst = randf_range(0.12, 0.45) * (0.6 if agitated > 0.5 else 1.0)
			_hold = _burst
		else:
			# gemiddeld iets onder 1, zodat de jacht trager blijft dan sprinten
			speed_factor = randf_range(1.1, 1.3) if agitated > 0.5 else randf_range(1.25, 1.45)
			_burst = randf_range(0.35, 0.95)
	_hold = maxf(0.0, _hold - delta)
	var amp := clampf(speed / 1.4, 0.0, 1.7)
	_phase += delta * speed * 2.0
	var ag := 1.0 if screaming else agitated

	# soms op handen en voeten, vaker als het jaagt
	_crawl_t -= delta
	if _crawl_t <= 0.0:
		_crawl_t = randf_range(4.0, 10.0)
		_crawl_target = 1.0 if randf() < (0.45 if agitated > 0.5 else 0.2) else 0.0
	if screaming:
		_crawl_target = 0.0
	_crawl = move_toward(_crawl, _crawl_target, delta * 1.6)
	var cr := _crawl

	var pose := {}
	for side in 2:
		var p := _phase + (PI if side == 1 else 0.0)
		var sx := -1.0 if side == 0 else 1.0
		pose["thigh%d" % side] = 0.6 + sin(p) * 0.42 * amp + ag * 0.15 + cr * 0.5
		pose["shin%d" % side] = -1.35 - maxf(0.0, sin(p + 1.3)) * 0.55 * amp - cr * 0.4
		pose["foot%d" % side] = 0.78 + maxf(0.0, -sin(p + 0.4)) * 0.4 * amp
		# armen: slap slingerend, grijpend bij de jacht, of als voorpoten op de grond
		var walk_arm := hunch * 0.85 - sin(p) * 0.28 * amp + ag * (0.9 + 0.15 * sin(_t * 9.0 + side))
		var crawl_arm := 0.55 + sin(p + PI) * 0.5 * amp
		pose["arm%d" % side] = lerpf(walk_arm, crawl_arm, cr)
		pose["armz%d" % side] = sx * (0.1 + 0.05 * sin(_t * 0.7 + side) + cr * 0.15 + (0.5 if screaming else 0.0))
		pose["fore%d" % side] = lerpf(0.2 + ag * 0.35, 0.9 + maxf(0.0, sin(p)) * 0.4 * amp, cr) + (0.8 if screaming else 0.0)
	pose["hips_y"] = 1.12 * _s - 0.06 * _s * ag - 0.38 * _s * cr + absf(sin(_phase)) * 0.05 * amp
	pose["spine_x"] = -(hunch + 0.18 * ag + 0.55 * cr + sin(_t * 1.1) * 0.03) + (0.6 if screaming else 0.0)
	pose["spine_z"] = sin(_phase * 0.5) * 0.07 * amp + sin(_t * 0.5) * 0.04
	pose["neck_x"] = -0.35 + 0.25 * ag + 0.7 * cr

	# met rukken: tijdens een stilte blijft de vorige houding staan
	if _hold > 0.0 and not _pose.is_empty() and not screaming:
		pose = _pose
	else:
		_pose = pose
	for side in 2:
		(_thigh[side] as Node3D).rotation.x = pose["thigh%d" % side]
		(_shin[side] as Node3D).rotation.x = pose["shin%d" % side]
		(_foot[side] as Node3D).rotation.x = pose["foot%d" % side]
		(_arm[side] as Node3D).rotation.x = pose["arm%d" % side]
		(_arm[side] as Node3D).rotation.z = pose["armz%d" % side]
		(_fore[side] as Node3D).rotation.x = pose["fore%d" % side]
		var fingers: Array = _fingers[side]
		for k in fingers.size():
			var f := fingers[k] as Node3D
			f.rotation.x = 0.35 + 0.3 * sin(_t * (3.0 + k) + k * 1.7) * (0.4 + ag) - ag * 0.25 - (0.5 if screaming else 0.0)
	_hips.position.y = pose["hips_y"]
	_spine.rotation.x = pose["spine_x"]
	_spine.rotation.z = pose["spine_z"]
	_neck.rotation.x = pose["neck_x"]

	# hoofd: lange stiltes en dan een plotselinge schok; soms draait het helemaal rond
	_twitch_t -= delta
	if _twitch_t <= 0.0:
		_twitch_t = randf_range(0.2, 0.8) if ag > 0.5 else randf_range(0.7, 2.8)
		_head_target = Vector3(randf_range(-0.35, 0.45), randf_range(-0.8, 0.8) * (1.0 - ag * 0.5), randf_range(-0.9, 0.9))
		if randf() < 0.3:
			_jaw_pulse = 1.0
		if randf() < 0.12 and _spin_left == 0.0:
			_spin_left = TAU * (1.0 if randf() < 0.5 else -1.0)
	if _spin_left != 0.0:
		var step := signf(_spin_left) * minf(absf(_spin_left), delta * 9.0)
		_spin += step
		_spin_left -= step
		if absf(_spin_left) < 0.001:
			_spin_left = 0.0
			_spin = 0.0
	var base := Vector3(0.9 - 0.1 * ag - 0.6 * _crawl, 0.0, _spin)
	var want := base + _head_target
	if screaming:
		want = Vector3(0.95 + randf_range(-0.06, 0.06), randf_range(-0.08, 0.08), randf_range(-0.12, 0.12))
	_head.rotation = _head.rotation.lerp(want, clampf(delta * 26.0, 0.0, 1.0))
	if face_target != Vector3.INF:
		var dir := face_target - _head.global_position
		if dir.length() > 0.01:
			var b := Basis.looking_at(dir.normalized(), Vector3.UP)
			# snuit omhoog, zodat de wijd open bek recht naar de camera gaapt
			b = b.rotated(b.x, 0.8 + randf_range(-0.05, 0.05)).rotated(b.z, randf_range(-0.1, 0.1))
			_head.global_basis = b.scaled(_head.scale)
	_jaw_pulse = maxf(0.0, _jaw_pulse - delta * 1.2)
	var jaw := 0.08 + ag * 0.6 + _jaw_pulse * 0.9 + 0.08 * sin(_t * 13.0) * ag
	if screaming:
		jaw = 1.65 + 0.08 * sin(_t * 40.0)
	_jaw.rotation.x = -jaw
	# ogen: zwak, en flakkerend als het jaagt
	_eye_mat.emission_energy_multiplier = 1.6 + ag * 1.6 + (0.8 * sin(_t * 23.0) if ag > 0.5 else 0.0)


## Kaak wijd open (bij een grom of gil).
func open_jaw(amount := 1.0) -> void:
	_jaw_pulse = maxf(_jaw_pulse, amount * 1.5)


## Plek van het hoofd in de wereld (voor het schrikmoment en het eten).
func head_position() -> Vector3:
	return _head.global_position if _head != null else global_position + Vector3.UP * 2.0


## Midden van de open bek (tussen bovenkaak en onderkaak), voor het schrikmoment.
func mouth_position() -> Vector3:
	if _head == null or _jaw == null:
		return head_position()
	var upper := _head.global_transform * Vector3(0, -0.04 * _s, -0.16 * _s)
	var lower := _jaw.global_transform * Vector3(0, 0.0, -0.16 * _s)
	return (upper + lower) * 0.5


func hand_position() -> Vector3:
	return (_hand[1] as Node3D).global_position if _hand[1] != null else global_position + Vector3.UP


# ---------------------------------------------------------------- vormen

func _mesh(mesh: Mesh, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	return mi


func _mesh_at(mesh: Mesh, mat: Material, pos: Vector3) -> MeshInstance3D:
	var mi := _mesh(mesh, mat)
	mi.position = pos
	return mi


func _box_mesh(size: Vector3) -> BoxMesh:
	var bm := BoxMesh.new()
	bm.size = size
	return bm


func _ball(pos: Vector3, r: float, mat: Material) -> MeshInstance3D:
	var sm := SphereMesh.new()
	sm.radius = r
	sm.height = r * 2.0
	sm.radial_segments = 8
	sm.rings = 5
	return _mesh_at(sm, mat, pos)


## Spits kegeltje (klauw, tand, stekel): de basis zit op pos, de punt wijst langs -y.
func _claw(pos: Vector3, r: float, h: float, mat: Material) -> Node3D:
	var holder := Node3D.new()
	holder.position = pos
	var cm := CylinderMesh.new()
	cm.top_radius = r
	cm.bottom_radius = 0.0
	cm.height = h
	cm.radial_segments = 5
	cm.rings = 1
	var mi := MeshInstance3D.new()
	mi.mesh = cm
	mi.material_override = mat
	mi.position.y = -h * 0.5
	holder.add_child(mi)
	return holder


## Gladde buis langs y door ringen (y, straal x, straal z, verschuiving z), met doppen.
static func tube(rings: Array, seg := 10) -> ArrayMesh:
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
	for k: int in [0, nr - 1]:
		var r: Vector4 = rings[k]
		var center := Vector3(0, r.x, r.w)
		var flip := (k == 0) != ((rings[nr - 1] as Vector4).x < (rings[0] as Vector4).x)
		for i in seg:
			var a := verts[k * seg + i]
			var b := verts[k * seg + (i + 1) % seg]
			if flip:
				st.add_vertex(center); st.add_vertex(b); st.add_vertex(a)
			else:
				st.add_vertex(center); st.add_vertex(a); st.add_vertex(b)
	st.index()
	st.generate_normals()
	return st.commit()
