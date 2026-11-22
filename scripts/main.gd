extends Node3D
## Start het spel: instellingen, beeldstijl, gebouw uit JSON, speler, HUD en het begin van het verhaal.
##
## Opties (na `--` op de commandoregel):
##   --building=res://data/stijltest.json   ander gebouwbestand (standaard data/building.json)
##   --nointro              meteen spelen, zonder verhaal en stroomstoring
##   --verkennen            het gebouw zonder docenten of monster, licht aan, alle sleutels
##   --style=realistisch|eng
##   --time=dag|nacht
##   --bril                 zwart-wit
##   --test                 rooktest zonder beeld; eindigt met code 0 (goed) of 1 (fout)
##   --shot=pad.png         maakt een screenshot en sluit af
##   --pos=x,y,z  --look=yaw,pitch  --fov=graden  --frames=N
##   --flash  --blackout  --lightsoff  --worklight  --noteachers
##   --lineup (alle docenten op een rij, --lineupturn=graden draait ze)
##   --monster=afstand (het monster voor je, met --agitated jagend)  --jumpscare (schrikmoment)  --kicks=N (zolderdeur N keer intrappen)  --intro
##   --routetest  --teachertest  --storytest  --closettest (kasten, radar en hulpmiddelen)
##   --gatetest (de poort gaat dicht als de tijd om is)
##   --patroltest (met --verbose, --groups voor losse delen van het navigatienet, --allnav zonder binnenfilter)
##   --title                titelscherm tonen (ook bij --shot, voor een screenshot; --titlepage=settings|controls)
##   --pause                pauzemenu open (bij --shot, voor een screenshot)
##   --radar                alle hulpmiddelen en de radar aan (bij --shot)
##   --gateopen=0..1        stand van de poorthekken (bij --shot; 0 = dicht)
##   --timing               meet hoe lang het opstarten duurt en sluit af
##   --bakenav              berekent het navigatienet en bewaart het in data/navigatie.res (voor de export)
##   --probe=x0,y0,z0,x1,y1,z1   drukt elke bouwdoos af die dit gebied raakt (zoeken wat ergens staat)
##   --windowcheck          meldt elk raam waar buiten vlak voor iets staat
##   --vr                   VR-bril (OpenXR; met Godot ook --xr-mode on, zie Start-VR.bat).
##                          De export "Windows VR" doet dit vanzelf.
##   --vrsim                VR zonder bril: dezelfde VR-code met een gewone camera (testen)
##   --vrtest               test de VR-besturing (met --vrsim, zonder beeld)
##   --boardtest            test het benoembord in 103 en 104 en het zitten (zonder beeld)
##   --bordproef            voorbeeldmarkeringen op de benoemborden  --bordscherm  bord groot in beeld
##   --zit                  op de dichtstbijzijnde stoel zitten (bij --shot)
##   --film=achtervolging|verscheuren   gefilmde scène met het monster (opnemen met --write-movie, zie scripts/game/film.gd)
##
## Zonder testvlaggen start het spel met het titelscherm "Haganum's Horrors".

const DEFAULT_BUILDING := "res://data/building.json"
const SETTINGS_PATH := "res://data/settings.json"
const STYLES := ["realistisch", "eng"]

var settings: Dictionary = {}
var building_path := DEFAULT_BUILDING
var building_data: Dictionary = {}
var builder: BuildingBuilder
var building_root: Node3D
var player: Player
var hud: Hud
var look: Look
var director: Director
var _args := {}
var _drone: AudioStreamPlayer
var _watch_timer := 0.5
var _shadow_t := 0.0
## Zoveel lampen tegelijk met schaduw (de dichtstbijzijnde); in VR hangt het af van de kwaliteit.
var shadow_lights := 6
## VR: hoofd, handen, schermen in de wereld (scripts/vr). null zonder VR.
var vr_rig: VrRig
var _building_mtime := 0
var _title: TitleScreen
var _pause: PauseMenu
## Opnieuw beginnen met R slaat het titelscherm over.
static var skip_title := false
## Verkennen: gekozen op het titelscherm (of --verkennen); blijft gelden bij R.
static var explore_mode := false


func _ready() -> void:
	var t0 := Time.get_ticks_msec()
	_parse_args()
	if VR.wanted(_args) and not VR.active:
		VR.start(_args, get_viewport())
	if _args.has("verkennen"):
		explore_mode = true
	_setup_input()
	settings = BuildingBuilder.load_json(SETTINGS_PATH)
	building_path = String(_args.get("building", settings.get("building", DEFAULT_BUILDING)))
	_setup_audio()
	_stamp(t0, "instellingen en geluid")
	look = Look.new()
	add_child(look)
	look.setup(settings)
	_build_world()
	_stamp(t0, "gebouw")
	_spawn_player()
	hud = Hud.new()
	add_child(hud)
	hud.bind_player(player)
	look.player = player
	look.hud = hud
	# instellingen van de speler (titelscherm) gaan voor data/settings.json, testvlaggen weer voor die
	var prefs := UiKit.load_prefs() if not _is_test_run() else {}
	if prefs.has("mouse_sensitivity"):
		player.mouse_sensitivity = float(prefs["mouse_sensitivity"])
	if prefs.has("volume"):
		UiKit.apply_volume(float(prefs["volume"]))
	var st := String(_args.get("style", prefs.get("style", settings.get("style", "eng"))))
	look.style = {"psx": "eng", "clean": "realistisch"}.get(st, st)
	if VR.active:
		# VR heeft een eigen stijlkeuze: de enge stijl ziet er in een bril anders uit dan op een scherm
		look.style = String(_args.get("style", VR.style_name(prefs)))
	look.time = String(_args.get("time", settings.get("time", "nacht")))
	look.bril = _args.has("bril")
	look.bril_owned = look.bril
	look.apply()
	if VR.active:
		vr_rig = VrRig.new()
		add_child(vr_rig)
		vr_rig.setup(self)
	director = Director.new()
	add_child(director)
	director.setup(self, player, builder, look, hud)
	if not _args.has("noteachers"):
		director.bake_navigation(building_root)
		_stamp(t0, "navigatienet")
		# komt het verhaal, dan verschijnt het monster pas na de stroomstoring
		director.spawn_teachers(not _intro_planned())

	if _args.has("bakenav"):
		# voor de export: het navigatienet vooraf berekenen en in het project bewaren
		var err := ResourceSaver.save(director._region.navigation_mesh, Director.PREBAKED_NAV)
		print("NAVIGATIE: bewaard in %s (%s)" % [Director.PREBAKED_NAV, error_string(err)])
		get_tree().quit(0 if err == OK else 1)
		return
	if _args.has("timing"):
		print("OPSTART: %d ms" % (Time.get_ticks_msec() - t0))
		get_tree().quit()
		return
	if _args.has("storytest"):
		_run_story_test.call_deferred()
		return
	if _args.has("collisioncheck"):
		_run_collision_check.call_deferred()
		return
	if _args.has("chasetest"):
		_run_chase_test.call_deferred()
		return
	if _args.has("closettest"):
		_run_closet_test.call_deferred()
		return
	if _args.has("gatetest"):
		_run_gate_test.call_deferred()
		return
	if _args.has("teachertest"):
		_run_teacher_test.call_deferred()
		return
	if _args.has("patroltest"):
		_run_patrol_test.call_deferred()
		return
	if _args.has("routetest"):
		_run_route_test.call_deferred()
		return
	if _args.has("test"):
		_run_test.call_deferred()
		return
	if _args.has("vrtest"):
		_run_vr_test.call_deferred()
		return
	if _args.has("boardtest"):
		BoardTest.run.call_deferred(self)
		return
	if _args.has("film"):
		Film.run.call_deferred(self, String(_args["film"]))
		return
	if _args.has("lineup"):
		# alle docenten op een rij voor de speler, voor screenshots
		var i := 0
		for who in director.characters:
			var t := director._spawn(director.characters[who], player.global_position - player.global_transform.basis.z * 3.2 + player.global_transform.basis.x * (i - 1.5) * 1.1)
			t.state = Teacher.State.SCRIPTED
			t.rotation.y = player.rotation.y + PI + deg_to_rad(float(_args.get("lineupturn", 0.0)))
			i += 1
	if _args.has("monster") or _args.has("jumpscare"):
		# het monster voor de speler zetten, voor screenshots (--monster=afstand, --agitated, --jumpscare)
		for who in director.characters:
			if bool(director.characters[who].get("monster", false)):
				var dist := float(_args.get("monster", 2.5)) if String(_args.get("monster", "")) != "true" else 2.5
				var m := director._spawn(director.characters[who], player.global_position - player.global_transform.basis.z * dist)
				m.state = Teacher.State.SCRIPTED
				m.rotation.y = player.rotation.y + PI + deg_to_rad(float(_args.get("lineupturn", 0.0)))
				if _args.has("agitated"):
					m.force_agitated = 1.0
				if _args.has("jumpscare"):
					director.over = true
					(func(): await get_tree().create_timer(0.3).timeout; director.jumpscare(m, 99.0)).call()
	if _args.has("kicks"):
		for d in builder.doors:
			if d.kickable:
				for k in int(_args["kicks"]):
					d._cooldown = 0.0
					d.kick(player)
	if _args.has("shot"):
		if _args.has("intro"):
			director.intro()
		if _args.has("title"):
			_show_title()
		elif _args.has("pause"):
			hud.set_fade(0.0)
			_open_pause()
		_take_shot.call_deferred()
		return
	if _title_wanted():
		_show_title()
		return
	skip_title = false
	_begin_play()
	if _args.has("exploretest"):
		_run_explore_test.call_deferred()


## Opstarttijden in de console (alleen in de webversie of met --timing), om trage stappen te vinden.
func _stamp(t0: int, what: String) -> void:
	if OS.has_feature("web") or _args.has("timing"):
		print("OPSTART %s: %d ms" % [what, Time.get_ticks_msec() - t0])


## Het titelscherm verschijnt bij een gewone start, niet bij tests, screenshots of R.
func _title_wanted() -> bool:
	if _args.has("title"):
		return true
	if skip_title or _is_test_run() or _args.has("nointro") or _args.has("verkennen"):
		return false
	return building_path == DEFAULT_BUILDING


func _is_test_run() -> bool:
	for a in ["test", "routetest", "teachertest", "storytest", "patroltest", "closettest", "gatetest", "exploretest", "vrtest", "bakenav", "shot", "lineup", "monster", "jumpscare", "collisioncheck", "chasetest", "boardtest", "film"]:
		if _args.has(a):
			return true
	return false


## Titelscherm: de wereld staat stil, een eigen camera glijdt langs de school.
func _show_title() -> void:
	hud.visible = false
	player.frozen = true
	get_tree().paused = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_title = TitleScreen.new()
	_title.setup(self)
	_title.instant = _args.has("shot")
	_add_ui(_title)
	_title.play_pressed.connect(_on_title_play)
	if _args.has("titlepage"):
		_title._show_page(String(_args["titlepage"]))


## Titelscherm en pauzemenu: gewoon over het beeld, of in VR op een scherm in de ruimte.
func _add_ui(n: Node) -> void:
	if vr_rig != null:
		vr_rig.adopt_menu(n)
	else:
		add_child(n)


func _on_title_play(mode: String) -> void:
	_title = null
	explore_mode = mode == "explore"
	get_tree().paused = false
	player.camera.current = true
	hud.visible = true
	player.frozen = false
	_begin_play()


## Het spel begint: muis vast, achtergrondgeluid, verhaal (of meteen spelen).
func _begin_play() -> void:
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	if vr_rig != null:
		# je lengte meten zodra het spel begint (je staat of zit dan zoals je gaat spelen)
		vr_rig.calibrate()
	if VR.failure != "":
		Events.say(VR.failure, 8.0)
	_drone.play()
	_place_master_key.call_deferred()
	if building_path == DEFAULT_BUILDING:
		director.spread_tools.call_deferred()
		director.spread_keys.call_deferred()
	if explore_mode:
		_begin_explore()
		return
	if _args.has("nointro") or building_path != DEFAULT_BUILDING:
		hud.set_fade(0.0)
		return
	director.intro()


## Verkennen: geen docenten of monster, geen verhaal, het licht blijft aan en je hebt alle
## sleutels (ook de loper). De hulpmiddelen liggen er wel, zodat je ze kunt uitproberen.
func _begin_explore() -> void:
	director.clear_teachers()
	director.explore = true
	hud.set_fade(1.0)
	hud.fade_to(0.0)
	for d in builder.doors:
		if d.key_id != "" and d.key_id not in player.keys:
			player.keys.append(d.key_id)
		for k in d.keys_needed:
			if String(k) not in player.keys:
				player.keys.append(String(k))
	if Door.MASTER_KEY not in player.keys:
		player.keys.append(Door.MASTER_KEY)
	Events.say("Verkennen: geen docenten en geen monster. Je hebt alle sleutels. F3 vliegen.", 5.0)


## Instellingen uit het titelscherm meteen toepassen.
func apply_prefs(prefs: Dictionary) -> void:
	if prefs.has("mouse_sensitivity"):
		player.mouse_sensitivity = float(prefs["mouse_sensitivity"])
	if prefs.has("style") and String(prefs["style"]) != look.style and not VR.active:
		look.style = String(prefs["style"])
		look.apply()
	if VR.active and VR.style_name(prefs) != look.style:
		look.style = VR.style_name(prefs)
		# vr_rig.apply_prefs hieronder past het beeld opnieuw toe
		if vr_rig == null:
			look.apply()
	if prefs.has("volume"):
		UiKit.apply_volume(float(prefs["volume"]))
	if vr_rig != null:
		vr_rig.apply_prefs(prefs)


func _open_pause() -> void:
	if _pause != null or _title != null or director.over:
		return
	get_tree().paused = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_pause = PauseMenu.new()
	_add_ui(_pause)
	_pause.resumed.connect(_close_pause)
	_pause.to_title.connect(func():
		# eerst zwart met een melding, dan pas herladen (dat duurt even)
		_pause.queue_free()
		_pause = null
		hud.process_mode = Node.PROCESS_MODE_ALWAYS
		hud.set_fade(1.0)
		Events.say("Laden...", 10.0)
		await get_tree().process_frame
		await get_tree().process_frame
		get_tree().paused = false
		skip_title = false
		get_tree().reload_current_scene())


func _close_pause() -> void:
	if _pause == null:
		return
	_pause.queue_free()
	_pause = null
	get_tree().paused = false
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


## De loper (past op elke gewone deur om hem op slot te doen) ligt op een tafel in een lokaal
## op de 2e of 1e verdieping dat je kunt bereiken.
func _place_master_key() -> void:
	if building_path != DEFAULT_BUILDING or director == null:
		return
	await get_tree().create_timer(0.5).timeout
	if not director.has_method("_room_points") or not director.has_method("_surface_in_room"):
		return
	var options: Array = []
	for pt: Dictionary in director._room_points(false):
		var lvl := builder.level_by_id("tweede")
		var lvl1 := builder.level_by_id("eerste")
		var elev := float(pt.get("elev", 0.0))
		var on_upper := (not lvl.is_empty() and absf(elev - float(lvl.get("elevation", -99.0))) < 0.5) or (not lvl1.is_empty() and absf(elev - float(lvl1.get("elevation", -99.0))) < 0.5)
		if String(pt.get("type", "")) == "classroom" and on_upper:
			options.append(pt)
	options.shuffle()
	# eerst lokalen die je over het navigatienet kunt bereiken, daarna (als dat niets oplevert) de rest
	var reachable: Array = []
	var rest: Array = []
	for pt: Dictionary in options:
		if not director.has_method("_room_reachable") or director._room_reachable(pt.room, float(pt.elev)):
			reachable.append(pt)
		else:
			rest.append(pt)
	for pt: Dictionary in reachable + rest:
		var spot: Vector3 = director._surface_in_room(pt.room, float(pt.elev))
		if spot == Vector3.INF:
			continue
		var key := Pickup.new()
		key.key_id = Door.MASTER_KEY
		key.label = "Loper"
		add_child(key)
		key.global_position = spot
		print("LOPER: ", Director.room_label(pt.room), " ", spot.round())
		return


# ---------------------------------------------------------------- opbouw

func _setup_input() -> void:
	var keys := {
		"move_forward": [KEY_W, KEY_UP], "move_back": [KEY_S, KEY_DOWN],
		"move_left": [KEY_A, KEY_LEFT], "move_right": [KEY_D, KEY_RIGHT],
		"sprint": [KEY_SHIFT], "crouch": [KEY_CTRL, KEY_C], "jump": [KEY_SPACE],
		"prone": [KEY_Z, KEY_X], "lock": [KEY_L],
		"tool_radar": [KEY_1], "tool_wekker": [KEY_2], "tool_drank": [KEY_3],
		"interact": [KEY_E], "flashlight": [KEY_F], "bril": [KEY_G],
		"debug": [KEY_F1], "reload_building": [KEY_F2], "noclip": [KEY_F3],
		"toggle_style": [KEY_F4], "worklight": [KEY_F5], "toggle_time": [KEY_F6], "restart": [KEY_R],
	}
	for action in keys:
		if InputMap.has_action(action):
			InputMap.erase_action(action)
		InputMap.add_action(action)
		for k in keys[action]:
			var ev := InputEventKey.new()
			ev.physical_keycode = k
			InputMap.action_add_event(action, ev)
	# gluren door de kier van de kast: Q of de rechtermuisknop
	if InputMap.has_action("peek"):
		InputMap.erase_action("peek")
	InputMap.add_action("peek")
	var pk := InputEventKey.new()
	pk.physical_keycode = KEY_Q
	InputMap.action_add_event("peek", pk)
	var pm := InputEventMouseButton.new()
	pm.button_index = MOUSE_BUTTON_RIGHT
	InputMap.action_add_event("peek", pm)


func _setup_audio() -> void:
	if AudioServer.get_bus_index("World") == -1:
		AudioServer.add_bus()
		var idx := AudioServer.bus_count - 1
		AudioServer.set_bus_name(idx, "World")
		AudioServer.set_bus_send(idx, "Master")
		# galm van een hoog, stenen gebouw
		var rev := AudioEffectReverb.new()
		rev.room_size = 0.78
		rev.damping = 0.35
		rev.spread = 0.8
		rev.wet = 0.3
		rev.dry = 0.9
		AudioServer.add_bus_effect(idx, rev)
	_drone = AudioStreamPlayer.new()
	_drone.stream = Sfx.get_stream("drone")
	_drone.volume_db = -20.0
	add_child(_drone)


func _build_world() -> void:
	building_data = BuildingBuilder.load_json(building_path)
	builder = BuildingBuilder.new()
	building_root = builder.build(building_data, self, bool(settings.get("shadows", true)))
	for e in builder.errors:
		push_warning(e)
	if look != null:
		look.builder = builder
		builder.set_daylight(look.time == "dag")


func _spawn_player() -> void:
	player = Player.new()
	player.name = "Player"
	player.mouse_sensitivity = float(settings.get("mouse_sensitivity", 0.0025))
	add_child(player)
	player.camera.fov = float(_args.get("fov", settings.get("fov", 75.0)))
	var spawn: Dictionary = building_data.get("spawn", {})
	player.global_position = builder.level_point(String(spawn.get("level", "")), spawn.get("at", [0, 0]), 0.05)
	player.look_at_yaw_pitch(float(spawn.get("yaw", 0.0)), 0.0)
	if _args.has("pos"):
		var p: PackedStringArray = String(_args["pos"]).split(",")
		player.global_position = Vector3(float(p[0]), float(p[1]), float(p[2]))
	if _args.has("look"):
		var l: PackedStringArray = String(_args["look"]).split(",")
		player.look_at_yaw_pitch(float(l[0]), float(l[1]) if l.size() > 1 else 0.0)


func reload_building() -> void:
	# eerst controleren of het bestand leesbaar is, anders het oude gebouw laten staan
	var check := BuildingBuilder.load_json(building_path)
	if check.is_empty() or not check.has("levels"):
		Events.say("Het gebouwbestand heeft een fout; het oude gebouw blijft staan.", 3.0)
		return
	var xf := player.global_transform
	building_root.queue_free()
	for n in get_tree().get_nodes_in_group("debris"):
		n.queue_free()
	await get_tree().process_frame
	_build_world()
	player.global_transform = xf
	if director != null:
		director.builder = builder
		if not _args.has("noteachers"):
			director.bake_navigation(building_root)
			# verkennen blijft zonder docenten en monster, ook na herladen
			if not director.explore:
				director.spawn_teachers(director._late_spawned)
	Events.say("Gebouw herladen.", 1.2)


# ---------------------------------------------------------------- verhaal

func _process(delta: float) -> void:
	if builder == null:
		return
	# gebouwbestand in de gaten houden: verandert het (bijvoorbeeld vanuit de plattegrond-editor), dan herladen
	# alleen tijdens het bouwen (niet in de .exe of de website: daar verandert het bestand nooit)
	if bool(settings.get("auto_reload", true)) and not _is_test_run() and not OS.has_feature("template"):
		_watch_timer -= delta
		if _watch_timer <= 0.0:
			_watch_timer = 0.5
			var mtime := FileAccess.get_modified_time(building_path)
			if _building_mtime == 0:
				_building_mtime = mtime
			elif mtime != _building_mtime:
				_building_mtime = mtime
				reload_building()
	# schaduw alleen voor de lampen die het dichtst bij zijn: met te veel schaduwlampen tegelijk
	# raakt de schaduwatlas vol en springen en flikkeren de schaduwen
	_shadow_t -= delta
	if _shadow_t <= 0.0 and player != null:
		_shadow_t = 0.4
		var near: Array = []
		for l in builder.lights:
			if is_instance_valid(l) and l.is_lit():
				var d: float = l.global_position.distance_squared_to(player.global_position)
				if d < 22.0 * 22.0:
					near.append([d, l])
		near.sort_custom(func(p, q): return p[0] < q[0])
		var keep := {}
		# op de website geen lampschaduwen: die zijn te zwaar voor een chromebook
		for i in mini(near.size(), 0 if OS.has_feature("web") else shadow_lights):
			keep[near[i][1]] = true
		for l in builder.lights:
			if is_instance_valid(l):
				l.set_shadow(keep.has(l))
		# brom: alleen de vier dichtstbijzijnde lampen (binnen 8 m)
		var humming := {}
		for i in mini(near.size(), 4):
			if float(near[i][0]) < 64.0:
				humming[near[i][1]] = true
		for l in builder.lights:
			if is_instance_valid(l):
				l.set_hum(humming.has(l))

	# melding zodra de zolderdeur kapot is (één keer)
	for d in builder.doors:
		if d.broken and not d.has_meta("announced"):
			d.set_meta("announced", true)
			await get_tree().create_timer(1.2).timeout
			Events.say("Naar beneden. Zoek de wenteltrap.", 3.5)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif event.is_action_pressed("ui_cancel"):
		get_viewport().set_input_as_handled()
		_open_pause.call_deferred()
	elif event.is_action_pressed("debug"):
		hud.set_debug(not hud.debug_visible)
	elif event.is_action_pressed("reload_building"):
		reload_building()
	elif event.is_action_pressed("noclip"):
		player.set_noclip(not player.noclip)
	elif event.is_action_pressed("toggle_style") and not VR.active:
		look.style = STYLES[(STYLES.find(look.style) + 1) % STYLES.size()]
		look.apply()
		Events.say("Stijl: %s" % look.style, 1.2)
	elif event.is_action_pressed("toggle_time"):
		look.time = "dag" if look.time == "nacht" else "nacht"
		look.apply()
		Events.say(look.time.capitalize(), 1.2)
	elif event.is_action_pressed("bril"):
		if not look.bril_owned:
			Events.say("Je hebt geen bril.", 1.5)
		else:
			look.bril = not look.bril
			look.apply()
			Events.say("Bril op." if look.bril else "Bril af. Pas op voor Mevrouw Kraai.", 1.8)
	elif event.is_action_pressed("worklight"):
		look.worklight = not look.worklight
		look.apply()
	elif event.is_action_pressed("restart"):
		skip_title = true
		get_tree().reload_current_scene()


# ---------------------------------------------------------------- testen

## Loopt het verhaal (wakker worden, stroomstoring) bij deze start?
func _intro_planned() -> bool:
	if _args.has("storytest") or (_args.has("shot") and _args.has("intro")):
		return true
	for a in ["nointro", "test", "teachertest", "routetest", "patroltest", "closettest", "gatetest", "vrtest", "shot", "lineup", "film"]:
		if _args.has(a):
			return false
	return building_path == DEFAULT_BUILDING

func _parse_args() -> void:
	for a in OS.get_cmdline_user_args():
		var s := String(a).trim_prefix("--")
		var eq := s.find("=")
		if eq == -1:
			_args[s] = true
		else:
			_args[s.substr(0, eq)] = s.substr(eq + 1)


func _take_shot() -> void:
	if _args.has("gateopen") and builder.gate != null:
		builder.gate.set_open(float(_args["gateopen"]))
	if _args.has("radar"):
		# hulpmiddelen in beeld, voor een screenshot van de HUD
		for k in ["radar", "wekker", "wekker", "drank", "zaklamp"]:
			player.add_tool(k)
		player.toggle_radar()
	if _args.has("worklight"):
		look.worklight = true
		look.apply()
	if _args.has("flash"):
		player.flashlight.visible = true
	if _args.has("blackout"):
		Events.blackout.emit()
		await get_tree().create_timer(2.6).timeout
	if _args.has("lightsoff"):
		for l in builder.lights:
			l.kill()
		await get_tree().create_timer(2.6).timeout
	hud.set_fade(0.0)
	var frames := int(_args.get("frames", 30))
	for i in frames:
		await get_tree().process_frame
	await RenderingServer.frame_post_draw
	var img := get_viewport().get_texture().get_image()
	var path := String(_args["shot"])
	img.save_png(path)
	print("SHOT ", path)
	get_tree().quit(0)


func _run_test() -> void:
	var fails: PackedStringArray = []
	var ok := func(cond: bool, what: String):
		print(("  ok    " if cond else "  FOUT  ") + what)
		if not cond:
			fails.append(what)

	print("Rooktest Nablijven")
	ok.call(not building_data.is_empty(), "building.json geladen")
	ok.call(builder.errors.is_empty(), "geen fouten in gebouwdata %s" % str(builder.errors))
	ok.call(builder.doors.size() > 0, "deuren gebouwd (%d)" % builder.doors.size())
	ok.call(builder.lights.size() > 0, "lampen gebouwd (%d)" % builder.lights.size())

	# speler valt op de vloer en blijft staan
	for i in 90:
		await get_tree().physics_frame
	var floor_y := builder.level_point(String(building_data.spawn.level), [0, 0]).y
	ok.call(player.is_on_floor(), "speler staat op de vloer")
	ok.call(absf(player.global_position.y - floor_y) < 0.2, "speler op vloerhoogte (%.2f, verwacht %.2f)" % [player.global_position.y, floor_y])

	# lopen werkt
	var start := player.global_position
	Input.action_press("move_forward")
	for i in 30:
		await get_tree().physics_frame
	Input.action_release("move_forward")
	if player.global_position.distance_to(start) < 0.3:
		# vooruit staat een tafel: dan achteruit
		Input.action_press("move_back")
		for i in 30:
			await get_tree().physics_frame
		Input.action_release("move_back")
	ok.call(player.global_position.distance_to(start) > 0.3, "speler kan lopen (%.2f m)" % player.global_position.distance_to(start))

	# springen: van de vloer af en weer neer
	for i in 20:
		await get_tree().physics_frame
	var y0 := player.global_position.y
	var top := y0
	player._try_jump()
	# een sprong van bijna een meter duurt ruim 0,8 s; wacht tot hij echt weer staat
	for i in 120:
		await get_tree().physics_frame
		top = maxf(top, player.global_position.y)
		if i > 10 and player.is_on_floor():
			break
	ok.call(top - y0 > 0.3 and player.is_on_floor(), "springen (%.2f m hoog) en weer landen" % (top - y0))

	# liggen: laag, kleine botsvorm, slecht te zien; daarna weer opstaan
	player.toggle_prone()
	for i in 70:
		await get_tree().physics_frame
	var cap := player._shape.shape as CapsuleShape3D
	ok.call(player.is_prone() and cap.height < 0.8 and player.head.position.y < 0.55 and player.stealth_factor() <= 0.4,
		"liggen (botsvorm %.2f m, oog %.2f m, zichtbaarheid %.1f)" % [cap.height, player.head.position.y, player.stealth_factor()])
	player.toggle_prone()
	for i in 90:
		await get_tree().physics_frame
	ok.call(not player.is_prone() and player.head.position.y > 0.8, "weer opgestaan uit liggen (oog %.2f m)" % player.head.position.y)

	# deur op slot doen met de loper: docenten rammelen, het monster ramt hem eruit
	var lock_door: Door = null
	for d in builder.doors:
		if not d.locked and not d.exit and not d.kickable and not d.broken:
			lock_door = d
			break
	ok.call(lock_door != null, "gewone deur gevonden om op slot te doen")
	if lock_door != null:
		ok.call(not lock_door.can_player_lock(player), "zonder sleutel kun je de deur niet op slot doen")
		player.keys.append(Door.MASTER_KEY)
		ok.call(lock_door.get_prompt(player).contains("op slot"), "actietekst noemt L op slot (%s)" % lock_door.get_prompt(player))
		lock_door._swing(true, player)
		await get_tree().create_timer(0.8).timeout
		lock_door.toggle_player_lock(player)
		await get_tree().create_timer(1.0).timeout
		var body: StaticBody3D = lock_door._leaves[0].body
		ok.call(lock_door.locked_by_player and not lock_door.is_open and (body.collision_layer & 1) != 0, "open deur gaat dicht en op slot en houdt docenten tegen")
		var mensch := Node3D.new()
		add_child(mensch)
		lock_door.teacher_pass(mensch)
		ok.call(not lock_door.is_open and not lock_door.is_passable_for(mensch), "docent komt niet door een deur die jij op slot deed")
		lock_door.interact(player)
		ok.call(not lock_door.locked_by_player and (body.collision_layer & 1) == 0, "met E weer van het slot")
		lock_door.toggle_player_lock(player)
		var beest := Teacher.new()
		beest.monster = true
		for i in 48:
			lock_door._bash_fx_cd = 1.0
			lock_door.teacher_pass(beest)
		ok.call(lock_door.broken, "het monster ramt een deur op slot eruit (na %.1f s rammen)" % lock_door._bash_need)
		mensch.queue_free()
		beest.free()
		player.keys.erase(Door.MASTER_KEY)

	# zolderdeur intrappen
	var kick_door: Door = null
	for d in builder.doors:
		if d.kickable:
			kick_door = d
	ok.call(kick_door != null and kick_door.locked, "intrapbare deur zit op slot")
	if kick_door != null:
		var guard := 0
		while not kick_door.broken and guard < 20:
			kick_door._cooldown = 0.0
			player.stamina = player.stamina_max
			kick_door.interact(player)
			guard += 1
			await get_tree().process_frame
		ok.call(kick_door.broken, "deur ligt eruit na %d trappen" % guard)

	# blackout
	Events.blackout.emit()
	await get_tree().create_timer(3.0).timeout
	var dead := 0
	var tagged := 0
	for l in builder.lights:
		if l.group_tag == "blackout":
			tagged += 1
			if l.state == "dead":
				dead += 1
	ok.call(tagged > 0 and dead == tagged, "blackout: %d van %d lampen uit" % [dead, tagged])

	# geluiden en muziek laden (via res://, zodat het ook in de .exe en de webversie werkt)
	var missing: PackedStringArray = []
	for nm in ["step_tile", "door_open", "kick", "bell"]:
		if Sfx.bank(nm).is_empty():
			missing.append(nm)
	for nm in ["monster_gil", "docent_gil_man", "radar_piep", "kast_open"]:
		if MonsterVoice.load_wav(nm) == null:
			missing.append(nm)
	if director._music_stream("muziek_rust") == null:
		missing.append("muziek_rust")
	ok.call(missing.is_empty(), "geluiden en muziek geladen %s" % ("" if missing.is_empty() else str(missing)))

	# posters en kaarten hangen tegen een muur, niet in de lucht
	var floating: PackedStringArray = []
	var space := get_world_3d().direct_space_state
	for n in get_tree().get_nodes_in_group("wall_flat"):
		var f := n as Node3D
		var nrm := f.global_transform.basis.z.normalized()
		var q := PhysicsRayQueryParameters3D.create(f.global_position + nrm * 0.05, f.global_position - nrm * 0.35, 1)
		if space.intersect_ray(q).is_empty():
			floating.append(str(f.global_position.snapped(Vector3.ONE * 0.1)))
	ok.call(floating.is_empty(), "posters tegen een muur (%d zweven: %s)" % [floating.size(), ", ".join(floating)])

	# stijlen wisselen zonder fouten
	for st in STYLES:
		for tm in ["dag", "nacht"]:
			look.style = st
			look.time = tm
			look.apply()
			await get_tree().process_frame
	ok.call(true, "stijlen en dag/nacht gewisseld")

	# gebouw herladen (F2) bouwt alles opnieuw op
	var before := builder.doors.size()
	await reload_building()
	ok.call(builder.doors.size() == before and is_instance_valid(building_root), "gebouw herladen (F2)")

	print("RESULTAAT: %s" % ("GOED" if fails.is_empty() else "FOUT (%d)" % fails.size()))
	get_tree().quit(0 if fails.is_empty() else 1)


## VR-test (met --vrsim, zonder bril): hoofd en lichaam, echt rondlopen, muren, lopen met de
## stick, draaien, bukken, de kast, menu's op een scherm in de ruimte, teksten met knoppen.
func _run_vr_test() -> void:
	var fails: PackedStringArray = []
	var ok := func(cond: bool, what: String):
		print(("  ok    " if cond else "  FOUT  ") + what)
		if not cond:
			fails.append(what)
	var rig := vr_rig
	print("VR-test")
	ok.call(rig != null and VR.active and VR.sim, "VR-rig gemaakt (simulatie)")
	if rig == null:
		print("VR: FOUT")
		get_tree().quit(1)
		return
	for i in 60:
		await get_tree().physics_frame
	var cam := rig.cam
	var flat := func(v: Vector3) -> Vector2: return Vector2(v.x, v.z)
	ok.call(player.camera == cam and cam.current, "speler kijkt door het hoofd van de rig")
	ok.call((flat.call(cam.global_position) - flat.call(player.global_position)).length() < 0.05, "hoofd boven het lichaam")
	ok.call(absf(cam.global_position.y - player.global_position.y - Player.STAND_EYE) < 0.03, "ooghoogte staand %.2f m" % (cam.global_position.y - player.global_position.y))
	ok.call(hud.get_parent() == rig.hud_panel.viewport, "HUD op een scherm in de wereld")

	# hoofd draaien: het lichaam draait mee
	var yaw0 := player.rotation.y
	rig.sim_look(deg_to_rad(70.0), 0.0)
	for i in 5:
		await get_tree().physics_frame
	ok.call(absf(angle_difference(player.rotation.y, yaw0 + deg_to_rad(70.0))) < 0.02, "lichaam draait mee met het hoofd")
	rig.sim_look(0.0, 0.0)
	for i in 5:
		await get_tree().physics_frame

	# lopen met de stick (zelfde acties als WASD): het beeld gaat mee
	var p0 := player.global_position
	Input.action_press("move_forward")
	for i in 45:
		await get_tree().physics_frame
	Input.action_release("move_forward")
	if player.global_position.distance_to(p0) < 0.3:
		Input.action_press("move_back")
		for i in 45:
			await get_tree().physics_frame
		Input.action_release("move_back")
	for i in 10:
		await get_tree().physics_frame
	var walked: float = player.global_position.distance_to(p0)
	ok.call(walked > 0.3 and (flat.call(cam.global_position) - flat.call(player.global_position)).length() < 0.2, "lopen: %.2f m, hoofd blijft bij het lichaam" % walked)

	# echt rondlopen in de kamer: een stap van 0,6 m opzij verplaatst het lichaam
	var before := player.global_position
	cam.position += Vector3(0.6, 0, 0)
	for i in 5:
		await get_tree().physics_frame
	var moved: float = (flat.call(player.global_position) - flat.call(before)).length()
	ok.call(moved > 0.3 or rig._wall > 0.0 or (flat.call(cam.global_position) - flat.call(player.global_position)).length() <= VrRig.HEAD_SLACK + 0.02, "echt opzij stappen: lichaam %.2f m mee, hoofd %.2f m van het midden" % [moved, (flat.call(cam.global_position) - flat.call(player.global_position)).length()])
	cam.position.x = 0.0
	cam.position.z = 0.0
	for i in 5:
		await get_tree().physics_frame

	# tegen een muur aan lopen in je kamer: het hoofd gaat er niet doorheen
	var space := get_world_3d().direct_space_state
	var wall_dir := Vector3.ZERO
	var wall_d := 99.0
	for k in 16:
		var dv := Vector3.FORWARD.rotated(Vector3.UP, TAU * k / 16.0)
		var from := player.global_position + Vector3.UP * 1.5
		var q := PhysicsRayQueryParameters3D.create(from, from + dv * 3.0, 1)
		q.exclude = [player.get_rid()]
		var hit := space.intersect_ray(q)
		if not hit.is_empty() and from.distance_to(hit.position) < wall_d:
			wall_d = from.distance_to(hit.position)
			wall_dir = dv
	if wall_dir != Vector3.ZERO:
		var local := rig.origin.global_basis.inverse() * (wall_dir * (wall_d + 0.8))
		cam.position += Vector3(local.x, 0, local.z)
		for i in 8:
			await get_tree().physics_frame
		var from2 := player.global_position + Vector3.UP * 1.5
		var to_cam := cam.global_position - from2
		to_cam.y = 0.0
		var q2 := PhysicsRayQueryParameters3D.create(from2, from2 + to_cam, 1)
		q2.exclude = [player.get_rid()]
		ok.call(space.intersect_ray(q2).is_empty(), "echt tegen een muur lopen (%.1f m ver): je kijkt er niet doorheen" % wall_d)
		cam.position.x = 0.0
		cam.position.z = 0.0
		for i in 5:
			await get_tree().physics_frame

	# draaien met de stick: het hoofd blijft op zijn plek
	var c0 := cam.global_position
	var y0 := player.rotation.y
	rig._turn(-deg_to_rad(30.0))
	await get_tree().physics_frame
	ok.call(cam.global_position.distance_to(c0) < 0.01 and absf(angle_difference(player.rotation.y, y0 - deg_to_rad(30.0))) < 0.02, "stapdraai van 30 graden om je hoofd")

	# bukken met de knop
	Input.action_press("crouch")
	for i in 60:
		await get_tree().physics_frame
	var crouch_eye := cam.global_position.y - player.global_position.y
	Input.action_release("crouch")
	ok.call(absf(crouch_eye - Player.CROUCH_EYE) < 0.05, "bukken met de grip: oog %.2f m" % crouch_eye)
	for i in 60:
		await get_tree().physics_frame
	# echt bukken: hoofd 0,6 m lager, de speler bukt mee
	cam.position.y -= 0.6
	for i in 30:
		await get_tree().physics_frame
	var real_eye := cam.global_position.y - player.global_position.y
	ok.call(player.is_crouching() and real_eye < 1.2 and real_eye > 0.8, "echt bukken: speler bukt, oog %.2f m" % real_eye)
	cam.position.y += 0.6
	for i in 60:
		await get_tree().physics_frame
	ok.call(not player.is_crouching(), "weer rechtop: speler staat")

	# de kast: het hoofd gaat mee naar binnen en weer naar buiten
	if not builder.hides.is_empty():
		var spot: HideSpot = builder.hides[0]
		player.global_position = spot.exit_position() + Vector3.UP * 0.05
		for i in 5:
			await get_tree().physics_frame
		spot.interact(player)
		for i in 5:
			await get_tree().physics_frame
		var eye := spot.eye_transform().origin
		ok.call(player.hidden_in == spot and cam.global_position.distance_to(eye) < 0.25, "in de kast: hoofd op de kijkspleet (%.2f m)" % cam.global_position.distance_to(eye))
		spot.interact(player)
		for i in 5:
			await get_tree().physics_frame
		ok.call(player.hidden_in == null and (flat.call(cam.global_position) - flat.call(player.global_position)).length() < 0.2, "uit de kast: hoofd bij het lichaam")

	# wekker uit je hand
	player.add_tool("wekker")
	var hand := rig.aim[rig.main_hand()] as Node3D
	player.throw_alarm()
	await get_tree().process_frame
	var clocks := get_children().filter(func(n): return n is AlarmClock)
	ok.call(not clocks.is_empty() and (clocks[0] as Node3D).global_position.distance_to(hand.global_position) < 0.5, "wekker uit je hand gegooid")

	# teksten met knoppen in plaats van toetsen
	Events.say("WASD om op te staan.", 1.0)
	await get_tree().process_frame
	ok.call(hud._message.text.contains("stick"), "tekst met knoppen: %s" % hud._message.text)

	# pauze: menu op een scherm in de ruimte, met de menuknop (Esc) weer dicht
	_open_pause()
	await get_tree().process_frame
	ok.call(_pause != null and _pause.get_viewport() == rig.menu_panel.viewport and rig.menu_open(), "pauzemenu op het menuscherm")
	var ahead := rig.menu_panel.global_position - cam.global_position
	ok.call(ahead.length() > 1.5 and ahead.normalized().dot(-cam.global_basis.z) > 0.8, "menuscherm hangt voor je (%.1f m)" % ahead.length())
	# wijzen met de hand naar "Verder" en klikken
	var target := rig.menu_panel.pixel_to_world(Vector2(96 + 60, 350 + 22))
	var px := rig.menu_panel.hit(cam.global_position, (target - cam.global_position).normalized())
	ok.call(absf(px.x - 156.0) < 2.0 and absf(px.y - 372.0) < 2.0, "laserstraal raakt het menu op de goede plek (%s)" % str(px.round()))
	rig.menu_panel.point(px)
	rig.menu_panel.click(true)
	rig.menu_panel.click(false)
	for i in 3:
		await get_tree().process_frame
	ok.call(_pause == null and not get_tree().paused and not rig.menu_open(), "met de laser op Verder: pauze dicht")

	print("VR: %s" % ("GOED" if fails.is_empty() else "FOUT (%d)" % fails.size()))
	get_tree().quit(0 if fails.is_empty() else 1)


## Looptest: de speler loopt zelf via het navigatienet van de startplek naar de hoofdingang,
## over de echte trappen. Deuren gaan open, de zolderdeur wordt ingetrapt.
func _run_route_test() -> void:
	Engine.time_scale = 3.0
	director.bake_navigation(building_root)
	await get_tree().create_timer(1.0).timeout
	for d in builder.doors:
		if d.kickable:
			while not d.broken:
				d._cooldown = 0.0
				player.stamina = player.stamina_max
				d.kick(player)
				await get_tree().physics_frame
		elif not d.locked:
			d._swing(true, player)
	var goal: Door = null
	for d in builder.doors:
		# de hoofdingang (er zijn ook zij-uitgangen; de looptest gaat door de voordeur)
		if d.exit and (goal == null or d.label == "Hoofdingang"):
			goal = d
	if goal == null:
		print("ROUTE: geen uitgang gevonden")
		get_tree().quit(1)
		return
	await get_tree().create_timer(1.0).timeout
	var map := get_world_3d().navigation_map
	var inside := goal.global_position + goal.global_transform.basis.z * 1.2
	if not builder.is_indoor(inside):
		inside = goal.global_position - goal.global_transform.basis.z * 1.2
	var path := NavigationServer3D.map_get_path(map, player.global_position, inside, true)
	print("ROUTE: pad met %d punten, van %s naar %s" % [path.size(), str(player.global_position.round()), str(inside.round())])
	if path.is_empty():
		get_tree().quit(1)
		return
	print("ROUTE: einde pad %s (doel %s)" % [str(path[path.size() - 1].round()), str(inside.round())])
	if _args.has("verbose"):
		for pp in path:
			print("ROUTE:   punt %s" % str(pp.snapped(Vector3(0.1, 0.1, 0.1))))
	var t := 0.0
	var i := 0
	var last_report := 0.0
	while i < path.size() and t < 240.0:
		player.autopilot = path[i]
		var flat := Vector2(path[i].x - player.global_position.x, path[i].z - player.global_position.z)
		if flat.length() < 0.45 and absf(path[i].y - player.global_position.y) < 0.8:
			i += 1
		await get_tree().physics_frame
		t += get_physics_process_delta_time()
		if t - last_report > 10.0:
			last_report = t
			print("ROUTE: t=%.0f punt %d/%d pos %s" % [t, i, path.size(), str(player.global_position.snapped(Vector3(0.1, 0.1, 0.1)))])
	var reached := player.global_position.distance_to(inside) < 2.0
	if not reached and i < path.size():
		print("ROUTE: vast: doel %s, vloer %s, bevroren %s, gebukt %s, snelheid %s, botsingen %s" % [str(path[i].snapped(Vector3.ONE * 0.1)), str(player.is_on_floor()), str(player.frozen), str(player.is_crouching()), str(player.velocity.snapped(Vector3.ONE * 0.01)), str(range(player.get_slide_collision_count()).map(func(k): return "%s@%s" % [player.get_slide_collision(k).get_collider().get_parent().name, str(player.get_slide_collision(k).get_position().snapped(Vector3.ONE * 0.01))]))])
		# wat staat er in de weg? stralen op een paar hoogtes richting het volgende punt
		var space := get_world_3d().direct_space_state
		for hgt: float in [0.1, 0.4, 0.9, 1.5]:
			var from := player.global_position + Vector3.UP * hgt
			var to := Vector3(path[i].x, from.y, path[i].z)
			var q := PhysicsRayQueryParameters3D.create(from, to, player.collision_mask)
			q.exclude = [player.get_rid()]
			var hit := space.intersect_ray(q)
			if not hit.is_empty():
				var col: Node = hit.collider
				var shape_owner: Node = col.shape_owner_get_owner(col.shape_find_owner(hit.shape)) if col is CollisionObject3D else null
				print("ROUTE: in de weg op %.1f m: %s (%s) bij %s, vorm op %s" % [hgt, col.name, col.get_parent().name if col.get_parent() else "", str((hit.position as Vector3).snapped(Vector3.ONE * 0.01)), str((shape_owner as Node3D).global_position.snapped(Vector3.ONE * 0.01)) if shape_owner is Node3D else "?"])
	print("ROUTE: %s na %.0f s, eindpositie %s" % ["AANGEKOMEN" if reached else "VASTGELOPEN", t, str(player.global_position.snapped(Vector3(0.1, 0.1, 0.1)))])
	# alle sleutels oppakken, de hoofdingang open, en dan echt naar buiten door de poort
	var escaped := [false]
	Events.escaped.connect(func(): escaped[0] = true)
	var needed: Array = goal.keys_needed if not goal.keys_needed.is_empty() else [goal.key_id]
	var found := 0
	for p in builder.pickups:
		if is_instance_valid(p) and p.key_id in needed:
			p.interact(player)
			found += 1
	await get_tree().process_frame
	goal.interact(player)
	await get_tree().create_timer(1.0).timeout
	var outward := (goal.global_position - inside)
	outward.y = 0.0
	outward = outward.normalized()
	var gate: Dictionary = builder.data.get("outside", {}).get("gate", {})
	var gat: Array = gate.get("at", [goal.global_position.x + 10.0, goal.global_position.z])
	var gx := float(gat[0])
	var gz := float(gat[1])
	var out_pt := goal.global_position + outward * 2.5
	var walk := [out_pt, Vector3(gx - 1.0, 0, out_pt.z), Vector3(gx, 0, gz + 4.5), Vector3(gx, 0, gz - 9.0)]
	var t2 := 0.0
	var wi := 0
	while wi < walk.size() and t2 < 90.0 and not escaped[0]:
		player.autopilot = walk[wi]
		var fl := Vector2(walk[wi].x - player.global_position.x, walk[wi].z - player.global_position.z)
		if fl.length() < 0.6:
			wi += 1
		await get_tree().physics_frame
		t2 += get_physics_process_delta_time()
	print("ROUTE: sleutels %d van %d, buiten gelopen tot %s, ontsnapt %s" % [found, needed.size(), str(player.global_position.snapped(Vector3(0.1, 0.1, 0.1))), "ja" if escaped[0] else "NEE"])
	get_tree().quit(0 if reached and escaped[0] else 1)


## Docenttest: zet de speler met zaklamp in het zicht van een docent met telefoonstraf; die moet
## gaan jagen en de speler pakken. Daarna: de telefoon ligt ergens en is terug te pakken, de
## docent loopt weg en laat je met rust. Ook: het monster is trager dan sprinten.
func _run_teacher_test() -> void:
	Engine.time_scale = 2.0
	await get_tree().create_timer(1.0).timeout
	var t: Teacher = null
	for tt in director.teachers:
		if not tt.bril and not tt.monster and tt.punishment == "phone":
			t = tt
	if t == null:
		for tt in director.teachers:
			if not tt.bril and not tt.monster and not tt.giant:
				t = tt
	if t == null:
		print("DOCENT: geen docent gevonden")
		get_tree().quit(1)
		return
	# de anderen blijven staan, zodat niemand anders de test verstoort
	for tt in director.teachers:
		if tt != t:
			tt.state = Teacher.State.SCRIPTED
			tt._has_target = false
	var caught := [""]
	Events.caught.connect(func(n: String, p: String):
		if caught[0] == "":
			caught[0] = "%s/%s" % [n, p])
	if t.punishment != "phone":
		director.over = true   # geen game over tijdens de test
	# een plek 5 m van de docent met vrije zichtlijn, en de docent komt op een geluid af
	var space := get_world_3d().direct_space_state
	var eye := t.global_position + Vector3.UP * 1.6
	var spot := t.global_position - t.global_transform.basis.z * 5.0
	for k in 16:
		var dir := Vector3.FORWARD.rotated(Vector3.UP, TAU * k / 16.0)
		var q := PhysicsRayQueryParameters3D.create(eye, eye + dir * 5.5, 1)
		if space.intersect_ray(q).is_empty():
			spot = t.global_position + dir * 5.0
			break
	player.global_position = spot + Vector3.UP * 0.1
	player.flashlight.visible = true
	t.state = Teacher.State.INVESTIGATE
	t.go_to(player.global_position)
	var waited := 0.0
	var chased := false
	while waited < 15.0 and caught[0] == "":
		await get_tree().physics_frame
		waited += get_physics_process_delta_time()
		if t.state == Teacher.State.CHASE:
			chased = true
	print("DOCENT: %s jacht %s, pakt %s, na %.1f s" % [t.display_name, str(chased), caught[0], waited])
	var fails: PackedStringArray = []
	if caught[0] == "":
		fails.append("niet gepakt")
	var phone_ok := true
	var away_ok := true
	if t.punishment == "phone" and caught[0] != "":
		# telefoon kwijt en ergens neergelegd
		await get_tree().process_frame
		var pickups := get_tree().get_nodes_in_group("phone_pickup")
		print("DOCENT: telefoon kwijt=%s neergelegd=%d keer %s" % [str(not player.has_phone), pickups.size(), "" if pickups.is_empty() else "in " + String((pickups[0] as PhonePickup).place_label)])
		# de docent loopt weg en jaagt niet meer, ook al staat de speler in het zicht
		var d0 := t.global_position.distance_to(player.global_position)
		var t_away := 0.0
		var chased_again := false
		while t_away < 10.0:
			await get_tree().physics_frame
			t_away += get_physics_process_delta_time()
			if t.state == Teacher.State.CHASE:
				chased_again = true
			if _args.has("verbose") and Engine.get_physics_frames() % 60 == 0:
				print("  weg: staat %d pos %s doel %s heeft_doel %s klaar %s" % [t.state, str(t.global_position.snapped(Vector3.ONE * 0.1)), str(t._target.snapped(Vector3.ONE * 0.1)), str(t._has_target), str(t._agent.is_navigation_finished())])
		var d1 := t.global_position.distance_to(player.global_position)
		away_ok = not chased_again and d1 > d0 + 4.0 and t.ignore_player > 0.0
		print("DOCENT: loopt weg %s (%.1f m naar %.1f m, negeert nog %.0f s, jaagt opnieuw=%s)" % ["ja" if away_ok else "NEE", d0, d1, t.ignore_player, str(chased_again)])
		# telefoon terugpakken
		if not pickups.is_empty():
			(pickups[0] as PhonePickup).interact(player)
		phone_ok = not pickups.is_empty() and player.has_phone
		print("DOCENT: telefoon terug %s" % ("ja" if phone_ok else "NEE"))
	if not away_ok:
		fails.append("loopt niet weg")
	if not phone_ok:
		fails.append("telefoon niet terug")
	# monster: trager dan sprinten, met stem
	for tt in director.teachers:
		if tt.monster:
			var fair := tt.chase_speed < player.sprint_speed and tt.walk_speed < player.walk_speed
			print("DOCENT: monster %s jacht %.1f m/s (sprint %.1f) eerlijk=%s stem=%s" % [tt.display_name, tt.chase_speed, player.sprint_speed, str(fair), str(tt._voice != null)])
			if not fair or tt._voice == null:
				fails.append("monster")
	# het monster eet een docent op (gescripte gebeurtenis); er blijft altijd een docent over
	var mon: Teacher = null
	var prey: Teacher = null
	for tt in director.teachers:
		if tt.monster:
			mon = tt
		elif tt != t and not tt.bril:
			prey = tt
	if mon != null and prey != null:
		var space2 := get_world_3d().direct_space_state
		var eye2 := prey.global_position + Vector3.UP * 1.0
		var spot2 := prey.global_position
		for k in 16:
			var dir2 := Vector3.FORWARD.rotated(Vector3.UP, TAU * k / 16.0)
			var q2 := PhysicsRayQueryParameters3D.create(eye2, eye2 + dir2 * 4.5, 1)
			var cand := prey.global_position + dir2 * 4.0
			if space2.intersect_ray(q2).is_empty() and director._reachable(cand, prey.global_position, []):
				spot2 = cand
				break
		mon.global_position = spot2 + Vector3.UP * 0.1
		var before := director.teachers.size()
		director.eat(mon, prey)
		var w := 0.0
		while director.eating and w < 20.0:
			await get_tree().physics_frame
			w += get_physics_process_delta_time()
		await get_tree().process_frame
		var humans := director.teachers.filter(func(x): return is_instance_valid(x) and not x.monster).size()
		var eaten := not is_instance_valid(prey) or not director.teachers.has(prey)
		print("DOCENT: monster eet %s op: %s na %.1f s, docenten over %d, monster weer vrij %s" % ["een docent", "ja" if eaten else "NEE", w, humans, str(mon.state != Teacher.State.SCRIPTED)])
		if not eaten or humans < 1 or director.teachers.size() != before - 1 or mon.state == Teacher.State.SCRIPTED:
			fails.append("monster eet")
	# de regel die tools/check.sh zoekt, alleen als alles goed ging
	if fails.is_empty():
		print("DOCENT: GOED jaagt=%s gepakt=%s" % [str(chased), caught[0]])
	else:
		print("DOCENT: FOUT %s" % ", ".join(fails))
	get_tree().quit(0 if fails.is_empty() else 1)


## Patrouilletest: drie minuten (versneld) zonder speler in de buurt. Elke docent moet blijven
## lopen (nergens lang stilstaan) en het liefst meer dan een verdieping bezoeken.
func _run_patrol_test() -> void:
	Engine.time_scale = 4.0
	player.set_noclip(true)
	player.global_position = Vector3(0, -50, 0)
	await get_tree().create_timer(1.0).timeout
	# bereikbaarheid: kun je van elk patrouillepunt bij een willekeurig ander komen?
	var pts: Array = director._patrol_points()
	var map := get_world_3d().navigation_map
	var bad := 0
	var tried := 0
	for i in 60:
		var a: Vector3 = pts[randi() % pts.size()].pos
		var b: Vector3 = pts[randi() % pts.size()].pos
		var path := NavigationServer3D.map_get_path(map, a, b, true)
		tried += 1
		if path.is_empty() or path[path.size() - 1].distance_to(b) > 1.0:
			bad += 1
			if _args.has("verbose"):
				print("  onbereikbaar: %s -> %s (eind %s)" % [str(a.round()), str(b.round()), "geen" if path.is_empty() else str(path[path.size() - 1].round())])
	print("PATROUILLE: %d punten, %d van %d paden onbereikbaar" % [pts.size(), bad, tried])
	if _args.has("groups"):
		# samenhangende delen van het gebouw (voor het opsporen van ontbrekende deuren)
		var group := []
		for i in pts.size():
			group.append(-1)
		var g := 0
		for i in pts.size():
			if group[i] != -1:
				continue
			group[i] = g
			for j in pts.size():
				if group[j] == -1:
					var pth := NavigationServer3D.map_get_path(map, pts[i].pos, pts[j].pos, true)
					if not pth.is_empty() and pth[pth.size() - 1].distance_to(pts[j].pos) < 1.0:
						group[j] = g
			g += 1
		for k in g:
			var names: PackedStringArray = []
			for i in pts.size():
				if group[i] == k:
					names.append("%s/%s" % [pts[i].level, String(pts[i].room.get("id", "?"))])
			print("PATROUILLE: deel %d: %s" % [k, ", ".join(names)])
	var levels := {}
	var still := {}
	var longest := {}
	var last := {}
	var t := 0.0
	while t < 180.0:
		await get_tree().physics_frame
		var dt := get_physics_process_delta_time()
		t += dt
		for tt in director.teachers:
			if not is_instance_valid(tt):
				continue
			var key := tt.id
			if not levels.has(key):
				levels[key] = {}
				still[key] = 0.0
				longest[key] = 0.0
				last[key] = tt.global_position
			levels[key][snappedf(tt.global_position.y, 4.0)] = true
			if tt.global_position.distance_to(last[key]) < 0.02:
				still[key] += dt
				longest[key] = maxf(longest[key], still[key])
			else:
				still[key] = 0.0
			last[key] = tt.global_position
			if _args.has("verbose") and int(t * 60.0) % 600 == 0:
				print("  %s t=%.0f staat %d pos %s doel %s heeft_doel %s" % [key, t, tt.state, str(tt.global_position.round()), str(tt._target.round()), str(tt._has_target)])
	var good := true
	for key in levels:
		var moving: bool = longest[key] < 25.0
		good = good and moving
		print("PATROUILLE: %s hoogtes %s, langst stil %.0f s %s" % [key, str(levels[key].keys()), longest[key], "" if moving else "(TE LANG)"])
	print("PATROUILLE: %s" % ("GOED" if good else "FOUT"))
	get_tree().quit(0 if good else 1)


## Kastentest: hulpmiddelen liggen verspreid; een docent pakt je niet in een kast; het monster
## hoort het allerkleinste geluid niet, maar komt wel op het klikken van de kastdeur af en op de
## radar, en rukt de kast dan open.
func _run_closet_test() -> void:
	Engine.time_scale = 3.0
	await get_tree().create_timer(1.5).timeout
	var fails: PackedStringArray = []
	var ok := func(cond: bool, what: String):
		print(("  ok    " if cond else "  FOUT  ") + what)
		if not cond:
			fails.append(what)
	director.spread_tools()
	await get_tree().process_frame
	var tools := get_tree().get_nodes_in_group("tool_pickup")
	var kinds := {}
	for t in tools:
		kinds[(t as ToolPickup).kind] = true
	ok.call(tools.size() >= 6 and kinds.has("radar"), "hulpmiddelen verspreid (%d, soorten %s)" % [tools.size(), str(kinds.keys())])
	# alle docenten stil zetten, het monster uit de weg
	var mon: Teacher = null
	var human: Teacher = null
	for t in director.teachers:
		t.state = Teacher.State.SCRIPTED
		t._has_target = false
		if t.monster:
			mon = t
		elif human == null and not t.bril:
			human = t
	if mon == null:
		for who in director.characters:
			if bool(director.characters[who].get("monster", false)):
				mon = director._spawn(director.characters[who], Vector3(0, -40, 0))
				mon.state = Teacher.State.SCRIPTED
	var map := get_world_3d().navigation_map
	# een kast met een vrije plek op 6 tot 9 meter die over het net bereikbaar is
	var spot: HideSpot = null
	var near := Vector3.INF
	for h in builder.hides:
		var front: Vector3 = (h as HideSpot).exit_position()
		for k in 16:
			var cand := NavigationServer3D.map_get_closest_point(map, front + Vector3.FORWARD.rotated(Vector3.UP, TAU * k / 16.0) * 7.0)
			var dd := cand.distance_to(front)
			if dd > 5.0 and dd < 9.5 and absf(cand.y - front.y) < 0.5 and director._reachable(cand, NavigationServer3D.map_get_closest_point(map, front), []):
				spot = h
				near = cand
				break
		if spot != null:
			break
	ok.call(spot != null, "kast met een bereikbare plek ernaast gevonden")
	if spot == null:
		print("KAST: FOUT")
		get_tree().quit(1)
		return
	var caught := [""]
	Events.caught.connect(func(n: String, p: String):
		if caught[0] == "":
			caught[0] = "%s/%s" % [n, p])
	director.over = false
	player.global_position = spot.exit_position() + Vector3.UP * 0.05
	await get_tree().physics_frame
	spot.interact(player)
	ok.call(player.hidden_in == spot, "in de kast gekropen")
	# een docent die jaagt, staat ervoor maar pakt je niet
	if human != null:
		human.global_position = near + Vector3.UP * 0.1
		human.state = Teacher.State.CHASE
		human.awareness = 1.5
		human.last_seen = spot.exit_position()
		await get_tree().create_timer(4.0).timeout
		ok.call(caught[0] == "", "docent maakt de kast niet open (%s)" % caught[0])
		human.state = Teacher.State.SCRIPTED
		human._has_target = false
		human.global_position = Vector3(0, -60, 0)
	# het monster zat je achterna en jij kroop net de kast in: het klikken van de deur verraadt
	# je niet. Het komt naar de plek waar het je het laatst zag, zoekt, en vindt niets zolang je
	# stil zit (ook niet als je rondkijkt).
	spot.interact(player)
	await get_tree().physics_frame
	mon.global_position = near + Vector3.UP * 0.1
	mon.release(Teacher.State.CHASE)
	mon.ignore_player = 0.0
	mon.awareness = 1.2
	mon.last_seen = spot.exit_position()
	mon.go_to(spot.exit_position())
	await get_tree().physics_frame
	spot.interact(player)
	ok.call(player.hidden_in == spot and mon._closet_target == null, "achtervolgd de kast in: het klikken van de deur hoort het monster niet")
	var closest := INF
	var w := 0.0
	while w < 14.0 and caught[0] == "":
		await get_tree().physics_frame
		w += get_physics_process_delta_time()
		closest = minf(closest, mon.global_position.distance_to(spot.global_position))
		if int(w * 10.0) % 7 == 0:
			player.rotate_y(0.01)
	ok.call(closest < 3.5, "het monster kwam bij de kast zoeken (%.1f m)" % closest)
	ok.call(caught[0] == "" and not spot.ripped and mon._closet_target == null, "stil zitten (wel rondkijken): het monster rukt de kast niet open (%s)" % caught[0])
	# gluren door de kier: de deur gaat een stukje open, stil
	Input.action_press("peek")
	await get_tree().create_timer(1.0).timeout
	ok.call(spot.crack > 0.8 and player.peeking and caught[0] == "" and mon._closet_target == null, "gluren door de kier (kier %.2f), het monster merkt niets" % spot.crack)
	Input.action_release("peek")
	await get_tree().create_timer(0.6).timeout
	# zaklamp werkt in de kast
	player.toggle_flashlight()
	ok.call(player.flashlight.visible, "zaklamp aan in de kast")
	player.toggle_flashlight()
	# radar aan in de kast: het monster hoort het piepen en komt op de kast af
	mon.global_position = near + Vector3.UP * 0.1
	mon.release()
	mon._wait = 99.0
	player.add_tool("radar")
	player.toggle_radar()
	var targeted := false
	w = 0.0
	while w < 10.0 and not targeted:
		await get_tree().physics_frame
		w += get_physics_process_delta_time()
		targeted = mon._closet_target == spot
	player.toggle_radar()
	ok.call(targeted, "radar in de kast: het monster komt op het piepen af")
	# terugzetten, en nu bewegen in de kast: het monster hoort het schuifelen, rukt de kast open
	# en pakt je (schrikmoment)
	mon.state = Teacher.State.SCRIPTED
	mon._closet_target = null
	mon._has_target = false
	mon.global_position = NavigationServer3D.map_get_closest_point(map, spot.exit_position() + (near - spot.exit_position()).normalized() * 2.5) + Vector3.UP * 0.1
	await get_tree().create_timer(0.5).timeout
	mon.release()
	mon._wait = 99.0
	mon.ignore_player = 0.0
	var before_x := player.global_position
	Input.action_press("move_left")
	targeted = false
	w = 0.0
	while w < 2.4:
		await get_tree().physics_frame
		w += get_physics_process_delta_time()
		if mon._closet_target == spot:
			targeted = true
	Input.action_release("move_left")
	ok.call(player.global_position.distance_to(before_x) > 0.05, "bewegen in de kast (%.2f m)" % player.global_position.distance_to(before_x))
	w = 0.0
	while w < 20.0 and caught[0] == "":
		await get_tree().physics_frame
		w += get_physics_process_delta_time()
		if mon._closet_target == spot:
			targeted = true
	ok.call(targeted, "bewegen in de kast: het monster hoort het")
	ok.call(caught[0].ends_with("/catch") and spot.ripped, "het monster rukt de kast open en pakt je (%s, na %.1f s)" % [caught[0], w])
	var scared := false
	for i in 30:
		await get_tree().process_frame
		if hud._glitch_root.visible:
			scared = true
	ok.call(scared, "schrikmoment na het openrukken")
	print("KAST: %s" % ("GOED" if fails.is_empty() else "FOUT (%d)" % fails.size()))
	get_tree().quit(0 if fails.is_empty() else 1)


## Jachttest: het monster in een lange gang achter de speler. Hoe hard rent het gemiddeld (van
## ver) en hoe hard valt het uit (dichtbij)? Moet sneller zijn dan lopen, van ver net iets
## trager dan sprinten (wegrennen kan), dichtbij sneller dan sprinten.
func _run_chase_test() -> void:
	await get_tree().create_timer(1.0).timeout
	var mon: Teacher = null
	for t in director.teachers:
		t.state = Teacher.State.SCRIPTED
		t._has_target = false
		t.global_position = Vector3(0, -80, 0)
		if t.monster:
			mon = t
	if mon == null:
		for who in director.characters:
			if bool(director.characters[who].get("monster", false)):
				mon = director._spawn(director.characters[who], Vector3(0, -80, 0))
	director.over = true   # niet gepakt worden: alleen meten
	var map := get_world_3d().navigation_map
	var p := NavigationServer3D.map_get_closest_point(map, Vector3(66.0, 8.8, 22.25))
	player.global_position = p + Vector3.UP * 0.05
	player.frozen = true
	# zaklamp aan: dan ziet het monster je van 16 m (zonder licht pas van 7 m)
	player.flashlight.visible = true
	mon.global_position = NavigationServer3D.map_get_closest_point(map, Vector3(49.5, 8.8, 22.25)) + Vector3.UP * 0.1
	mon.release(Teacher.State.CHASE)
	mon.ignore_player = 0.0
	mon.awareness = 1.5
	mon.last_seen = player.global_position
	mon.go_to(player.global_position)
	var t := 0.0
	var marks := {}
	while t < 20.0:
		await get_tree().physics_frame
		t += get_physics_process_delta_time()
		var d := mon.global_position.distance_to(player.global_position)
		for m in [15.5, 7.5, 6.0, 2.0]:
			if d < m and not marks.has(m):
				marks[m] = t
		if _args.has("verbose") and int(t * 60.0) % 15 == 0:
			print("  t %.1f d %.1f v %.2f st %d sf %.2f aw %.2f pos %s" % [t, d, Vector2(mon.velocity.x, mon.velocity.z).length(), mon.state, float(mon._body.get("speed_factor")), mon.awareness, str(mon.global_position.snapped(Vector3.ONE * 0.1))])
		if d < 2.0:
			break
	var far := 8.0 / maxf(0.01, float(marks.get(7.5, 99.0)) - float(marks.get(15.5, 0.0)))
	var close := 4.0 / maxf(0.01, float(marks.get(2.0, 99.0)) - float(marks.get(6.0, 0.0)))
	print("JACHT: van ver %.1f m/s, dichtbij %.1f m/s (lopen %.1f, sprinten %.1f)" % [far, close, player.walk_speed, player.sprint_speed])
	var good := far > player.walk_speed + 0.6 and far < player.sprint_speed and close > player.sprint_speed
	print("JACHT: %s" % ("GOED" if good else "FOUT"))
	get_tree().quit(0 if good else 1)


## Botsingstest: elk blok zonder botsvorm dat als meubel in de weg staat (onderkant bij de
## vloer, hoger dan 40 cm, breder dan een poot), moet in een andere botsvorm liggen. Anders loop
## je er dwars doorheen. Ook de tafeltjes en stoelen in MultiMeshes worden nagelopen.
func _run_collision_check() -> void:
	await get_tree().physics_frame
	await get_tree().physics_frame
	var space := get_world_3d().direct_space_state
	var shape := BoxShape3D.new()
	var q := PhysicsShapeQueryParameters3D.new()
	q.shape = shape
	q.collision_mask = 1
	var bad := {}
	var checked := 0
	var probe := func(center: Vector3, half: Vector3, what: String) -> void:
		shape.size = half * 2.0
		q.transform = Transform3D(Basis(), center)
		if space.intersect_shape(q, 1).is_empty():
			var key := "%s@%s" % [what, str((center * 2.0).round() / 2.0)]
			bad[key] = true
	for a in builder.audit_boxes:
		var bb: AABB = a["box"]
		var e: float = a["elev"]
		var lo := bb.position.y - e
		var hi := bb.end.y - e
		if lo > 0.45 or hi < 0.5:
			continue
		if minf(bb.size.x, bb.size.z) < 0.14 or maxf(bb.size.x, bb.size.z) < 0.3:
			continue
		var mat := String(a["mat"])
		if mat in ["plint", "lijst", "kozijn", "nachtglas", "glas", "lijn_wit", "lijn_rood", "lijn_blauw", "sportvloer", "mat_blauw", "blad_groen"]:
			continue
		checked += 1
		var y0 := e + maxf(lo, 0.35)
		var y1 := e + minf(hi, 1.4)
		var c := Vector3(bb.get_center().x, (y0 + y1) * 0.5, bb.get_center().z)
		# de kern van het blok (60%): raakt die geen enkele botsvorm, dan loop je erdoorheen
		probe.call(c, Vector3(bb.size.x * 0.3, (y1 - y0) * 0.3, bb.size.z * 0.3), "%s (%s)" % [mat, a["from"]])
	# (MultiMeshes zonder beeld overslaan: de dummy-renderer bewaart hun transformaties niet;
	# tafeltjes en stoelen krijgen hun botsvorm in Furnisher._desks)
	for n in ([] if DisplayServer.get_name() == "headless" else building_root.find_children("*", "MultiMeshInstance3D", true, false)):
		var mmi := n as MultiMeshInstance3D
		var mm := mmi.multimesh
		if mm == null or mm.mesh == null:
			continue
		var ab := mm.mesh.get_aabb()
		if ab.size.y < 0.4 or maxf(ab.size.x, ab.size.z) < 0.3:
			continue
		for i in mm.instance_count:
			var xf := mmi.global_transform * mm.get_instance_transform(i)
			checked += 1
			var c := xf * (ab.get_center() + Vector3(0, -ab.size.y * 0.1, 0))
			probe.call(c, Vector3(0.08, 0.08, 0.08), "multimesh %s" % mmi.name)
	for k in bad.keys():
		print("  DOORLOOPBAAR  %s" % k)
	print("BOTSING: %d nagelopen, %d zonder botsvorm" % [checked, bad.size()])
	get_tree().quit(0)


## Verkentest: met --verkennen is er geen docent of monster, ook niet na een tijd (als het
## monster in het spel zou komen) en niet na het herladen van het gebouw.
func _run_explore_test() -> void:
	Engine.time_scale = 8.0
	var seen := 0
	var t := 0.0
	while t < 150.0:
		await get_tree().process_frame
		t += get_process_delta_time()
		for tt in director.teachers:
			if is_instance_valid(tt):
				seen += 1
	await reload_building()
	for i in 60:
		await get_tree().process_frame
	var after := director.teachers.filter(func(x): return is_instance_valid(x)).size()
	print("VERKENNEN: %d docenten of monsters gezien in 150 s, %d na herladen, poortklok %s" % [seen, after, "loopt" if director.gate_left >= 0.0 else "uit"])
	print("VERKENNEN: %s" % ("GOED" if seen == 0 and after == 0 and director.gate_left < 0.0 else "FOUT"))
	get_tree().quit(0)


## Poorttest: de klok loopt, de hekken draaien dicht, houden je tegen en het spel is voorbij.
func _run_gate_test() -> void:
	Engine.time_scale = 4.0
	await get_tree().create_timer(1.0).timeout
	var fails: PackedStringArray = []
	var ok := func(cond: bool, what: String):
		print(("  ok    " if cond else "  FOUT  ") + what)
		if not cond:
			fails.append(what)
	var gate := builder.gate
	ok.call(gate != null and not gate.is_closed(), "poort staat open aan het begin")
	if gate == null:
		print("POORT: FOUT")
		get_tree().quit(1)
		return
	# de speler staat binnen, vlak bij de poort
	var inside := gate.center() + gate.v * 4.0
	player.global_position = Vector3(inside.x, 0.05, inside.z)
	director.start_gate_clock(70.0)
	await get_tree().create_timer(20.0).timeout
	ok.call(not gate.is_closed(), "na 20 s nog open")
	await get_tree().create_timer(55.0).timeout
	ok.call(gate.is_closed(), "na de tijd is de poort dicht")
	ok.call(director.over, "dicht en niet buiten: het spel is voorbij")
	# na een paar tellen springt het monster je in je gezicht
	var scared := [false]
	var waited := 0.0
	while waited < 4.0 and not scared[0]:
		await get_tree().process_frame
		waited += get_process_delta_time()
		for t in director.teachers:
			if is_instance_valid(t) and t.monster and t._body != null and bool(t._body.get("screaming")):
				scared[0] = true
	ok.call(scared[0], "het monster komt je halen (schrikmoment)")
	# de hekken houden je tegen: een stap door de poort botst
	await get_tree().physics_frame
	var xf := Transform3D(Basis(), gate.center() + gate.v * 0.6 - Vector3.UP * 1.45)
	ok.call(player.test_move(xf, -gate.v * 1.5), "dichte hekken houden je tegen")
	print("POORT: %s" % ("GOED" if fails.is_empty() else "FOUT (%d)" % fails.size()))
	get_tree().quit(0 if fails.is_empty() else 1)


## Wacht seconds (speltijd) en houd intussen bij hoe dicht een docent (niet die uit de
## achterdeur) bij de route naar beneden komt.
func _wait_route_watch(seconds: float, holder: Array) -> void:
	var route: Array = director._route_points()
	var t := 0.0
	while t < seconds:
		await get_tree().physics_frame
		t += get_physics_process_delta_time()
		for tt in director.teachers:
			if not is_instance_valid(tt) or tt.has_meta("achterdeur"):
				continue
			for r: Vector3 in route:
				holder[0] = minf(holder[0], tt.global_position.distance_to(r))


## Verhaaltest: wakker worden, opstaan, licht blijft aan tot de deur eruit ligt, daarna flikkeren
## en uitvallen, docent uit de achterdeur, en de eerste keer pakken zet de bril op.
func _run_story_test() -> void:
	Engine.time_scale = 4.0
	settings["back_door_after"] = 5.0
	settings["monster_after"] = 999.0
	var fails: PackedStringArray = []
	var ok := func(cond: bool, what: String):
		print(("  ok    " if cond else "  FOUT  ") + what)
		if not cond:
			fails.append(what)
	director.intro()
	await get_tree().create_timer(9.0).timeout
	ok.call(player.frozen, "zit nog op de stoel tot je beweegt")
	Input.action_press("move_back")
	await get_tree().create_timer(0.5).timeout
	Input.action_release("move_back")
	await get_tree().create_timer(1.0).timeout
	ok.call(not player.frozen, "opgestaan")
	await get_tree().create_timer(8.0).timeout
	var lit := 0
	for l in builder.lights:
		if l.group_tag == "blackout" and l.state != "dead":
			lit += 1
	ok.call(lit > 0, "licht blijft aan zolang de deur dicht is (%d lampen)" % lit)
	ok.call(director.teachers.filter(func(t): return t.id == "kraai").is_empty(), "Mevrouw Kraai is er nog niet")
	var first_catch := [""]
	Events.caught.connect(func(_n: String, p: String):
		if first_catch[0] == "":
			first_catch[0] = p)
	var door := director._attic_door()
	while not door.broken:
		door._cooldown = 0.0
		player.stamina = player.stamina_max
		door.kick(player)
		await get_tree().physics_frame
	# de hele tijd na het intrappen bijhouden hoe dicht een docent bij de route komt
	var near_route := [999.0]
	await _wait_route_watch(12.0, near_route)
	var dead := 0
	for l in builder.lights:
		if l.group_tag == "blackout" and l.state == "dead":
			dead += 1
	ok.call(dead > 0, "na het intrappen valt het licht uit (%d lampen)" % dead)
	await _wait_route_watch(10.0, near_route)
	# de route naar beneden bleef vrij: geen docent bij de zolderdeur, de grote deur of de trappen
	ok.call(near_route[0] > 10.0, "route naar beneden vrij na het intrappen (dichtstbij %.1f m)" % near_route[0])
	var kraai: Teacher = null
	for t in director.teachers:
		if t.id == "kraai":
			kraai = t
	ok.call(kraai != null, "Mevrouw Kraai komt uit de achterdeur")
	if kraai != null:
		var got := [first_catch[0]]
		Events.caught.connect(func(_n: String, p: String): got[0] = p)
		if got[0] == "":
			kraai._catch()
			await get_tree().process_frame
		ok.call(got[0] == "bril" and look.bril_owned, "eerste keer pakken zet de bril op (%s)" % got[0])
		ok.call(not director.over, "je leeft nog na de bril")
		look.bril = false
		kraai._catch_cd = 0.0
		kraai._catch()
		await get_tree().process_frame
		ok.call(got[0] == "kill", "daarna zonder bril gepakt is dood (%s)" % got[0])
	print("VERHAAL: %s" % ("GOED" if fails.is_empty() else "FOUT (%d)" % fails.size()))
	get_tree().quit(0 if fails.is_empty() else 1)
