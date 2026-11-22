class_name MarkerBuilder
extends RefCounted
## Markeringen uit de plattegrond-editor naar de wereld:
##   beeld        gipsen figuur op een groene houten sokkel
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
	var models: Array = []
	for m in level.get("markers", []):
		var at: Array = m.get("at", [0, 0])
		var p := Vector3(float(at[0]), 0, float(at[1]))
		match String(m.get("type", "")):
			"beeld":
				statues.append(p)
				models.append(String(m.get("model", "")))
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
		for r in level.get("rooms", []):
			var rc: Array = r.get("rect", [0, 0, 0, 0])
			var p0: Vector3 = statues[0]
			if p0.x > float(rc[0]) and p0.x < float(rc[0]) + float(rc[2]) and p0.z > float(rc[1]) and p0.z < float(rc[1]) + float(rc[3]):
				_room_center = Vector3(float(rc[0]) + float(rc[2]) * 0.5, 0, float(rc[1]) + float(rc[3]) * 0.5)
		_statues(statues, models, lvl, elev)


## Beelden zoals in de hal: afgietsels van echte antieke beelden (3D-scans, zie
## assets/models/beelden/BRONNEN.md) op een groen geschilderde houten sokkel in twee treden met
## een zwart naambordje. Het model komt uit "model" bij de markering; anders gaan de beelden in
## de hal van noord naar zuid zoals op de foto's: discuswerper (bij de administratie), Augustus
## met uitgestrekte arm, Venus van Milo, Sofokles, zittende Demeter, Silenus met het kind.
## Een los beeld op een andere verdieping is Athena. Alle beelden delen één gipsmateriaal.
const HAL_BEELDEN := ["discuswerper", "augustus", "venus_van_milo", "sofokles", "demeter_zittend", "sileen_met_kind", "penelope_zittend"]
## Draaiing van elk model zodat de voorkant naar lokale +z wijst (de scans liggen elk anders).
const BEELD_DRAAI := {
	"discuswerper": 0.0, "augustus": 0.0, "venus_van_milo": 0.0, "sofokles": 0.0,
	"demeter_zittend": 0.0, "sileen_met_kind": -0.8, "penelope_zittend": 0.0, "athena_giustiniani": 0.0,
}
static var _beeld_mesh := {}


static func statue_mesh(naam: String) -> Mesh:
	if _beeld_mesh.has(naam):
		return _beeld_mesh[naam]
	var mesh: Mesh = null
	var path := "res://assets/models/beelden/%s.glb" % naam
	if ResourceLoader.exists(path):
		var scene := load(path) as PackedScene
		if scene != null:
			var inst := scene.instantiate()
			for n in inst.find_children("*", "MeshInstance3D", true, false):
				mesh = (n as MeshInstance3D).mesh
				break
			inst.free()
	_beeld_mesh[naam] = mesh
	return mesh


func _statues(points: Array, models: Array, lvl: Node3D, elev: float) -> void:
	var node := Node3D.new()
	node.name = "Beelden"
	lvl.add_child(node)
	_statue_parent = node
	var body := StaticBody3D.new()
	node.add_child(body)
	b._parts = {}
	# vaste volgorde van noord naar zuid (dan west naar oost), zodat elk beeld zijn plek houdt
	var order: Array = range(points.size())
	order.sort_custom(func(i: int, j: int) -> bool:
		var pi: Vector3 = points[i]
		var pj: Vector3 = points[j]
		return pi.z < pj.z - 0.01 or (absf(pi.z - pj.z) <= 0.01 and pi.x < pj.x))
	var k := 0
	for idx: int in order:
		var p: Vector3 = points[idx]
		var naam: String = models[idx]
		if naam == "":
			naam = "athena_giustiniani" if points.size() == 1 else HAL_BEELDEN[k % HAL_BEELDEN.size()]
		k += 1
		var mesh := statue_mesh(naam)
		var front := _front(p)
		var yaw := atan2(front.x, front.z)
		var foot := Vector2(0.56, 0.5)
		if mesh != null:
			var ab := mesh.get_aabb()
			var rot := Basis(Vector3.UP, yaw + float(BEELD_DRAAI.get(naam, 0.0)))
			var c0 := rot * ab.position
			var c1 := rot * ab.end
			foot = Vector2(maxf(0.5, absf(c1.x - c0.x) * 0.8), maxf(0.45, absf(c1.z - c0.z) * 0.8))
		var top := 0.62
		b._box("sokkel", body, p + Vector3.UP * 0.16, Vector3(foot.x + 0.3, 0.32, foot.y + 0.3))
		b._box("sokkel", body, p + Vector3.UP * 0.45, Vector3(foot.x + 0.16, 0.26, foot.y + 0.16))
		b._box("sokkel_rand", null, p + Vector3.UP * 0.325, Vector3(foot.x + 0.33, 0.03, foot.y + 0.33))
		b._box("gips", body, p + Vector3.UP * (top + 0.05), Vector3(foot.x + 0.06, 0.1, foot.y + 0.06))
		# zwart naambordje op de voorkant (naar het midden van de ruimte)
		var half := (foot.y if absf(front.z) > 0.5 else foot.x) * 0.5 + 0.151
		b._box("spot_zwart", null, p + Vector3.UP * 0.2 + front * half, Vector3(0.22, 0.09, 0.012) if absf(front.z) > 0.5 else Vector3(0.012, 0.09, 0.22))
		if mesh == null:
			var rng := RandomNumberGenerator.new()
			rng.seed = int(p.x * 100.0 + p.z * 7.0)
			_figure(p + Vector3.UP * (top + 0.1), rng, naam.contains("zittend"))
			continue
		var mi := MeshInstance3D.new()
		mi.mesh = mesh
		mi.material_override = _gips_material()
		mi.position = p + Vector3.UP * (top + 0.1)
		mi.rotation.y = yaw + float(BEELD_DRAAI.get(naam, 0.0))
		node.add_child(mi)
		# het beeld zelf botst als één doos
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		var ab2 := mesh.get_aabb()
		shape.size = Vector3(foot.x, ab2.size.y, foot.y)
		cs.shape = shape
		cs.position = mi.position + Vector3.UP * ab2.size.y * 0.5
		body.add_child(cs)
	b._commit_parts(node, elev)


static func _gips_material() -> StandardMaterial3D:
	if _gips == null:
		_gips = StandardMaterial3D.new()
		_gips.albedo_color = Color(0.9, 0.88, 0.83)
		_gips.roughness = 0.8
	return _gips


## Richting waarin een beeld kijkt: naar het midden van de ruimte waarin het staat.
var _room_center := Vector3.ZERO

func _front(p: Vector3) -> Vector3:
	var d := _room_center - p
	d.y = 0.0
	if d.length() < 0.1:
		return Vector3(0, 0, 1)
	return Vector3(signf(d.x), 0, 0) if absf(d.x) > absf(d.z) else Vector3(0, 0, signf(d.z))


static var _gips: StandardMaterial3D


## Gipsen figuur, eigen vorm (geen kopie van een bestaand beeld): staand met een gewaad over
## de linkerschouder en een slip die langs de zij valt, of zittend op een rots met het gewaad
## over de knieën.
func _figure(base: Vector3, rng: RandomNumberGenerator, seated: bool) -> void:
	_gips_material()
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var put := func(mesh: Mesh, xf: Transform3D) -> void:
		st.append_from(mesh, 0, xf)
	var s := rng.randf_range(1.0, 1.1)
	if seated:
		# rots
		var rock := BoxMesh.new()
		rock.size = Vector3(0.55, 0.42, 0.5)
		put.call(rock, Transform3D(Basis(), Vector3(0, 0.21, -0.05)))
		# bovenlichaam iets voorover, hoofd licht gebogen
		var torso := Humanoid.tube([
			Vector4(0.4, 0.2 * s, 0.15 * s, 0.0), Vector4(0.62, 0.17 * s, 0.12 * s, 0.01),
			Vector4(0.88, 0.2 * s, 0.13 * s, 0.0), Vector4(1.0, 0.09 * s, 0.08 * s, 0.0)], 12)
		put.call(torso, Transform3D(Basis(Vector3.RIGHT, 0.12), Vector3(0, 0, -0.05)))
		_head(put, Vector3(0, 1.1 * s, 0.06), Vector3(0.35, rng.randf_range(-0.4, 0.4), 0), s)
		# dijen naar voren, onderbenen omlaag, gewaad als brede plooi over de knieën
		for side: float in [-1.0, 1.0]:
			var thigh := Humanoid.tube([Vector4(0, 0.085 * s, 0.09 * s, 0), Vector4(0.45 * s, 0.07 * s, 0.075 * s, 0)], 10)
			put.call(thigh, Transform3D(Basis(Vector3.RIGHT, PI * 0.5), Vector3(side * 0.1, 0.46, -0.02)))
			var shin := Humanoid.tube([Vector4(0, 0.06 * s, 0.065 * s, 0), Vector4(0.44 * s, 0.045 * s, 0.05 * s, 0)], 10)
			put.call(shin, Transform3D(Basis(Vector3.RIGHT, PI), Vector3(side * 0.1, 0.46, 0.43 * s)))
			var arm := Humanoid.tube([Vector4(0, 0.05 * s, 0.055 * s, 0), Vector4(-0.3 * s, 0.045 * s, 0.05 * s, 0), Vector4(-0.55 * s, 0.035 * s, 0.035 * s, 0)], 8)
			put.call(arm, Transform3D(Basis(Vector3.RIGHT, -0.7) * Basis(Vector3.FORWARD, side * 0.15), Vector3(side * 0.2 * s, 0.92 * s, 0.0)))
		var lap := Humanoid.tube([Vector4(0, 0.2 * s, 0.06 * s, 0), Vector4(0.5 * s, 0.22 * s, 0.05 * s, 0.03), Vector4(0.85 * s, 0.24 * s, 0.05 * s, 0.0)], 10)
		put.call(lap, Transform3D(Basis(Vector3.RIGHT, PI * 0.5 + 0.15), Vector3(0, 0.52, -0.08)))
	else:
		# gewaad tot op de voeten, standbeen en speelbeen (licht scheef), plooien als ribbels
		var rings: Array = []
		var shape := [[0.0, 0.29, 0.22], [0.12, 0.27, 0.2], [0.4, 0.24, 0.18], [0.7, 0.2, 0.15], [0.95, 0.17, 0.13],
			[1.08, 0.19, 0.13], [1.3, 0.21, 0.14], [1.48, 0.23, 0.14], [1.56, 0.2, 0.13], [1.62, 0.09, 0.08]]
		for r: Array in shape:
			rings.append(Vector4(float(r[0]) * s, float(r[1]) * s, float(r[2]) * s, 0.02 * sin(float(r[0]) * 5.0)))
		put.call(Humanoid.tube(rings, 16), Transform3D(Basis(Vector3.FORWARD, rng.randf_range(-0.05, 0.05)), Vector3.ZERO))
		# plooien: een paar smalle ribbels in de lengte van het gewaad
		for k in 5:
			var ang := -0.9 + 0.45 * k + rng.randf_range(-0.1, 0.1)
			var fold := Humanoid.tube([Vector4(0.0, 0.025, 0.025, 0), Vector4(0.9 * s, 0.02, 0.02, 0)], 6)
			put.call(fold, Transform3D(Basis(Vector3.RIGHT, 0.12 * cos(ang)) * Basis(Vector3.FORWARD, -0.12 * sin(ang)), Vector3(sin(ang) * 0.24 * s, 0.02, cos(ang) * 0.18 * s)))
		# slip van het gewaad: schuin over de borst van de linkerheup naar de rechterschouder,
		# en een tweede slip die langs de linkerzij omlaag valt
		var sash := Humanoid.tube([Vector4(0, 0.08 * s, 0.035 * s, 0), Vector4(0.66 * s, 0.07 * s, 0.03 * s, 0)], 8)
		put.call(sash, Transform3D(Basis(Vector3(0, 0, 1), -0.55), Vector3(-0.15 * s, 0.95 * s, 0.1 * s)))
		var drop := Humanoid.tube([Vector4(0, 0.07 * s, 0.05 * s, 0), Vector4(0.9 * s, 0.09 * s, 0.05 * s, 0.0)], 8)
		put.call(drop, Transform3D(Basis(Vector3.RIGHT, PI), Vector3(-0.19 * s, 1.5 * s, 0.02)))
		_head(put, Vector3(0, 1.78 * s, -0.01), Vector3(rng.randf_range(-0.15, 0.2), rng.randf_range(-0.5, 0.5), 0), s)
		# armen: meestal langs het lichaam, één arm licht naar voren of gebogen voor de borst
		var pose := rng.randi() % 3
		for side: float in [-1.0, 1.0]:
			var rot := Vector3(0.08, 0, side * 0.1)
			if pose == 0 and side > 0.0:
				rot = Vector3(-0.5, 0, side * 0.12)
			elif pose == 1 and side > 0.0:
				rot = Vector3(-1.2, 0, -side * 0.45)
			elif pose == 2 and side < 0.0:
				rot = Vector3(-0.9, 0, -side * 0.35)
			var arm := Humanoid.tube([Vector4(0, 0.055 * s, 0.06 * s, 0), Vector4(-0.32 * s, 0.045 * s, 0.05 * s, 0), Vector4(-0.62 * s, 0.035 * s, 0.035 * s, 0)], 8)
			put.call(arm, Transform3D(Basis.from_euler(rot), Vector3(side * 0.21 * s, 1.52 * s, 0)))
	var mesh := st.commit()
	mesh.surface_set_material(0, _gips)
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.position = base
	var f := _front(base)
	mi.rotation.y = atan2(f.x, f.z) + rng.randf_range(-0.35, 0.35)
	_statue_parent.add_child(mi)


## Hoofd met haar in een knot en een hals.
func _head(put: Callable, pos: Vector3, rot: Vector3, s: float) -> void:
	var head := SphereMesh.new()
	head.radius = 0.1 * s
	head.height = 0.25 * s
	head.radial_segments = 12
	head.rings = 8
	var neck := Humanoid.tube([Vector4(-0.16 * s, 0.05 * s, 0.05 * s, 0), Vector4(-0.05 * s, 0.045 * s, 0.045 * s, 0)], 8)
	var xf := Transform3D(Basis.from_euler(rot), pos)
	put.call(neck, xf)
	put.call(head, xf)
	var bun := SphereMesh.new()
	bun.radius = 0.055 * s
	bun.height = 0.1 * s
	bun.radial_segments = 8
	bun.rings = 6
	put.call(bun, xf * Transform3D(Basis(), Vector3(0, 0.05 * s, -0.08 * s)))
	var nose := BoxMesh.new()
	nose.size = Vector3(0.025, 0.05, 0.03) * s
	put.call(nose, xf * Transform3D(Basis(), Vector3(0, -0.01 * s, 0.1 * s)))


var _statue_parent: Node3D


func _add(parent: Node3D, mesh: Mesh, mat: Material, pos: Vector3, rot := Vector3.ZERO) -> void:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	mi.rotation = rot
	parent.add_child(mi)
