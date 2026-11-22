class_name MenuList
extends VBoxContainer
## Menu in de typemachineletter. De gekozen regel krijgt het groene streepje van de nooduitgang
## en schuift een stukje naar rechts. Pijltjes of W/S kiezen, Enter of spatie bevestigt,
## links en rechts veranderen een schuif of keuze. De muis werkt ook.
## Item: {id, text, kind: "button" | "slider" | "choice", value (0 tot 1), options: [..], index}

signal chosen(id: String)
signal changed(id: String, value: Variant)

var items: Array = []
var selected := 0
var active := true
var font_size := 26

var _rows: Array = []


func _ready() -> void:
	add_theme_constant_override("separation", 6)
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func set_items(p_items: Array) -> void:
	items = p_items
	for r in _rows:
		r.root.queue_free()
	_rows.clear()
	for i in items.size():
		_rows.append(_make_row(i))
	selected = clampi(selected, 0, maxi(0, items.size() - 1))
	_refresh(true)


func _make_row(i: int) -> Dictionary:
	var it: Dictionary = items[i]
	var root := Control.new()
	root.custom_minimum_size = Vector2(520, font_size + 18)
	root.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(root)
	# het groene streepje: een klein, gloeiend bordje zoals een nooduitgang in het donker
	var marker := Panel.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = UiKit.EXIT_GREEN
	sb.set_corner_radius_all(3)
	sb.shadow_color = Color(UiKit.EXIT_GREEN, 0.55)
	sb.shadow_size = 9
	marker.add_theme_stylebox_override("panel", sb)
	marker.size = Vector2(5, font_size * 0.8)
	marker.position = Vector2(0, (root.custom_minimum_size.y - marker.size.y) * 0.5)
	marker.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(marker)
	var lab := UiKit.label(String(it.get("text", "")), UiKit.type_font(), font_size, UiKit.INK_DIM)
	lab.position = Vector2(22, (root.custom_minimum_size.y - font_size * 1.35) * 0.5)
	root.add_child(lab)
	var value_node: Control = null
	match String(it.get("kind", "button")):
		"slider":
			var s := MenuSlider.new()
			s.value = float(it.get("value", 0.5))
			s.position = Vector2(300, root.custom_minimum_size.y * 0.5 - 10)
			s.size = Vector2(200, 20)
			s.value_changed.connect(func(v: float):
				items[i]["value"] = v
				changed.emit(String(it.get("id", "")), v))
			root.add_child(s)
			value_node = s
		"choice":
			var c := UiKit.label("", UiKit.type_font(), font_size - 4, UiKit.INK_DIM)
			c.position = Vector2(300, (root.custom_minimum_size.y - (font_size - 4) * 1.35) * 0.5)
			root.add_child(c)
			value_node = c
	root.mouse_entered.connect(func():
		if active:
			selected = i
			_refresh())
	root.gui_input.connect(func(ev: InputEvent):
		if not active:
			return
		if ev is InputEventMouseButton and ev.pressed and ev.button_index == MOUSE_BUTTON_LEFT:
			selected = i
			if String(items[i].get("kind", "button")) == "choice":
				_step(1)
			elif String(items[i].get("kind", "button")) == "button":
				_choose())
	return {"root": root, "marker": marker, "label": lab, "value": value_node, "shift": 0.0}


func _refresh(instant := false) -> void:
	for i in _rows.size():
		var r: Dictionary = _rows[i]
		var on := i == selected and active
		var lab: Label = r.label
		var marker: Panel = r.marker
		var target_x := 34.0 if on else 22.0
		var tw := create_tween().set_parallel(true)
		var dur := 0.0 if instant else 0.22
		tw.tween_property(lab, "position:x", target_x, dur).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		tw.tween_property(marker, "modulate:a", 1.0 if on else 0.0, dur)
		tw.tween_property(marker, "scale:y", 1.0 if on else 0.3, dur)
		marker.pivot_offset = marker.size * 0.5
		lab.add_theme_color_override("font_color", UiKit.INK if on else UiKit.INK_DIM)
		var it: Dictionary = items[i]
		if r.value is MenuSlider:
			(r.value as MenuSlider).highlight = on
			(r.value as MenuSlider).queue_redraw()
		elif r.value is Label:
			var opts: Array = it.get("options", [])
			var idx := int(it.get("index", 0))
			var parts: PackedStringArray = []
			for j in opts.size():
				parts.append(("[ %s ]" % opts[j]) if j == idx else String(opts[j]))
			(r.value as Label).text = "   ".join(parts)
			(r.value as Label).add_theme_color_override("font_color", UiKit.INK if on else UiKit.INK_DIM)


func _unhandled_input(event: InputEvent) -> void:
	if not active or not is_visible_in_tree() or items.is_empty():
		return
	if not (event is InputEventKey) or not event.pressed:
		return
	var k := (event as InputEventKey).physical_keycode
	if k in [KEY_UP, KEY_W]:
		selected = (selected - 1 + items.size()) % items.size()
		_refresh()
		get_viewport().set_input_as_handled()
	elif k in [KEY_DOWN, KEY_S]:
		selected = (selected + 1) % items.size()
		_refresh()
		get_viewport().set_input_as_handled()
	elif k in [KEY_LEFT, KEY_A]:
		_step(-1)
		get_viewport().set_input_as_handled()
	elif k in [KEY_RIGHT, KEY_D]:
		_step(1)
		get_viewport().set_input_as_handled()
	elif k in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
		if String(items[selected].get("kind", "button")) == "choice":
			_step(1)
		elif String(items[selected].get("kind", "button")) == "button":
			_choose()
		get_viewport().set_input_as_handled()


func _step(dir: int) -> void:
	var it: Dictionary = items[selected]
	match String(it.get("kind", "button")):
		"slider":
			var s: MenuSlider = _rows[selected].value
			s.set_value(clampf(s.value + 0.05 * dir, 0.0, 1.0))
		"choice":
			var opts: Array = it.get("options", [])
			if opts.is_empty():
				return
			it["index"] = (int(it.get("index", 0)) + dir + opts.size()) % opts.size()
			changed.emit(String(it.get("id", "")), int(it["index"]))
			_refresh()


func _choose() -> void:
	chosen.emit(String(items[selected].get("id", "")))
