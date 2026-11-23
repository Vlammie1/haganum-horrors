class_name MonsterVoice
extends Node3D
## Geluidslagen van het monster. Aan wat je hoort weet je hoe dichtbij het is:
##   ver (24 tot ongeveer 35 m): alleen dof gerommel en zware stappen, zacht
##   middel (9 tot 24 m): ademhaling en af en toe een grom
##   dichtbij (onder 9 m): natte klikken, knakkende gewrichten en raspende adem
## Een gil als het je ziet, snuiven als het bij een deur of kast staat te ruiken.
## Verder dan ongeveer 35 m hoor je het niet: dan waarschuwt alleen je eigen hartslag
## (BodySounds), die al vanaf 45 m begint. Geluiden: tools/make_sounds.py en make_spanning.py.

const FAR := 24.0
const NEAR := 9.0

var player: Node3D
var _rumble: AudioStreamPlayer3D
var _breath: AudioStreamPlayer3D
var _rasp: AudioStreamPlayer3D
var _clicks: AudioStreamPlayer3D
var _oneshot: AudioStreamPlayer3D
var _growl_t := 4.0
## Afstand tot de speler bij de laatste update (voor tests en de regie).
var distance := 999.0

static var _cache := {}


func _ready() -> void:
	_rumble = _loop("monster_rommel", 34.0, 6.0)
	_breath = _loop("monster_adem", 24.0, 3.0)
	_rasp = _loop("monster_rasp", 12.0, 2.0)
	_clicks = _loop("monster_klik", 12.0, 2.0)
	_oneshot = AudioStreamPlayer3D.new()
	_oneshot.bus = "World"
	_oneshot.unit_size = 8.0
	_oneshot.max_distance = 45.0
	_oneshot.position.y = 1.8
	add_child(_oneshot)


func _loop(file_name: String, max_d: float, unit: float) -> AudioStreamPlayer3D:
	var p := AudioStreamPlayer3D.new()
	p.bus = "World"
	p.stream = load_wav(file_name, true)
	p.max_distance = max_d
	p.unit_size = unit
	p.volume_db = -80.0
	p.position.y = 1.7
	add_child(p)
	if p.stream != null:
		# elke lus op een andere plek beginnen, zodat het niet gelijk loopt
		p.play(randf() * 3.0)
	return p


## Laadt assets/sounds/<naam>.wav; met loop als naadloze lus.
static func load_wav(file_name: String, loop := false) -> AudioStream:
	var key := file_name + ("#lus" if loop else "")
	if _cache.has(key):
		return _cache[key]
	# in de .exe en de website: de kleinere OGG (tools/maak_ogg.py); in de editor de WAV-bron
	var ogg := "res://assets/sounds/%s.ogg" % file_name
	if OS.has_feature("template") and FileAccess.file_exists(ogg):
		var o := AudioStreamOggVorbis.load_from_file(ogg)
		if o != null:
			o.loop = loop
			_cache[key] = o
			return o
	var path := "res://assets/sounds/%s.wav" % file_name
	if not FileAccess.file_exists(path):
		return null
	var w := AudioStreamWAV.load_from_file(path)
	if w != null and loop:
		Director.loop_whole(w)
	_cache[key] = w
	return w


## agitated 0..1 (jagen) maakt adem en klikken harder en grommen vaker.
func update_voice(delta: float, agitated: float, moving: bool) -> void:
	if player == null or not is_instance_valid(player):
		return
	distance = global_position.distance_to(player.global_position)
	var d := distance
	# zachte overgangen tussen de lagen, zodat je hoort dat het nadert
	var far_w := clampf((d - 6.0) / 18.0, 0.25, 1.0)
	var mid_w := clampf(1.0 - absf(d - 15.0) / 13.0, 0.0, 1.0) if d > NEAR else 0.75
	var near_w := clampf((NEAR + 3.0 - d) / 6.0, 0.0, 1.0)
	_fade_to(_rumble, lerpf(-40.0, -6.0, far_w) + (3.0 if moving else -4.0), delta)
	_fade_to(_breath, lerpf(-50.0, -4.0, mid_w) + agitated * 4.0, delta)
	_fade_to(_rasp, lerpf(-60.0, 0.0, near_w) + agitated * 3.0, delta)
	_fade_to(_clicks, lerpf(-60.0, -2.0, near_w * (0.6 + 0.4 * agitated)), delta)
	_growl_t -= delta * (1.0 + agitated * 1.5)
	if _growl_t <= 0.0:
		_growl_t = randf_range(5.0, 11.0)
		if d < FAR:
			growl()


func _fade_to(p: AudioStreamPlayer3D, db: float, delta: float) -> void:
	if p.stream == null:
		return
	p.volume_db = move_toward(p.volume_db, db, delta * 30.0)


func growl() -> void:
	var st := load_wav("monster_grom_%d" % (randi() % 3 + 1))
	if st == null:
		return
	_oneshot.stream = st
	_oneshot.pitch_scale = randf_range(0.85, 1.05)
	_oneshot.volume_db = 2.0
	_oneshot.max_distance = 36.0
	_oneshot.play()
	var body := get_parent().get("_body") as Node
	if body != null and body.has_method("open_jaw"):
		body.open_jaw(0.9)


## Snuiven: het ruikt aan een deur of een kast.
func sniff() -> void:
	var st := load_wav("monster_snuif")
	if st == null:
		return
	_oneshot.stream = st
	_oneshot.pitch_scale = randf_range(0.85, 1.0)
	_oneshot.volume_db = 0.0
	_oneshot.max_distance = 30.0
	_oneshot.play()


## De gil als het je ziet: overal in de buurt goed te horen.
func scream() -> void:
	var st := load_wav("monster_gil")
	if st == null:
		return
	_oneshot.stream = st
	_oneshot.pitch_scale = randf_range(0.92, 1.05)
	_oneshot.volume_db = 8.0
	_oneshot.max_distance = 60.0
	_oneshot.play()
	var body := get_parent().get("_body") as Node
	if body != null and body.has_method("open_jaw"):
		body.open_jaw(1.0)

