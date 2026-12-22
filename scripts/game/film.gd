class_name Film
extends RefCounted
## Korte gefilmde scènes met het monster, om te laten zien hoe het eruitziet en klinkt.
## Opnemen met de Movie Maker van Godot (beeld en geluid), bijvoorbeeld:
##   Godot --path . --write-movie film.avi --fixed-fps 30 --resolution 1280x720 -- --film=achtervolging
## Soorten: "achtervolging" (het monster ziet je, jaagt, je rent weg, het pakt je),
## "verscheuren" (het monster grijpt een docent en scheurt hem uiteen) en "openvouwen" (je vindt
## in het donker een kind dat staat te tellen).
## De scène speelt in de lange gang langs 001-006 op de begane grond, met de gewone lampen aan
## (openvouwen: na de stroomstoring).

const GANG_Z := 22.25


static func run(main: Node, kind: String) -> void:
	var tree := main.get_tree()
	var director = main.director
	var player = main.player
	# zwart tot alles op zijn plek staat, zodat de film niet op de zolder begint
	main.hud.set_fade(1.0)
	await tree.create_timer(0.5).timeout
	# geen andere docenten in beeld
	for t in director.teachers:
		if is_instance_valid(t):
			t.queue_free()
	director.teachers.clear()
	var map: RID = main.get_world_3d().navigation_map
	var mon_def: Dictionary = {}
	var human_def: Dictionary = {}
	for who in director.characters:
		var c: Dictionary = director.characters[who]
		if bool(c.get("monster", false)):
			mon_def = c
		elif String(c.get("id", "")) == "vos":
			human_def = c
	if kind == "openvouwen":
		await _unfold(main, tree, director, player, map, mon_def)
	elif kind == "verscheuren":
		await _tear(main, tree, director, player, map, mon_def, human_def)
	else:
		await _chase(main, tree, director, player, map, mon_def)
	tree.quit(0)


static func _floor(map: RID, x: float) -> Vector3:
	return NavigationServer3D.map_get_closest_point(map, Vector3(x, 0.0, GANG_Z))


## Kijk vanaf de speler naar een punt (draait het lichaam en kantelt het hoofd).
static func _aim(player, target: Vector3, weight := 1.0) -> void:
	var eye: Vector3 = player.camera.global_position
	var d := target - eye
	var yaw := atan2(-d.x, -d.z)
	var pitch := atan2(d.y, Vector2(d.x, d.z).length())
	player.rotation.y = lerp_angle(player.rotation.y, yaw, weight)
	player._pitch = lerpf(player._pitch, pitch, weight)
	player.head.rotation.x = player._pitch


## In het donker loop je met je lamp op een kind af dat bij de muur staat te tellen.
static func _unfold(main: Node, tree: SceneTree, director, player, map: RID, mon_def: Dictionary) -> void:
	Events.blackout.emit()
	player.global_position = _floor(map, 51.0) + Vector3.UP * 0.05
	player.flashlight.visible = false
	var m = director._spawn(mon_def, _floor(map, 44.0))
	m.ignore_player = 0.0
	# anders hoort het je stappen en vouwt het zich al van ver open
	m.hearing = 0.0
	m.release(Teacher.State.PATROL)
	m.hide_as_child(true)
	m._voice._count_n = 6
	m._voice._count_t = 1.2
	_aim(player, m.global_position + Vector3(0, 0.2, -1.2))
	await tree.create_timer(1.2).timeout
	player.flashlight.visible = true
	main.hud.set_fade(0.0)
	director.over = false
	var t := 0.0
	while t < 14.0 and not director.over:
		var dt: float = main.get_physics_process_delta_time()
		var d: float = m.global_position.distance_to(player.global_position)
		# eerst langs hem heen schijnen, dan op hem; het lijf wordt langer, dus omhoog kijken
		var up := lerpf(0.9, 1.9, m._body.unfold)
		var look: Vector3 = m.global_position + (Vector3(0, 0.1, -0.9) if m.hiding and d > 4.2 else Vector3.UP * up)
		_aim(player, look, 0.06)
		if m.hiding:
			m._lit_t = 0.0 if d > 3.5 else m._lit_t
			if d > 3.3:
				player.global_position.x -= 1.1 * dt
				player.head.position.y = player.STAND_EYE + sin(t * 7.0) * 0.02
		elif m.unfolding:
			player.global_position.x += 0.35 * dt
		await tree.physics_frame
		t += dt
	await tree.create_timer(1.6).timeout


## Het monster staat verderop in de gang, ziet je en komt eraan.
## Je kijkt, rent weg, kijkt achterom en dan heeft het je.
static func _chase(main: Node, tree: SceneTree, director, player, map: RID, mon_def: Dictionary) -> void:
	player.global_position = _floor(map, 52.0) + Vector3.UP * 0.05
	player.flashlight.visible = true
	var m = director._spawn(mon_def, _floor(map, 39.0))
	m.state = Teacher.State.SCRIPTED
	m.rotation.y = PI * 0.5   # kijkt naar het oosten, naar de speler
	m.force_agitated = 1.0
	_aim(player, m.global_position + Vector3.UP * 1.9)
	await tree.create_timer(0.3).timeout
	main.hud.set_fade(0.0)
	var t := 0.0
	# 1. stilstaan en kijken: het monster staat verderop in de gang
	while t < 1.8:
		_aim(player, m.global_position + Vector3.UP * 1.9, 0.2)
		await tree.process_frame
		t += main.get_process_delta_time()
	# 2. het jaagt
	director.over = false
	m.release(Teacher.State.CHASE)
	m.ignore_player = 0.0
	m.awareness = 1.5
	m.last_seen = player.global_position
	m.go_to(player.global_position)
	if m._voice != null:
		m._voice.growl()
	var caught := [false]
	Events.caught.connect(func(_n, _p): caught[0] = true, CONNECT_ONE_SHOT)
	t = 0.0
	while t < 0.9:
		_aim(player, m.global_position + Vector3.UP * 1.9, 0.25)
		m.last_seen = player.global_position
		await tree.physics_frame
		t += main.get_physics_process_delta_time()
	# 3. omdraaien en wegrennen naar het oosten
	t = 0.0
	var run_dir := Vector3(1, 0, 0)
	while t < 3.6 and not caught[0]:
		var turn := clampf(t / 0.45, 0.0, 1.0)
		_aim(player, player.camera.global_position + run_dir * 10.0 + Vector3.DOWN * 0.6, 0.15 + turn * 0.4)
		if t > 0.3:
			player.global_position += run_dir * 4.3 * main.get_physics_process_delta_time()
			player.head.position.y = player.STAND_EYE + sin(t * 15.0) * 0.035
		m.last_seen = player.global_position
		m.go_to(player.global_position)
		await tree.physics_frame
		t += main.get_physics_process_delta_time()
	# 4. achterom kijken terwijl je doorloopt: het is er al
	t = 0.0
	while t < 4.0 and not caught[0]:
		_aim(player, m.global_position + Vector3.UP * 1.8, 0.22)
		player.global_position += run_dir * 2.2 * main.get_physics_process_delta_time()
		m.last_seen = player.global_position
		m.go_to(player.global_position)
		await tree.physics_frame
		t += main.get_physics_process_delta_time()
	# het schrikmoment loopt via de gewone game-over (Director._game_over); daarna stoppen
	await tree.create_timer(2.6).timeout


## Je staat verderop in de gang, Meneer Vos staat tussen jou en het monster in.
## Het monster stormt op hem af, tilt hem op en scheurt hem uiteen.
static func _tear(main: Node, tree: SceneTree, director, player, map: RID, mon_def: Dictionary, human_def: Dictionary) -> void:
	player.global_position = _floor(map, 57.0) + Vector3.UP * 0.05
	var t_pos := _floor(map, 52.5)
	var victim = director._spawn(human_def, t_pos)
	victim.state = Teacher.State.SCRIPTED
	victim.rotation.y = -PI * 0.5   # kijkt naar de speler
	var m = director._spawn(mon_def, _floor(map, 41.0))
	m.state = Teacher.State.SCRIPTED
	m.rotation.y = PI * 0.5
	director.over = false
	player.frozen = true
	_aim(player, victim.global_position + Vector3.UP * 1.5)
	await tree.create_timer(0.3).timeout
	main.hud.set_fade(0.0)
	var t := 0.0
	# 1. de docent staat in de gang en kijkt jouw kant op; achter hem in het donker het monster
	while t < 2.2:
		_aim(player, victim.global_position + Vector3.UP * 1.5, 0.3)
		await tree.process_frame
		t += main.get_process_delta_time()
	# 2. het monster grijpt hem (Director.eat doet de hele aanval)
	director.eat(m, victim)
	t = 0.0
	while t < 7.5:
		var look_at: Vector3 = m.global_position + Vector3.UP * 1.6
		if is_instance_valid(victim):
			look_at = look_at.lerp(victim.global_position + Vector3.UP * 1.3, 0.5)
		_aim(player, look_at, 0.12)
		if OS.get_cmdline_user_args().has("--verbose") and Engine.get_process_frames() % 30 == 0:
			print("FILM t %.1f docent %s monster %s vis %s state %d" % [t, victim.global_position if is_instance_valid(victim) else "weg", m.global_position, m.visible, m.state])
		await tree.process_frame
		t += main.get_process_delta_time()
