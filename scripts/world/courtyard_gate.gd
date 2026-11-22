class_name CourtyardGate
extends Node3D
## De smeedijzeren hekken in de poort naar de straat. Ze staan open tegen de muren van de
## doorgang en draaien dicht als de tijd om is (zie Director: gate_closes_after in
## data/settings.json). Dicht houden ze de speler (en iedereen) tegen.
##   set_open(f)   0 = dicht, 1 = open

var hinge_a := Vector3.ZERO
var hinge_b := Vector3.ZERO
## Richting van de muur waarin de poort staat (langs de hekken als ze dicht zijn).
var u := Vector3.RIGHT
## Richting door de doorgang, de poort in (hier liggen de hekken als ze open staan).
var v := Vector3.BACK
var leaf := 2.25
var height := 3.2
var material: Material

var _leaves: Array = []   # [pivot, yaw_open, yaw_closed]
var _open := 1.0


func _ready() -> void:
	for idx in 2:
		var sgn := -1.0 if idx == 0 else 1.0
		var hinge := hinge_a if idx == 0 else hinge_b
		var pivot := Node3D.new()
		pivot.position = hinge
		add_child(pivot)
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var bars := int(leaf / 0.14)
		for k in bars:
			var along := (k + 0.5) * leaf / bars
			_box(st, Vector3(along, height * 0.5, 0), Vector3(0.035, height, 0.035))
			# punten bovenop
			_box(st, Vector3(along, height + 0.08, 0), Vector3(0.02, 0.16, 0.02))
		for yy: float in [0.25, 1.3, 2.9]:
			_box(st, Vector3(leaf * 0.5, yy, 0), Vector3(leaf, 0.06, 0.05))
		_box(st, Vector3(0.03, height * 0.5, 0), Vector3(0.08, height + 0.1, 0.08))
		var mesh := st.commit()
		mesh.surface_set_material(0, material)
		var mi := MeshInstance3D.new()
		mi.mesh = mesh
		pivot.add_child(mi)
		var body := AnimatableBody3D.new()
		body.sync_to_physics = false
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = Vector3(leaf, height, 0.12)
		cs.shape = sh
		cs.position = Vector3(leaf * 0.5, height * 0.5, 0)
		body.add_child(cs)
		pivot.add_child(body)
		# open: het blad ligt langs de doorgang (v); dicht: dwars ervoor, naar het midden (-u * sgn)
		var d_open := v
		var d_closed := -u * sgn
		_leaves.append([pivot, atan2(-d_open.z, d_open.x), atan2(-d_closed.z, d_closed.x)])
	set_open(1.0)


func _box(st: SurfaceTool, c: Vector3, size: Vector3) -> void:
	var bm := BoxMesh.new()
	bm.size = size
	st.append_from(bm, 0, Transform3D(Basis(), c))


func set_open(f: float) -> void:
	_open = clampf(f, 0.0, 1.0)
	for l in _leaves:
		var pivot: Node3D = l[0]
		# zacht begin en einde, zoals een zwaar hek dat op gang komt en dichtvalt
		var k := _open * _open * (3.0 - 2.0 * _open)
		pivot.rotation.y = lerp_angle(float(l[2]), float(l[1]), k)


func is_closed() -> bool:
	return _open <= 0.001


## Midden van de doorgang, aan de straatkant (voor geluid).
func center() -> Vector3:
	return (hinge_a + hinge_b) * 0.5 + Vector3.UP * 1.5
