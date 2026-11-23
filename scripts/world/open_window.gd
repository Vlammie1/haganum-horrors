class_name OpenWindow
extends Node3D
## Een raam waarvan het bovenlicht (de klep) open staat: je hoort de regen en de wind erdoor,
## buiten vallen druppels langs het glas en binnen tikken er af en toe een paar op de vensterbank.
## Gemaakt door BuildingBuilder._build_windows (sommige ramen aan de buitenkant staan open).
## Geluiden: tools/make_spanning.py (regen, wind, druppel_1..3).

## Wijst van binnen naar buiten.
var outward := Vector3(0, 0, 1)
## Breedte van het raam en hoe ver de vensterbank onder deze knoop ligt.
var width := 1.2
var sill_drop := 2.0

## Alleen in de buurt van de speler: geluid en druppels.
const NEAR := 26.0

var _rain: AudioStreamPlayer3D
var _wind: AudioStreamPlayer3D
var _drip: AudioStreamPlayer3D
var _streaks: CPUParticles3D
var _sill_drops: CPUParticles3D
var _t := randf() * 30.0
var _drip_t := 1.0
var _check_t := randf() * 0.5
var _active := false

static var _streak_mat: StandardMaterial3D = null


func _ready() -> void:
	_rain = _loop("regen", -9.0, 2.6, NEAR)
	_wind = _loop("wind", -12.0, 2.0, NEAR * 0.7)
	_drip = AudioStreamPlayer3D.new()
	_drip.bus = "World"
	_drip.unit_size = 1.2
	_drip.max_distance = 10.0
	_drip.position = Vector3(0, -sill_drop + 0.05, 0) - outward * 0.25
	add_child(_drip)
	_streaks = _rain_streaks()
	_sill_drops = _drops_on_sill()
	_set_active(false)


func _loop(file_name: String, db: float, unit: float, max_d: float) -> AudioStreamPlayer3D:
	var p := AudioStreamPlayer3D.new()
	p.bus = "World"
	p.stream = MonsterVoice.load_wav(file_name, true)
	p.volume_db = db
	p.unit_size = unit
	p.max_distance = max_d
	p.attenuation_filter_cutoff_hz = 6000.0
	add_child(p)
	return p


func _streak_material() -> StandardMaterial3D:
	if _streak_mat == null:
		_streak_mat = StandardMaterial3D.new()
		_streak_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		_streak_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		_streak_mat.albedo_color = Color(0.7, 0.76, 0.85, 0.28)
		_streak_mat.billboard_mode = BaseMaterial3D.BILLBOARD_FIXED_Y
		_streak_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return _streak_mat


## Regen buiten, vlak voor het raam: dunne strepen die naar beneden vallen.
func _rain_streaks() -> CPUParticles3D:
	var p := CPUParticles3D.new()
	var qm := QuadMesh.new()
	qm.size = Vector2(0.008, 0.28)
	qm.material = _streak_material()
	p.mesh = qm
	p.amount = 70
	p.lifetime = 0.55
	p.emission_shape = CPUParticles3D.EMISSION_SHAPE_BOX
	var side := Vector3.UP.cross(outward).normalized()
	p.emission_box_extents = (side * (width * 0.6 + 0.4)).abs() + outward.abs() * 0.5 + Vector3(0, 0.1, 0)
	p.position = outward * 1.0 + Vector3.UP * 1.2
	p.direction = Vector3.DOWN
	p.spread = 4.0
	p.gravity = Vector3(0, -9.8, 0)
	p.initial_velocity_min = 6.0
	p.initial_velocity_max = 8.0
	p.local_coords = false
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(p)
	return p


## Binnen: af en toe een druppel van de open klep op de vensterbank.
func _drops_on_sill() -> CPUParticles3D:
	var p := CPUParticles3D.new()
	var qm := QuadMesh.new()
	qm.size = Vector2(0.012, 0.03)
	qm.material = _streak_material()
	p.mesh = qm
	p.amount = 5
	p.lifetime = 0.5
	p.emission_shape = CPUParticles3D.EMISSION_SHAPE_BOX
	var side := Vector3.UP.cross(outward).normalized()
	p.emission_box_extents = (side * width * 0.4).abs() + Vector3(0, 0.02, 0)
	p.position = -outward * 0.12 + Vector3.UP * 0.05
	p.direction = Vector3.DOWN
	p.spread = 2.0
	p.gravity = Vector3(0, -9.8, 0)
	p.initial_velocity_min = 0.0
	p.initial_velocity_max = 0.3
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(p)
	return p


func _set_active(on: bool) -> void:
	_active = on
	_streaks.emitting = on
	_sill_drops.emitting = on
	for a: AudioStreamPlayer3D in [_rain, _wind]:
		if a.stream == null:
			continue
		if on and not a.playing:
			a.play(randf() * 10.0)
		elif not on and a.playing:
			a.stop()


func _process(delta: float) -> void:
	_check_t -= delta
	if _check_t <= 0.0:
		_check_t = 0.5
		var cam := get_viewport().get_camera_3d()
		var near := cam != null and cam.global_position.distance_to(global_position) < NEAR
		if near != _active:
			_set_active(near)
	if not _active:
		return
	# vlagen: de wind zwelt aan en neemt de regen mee
	_t += delta
	var gust := 0.5 + 0.5 * sin(_t * 0.37) * sin(_t * 0.23 + 1.1)
	_wind.volume_db = lerpf(-20.0, -7.0, gust)
	_rain.volume_db = lerpf(-11.0, -7.0, gust)
	_drip_t -= delta
	if _drip_t <= 0.0:
		_drip_t = randf_range(0.5, 2.6)
		var st := MonsterVoice.load_wav("druppel_%d" % (randi() % 3 + 1))
		if st != null:
			_drip.stream = st
			_drip.pitch_scale = randf_range(0.85, 1.15)
			_drip.volume_db = randf_range(-16.0, -9.0)
			_drip.play()
