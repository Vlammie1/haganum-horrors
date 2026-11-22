class_name Sfx
extends RefCounted
## Geluiden. Opnames (CC0, Kenney) staan in assets/sounds/kenney; een "bank" is een reeks
## varianten waaruit elke keer willekeurig gekozen wordt. Wat er geen opname van is, wordt
## bij het opstarten berekend. Een eigen bestand assets/sounds/<naam>.ogg gaat altijd voor.

const RATE := 22050
const BANKS := {
	"step_tile": "footstep_concrete_",
	"step_wood": "footstep_wood_",
	"step_grass": "footstep_grass_",
	"step_carpet": "footstep_carpet_",
	"step_teacher": "footstep0",
	"kick": "impactWood_heavy_",
	"crack": "impactPlank_medium_",
	"door_open": "doorOpen_",
	"door_close": "doorClose_",
	"creak": "creak",
	"pop": "impactGlass_light_",
	"key": "metalClick",
	"latch": "metalLatch",
	"cloth": "cloth",
	"giant": "impactPunch_heavy_",
	"thud": "impactSoft_heavy_",
	"metal_heavy": "impactMetal_heavy_",
	"bell": "impactBell_heavy_",
}

static var _cache := {}
static var _banks := {}


static func _sound_dir() -> String:
	return "res://assets/sounds"


static func _load_file(path: String) -> AudioStream:
	if path.ends_with(".ogg"):
		return AudioStreamOggVorbis.load_from_file(path)
	if path.ends_with(".wav"):
		return AudioStreamWAV.load_from_file(path)
	return null


## Alle varianten van een bank (of een lege lijst).
static func bank(bank_name: String) -> Array:
	if _banks.has(bank_name):
		return _banks[bank_name]
	var list: Array = []
	if BANKS.has(bank_name):
		var dir := _sound_dir().path_join("kenney")
		var da := DirAccess.open(dir)
		if da != null:
			var files := da.get_files()
			files.sort()
			for f in files:
				if f.begins_with(BANKS[bank_name]) and f.ends_with(".ogg"):
					var st := _load_file(dir.path_join(f))
					if st != null:
						list.append(st)
	_banks[bank_name] = list
	return list


static func get_stream(sound_name: String) -> AudioStream:
	var variants := bank(sound_name)
	if not variants.is_empty():
		return variants[randi() % variants.size()]
	if _cache.has(sound_name):
		return _cache[sound_name]
	var stream: AudioStream = null
	for ext in ["ogg", "wav"]:
		var path := _sound_dir().path_join("%s.%s" % [sound_name, ext])
		if FileAccess.file_exists(path):
			stream = _load_file(path)
			break
	if stream == null:
		match sound_name:
			"step", "step_tile":
				stream = _noise_burst(0.09, 0.025, 0.18, 0.6)
			"step_wood":
				stream = _thud(0.12, 140.0, 0.4, 0.5)
			"kick":
				stream = _thud(0.45, 70.0, 0.9, 0.9)
			"crack":
				stream = _noise_burst(0.6, 0.15, 0.55, 1.0, true)
			"pop":
				stream = _noise_burst(0.12, 0.02, 0.8, 0.7)
			"hum":
				stream = _hum(2.0)
			"drone":
				stream = _drone(6.0)
			"creak":
				stream = _creak(0.9)
			"sub":
				stream = _thud(1.4, 38.0, 0.35, 1.0)
			"heartbeat":
				stream = _heartbeat()
			_:
				stream = _noise_burst(0.1, 0.03, 0.3, 0.5)
	_cache[sound_name] = stream
	return stream


## Speelt een losse 3D-klank af op een plek en ruimt de speler daarna op.
static func play_at(host: Node, sound_name: String, pos: Vector3, volume_db := 0.0, pitch := 1.0, max_distance := 30.0) -> void:
	if host == null or not host.is_inside_tree():
		return
	var p := AudioStreamPlayer3D.new()
	p.stream = get_stream(sound_name)
	p.volume_db = volume_db
	p.pitch_scale = pitch
	p.max_distance = max_distance
	p.unit_size = 4.0
	p.bus = "World"
	host.get_tree().current_scene.add_child(p)
	p.global_position = pos
	p.finished.connect(p.queue_free)
	p.play()


static func _make_wav(samples: PackedFloat32Array, loop := false) -> AudioStreamWAV:
	var bytes := PackedByteArray()
	bytes.resize(samples.size() * 2)
	for i in samples.size():
		var v := int(clampf(samples[i], -1.0, 1.0) * 32767.0)
		bytes.encode_s16(i * 2, v)
	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = RATE
	wav.stereo = false
	wav.data = bytes
	if loop:
		wav.loop_mode = AudioStreamWAV.LOOP_FORWARD
		wav.loop_begin = 0
		wav.loop_end = samples.size()
	return wav


## Ruisstoot met een simpel laagdoorlaatfilter. smooth 0..1: hoger is doffer.
static func _noise_burst(length: float, decay: float, smooth: float, gain: float, crackle := false) -> AudioStreamWAV:
	var n := int(length * RATE)
	var s := PackedFloat32Array()
	s.resize(n)
	var lp := 0.0
	for i in n:
		var t := float(i) / RATE
		var env := exp(-t / decay) if not crackle else exp(-t / decay) * (0.4 + 0.6 * float(randf() < 0.08))
		var r := randf() * 2.0 - 1.0
		lp = lerpf(r, lp, smooth)
		s[i] = lp * env * gain
	return _make_wav(s)


static func _thud(length: float, freq: float, noise_amt: float, gain: float) -> AudioStreamWAV:
	var n := int(length * RATE)
	var s := PackedFloat32Array()
	s.resize(n)
	var lp := 0.0
	var phase := 0.0
	for i in n:
		var t := float(i) / RATE
		var f := freq * (1.0 + 1.5 * exp(-t * 30.0))
		phase += TAU * f / RATE
		var env := exp(-t * 9.0)
		lp = lerpf(randf() * 2.0 - 1.0, lp, 0.85)
		s[i] = (sin(phase) * 0.8 + lp * noise_amt * exp(-t * 25.0)) * env * gain
	return _make_wav(s)


static func _hum(length: float) -> AudioStreamWAV:
	var n := int(length * RATE)
	var s := PackedFloat32Array()
	s.resize(n)
	for i in n:
		var t := float(i) / RATE
		# 100 Hz brom met boventonen, zoals een oude tl-buis of gloeilamp met slechte dimmer
		var v := sin(TAU * 100.0 * t) * 0.5 + sin(TAU * 200.0 * t) * 0.25 + sin(TAU * 300.0 * t) * 0.12
		v += (randf() - 0.5) * 0.05
		s[i] = v * 0.25
	return _make_wav(s, true)


static func _drone(length: float) -> AudioStreamWAV:
	var n := int(length * RATE)
	var s := PackedFloat32Array()
	s.resize(n)
	var lp := 0.0
	# frequenties passen een geheel aantal keer in de lus, zodat hij naadloos loopt
	for i in n:
		var t := float(i) / RATE
		var v := sin(TAU * 41.0 * t) * 0.35 + sin(TAU * 41.5 * t) * 0.35 + sin(TAU * 61.5 * t) * 0.12
		lp = lerpf(randf() * 2.0 - 1.0, lp, 0.97)
		v += lp * 0.6
		s[i] = v * 0.35
	return _make_wav(s, true)


## Twee doffe slagen: een hartslag, als lus.
static func _heartbeat() -> AudioStreamWAV:
	var n := int(1.0 * RATE)
	var s := PackedFloat32Array()
	s.resize(n)
	for i in n:
		var t := float(i) / RATE
		var v := 0.0
		for start: float in [0.0, 0.28]:
			var u := t - start
			if u >= 0.0:
				v += sin(TAU * 48.0 * u) * exp(-u * 18.0) * (1.0 if start == 0.0 else 0.7)
		s[i] = v * 0.9
	return _make_wav(s, true)


static func _creak(length: float) -> AudioStreamWAV:
	var n := int(length * RATE)
	var s := PackedFloat32Array()
	s.resize(n)
	var phase := 0.0
	for i in n:
		var t := float(i) / RATE
		var f := 180.0 + 90.0 * sin(t * 7.0) + 40.0 * sin(t * 23.0)
		phase += TAU * f / RATE
		var env := sin(PI * t / length)
		var saw := fmod(phase / TAU, 1.0) * 2.0 - 1.0
		s[i] = saw * env * 0.25 * (0.7 + 0.3 * float(randf() < 0.5))
	return _make_wav(s)
