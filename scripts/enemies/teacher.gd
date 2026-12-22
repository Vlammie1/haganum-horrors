class_name Teacher
extends CharacterBody3D
## Docent of monster: patrouilleert door het hele gebouw, hoort geluid, ziet de speler (veel
## verder als de zaklamp aan is, slechter met een labjas aan), jaagt, zoekt op de laatst
## geziene plek en straft bij aanraking. Na een straf loopt een docent weg en laat je een tijd
## met rust. Het monster ("monster": true) is trager dan sprinten, geeft een jacht na een tijd
## op en laat met geluid horen hoe dichtbij het is.
## Kasten: docenten maken ze nooit open. Het monster ziet niet in een kast, maar hoort het als
## er geluid uit komt (schuifelen, een blikje, de radar). Dan loopt het erheen en rukt de kast
## open. Het allerkleinste geluid (onder CLOSET_MIN) hoort het niet. Gluur je door de kier
## terwijl het vlakbij naar de kast kijkt, dan kan het je zien (met licht aan veel sneller).
## Deuren: het monster opent zelf alleen deuren tussen gangen, hallen en trappenhuizen
## (Door.monster_route). Voor een dichte deur naar een kamer blijft het staan luisteren; hoort
## het je erachter, of zit het je achterna, dan ramt het hem open (Door.monster_force).
## Waar je bent weet het alleen door wat het ziet (verder als je licht aan hebt, en schijn je
## het aan, dan merkt het dat ook van achteren) en wat het hoort (zie Events.make_noise).
## Verstoppertje: rondzwervend en uit het zicht klapt het monster soms in tot een kind dat met het
## gezicht naar de muur staat te tellen (hiding). Schijn je erop, kom je te dichtbij, of is het bij
## tien, dan vouwt het zich open (unfolding, ruim 2,5 s: je voorsprong) en begint de jacht.
## Gegevens uit data/characters.json. Geen echte personen.

enum State { PATROL, INVESTIGATE, CHASE, SCRIPTED, COOLDOWN }

## Zachter dan dit uit een kast hoort het monster niet.
const CLOSET_MIN := 2.0
## Zit het monster je achterna en is het dichterbij dan dit (m), dan laat het een wekker liggen.
const LURE_KEEP_CHASE := 10.0
## Het monster valt uit als het je ziet en dichterbij is dan dit (m): tot LUNGE_FACTOR keer zo snel.
const LUNGE_RANGE := 7.0
const LUNGE_FACTOR := 1.35
## Tijdens een jacht volgt het monster je ook zonder je te zien (het hoort en ruikt je), zolang je
## dichterbij bent dan dit en niet in een kast zit.
const TRACK_RANGE := 10.0
## Gluren door de kier: zo dichtbij moet het monster zijn om je te kunnen zien (met licht verder).
const PEEK_SEEN := 5.5
const PEEK_SEEN_LIGHT := 11.0
## Luisteren bij een dichte deur: een geluid achter de deur binnen deze afstand (en minstens zo
## hard) en het ramt de deur open.
const DOOR_LISTEN_RANGE := 10.0
const DOOR_LISTEN_LOUD := 2.5
## Klaar met zoeken: zo lang (s) blijft het monster weg van de plek waar het net zocht. Het kiest
## dan alleen punten die minstens LEAVE_DIST meter verderop liggen, en stapt even steviger door,
## zodat je vanuit een kast hoort dat het echt vertrekt.
const LEAVE_TIME := 45.0
const LEAVE_DIST := 20.0
## Ingevouwen: zo dichtbij merkt het je zonder licht, en zo lang mag je erop schijnen.
const HIDE_NEAR := 2.6
const HIDE_LIT := 0.8
const HIDE_LIT_RANGE := 13.0
## Zo lang duurt het openvouwen (s).
const UNFOLD_TIME := 2.7

var id := "vos"
var display_name := "Meneer Vos"
var walk_speed := 1.5
var chase_speed := 3.6
var hearing := 1.0
var sight_range := 14.0
var punishment := "homework"
var giant := false
var bril := false
var face_texture := ""
var look_def := {}
## Mevrouw Kraai: zet bij de eerste keer pakken de examenbril op in plaats van te straffen.
var gives_bril := false
## Echt monster in plaats van een mens (eigen lichaam, stem en gedrag).
var monster := false
## Zit achter zijn bureau ("seat" in characters.json): gaat op in zijn bezigheid en merkt je
## alleen van dichtbij op. Dan staat hij op en wordt hij een gewone docent.
var seated := false
## Zolang dit loopt, negeert de docent de speler (na een straf of een opgegeven jacht).
var ignore_player := 0.0
var chase_time := 0.0
## Snelheid tijdens een gescripte gebeurtenis (0 = standaard).
var scripted_speed := 0.0
## Alleen voor screenshots: vaste jachtigheid van het monster (-1 = vanzelf).
var force_agitated := -1.0

var state := State.PATROL
var home := Vector3.ZERO
var player: Player
var awareness := 0.0
var last_seen := Vector3.ZERO

var _agent: NavigationAgent3D
var _target := Vector3.ZERO
var _has_target := false
var _wait := 0.0
var _step_dist := 0.0
var _step_audio: AudioStreamPlayer3D
var _sub_audio: AudioStreamPlayer3D
var _visual: Node3D
var _body: Node3D
var _walk_t := 0.0
var _gravity: float = ProjectSettings.get_setting("physics/3d/default_gravity", 9.8)
var _door_cd := 0.0
var _catch_cd := 0.0
var _stuck_t := 0.0
var _last_pos := Vector3.ZERO
var _scripted_done := Callable()
var _voice: MonsterVoice
## Deuren die docenten net zelf openduwden: het open- en dichtgaan daarvan is geen spoor.
static var _passed_doors := {}
var _agitated := 0.0
var _passing_player := false
## De kast waar het monster geluid uit hoorde; het gaat hem openmaken.
var _closet_target: HideSpot = null
## Net de jacht kwijt: zolang dit loopt, rent het monster nog naar de laatst geziene plek.
var _hunt_t := 0.0
## De dichte deur waar het monster voor staat te luisteren, en hoe lang nog.
var _listen_door: Door = null
var _listen_t := 0.0
## Hier heeft het net gezocht; zolang _leave_t loopt, blijft het daar weg.
var _leave_from := Vector3.ZERO
var _leave_t := 0.0
## Komt langs bij de kast waar je in zit (de regie stuurt het), zonder te weten dat je er bent.
var _visiting := false
## Ingevouwen als kind, met het gezicht naar de muur.
var hiding := false
## Bezig zich open te vouwen; staat zolang stil.
var unfolding := false
var _hide_cd := 45.0
var _lit_t := 0.0
var _unfold_seen := false
## Staat stil aan het eind van de gang naar je te kijken; is weg zodra je wegkijkt.
var _stare_t := 0.0
var _stare_cd := 60.0


func setup(def: Dictionary, p_player: Player, p_home: Vector3) -> void:
	id = String(def.get("id", id))
	display_name = String(def.get("display_name", display_name))
	walk_speed = float(def.get("walk_speed", walk_speed))
	chase_speed = float(def.get("chase_speed", chase_speed))
	hearing = float(def.get("hearing", hearing))
	sight_range = float(def.get("sight_range", sight_range))
	punishment = String(def.get("punishment", punishment))
	giant = bool(def.get("giant", false))
	bril = bool(def.get("bril", false))
	face_texture = String(def.get("face_texture", ""))
	look_def = def.get("look", {})
	gives_bril = bril
	monster = bool(def.get("monster", false))
	seated = String(def.get("seat", "")) != ""
	player = p_player
	home = p_home


func _ready() -> void:
	collision_layer = 8
	collision_mask = 1
	floor_snap_length = 0.4
	floor_max_angle = deg_to_rad(50.0)
	var scale_f := 1.18 if giant else 1.0
	var cs := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.32
	cap.height = 1.9
	cs.shape = cap
	cs.position.y = 0.95
	add_child(cs)
	_build_visual(scale_f)
	if seated:
		_body.set("seated", true)

	_agent = NavigationAgent3D.new()
	_agent.path_desired_distance = 0.6
	_agent.target_desired_distance = 0.8
	_agent.radius = 0.35
	_agent.height = 1.9
	_agent.path_max_distance = 3.0
	add_child(_agent)

	_step_audio = AudioStreamPlayer3D.new()
	_step_audio.bus = "World"
	# het monster hoor je pas van dichtbij: je hart gaat eerder tekeer dan je het hoort
	_step_audio.unit_size = (4.5 if monster else 9.0) if giant else 3.5
	_step_audio.max_distance = (36.0 if monster else 70.0) if giant else 28.0
	_step_audio.attenuation_filter_cutoff_hz = 2500.0 if giant else 5000.0
	add_child(_step_audio)
	if monster:
		_voice = MonsterVoice.new()
		_voice.player = player
		add_child(_voice)
	if giant:
		_sub_audio = AudioStreamPlayer3D.new()
		_sub_audio.bus = "World"
		_sub_audio.unit_size = 6.0 if monster else 14.0
		_sub_audio.max_distance = 40.0 if monster else 90.0
		_sub_audio.stream = Sfx.get_stream("sub")
		add_child(_sub_audio)
	Events.noise.connect(_on_noise)
	Events.lure.connect(lure)
	if monster:
		# de radar piept op de frequentie waar het monster op reageert
		Events.radar_ping.connect(_on_noise)
	_last_pos = global_position


## Mensfiguur met eigen kleding en haar (zie "look" in data/characters.json), of het monster.
func _build_visual(_s: float) -> void:
	if monster:
		var mb := MonsterBody.new()
		mb.configure(look_def)
		mb.cracked.connect(func(part: int):
			if _voice != null:
				_voice.crack(part))
		_body = mb
		add_child(_body)
		_visual = _body
		return
	var hb := Humanoid.new()
	hb.configure(look_def)
	if giant:
		hb.height = maxf(hb.height, 2.1)
		hb.hunch = maxf(hb.hunch, 0.28)
	_body = hb
	add_child(_body)
	_visual = _body


# ---------------------------------------------------------------- gedrag

func go_to(p: Vector3) -> void:
	# niet elk frame een nieuw pad laten zoeken als het doel nauwelijks verschuift (in een jacht
	# kwam go_to elk frame): tot het nieuwe pad klaar is staat de docent anders even stil
	if _has_target and p.distance_to(_target) < 0.35:
		return
	_target = p
	_has_target = true
	_agent.target_position = p


func scripted_walk(p: Vector3, done: Callable = Callable()) -> void:
	state = State.SCRIPTED
	_scripted_done = done
	go_to(p)


func release(to_state := State.PATROL) -> void:
	state = to_state
	_has_target = false


## Een wekker gaat af: het monster komt erop af, waar in het gebouw het ook is, en snuift daar
## rond. Zo lok je het weg van waar je moet zijn. Niet als het je nu van dichtbij achternazit.
func lure(pos: Vector3) -> void:
	if not monster or seated or state == State.SCRIPTED or ignore_player > 0.0:
		return
	if state == State.CHASE and player != null and global_position.distance_to(player.global_position) < LURE_KEEP_CHASE:
		return
	_closet_target = null
	_listen_door = null
	_visiting = true
	_hunt_t = 0.0
	_wait = 0.0
	state = State.INVESTIGATE
	go_to(pos)


func _on_noise(pos: Vector3, loudness: float) -> void:
	if _closet_heard(pos, loudness):
		return
	# het staat bij een dichte deur te luisteren en hoort iets erachter: erdoor
	if monster and _listen_door != null and is_instance_valid(_listen_door) and loudness >= DOOR_LISTEN_LOUD:
		if _listen_door.global_position.distance_to(pos) < DOOR_LISTEN_RANGE and _behind_door(_listen_door, pos):
			var d := _listen_door
			_listen_door = null
			state = State.INVESTIGATE
			_hunt_t = 4.0
			go_to(pos)
			d.monster_force(self)
			return
	if seated:
		# hij zit verdiept in zijn partij: alleen een hard geluid vlakbij haalt hem eruit
		if state != State.SCRIPTED and global_position.distance_to(pos) < loudness * hearing * 0.35:
			stand_up()
			state = State.INVESTIGATE
			go_to(pos)
		return
	if state == State.SCRIPTED or state == State.CHASE or state == State.COOLDOWN or ignore_player > 0.0:
		return
	var d := global_position.distance_to(pos)
	# geluid vlak naast je (een deur die je zelf openduwde) is geen reden om te gaan kijken;
	# anders blijft een docent eindeloos bij een deur staan die steeds open en dicht gaat
	if d < 3.0 or _own_door_noise(pos):
		return
	var dir := _director()
	if dir != null and dir.route_protected(self, pos):
		return
	var floors_apart := absf(global_position.y - pos.y) > 3.0
	var reach := loudness * hearing * (0.45 if floors_apart else 1.0)
	if d <= reach:
		state = State.INVESTIGATE
		go_to(pos)
		_wait = 0.0


## Het monster hoort geluid uit de kast waar de speler in zit: erheen en openmaken.
func _closet_heard(pos: Vector3, loudness: float) -> bool:
	if not monster or player == null or player.hidden_in == null or state == State.SCRIPTED or ignore_player > 0.0:
		return false
	var spot: HideSpot = player.hidden_in
	var flat := Vector2(pos.x - spot.global_position.x, pos.z - spot.global_position.z).length()
	if flat > 1.5 or absf(pos.y - spot.global_position.y) > 2.5 or loudness < CLOSET_MIN:
		return false
	# zijn eigen gebeuk op een deur naast de kast is geen geluid uit de kast
	if _own_door_noise(pos):
		return false
	var floors_apart := absf(global_position.y - pos.y) > 3.0
	if global_position.distance_to(pos) > loudness * hearing * (0.45 if floors_apart else 1.0):
		return false
	_closet_target = spot
	state = State.INVESTIGATE
	awareness = 0.0
	_wait = 0.0
	go_to(spot.exit_position())
	return true


## Zittend: niet lopen, alleen opkijken als je heel dichtbij komt of met licht in zijn gezicht.
func _seated_tick(delta: float) -> void:
	velocity = Vector3.ZERO
	_body.call("animate", delta, 0.0, false)
	if player == null or ignore_player > 0.0 or state == State.SCRIPTED or player.hidden_in != null:
		return
	var d := global_position.distance_to(player.global_position)
	var reach := 2.5 * (2.0 if player.light_visible() else 1.0) * maxf(0.3, float(player.stealth_factor()))
	if d > reach:
		awareness = maxf(0.0, awareness - delta)
		return
	var q := PhysicsRayQueryParameters3D.create(global_position + Vector3.UP * 1.2, player.camera.global_position, 1)
	q.exclude = [get_rid(), player.get_rid()]
	if not get_world_3d().direct_space_state.intersect_ray(q).is_empty():
		return
	awareness += delta * 1.5
	if awareness >= 1.0:
		stand_up()
		state = State.CHASE
		chase_time = 0.0
		last_seen = player.global_position


## Opstaan van de stoel: een stap opzij, dan loopt hij als een gewone docent.
func stand_up() -> void:
	if not seated:
		return
	seated = false
	_body.set("seated", false)
	var side := global_transform.basis.x
	var map := get_world_3d().navigation_map
	var p := NavigationServer3D.map_get_closest_point(map, global_position + side * 0.8)
	if p != Vector3.ZERO and p.distance_to(global_position) < 2.0:
		global_position = p + Vector3.UP * 0.05
	home = global_position


## Speltijd in seconden (loopt mee met Engine.time_scale).
static func _now() -> float:
	return Time.get_ticks_msec() * 0.001 * Engine.time_scale


func _own_door_noise(pos: Vector3) -> bool:
	var now := _now()
	for k in _passed_doors.keys():
		var e: Dictionary = _passed_doors[k]
		if now - float(e.t) > 6.0:
			_passed_doors.erase(k)
		elif (e.pos as Vector3).distance_to(pos) < 1.5:
			return true
	return false


func _physics_process(delta: float) -> void:
	_door_cd = maxf(0.0, _door_cd - delta)
	_catch_cd = maxf(0.0, _catch_cd - delta)
	ignore_player = maxf(0.0, ignore_player - delta)
	_hunt_t = maxf(0.0, _hunt_t - delta)
	_leave_t = maxf(0.0, _leave_t - delta)
	if _passing_player and ignore_player <= 0.0 and player != null:
		remove_collision_exception_with(player)
		_passing_player = false
	if seated:
		_seated_tick(delta)
		return
	if monster and _fold_tick(delta):
		return
	if state != State.SCRIPTED and player != null:
		_perceive(delta)
		_think(delta)
	if _listen_door != null:
		_listen_tick(delta)

	if not is_on_floor():
		velocity.y -= _gravity * delta
	var speed := walk_speed
	match state:
		State.CHASE:
			speed = chase_speed
		State.SCRIPTED:
			speed = scripted_speed if scripted_speed > 0.0 else walk_speed * 1.35
		State.INVESTIGATE:
			speed = walk_speed * (1.3 if monster else 1.15)
			if monster and _hunt_t > 0.0:
				speed = chase_speed * 0.9
		State.COOLDOWN:
			speed = walk_speed * 1.2
		State.PATROL:
			if leaving():
				speed = walk_speed * 1.35
	var accel := 8.0
	if monster:
		# schokkerig: rukken en stiltes, gemiddeld even snel
		var sf := float(_body.get("speed_factor"))
		# heeft het je in het vizier en is het dichtbij, dan valt het uit: zonder stiltes en even
		# sneller dan jij sprint. Op afstand blijft het iets trager, zodat wegrennen (met je
		# stamina) kan.
		if state == State.CHASE and player != null and player.hidden_in == null:
			var pd := global_position.distance_to(player.global_position)
			if pd < LUNGE_RANGE:
				sf = maxf(sf, 1.15) * lerpf(LUNGE_FACTOR, 1.0, pd / LUNGE_RANGE)
		speed *= sf
		if state == State.CHASE:
			accel = 14.0
	var hv := Vector3.ZERO
	if _has_target:
		var next := _agent.get_next_path_position()
		if _agent.is_navigation_finished() or global_position.distance_to(_target) < 0.9:
			_arrived()
		else:
			var to := next - global_position
			to.y = 0.0
			if to.length() < 0.05:
				to = _target - global_position
				to.y = 0.0
			hv = to.normalized() * speed
	velocity.x = lerpf(velocity.x, hv.x, clampf(accel * delta, 0.0, 1.0))
	velocity.z = lerpf(velocity.z, hv.z, clampf(accel * delta, 0.0, 1.0))
	_step_up(delta)
	move_and_slide()

	var flat := Vector2(velocity.x, velocity.z)
	if flat.length() > 0.2:
		var yaw := atan2(-velocity.x, -velocity.z)
		rotation.y = lerp_angle(rotation.y, yaw, clampf(6.0 * delta, 0.0, 1.0))
	_animate(delta, flat.length())
	if monster:
		var ag := 1.0 if state == State.CHASE else (0.45 if state == State.INVESTIGATE else 0.0)
		if force_agitated >= 0.0:
			ag = force_agitated
		_agitated = move_toward(_agitated, ag, delta * 1.5)
		_body.set("agitated", _agitated)
		if _voice != null:
			_voice.may_mimic = state == State.PATROL and ignore_player <= 0.0 and player != null and player.hidden_in == null
			_voice.update_voice(delta, _agitated, flat.length() > 0.2)
	_doors()
	_unstick(delta)


func _arrived() -> void:
	_has_target = false
	if state == State.SCRIPTED:
		state = State.COOLDOWN
		if _scripted_done.is_valid():
			var cb := _scripted_done
			_scripted_done = Callable()
			cb.call()
	elif state == State.INVESTIGATE:
		if _visiting:
			# langs de kast: snuiven, rondkijken, en weer verder
			_visiting = false
			_wait = randf_range(2.0, 3.5)
			if _voice != null:
				_voice.sniff()
			return
		if _closet_target != null:
			var spot := _closet_target
			_closet_target = null
			var dir := _director()
			if is_instance_valid(spot) and dir != null and dir.has_method("monster_open_closet"):
				dir.monster_open_closet(self, spot)
				return
		_wait = randf_range(2.5, 4.5)
	elif state == State.PATROL:
		# even blijven staan en luisteren, dan verder
		_wait = randf_range(1.5, 6.0)
		if monster and _hide_cd <= 0.0 and randf() < 0.6:
			hide_as_child()
	elif state == State.COOLDOWN:
		_wait = randf_range(1.0, 3.0)


func _think(delta: float) -> void:
	match state:
		State.PATROL:
			if not _has_target:
				_wait -= delta
				if _wait <= 0.0:
					_pick_patrol_point()
		State.INVESTIGATE:
			if not _has_target:
				_wait -= delta
				rotation.y += delta * 0.8
				if _wait <= 0.0:
					state = State.PATROL
					_closet_target = null
					_visiting = false
					_leave_here()
		State.CHASE:
			chase_time += delta
			go_to(last_seen)
			# in een kast pakt niemand je zomaar; het monster trekt hem alleen open als het je hoorde
			var can_reach := player.hidden_in == null
			if can_reach and global_position.distance_to(player.global_position) < (1.5 if giant else 1.25) and _catch_cd <= 0.0 and awareness > 0.5 and _can_grab():
				_catch()
			elif monster and chase_time > 22.0:
				# het monster geeft de jacht op en zwerft een tijd ergens anders heen
				give_up(14.0)
		State.COOLDOWN:
			if not _has_target:
				_wait -= delta
				if _wait <= 0.0:
					if ignore_player > 0.0:
						# nog uit de buurt blijven: verder weg lopen
						_walk_far()
					else:
						state = State.PATROL


## Het zoeken is klaar: hier is niets, dus een tijd ergens ver weg verder.
func _leave_here() -> void:
	if not monster:
		return
	_leave_from = global_position
	_leave_t = LEAVE_TIME
	_wait = 0.0


## Loopt het monster nu weg van de plek waar het net zocht?
func leaving() -> bool:
	return _leave_t > 0.0 and global_position.distance_to(_leave_from) < LEAVE_DIST


func _pick_patrol_point() -> void:
	var dir := _director()
	if dir != null:
		var p: Vector3 = dir.patrol_target(self)
		if p != Vector3.INF:
			go_to(p)
			return
	var map := get_world_3d().navigation_map
	for i in 12:
		var p := NavigationServer3D.map_get_random_point(map, 1, false)
		var builder: BuildingBuilder = get_tree().current_scene.get("builder")
		var inside := builder == null or builder.is_indoor(p)
		if p != Vector3.ZERO and inside and absf(p.y - home.y) < 1.5 and p.distance_to(home) < 40.0:
			# niet naar een plek waar het toch niet bij kan (dan bleef het voor een dichte deur hangen)
			if monster and dir != null and not dir._reachable(global_position, p, [], true):
				continue
			go_to(p)
			return
	go_to(home)
	_wait = 2.0


func _director() -> Node:
	var scene := get_tree().current_scene
	if scene == null:
		return null
	return scene.get("director") as Node


## Wegwandelen naar een punt ver van de speler, en een tijd geen interesse tonen.
func walk_away(seconds: float) -> void:
	# niet vast komen te zitten tegen de speler die in de weg staat
	if player != null:
		add_collision_exception_with(player)
		_passing_player = true
	state = State.COOLDOWN
	awareness = 0.0
	chase_time = 0.0
	ignore_player = maxf(ignore_player, seconds)
	_walk_far()


func _walk_far() -> void:
	var dir := _director()
	var p := Vector3.INF
	if dir != null:
		p = dir.far_point(self, 22.0)
	if p == Vector3.INF:
		p = home
	go_to(p)


## Jacht opgeven en een tijd ergens anders gaan zoeken.
func give_up(seconds: float) -> void:
	walk_away(seconds)


## Niet door een muur of een dichte deur heen grijpen.
func _can_grab() -> bool:
	var q := PhysicsRayQueryParameters3D.create(global_position + Vector3.UP * 1.5, player.camera.global_position, 1)
	q.exclude = [get_rid(), player.get_rid()]
	return get_world_3d().direct_space_state.intersect_ray(q).is_empty()


## Zien: binnen het zichtveld, vrije zichtlijn, en afhankelijk van licht, bukken en verstoppen.
func _perceive(delta: float) -> void:
	var eye := global_position + Vector3.UP * 1.9
	var target := player.camera.global_position
	var to := target - eye
	var dist := to.length()
	var seen := false
	if ignore_player > 0.0:
		awareness = 0.0
		return
	var reach := sight_range * (1.0 if player.light_visible() else 0.45)
	# staand 1, gebukt 0,7, liggend 0,4, onder een tafel 0,2 (zie Player.stealth_factor)
	if player.has_method("stealth_factor"):
		reach *= maxf(0.15, float(player.stealth_factor()))
	elif player.is_crouching():
		reach *= 0.7
	var disguised := bool(player.get("lab_coat")) and not monster
	if disguised:
		reach *= 0.6
	# niemand kijkt in een kast (het monster hoort je hooguit, zie _closet_heard); gluur je door
	# de kier, dan kan het monster je van dichtbij zien, met licht aan van veel verder
	var peek_seen := false
	if player.hidden_in != null:
		reach = 0.0
		var spot: HideSpot = player.hidden_in
		var front := spot.exit_position() - spot.global_position
		front.y = 0.0
		var from_spot := global_position - spot.global_position
		from_spot.y = 0.0
		# alleen wie voor de kast staat, ziet iets door de kier of de spleten
		var in_front := front.normalized().dot(from_spot.normalized()) > 0.3
		if monster and in_front and bool(player.get("peeking")):
			reach = PEEK_SEEN_LIGHT if player.light_visible() else PEEK_SEEN
			peek_seen = true
		elif monster and in_front and player.light_visible():
			# licht in een dichte kast schijnt door de spleten
			reach = 3.0
			peek_seen = true
	# schijn je het monster aan, dan merkt het dat ook als het de andere kant op kijkt
	var lit := monster and player.hidden_in == null and _lit_by_flashlight(dist)
	# zit je in een kast, dan telt vlak naast je staan niet: alleen de kier of licht verraadt je
	var close := player.hidden_in == null
	if dist < reach or (dist < 1.6 and close) or lit:
		var fwd := -global_transform.basis.z
		var facing := fwd.dot(to.normalized())
		if facing > (0.6 if peek_seen else 0.35) or (dist < 2.0 and close) or lit:
			var q := PhysicsRayQueryParameters3D.create(eye, target, 1 | 2)
			q.exclude = [get_rid(), player.get_rid()]
			if peek_seen:
				# de kast zelf houdt de blik niet tegen: je oog zit achter de kier
				q.exclude = [get_rid(), player.get_rid(), (player.hidden_in as HideSpot).body_rid()]
			if get_world_3d().direct_space_state.intersect_ray(q).is_empty():
				seen = true
	if seen and peek_seen:
		# een oog achter een kier: het duurt even voor het dat doorheeft
		awareness = minf(1.2, awareness + delta * (0.9 if player.light_visible() else 0.45) / (0.6 + dist * 0.12))
		if awareness >= 1.0 and _closet_target == null and state != State.SCRIPTED:
			var spot: HideSpot = player.hidden_in
			_closet_target = spot
			state = State.INVESTIGATE
			_wait = 0.0
			if _voice != null:
				_voice.scream()
			go_to(spot.exit_position())
		return
	if seen:
		var gain := 1.6 if lit and facing_away(target) else 1.0
		awareness = minf(1.5, awareness + delta / (0.25 + dist * 0.06) * (0.5 if disguised else 1.0) * gain)
		if awareness >= 1.0:
			if state != State.CHASE:
				chase_time = 0.0
				if _voice != null:
					_voice.scream()
			state = State.CHASE
			last_seen = player.global_position
	elif monster and state == State.CHASE and player.hidden_in == null and dist < TRACK_RANGE:
		# het jaagt: ook om een hoek of in het donker volgt het je op het gehoor
		last_seen = player.global_position
		awareness = maxf(awareness - delta * 0.1, 0.6)
	else:
		awareness = maxf(0.0, awareness - delta * (0.6 if monster else 0.35))
		if state == State.CHASE and awareness < 0.4:
			# kwijt: zoek op de laatst geziene plek (het monster rent er nog even naartoe)
			state = State.INVESTIGATE
			if monster:
				_hunt_t = 6.0
			go_to(last_seen)


# ---------------------------------------------------------------- verstoppertje

## Ziet de speler dit punt nu (binnen beeld en zonder muur ertussen)?
func _player_sees(p: Vector3, margin := 0.35) -> bool:
	if player == null:
		return false
	var cam := player.camera
	var to := p - cam.global_position
	if (-cam.global_transform.basis.z).dot(to.normalized()) < margin:
		return false
	return _free_line(p)


func _free_line(p: Vector3) -> bool:
	var q := PhysicsRayQueryParameters3D.create(p, player.camera.global_position, 1)
	q.exclude = [get_rid(), player.get_rid()]
	return get_world_3d().direct_space_state.intersect_ray(q).is_empty()


## Klapt in tot een kind en gaat met het gezicht naar de dichtstbijzijnde muur staan tellen.
## Alleen als de speler het niet ziet gebeuren. force: ook zonder muur in de buurt (tests).
func hide_as_child(force := false) -> bool:
	if hiding or unfolding or state != State.PATROL or player == null:
		return false
	if not force and (ignore_player > 0.0 or player.hidden_in != null or _free_line(global_position + Vector3.UP * 1.2)):
		return false
	var space := get_world_3d().direct_space_state
	var from := global_position + Vector3.UP * 1.0
	var best := 3.0
	var hit_pos := Vector3.INF
	for k in 16:
		var dir := Vector3.FORWARD.rotated(Vector3.UP, TAU * k / 16.0)
		var q := PhysicsRayQueryParameters3D.create(from, from + dir * 3.0, 1)
		q.exclude = [get_rid()]
		var hit := space.intersect_ray(q)
		if hit.is_empty() or absf((hit.normal as Vector3).y) > 0.2 or hit.collider.has_meta("interactable"):
			continue
		var d := from.distance_to(hit.position)
		if d < best:
			best = d
			hit_pos = hit.position
			rotation.y = atan2(hit.normal.x, hit.normal.z)
	if hit_pos == Vector3.INF and not force:
		return false
	if hit_pos != Vector3.INF:
		# de armen steunen tegen de muur
		var back := global_transform.basis.z
		var stand := hit_pos + back * 0.40
		stand.y = global_position.y
		if not test_move(global_transform, stand - global_position):
			global_position = stand
	hiding = true
	_hide_cd = randf_range(70.0, 130.0)
	_lit_t = 0.0
	_has_target = false
	velocity = Vector3.ZERO
	awareness = 0.0
	(_body as MonsterBody).set_unfold(0.0)
	(_body as MonsterBody).counting = true
	_voice.start_count()
	return true


## Openvouwen, en daarna doen wat state zegt.
func unfold_now() -> void:
	if not hiding:
		return
	hiding = false
	unfolding = true
	var mb := _body as MonsterBody
	mb.counting = false
	mb.unfold_time = UNFOLD_TIME
	mb.unfold_target = 1.0
	_unfold_seen = player != null and global_position.distance_to(player.global_position) < 16.0 and _free_line(global_position + Vector3.UP * 1.1)


## Ingevouwen, bezig met openvouwen of starend: dan loopt het niet. Geeft true zolang dat duurt.
func _fold_tick(delta: float) -> bool:
	_hide_cd -= delta
	var mb := _body as MonsterBody
	if state == State.SCRIPTED and (hiding or unfolding):
		# een scène neemt het over
		hiding = false
		unfolding = false
		mb.counting = false
		mb.set_unfold(1.0)
	if hiding:
		velocity = Vector3.ZERO
		mb.agitated = 0.0
		mb.animate(delta, 0.0)
		var done := _voice.count_tick(delta)
		if state != State.PATROL:
			# een wekker, een kast of een geluid: het spel is uit
			unfold_now()
			return true
		if player != null and ignore_player <= 0.0 and player.hidden_in == null:
			var d := global_position.distance_to(player.global_position)
			var lit := d < HIDE_LIT_RANGE and _lit_by_flashlight(d) and _free_line(global_position + Vector3.UP * 1.1)
			_lit_t = _lit_t + delta if lit else maxf(0.0, _lit_t - delta * 0.5)
			var close := d < HIDE_NEAR and _free_line(global_position + Vector3.UP * 1.1)
			if _lit_t > HIDE_LIT or close:
				state = State.CHASE
				chase_time = 0.0
				awareness = 1.5
				last_seen = player.global_position
				unfold_now()
				return true
		if done:
			_voice.say("nablijver_gezien", 2.0, 40.0, 1.0)
			unfold_now()
		return true
	if unfolding:
		velocity = Vector3.ZERO
		_agitated = 0.0
		mb.animate(delta, 0.0)
		if state == State.CHASE and player != null:
			# draait zich langzaam naar je toe terwijl het langer wordt
			var to := player.global_position - global_position
			rotation.y = lerp_angle(rotation.y, atan2(-to.x, -to.z), clampf(delta * 1.6, 0.0, 1.0))
			last_seen = player.global_position
		if mb.unfold >= 1.0:
			unfolding = false
			if state == State.CHASE:
				_voice.scream()
			elif state == State.PATROL and _unfold_seen:
				# het heeft uitgeteld waar je bij stond: nu komt het zoeken
				_voice.say("nablijver_ikkom", 3.0, 40.0)
				state = State.INVESTIGATE
				go_to(player.global_position)
			_wait = 0.4
		return true
	return _stare_tick(delta)


## Aan het eind van een lange gang: het staat daar alleen maar. Kijk je weg, dan is het weg.
func _stare_tick(delta: float) -> bool:
	_stare_cd -= delta
	if _stare_t <= 0.0:
		if _stare_cd > 0.0 or state != State.PATROL or ignore_player > 0.0 or player == null or player.hidden_in != null:
			return false
		var d := global_position.distance_to(player.global_position)
		if d < 15.0 or d > 34.0 or not _player_sees(global_position + Vector3.UP * 1.9, 0.75):
			return false
		_stare_cd = randf_range(80.0, 140.0)
		_stare_t = randf_range(4.0, 7.0)
	_stare_t -= delta
	if state != State.PATROL:
		_stare_t = 0.0
		return false
	velocity = Vector3.ZERO
	var to := player.global_position - global_position
	rotation.y = lerp_angle(rotation.y, atan2(-to.x, -to.z), clampf(delta * 5.0, 0.0, 1.0))
	var mb := _body as MonsterBody
	mb.agitated = 0.0
	mb.animate(delta, 0.0)
	_voice.may_mimic = false
	_voice.update_voice(delta, 0.0, false)
	if to.length() < 12.0:
		# je loopt ernaartoe: dan is het gewoon het monster
		_stare_t = 0.0
		return false
	if not _player_sees(global_position + Vector3.UP * 1.4, 0.45):
		_stare_t = 0.0
		var dir := _director()
		var p: Vector3 = dir.far_point(self, 18.0) if dir != null else Vector3.INF
		if p != Vector3.INF and not _player_sees(p + Vector3.UP * 1.4, 0.2):
			global_position = p + Vector3.UP * 0.05
			_last_pos = global_position
			_has_target = false
			_wait = 2.0
	return true


## Valt de bundel van de zaklamp op het monster (binnen bereik en binnen de lichtkegel)?
func _lit_by_flashlight(dist: float) -> bool:
	if not player.light_visible():
		return false
	var fl: SpotLight3D = player.flashlight
	if dist > fl.spot_range * 0.9:
		return false
	var to_me := (global_position + Vector3.UP * 1.4) - fl.global_position
	var fwd := -fl.global_transform.basis.z
	return fwd.dot(to_me.normalized()) > cos(deg_to_rad(fl.spot_angle * 0.8))


## Kijkt het monster nu van p af?
func facing_away(p: Vector3) -> bool:
	var to := p - global_position
	to.y = 0.0
	return (-global_transform.basis.z).dot(to.normalized()) < 0.2


## Ligt p aan de andere kant van de deur dan het monster?
func _behind_door(d: Door, p: Vector3) -> bool:
	var n := d.global_transform.basis.z
	var me := (global_position - d.global_position).dot(n)
	var it := (p - d.global_position).dot(n)
	return signf(me) != signf(it) or absf(it) < 0.3


## Wil het monster nu door een dichte deur heen? Alleen als het jaagt, je net kwijt is of
## geluid uit een kast hoorde.
func wants_in() -> bool:
	return state == State.CHASE or _hunt_t > 0.0 or _closet_target != null


## Langs de kast lopen waar de speler in zit (de regie kiest de plek): het weet niet dat je
## er bent, het snuift wat rond en loopt weer verder.
func visit(p: Vector3) -> void:
	if state != State.PATROL or seated:
		return
	_visiting = true
	state = State.INVESTIGATE
	_wait = 0.0
	go_to(p)


## Voor een dichte deur staan luisteren, dan een andere kant op.
func _listen_tick(delta: float) -> void:
	if not is_instance_valid(_listen_door) or _listen_door.is_open or state == State.CHASE or state == State.SCRIPTED:
		_listen_door = null
		return
	velocity.x = 0.0
	velocity.z = 0.0
	_has_target = false
	var to := _listen_door.global_position - global_position
	to.y = 0.0
	if to.length() > 0.1:
		rotation.y = lerp_angle(rotation.y, atan2(-to.x, -to.z), clampf(4.0 * delta, 0.0, 1.0))
	_listen_t -= delta
	if _listen_t <= 0.0:
		_listen_door = null
		state = State.PATROL
		_leave_here()
		_wait = 0.5


func _catch() -> void:
	_catch_cd = 6.0
	var p := punishment
	if gives_bril and not player_owns_bril():
		p = "bril"
	elif bril and not player_has_bril():
		p = "kill"
	Events.caught.emit(display_name, p)
	if p != "kill" and p != "catch":
		# straf gegeven: weglopen en de speler minstens 20 seconden met rust laten
		walk_away(randf_range(22.0, 30.0))


func player_owns_bril() -> bool:
	var look: Variant = get_tree().current_scene.get("look")
	return look != null and bool(look.bril_owned)


func player_has_bril() -> bool:
	var look: Variant = get_tree().current_scene.get("look")
	return look != null and bool(look.bril)


# ---------------------------------------------------------------- lichaam

func _animate(delta: float, speed: float) -> void:
	if speed > 0.15:
		_step_dist += speed * delta
		var stride := 1.3 if giant else 0.75
		if _step_dist >= stride:
			_step_dist = 0.0
			_footstep()
	_body.call("animate", delta, speed, giant)


func _footstep() -> void:
	if giant and player != null:
		# elke dreunende stap laat het beeld schudden: hoe dichterbij, hoe harder
		var d := global_position.distance_to(player.global_position)
		var near := clampf(1.0 - d / (18.0 if monster else 30.0), 0.0, 1.0)
		var amount := pow(near, 1.5) * (1.1 if state == State.CHASE else 0.8)
		if absf(global_position.y - player.global_position.y) > 3.0:
			amount *= 0.5
		if amount > 0.03:
			player.shake(amount)
	if monster:
		var st := MonsterVoice.load_wav("monster_stap_%d" % (randi() % 3 + 1))
		_step_audio.stream = st if st != null else Sfx.get_stream("giant")
		_step_audio.pitch_scale = randf_range(0.85, 1.05)
		_step_audio.volume_db = 4.0 if state == State.CHASE else 0.0
		if _voice != null and _voice.hush > 0.0:
			# stilte: het loopt op zijn tenen
			return
		_step_audio.play()
		if _sub_audio != null:
			_sub_audio.pitch_scale = randf_range(0.9, 1.1)
			_sub_audio.volume_db = 2.0
			_sub_audio.play()
	elif giant:
		_step_audio.stream = Sfx.get_stream("giant")
		_step_audio.pitch_scale = randf_range(0.42, 0.5)
		_step_audio.volume_db = 6.0
		_step_audio.play()
		_sub_audio.pitch_scale = randf_range(0.9, 1.1)
		_sub_audio.volume_db = 8.0
		_sub_audio.play()
	else:
		_step_audio.stream = Sfx.get_stream("step_teacher")
		_step_audio.pitch_scale = randf_range(0.85, 1.0)
		_step_audio.volume_db = -4.0 if state == State.CHASE else -9.0
		_step_audio.play()


func _doors() -> void:
	if _door_cd > 0.0:
		return
	# alleen deuren openen als je ergens heen wilt, niet als je stilstaat
	if not _has_target:
		return
	_door_cd = 0.25
	var parent := get_tree().current_scene
	var builder: BuildingBuilder = parent.get("builder")
	if builder == null:
		return
	for d in builder.doors:
		if is_instance_valid(d) and not d.is_open and d.global_position.distance_to(global_position) < 1.4:
			var dir := _director()
			if monster and not d.monster_route and not d.broken and not (dir != null and dir.door_out(global_position, d)):
				if _monster_at_door(d):
					return
				continue
			_passed_doors[d.get_instance_id()] = {"pos": d.global_position, "t": _now()}
			d.teacher_pass(self)


## Het monster staat voor een dichte deur naar een kamer. Wil het erdoor (jacht, kast), dan
## ramt het hem open; anders blijft het even staan luisteren en gaat dan ergens anders heen.
## Geeft false als het pad niet door deze deur gaat (het loopt er alleen langs).
func _monster_at_door(d: Door) -> bool:
	if not _behind_door(d, _target) or not _path_through(d):
		return false
	if wants_in():
		# eerst onthouden dat het deze deur zelf was: het gebeuk telt dan niet als spoor
		_passed_doors[d.get_instance_id()] = {"pos": d.global_position, "t": _now()}
		d.monster_force(self)
		return true
	if _listen_door == d:
		return true
	_listen_door = d
	_listen_t = randf_range(2.5, 4.5)
	_visiting = false
	_has_target = false
	if _voice != null:
		_voice.sniff()
	return true


## Gaat de rest van het pad echt door deze deuropening? Alleen kijken aan welke kant het doel ligt
## is te weinig: in een gang bleef het monster dan bij elke lokaaldeur staan waar het langsliep,
## en bij de deur waar het net zelf uit kwam.
func _path_through(d: Door) -> bool:
	var path := PackedVector3Array([global_position])
	path.append_array(_agent.get_current_navigation_path().slice(_agent.get_current_navigation_path_index()))
	return path_crosses(path, d)


## Kruist dit pad de opening van deur d: van de ene naar de andere kant van het deurvlak, binnen de
## breedte van het kozijn?
static func path_crosses(path: PackedVector3Array, d: Door) -> bool:
	var o := d.global_position
	var n := d.global_transform.basis.z
	n.y = 0.0
	n = n.normalized()
	var half := d.width * 0.5 + 0.35
	for i in range(1, path.size()):
		var da := (path[i - 1] - o).dot(n)
		var db := (path[i] - o).dot(n)
		if (da >= 0.0) == (db >= 0.0):
			continue
		var c := path[i - 1].lerp(path[i], da / (da - db)) - o
		if absf(c.x * n.z - c.z * n.x) < half and absf(c.y) < 1.8:
			return true
	return false


func _step_up(delta: float) -> void:
	if not is_on_floor():
		return
	var motion := Vector3(velocity.x, 0, velocity.z) * delta
	if motion.length() < 0.0005:
		return
	var probe := motion.normalized() * maxf(motion.length(), 0.12)
	if not test_move(global_transform, probe):
		return
	var up := Vector3.UP * 0.32
	if test_move(global_transform, up):
		return
	var raised := global_transform.translated(up)
	if test_move(raised, probe):
		return
	var col := KinematicCollision3D.new()
	if test_move(raised.translated(probe), -up, col):
		var climb := 0.32 - col.get_travel().length()
		if climb > 0.02:
			global_position += Vector3.UP * (climb + 0.01)


## Vastgelopen: na een paar seconden zonder voortgang een nieuw doel kiezen.
func _unstick(delta: float) -> void:
	if not _has_target:
		_stuck_t = 0.0
		_last_pos = global_position
		return
	_stuck_t += delta
	if _stuck_t > 3.0:
		if global_position.distance_to(_last_pos) < 0.5 and state != State.SCRIPTED:
			_has_target = false
			if state == State.CHASE:
				state = State.INVESTIGATE
		_stuck_t = 0.0
		_last_pos = global_position
