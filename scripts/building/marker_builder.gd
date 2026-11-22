class_name MarkerBuilder
extends RefCounted
## Markeringen uit de plattegrond-editor naar de wereld:
##   beeld        gipsen figuur op een groene sokkel
##   sleutel      sleutel om op te pakken (veld "key" = sleutel-id, anders het label)
##   verstopplek  kast waar je in kunt kruipen
##   docent       startplek van een docent (veld "who" = id uit data/characters.json)
##   notitie      alleen voor de editor

var b: BuildingBuilder


func _init(builder: BuildingBuilder) -> void:
	b = builder


func build(level: Dictionary, lvl: Node3D) -> void:
	var elev := float(level.get("elevation", 0.0))
	var statues: Array = []
	for m in level.get("markers", []):
		var at: Array = m.get("at", [0, 0])
		var p := Vector3(float(at[0]), 0, float(at[1]))
		match String(m.get("type", "")):
			"beeld":
				statues.append(p)
			"sleutel":
				var key := Pickup.new()
				key.key_id = String(m.get("key", m.get("label", m.get("id", "sleutel"))))
				key.label = String(m.get("label", "Sleutel"))
				lvl.add_child(key)
				key.position = p + Vector3.UP * float(m.get("y", 0.02))
				b.pickups.append(key)
			"verstopplek":
				var hide := HideSpot.new()
				hide.yaw = deg_to_rad(float(m.get("yaw", 0.0)))
				lvl.add_child(hide)
				hide.position = p
				b.hides.append(hide)
			"docent":
				b.teacher_spawns.append({"who": String(m.get("who", m.get("label", "vos"))), "pos": p + Vector3.UP * elev, "level": String(level.get("id", ""))})
	if not statues.is_empty():
		_statues(statues, lvl, elev)


## Beelden: sokkel van groen geschilderd hout met een stenen voet, daarop een gedrapeerde figuur.
func _statues(points: Array, lvl: Node3D, elev: float) -> void:
	var node := Node3D.new()
	node.name = "Beelden"
	lvl.add_child(node)
	_statue_parent = node
	var body := StaticBody3D.new()
	node.add_child(body)
	b._parts = {}
	var rng := RandomNumberGenerator.new()
	for p: Vector3 in points:
		rng.seed = int(p.x * 100.0 + p.z * 7.0)
		b._box("sokkel_steen", body, p + Vector3.UP * 0.1, Vector3(0.8, 0.2, 0.8))
		b._box("sokkel", body, p + Vector3.UP * 0.65, Vector3(0.65, 0.9, 0.65))
		b._box("sokkel_steen", null, p + Vector3.UP * 1.13, Vector3(0.75, 0.06, 0.75))
		_figure(p + Vector3.UP * 1.16, rng)
	b._commit_parts(node, elev)


## Gedrapeerde figuur in klassieke stijl: een gewaad als gladde buis, hoofd, armen in
## verschillende houdingen. Eigen vorm, geen kopie van een bestaand beeld.
func _figure(base: Vector3, rng: RandomNumberGenerator) -> void:
	var node := Node3D.new()
	node.position = base
	node.rotation.y = rng.randf_range(-0.7, 0.7)
	_statue_parent.add_child(node)
	var gips := StandardMaterial3D.new()
	gips.albedo_color = Color(0.9, 0.88, 0.83)
	gips.roughness = 0.85
	var s := rng.randf_range(0.95, 1.08)
	var robe := Humanoid.tube([
		Vector4(0.0, 0.3 * s, 0.24 * s, 0.0), Vector4(0.25 * s, 0.27 * s, 0.21 * s, 0.01),
		Vector4(0.75 * s, 0.21 * s, 0.17 * s, 0.02), Vector4(1.05 * s, 0.17 * s, 0.13 * s, 0.0),
		Vector4(1.35 * s, 0.21 * s, 0.14 * s, -0.01), Vector4(1.55 * s, 0.23 * s, 0.14 * s, 0.0),
		Vector4(1.63 * s, 0.09 * s, 0.08 * s, 0.0)], 14)
	_add(node, robe, gips, Vector3.ZERO)
	var head := SphereMesh.new()
	head.radius = 0.1 * s
	head.height = 0.25 * s
	_add(node, head, gips, Vector3(0, 1.78 * s, -0.01), Vector3(rng.randf_range(-0.2, 0.25), rng.randf_range(-0.5, 0.5), 0))
	var neck := Humanoid.tube([Vector4(1.6 * s, 0.05 * s, 0.05 * s, 0), Vector4(1.7 * s, 0.045 * s, 0.045 * s, 0)])
	_add(node, neck, gips, Vector3.ZERO)
	# armen: de ene langs het lichaam, de andere opgeheven of voor de borst
	var pose := rng.randi() % 3
	for side: float in [-1.0, 1.0]:
		var raised := (pose == 0 and side > 0.0)
		var across := (pose == 1 and side > 0.0)
		var arm := Node3D.new()
		arm.position = Vector3(side * 0.22 * s, 1.52 * s, 0)
		node.add_child(arm)
		if raised:
			arm.rotation = Vector3(-0.3, 0, side * 2.2)
		elif across:
			arm.rotation = Vector3(-1.2, 0, side * 0.6)
		else:
			arm.rotation = Vector3(0.05, 0, side * 0.12)
		var a := Humanoid.tube([Vector4(0, 0.055 * s, 0.06 * s, 0), Vector4(-0.32 * s, 0.045 * s, 0.05 * s, 0), Vector4(-0.62 * s, 0.035 * s, 0.035 * s, 0)])
		_add(arm, a, gips, Vector3.ZERO)


var _statue_parent: Node3D


func _add(parent: Node3D, mesh: Mesh, mat: Material, pos: Vector3, rot := Vector3.ZERO) -> void:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	mi.rotation = rot
	parent.add_child(mi)
