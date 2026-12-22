class_name MonsterTest
extends RefCounted
## --monstertest (zonder beeld): de regels rond het monster die je niet ziet maar wel merkt.
##   - je hart bonst al voordat je het monster kunt horen
##   - het monster laat een dichte lokaaldeur dicht en blijft ervoor luisteren
##   - zit het je achterna, dan ramt het de deur open
##   - gluren door de kier met je lamp aan, vlak voor het monster: het ziet je
##   - als kind staat het stil te tellen; schijn je erop, dan vouwt het zich open en jaagt het
##   - klaar met tellen: het vouwt zich vanzelf open en gaat verder
##   - het zet stappen na jouw stappen, en heeft alle nabootsgeluiden
##   - er staan ramen open (wind), en na de stroomstoring springen lampen soms aan
## Eindigt met "MONSTER: GOED" of "MONSTER: FOUT (n)".


static func run(main: Node) -> void:
	var tree := main.get_tree()
	Engine.time_scale = 2.0
	await tree.create_timer(1.5).timeout
	var fails: PackedStringArray = []
	var ok := func(cond: bool, what: String):
		print(("  ok    " if cond else "  FOUT  ") + what)
		if not cond:
			fails.append(what)
	var director: Director = main.get("director")
	var player: Player = main.get("player")
	var builder: BuildingBuilder = main.get("builder")
	var map := player.get_world_3d().navigation_map
	var mon: Teacher = null
	for t in director.teachers:
		t.state = Teacher.State.SCRIPTED
		t._has_target = false
		if t.monster:
			mon = t
	if mon == null:
		for who in director.characters:
			if bool(director.characters[who].get("monster", false)):
				mon = director._spawn(director.characters[who], Vector3(0, -40, 0))
	mon.state = Teacher.State.SCRIPTED
	director.classify_doors()
	# niet gepakt worden: alleen kijken wat het monster doet
	var caught := [""]
	Events.caught.connect(func(n: String, p: String):
		if caught[0] == "":
			caught[0] = "%s/%s" % [n, p])

	# --- een lokaaldeur aan een gang, met een stuk gang ervoor en vloer erachter
	var door: Door = null
	var outside := Vector3.INF
	var inside := Vector3.INF
	for d in builder.doors:
		if d.monster_route or d.locked or d.kickable or d.exit:
			continue
		var n := d.global_transform.basis.z
		for sgn: float in [1.0, -1.0]:
			var a := NavigationServer3D.map_get_closest_point(map, d.global_position + n * sgn * 3.0)
			var b := NavigationServer3D.map_get_closest_point(map, d.global_position - n * sgn * 3.5)
			var a_type := director.room_type_at(a + Vector3.UP * 0.5)
			if a_type in ["corridor", "hall"] and a.distance_to(d.global_position) < 3.6 and b.distance_to(d.global_position) < 4.0 and absf(a.y - d.global_position.y) < 0.3 and absf(b.y - d.global_position.y) < 0.3 and director._reachable(a, b, []):
				door = d
				outside = a
				inside = b
				break
		if door != null:
			break
	ok.call(door != null, "lokaaldeur aan een gang gevonden (%s)" % (door.id if door != null else "geen"))
	if door == null:
		_finish(tree, fails)
		return
	ok.call(not door.is_open and not door.monster_route, "lokaaldeur dicht, het monster opent hem niet zelf")

	# --- hartslag voordat je het monster hoort: monster op 36 m (buiten gehoorsafstand), rustig
	player.global_position = outside + Vector3.UP * 0.05
	player.frozen = true
	var far := Vector3.INF
	for k in 24:
		var cand := NavigationServer3D.map_get_closest_point(map, outside + Vector3.FORWARD.rotated(Vector3.UP, TAU * k / 24.0) * 35.0)
		var dd := cand.distance_to(outside)
		if dd > 33.0 and dd < 38.0 and absf(cand.y - outside.y) < 1.0:
			far = cand
			break
	if far == Vector3.INF:
		far = outside + Vector3(0, 0, 36.0)
	mon.global_position = far + Vector3.UP * 0.1
	mon.release(Teacher.State.PATROL)
	mon._wait = 999.0
	mon.ignore_player = 999.0
	director.fear = 0.0
	var w := 0.0
	while w < 12.0:
		await tree.physics_frame
		w += main.get_physics_process_delta_time()
	var dist := mon.global_position.distance_to(player.global_position)
	var bs: BodySounds = director._body_sounds
	ok.call(director.fear > 0.05 and bs.heart_level > 0.0, "op %.0f m: je hart bonst al (angst %.2f, hart %.2f)" % [dist, director.fear, bs.heart_level])
	ok.call(dist > 34.0, "en het monster is nog buiten gehoorsafstand (34 m)")
	mon.global_position = NavigationServer3D.map_get_closest_point(map, outside + (far - outside).normalized() * 10.0) + Vector3.UP * 0.1
	w = 0.0
	while w < 8.0:
		await tree.physics_frame
		w += main.get_physics_process_delta_time()
	ok.call(director.fear > 0.5 and bs.heart_level > 0.4, "op 10 m: angst %.2f, hart %.2f" % [director.fear, bs.heart_level])

	# --- patrouille: naar een punt achter de dichte deur. Het blijft voor de deur staan.
	player.global_position = Vector3(0, -50, 0)
	mon.ignore_player = 999.0
	mon.global_position = outside + Vector3.UP * 0.1
	mon.release(Teacher.State.PATROL)
	mon._wait = 999.0
	mon.go_to(inside)
	var listened := false
	w = 0.0
	while w < 6.0:
		await tree.physics_frame
		w += main.get_physics_process_delta_time()
		if mon._listen_door == door:
			listened = true
	var side_out := signf((outside - door.global_position).dot(door.global_transform.basis.z))
	var side_now := signf((mon.global_position - door.global_position).dot(door.global_transform.basis.z))
	ok.call(not door.is_open and side_now == side_out, "rondzwervend: de deur blijft dicht en het monster blijft op de gang")
	ok.call(listened, "het blijft voor de deur staan luisteren")

	# --- jacht: jij achter de dichte deur, het monster zit je achterna: het ramt hem open
	player.global_position = inside + Vector3.UP * 0.05
	mon.global_position = outside + Vector3.UP * 0.1
	mon._listen_door = null
	mon.ignore_player = 0.0
	mon.release(Teacher.State.CHASE)
	mon.awareness = 1.5
	mon.last_seen = inside
	mon.go_to(inside)
	director.over = true
	w = 0.0
	while w < 8.0 and not door.is_open:
		await tree.physics_frame
		w += main.get_physics_process_delta_time()
	ok.call(door.is_open, "achtervolgd: het monster ramt de lokaaldeur open (na %.1f s)" % w)
	director.over = false

	# --- gluren met licht aan, met het monster vlak voor de kast
	var spot: HideSpot = null
	var front_pt := Vector3.INF
	for h in builder.hides:
		var hs := h as HideSpot
		var fwd := hs.exit_position() - hs.global_position
		fwd.y = 0.0
		var cand := NavigationServer3D.map_get_closest_point(map, hs.global_position + fwd.normalized() * 3.0)
		if cand.distance_to(hs.global_position + fwd.normalized() * 3.0) < 0.4:
			spot = hs
			front_pt = cand
			break
	ok.call(spot != null, "kast met vrije ruimte ervoor gevonden")
	if spot != null:
		mon.state = Teacher.State.SCRIPTED
		mon._has_target = false
		mon.global_position = Vector3(0, -40, 0)
		player.frozen = false
		player.global_position = spot.exit_position() + Vector3.UP * 0.05
		await tree.physics_frame
		spot.interact(player)
		mon.global_position = front_pt + Vector3.UP * 0.1
		var look := spot.global_position - mon.global_position
		mon.rotation.y = atan2(-look.x, -look.z)
		mon.awareness = 0.0
		mon.ignore_player = 0.0
		mon._closet_target = null
		mon.release(Teacher.State.PATROL)
		mon._wait = 999.0
		player.toggle_flashlight()
		Input.action_press("peek")
		var spotted := false
		w = 0.0
		while w < 5.0 and not spotted:
			await tree.physics_frame
			w += main.get_physics_process_delta_time()
			spotted = mon._closet_target == spot
		Input.action_release("peek")
		mon.state = Teacher.State.SCRIPTED
		mon._has_target = false
		mon._closet_target = null
		player.toggle_flashlight()
		ok.call(spotted, "gluren met licht aan, monster vlak voor de kast: het ziet je (na %.1f s)" % w)
		spot.interact(player)

	# --- verstoppertje: als kind bij de muur, met je lamp erop
	var mb := mon._body as MonsterBody
	director.over = true
	player.global_position = Vector3(0, -50, 0)
	mon.global_position = outside + Vector3.UP * 0.1
	mon.release(Teacher.State.PATROL)
	mon.ignore_player = 0.0
	mon._closet_target = null
	mon._listen_door = null
	ok.call(mon.hide_as_child(true) and mb.unfold == 0.0, "het klapt in tot een kind")
	var stood := mon.global_position
	await _wait(main, 3.0)
	ok.call(mon.hiding and mon.global_position.distance_to(stood) < 0.05 and mon._voice._count_n >= 1, "het staat stil te tellen (bij %d)" % mon._voice._count_n)
	var spot_pt := Vector3.INF
	for k in 16:
		var c := NavigationServer3D.map_get_closest_point(map, stood + Vector3.FORWARD.rotated(Vector3.UP, TAU * k / 16.0) * 5.0)
		if c.distance_to(stood) > 4.0 and c.distance_to(stood) < 6.0:
			player.global_position = c + Vector3.UP * 0.05
			await tree.physics_frame
			if mon._free_line(stood + Vector3.UP * 1.1):
				spot_pt = c
				break
	ok.call(spot_pt != Vector3.INF, "plek op 5 m met vrij zicht")
	player.frozen = true
	# het neerkomen van de speler is te horen: daarna opnieuw laten inklappen
	await _wait(main, 1.0)
	mon.hiding = false
	mon.unfolding = false
	mon.release(Teacher.State.PATROL)
	mon.awareness = 0.0
	mon.hide_as_child(true)
	await _wait(main, 2.0)
	ok.call(mon.hiding, "in het donker op 5 m merkt het je niet")
	var dir := stood - player.global_position
	player.look_at_yaw_pitch(rad_to_deg(atan2(-dir.x, -dir.z)), -8.0)
	if not player.light_visible():
		player.toggle_flashlight()
	w = 0.0
	while w < 4.0 and not mon.unfolding:
		await tree.physics_frame
		w += main.get_physics_process_delta_time()
	ok.call(mon.unfolding, "met je lamp erop vouwt het zich open (na %.1f s)" % w)
	w = 0.0
	while w < 6.0 and mon.unfolding:
		await tree.physics_frame
		w += main.get_physics_process_delta_time()
	ok.call(mb.unfold >= 1.0 and w > 2.0 and mon.state == Teacher.State.CHASE, "na %.1f s staat het er helemaal en jaagt het" % w)
	if player.light_visible():
		player.toggle_flashlight()
	player.frozen = false
	player.global_position = Vector3(0, -50, 0)
	mon.global_position = outside + Vector3.UP * 0.1
	mon.release(Teacher.State.PATROL)
	mon.awareness = 0.0
	mon.hide_as_child(true)
	mon._voice._count_n = 9
	mon._voice._count_t = 0.0
	await _wait(main, 11.0)
	ok.call(not mon.hiding and not mon.unfolding and mb.unfold >= 1.0, "klaar met tellen: het vouwt zich vanzelf open")

	# --- nabootsen
	var missing: PackedStringArray = []
	for nm in ["tel_1", "tel_10", "hallo", "iemand", "juf", "huis", "gezien", "ikkom", "knak_1", "knak_4"]:
		if MonsterVoice.load_wav("nablijver_" + nm) == null:
			missing.append(nm)
	ok.call(missing.is_empty(), "alle stemmen en knakken laden %s" % str(missing))
	mon.release(Teacher.State.PATROL)
	mon._wait = 999.0
	await _wait(main, 0.2)
	mon._voice._echo_player.stream = null
	Events.player_step.emit("step_tile")
	await _wait(main, 0.6)
	ok.call(mon._voice._echo_player.stream == null, "buiten zo'n tijdje geen echo van je stappen")
	mon._voice._echo_left = 9.0
	Events.player_step.emit("step_tile")
	await _wait(main, 0.6)
	ok.call(mon._voice._echo_player.stream != null, "een stap van jou krijgt een echo")
	mon.state = Teacher.State.SCRIPTED
	mon._has_target = false
	director.over = false

	# --- open ramen en lampen
	var windows := main.find_children("*", "OpenWindow", true, false)
	ok.call(windows.size() >= 4, "open ramen met wind (%d)" % windows.size())
	Events.blackout.emit()
	await tree.create_timer(2.0).timeout
	var flared := false
	for i in 40:
		director._light_t = 0.0
		director._light_events(0.016)
		for l in builder.lights:
			if l.flaring():
				flared = true
		if flared:
			break
		player.global_position = builder.lights[randi() % builder.lights.size()].global_position + Vector3.DOWN * 2.0
		await tree.physics_frame
	ok.call(flared, "na de stroomstoring springt een lamp sputterend even aan")
	_finish(tree, fails)


static func _wait(main: Node, seconds: float) -> void:
	var t := 0.0
	while t < seconds:
		await main.get_tree().physics_frame
		t += main.get_physics_process_delta_time()


static func _finish(tree: SceneTree, fails: PackedStringArray) -> void:
	print("MONSTER: %s" % ("GOED" if fails.is_empty() else "FOUT (%d)" % fails.size()))
	tree.quit(0 if fails.is_empty() else 1)
