class_name MenuSlider
extends Control
## Dunne schuif: een lijn met een rond knopje. Gekozen regel: knopje in het groen van de nooduitgang.

signal value_changed(value: float)

var value := 0.5
var highlight := false
var _drag := false


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP


func set_value(v: float) -> void:
	value = clampf(v, 0.0, 1.0)
	queue_redraw()
	value_changed.emit(value)


func _draw() -> void:
	var y := size.y * 0.5
	var w := size.x
	draw_line(Vector2(0, y), Vector2(w, y), UiKit.INK_FAINT, 2.0, true)
	draw_line(Vector2(0, y), Vector2(w * value, y), UiKit.INK if highlight else UiKit.INK_DIM, 2.0, true)
	var knob := Vector2(w * value, y)
	if highlight:
		draw_circle(knob, 11.0, Color(UiKit.EXIT_GREEN, 0.18), true, -1.0, true)
	draw_circle(knob, 6.0, UiKit.EXIT_GREEN if highlight else UiKit.INK_DIM, true, -1.0, true)


func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		_drag = event.pressed
		if _drag:
			set_value(event.position.x / maxf(1.0, size.x))
		accept_event()
	elif event is InputEventMouseMotion and _drag:
		set_value(event.position.x / maxf(1.0, size.x))
		accept_event()
