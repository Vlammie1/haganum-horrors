class_name BodySounds
extends Node
## Je eigen lichaam: hartslag en ademhaling, gestuurd door angst (de regie rekent die uit
## de afstand tot het monster) en door inspanning (rennen tot je stamina op is).
## Angst begint al ver voordat je het monster hoort: eerst een zachte, rustige hartslag die
## sneller en harder wordt, dan een adem die gaat haperen en ten slotte hijgen.
## Elke slag en elke ademteug is een losse opname (tools/make_spanning.py), zodat het tempo kan
## veranderen zonder dat de klank hoger of lager wordt.

## Onder deze angst hoor je je hart niet.
const HEART_MIN := 0.06
## Onder deze spanning (angst of inspanning) hoor je je adem niet.
const BREATH_MIN := 0.1

var _heart: AudioStreamPlayer
var _breath: AudioStreamPlayer
var _beat_t := 0.0
var _breath_t := 0.0
var _inhale := true
## Hoorbaar maken voor tests en de HUD (0..1).
var heart_level := 0.0
var breath_level := 0.0


func _ready() -> void:
	_heart = AudioStreamPlayer.new()
	_heart.stream = MonsterVoice.load_wav("hart")
	add_child(_heart)
	_breath = AudioStreamPlayer.new()
	add_child(_breath)


## fear en exertion 0..1; hidden: in een kast (de adem klinkt dichterbij en benauwder).
func update(delta: float, fear: float, exertion: float, hidden: bool) -> void:
	# hart: tempo van 62 naar 150 per minuut, rennen telt mee voor het tempo
	heart_level = clampf((fear - HEART_MIN) / (1.0 - HEART_MIN), 0.0, 1.0)
	var bpm := lerpf(62.0, 150.0, maxf(fear, exertion * 0.6))
	_beat_t -= delta
	if _beat_t <= 0.0:
		_beat_t = 60.0 / bpm * randf_range(0.97, 1.03)
		if heart_level > 0.0 and _heart.stream != null:
			_heart.volume_db = lerpf(-38.0, -2.0, pow(heart_level, 0.8))
			_heart.pitch_scale = lerpf(0.96, 1.05, heart_level) * randf_range(0.98, 1.02)
			_heart.play()
	# adem: rustig, gespannen of hijgend; sneller naarmate de spanning stijgt
	var tense := maxf(fear, exertion)
	breath_level = clampf((tense - BREATH_MIN) / (1.0 - BREATH_MIN), 0.0, 1.0)
	_breath_t -= delta
	if _breath_t > 0.0:
		return
	var mode := 1 if tense < 0.4 else (2 if tense < 0.75 else 3)
	# uitputting na rennen klinkt altijd hijgend
	if exertion > 0.7:
		mode = 3
	var file := "adem_%s_%d" % ["in" if _inhale else "uit", mode]
	var st := MonsterVoice.load_wav(file)
	var length := st.get_length() if st != null else 1.0
	# een hele ademhaling (in en uit) duurt van 4,5 s (rustig) tot 1,1 s (hijgen)
	var cycle := lerpf(4.5, 1.1, tense)
	var part := cycle * (0.42 if _inhale else 0.58)
	_breath_t = maxf(part, length * 0.92)
	if breath_level > 0.0 and st != null:
		_breath.stream = st
		var db := lerpf(-34.0, -9.0, breath_level)
		if hidden:
			db += 3.0
		_breath.volume_db = db + randf_range(-1.5, 1.0)
		_breath.pitch_scale = randf_range(0.95, 1.05)
		_breath.play()
	_inhale = not _inhale


func stop() -> void:
	_heart.stop()
	_breath.stop()
	heart_level = 0.0
	breath_level = 0.0
