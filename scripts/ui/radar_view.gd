class_name RadarView
extends Control
## Het scherm van de radar: een rond groen scherm met een draaiende streep. Waar de streep
## langskomt, licht een stip op en zakt weer weg. Het monster is een grote stip, docenten zijn
## kleine. Een open ring betekent: op een andere verdieping. Boven is waar je naartoe kijkt.

const RANGE := 32.0
const SWEEP := 1.6   # seconden per rondgang
const GREEN := Color(0.2, 0.89, 0.48)

var player: Player
var _angle := 0.0
var _blips := {}   # instance id -> {p: Vector2, a: float, monster: bool, other: bool}


func _process(delta: float) -> void:
	if player == null or not player.radar_on:
		return
	var prev := _angle
	_angle = fmod(_angle + delta / SWEEP * TAU, TAU)
	var scene := get_tree().current_scene
	var dir: Variant = scene.get("director") if scene != null else null
	var r := size.x * 0.5 - 6.0
	if dir != null:
		var fwd := -player.global_transform.basis.z
		var right := player.global_transform.basis.x
		for t in dir.teachers:
			if not is_instance_valid(t):
				continue
			var rel: Vector3 = t.global_position - player.global_position
			var v := Vector2(rel.dot(right), -rel.dot(fwd))
			if v.length() > RANGE:
				continue
			# hoek op het scherm, met de klok mee vanaf boven
			var ang := fmod(atan2(v.x, -v.y) + TAU, TAU)
			var passed := (ang > prev and ang <= _angle) or (_angle < prev and (ang > prev or ang <= _angle))
			if passed:
				_blips[t.get_instance_id()] = {"p": v / RANGE * r, "a": 1.0, "monster": bool(t.monster), "other": absf(rel.y) > 2.5}
	for k in _blips.keys():
		_blips[k].a -= delta * 0.55
		if _blips[k].a <= 0.0:
			_blips.erase(k)
	queue_redraw()


func _draw() -> void:
	if player == null or not player.radar_on:
		return
	var c := size * 0.5
	var r := size.x * 0.5 - 6.0
	draw_circle(c, r + 5.0, Color(0.01, 0.02, 0.015, 0.82))
	draw_arc(c, r + 5.0, 0, TAU, 64, Color(GREEN, 0.35), 1.5, true)
	for k in [0.33, 0.66, 1.0]:
		draw_arc(c, r * k, 0, TAU, 48, Color(GREEN, 0.12), 1.0, true)
	draw_line(c + Vector2(0, -r), c + Vector2(0, r), Color(GREEN, 0.07), 1.0)
	draw_line(c + Vector2(-r, 0), c + Vector2(r, 0), Color(GREEN, 0.07), 1.0)
	# naloop achter de streep
	for i in 14:
		var a0 := _angle - i * 0.05
		var dirv := Vector2(sin(a0), -cos(a0))
		draw_line(c, c + dirv * r, Color(GREEN, 0.28 * (1.0 - i / 14.0) ** 2), 2.0, true)
	for b in _blips.values():
		var p: Vector2 = c + b.p
		var a: float = b.a
		var rad := 5.5 if b.monster else 3.0
		if b.other:
			draw_arc(p, rad, 0, TAU, 16, Color(GREEN, a * (0.9 if b.monster else 0.5)), 1.5, true)
		else:
			if b.monster:
				draw_circle(p, rad * 1.9, Color(GREEN, a * 0.18))
			draw_circle(p, rad, Color(GREEN, a * (1.0 if b.monster else 0.5)))
	# jij, in het midden
	draw_colored_polygon(PackedVector2Array([c + Vector2(0, -5), c + Vector2(4, 4), c + Vector2(-4, 4)]), Color(GREEN, 0.8))
