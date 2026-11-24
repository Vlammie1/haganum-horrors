class_name AlarmClock
extends RigidBody3D
## Een gegooide wekker. Hij tikt een paar seconden en gaat dan rinkelen: het monster komt erop
## af, waar in het gebouw het ook is (Events.lure), behalve als het je van dichtbij achternazit.
## Zo lok je het weg. Daarna blijft hij stil liggen.

const TICK_SECONDS := 3.0
const RING_SECONDS := 7.0

var _t := 0.0
var _ringing := false
var _done := false
var _audio: AudioStreamPlayer3D
var _noise_t := 0.0
var _landed := false


func _ready() -> void:
	mass = 0.4
	collision_layer = 0
	collision_mask = 1
	continuous_cd = true
	contact_monitor = true
	max_contacts_reported = 1
	var cs := CollisionShape3D.new()
	var sh := SphereShape3D.new()
	sh.radius = 0.06
	cs.shape = sh
	add_child(cs)
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.055
	cm.bottom_radius = 0.055
	cm.height = 0.04
	mi.mesh = cm
	mi.rotation.x = PI / 2
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.55, 0.12, 0.1)
	mi.material_override = m
	add_child(mi)
	_audio = AudioStreamPlayer3D.new()
	_audio.bus = "World"
	_audio.unit_size = 5.0
	_audio.max_distance = 60.0
	add_child(_audio)
	_play("wekker_tik", -6.0, true)
	body_entered.connect(func(_b):
		if not _landed:
			_landed = true
			Sfx.play_at(self, "thud", global_position, -10.0, 1.6))


func _play(file: String, db: float, loop: bool) -> void:
	var st := MonsterVoice.load_wav(file, loop)
	if st == null:
		return
	_audio.stream = st
	_audio.volume_db = db
	_audio.play()


func _physics_process(delta: float) -> void:
	if _done:
		return
	_t += delta
	if not _ringing and _t >= TICK_SECONDS:
		_ringing = true
		_play("wekker_bel", 6.0, true)
		Events.lure.emit(global_position)
	if _ringing:
		# rinkelen: de hele tijd een hard geluid op deze plek
		_noise_t -= delta
		if _noise_t <= 0.0:
			_noise_t = 0.6
			Events.make_noise(global_position, 24.0)
		if _t >= TICK_SECONDS + RING_SECONDS:
			_done = true
			_audio.stop()
