extends Node3D
## Studio om de houdingen van De Nablijver te bekijken, los van het spel:
##   godot --path . res://scenes/monster_studio.tscn -- --uit=map [--alleen=naam,naam]
## Schrijft per houding een png.

const SHOTS := {
	# naam: [unfold, agitated, snelheid, tellen, gil, camera, kijkpunt, fov, kruipen]
	"kind_voor": [0.0, 0.0, 0.0, false, false, Vector3(0.5, 1.15, -2.0), Vector3(0, 0.68, 0), 40.0, 0.0],
	"kind_achter": [0.0, 0.0, 0.0, false, false, Vector3(-0.7, 1.35, 1.9), Vector3(0, 0.68, 0), 40.0, 0.0],
	"kind_tellen": [0.0, 0.0, 0.0, true, false, Vector3(1.4, 1.3, 1.3), Vector3(0, 0.72, 0), 40.0, 0.0],
	"gezicht": [0.0, 0.0, 0.0, false, false, Vector3(0.10, 1.20, -0.62), Vector3(0, 1.18, 0), 34.0, 0.0],
	"half": [0.55, 0.0, 0.0, false, false, Vector3(1.5, 1.4, -2.8), Vector3(0, 0.95, 0), 45.0, 0.0],
	"lang_voor": [1.0, 0.0, 0.0, false, false, Vector3(1.0, 1.6, -4.2), Vector3(0, 1.15, 0), 45.0, 0.0],
	"lang_zij": [1.0, 0.0, 1.4, false, false, Vector3(4.2, 1.5, -0.4), Vector3(0, 1.1, -0.3), 45.0, 0.0],
	"jacht": [1.0, 1.0, 4.0, false, false, Vector3(1.4, 1.5, -3.8), Vector3(0, 1.2, 0), 50.0, 0.0],
	"kruip": [1.0, 1.0, 3.0, false, false, Vector3(2.4, 1.2, -3.0), Vector3(0, 0.7, -0.3), 50.0, 1.0],
	"gil": [1.0, 1.0, 0.0, false, true, Vector3.INF, Vector3.ZERO, 75.0, 0.0],
}


func _ready() -> void:
	var out := "shots/studio"
	var only: PackedStringArray = []
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--uit="):
			out = a.trim_prefix("--uit=")
		if a.begins_with("--alleen="):
			only = a.trim_prefix("--alleen=").split(",")
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("res://" + out))
	get_window().size = Vector2i(720, 900)
	var env := WorldEnvironment.new()
	env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR
	env.environment.background_color = Color(0.045, 0.05, 0.055)
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.environment.ambient_light_color = Color(0.5, 0.6, 0.7)
	env.environment.ambient_light_energy = 0.18
	env.environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	add_child(env)
	var floor_mi := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(20, 20)
	floor_mi.mesh = pm
	var fm := StandardMaterial3D.new()
	fm.albedo_color = Color(0.25, 0.25, 0.24)
	floor_mi.material_override = fm
	add_child(floor_mi)
	var cam := Camera3D.new()
	cam.near = 0.03
	add_child(cam)
	var lamp := SpotLight3D.new()
	lamp.light_energy = 7.0
	lamp.light_color = Color(1.0, 0.96, 0.88)
	lamp.spot_range = 12.0
	lamp.spot_angle = 38.0
	lamp.shadow_enabled = true
	add_child(lamp)
	for nm: String in SHOTS:
		if not only.is_empty() and not only.has(nm):
			continue
		var s: Array = SHOTS[nm]
		seed(4)
		var m := MonsterBody.new()
		add_child(m)
		m.set_unfold(s[0])
		m.agitated = s[1]
		m.counting = s[3]
		m.screaming = s[4]
		for i in 90:
			m._crawl_target = s[8]
			m._crawl_t = 9.0
			m._twitch_t = 9.0
			m._hold = 0.0
			m.animate(1.0 / 30.0, s[2])
			if s[4]:
				m.face_target = Vector3(0, 1.62, -2.0)
		var from: Vector3 = s[5]
		var to: Vector3 = s[6]
		if s[4]:
			to = m.mouth_position()
			from = to + (m.face_target - to).normalized() * 0.36
			m.face_target = from
			m.animate(0.01, 0.0)
			to = m.mouth_position()
		cam.fov = s[7]
		cam.look_at_from_position(from, to, Vector3.UP)
		lamp.look_at_from_position(from + Vector3(0.12, 0.10, 0.0), to, Vector3.UP)
		lamp.light_energy = 0.35 if from.distance_to(to) < 1.0 else 3.0
		for i in 4:
			await get_tree().process_frame
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("res://%s/%s.png" % [out, nm])
		m.queue_free()
	get_tree().quit()
