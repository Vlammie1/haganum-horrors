class_name FlickerLight
extends Node3D
## Lamp uit building.json. Toestanden: "on", "flicker", "dead".
## Lampen met groep "blackout" vallen uit bij Events.blackout.
## De regie laat af en toe een lamp in de buurt even aanspringen (flare: een dode lamp die
## sputterend aangaat, een tijdje brandt en weer uitvalt) of even uitvallen (outage).

var state := "on"
var group_tag := ""
var fixture := "bulb"
var energy := 1.4
var light_range := 8.0
var color := Color(1.0, 0.82, 0.58)
var cast_shadow := true
## Soort: "bulb" (peertje aan snoer), "dome" (koepellamp), "tube" (tl-balk), "globe" (bol),
## "wall" (wandlamp op een console; lokale +z wijst van de muur af).
## Lengte van het snoer (alleen bij fixture "bulb").
var hang := 0.9

var _light: OmniLight3D
var _mat: StandardMaterial3D
var _hum: AudioStreamPlayer3D
var _timer := 0.0
var _lit := true
var _dying := 0.0
var _burst := 0
var _allow_shadow := true
## Tijdelijk aan (flare) of tijdelijk uit (outage): resterende tijd, en het sputteren aan het begin.
var _flare := 0.0
var _out := 0.0
var _sputter := 0.0


func setup(def: Dictionary, shadows_allowed: bool) -> void:
	state = String(def.get("state", "on"))
	group_tag = String(def.get("group", ""))
	fixture = String(def.get("fixture", "bulb"))
	energy = float(def.get("energy", energy))
	light_range = float(def.get("range", light_range))
	if def.has("color"):
		color = Color(String(def["color"]))
	cast_shadow = shadows_allowed and bool(def.get("shadow", true))
	_allow_shadow = shadows_allowed
	hang = float(def.get("hang", hang))


func _ready() -> void:
	_mat = StandardMaterial3D.new()
	_mat.albedo_color = Color(0.9, 0.88, 0.8)
	_mat.emission_enabled = true
	_mat.emission = color
	var mesh := MeshInstance3D.new()
	var light_drop := -0.2
	match fixture:
		"globe":
			var sm := SphereMesh.new()
			sm.radius = 0.18
			sm.height = 0.3
			mesh.mesh = sm
		"tube":
			# tl-armatuur, plat tegen een balk of plafond
			var bm := BoxMesh.new()
			bm.size = Vector3(1.2, 0.05, 0.12)
			mesh.mesh = bm
			light_drop = -0.15
		"dome":
			# hangende witte koepellamp zoals in de gangen
			var shade := MeshInstance3D.new()
			var cm := CylinderMesh.new()
			cm.top_radius = 0.07
			cm.bottom_radius = 0.26
			cm.height = 0.28
			cm.cap_bottom = false
			shade.mesh = cm
			shade.position.y = 0.06
			var shade_mat := StandardMaterial3D.new()
			shade_mat.albedo_color = Color(0.92, 0.92, 0.9)
			shade_mat.roughness = 0.4
			shade_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
			shade.material_override = shade_mat
			shade.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			add_child(shade)
			var sm := SphereMesh.new()
			sm.radius = 0.07
			sm.height = 0.12
			mesh.mesh = sm
			_add_cord()
			light_drop = -0.12
		"wall":
			# wandlamp zoals in het trappenhuis: stenen console met een rechthoekige kap erop,
			# de voorkant van de lamp wijst naar lokale +z (weg van de muur)
			var console := MeshInstance3D.new()
			var cb := BoxMesh.new()
			cb.size = Vector3(0.2, 0.16, 0.14)
			console.mesh = cb
			console.position = Vector3(0, -0.13, 0.07)
			var stone := StandardMaterial3D.new()
			stone.albedo_color = Color(0.72, 0.68, 0.6)
			stone.roughness = 0.8
			console.material_override = stone
			add_child(console)
			var bm := BoxMesh.new()
			bm.size = Vector3(0.26, 0.11, 0.16)
			mesh.mesh = bm
			mesh.position = Vector3(0, 0.0, 0.09)
			light_drop = 0.05
		_:
			var sm := SphereMesh.new()
			sm.radius = 0.06
			sm.height = 0.12
			mesh.mesh = sm
			_add_cord()
			light_drop = -0.12
	mesh.material_override = _mat
	mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mesh)

	_light = OmniLight3D.new()
	_light.light_color = color
	_light.omni_range = light_range
	_light.omni_attenuation = 1.4
	_light.shadow_enabled = cast_shadow
	if OS.has_feature("web"):
		# website: geen schaduw, en lampen ver weg doen niet mee (scheelt veel rekenwerk)
		_light.shadow_enabled = false
		_allow_shadow = false
		_light.distance_fade_enabled = true
		_light.distance_fade_begin = 14.0
		_light.distance_fade_length = 4.0
		_light.distance_fade_shadow = 8.0
	# zachte schaduwen die scherper worden vlak bij wat ze werpt, zoals bij een echte lamp
	_light.light_size = 0.12 if fixture == "tube" else 0.06
	_light.shadow_bias = 0.03
	_light.shadow_normal_bias = 1.2
	_light.light_volumetric_fog_energy = 0.6
	_light.position.y = light_drop
	if fixture == "wall":
		_light.position.z = 0.35
	add_child(_light)

	_hum = AudioStreamPlayer3D.new()
	_hum.stream = Sfx.get_stream("hum")
	_hum.volume_db = -24.0
	_hum.max_distance = 7.0
	_hum.unit_size = 1.5
	_hum.bus = "World"
	add_child(_hum)

	if group_tag == "blackout":
		Events.blackout.connect(_on_blackout)
	else:
		Events.blackout.connect(_go_cold)
	_apply(state != "dead")
	# brommen doen alleen de paar lampen vlak bij de speler (zie set_hum); 250 tegelijk is te zwaar
	_timer = randf() * 2.0


func _add_cord() -> void:
	var cord := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.008
	cm.bottom_radius = 0.008
	cm.height = hang
	cord.mesh = cm
	cord.position.y = hang * 0.5 + 0.05
	var cord_mat := StandardMaterial3D.new()
	cord_mat.albedo_color = Color(0.05, 0.05, 0.05)
	cord.material_override = cord_mat
	add_child(cord)


func _apply(on: bool, strength := 1.0) -> void:
	_lit = on
	_light.light_energy = energy * strength if on else 0.0
	_mat.emission_energy_multiplier = 3.0 * strength if on else 0.0
	_mat.albedo_color = Color(0.9, 0.88, 0.8) if on else Color(0.2, 0.2, 0.2)


func _process(delta: float) -> void:
	if _flare > 0.0:
		_flare -= delta
		_sputter -= delta
		if _flare <= 0.0:
			_apply(false)
			_hum.stop()
			Sfx.play_at(self, "pop", global_position, -10.0, randf_range(0.8, 1.2), 14.0)
		elif _sputter > 0.0 or _flare < 0.5:
			# aanspringen en uitvallen: sputteren
			_apply(randf() < 0.5, randf_range(0.3, 1.0))
		else:
			# brandt, met af en toe een dip
			_apply(true, 0.25 if randf() < 0.025 else randf_range(0.85, 1.0))
		return
	if _out > 0.0:
		_out -= delta
		_sputter -= delta
		if _out <= 0.0:
			_apply(true)
			_hum.volume_db = -24.0
		else:
			_apply(_sputter > 0.0 and randf() < 0.4, randf_range(0.4, 1.0))
		return
	if _dying > 0.0:
		_dying -= delta
		_apply(randf() < 0.45, randf_range(0.3, 1.2))
		if _dying <= 0.0:
			state = "dead"
			_apply(false)
			_hum.stop()
			Sfx.play_at(self, "pop", global_position, -6.0, randf_range(0.8, 1.2))
		return
	if state == "flicker":
		_timer -= delta
		if _timer <= 0.0:
			# meestal gewoon aan; af en toe (om de paar seconden) een kort salvo knipperingen
			if _lit:
				_apply(false)
				_timer = randf_range(0.03, 0.12)
				_burst -= 1
			else:
				_apply(true, randf_range(0.7, 1.0))
				if _burst > 0:
					_timer = randf_range(0.03, 0.1)
				else:
					_timer = randf_range(4.0, 12.0)
					_burst = randi_range(1, 4)
			_hum.volume_db = -24.0 if _lit else -40.0


## Brommen: alleen voor de lampen die het dichtst bij de speler hangen (de regie kiest ze).
func set_hum(on: bool) -> void:
	if _hum == null:
		return
	on = on and (state != "dead" or _flare > 0.0)
	if on and not _hum.playing:
		_hum.play(randf() * 1.5)
	elif not on and _hum.playing:
		_hum.stop()


## Mag deze lamp schaduw werpen (de regie geeft dat alleen aan de lampen dichtbij)?
func set_shadow(on: bool) -> void:
	if _light != null:
		_light.shadow_enabled = on and _allow_shadow


func is_lit() -> bool:
	return _lit and (state != "dead" or _flare > 0.0)


func kill(after := 0.0) -> void:
	if state == "dead":
		return
	if after > 0.0:
		await get_tree().create_timer(after).timeout
	_dying = randf_range(0.6, 1.4)


## Een dode lamp springt even aan: sputterend, dan een tijdje aan, dan weer uit.
func flare(seconds: float) -> void:
	if _dying > 0.0 or _flare > 0.0 or _out > 0.0 or state != "dead":
		return
	_flare = seconds
	_sputter = randf_range(0.4, 1.1)
	if color != COLD:
		_go_cold()
	_hum.volume_db = -20.0
	_hum.play(randf())
	Sfx.play_at(self, "pop", global_position, -14.0, randf_range(1.2, 1.5), 12.0)


## Een brandende lamp valt even uit (en springt dan weer aan).
func outage(seconds: float) -> void:
	if _dying > 0.0 or _flare > 0.0 or _out > 0.0 or state == "dead":
		return
	_out = seconds
	_sputter = randf_range(0.2, 0.5)


## Brandt hij nu tijdelijk (flare)?
func flaring() -> bool:
	return _flare > 0.0


func turn_on() -> void:
	state = "on"
	_dying = 0.0
	_apply(true)



## Na de stroomstoring brandt niets meer warm en goudgeel: wat nog brandt (noodstroom, of een
## lamp die even aanspringt) is kil en bleek. Zo lijkt een lichtvlek nooit op een sleutel.
const COLD := Color(0.8, 0.9, 0.86)


func _go_cold() -> void:
	color = COLD
	energy *= 0.75
	if _light != null:
		_light.light_color = COLD
		_light.omni_range = minf(light_range, 6.5)
	if _mat != null:
		_mat.emission = COLD
	if _lit:
		_apply(true)


func _on_blackout() -> void:
	_go_cold()
	kill(randf_range(0.0, 0.8))
