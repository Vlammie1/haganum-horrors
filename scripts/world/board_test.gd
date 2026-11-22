class_name BoardTest
extends RefCounted
## Test van het benoembord en het zitten (--boardtest, zonder beeld): 103 en 104 hebben een
## benoembord met de juiste tekst en een font met alle tekens, E zet het bord aan, tekenen blijft
## per pagina bewaard, bladeren en wissen werken, je loopt niet weg terwijl je tekent, Esc stopt
## zonder pauzemenu. Daarna: naar een stoel kijken, E, zithoogte, WASD om op te staan op een
## vrije plek, en E om weer op te staan.


static func run(main: Node) -> void:
	var tree := main.get_tree()
	var player: Player = main.get("player")
	var fails: PackedStringArray = []
	var ok := func(cond: bool, what: String):
		print(("  ok    " if cond else "  FOUT  ") + what)
		if not cond:
			fails.append(what)
	for i in 5:
		await tree.physics_frame

	# --- borden in 103 en 104
	var boards := {}
	for n in tree.get_nodes_in_group("benoemborden"):
		boards[(n as AnnotateBoard).text_id] = n
	ok.call(boards.has("grieks") and boards.has("latijn"), "benoemborden: %s" % ", ".join(PackedStringArray(boards.keys())))
	for id: String in boards:
		var b: AnnotateBoard = boards[id]
		var missing := ""
		for t: String in AnnotateBoard.TEXTS[id]["paginas"]:
			for k in t.length():
				var code := t.unicode_at(k)
				if code > 32 and not b.canvas.serif.has_char(code) and missing.length() < 12:
					missing += t[k]
		ok.call(missing == "", "%s: font heeft alle tekens%s" % [id, "" if missing == "" else " (mist " + missing + ")"])
		ok.call(b.page_count() >= 3, "%s: %d pagina's" % [id, b.page_count()])
	var board: AnnotateBoard = boards.get("latijn")
	if board == null:
		_end(tree, fails)
		return

	# --- voor het bord staan en E drukken
	var fwd := -board.global_basis.z
	var spot := board.global_position - fwd * 1.5
	spot.y = board.global_position.y - 1.55 + 0.05
	player.global_position = spot
	player.rotation.y = atan2(-fwd.x, -fwd.z)
	player.look_at_yaw_pitch(rad_to_deg(player.rotation.y), -3.0)
	for i in 4:
		await tree.physics_frame
	player._ray.force_raycast_update()
	player._update_focus()
	ok.call(player._focus == board and player._prompt == "Bord gebruiken", "voor het bord: %s" % player._prompt)
	await _tap(tree, "interact")
	await tree.process_frame
	ok.call(board.active and player.board == board, "E zet het bord aan")

	# --- tekenen, bladeren, wissen
	var c := board.canvas
	var r := c.word_rect(0, 0)
	c.press(r.position + Vector2(0, r.size.y * 0.5))
	c.drag(r.get_center())
	c.drag(r.end - Vector2(0, r.size.y * 0.5))
	c.release()
	ok.call((board.strokes[0] as Array).size() == 1 and ((board.strokes[0][0]["pts"]) as PackedVector2Array).size() >= 2, "markering op pagina 1")
	c.press(c._buttons["volgende"].get_center())
	c.release()
	ok.call(board.page == 1, "volgende pagina")
	c.press(c._buttons["pen"].get_center())
	c.press(c._buttons["kleur3"].get_center())
	c.press(Vector2(700, 400))
	c.drag(Vector2(820, 404))
	c.release()
	ok.call((board.strokes[1] as Array).size() == 1 and int(board.strokes[1][0]["tool"]) == AnnotateBoard.PEN and int(board.strokes[1][0]["col"]) == 3, "groene penstreep op pagina 2")
	c.press(c._buttons["terug"].get_center())
	ok.call(board.page == 0 and (board.strokes[0] as Array).size() == 1, "terug: pagina 1 met de markering")
	c.press(c._buttons["volgende"].get_center())
	c.press(c._buttons["wissen"].get_center())
	ok.call((board.strokes[1] as Array).is_empty() and (board.strokes[0] as Array).size() == 1, "wissen wist alleen deze pagina")

	# --- niet weglopen tijdens het tekenen
	var p0 := player.global_position
	Input.action_press("move_forward")
	await tree.create_timer(0.5).timeout
	Input.action_release("move_forward")
	ok.call(player.global_position.distance_to(p0) < 0.05, "blijft staan tijdens het tekenen")

	# --- Esc stopt, zonder pauzemenu
	await _tap(tree, "ui_cancel")
	await tree.process_frame
	await tree.process_frame
	ok.call(not board.active and player.board == null and main.get("_pause") == null, "Esc stopt het tekenen (geen pauzemenu)")

	# --- zitten: kijk naar een stoel in hetzelfde lokaal
	var near := SeatSet.nearest_seat(tree, board.global_position - fwd * 4.0)
	ok.call(not near.is_empty(), "stoelen in het lokaal")
	if near.is_empty():
		_end(tree, fails)
		return
	var ss: SeatSet = near[0]
	var seat := ss.seat_global(int(near[1]))
	var back := seat.basis.z
	player.global_position = seat.origin + back * 1.3 + Vector3.UP * 0.05
	var to := seat.origin + Vector3.UP * 0.5 - (player.global_position + Vector3.UP * Player.STAND_EYE)
	player.rotation.y = atan2(-to.x, -to.z)
	player.look_at_yaw_pitch(rad_to_deg(player.rotation.y), rad_to_deg(atan2(to.y, Vector2(to.x, to.z).length())))
	player.head.position.y = Player.STAND_EYE
	await tree.physics_frame
	player._ray.force_raycast_update()
	player._update_focus()
	ok.call(player._prompt == "Gaan zitten", "naar een stoel kijken: %s" % player._prompt)
	await _tap(tree, "interact")
	await tree.create_timer(1.2).timeout
	var eye := player.camera.global_position.y - seat.origin.y
	ok.call(player.seated and absf(eye - Player.SIT_EYE) < 0.06, "zit (oog %.2f m)" % eye)
	ok.call((-player.global_basis.z).dot(-seat.basis.z) > 0.95, "kijkt naar voren")
	ok.call(player.stealth_factor() >= 1.0, "zittend gewoon zichtbaar")
	Input.action_press("move_forward")
	await tree.create_timer(0.3).timeout
	Input.action_release("move_forward")
	await tree.physics_frame
	var free := not player.test_move(player.global_transform, Vector3.ZERO)
	var d := Vector2(player.global_position.x - seat.origin.x, player.global_position.z - seat.origin.z).length()
	ok.call(not player.seated and free and d < 3.0 and absf(player.global_position.y - seat.origin.y) < 0.3, "WASD: opgestaan op een vrije plek (%.2f m van de stoel)" % d)
	player.sit(seat)
	await tree.create_timer(0.5).timeout
	await _tap(tree, "interact")
	await tree.physics_frame
	ok.call(not player.seated, "E: weer opgestaan")
	_end(tree, fails)


## Een toets indrukken en loslaten, en wachten tot het spel hem verwerkt heeft.
static func _tap(tree: SceneTree, action: String) -> void:
	for pressed in [true, false]:
		var ev := InputEventAction.new()
		ev.action = action
		ev.pressed = pressed
		Input.parse_input_event(ev)
		for i in 3:
			await tree.process_frame


static func _end(tree: SceneTree, fails: PackedStringArray) -> void:
	print("BORD: %s" % ("GOED" if fails.is_empty() else "FOUT (%d)" % fails.size()))
	tree.quit(0 if fails.is_empty() else 1)
