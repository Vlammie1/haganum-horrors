class_name ToolPickup
extends Node3D
## Een hulpmiddel dat ergens in het gebouw ligt. Elke ronde liggen ze op een andere plek
## (zie Director.spread_tools). E pakt het op.
##   radar     toets 1: aan of uit. Toont het monster en de docenten. Het monster hoort het
##             piepen; in een metalen kast galmt het, en dan trekt het monster de kast open.
##   wekker    toets 2: gooien. Tikt even en gaat dan af: docenten en het monster gaan kijken.
##   drank     toets 3: energiedrank. Stamina vol en een tijd rennen zonder moe te worden.
##   zaklamp   een echte zaklamp: F gebruikt hem in plaats van je telefoon (wordt niet afgepakt).

const KINDS := {
	"radar": {"label": "Radar", "key": "1"},
	"wekker": {"label": "Wekker", "key": "2"},
	"drank": {"label": "Energiedrank", "key": "3"},
	"zaklamp": {"label": "Zaklamp", "key": "F"},
}

var kind := "radar"
var _glint: OmniLight3D
var _t := randf() * 10.0


func _ready() -> void:
	add_to_group("tool_pickup")
	var root := Node3D.new()
	root.rotation.y = randf() * TAU
	add_child(root)
	match kind:
		"radar":
			_box(root, Vector3(0.09, 0.03, 0.15), Vector3(0, 0.015, 0), Color(0.16, 0.17, 0.15), 0.6)
			_box(root, Vector3(0.07, 0.004, 0.07), Vector3(0, 0.031, -0.025), Color(0.05, 0.25, 0.12), 0.1, Color(0.2, 0.89, 0.48), 0.6)
			_box(root, Vector3(0.008, 0.11, 0.008), Vector3(0.035, 0.07, 0.06), Color(0.3, 0.3, 0.3), 0.4)
		"wekker":
			_cyl(root, 0.055, 0.04, Vector3(0, 0.06, 0), Vector3(PI / 2, 0, 0), Color(0.55, 0.12, 0.1))
			_cyl(root, 0.045, 0.004, Vector3(0, 0.06, -0.021), Vector3(PI / 2, 0, 0), Color(0.9, 0.88, 0.8))
			for sx in [-1.0, 1.0]:
				_cyl(root, 0.022, 0.012, Vector3(sx * 0.035, 0.115, 0), Vector3(0, 0, sx * 0.5), Color(0.7, 0.65, 0.5), 0.9)
			_box(root, Vector3(0.01, 0.02, 0.01), Vector3(-0.04, 0.012, 0), Color(0.2, 0.2, 0.2), 0.5)
			_box(root, Vector3(0.01, 0.02, 0.01), Vector3(0.04, 0.012, 0), Color(0.2, 0.2, 0.2), 0.5)
		"drank":
			_cyl(root, 0.033, 0.12, Vector3(0, 0.06, 0), Vector3.ZERO, Color(0.1, 0.32, 0.55), 0.8)
			_cyl(root, 0.03, 0.006, Vector3(0, 0.123, 0), Vector3.ZERO, Color(0.75, 0.75, 0.75), 0.9)
		"zaklamp":
			_cyl(root, 0.018, 0.17, Vector3(0, 0.02, 0), Vector3(PI / 2, 0, 0), Color(0.12, 0.12, 0.13), 0.5)
			_cyl(root, 0.028, 0.05, Vector3(0, 0.028, -0.1), Vector3(PI / 2, 0, 0), Color(0.2, 0.2, 0.21), 0.7)
			_cyl(root, 0.024, 0.004, Vector3(0, 0.028, -0.126), Vector3(PI / 2, 0, 0), Color(0.9, 0.9, 0.8), 0.2, Color(0.9, 0.9, 0.7), 0.3)
	var body := StaticBody3D.new()
	body.collision_layer = 4
	body.collision_mask = 0
	body.set_meta("interactable", self)
	var cs := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = Vector3(0.4, 0.3, 0.4)
	cs.shape = sh
	cs.position.y = 0.15
	body.add_child(cs)
	add_child(body)
	# zwak schijnsel zodat je het in het donker kunt vinden
	_glint = OmniLight3D.new()
	_glint.light_color = Color(0.75, 0.9, 1.0)
	_glint.omni_range = 0.7
	_glint.light_energy = 0.2
	_glint.position.y = 0.15
	_glint.shadow_enabled = false
	add_child(_glint)


func _box(parent: Node3D, size: Vector3, pos: Vector3, col: Color, metal := 0.0, emit := Color.BLACK, emit_e := 0.0) -> void:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = _mat(col, metal, emit, emit_e)
	mi.position = pos
	parent.add_child(mi)


func _cyl(parent: Node3D, r: float, h: float, pos: Vector3, rot: Vector3, col: Color, metal := 0.0, emit := Color.BLACK, emit_e := 0.0) -> void:
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = r
	cm.bottom_radius = r
	cm.height = h
	cm.radial_segments = 14
	mi.mesh = cm
	mi.material_override = _mat(col, metal, emit, emit_e)
	mi.position = pos
	mi.rotation = rot
	parent.add_child(mi)


func _mat(col: Color, metal: float, emit: Color, emit_e: float) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.metallic = metal
	m.roughness = 0.4
	if emit_e > 0.0:
		m.emission_enabled = true
		m.emission = emit
		m.emission_energy_multiplier = emit_e
	return m


func _process(delta: float) -> void:
	_t += delta
	_glint.light_energy = 0.12 + 0.2 * maxf(0.0, sin(_t * 1.7)) ** 8.0


func get_prompt(_player: Node) -> String:
	return "%s oppakken" % String(KINDS[kind].label)


func interact(player: Node) -> void:
	if player.has_method("add_tool"):
		player.add_tool(kind)
	Sfx.play_at(self, "cloth", global_position, -8.0, 1.1)
	queue_free()
