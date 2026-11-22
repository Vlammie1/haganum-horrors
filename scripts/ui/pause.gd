class_name PauseMenu
extends CanvasLayer
## Pauzemenu onder Esc: het spel staat stil, het beeld wordt donker en het menu verschijnt
## in dezelfde stijl als het titelscherm. Verder, Besturing, Naar titelscherm.

signal resumed
signal to_title

const BASE := Vector2(1280, 720)

var _stage: Control
var _menu: MenuList
var _controls: Control
var _scrim: ColorRect
var _page := "main"


func _ready() -> void:
	layer = 20
	process_mode = Node.PROCESS_MODE_ALWAYS
	var root := Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	_scrim = ColorRect.new()
	_scrim.set_anchors_preset(Control.PRESET_FULL_RECT)
	_scrim.color = Color(UiKit.NIGHT, 0.0)
	_scrim.mouse_filter = Control.MOUSE_FILTER_STOP
	root.add_child(_scrim)
	_stage = Control.new()
	_stage.size = BASE
	_stage.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(_stage)

	var left := 96.0
	var title := UiKit.label("Pauze", UiKit.title_font(), 96, UiKit.INK)
	title.position = Vector2(left - 2, 150)
	_stage.add_child(title)
	var sub := UiKit.label("Het gebouw wacht op je.", UiKit.type_font(), 20, UiKit.INK_DIM)
	sub.position = Vector2(left + 6, 282)
	_stage.add_child(sub)

	var box := Control.new()
	box.position = Vector2(left - 14, 350)
	box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_stage.add_child(box)
	_menu = MenuList.new()
	box.add_child(_menu)
	_menu.chosen.connect(_on_chosen)
	_controls = Control.new()
	_controls.visible = false
	_controls.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.add_child(_controls)
	var grid := UiKit.controls_grid()
	grid.position = Vector2(22, 0)
	_controls.add_child(grid)
	var hint := UiKit.label("Menuknop   verder" if VR.active else "Esc   verder", UiKit.type_font(), 15, UiKit.INK_FAINT)
	hint.position = Vector2(left + 8, 676)
	_stage.add_child(hint)

	get_viewport().size_changed.connect(_fit)
	_fit()
	_show("main")
	_stage.modulate.a = 0.0
	var tw := create_tween().set_parallel(true)
	tw.tween_property(_scrim, "color:a", 0.78, 0.25)
	tw.tween_property(_stage, "modulate:a", 1.0, 0.3)


func _fit() -> void:
	var s := get_viewport().get_visible_rect().size.y / BASE.y
	_stage.scale = Vector2(s, s)


func _show(page: String) -> void:
	_page = page
	_controls.visible = page == "controls"
	if page == "main":
		_menu.position = Vector2.ZERO
		_menu.selected = 0
		_menu.set_items([
			{"id": "resume", "text": "Verder"},
			{"id": "controls", "text": "Besturing"},
			{"id": "title", "text": "Naar titelscherm"},
		])
	else:
		_menu.position = Vector2(0, 196)
		_menu.selected = 0
		_menu.set_items([{"id": "back", "text": "Terug"}])


func _on_chosen(id: String) -> void:
	match id:
		"resume":
			resumed.emit()
		"controls":
			_show("controls")
		"back":
			_show("main")
			_menu.selected = 1
			_menu._refresh(true)
		"title":
			to_title.emit()


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and (event as InputEventKey).physical_keycode == KEY_ESCAPE:
		get_viewport().set_input_as_handled()
		if _page != "main":
			_on_chosen("back")
		else:
			resumed.emit()
