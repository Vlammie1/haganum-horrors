class_name HideSpot
extends Node3D
## Metalen kast waar je in kunt kruipen. Binnen zie je alleen door de spleten van de deur.
## Docenten maken een kast nooit open. Het monster wel, maar alleen als het weet dat je erin
## zit: als het je hoort (het klikken van de deur als je erin kruipt, een blikje, het piepen
## van de radar). Het allerkleinste geluid hoort het niet. Zie Teacher._closet_target.

var yaw := 0.0
var occupied := false
## Is de deur er net door het monster af gerukt?
var ripped := false
var _door_hinge: Node3D


func _ready() -> void:
	rotation.y = yaw
	var body := StaticBody3D.new()
	body.set_meta("interactable", self)
	add_child(body)
	var parts := [
		[Vector3(0, 0.975, 0.25), Vector3(0.7, 1.95, 0.03)],      # achterwand
		[Vector3(-0.335, 0.975, 0), Vector3(0.03, 1.95, 0.53)],   # zijwanden
		[Vector3(0.335, 0.975, 0), Vector3(0.03, 1.95, 0.53)],
		[Vector3(0, 1.935, 0), Vector3(0.7, 0.03, 0.53)],
		[Vector3(0, 0.05, 0), Vector3(0.7, 0.1, 0.53)],
	]
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for p in parts:
		var bm := BoxMesh.new()
		bm.size = p[1]
		st.append_from(bm, 0, Transform3D(Basis(), p[0]))
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = p[1]
		cs.shape = sh
		cs.position = p[0]
		body.add_child(cs)
	# ventilatiespleten
	var slits := StandardMaterial3D.new()
	slits.albedo_color = Color(0.02, 0.02, 0.02)
	var mi := MeshInstance3D.new()
	mi.mesh = st.commit()
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.3, 0.36, 0.32)
	m.metallic = 0.6
	m.roughness = 0.45
	mi.material_override = m
	add_child(mi)
	# deur aan een scharnier links, zodat hij open kan
	_door_hinge = Node3D.new()
	_door_hinge.position = Vector3(-0.34, 0, -0.255)
	add_child(_door_hinge)
	var door_mesh := MeshInstance3D.new()
	var dm := BoxMesh.new()
	dm.size = Vector3(0.68, 1.85, 0.02)
	door_mesh.mesh = dm
	door_mesh.material_override = m
	door_mesh.position = Vector3(0.34, 0.975, 0)
	_door_hinge.add_child(door_mesh)
	var dcs := CollisionShape3D.new()
	var dsh := BoxShape3D.new()
	dsh.size = dm.size
	dcs.shape = dsh
	dcs.position = Vector3(0, 0.975, -0.255)
	body.add_child(dcs)
	for i in 5:
		var s := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.36, 0.015, 0.01)
		s.mesh = bm
		s.material_override = slits
		s.position = Vector3(0.34, 1.62 + i * 0.04, -0.012)
		_door_hinge.add_child(s)


func get_prompt(player: Node) -> String:
	if player.get("hidden_in") == self:
		return "Uit de kast"
	return "" if occupied else "In de kast kruipen"


func interact(player: Node) -> void:
	if player.get("hidden_in") == self:
		player.leave_hide()
		occupied = false
	elif not occupied:
		occupied = true
		player.enter_hide(self)
	Sfx.play_at(self, "latch", global_position + Vector3.UP, -8.0)
	# het klikken van de deur: het monster hoort het als het vlakbij is
	Events.make_noise(global_position + Vector3.UP, 3.5)


## Het monster rukt de deur open.
func rip_open() -> void:
	if ripped:
		return
	ripped = true
	var st := MonsterVoice.load_wav("kast_open")
	if st != null:
		var ap := AudioStreamPlayer3D.new()
		ap.stream = st
		ap.bus = "World"
		ap.volume_db = 8.0
		ap.unit_size = 6.0
		ap.max_distance = 45.0
		add_child(ap)
		ap.position = Vector3(0, 1.2, -0.3)
		ap.finished.connect(ap.queue_free)
		ap.play()
	Sfx.play_at(self, "metal_heavy", global_position + Vector3.UP, 0.0, 0.8, 40.0)
	Sfx.play_at(self, "latch", global_position + Vector3.UP, 2.0, 0.6, 30.0)
	var tw := create_tween()
	tw.tween_property(_door_hinge, "rotation_degrees:y", 125.0, 0.18).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_property(_door_hinge, "rotation_degrees:y", 112.0, 0.25)
	# na een tijdje valt hij weer half dicht
	tw.tween_interval(6.0)
	tw.tween_property(_door_hinge, "rotation_degrees:y", 25.0, 1.5)
	tw.tween_callback(func(): ripped = false)


## Plek van de ogen in de kast, kijkend door de deur.
func eye_transform() -> Transform3D:
	return global_transform * Transform3D(Basis(), Vector3(0, 1.62, 0.02))


func exit_position() -> Vector3:
	return global_transform * Vector3(0, 0.05, -0.75)
