class_name LabCoat
extends Node3D
## Witte labjas aan een haakje in het scheikundelokaal. Met E trek je hem aan; daarna heeft
## de speler "lab_coat" en herkennen docenten je minder snel (zie Teacher).

var _mesh: MeshInstance3D


func _ready() -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	# schouders, lijf dat iets uitwaaiert, mouwen langs de zijkant, kraag
	var parts := [
		[Vector3(0, -0.06, 0.06), Vector3(0.42, 0.1, 0.12), 0.0],
		[Vector3(0, -0.5, 0.07), Vector3(0.44, 0.8, 0.1), 0.0],
		[Vector3(0, -0.88, 0.075), Vector3(0.5, 0.12, 0.1), 0.0],
		[Vector3(-0.24, -0.42, 0.07), Vector3(0.09, 0.62, 0.09), 0.08],
		[Vector3(0.24, -0.42, 0.07), Vector3(0.09, 0.62, 0.09), -0.08],
		[Vector3(0, -0.04, 0.115), Vector3(0.16, 0.08, 0.03), 0.0],
	]
	for p in parts:
		var bm := BoxMesh.new()
		bm.size = p[1]
		st.append_from(bm, 0, Transform3D(Basis(Vector3(0, 0, 1), float(p[2])), p[0]))
	st.generate_normals()
	_mesh = MeshInstance3D.new()
	_mesh.mesh = st.commit()
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.93, 0.93, 0.9)
	m.roughness = 0.9
	_mesh.material_override = m
	add_child(_mesh)
	var buttons := StandardMaterial3D.new()
	buttons.albedo_color = Color(0.75, 0.75, 0.72)
	for i in 4:
		var bmi := MeshInstance3D.new()
		var bb := BoxMesh.new()
		bb.size = Vector3(0.02, 0.02, 0.01)
		bmi.mesh = bb
		bmi.material_override = buttons
		bmi.position = Vector3(0.04, -0.2 - i * 0.16, 0.125)
		add_child(bmi)

	var body := StaticBody3D.new()
	body.collision_layer = 4
	body.set_meta("interactable", self)
	var cs := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = Vector3(0.5, 0.9, 0.2)
	cs.shape = sh
	cs.position = Vector3(0, -0.45, 0.08)
	body.add_child(cs)
	add_child(body)


func get_prompt(player: Node) -> String:
	if player.get("lab_coat") == true:
		return ""
	return "Labjas aantrekken"


func interact(player: Node) -> void:
	if player.get("lab_coat") == true:
		return
	player.set("lab_coat", true)
	Sfx.play_at(self, "cloth", global_position, -6.0)
	Events.say("Je trekt een labjas aan.", 3.0)
	queue_free()
