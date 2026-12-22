class_name Player
extends CharacterBody3D
## First-person speler: WASD, muis, sprint met stamina, bukken, liggen, springen, zaklamp (telefoon),
## interactie met E, deuren op slot met L, treden op stappen, verstoppen in kasten (en half onder een
## tafel), sleutels, strafwerk, een telefoon die kan worden afgepakt en hulpmiddelen die in het
## gebouw liggen (radar, wekker, energiedrank, zaklamp; zie ToolPickup). Zitten op een stoel (SeatSet)
## en tekenen op het benoembord (AnnotateBoard).

signal prompt_changed(text: String)
signal phone_lost()
signal tools_changed()

@export var walk_speed := 2.7
@export var sprint_speed := 4.8
@export var crouch_speed := 1.4
@export var prone_speed := 0.65
@export var jump_velocity := 4.3
@export var stamina_max := 100.0
@export var stamina_drain := 20.0
@export var stamina_regen := 13.0
@export var mouse_sensitivity := 0.0025

const STAND_EYE := 1.62
const CROUCH_EYE := 0.95
const PRONE_EYE := 0.32
const STAND_HEIGHT := 1.75
const CROUCH_HEIGHT := 1.1
const PRONE_HEIGHT := 0.6
const STEP_HEIGHT := 0.32
## In de lucht klim je over iets dat tot zo hoog boven je voeten uitsteekt (een stoel, een bank):
## je trekt je benen op, zoals bij een echte sprong eroverheen.
const VAULT_HEIGHT := 0.62
## Ooghoogte op een stoel.
const SIT_EYE := 1.15

var stamina := 100.0
var exhausted := false
var noclip := false
var frozen := false
var keys: Array[String] = []
var has_phone := true
## Labjas uit het scheikundelokaal: docenten herkennen je minder snel.
var lab_coat := false
var hidden_in: HideSpot = null
## Strafwerk: tijdelijk trager.
var slow_time := 0.0
## Alleen voor tests: loop vanzelf naar dit punt.
var autopilot := Vector3.INF
## Hulpmiddelen: soort -> aantal (zie ToolPickup.KINDS).
var tools := {}
var radar_on := false
## Afstand tot het monster volgens de radar (INF als het er niet is).
var radar_monster_dist := INF
## Energiedrank: zolang dit loopt, kost rennen geen stamina.
var boost_time := 0.0
## Een radarpiepje in de kast galmt: het monster hoort het van verder.
const RADAR_LOUD := 4.5
const RADAR_LOUD_HIDDEN := 13.0
var _radar_t := 0.0
## In de kast: schuifelen of bukken maakt geluid dat het monster hoort (boven Teacher.CLOSET_MIN);
## stilzitten, rondkijken en gluren door de kier niet.
const CLOSET_SHUFFLE := 3.0
const HIDE_SPEED := 0.5
## Hoever je in de kast kunt schuifelen (kast-coördinaten: x opzij, z van deur naar achterwand).
const HIDE_ROOM := Vector3(0.17, 0.0, 0.09)
## Waar je ogen zijn als je door de kier gluurt (bij de vrije kant van de deur).
const PEEK_POS := Vector3(0.2, 0.0, -0.17)
## Gluurt de speler nu door de kier?
var peeking := false
## Zit op een stoel (SeatSet): oog op zithoogte, rondkijken kan, WASD of E om op te staan.
## Je blijft gewoon zichtbaar.
var seated := false
var _seat_xf := Transform3D()
var _seat_lock := 0.0
## Het benoembord waarop je tekent (AnnotateBoard); zolang loop je niet.
var board: Node = null
var _hide_offset := Vector3.ZERO
var _hide_eye := STAND_EYE
var _hide_noise_t := 0.0
var _hide_moving := false
var _peek_w := 0.0
var _radar_audio: AudioStreamPlayer
var _radar_tip_said := false

var head: Node3D
var camera: Camera3D
var flashlight: SpotLight3D
var _flash_pivot: Node3D
var _ray: RayCast3D
var _shape: CollisionShape3D
var _step_player: AudioStreamPlayer3D

var _pitch := 0.0
var _crouching := false
## Liggen op de grond (Z of X schakelt): heel laag, heel traag, bijna geruisloos.
var _prone := false
## Liggend onder een tafel of bank: half verstopt.
var _under_cover := false
var _air_time := 0.0
## Net gesprongen (tot de landing): alleen dan klim je in de lucht ergens overheen.
var _jumped := false
var _cover_t := 0.0
var _regen_delay := 0.0
var _step_dist := 0.0
var _bob_t := 0.0
var _shake := 0.0
var _focus: Object = null
var _prompt := ""
var _gravity: float = ProjectSettings.get_setting("physics/3d/default_gravity", 9.8)
## Zaklamp: bereik, hoek en sterkte van de huidige stijl (set_style); de gevonden zaklamp schijnt
## even breed maar veel verder (_apply_flashlight).
var _flash_range := 30.0
var _flash_angle := 26.0
var _flash_energy := 3.2
var _hide_return := Transform3D()
## --zit: bij het eerste beeld op de dichtstbijzijnde stoel gaan zitten (voor screenshots).
var _shot_sit := false
## VR (scripts/vr/vr_rig.gd): de bril kijkt, niet de muis.
var vr: Node = null
## Waar de wekker uit gegooid wordt (in VR je hand); anders de camera.
var aim_node: Node3D = null


func _ready() -> void:
	floor_max_angle = deg_to_rad(50.0)
	floor_snap_length = 0.35
	_shape = CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.3
	cap.height = 1.75
	_shape.shape = cap
	_shape.position.y = 0.875
	add_child(_shape)

	head = Node3D.new()
	head.name = "Head"
	head.position.y = STAND_EYE
	add_child(head)
	camera = Camera3D.new()
	camera.name = "Camera"
	camera.near = 0.05
	camera.current = true
	head.add_child(camera)

	# zaklamp volgt de camera met een kleine vertraging, dat voelt als een hand
	_flash_pivot = Node3D.new()
	_flash_pivot.top_level = true
	add_child(_flash_pivot)
	flashlight = SpotLight3D.new()
	flashlight.name = "Flashlight"
	flashlight.light_color = Color(0.92, 0.95, 1.0)
	flashlight.light_energy = 3.2
	flashlight.spot_range = 30.0
	flashlight.spot_angle = 26.0
	flashlight.spot_angle_attenuation = 1.6
	# weinig afval met de afstand: de bundel draagt ver de gang in
	flashlight.spot_attenuation = 0.7
	flashlight.shadow_enabled = not OS.has_feature("web")
	flashlight.light_volumetric_fog_energy = 0.35
	flashlight.position = Vector3(0.18, -0.15, -0.1)
	flashlight.visible = false
	_flash_pivot.add_child(flashlight)

	_ray = RayCast3D.new()
	_ray.target_position = Vector3(0, 0, -2.2)
	_ray.exclude_parent = true
	_ray.collision_mask = 1 | 2 | 4
	_ray.add_exception(self)
	camera.add_child(_ray)

	_step_player = AudioStreamPlayer3D.new()
	_step_player.bus = "World"
	_step_player.position.y = 0.05
	_step_player.unit_size = 2.0
	add_child(_step_player)
	collision_mask = 1 | 2
	_radar_audio = AudioStreamPlayer.new()
	_radar_audio.volume_db = -12.0
	add_child(_radar_audio)
	_shot_sit = OS.get_cmdline_user_args().has("--zit")


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED and vr == null:
		rotate_y(-event.relative.x * mouse_sensitivity)
		_pitch = clampf(_pitch - event.relative.y * mouse_sensitivity, deg_to_rad(-85), deg_to_rad(85))
		head.rotation.x = _pitch
	elif frozen:
		return
	elif event.is_action_pressed("flashlight"):
		toggle_flashlight()
	elif event.is_action_pressed("interact"):
		if seated:
			stand_up()
		elif hidden_in != null:
			hidden_in.interact(self)
		elif _focus != null and is_instance_valid(_focus):
			_focus.interact(self)
	elif event.is_action_pressed("lock"):
		if hidden_in == null and _focus != null and is_instance_valid(_focus) and _focus.has_method("toggle_player_lock"):
			_focus.toggle_player_lock(self)
	elif event.is_action_pressed("prone"):
		toggle_prone()
	elif event.is_action_pressed("jump"):
		_try_jump()
	elif event.is_action_pressed("tool_radar"):
		toggle_radar()
	elif event.is_action_pressed("tool_wekker"):
		throw_alarm()
	elif event.is_action_pressed("tool_drank"):
		drink()


func toggle_flashlight() -> void:
	var torch := has_tool("zaklamp")
	if not has_phone and not torch:
		Events.say("Je telefoon is afgepakt.", 2.0)
		return
	flashlight.visible = not flashlight.visible
	_apply_flashlight()
	Sfx.play_at(self, "key" if torch else "cloth", camera.global_position, -20.0, 1.6 if torch else 1.3)


## Een docent neemt de telefoon in beslag.
func lose_phone() -> void:
	if not has_phone:
		return
	has_phone = false
	flashlight.visible = false
	phone_lost.emit()


## Telefoon teruggevonden: de zaklamp werkt weer.
func regain_phone() -> void:
	if has_phone:
		return
	has_phone = true
	Events.say("Je hebt je telefoon terug. F voor de zaklamp.", 3.0)


## De vier sleutels die de deuren naar buiten openen: één op elke verdieping.
const FLOOR_KEYS := ["sleutel_tweede", "sleutel_eerste", "sleutel_begane_grond", "sleutel_kelder"]


## Hoeveel van de vier sleutels je hebt.
func floor_keys() -> int:
	var n := 0
	for k in FLOOR_KEYS:
		if k in keys:
			n += 1
	return n


func add_key(key_id: String, label: String) -> void:
	if key_id not in keys:
		keys.append(key_id)
	if key_id == Door.MASTER_KEY:
		Events.say("%s gevonden. Met L doe je een deur op slot." % label, 4.0)
	elif key_id in FLOOR_KEYS:
		var n := floor_keys()
		if n >= FLOOR_KEYS.size():
			Events.say("%s gevonden. Je hebt ze alle vier: naar buiten, en door de poort." % label, 4.5)
		else:
			Events.say("%s gevonden." % label, 2.5)
	else:
		Events.say("%s gevonden." % label, 2.5)


func has_key(key_id: String) -> bool:
	return key_id in keys


## Zie je de telefoon in zijn hand? Dan neemt een docent hem in beslag.
func phone_visible() -> bool:
	return has_phone and flashlight.visible and not has_tool("zaklamp")


## Brandt er licht (telefoon of zaklamp)? Dan zien docenten je van veel verder.
func light_visible() -> bool:
	return flashlight.visible


# ---------------------------------------------------------------- hulpmiddelen

func has_tool(kind: String) -> bool:
	return int(tools.get(kind, 0)) > 0


func add_tool(kind: String) -> void:
	tools[kind] = int(tools.get(kind, 0)) + 1
	tools_changed.emit()
	match kind:
		"radar":
			Events.say("Radar.   1   aan of uit. Het monster hoort het piepen, ook in een kast.", 5.0)
		"wekker":
			Events.say("Wekker.   2   gooien. Gaat hij af, dan komt het monster erop af, waar het ook is.", 5.0)
		"drank":
			Events.say("Energiedrank.   3   drinken: een tijd rennen zonder moe te worden.", 4.5)
		"zaklamp":
			Events.say("Zaklamp. F gebruikt nu deze lamp: hij schijnt veel verder en niemand kan hem afpakken.", 4.5)
			_apply_flashlight()


func _use_tool(kind: String) -> bool:
	if not has_tool(kind):
		return false
	if kind in ["wekker", "drank"]:
		tools[kind] = int(tools[kind]) - 1
		if int(tools[kind]) <= 0:
			tools.erase(kind)
		tools_changed.emit()
	return true


func toggle_radar() -> void:
	if not has_tool("radar"):
		return
	radar_on = not radar_on
	_radar_t = 0.4
	Sfx.play_at(self, "key", camera.global_position, -18.0, 1.8)
	tools_changed.emit()
	if radar_on and not _radar_tip_said:
		_radar_tip_said = true
		Events.say("Hoe sneller het piept, hoe dichterbij het monster.", 3.5)


func throw_alarm() -> void:
	if not has_tool("wekker"):
		return
	if hidden_in != null and _peek_w < 0.7:
		Events.say("Duw de deur eerst op een kier (Q).", 1.5)
		return
	_use_tool("wekker")
	var clock := AlarmClock.new()
	get_tree().current_scene.add_child(clock)
	var src: Node3D = aim_node if aim_node != null and is_instance_valid(aim_node) else camera
	var fwd := -src.global_transform.basis.z.normalized()
	clock.global_position = src.global_position + fwd * (0.15 if src != camera else 0.45)
	if hidden_in != null:
		# door de kier naar buiten: begint net voor de kastdeur
		clock.global_position = hidden_in.global_transform * Vector3(0.22, 1.35, -0.45)
		fwd = (fwd - hidden_in.global_transform.basis.z * 0.5).normalized()
	clock.linear_velocity = fwd * 9.0 + Vector3.UP * 2.5 + velocity * 0.5
	clock.angular_velocity = Vector3(randf_range(-8, 8), randf_range(-8, 8), randf_range(-8, 8))
	Sfx.play_at(self, "cloth", camera.global_position, -10.0, 1.4)


func drink() -> void:
	if not _use_tool("drank"):
		return
	var st := MonsterVoice.load_wav("blikje")
	if st != null:
		_radar_audio.stream = st
		_radar_audio.volume_db = -6.0
		_radar_audio.pitch_scale = 1.0
		_radar_audio.play()
	# het sissen van het blikje is te horen, ook in een kast
	Events.make_noise(global_position, 3.5)
	stamina = stamina_max
	exhausted = false
	boost_time = 25.0
	Events.say("Je voelt je hart bonken. Rennen gaat even vanzelf.", 3.0)


## Radar: zoekt het monster en piept, sneller naarmate het dichterbij is. Het monster hoort
## elk piepje (Events.radar_ping); in de kast galmt het, zodat het van verder te horen is.
func _update_radar(delta: float) -> void:
	radar_monster_dist = INF
	if not radar_on:
		return
	var scene := get_tree().current_scene
	var dir: Variant = scene.get("director") if scene != null else null
	if dir != null:
		for t in dir.teachers:
			if is_instance_valid(t) and t.monster:
				radar_monster_dist = minf(radar_monster_dist, t.global_position.distance_to(global_position))
	var d := radar_monster_dist
	var interval := 2.4 if d > 45.0 else lerpf(0.28, 2.0, clampf((d - 4.0) / 40.0, 0.0, 1.0))
	_radar_t -= delta
	if _radar_t > 0.0:
		return
	_radar_t = interval
	var st := MonsterVoice.load_wav("radar_piep")
	if st != null:
		_radar_audio.stream = st
		_radar_audio.volume_db = -14.0 if d > 45.0 else -9.0
		_radar_audio.pitch_scale = 1.0 if d > 45.0 else lerpf(1.25, 1.0, clampf(d / 40.0, 0.0, 1.0))
		_radar_audio.play()
	Events.radar_ping.emit(global_position, RADAR_LOUD_HIDDEN if hidden_in != null else RADAR_LOUD)


# ---------------------------------------------------------------- verstoppen

func enter_hide(spot: HideSpot) -> void:
	hidden_in = spot
	_prone = false
	_hide_return = global_transform
	_shape.disabled = true
	velocity = Vector3.ZERO
	var eye := spot.eye_transform()
	global_position = eye.origin - Vector3.UP * STAND_EYE
	rotation.y = eye.basis.get_euler().y
	_pitch = 0.0
	head.rotation.x = 0.0
	_hide_offset = Vector3.ZERO
	_hide_eye = head.position.y
	_hide_noise_t = 0.0
	_hide_moving = false
	_peek_w = 0.0
	peeking = false


func leave_hide() -> void:
	if hidden_in == null:
		return
	# terug naar waar je stond toen je erin kroop; staat daar nu iets (of was dat in een muur),
	# dan de plek recht voor de kast, en anders een vrije plek eromheen
	var spot := hidden_in
	spot.set_crack(0.0)
	peeking = false
	var cands: Array = [_hide_return.origin, spot.exit_position()]
	var front := spot.exit_position()
	for k in 8:
		cands.append(front + Vector3(cos(k * TAU / 8.0), 0, sin(k * TAU / 8.0)) * 0.6)
	hidden_in = null
	_shape.disabled = false
	var cap := _shape.shape as CapsuleShape3D
	cap.height = STAND_HEIGHT
	_shape.position.y = cap.height * 0.5
	_move_to_free(cands)


## Naar de eerste plek uit de lijst waar je staand past (anders de eerste).
func _move_to_free(cands: Array) -> void:
	for c: Vector3 in cands:
		var xf := Transform3D(global_transform.basis, c + Vector3.UP * 0.05)
		if not test_move(xf, Vector3.UP * 0.01) and not test_move(xf, Vector3.ZERO):
			global_position = c + Vector3.UP * 0.05
			return
	global_position = cands[0] + Vector3.UP * 0.05


# ---------------------------------------------------------------- zitten

## Gaan zitten: xf is de plek op de vloer onder de zitting, -z kijkt naar de tafel of het bord.
## Het oog zakt rustig naar zithoogte, zoals bij het wakker worden in het begin.
func sit(xf: Transform3D) -> void:
	if hidden_in != null or noclip or frozen:
		return
	seated = true
	_prone = false
	_crouching = false
	_seat_xf = xf
	_seat_lock = 0.35
	velocity = Vector3.ZERO
	var fwd := -xf.basis.z
	# het hoofd zit iets achter het midden van de zitting, boven de heupen
	global_position = xf.origin - fwd * 0.06
	rotation.y = atan2(-fwd.x, -fwd.z)
	_pitch = deg_to_rad(-6.0)
	head.rotation.x = _pitch
	Sfx.play_at(self, "cloth", global_position + Vector3.UP * 0.5, -16.0, 0.9)


## Opstaan, naar een vrije plek naast de stoel (of erachter); nooit door een muur heen.
func stand_up() -> void:
	if not seated:
		return
	seated = false
	var o := _seat_xf.origin
	var side := _seat_xf.basis.x.normalized()
	var back := _seat_xf.basis.z.normalized()
	var cands: Array = []
	for d: float in [0.62, 1.2, 1.8, 2.4]:
		cands.append(o + side * d)
		cands.append(o - side * d)
	for d: float in [0.0, 0.6, -0.6]:
		cands.append(o + back * 0.8 + side * d)
	cands = cands.filter(func(c: Vector3) -> bool: return _reachable(o, c))
	cands.append(o)
	_move_to_free(cands)
	Sfx.play_at(self, "cloth", global_position + Vector3.UP * 0.5, -16.0, 1.0)


## Is c vanaf de stoel bereikbaar zonder door een muur te gaan, en staat er vloer?
func _reachable(from: Vector3, c: Vector3) -> bool:
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(from + Vector3.UP * 1.1, c + Vector3.UP * 1.1, 1 | 2)
	q.exclude = [get_rid()]
	if not space.intersect_ray(q).is_empty():
		return false
	var down := PhysicsRayQueryParameters3D.create(c + Vector3.UP * 0.5, c + Vector3.DOWN * 0.3, 1)
	down.exclude = [get_rid()]
	return not space.intersect_ray(down).is_empty()


func _seat_tick(delta: float) -> void:
	velocity = Vector3.ZERO
	_seat_lock -= delta
	head.position.y = lerpf(head.position.y, SIT_EYE, clampf(5.0 * delta, 0.0, 1.0))
	head.position.x = 0.0
	head.rotation.z = lerpf(head.rotation.z, 0.0, clampf(4.0 * delta, 0.0, 1.0))
	var input := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	if _seat_lock <= 0.0 and input.length() > 0.2:
		stand_up()


# ---------------------------------------------------------------- bewegen

func _physics_process(delta: float) -> void:
	if noclip:
		_noclip_move(delta)
		return
	if frozen:
		velocity = Vector3.ZERO
		return
	if hidden_in != null:
		velocity = Vector3.ZERO
		_hide_tick(delta)
		return
	if seated:
		_seat_tick(delta)
		return
	slow_time = maxf(0.0, slow_time - delta)
	boost_time = maxf(0.0, boost_time - delta)
	var input := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	if board != null:
		input = Vector2.ZERO
	var dir := (transform.basis * Vector3(input.x, 0, input.y)).normalized()
	if autopilot != Vector3.INF:
		var to := autopilot - global_position
		to.y = 0.0
		dir = to.normalized() if to.length() > 0.05 else Vector3.ZERO

	_crouching = _prone or Input.is_action_pressed("crouch") or (_crouching and not _can_stand())
	var wants_sprint := Input.is_action_pressed("sprint") and input.y < 0.0 and not _crouching
	var sprinting := wants_sprint and not exhausted and stamina > 0.0 and slow_time <= 0.0
	var speed := prone_speed if _prone else (crouch_speed if _crouching else (sprint_speed if sprinting else walk_speed))
	if slow_time > 0.0:
		speed *= 0.55

	# stamina
	if sprinting and dir.length() > 0.1 and boost_time <= 0.0:
		stamina = maxf(0.0, stamina - stamina_drain * delta)
		_regen_delay = 1.0
		if stamina <= 0.0:
			exhausted = true
	else:
		_regen_delay = maxf(0.0, _regen_delay - delta)
		if _regen_delay <= 0.0:
			stamina = minf(stamina_max, stamina + stamina_regen * delta)
	if exhausted and stamina > 35.0:
		exhausted = false

	var was_air := _air_time
	if not is_on_floor():
		velocity.y -= _gravity * delta
		_air_time += delta
	else:
		_air_time = 0.0
	var target := dir * speed
	var accel := 10.0 if is_on_floor() else 2.0
	velocity.x = lerpf(velocity.x, target.x, clampf(accel * delta, 0.0, 1.0))
	velocity.z = lerpf(velocity.z, target.z, clampf(accel * delta, 0.0, 1.0))
	_step_up(delta)
	if _jumped and not is_on_floor() and dir.length() > 0.1:
		_vault(dir, delta)
	move_and_slide()
	if is_on_floor():
		if was_air > 0.35:
			_land(was_air)
		if was_air > 0.05:
			_jumped = false

	# staan, bukken, liggen: ooghoogte en botsvorm (de botsvorm groeit pas als er ruimte is)
	var eye := PRONE_EYE if _prone else (CROUCH_EYE if _crouching else STAND_EYE)
	var want_h := PRONE_HEIGHT if _prone else (CROUCH_HEIGHT if _crouching else STAND_HEIGHT)
	var cap := _shape.shape as CapsuleShape3D
	var next_h := lerpf(cap.height, want_h, clampf((5.0 if _prone else 10.0) * delta, 0.0, 1.0))
	if next_h <= cap.height or _clear_above(next_h + 0.05):
		cap.height = next_h
	_shape.position.y = cap.height * 0.5
	eye = minf(eye, cap.height - 0.12)
	# half verstopt: liggend met iets vlak boven je (tafel, bank, bed)
	_cover_t -= delta
	if _cover_t <= 0.0:
		_cover_t = 0.2
		_under_cover = _prone and not _clear_above(1.05)

	# hoofdbeweging en voetstappen
	var hspeed := Vector2(velocity.x, velocity.z).length()
	if is_on_floor() and hspeed > 0.3:
		_bob_t += delta * hspeed * 2.4
		_step_dist += hspeed * delta
		var stride := 0.5 if _prone else (0.55 if _crouching else (0.85 if sprinting else 0.68))
		if _step_dist >= stride:
			_step_dist = 0.0
			if _prone:
				_crawl_sound()
			else:
				_footstep(sprinting)
	else:
		_bob_t = lerpf(_bob_t, roundf(_bob_t / PI) * PI, clampf(6.0 * delta, 0.0, 1.0))
	var bob := sin(_bob_t) * 0.035 * clampf(hspeed / walk_speed, 0.0, 1.6)
	var eye_speed := 4.5 if (_prone or head.position.y < CROUCH_EYE - 0.05) else 10.0
	head.position.y = lerpf(head.position.y, eye, clampf(eye_speed * delta, 0.0, 1.0)) + bob * 0.25
	head.position.x = cos(_bob_t * 0.5) * 0.02 * clampf(hspeed / walk_speed, 0.0, 1.6)
	# liggend kantelt het hoofd een fractie, zoals op je onderarmen
	head.rotation.z = lerpf(head.rotation.z, deg_to_rad(3.0) if _prone else 0.0, clampf(4.0 * delta, 0.0, 1.0))


## In de kast: een klein beetje schuifelen en bukken (dat hoort het monster), gluren door een
## kier met Q of de rechtermuisknop (stil). Rondkijken kan altijd en is ook stil.
func _hide_tick(delta: float) -> void:
	var spot := hidden_in
	var sb := spot.global_transform.basis
	peeking = Input.is_action_pressed("peek") and not spot.ripped
	spot.set_crack(1.0 if peeking else 0.0)
	_peek_w = move_toward(_peek_w, 1.0 if peeking else 0.0, delta * 3.0)
	var input := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	var before := _hide_offset
	if not peeking:
		var dir := transform.basis * Vector3(input.x, 0, input.y)
		var local := sb.inverse() * dir
		_hide_offset += Vector3(local.x, 0, local.z) * HIDE_SPEED * delta
		_hide_offset.x = clampf(_hide_offset.x, -HIDE_ROOM.x, HIDE_ROOM.x)
		_hide_offset.z = clampf(_hide_offset.z, -0.07, HIDE_ROOM.z)
	var want_eye := CROUCH_EYE + 0.1 if Input.is_action_pressed("crouch") else STAND_EYE
	var eye_before := _hide_eye
	_hide_eye = move_toward(_hide_eye, want_eye, delta * 2.2)
	var moving := before.distance_to(_hide_offset) > 0.0004 or absf(eye_before - _hide_eye) > 0.0004
	if moving:
		if not _hide_moving:
			_hide_noise_t = 0.12
		_hide_noise_t -= delta
		if _hide_noise_t <= 0.0:
			_hide_noise_t = 0.45
			# schuifelen tegen de metalen wanden: het monster hoort het
			Events.make_noise(spot.global_position + Vector3.UP, CLOSET_SHUFFLE)
			Sfx.play_at(self, "cloth", camera.global_position, -14.0, randf_range(0.8, 1.0), 12.0)
	_hide_moving = moving
	var off := _hide_offset.lerp(PEEK_POS, _peek_w)
	global_position = spot.global_transform * Vector3(off.x, 0.0, 0.02 + off.z)
	head.position.y = _hide_eye
	head.position.x = 0.0


## Op een trede stappen: als de beweging vooruit botst, kijk of het een treetje hoger wel past.
func _step_up(delta: float) -> void:
	if not is_on_floor():
		return
	var motion := Vector3(velocity.x, 0, velocity.z) * delta
	if motion.length() < 0.0005:
		return
	var probe := motion.normalized() * maxf(motion.length(), 0.12)
	if not test_move(global_transform, probe):
		return
	var up := Vector3.UP * STEP_HEIGHT
	if test_move(global_transform, up):
		return
	var raised := global_transform.translated(up)
	if test_move(raised, probe):
		return
	# zoek de bovenkant van de trede
	var col := KinematicCollision3D.new()
	var ahead := raised.translated(probe)
	if test_move(ahead, -up, col):
		var drop := col.get_travel().length()
		var climb := STEP_HEIGHT - drop
		if climb > 0.02 and climb <= STEP_HEIGHT:
			global_position += Vector3.UP * (climb + 0.01)


## Over iets heen springen: hang je in de lucht tegen iets lages aan (stoel, bank, lage kast)
## en past het een stukje hoger wel, dan kom je erop of eroverheen.
func _vault(dir: Vector3, _delta: float) -> void:
	if velocity.y < -2.5 or _air_time > 0.9:
		return
	var probe := dir.normalized() * 0.18
	if not test_move(global_transform, probe):
		return
	# hoe hoog moet je? in stapjes van 10 cm tot VAULT_HEIGHT
	var h := 0.1
	while h <= VAULT_HEIGHT + 0.001:
		var up := Vector3.UP * h
		if test_move(global_transform, up):
			return
		var raised := global_transform.translated(up)
		if not test_move(raised, probe):
			global_position += up
			velocity.y = maxf(velocity.y, 1.2)
			return
		h += 0.1


func _process(delta: float) -> void:
	# camerabeving
	_shake = maxf(0.0, _shake - delta * 1.8)
	camera.h_offset = randf_range(-1.0, 1.0) * _shake * 0.06
	camera.v_offset = randf_range(-1.0, 1.0) * _shake * 0.06

	# zaklamp volgt soepel
	var target_xf := camera.global_transform
	_flash_pivot.global_position = target_xf.origin
	var q_now := _flash_pivot.global_basis.get_rotation_quaternion()
	var q_target := target_xf.basis.get_rotation_quaternion()
	_flash_pivot.global_basis = Basis(q_now.slerp(q_target, clampf(14.0 * delta, 0.0, 1.0)))

	_update_focus()
	_update_radar(delta)
	if _shot_sit:
		_shot_sit = false
		_sit_for_shot()


func _update_focus() -> void:
	var found: Object = null
	if hidden_in != null:
		found = hidden_in
	elif board != null:
		found = board
	elif _ray.is_colliding():
		var col := _ray.get_collider()
		if col != null and col.has_meta("interactable"):
			found = col.get_meta("interactable")
	_focus = found
	var text := ""
	if found != null and is_instance_valid(found) and found.has_method("get_prompt"):
		text = found.get_prompt(self)
	if seated:
		text = "Opstaan"
	if text != _prompt:
		_prompt = text
		prompt_changed.emit(text)


## Opgenomen voetstappen per vloersoort, zacht en steeds iets anders.
func _footstep(sprinting: bool) -> void:
	var surface := "tile"
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(global_position + Vector3.UP * 0.3, global_position + Vector3.DOWN * 0.4)
	q.exclude = [get_rid()]
	var hit := space.intersect_ray(q)
	if not hit.is_empty() and hit.collider is Node and (hit.collider as Node).has_meta("surface"):
		surface = String((hit.collider as Node).get_meta("surface"))
	var bank_name := {"wood": "step_wood", "grass": "step_grass", "carpet": "step_carpet"}.get(surface, "step_tile") as String
	_step_player.stream = Sfx.get_stream(bank_name)
	_step_player.pitch_scale = randf_range(0.9, 1.08)
	var base := -27.0 if _crouching else (-15.0 if sprinting else -21.0)
	_step_player.volume_db = base + randf_range(-2.0, 1.5)
	_step_player.play()
	var loud := 1.5 if _crouching else (14.0 if sprinting else 5.0)
	Events.make_noise(global_position, loud)
	Events.player_step.emit(bank_name)


func _can_stand() -> bool:
	return _clear_above(STAND_HEIGHT + 0.1)


## Is er tot deze hoogte boven de voeten niets in de weg? Vijf stralen rond het midden,
## zodat een tafelrand ook telt.
func _clear_above(h: float) -> bool:
	var space := get_world_3d().direct_space_state
	for off: Vector3 in [Vector3.ZERO, Vector3(0.18, 0, 0), Vector3(-0.18, 0, 0), Vector3(0, 0, 0.18), Vector3(0, 0, -0.18)]:
		var q := PhysicsRayQueryParameters3D.create(global_position + off + Vector3.UP * 0.25, global_position + off + Vector3.UP * h)
		q.exclude = [get_rid()]
		q.collision_mask = 1 | 2
		if not space.intersect_ray(q).is_empty():
			return false
	return true


## Gaan liggen of weer opstaan (tot gebukt, en staan als er ruimte is).
func toggle_prone() -> void:
	if frozen or hidden_in != null or seated:
		return
	if _prone:
		if _clear_above(CROUCH_HEIGHT + 0.05):
			_prone = false
		else:
			Events.say("Hier kun je niet opstaan.", 1.2)
	elif is_on_floor():
		_prone = true
		Sfx.play_at(self, "cloth", global_position + Vector3.UP * 0.3, -14.0, 0.8)


## Bukken of liggen: docenten zien je slechter.
func is_crouching() -> bool:
	return _crouching or _prone


func is_prone() -> bool:
	return _prone


## Liggend onder een tafel of bank.
func is_under_cover() -> bool:
	return _under_cover


## Hoe goed je te zien bent: 1 staand, 0,7 gebukt, 0,4 liggend, 0,2 liggend onder een tafel,
## 0 in een kast. Docenten kunnen hun zichtafstand hiermee vermenigvuldigen.
func stealth_factor() -> float:
	if hidden_in != null:
		return 0.0
	if _prone:
		return 0.2 if _under_cover else 0.4
	if _crouching:
		return 0.7
	return 1.0


## Springen: alleen van de vloer, niet gebukt of liggend; kost wat stamina.
func _try_jump() -> void:
	if frozen or hidden_in != null or seated or board != null or noclip or not is_on_floor() or _prone or _crouching:
		return
	if stamina < 8.0:
		return
	stamina = maxf(0.0, stamina - 6.0)
	_regen_delay = 0.6
	velocity.y = jump_velocity
	_air_time = 0.0
	_jumped = true


## Landen na een sprong of val: hoorbaar voor docenten in de buurt.
func _land(air: float) -> void:
	var heavy := clampf((air - 0.35) / 0.6, 0.0, 1.0)
	_step_player.stream = Sfx.get_stream("step_tile")
	_step_player.pitch_scale = randf_range(0.75, 0.85)
	_step_player.volume_db = -12.0 + heavy * 6.0
	_step_player.play()
	Events.make_noise(global_position, 9.0 + heavy * 8.0)
	shake(0.12 + heavy * 0.25)


## Kruipen: zacht geschuif van kleding.
func _crawl_sound() -> void:
	Sfx.play_at(self, "cloth", global_position + Vector3.UP * 0.2, -26.0, randf_range(0.7, 0.9), 8.0)
	Events.make_noise(global_position, 0.8)


func _noclip_move(delta: float) -> void:
	var input := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	var dir := camera.global_transform.basis * Vector3(input.x, 0, input.y)
	if Input.is_action_pressed("jump"):
		dir += Vector3.UP
	if Input.is_action_pressed("crouch"):
		dir += Vector3.DOWN
	var spd := 12.0 if Input.is_action_pressed("sprint") else 5.0
	global_position += dir * spd * delta
	velocity = Vector3.ZERO


func set_noclip(on: bool) -> void:
	noclip = on
	_shape.disabled = on


func use_stamina(amount: float) -> bool:
	if stamina < amount * 0.5:
		return false
	stamina = maxf(0.0, stamina - amount)
	_regen_delay = 1.0
	if stamina <= 0.0:
		exhausted = true
	return true


func shake(amount: float) -> void:
	_shake = maxf(_shake, amount)


## Realistisch: brede, heldere telefoonlamp. Eng: smallere bundel. Beide dragen ver.
func set_style(realistic: bool) -> void:
	_flash_angle = 30.0 if realistic else 22.0
	_flash_range = 30.0 if realistic else 26.0
	_flash_energy = 2.8 if realistic else 4.8
	_apply_flashlight()


## Telefoon of gevonden zaklamp. De zaklamp is warmer, sterker en reikt veel verder, met
## dezelfde bundelbreedte: verder kijken zonder dat het licht uitwaaiert.
func _apply_flashlight() -> void:
	var torch := has_tool("zaklamp")
	flashlight.light_color = Color(1.0, 0.9, 0.75) if torch else Color(0.92, 0.95, 1.0)
	flashlight.spot_angle = _flash_angle
	flashlight.spot_range = _flash_range * (1.6 if torch else 1.0)
	flashlight.light_energy = _flash_energy * (1.6 if torch else 1.0)
	flashlight.spot_attenuation = 0.55 if torch else 0.7


func look_at_yaw_pitch(yaw_deg: float, pitch_deg: float) -> void:
	rotation.y = deg_to_rad(yaw_deg)
	_pitch = deg_to_rad(pitch_deg)
	head.rotation.x = _pitch


## --zit: op de dichtstbijzijnde stoel, meteen op zithoogte (screenshot).
func _sit_for_shot() -> void:
	for i in 3:
		await get_tree().physics_frame
	var near := SeatSet.nearest_seat(get_tree(), global_position)
	if near.is_empty():
		return
	sit((near[0] as SeatSet).seat_global(int(near[1])))
	head.position.y = SIT_EYE
