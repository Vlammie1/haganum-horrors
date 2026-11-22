class_name BoardCanvas
extends Control
## Wat er op het benoembord (AnnotateBoard) staat: titelbalk, smalle kolom links met de
## naamvalkleuren, marker of pen, bladeren en wissen, en de tekst op een groot wit vlak.
## Alles in pixels van het bord (AnnotateBoard.PX). Markeringen liggen onder de tekst (zoals
## een stift op papier: de letters blijven zwart), pennenstrepen erboven.

const BAR_H := 56.0
const COL_W := 172.0
const TEXT_X0 := 250.0
const TEXT_X1 := 1660.0
const TEXT_Y := 178.0
const FONT_SIZE := 62
const LINE_H := 116.0
const MARKER_W := 46.0
const PEN_W := 5.0

const PAPER := Color("#FFFFFF")
const INK := Color("#1D1F23")
const BAR := Color("#F2F3F5")
const COLUMN := Color("#F7F8FA")
const HAIR := Color("#DADDE2")
const MUTED := Color("#6B717B")
const SELECT := Color("#E3E7ED")
const HOVER := Color("#ECEEF2")

var board: AnnotateBoard
var serif: SystemFont
var ui_font: SystemFont
var _hover := ""
var _drawing: Dictionary = {}
## Knoppen: naam -> Rect2 (kleur0..6, marker, pen, terug, volgende, wissen).
var _buttons := {}


func _init() -> void:
	serif = SystemFont.new()
	# Palatino Linotype (Windows) heeft het volledige polytone Grieks; de rest is terugval
	serif.font_names = PackedStringArray(["Palatino Linotype", "Book Antiqua", "Sitka Text", "Cambria", "Times New Roman", "DejaVu Serif", "Noto Serif"])
	ui_font = SystemFont.new()
	ui_font.font_names = PackedStringArray(["Segoe UI", "Arial", "DejaVu Sans", "Noto Sans"])
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	var y := BAR_H + 48.0
	for i in AnnotateBoard.COLORS.size():
		_buttons["kleur%d" % i] = Rect2(12, y - 26, COL_W - 24, 52)
		y += 62.0
	_buttons["marker"] = Rect2(16, 566, COL_W - 32, 50)
	_buttons["pen"] = Rect2(16, 622, COL_W - 32, 50)
	_buttons["terug"] = Rect2(22, 712, 58, 58)
	_buttons["volgende"] = Rect2(COL_W - 80, 712, 58, 58)
	_buttons["wissen"] = Rect2(16, 800, COL_W - 32, 46)


# ---------------------------------------------------------------- invoer (pixels van het bord)

func press(p: Vector2) -> void:
	var b := _button_at(p)
	if b != "":
		_click(b)
		return
	if p.x > COL_W + 6.0 and p.y > BAR_H + 6.0:
		_drawing = {"tool": board.tool, "col": board.color, "pts": PackedVector2Array([p])}
		(board.strokes[board.page] as Array).append(_drawing)
		board.redraw()


func drag(p: Vector2) -> void:
	if _drawing.is_empty():
		return
	p = Vector2(clampf(p.x, COL_W + 4.0, size.x - 4.0), clampf(p.y, BAR_H + 4.0, size.y - 4.0))
	var pts: PackedVector2Array = _drawing["pts"]
	if pts[pts.size() - 1].distance_to(p) >= 3.0:
		pts.append(p)
		_drawing["pts"] = pts
		board.redraw()


func release() -> void:
	_drawing = {}


func hover(p: Vector2) -> void:
	var b := _button_at(p)
	if b != _hover:
		_hover = b
		board.redraw()


func _button_at(p: Vector2) -> String:
	for k in _buttons:
		if (_buttons[k] as Rect2).has_point(p):
			return k
	return ""


func _click(b: String) -> void:
	if b.begins_with("kleur"):
		board.color = int(b.substr(5))
	match b:
		"marker":
			board.tool = AnnotateBoard.MARKER
		"pen":
			board.tool = AnnotateBoard.PEN
		"terug":
			board.set_page(board.page - 1)
		"volgende":
			board.set_page(board.page + 1)
		"wissen":
			board.clear_page()
	board.redraw()


# ---------------------------------------------------------------- tekst

## De woorden van een pagina met hun plek: [woord, Rect2] (rechthoek van de letters).
func layout(page: int) -> Array:
	var words := String(AnnotateBoard.TEXTS[board.text_id]["paginas"][page]).split(" ", false)
	var out: Array = []
	var space := serif.get_string_size(" ", HORIZONTAL_ALIGNMENT_LEFT, -1, FONT_SIZE).x
	var asc := serif.get_ascent(FONT_SIZE)
	var x := TEXT_X0
	var base := TEXT_Y
	for w in words:
		var wd := serif.get_string_size(w, HORIZONTAL_ALIGNMENT_LEFT, -1, FONT_SIZE).x
		if x > TEXT_X0 and x + wd > TEXT_X1:
			x = TEXT_X0
			base += LINE_H
		out.append([w, Rect2(x, base - asc * 0.78, wd, asc * 0.78 + serif.get_descent(FONT_SIZE) * 0.6)])
		x += wd + space
	return out


## Rechthoek van woord i op een pagina (voor tests en de voorbeeldmarkeringen).
func word_rect(page: int, i: int) -> Rect2:
	var l := layout(page)
	return l[clampi(i, 0, l.size() - 1)][1]


# ---------------------------------------------------------------- tekenen

func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), PAPER)
	var strokes: Array = board.strokes[board.page]
	for s: Dictionary in strokes:
		if int(s["tool"]) == AnnotateBoard.MARKER:
			_stroke(s["pts"], AnnotateBoard.COLORS[int(s["col"])][1], MARKER_W)
	var asc := serif.get_ascent(FONT_SIZE)
	for item: Array in layout(board.page):
		var r: Rect2 = item[1]
		draw_string(serif, Vector2(r.position.x, r.position.y + asc * 0.78), String(item[0]), HORIZONTAL_ALIGNMENT_LEFT, -1, FONT_SIZE, INK)
	for s: Dictionary in strokes:
		if int(s["tool"]) == AnnotateBoard.PEN:
			_stroke(s["pts"], AnnotateBoard.COLORS[int(s["col"])][2], PEN_W)
	_draw_bar()
	_draw_column()


func _stroke(pts: PackedVector2Array, c: Color, w: float) -> void:
	if pts.size() == 1:
		draw_circle(pts[0], w * 0.5, c, true, -1.0, true)
		return
	draw_polyline(pts, c, w, true)
	# ronde uiteinden en hoeken
	for p in pts:
		draw_circle(p, w * 0.5, c, true, -1.0, true)


func _draw_bar() -> void:
	draw_rect(Rect2(0, 0, size.x, BAR_H), BAR)
	draw_rect(Rect2(0, BAR_H - 1.0, size.x, 1.0), HAIR)
	draw_string(ui_font, Vector2(COL_W + 24.0, 36), board.title(), HORIZONTAL_ALIGNMENT_LEFT, -1, 22, INK)
	var pg := "Pagina %d van %d" % [board.page + 1, board.page_count()]
	draw_string(ui_font, Vector2(size.x - 420.0, 36), pg, HORIZONTAL_ALIGNMENT_RIGHT, 396, 21, MUTED)


func _draw_column() -> void:
	draw_rect(Rect2(0, BAR_H, COL_W, size.y - BAR_H), COLUMN)
	draw_rect(Rect2(COL_W - 1.0, BAR_H, 1.0, size.y - BAR_H), HAIR)
	# kleuren met een piepkleine legenda
	for i in AnnotateBoard.COLORS.size():
		var r: Rect2 = _buttons["kleur%d" % i]
		var col: Array = AnnotateBoard.COLORS[i]
		var on := board.color == i
		if on or _hover == "kleur%d" % i:
			_pill(r, SELECT if on else HOVER, 14.0)
		var c := Vector2(r.position.x + 34.0, r.get_center().y)
		draw_circle(c, 17.0, col[1] if board.tool == AnnotateBoard.MARKER else col[2], true, -1.0, true)
		draw_circle(c, 17.0, col[2], false, 2.0, true)
		draw_string(ui_font, Vector2(c.x + 30.0, c.y + 7.0), String(col[0]), HORIZONTAL_ALIGNMENT_LEFT, -1, 20, INK if on else MUTED)
	draw_rect(Rect2(24, 548, COL_W - 48, 1), HAIR)
	# marker of pen, met een voorbeeld van de streep in de gekozen kleur
	var cur: Array = AnnotateBoard.COLORS[board.color]
	for k: String in ["marker", "pen"]:
		var r: Rect2 = _buttons[k]
		var on := (board.tool == AnnotateBoard.MARKER) == (k == "marker")
		if on or _hover == k:
			_pill(r, SELECT if on else HOVER, r.size.y * 0.5)
		var y := r.get_center().y
		if k == "marker":
			draw_line(Vector2(r.position.x + 22, y), Vector2(r.position.x + 46, y), cur[1], 14.0, true)
		else:
			draw_line(Vector2(r.position.x + 20, y + 4), Vector2(r.position.x + 48, y - 4), cur[2], 3.0, true)
		draw_string(ui_font, Vector2(r.position.x + 60, y + 7), "Marker" if k == "marker" else "Pen", HORIZONTAL_ALIGNMENT_LEFT, -1, 20, INK if on else MUTED)
	draw_rect(Rect2(24, 692, COL_W - 48, 1), HAIR)
	# bladeren: ronde knoppen met een pijlpunt
	for k: String in ["terug", "volgende"]:
		var r: Rect2 = _buttons[k]
		var can := board.page > 0 if k == "terug" else board.page < board.page_count() - 1
		var c := r.get_center()
		draw_circle(c, r.size.x * 0.5, HOVER if (_hover == k and can) else Color("#FFFFFF"), true, -1.0, true)
		draw_circle(c, r.size.x * 0.5, HAIR, false, 1.5, true)
		var d := -1.0 if k == "terug" else 1.0
		var ink := INK if can else Color(MUTED, 0.4)
		draw_polyline(PackedVector2Array([c + Vector2(-5 * d, -10), c + Vector2(5 * d, 0), c + Vector2(-5 * d, 10)]), ink, 3.5, true)
	# wissen: alleen deze pagina
	var wr: Rect2 = _buttons["wissen"]
	_pill(wr, HOVER if _hover == "wissen" else Color("#FFFFFF"), wr.size.y * 0.5)
	_pill_line(wr, HAIR)
	draw_string(ui_font, Vector2(wr.position.x, wr.get_center().y + 7), "Wis pagina", HORIZONTAL_ALIGNMENT_CENTER, wr.size.x, 19, MUTED)


func _pill(r: Rect2, c: Color, radius: float) -> void:
	var sb := StyleBoxFlat.new()
	sb.bg_color = c
	sb.set_corner_radius_all(int(radius))
	sb.anti_aliasing = true
	draw_style_box(sb, r)


func _pill_line(r: Rect2, c: Color) -> void:
	var sb := StyleBoxFlat.new()
	sb.draw_center = false
	sb.border_color = c
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(int(r.size.y * 0.5))
	sb.anti_aliasing = true
	draw_style_box(sb, r)
