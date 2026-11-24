class_name BodySounds
extends Node
## Je eigen lichaam: je hartslag, gestuurd door angst (de regie rekent die uit de afstand tot het
## monster) en door inspanning (rennen tot je stamina op is). Angst begint al ver voordat je het
## monster hoort: eerst een zachte, rustige hartslag die sneller en harder wordt.
## Elke slag is een losse opname (tools/make_spanning.py), zodat het tempo kan veranderen zonder
## dat de klank hoger of lager wordt. Geen ademhaling: de berekende adem klonk niet als adem.

## Onder deze angst hoor je je hart niet.
const HEART_MIN := 0.06

var _heart: AudioStreamPlayer
var _beat_t := 0.0
## Hoorbaar maken voor tests en de HUD (0..1).
var heart_level := 0.0


func _ready() -> void:
	_heart = AudioStreamPlayer.new()
	_heart.stream = MonsterVoice.load_wav("hart")
	add_child(_heart)


## fear en exertion 0..1; hidden: in een kast.
func update(delta: float, fear: float, exertion: float, _hidden: bool) -> void:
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


func stop() -> void:
	_heart.stop()
	heart_level = 0.0
