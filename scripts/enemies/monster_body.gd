class_name MonsterBody
extends Node3D
## De Nablijver: een leerling die nooit naar huis mocht. Ingevouwen staat er een kind in een
## ouderwets schooluniform, met nat haar voor het gezicht. Opengevouwen (unfold 1) worden vingers,
## armen, rug, nek en benen veel te lang; hoofd en kleren blijven kindermaat.
## Het lichaam komt uit tools/maak_nablijver.py (een net met botten, geen echt kind of persoon als
## voorbeeld). Elk bot heeft een korte en een lange plek (data/nablijver.json); de huid rekt mee.
## Zelfde aanroep als Humanoid: configure(look), height, hunch, animate(delta, speed, giant).
## Dezelfde houdingen staan in web/src/game/enemies/monster_body.ts; pas ze samen aan.

## Er schiet een gewricht door bij het openvouwen (voor het geluid). part 0..4: vingers, armen,
## rug, nek, benen.
signal cracked(part: int)

const MODEL := "res://assets/models/nablijver/nablijver.glb"
const BONES := "res://data/nablijver.json"
## Openvouwen gaat van de vingers naar de benen: [begin, eind] op de schaal van unfold.
const STAGES := [[0.0, 0.40], [0.12, 0.58], [0.34, 0.76], [0.52, 0.88], [0.62, 1.0]]
const POPS := 3

var height := 2.7
var hunch := 0.85
## 0 = rustig zwerven, 1 = jagen: leunt voorover, armen naar voren, mond open.
var agitated := 0.0
## Schrikmoment: mond helemaal open, hoofd trilt.
var screaming := false
## Hoe hard het lijf nu beweegt (voor de schokkerige gang); de docent leest dit uit.
var speed_factor := 1.0
## Als dit gezet is, kijkt het gezicht recht naar dit punt (schrikmoment, kast).
var face_target := Vector3.INF
## 0 = kind, 1 = helemaal opengevouwen. animate() schuift hier in unfold_time seconden naartoe.
var unfold := 1.0
var unfold_target := 1.0
var unfold_time := 2.6
## Staat met het gezicht in de armen tegen de muur, zoals bij verstoppertje.
var counting := false
## Een hand om de rand van een kastdeur (0..1).
var reach := 0.0

var _s := 1.0
var _skel: Skeleton3D
var _b := {}
var _short: Array[Vector3] = []
var _long: Array[Vector3] = []
var _stage_of: PackedInt32Array = []
var _pops := [0, 0, 0, 0, 0]
var _phase := 0.0
var _t := randf() * 10.0
var _twitch_t := 0.0
var _head_target := Vector3.ZERO
var _head_rot := Vector3.ZERO
var _jaw_pulse := 0.0
var _snap := 0.0
var _crawl := 0.0
var _crawl_target := 0.0
var _crawl_t := 6.0
var _count := 0.0
## Rukken: het lijf staat even stil en springt dan naar de nieuwe houding.
var _hold := 0.0
var _burst := 0.0
var _pose := {}
var _hair := Vector3.ZERO      # voor/achter, opzij, uit elkaar


func configure(def: Dictionary) -> void:
	height = float(def.get("height", height))
	hunch = float(def.get("hunch", hunch))


func _ready() -> void:
	_s = height / 2.7
	scale = Vector3.ONE * _s
	var inst := (load(MODEL) as PackedScene).instantiate() as Node3D
	add_child(inst)
	_skel = inst.find_children("*", "Skeleton3D", true, false)[0] as Skeleton3D
	for i in _skel.get_bone_count():
		_b[_skel.get_bone_name(i)] = i
	_short.resize(_skel.get_bone_count())
	_long.resize(_skel.get_bone_count())
	_stage_of.resize(_skel.get_bone_count())
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(BONES))
	for d: Dictionary in data["bones"]:
		var i: int = _b[d["name"]]
		_short[i] = Vector3(d["kort"][0], d["kort"][1], d["kort"][2])
		_long[i] = Vector3(d["lang"][0], d["lang"][1], d["lang"][2])
		_stage_of[i] = _stage_for(String(d["name"]))
	for mi: MeshInstance3D in inst.find_children("*", "MeshInstance3D", true, false):
		for k in mi.mesh.get_surface_count():
			mi.set_surface_override_material(k, _material(mi.mesh.surface_get_material(k).resource_name))
		# het lijf wordt veel groter dan het net in rust
		mi.custom_aabb = AABB(Vector3(-2.2, -0.5, -2.2), Vector3(4.4, 4.0, 4.4))


static func _stage_for(bone: String) -> int:
	if bone.length() > 2 and bone[0] == "f" and bone[1].is_valid_int():
		return 0
	if bone.begins_with("arm") or bone.begins_with("fore") or bone.begins_with("hand"):
		return 1
	if bone == "belly" or bone == "chest":
		return 2
	if bone == "neck" or bone == "head":
		return 3
	return 4


static func _material(part: String) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.vertex_color_use_as_albedo = true
	match part:
		"huid":
			# wasachtig en klam
			m.roughness = 0.48
			m.metallic_specular = 0.5
			m.clearcoat_enabled = true
			m.clearcoat = 0.35
			m.clearcoat_roughness = 0.28
		"haar":
			m.roughness = 0.5
			m.metallic_specular = 0.35
			m.cull_mode = BaseMaterial3D.CULL_DISABLED
		"nat":
			# ogen, tanden en schoenen: geen eigen licht, alleen een doffe weerkaatsing van je lamp
			m.roughness = 0.14
			m.metallic_specular = 0.6
		_:
			m.roughness = 0.95
			m.metallic_specular = 0.2
	return m


## Hoe ver dit deel open is: in schokken, met elke schok een knak.
func _stage(k: int) -> float:
	var a: float = STAGES[k][0]
	var x := clampf((unfold - a) / (float(STAGES[k][1]) - a), 0.0, 1.0) * POPS
	var n := floorf(x)
	if n >= POPS:
		return 1.0
	var f := smoothstep(0.0, 0.42, x - n)
	return (n + f * (1.0 + 0.16 * sin(f * PI))) / POPS


## Loopcyclus, rukken en schokken. speed in m/s. agitated (0..1) maakt het wezen jachtiger.
func animate(delta: float, speed: float, _giant := false) -> void:
	if _skel == null:
		return
	_t += delta
	if not is_equal_approx(unfold, unfold_target):
		unfold = move_toward(unfold, unfold_target, delta / maxf(0.05, unfold_time))
		for k in 5:
			var a: float = STAGES[k][0]
			var n := int(clampf((unfold - a) / (float(STAGES[k][1]) - a), 0.0, 1.0) * POPS)
			if n != _pops[k]:
				_pops[k] = n
				_snap = 1.0
				cracked.emit(k)
	var u := unfold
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
	_snap = maxf(0.0, _snap - delta * 5.0)
	var amp := clampf(speed / 1.6, 0.0, 1.25)
	_phase += delta * speed * lerpf(6.0, 3.1, u)
	var ag := (1.0 if screaming else agitated) * u

	# soms op handen en voeten, vaker als het jaagt
	_crawl_t -= delta
	if _crawl_t <= 0.0:
		_crawl_t = randf_range(4.0, 10.0)
		_crawl_target = 1.0 if randf() < (0.45 if agitated > 0.5 else 0.12) else 0.0
	if screaming or u < 0.99 or reach > 0.0 or speed < 0.1:
		_crawl_target = 0.0
	_crawl = move_toward(_crawl, _crawl_target, delta * 1.6)
	_count = move_toward(_count, 1.0 if counting and u < 0.3 else 0.0, delta * 2.2)
	var cr := smoothstep(0.0, 1.0, _crawl)

	var pose := {}
	var breath := sin(_t * (1.1 + ag * 2.4))
	var lean := lerpf(0.10, hunch + 0.12 * ag, u) + 0.55 * cr + breath * 0.02
	if screaming:
		lean = hunch * 0.55
	pose["belly"] = Vector3(-lean * 0.42, sin(_phase) * 0.10 * amp, sin(_phase * 0.5) * 0.04 * amp * u + sin(_t * 0.5) * 0.03 * u)
	pose["chest"] = Vector3(-lean * 0.58, -sin(_phase) * 0.14 * amp, sin(_t * 0.37) * 0.05 * u)
	var neck_x := lerpf(-0.12, -0.42 + 0.12 * ag, u) + 0.35 * cr
	pose["neck"] = Vector3(neck_x, 0.0, sin(_t * 0.63) * 0.07 * u)
	pose["lean"] = lean - neck_x
	var drop := 0.0
	for side in 2:
		var p := _phase + (PI if side == 1 else 0.0)
		var sx := -1.0 if side == 0 else 1.0
		var n := "lr"[side]
		var bend := lerpf(0.02, 0.34 + 0.12 * ag, u) + cr * 0.95
		var thigh := bend + sin(p) * lerpf(0.42, 0.44, u) * amp
		var shin := -bend * lerpf(1.6, 1.75, u) - maxf(0.0, cos(p)) * 0.75 * amp - cr * 0.25
		pose["thigh_" + n] = Vector3(thigh, 0.0, sx * (0.03 + 0.05 * u + cr * 0.28))
		pose["shin_" + n] = Vector3(shin, 0.0, 0.0)
		pose["foot_" + n] = Vector3(-(thigh + shin) - maxf(0.0, -sin(p)) * 0.35 * amp, 0.0, 0.0)
		var l1 := lerpf(-_short[_b["shin_" + n]].y, -_long[_b["shin_" + n]].y, _stage(4))
		var l2 := lerpf(-_short[_b["foot_" + n]].y, -_long[_b["foot_" + n]].y, _stage(4))
		drop = maxf(drop, l1 * cos(thigh) + l2 * cos(thigh + shin))
		# armen: slap langs het lijf, grijpend bij de jacht, of als voorpoten op de grond
		var hang := -sx * 0.36
		var a := Vector3(lean - sin(p) * lerpf(0.35, 0.22, u) * amp, 0.0, hang + sx * 0.05 * sin(_t * 0.7 + side))
		var f := Vector3(lerpf(0.10, 0.22, u) + maxf(0.0, -sin(p)) * 0.2 * amp, 0.0, 0.0)
		var grab := ag * (0.75 + 0.12 * sin(_t * 7.0 + side * 2.0))
		a += Vector3(grab, 0.0, sx * 0.10 * ag)
		f.x += ag * 0.55
		var h := Vector3(-0.15 - 0.35 * ag, 0.0, 0.0)
		if u < 1.0 and u > 0.0:
			# de armen zijn eerder lang dan de benen: de ellebogen steken naar achteren uit, zodat de
			# handen niet door de vloer gaan
			var al := lerpf(_short[_b["fore_" + n]].length() + _short[_b["hand_" + n]].length(), 1.36, _stage(1)) + lerpf(0.13, 0.32, _stage(0))
			var fold := acos(clampf((_shoulder_height(lean) - 0.06) / al, 0.25, 1.0))
			a.x -= fold
			f.x += fold * 2.0
		if cr > 0.0:
			# voorpoten: de elleboog buigt zo ver dat de hand op de vloer komt
			var sh := _shoulder_height(lean)
			var sw := sin(p + PI) * 0.42 * amp
			var need := clampf(sh / maxf(0.5, cos(sw)), 0.5, 1.40)
			var half := acos(clampf(need / 1.42, -1.0, 1.0))
			a = a.lerp(Vector3(lean + sw - half, 0.0, hang + sx * 0.34), cr)
			f = f.lerp(Vector3(half * 2.0, 0.0, -sx * 0.30), cr)
			h = h.lerp(Vector3(1.1 - half, 0.0, 0.0), cr)
		if _count > 0.0:
			# verstoppertje: onderarmen voor de ogen, voorhoofd ertegen
			var c := smoothstep(0.0, 1.0, _count)
			a = a.lerp(Vector3(1.95 + lean, 0.0, -sx * 0.52), c)
			f = f.lerp(Vector3(1.15, 0.0, -sx * 1.05), c)
			h = h.lerp(Vector3(0.0, 0.0, -sx * 0.2), c)
		if screaming:
			# handen aan weerszijden van je hoofd
			a = Vector3(1.55 + lean + 0.05 * sin(_t * 31.0 + side), 0.0, sx * 0.55)
			f = Vector3(0.50, 0.0, -sx * 0.55)
			h = Vector3(0.35, 0.0, -sx * 0.4)
		if reach > 0.0 and side == 1:
			a = a.lerp(Vector3(1.25 + lean, 0.0, sx * 0.05), reach)
			f = f.lerp(Vector3(0.35, 0.0, -sx * 0.15), reach)
			h = h.lerp(Vector3(-0.2, 0.0, 0.0), reach)
		pose["arm_" + n] = a
		pose["fore_" + n] = f
		pose["hand_" + n] = h
	pose["hips_y"] = drop + 0.09 + absf(sin(_phase)) * 0.012 * amp

	# met rukken: tijdens een stilte blijft de vorige houding staan
	if _hold > 0.0 and not _pose.is_empty() and not screaming and u > 0.99 and speed > 0.05:
		pose = _pose
	else:
		_pose = pose

	for name: String in _b:
		var i: int = _b[name]
		var k := _stage(_stage_of[i])
		var pos := _short[i].lerp(_long[i], k)
		if name == "hips":
			pos = Vector3(0.0, pose["hips_y"], 0.0)
		_skel.set_bone_pose_position(i, pos)
		if pose.has(name):
			_rot(name, pose[name])
	for side in 2:
		var n := "lr"[side]
		var sx := -1.0 if side == 0 else 1.0
		for k in 5:
			var wob := sin(_t * (1.7 + k * 0.6) + k * 1.7 + side) * (0.05 + 0.16 * ag) * u
			var curl := lerpf(0.16, 0.30 - 0.22 * ag, u) + wob - (0.18 if screaming else 0.0)
			if reach > 0.0 and side == 1:
				curl = lerpf(curl, 0.75, reach)
			if k == 0:
				curl *= 0.4
			# de vingers krommen naar de handpalm (naar het lijf toe): om de z-as
			_rot("f%da_%s" % [k, n], Vector3(0.0, 0.0, -sx * curl))
			_rot("f%db_%s" % [k, n], Vector3(0.0, 0.0, -sx * curl * 1.35))
	_animate_head(delta, ag, u, pose)


## Hoogte van de schouders boven de vloer bij deze buiging.
func _shoulder_height(lean: float) -> float:
	var y: float = _skel.get_bone_pose_position(_b["hips"]).y
	var k := _stage(2)
	return y + lerpf(0.08, 0.20, k) + lerpf(0.14, 0.40, k) * cos(lean * 0.42) + 0.14 * cos(lean)


func _animate_head(delta: float, ag: float, u: float, pose: Dictionary) -> void:
	# lange stiltes en dan een plotselinge schok; als kind staat het hoofd stil
	_twitch_t -= delta
	if _twitch_t <= 0.0:
		_twitch_t = randf_range(0.25, 0.9) if ag > 0.5 else randf_range(1.2, 4.0)
		_head_target = Vector3(randf_range(-0.2, 0.25), randf_range(-0.7, 0.7) * (1.0 - ag * 0.7), randf_range(-0.75, 0.75)) * u
		if randf() < 0.18 * u:
			_jaw_pulse = 0.5
	var want: Vector3 = Vector3(float(pose["lean"]) * 0.92 - 0.10, 0.0, 0.0) + _head_target
	if u < 0.99:
		# bij het openvouwen schokt het hoofd mee; als kind hangt het iets voorover
		want = Vector3(lerpf(-0.22, float(pose["lean"]) * 0.92 - 0.1, u), sin(u * PI) * 0.5, sin(u * PI) * 0.8)
		want += Vector3(0.12, 0.0, 0.35) * _snap * sin(_t * 60.0)
	want = want.lerp(Vector3(-0.30, 0.0, 0.0), _count)
	_head_rot = _head_rot.lerp(want, clampf(delta * (24.0 if u > 0.5 else 9.0), 0.0, 1.0))
	_rot("head", _head_rot)
	if face_target != Vector3.INF:
		var hp := head_position()
		var dir := face_target - hp
		if dir.length() > 0.01:
			var b := Basis.looking_at(dir.normalized(), Vector3.UP)
			if screaming:
				b = b.rotated(b.x, randf_range(-0.04, 0.04)).rotated(b.z, 0.12 * sin(_t * 9.0) + randf_range(-0.07, 0.07))
			else:
				b = b.rotated(b.z, 0.35)
			var parent := (_skel.global_transform * _skel.get_bone_global_pose(_b["neck"])).basis.orthonormalized()
			_skel.set_bone_pose_rotation(_b["head"], (parent.inverse() * b).get_rotation_quaternion())

	_jaw_pulse = maxf(0.0, _jaw_pulse - delta * 1.2)
	var jaw := (0.05 + ag * 0.42 + 0.05 * sin(_t * 13.0) * ag) * u + _jaw_pulse * 0.7
	if screaming:
		jaw = 1.12 + 0.07 * sin(_t * 40.0)
	jaw = clampf(jaw, 0.0, 1.2)
	_rot("jaw", Vector3(-jaw, 0.0, 0.0))
	# voorbij een gewone mond zakt de hele kaak uit het gezicht
	_skel.set_bone_pose_position(_b["jaw"], _short[_b["jaw"]] + Vector3(0.0, -0.045 * jaw * jaw, 0.006 * jaw))

	# nat haar: hangt recht naar beneden, ook als het hoofd voorover hangt, en sleept na
	var hb := (_skel.global_transform * _skel.get_bone_global_pose(_b["head"])).basis.orthonormalized()
	var g := hb.inverse() * Vector3.DOWN
	var hang := Vector3(clampf(atan2(-g.z, -g.y), -0.04, 1.25), clampf(atan2(g.x, -g.y), -0.7, 0.7), 0.0)
	hang.z = 0.36 if screaming else 0.10 * u + 0.22 * ag
	_hair = _hair.lerp(hang, clampf(delta * 7.0, 0.0, 1.0))
	_rot("hair_l", Vector3(_hair.x, 0.0, _hair.y - _hair.z))
	_rot("hair_r", Vector3(_hair.x, 0.0, _hair.y + _hair.z))
	_rot("hair_b", Vector3(clampf(atan2(-g.z, -g.y), -1.0, 0.06), 0.0, _hair.y))


func _rot(bone: String, e: Vector3) -> void:
	_skel.set_bone_pose_rotation(_b[bone], Quaternion.from_euler(e))


## Meteen in deze stand zetten, zonder openvouwen (0 = kind, 1 = lang).
func set_unfold(v: float) -> void:
	unfold = v
	unfold_target = v
	for k in 5:
		_pops[k] = POPS if v >= 1.0 else 0


## Mond wijd open (bij een grom of gil).
func open_jaw(amount := 1.0) -> void:
	_jaw_pulse = maxf(_jaw_pulse, amount * 1.3)


func _bone_point(bone: String, p := Vector3.ZERO) -> Vector3:
	return _skel.global_transform * (_skel.get_bone_global_pose(_b[bone]) * p)


## Plek van het hoofd in de wereld (voor het schrikmoment en het eten).
func head_position() -> Vector3:
	return _bone_point("head", Vector3(0, 0.08, -0.02)) if _skel != null else global_position + Vector3.UP * 2.0


## Midden van de open mond (tussen boven- en onderlip), voor het schrikmoment.
func mouth_position() -> Vector3:
	if _skel == null:
		return head_position()
	return (_bone_point("head", Vector3(0, 0.035, -0.085)) + _bone_point("jaw", Vector3(0, -0.022, -0.075))) * 0.5


func hand_position() -> Vector3:
	return _bone_point("hand_r") if _skel != null else global_position + Vector3.UP
