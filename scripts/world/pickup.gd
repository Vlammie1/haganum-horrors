class_name Pickup
extends Node3D
## Sleutel op de grond. In kleur (zonder bril) glanst hij goud; met de bril is hij grijs
## en valt hij weg tussen het stof. Daarom loont het soms om de bril af te zetten.

var key_id := "sleutel"
var label := "Sleutel"
var _glint: OmniLight3D
var _t := randf() * 10.0


func _ready() -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.78, 0.6, 0.25)
	mat.metallic = 1.0
	mat.roughness = 0.3
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var parts := [
		[Vector3(0.0, 0.006, 0.0), Vector3(0.11, 0.012, 0.016)],
		[Vector3(-0.07, 0.006, 0.0), Vector3(0.045, 0.012, 0.045)],
		[Vector3(0.045, 0.006, 0.012), Vector3(0.012, 0.012, 0.022)],
		[Vector3(0.025, 0.006, 0.012), Vector3(0.012, 0.012, 0.018)],
	]
	for p in parts:
		var bm := BoxMesh.new()
		bm.size = p[1]
		st.append_from(bm, 0, Transform3D(Basis(), p[0]))
	var mi := MeshInstance3D.new()
	mi.mesh = st.commit()
	mi.material_override = mat
	mi.rotation.y = randf() * TAU
	add_child(mi)
	var body := StaticBody3D.new()
	body.collision_layer = 4
	body.set_meta("interactable", self)
	var cs := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = Vector3(0.4, 0.3, 0.4)
	cs.shape = sh
	cs.position.y = 0.15
	body.add_child(cs)
	add_child(body)
	_glint = OmniLight3D.new()
	_glint.light_color = Color(1.0, 0.8, 0.4)
	_glint.omni_range = 0.6
	_glint.light_energy = 0.4
	_glint.position.y = 0.08
	_glint.shadow_enabled = false
	add_child(_glint)


func _process(delta: float) -> void:
	_t += delta
	_glint.light_energy = 0.25 + 0.25 * maxf(0.0, sin(_t * 2.3)) ** 6.0


func get_prompt(_player: Node) -> String:
	return "%s oppakken" % label


func interact(player: Node) -> void:
	if player.has_method("add_key"):
		player.add_key(key_id, label)
	Sfx.play_at(self, "key", global_position, -6.0)
	queue_free()
