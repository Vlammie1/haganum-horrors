class_name PhonePickup
extends Node3D
## Je in beslag genomen telefoon, neergelegd door een docent. Het scherm licht af en toe op
## (een melding), zodat je hem in het donker kunt terugvinden. E pakt hem terug.

var place_label := ""
var _screen: MeshInstance3D
var _screen_mat: StandardMaterial3D
var _glow: OmniLight3D
var _t := randf() * 3.0


func _ready() -> void:
	add_to_group("phone_pickup")
	var body_mat := StandardMaterial3D.new()
	body_mat.albedo_color = Color(0.05, 0.05, 0.06)
	body_mat.roughness = 0.25
	body_mat.metallic = 0.4
	var case_mesh := BoxMesh.new()
	case_mesh.size = Vector3(0.075, 0.009, 0.155)
	var mi := MeshInstance3D.new()
	mi.mesh = case_mesh
	mi.material_override = body_mat
	mi.position.y = 0.0045
	add_child(mi)
	_screen_mat = StandardMaterial3D.new()
	_screen_mat.albedo_color = Color(0.02, 0.02, 0.03)
	_screen_mat.emission_enabled = true
	_screen_mat.emission = Color(0.55, 0.7, 1.0)
	_screen_mat.emission_energy_multiplier = 0.0
	var screen_mesh := BoxMesh.new()
	screen_mesh.size = Vector3(0.068, 0.002, 0.145)
	_screen = MeshInstance3D.new()
	_screen.mesh = screen_mesh
	_screen.material_override = _screen_mat
	_screen.position.y = 0.0095
	add_child(_screen)
	_glow = OmniLight3D.new()
	_glow.light_color = Color(0.6, 0.72, 1.0)
	_glow.omni_range = 1.4
	_glow.light_energy = 0.0
	_glow.position.y = 0.12
	_glow.shadow_enabled = false
	add_child(_glow)
	var body := StaticBody3D.new()
	body.collision_layer = 4
	body.collision_mask = 0
	body.set_meta("interactable", self)
	var cs := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = Vector3(0.35, 0.25, 0.4)
	cs.shape = sh
	cs.position.y = 0.12
	body.add_child(cs)
	add_child(body)
	rotation.y = randf() * TAU


func _process(delta: float) -> void:
	# elke paar seconden een melding: het scherm gaat even aan
	_t += delta
	var cycle := fmod(_t, 4.5)
	var on := 1.0 if cycle < 1.4 else 0.0
	if cycle < 1.4:
		on = clampf(minf(cycle / 0.08, (1.4 - cycle) / 0.5), 0.0, 1.0)
	_screen_mat.emission_energy_multiplier = 0.15 + on * 2.2
	_glow.light_energy = 0.04 + on * 0.55


func get_prompt(_player: Node) -> String:
	return "Je telefoon terugpakken"


func interact(player: Node) -> void:
	if player.has_method("regain_phone"):
		player.regain_phone()
	Sfx.play_at(self, "cloth", global_position, -8.0, 1.2)
	queue_free()
