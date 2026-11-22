class_name ChessDisplay
extends Node3D
## Het digibord in het schaaklokaal: de partij die de docent op zijn laptop speelt, zet voor
## zet. Het is een echte partij (de Opera-partij, Parijs 1858, publiek domein). Na het mat blijft
## de stelling even staan en begint hij opnieuw. De laatste zet licht op.

## Zetten als van-naar (lange notatie). Rokade is een koningszet van twee velden.
const GAME := [
	"e2e4", "e7e5", "g1f3", "d7d6", "d2d4", "c8g4", "d4e5", "g4f3", "d1f3", "d6e5",
	"f1c4", "g8f6", "f3b3", "d8e7", "b1c3", "c7c6", "c1g5", "b7b5", "c3b5", "c6b5",
	"c4b5", "b8d7", "e1c1", "a8d8", "d1d7", "d8d7", "h1d1", "e7e6", "b5d7", "f6d7",
	"b3b8", "d7b8", "d1d8",
]
## Beginstelling per rij van boven (rij 8) naar beneden; een cijfer is zoveel lege velden.
const START := "rnbqkbnrpppppppp8888PPPPPPPPRNBQKBNR"
const GLYPHS := {"k": "♚", "q": "♛", "r": "♜", "b": "♝", "n": "♞", "p": "♟"}

## Zijde van het bord in meters.
var size := 1.0
var _board := {}
var _labels: Array[Label3D] = []
var _move := 0
var _t := 4.0
var _font: SystemFont
var _hl_from: MeshInstance3D
var _hl_to: MeshInstance3D
var _status: Label3D


func _ready() -> void:
	_font = SystemFont.new()
	_font.font_names = PackedStringArray(["Segoe UI Symbol", "DejaVu Sans", "Noto Sans Symbols 2", "Arial Unicode MS"])
	var img := Image.create(8, 8, false, Image.FORMAT_RGB8)
	for x in 8:
		for y in 8:
			img.set_pixel(x, y, Color("#e9d8b4") if (x + y) % 2 == 0 else Color("#7d5534"))
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = ImageTexture.create_from_image(img)
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
	mat.emission_enabled = true
	mat.emission_texture = mat.albedo_texture
	mat.emission_energy_multiplier = 0.6
	var quad := MeshInstance3D.new()
	var qm := QuadMesh.new()
	qm.size = Vector2(size, size)
	quad.mesh = qm
	quad.material_override = mat
	add_child(quad)
	_hl_from = _highlight()
	_hl_to = _highlight()
	_status = Label3D.new()
	_status.font_size = 48
	_status.pixel_size = 0.0018
	_status.modulate = Color("#e8f1ff")
	_status.outline_size = 8
	_status.position = Vector3(size * 0.5 + 0.2, size * 0.4, 0.01)
	_status.width = 190
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	add_child(_status)
	_reset()


func _highlight() -> MeshInstance3D:
	var m := MeshInstance3D.new()
	var qm := QuadMesh.new()
	qm.size = Vector2(size / 8.0, size / 8.0)
	m.mesh = qm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.95, 0.85, 0.25, 0.45)
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.material_override = mat
	m.visible = false
	add_child(m)
	return m


func _reset() -> void:
	_board.clear()
	var rank := 8
	var file := 0
	for ch in START:
		if ch.is_valid_int():
			file += int(ch)
		else:
			_board["%s%d" % ["abcdefgh"[file], rank]] = ch
			file += 1
		if file >= 8:
			file = 0
			rank -= 1
	_move = 0
	_hl_from.visible = false
	_hl_to.visible = false
	_status.text = "Wit aan zet"
	_redraw()


func _square_pos(sq: String) -> Vector3:
	var f := "abcdefgh".find(sq[0])
	var r := int(sq[1]) - 1
	return Vector3(-size * 0.5 + (f + 0.5) * size / 8.0, -size * 0.5 + (r + 0.5) * size / 8.0, 0.0)


func _redraw() -> void:
	for l in _labels:
		l.queue_free()
	_labels.clear()
	for sq in _board:
		var p: String = _board[sq]
		var l := Label3D.new()
		l.font = _font
		l.text = String(GLYPHS[p.to_lower()])
		l.font_size = 96
		l.pixel_size = size / 8.0 / 110.0
		var white := p == p.to_upper()
		l.modulate = Color("#fbf6ea") if white else Color("#141210")
		l.outline_modulate = Color("#2a1d12") if white else Color("#d9cdb6")
		l.outline_size = 10
		l.position = _square_pos(sq) + Vector3(0, 0, 0.006)
		add_child(l)
		_labels.append(l)


func _process(delta: float) -> void:
	_t -= delta
	if _t > 0.0:
		return
	if _move >= GAME.size():
		_reset()
		_t = 5.0
		return
	_play(String(GAME[_move]))
	_move += 1
	if _move >= GAME.size():
		_status.text = "Schaakmat."
		_t = 14.0
	else:
		_status.text = "Wit aan zet" if _move % 2 == 0 else "Zwart aan zet"
		_t = randf_range(4.0, 9.0)


func _play(mv: String) -> void:
	var from := mv.substr(0, 2)
	var to := mv.substr(2, 2)
	var piece: String = _board.get(from, "")
	_board.erase(from)
	# rokade: de toren springt mee over de koning
	if piece.to_lower() == "k" and absi("abcdefgh".find(from[0]) - "abcdefgh".find(to[0])) == 2:
		var rank := from[1]
		if to[0] == "g":
			_board["f" + rank] = _board.get("h" + rank, "")
			_board.erase("h" + rank)
		else:
			_board["d" + rank] = _board.get("a" + rank, "")
			_board.erase("a" + rank)
	_board[to] = piece
	_hl_from.position = _square_pos(from) + Vector3(0, 0, 0.003)
	_hl_to.position = _square_pos(to) + Vector3(0, 0, 0.003)
	_hl_from.visible = true
	_hl_to.visible = true
	_redraw()
