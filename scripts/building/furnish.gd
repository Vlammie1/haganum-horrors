class_name Furnisher
extends RefCounted
## Inrichting van ruimtes: lokalen per vak, de mediatheek, de aula, nooduitgangbordjes en
## nummerbordjes naast de lokaaldeuren. Zie docs/GEBOUW_FORMAAT.md (subject, board).
##
## Een lokaal heeft een eigen assenstelsel: a loopt van de bordmuur de klas in (0..D),
## s loopt langs de bordmuur van links naar rechts gezien met je rug naar het bord (0..S).
## Tafeltjes en stoelen zijn per lokaal één MultiMesh; botsvormen zijn simpele dozen.

const SUBJECTS := ["nederlands", "frans", "engels", "duits", "klassieke_talen", "natuurkunde",
	"scheikunde", "aardrijkskunde", "geschiedenis", "economie", "filosofie", "practicum", "schaken"]

var b: BuildingBuilder
var _xf := Transform3D()
var _D := 0.0
var _S := 0.0
var _H := 3.6
var _open: Array = []
var _keep_clear: Array = []
var _node: Node3D
var _body: StaticBody3D
var _elev := 0.0
var _rng := RandomNumberGenerator.new()
var _mesh_cache := {}
var _mat_cache := {}
var _tex_cache := {}
var _books_xf: Array[Transform3D] = []
var _books_col := PackedColorArray()
var _font: Font
## Al gebruikte plekken op de muren van de huidige ruimte.
var _used := {}
## Kant van het bureau ("left" of "right", met je rug naar het bord); leeg = rechts, tenzij een deur in de weg zit.
var _desk_side := ""
## Muur voor de kast ("front", "back", "left", "right"); leeg = vanzelf.
var _cabinet_wall := ""
var _room_id := ""
## Uiterlijk van tafeltjes en stoelen in het huidige lokaal (materiaalnamen), zie _style_for.
var _desk_top := "duotafel_blad"
var _desk_frame := "duotafel_frame"
var _chair_seat := "stoel_beuk"
var _board_panel := "bordwand_blauw"
## Tafeltjes met stoel in het huidige lokaal (a, s), voor aankleding die ertussen moet passen.
var _seat_rects: Array[Rect2] = []
## Stoelen buiten de rijen (muziekgroepjes), als wereldtransformaties, voor het zitten.
var chair_spots: Array[Transform3D] = []
## Mediatheek: ligt de oude gevel aan de kant s = _S (in plaats van s = 0)?
var _lib_flip := false
## Plek (s) van de klok op het houten paneel naast het bord; NAN = geen paneel.
var _clock_c := NAN


func _init(builder: BuildingBuilder) -> void:
	b = builder
	var f := load("res://assets/fonts/SpecialElite-Regular.ttf")
	if f is Font:
		_font = f


# ================================================================= lokaal

## Bordmuur, tafels in rijen 2 | 4 | 2, bureau rechtsvoor, kast, aankleding per vak.
func classroom(prop: Dictionary, room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var front := String(prop.get("front", room.get("board", "west")))
	var subject := String(prop.get("subject", room.get("subject", ""))).to_lower().replace(" ", "_")
	_begin(room, level, node, elev, front, "Lokaal")
	_rng.seed = hash(String(room.get("id", "lokaal")))

	# 108 heeft geen vak in building.json, maar is het scheikundelokaal met gewone tafels (foto 39)
	# 108 heeft geen vak in building.json, maar is een scheikundelokaal (foto 39); alle
	# scheikundelokalen hebben gewone lichtblauwe tafels met stoelen (foto's 55 tot 58)
	var real_coats := subject == "scheikunde"
	var chem_class := subject == "scheikunde" or (subject == "" and String(room.get("number", "")) == "108")
	if chem_class:
		subject = "scheikunde"
	var lab := subject in ["scheikunde", "practicum"] and not chem_class
	# het Grieks lokaal heeft een whiteboard (foto 79); alleen geschiedenis houdt het krijtbord
	var chalk := subject == "geschiedenis"
	_style_for(subject)
	_seat_rects.clear()
	# "board": "none" = geen bord (practicumlokaal); de tafels staan dan naar de westmuur
	if String(room.get("board", "")) != "none":
		_board(chalk, subject, room)
	_clock()

	_desk_side = _side_of(String(room.get("desk", "")))
	_cabinet_wall = _wall_of(String(room.get("cabinet", "")))

	# --- tafels: vier rijen, per rij 2 | gangpad | 4 | gangpad | 2 ("middle" en "sides" passen dat aan)
	var side_n := clampi(int(room.get("sides", 2)), 0, 3)
	var mid_n := clampi(int(room.get("middle", 4)), 1, 6)
	var groups := [side_n, mid_n, side_n] if side_n > 0 else [mid_n]
	var margin := 0.3
	var aisle := 0.62
	var n_seats := 0
	for gsz in groups:
		n_seats += gsz
	var n_aisles := float(groups.size() - 1)
	var dw := clampf((_S - 2.0 * margin - n_aisles * aisle) / float(n_seats), 0.45, 0.72)
	if _S - n_seats * dw - n_aisles * aisle < 0.2 and groups.size() == 3 and groups[1] > 3:
		groups = [1, 3, 1]
		n_seats = 5
		dw = clampf((_S - 2.0 * margin - 2.0 * aisle) / 5.0, 0.45, 0.72)
	var seats := n_seats
	var total := seats * dw + n_aisles * aisle
	var s_start := (_S - total) * 0.5
	var first := 2.45 if not lab else 2.55
	var pitch := 1.2 if not lab else 1.35
	var rows := 4
	while rows > 1 and first + (rows - 1) * pitch + 0.8 > _D - 0.15:
		pitch = maxf(0.98, (_D - 0.95 - first) / float(rows - 1))
		if first + (rows - 1) * pitch + 0.8 > _D - 0.15:
			rows -= 1
	var seat_pos: Array = []   # [a, s] per plek, s = midden van het tafeltje
	var group_spans: Array = []   # [s0, s1] per groep
	var s := s_start
	for gsz in groups:
		group_spans.append([s, s + gsz * dw])
		for k in gsz:
			for r in rows:
				seat_pos.append([first + r * pitch, s + (k + 0.5) * dw])
		s += gsz * dw + aisle
	var last_back := first + (rows - 1) * pitch + 0.75
	# tafeltjes die voor een deur zouden staan vervallen, zodat je het lokaal in kunt
	seat_pos = seat_pos.filter(func(sp: Array) -> bool: return _clear(Rect2(float(sp[0]) - 0.3, float(sp[1]) - dw * 0.5, 1.0, dw)))

	if subject == "practicum":
		_betalab_benches(last_back)
	elif lab:
		_lab_benches(rows, first, pitch, group_spans, dw)
	elif subject == "tekenen":
		_art_tables(last_back)
	elif subject == "drama":
		pass   # lege vloer; stoelen langs de wand in _drama_room
	elif subject == "muziek":
		_music_groups()
	else:
		_desks(seat_pos, dw)
		SeatSet.add_desks(_node, _xf, seat_pos)
		for sp in seat_pos:
			_seat_rects.append(Rect2(float(sp[0]) - 0.3, float(sp[1]) - dw * 0.5, 0.95, dw))
	if subject == "schaken":
		_chess_sets(seat_pos, dw)
	if chem_class:
		_tube_racks(seat_pos)

	# --- bureau van de docent: rechtsvoor, een meter van het bord
	if subject == "natuurkunde":
		_demo_table(true)
	elif subject == "practicum":
		pass   # in het betalab staat de docent aan een gewone practicumtafel
	elif lab or chem_class:
		_demo_table(false)
	else:
		if String(room.get("number", "")) == "008":
			_podium_desk(subject)
		else:
			_teacher_desk(subject)
	if subject in ["klassieke_talen", "frans", "muziek"]:
		_floor_tape()
	_blinds()

	# --- kast tegen een muur
	_cabinet(last_back)

	# --- aankleding per vak
	match subject:
		"nederlands", "frans", "engels", "duits":
			_language_room(subject, last_back)
		"klassieke_talen":
			_classics_room(last_back)
		"natuurkunde":
			_physics_room()
		"scheikunde":
			if chem_class:
				_chem_class_room(last_back, real_coats)
			else:
				_chemistry_room(last_back)
		"practicum":
			_betalab(last_back)
		"tekenen":
			_art_room(last_back)
		"muziek":
			_music_room(last_back)
		"drama":
			_drama_room()
		"aardrijkskunde":
			_geography_room()
		"geschiedenis":
			_history_room()
		"economie":
			_economics_room()
		"filosofie":
			_philosophy_room()
		_:
			_poster_somewhere(Color("#e9e2c8"), "Schoolregels", "Telefoons in je tas.\nNiet rennen in de gang.\nNablijven is nablijven.")
	_end()


## "left"/"right" blijven zo; een windrichting ("north" enz.) wordt de kant die daar ligt,
## gezien met je rug naar het bord. Werkt pas na _begin (assenstelsel bekend).
func _side_of(v: String) -> String:
	if v in ["left", "right", ""]:
		return v
	var dirs := {"north": Vector3(0, 0, -1), "south": Vector3(0, 0, 1), "east": Vector3(1, 0, 0), "west": Vector3(-1, 0, 0)}
	if not dirs.has(v):
		return ""
	return "right" if _xf.basis.z.dot(dirs[v]) > 0.0 else "left"


## Windrichting of "left"/"right"/"front"/"back" naar een muur van het lokaal, gezien met je
## rug naar het bord.
func _wall_of(v: String) -> String:
	if v in ["left", "right", "front", "back", ""]:
		return v
	var dirs := {"north": Vector3(0, 0, -1), "south": Vector3(0, 0, 1), "east": Vector3(1, 0, 0), "west": Vector3(-1, 0, 0)}
	if not dirs.has(v):
		return ""
	var d: Vector3 = dirs[v]
	var a := _xf.basis.x.dot(d)
	var sdot := _xf.basis.z.dot(d)
	if absf(a) >= absf(sdot):
		return "back" if a > 0.0 else "front"
	return "right" if sdot > 0.0 else "left"


## Gezamenlijk begin: assenstelsel, openingen, lichaam voor botsingen.
func _begin(room: Dictionary, level: Dictionary, node: Node3D, elev: float, front: String, body_name: String, clear_depth := 1.3) -> void:
	var rc: Array = room.get("rect")
	var t := b.wall_t
	var x0 := float(rc[0]) + t
	var z0 := float(rc[1]) + t
	var w := float(rc[2]) - 2.0 * t
	var d := float(rc[3]) - 2.0 * t
	_H = float(room.get("height", level.get("height", 3.6)))
	_elev = elev
	_room_id = String(room.get("id", ""))
	FurnishMaterials.add_to(b)
	_clock_c = NAN
	# geen bord ("none") of een onbekende kant: dan is de voorkant het westen
	if front not in ["north", "south", "east", "west"]:
		front = "west"
	_node = node
	match front:
		"east":
			_xf = Transform3D(Basis(Vector3(-1, 0, 0), Vector3.UP, Vector3(0, 0, -1)), Vector3(x0 + w, 0, z0 + d))
		"north":
			_xf = Transform3D(Basis(Vector3(0, 0, 1), Vector3.UP, Vector3(-1, 0, 0)), Vector3(x0 + w, 0, z0))
		"south":
			_xf = Transform3D(Basis(Vector3(0, 0, -1), Vector3.UP, Vector3(1, 0, 0)), Vector3(x0, 0, z0 + d))
		_:
			_xf = Transform3D(Basis(Vector3(1, 0, 0), Vector3.UP, Vector3(0, 0, 1)), Vector3(x0, 0, z0))
	_D = w if front in ["west", "east"] else d
	_S = d if front in ["west", "east"] else w
	_collect_open(level, clear_depth)
	b._parts = {}
	_body = StaticBody3D.new()
	_body.name = body_name
	node.add_child(_body)
	_books_xf.clear()
	_books_col = PackedColorArray()
	_used = {}


func _end() -> void:
	b._commit_parts(_node, _elev)
	_commit_books()


## Openingen op de vier muren, in lokale coördinaten.
func _collect_open(level: Dictionary, clear_depth := 1.3) -> void:
	_open = []
	_keep_clear = []
	var inv := _xf.affine_inverse()
	var t := b.wall_t
	for o in b._collect_openings(level):
		var lp := inv * Vector3(o.x, 0, o.z)
		var ax := Vector3(1, 0, 0) if o.axis == "x" else Vector3(0, 0, 1)
		var la := _xf.basis.inverse() * ax
		var wall := ""
		var c := 0.0
		if absf(la.z) > 0.5:
			c = lp.z
			if c < -0.3 or c > _S + 0.3:
				continue
			if absf(lp.x + t) < t + 0.1:
				wall = "front"
			elif absf(lp.x - _D - t) < t + 0.1:
				wall = "back"
		else:
			c = lp.x
			if c < -0.3 or c > _D + 0.3:
				continue
			if absf(lp.z + t) < t + 0.1:
				wall = "left"
			elif absf(lp.z - _S - t) < t + 0.1:
				wall = "right"
		if wall == "":
			continue
		var half := float(o.width) * 0.5
		_open.append({"wall": wall, "c": c, "half": half, "y0": float(o.y0), "y1": float(o.y1), "kind": String(o.kind)})
		if o.kind == "door":
			# loopruimte voor de deur vrijhouden
			match wall:
				"front":
					_keep_clear.append(Rect2(0.0, c - half - 0.3, clear_depth, 2.0 * half + 0.6))
				"back":
					_keep_clear.append(Rect2(_D - clear_depth, c - half - 0.3, clear_depth, 2.0 * half + 0.6))
				"left":
					_keep_clear.append(Rect2(c - half - 0.3, 0.0, 2.0 * half + 0.6, clear_depth))
				"right":
					_keep_clear.append(Rect2(c - half - 0.3, _S - clear_depth, 2.0 * half + 0.6, clear_depth))

	# trappen die in deze ruimte beginnen (zoals de trap langs de aulamuur): niets eronder of erop
	for st in b.data.get("stairs", []):
		if String(st.get("level", "")) != String(level.get("id", "")) or String(st.get("type", "")) == "spiral":
			continue
		var rc: Array = st.get("rect", [0, 0, 0, 0])
		var lo := Vector2(INF, INF)
		var hi := Vector2(-INF, -INF)
		for corner: Vector3 in [Vector3(rc[0], 0, rc[1]), Vector3(float(rc[0]) + float(rc[2]), 0, rc[1]), Vector3(rc[0], 0, float(rc[1]) + float(rc[3])), Vector3(float(rc[0]) + float(rc[2]), 0, float(rc[1]) + float(rc[3]))]:
			var lp := inv * corner
			lo = Vector2(minf(lo.x, lp.x), minf(lo.y, lp.z))
			hi = Vector2(maxf(hi.x, lp.x), maxf(hi.y, lp.z))
		if hi.x < -0.5 or lo.x > _D + 0.5 or hi.y < -0.5 or lo.y > _S + 0.5:
			continue
		_keep_clear.append(Rect2(lo - Vector2(0.4, 0.4), hi - lo + Vector2(0.8, 0.8)))
		# loopruimte rond de voet van de trap: daar stap je op of af, ook opzij (de trap langs
		# de kantinemuur begint tegen een muur, je stapt er aan de zijkant af)
		var foot := _stair_foot(st)
		if foot != Rect2():
			var flo := Vector2(INF, INF)
			var fhi := Vector2(-INF, -INF)
			for corner: Vector2 in [foot.position, foot.position + Vector2(foot.size.x, 0), foot.position + Vector2(0, foot.size.y), foot.end]:
				var lp := inv * Vector3(corner.x, 0, corner.y)
				flo = Vector2(minf(flo.x, lp.x), minf(flo.y, lp.z))
				fhi = Vector2(maxf(fhi.x, lp.x), maxf(fhi.y, lp.z))
			_keep_clear.append(Rect2(flo - Vector2(1.4, 1.4), fhi - flo + Vector2(2.8, 2.8)))


## Het onderste stuk van een rechte trap (de eerste 1,2 m vanaf de opstapkant), in wereld-x/z.
static func _stair_foot(st: Dictionary) -> Rect2:
	if String(st.get("type", "")) != "straight":
		return Rect2()
	var rc: Array = st.get("rect", [0, 0, 0, 0])
	var x0 := float(rc[0])
	var z0 := float(rc[1])
	var w := float(rc[2])
	var d := float(rc[3])
	var foot := 1.2
	match String(st.get("start", "west" if w >= d else "north")):
		"west":
			return Rect2(x0, z0, foot, d)
		"east":
			return Rect2(x0 + w - foot, z0, foot, d)
		"north":
			return Rect2(x0, z0, w, foot)
		_:
			return Rect2(x0, z0 + d - foot, w, foot)


## Windrichting van een muur van de huidige ruimte ("front", "back", "left", "right").
func _wall_compass(wall: String) -> String:
	var n := {"front": Vector3(1, 0, 0), "back": Vector3(-1, 0, 0), "left": Vector3(0, 0, 1)}.get(wall, Vector3(0, 0, -1)) as Vector3
	var out := -(_xf.basis * n)
	if absf(out.x) > 0.5:
		return "east" if out.x > 0.0 else "west"
	return "south" if out.z > 0.0 else "north"

## Is dit stuk muur vrij van deuren en ramen?
func _free(wall: String, c0: float, c1: float, y0: float, y1: float, pad := 0.12) -> bool:
	var length := _S if wall in ["front", "back"] else _D
	if c0 < -0.01 or c1 > length + 0.01:
		return false
	for o in _open:
		if o.wall != wall:
			continue
		if c1 > o.c - o.half - pad and c0 < o.c + o.half + pad and y1 > o.y0 - 0.05 and y0 < o.y1 + 0.05:
			return false
	return true


## Ligt een rechthoek (a, s, breedte langs a, breedte langs s) vrij van de loopruimte bij deuren?
func _clear(r: Rect2) -> bool:
	for k in _keep_clear:
		if (k as Rect2).intersects(r):
			return false
	return true


## Zoekt een vrije plek op een muur, zo dicht mogelijk bij "prefer".
func _spot(wall: String, width: float, y0: float, y1: float, prefer: float, lo := 0.0, hi := -1.0) -> float:
	var length := _S if wall in ["front", "back"] else _D
	if hi < 0.0:
		hi = length
	for k in 60:
		var off := floorf((k + 1) * 0.5) * 0.2 * (1.0 if k % 2 == 0 else -1.0)
		var c := prefer + off
		if c - width * 0.5 < lo or c + width * 0.5 > hi:
			continue
		if _free(wall, c - width * 0.5, c + width * 0.5, y0, y1):
			return c
	return NAN


## Assenstelsel op een muurvlak: x naar rechts (gezien vanuit de kamer), y omhoog,
## z de kamer in. c = plek langs de muur, y = hoogte, off = afstand van het muurvlak.
func _wall_xf(wall: String, c: float, y: float, off := 0.0) -> Transform3D:
	var pos := Vector3.ZERO
	var n := Vector3.ZERO
	match wall:
		"front":
			pos = Vector3(off, y, c)
			n = Vector3(1, 0, 0)
		"back":
			pos = Vector3(_D - off, y, c)
			n = Vector3(-1, 0, 0)
		"left":
			pos = Vector3(c, y, off)
			n = Vector3(0, 0, 1)
		_:
			pos = Vector3(c, y, _S - off)
			n = Vector3(0, 0, -1)
	var nw := _xf.basis * n
	return Transform3D(Basis(Vector3.UP.cross(nw), Vector3.UP, nw), _xf * pos)


## Doos in lokale coördinaten (a, y, s).
func _rb(mat: String, body: StaticBody3D, a0: float, a1: float, y0: float, y1: float, s0: float, s1: float) -> void:
	var size := Vector3(absf(a1 - a0), absf(y1 - y0), absf(s1 - s0))
	if size.x < 0.003 or size.y < 0.003 or size.z < 0.003:
		return
	b._box(mat, body, _xf * Vector3((a0 + a1) * 0.5, (y0 + y1) * 0.5, (s0 + s1) * 0.5), size, _xf.basis)


## Doos in een willekeurig assenstelsel (bijvoorbeeld van een muur), midden c, maat size.
func _xb(mat: String, body: StaticBody3D, xf: Transform3D, c: Vector3, size: Vector3) -> void:
	b._box(mat, body, xf * c, size, xf.basis)


func _col_box(xf: Transform3D, c: Vector3, size: Vector3) -> void:
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	cs.shape = shape
	cs.transform = xf * Transform3D(Basis(), c)
	_body.add_child(cs)


## Eenpersoonstafeltjes met stoel, als MultiMesh.
func _desks(seat_pos: Array, dw: float) -> void:
	var mesh := _desk_chair_mesh(dw)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	mm.instance_count = seat_pos.size()
	var face := _xf.basis * Basis(Vector3.UP, PI * 0.5)
	for i in seat_pos.size():
		var a: float = seat_pos[i][0]
		var s: float = seat_pos[i][1]
		var jitter := Basis(Vector3.UP, _rng.randf_range(-0.03, 0.03))
		var xf := Transform3D(face * jitter, _xf * Vector3(a + _rng.randf_range(-0.03, 0.03), 0, s))
		mm.set_instance_transform(i, xf)
		_col_box(xf, Vector3(0, 0.38, 0), Vector3(dw - 0.02, 0.76, 0.5))
		_col_box(xf, Vector3(0, 0.43, 0.46), Vector3(0.42, 0.86, 0.4))
	var mmi := MultiMeshInstance3D.new()
	mmi.name = "Tafeltjes"
	mmi.multimesh = mm
	_node.add_child(mmi)


## Tafeltje (blad met donkere rand op een buisframe, zie _style_for) met een stoel erachter:
## houten zitting en rugleuning op een stalen frame (foto's 28, 39, 77). Kijkt met -z naar het bord.
func _desk_chair_mesh(dw: float) -> ArrayMesh:
	var key := "desk%.2f@%.2f%s%s%s" % [dw, _elev, _desk_top, _desk_frame, _chair_seat]
	if _mesh_cache.has(key):
		return _mesh_cache[key]
	var top := SurfaceTool.new()
	top.begin(Mesh.PRIMITIVE_TRIANGLES)
	var frame := SurfaceTool.new()
	frame.begin(Mesh.PRIMITIVE_TRIANGLES)
	var wood := SurfaceTool.new()
	wood.begin(Mesh.PRIMITIVE_TRIANGLES)
	var edge := SurfaceTool.new()
	edge.begin(Mesh.PRIMITIVE_TRIANGLES)
	var hx := dw * 0.5 - 0.04
	b._append_box(top, Vector3(0, 0.745, 0), Vector3(dw - 0.02, 0.022, 0.5))
	b._append_box(edge, Vector3(0, 0.729, 0), Vector3(dw - 0.016, 0.012, 0.504))
	for x: float in [-hx, hx]:
		for z: float in [-0.2, 0.2]:
			b._append_box(frame, Vector3(x, 0.365, z), Vector3(0.03, 0.73, 0.03))
			b._append_box(edge, Vector3(x, 0.006, z), Vector3(0.034, 0.012, 0.034))
		b._append_box(frame, Vector3(x, 0.7, 0), Vector3(0.026, 0.035, 0.44))
	b._append_box(frame, Vector3(0, 0.7, -0.2), Vector3(dw - 0.08, 0.035, 0.024))
	b._append_box(frame, Vector3(0, 0.7, 0.2), Vector3(dw - 0.08, 0.035, 0.024))
	b._append_box(frame, Vector3(0, 0.6, -0.04), Vector3(dw - 0.1, 0.012, 0.32))
	# stoel: gebogen houten zitting en rugleuning op een stalen buisframe
	var cz := 0.46
	b._append_box(wood, Vector3(0, 0.455, cz - 0.02), Vector3(0.41, 0.018, 0.36), Basis(Vector3.RIGHT, 0.05))
	b._append_box(wood, Vector3(0, 0.44, cz - 0.2), Vector3(0.41, 0.03, 0.03), Basis(Vector3.RIGHT, -0.5))
	b._append_box(wood, Vector3(0, 0.77, cz + 0.2), Vector3(0.39, 0.2, 0.016), Basis(Vector3.RIGHT, -0.12))
	for x: float in [-0.18, 0.18]:
		b._append_box(frame, Vector3(x, 0.22, cz - 0.15), Vector3(0.022, 0.44, 0.022), Basis(Vector3.RIGHT, 0.05))
		b._append_box(frame, Vector3(x, 0.42, cz + 0.18), Vector3(0.022, 0.84, 0.022), Basis(Vector3.RIGHT, -0.06))
		b._append_box(frame, Vector3(x, 0.43, cz + 0.01), Vector3(0.02, 0.02, 0.36))
	b._append_box(frame, Vector3(0, 0.43, cz - 0.16), Vector3(0.36, 0.02, 0.02))
	var mesh := ArrayMesh.new()
	top.commit(mesh)
	mesh.surface_set_material(0, b._material(_desk_top, _elev))
	frame.commit(mesh)
	mesh.surface_set_material(1, b._material(_desk_frame, _elev))
	wood.commit(mesh)
	mesh.surface_set_material(2, b._material(_chair_seat, _elev))
	edge.commit(mesh)
	mesh.surface_set_material(3, b._material("tafel_rand", _elev))
	_mesh_cache[key] = mesh
	return mesh


## Bord: whiteboard (of krijtbord) met aluminium lijst en goot, digibord in het midden.
func _board(chalk: bool, subject: String, room: Dictionary) -> void:
	var width := minf(4.2, _S - 1.6)
	var c := _S * 0.5
	var xf := _wall_xf("front", c, 0.0)
	_board_wall(xf, width, chalk)
	# digibord (groot scherm) in het midden
	_xb("digibord", null, xf, Vector3(0, 1.55, 0.06), Vector3(1.85, 1.12, 0.04))
	_xb("scherm_rand", null, xf, Vector3(0, 1.55, 0.04), Vector3(1.95, 1.2, 0.02))
	# schaaklokaal: op het digibord loopt de partij van de docent mee
	if subject == "schaken":
		var cd := ChessDisplay.new()
		cd.transform = xf * Transform3D(Basis(), Vector3(0, 1.55, 0.085))
		_node.add_child(cd)
	# klassieke talen 103 (Grieks) en 104 (Latijn): digibord om zelf te benoemen
	elif AnnotateBoard.text_for(room) != "":
		var ab := AnnotateBoard.new()
		ab.text_id = AnnotateBoard.text_for(room)
		ab.transform = xf * Transform3D(Basis(), Vector3(0, 1.55, 0.083))
		_node.add_child(ab)
	# tekst op de linkervleugel van het bord
	var wing := width * 0.5 - 1.0
	if wing > 0.35:
		var lbl := _label(_board_text(subject, room), 34, 0.0022, Color("#f1efe6") if chalk else Color("#20325f"), wing - 0.08)
		lbl.vertical_alignment = VERTICAL_ALIGNMENT_TOP
		lbl.transform = xf * Transform3D(Basis(), Vector3(-width * 0.5 + wing * 0.5, 2.0, 0.035))
		_node.add_child(lbl)


func _board_text(subject: String, room: Dictionary) -> String:
	# 103 is het Grieks lokaal, 104 houdt Latijn
	if String(room.get("number", "")) == "103":
		return "Σήμερον:
Xenophon,
Anabasis 1.1"
	if hash(String(room.get("id", ""))) % 9 == 4:
		return "Wie nablijft,\nblijft."
	var t := {
		"nederlands": "Huiswerk:\nhfst. 4\nlezen", "frans": "Devoirs:\np. 52\nex. 3",
		"engels": "Homework:\nunit 6\nex. 2-5", "duits": "Hausaufgaben:\nSeite 31",
		"klassieke_talen": "Hodie:\nCaesar\nDBG I, 1", "natuurkunde": "F = m · a\nW = F · s",
		"scheikunde": "2 H2 + O2\n-> 2 H2O", "aardrijkskunde": "Toets:\nklimaat-\nzones",
		"geschiedenis": "1568\n1648\n1795", "economie": "Q = vraag\nP = prijs",
		"filosofie": "Wat is\nwaarheid?", "schaken": "Schaakclub:\ndinsdag\n8e uur",
	}
	return String(t.get(subject, "Niet vergeten:\nnablijven 8e uur"))


## Klok op het houten paneel rechts naast het bord (foto 28), anders boven het bord. Hij staat stil.
func _clock() -> void:
	var y := minf(_H - 0.5, 2.55)
	var c := _S * 0.5 + minf(2.4, _S * 0.3)
	var off := 0.04
	if not is_nan(_clock_c):
		y = 1.95
		c = _clock_c
		off = 0.065
	var xf := _wall_xf("front", c, y, off)
	var rim := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.17
	cm.bottom_radius = 0.17
	cm.height = 0.05
	rim.mesh = cm
	rim.material_override = _color_mat(Color("#1d1d1f"))
	rim.transform = xf * Transform3D(Basis(Vector3.RIGHT, PI * 0.5), Vector3.ZERO)
	_node.add_child(rim)
	var face := MeshInstance3D.new()
	var fm := CylinderMesh.new()
	fm.top_radius = 0.15
	fm.bottom_radius = 0.15
	fm.height = 0.052
	face.mesh = fm
	face.material_override = _color_mat(Color("#f2f1ec"))
	face.transform = rim.transform
	_node.add_child(face)
	for hand in [[0.1, 0.012, -0.9], [0.13, 0.008, 2.3]]:
		var h := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(float(hand[1]), float(hand[0]), 0.004)
		h.mesh = bm
		h.material_override = _color_mat(Color("#111111"))
		var rot := Basis(Vector3(0, 0, 1), float(hand[2]))
		h.transform = xf * Transform3D(rot, Vector3(0, 0, 0.03) + rot * Vector3(0, float(hand[0]) * 0.4, 0))
		_node.add_child(h)


## Bureau van de docent: rechtsvoor, een meter van het bord, stoel erachter, scherm erop.
func _teacher_desk(subject: String) -> void:
	var a0 := 1.0
	var a1 := 1.75
	var span := _front_span(a0, a1, 1.5)
	var s0: float = span[0]
	var s1: float = span[1]
	_rb("bureau_blad", _body, a0, a1, 0.72, 0.76, s0, s1)
	_rb("bureau_onder", _body, a0 + 0.05, a1 - 0.05, 0.0, 0.72, s1 - 0.45, s1 - 0.02)
	_rb("bureau_onder", null, a1 - 0.07, a1 - 0.04, 0.15, 0.72, s0 + 0.03, s1 - 0.45)
	_rb("bureau_onder", _body, a0 + 0.05, a1 - 0.05, 0.0, 0.72, s0 + 0.02, s0 + 0.05)
	for k in 3:
		_rb("bord_lijst", null, a0 + 0.03, a0 + 0.05, 0.6 - k * 0.2, 0.62 - k * 0.2, s1 - 0.3, s1 - 0.15)
	# scherm, toetsenbord, stapel schriften (in het schaaklokaal: een open laptop)
	var sm := s0 + 0.55
	if subject == "schaken":
		_rb("laptop", null, a0 + 0.05, a0 + 0.35, 0.76, 0.78, sm - 0.17, sm + 0.17)
		var lid := _xf * Vector3(a0 + 0.36, 0.9, sm)
		var lid_basis := _xf.basis * Basis(Vector3(0, 0, 1), 0.25)
		b._box("laptop", null, lid, Vector3(0.015, 0.24, 0.34), lid_basis)
		var screen := MeshInstance3D.new()
		var qm := QuadMesh.new()
		qm.size = Vector2(0.3, 0.2)
		screen.mesh = qm
		var sm_mat := StandardMaterial3D.new()
		sm_mat.albedo_texture = _checker_tex()
		sm_mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
		sm_mat.emission_enabled = true
		sm_mat.emission_texture = _checker_tex()
		sm_mat.emission_energy_multiplier = 0.8
		screen.material_override = sm_mat
		screen.transform = Transform3D(lid_basis * Basis(Vector3.UP, -PI * 0.5), lid + _xf.basis * Vector3(-0.012, 0, 0))
		_node.add_child(screen)
	else:
		_rb("digibord", null, a0 + 0.12, a0 + 0.15, 0.82, 1.15, sm - 0.27, sm + 0.27)
		_rb("bord_lijst", null, a0 + 0.1, a0 + 0.2, 0.76, 0.78, sm - 0.1, sm + 0.1)
		_rb("bord_lijst", null, a0 + 0.14, a0 + 0.16, 0.76, 0.85, sm - 0.02, sm + 0.02)
		_rb("digibord", null, a0 + 0.35, a0 + 0.5, 0.76, 0.78, sm - 0.22, sm + 0.22)
	for k in 5:
		_rb("schrift_%d" % (k % 3), null, a0 + 0.3 - k * 0.004, a0 + 0.52, 0.76 + k * 0.012, 0.771 + k * 0.012, s1 - 0.5, s1 - 0.28)
	# bureaustoel tussen bureau en bord
	var cs := sm
	var ca := a0 - 0.45
	_rb("bureaustoel", _body, ca - 0.24, ca + 0.24, 0.42, 0.5, cs - 0.24, cs + 0.24)
	_rb("bureaustoel", null, ca - 0.3, ca - 0.24, 0.55, 1.05, cs - 0.23, cs + 0.23)
	_rb("radiator", null, ca - 0.025, ca + 0.025, 0.08, 0.42, cs - 0.025, cs + 0.025)
	_rb("radiator", null, ca - 0.28, ca + 0.28, 0.05, 0.08, cs - 0.025, cs + 0.025)
	_rb("radiator", null, ca - 0.025, ca + 0.025, 0.05, 0.08, cs - 0.28, cs + 0.28)
	# plek waar een docent kan zitten, kijkend naar het bureau (de klas in)
	var face_dir := _xf.basis * Vector3(1, 0, 0)
	b.teacher_seats[_room_id] = Transform3D(Basis(Vector3.UP, atan2(-face_dir.x, -face_dir.z)), _xf * Vector3(ca + 0.05, 0.0, cs) + Vector3.UP * _elev)
	_keep_clear.append(Rect2(ca - 0.35, s0 - 0.1, a1 - ca + 0.45, s1 - s0 + 0.2))
	if subject == "aardrijkskunde":
		_globe(_xf * Vector3(a0 + 0.35, 0.76, s1 - 0.2))


## Kast tegen een muur. Het is een kast waar je in kunt kruipen.
func _cabinet(last_back: float) -> void:
	var tries: Array = []
	# gevraagde muur eerst
	match _cabinet_wall:
		"back":
			for f: float in [0.5, 0.25, 0.75]:
				tries.append(["back", _S * f, 0.0])
		"front":
			for f: float in [0.25, 0.75]:
				tries.append(["front", _S * f, 0.0])
		"left", "right":
			for c: float in [_D - 0.6, _D * 0.5, 1.2]:
				tries.append([_cabinet_wall, c, 0.0])
	# linksvoor tegen de zijmuur, achterin tegen de achtermuur, rechtsachter
	tries.append(["left", 1.2, 0.0])
	tries.append(["front", 0.5, 0.0])
	if _D - last_back > 0.62:
		tries.append(["back", 0.6, 0.0])
		tries.append(["back", _S - 0.6, 0.0])
	tries.append(["left", _D - 0.6, 0.0])
	tries.append(["right", _D - 0.6, 0.0])
	for t in tries:
		var wall: String = t[0]
		var c: float = t[1]
		if not _free(wall, c - 0.4, c + 0.4, 0.0, 2.0):
			continue
		var footprint := Rect2()
		match wall:
			"front":
				footprint = Rect2(0.0, c - 0.35, 0.55, 0.7)
			"left":
				footprint = Rect2(c - 0.35, 0.0, 0.7, 0.55)
			"right":
				footprint = Rect2(c - 0.35, _S - 0.55, 0.7, 0.55)
			"back":
				footprint = Rect2(_D - 0.55, c - 0.35, 0.55, 0.7)
		if not _clear(footprint):
			continue
		if wall in ["left", "right"] and c > 2.0 and c < last_back + 0.1 and wall != _cabinet_wall:
			continue
		var xf := _wall_xf(wall, c, 0.0, 0.29)
		var hide := HideSpot.new()
		# de deur van de kast (lokaal -z) kijkt de kamer in
		var n: Vector3 = xf.basis.z
		hide.yaw = atan2(-n.x, -n.z)
		_node.add_child(hide)
		hide.position = xf.origin
		b.hides.append(hide)
		# de kast en de plek ervoor blijven vrij van latere aankleding
		_keep_clear.append(footprint.grow(0.15))
		_keep_clear.append(_footprint(wall, c, 0.8, 1.3))
		return


# ----------------------------------------------------------------- vakken

func _language_room(subject: String, last_back: float) -> void:
	var data := {
		"nederlands": ["Werkwoordspelling", "'t kofschip: ik werkte, ik leefde\nik word, jij wordt, wordt jij?\nik vind, hij vindt", "Spreekwoorden", "Wie niet waagt, wie niet wint.\nOost west, thuis best.\nHoge bomen vangen veel wind."],
		"frans": ["Les verbes", "être: je suis, tu es, il est\navoir: j'ai, tu as, il a\naller: je vais, tu vas, il va", "Vocabulaire", "l'école  la porte  le couloir\nla nuit  le silence  la peur"],
		"engels": ["Irregular verbs", "be  was  been\ngo  went  gone\nsee  saw  seen\nhide  hid  hidden", "Useful phrases", "Could you repeat that, please?\nMay I leave the room?\nDon't look back."],
		"duits": ["Der, die, das", "der Mann, die Frau, das Kind\nich bin, du bist, er ist\nwir sind, ihr seid, sie sind", "Wortschatz", "die Schule  der Flur\ndie Treppe  das Licht\nleise sein"],
	}
	var p: Array = data[subject]
	_poster_somewhere(Color("#fbf4dd"), p[0], p[1])
	_poster_somewhere(Color("#e6eef6"), p[2], p[3])
	_flag_somewhere(subject)
	_bookcase_back(last_back)


func _classics_room(last_back: float) -> void:
	# grote oude wandkaarten hoog aan de muur, collages met foto's eronder (foto's 76 en 77)
	_high_map("IMPERIVM ROMANVM", 2.2, 1.2)
	_high_map("ΕΛΛΑΣ", 1.8, 1.1)
	for k in 3:
		_collage_somewhere()
	_poster_somewhere(Color("#efe6cf"), "CARPE DIEM", "Horatius, Carmina I, 11\nSPQR\nalea iacta est")
	_poster_somewhere(Color("#e3e9ef"), "ΓΝΩΘΙ ΣΕΑΥΤΟΝ", "ken uzelf\nΜΗΔΕΝ ΑΓΑΝ\nniets te veel")
	# borstbeelden op sokkels in de hoeken achterin
	for c: float in [0.45, _S - 0.45]:
		var a := _D - 0.45
		if not _clear(Rect2(a - 0.25, c - 0.25, 0.5, 0.5)) or a < last_back + 0.1:
			a = 0.55
			if not _clear(Rect2(a - 0.25, c - 0.25, 0.5, 0.5)):
				continue
			if c > _S * 0.5:
				continue
		_rb("sokkel", _body, a - 0.2, a + 0.2, 0.0, 1.1, c - 0.2, c + 0.2)
		_rb("sokkel_steen", null, a - 0.24, a + 0.24, 1.1, 1.15, c - 0.24, c + 0.24)
		_bust(_xf * Vector3(a, 1.15, c), _xf.basis * Basis(Vector3.UP, PI * 0.5 if a > _D * 0.5 else -PI * 0.5))
	_bookcase_back(last_back)


func _physics_room() -> void:
	_poster_somewhere(Color("#f3f3ee"), "Formules", "F = m · a\nU = I · R\nE = m · c²\nP = U · I")
	_poster_somewhere(Color("#fff6d6"), "Eenheden", "kracht  newton (N)\nenergie  joule (J)\nspanning  volt (V)")
	# Van de Graaff-generator linksvoor
	var a := 1.1
	var c := 0.6
	if _clear(Rect2(a - 0.3, c - 0.3, 0.6, 0.6)):
		_rb("bord_lijst", _body, a - 0.18, a + 0.18, 0.0, 0.06, c - 0.18, c + 0.18)
		_rb("kunststof_rood", null, a - 0.05, a + 0.05, 0.06, 0.95, c - 0.05, c + 0.05)
		var sp := MeshInstance3D.new()
		var sm := SphereMesh.new()
		sm.radius = 0.2
		sm.height = 0.4
		sp.mesh = sm
		sp.material_override = _metal_mat()
		sp.position = _xf * Vector3(a, 1.1, c)
		_node.add_child(sp)


func _chemistry_room(last_back: float) -> void:
	_periodic_somewhere()
	_poster_somewhere(Color("#fff2c4"), "Veiligheid", "Labjas aan.\nBril op.\nHaren vast.\nNooit proeven.")
	# zuurkast tegen een zijmuur
	for wall in ["left", "right"]:
		var c := _spot(wall, 1.6, 0.0, 2.45, _D - 1.2, last_back * 0.3, _D)
		if is_nan(c):
			continue
		_fume_hood(wall, c)
		break
	# open rek met bakken en flessen
	var wall2 := "back" if _D - last_back > 0.55 else "left"
	var c2 := _spot(wall2, 1.6, 0.0, 2.0, _S * 0.5 if wall2 == "back" else _D * 0.5)
	if not is_nan(c2):
		_bin_rack(wall2, c2)
	_coats_and_shower()


## Labjassen aan een rek en een nooddouche, bij de deur.
func _coats_and_shower() -> void:
	var door := _first_door()
	var hooks_wall := "back"
	var hooks_c := _S * 0.5
	if not door.is_empty():
		hooks_wall = door.wall
		hooks_c = door.c + (door.half + 0.9) * (1.0 if door.c < (_S if door.wall in ["front", "back"] else _D) * 0.5 else -1.0)
	var hc := _spot(hooks_wall, 1.4, 1.2, 1.9, hooks_c)
	if is_nan(hc):
		hooks_wall = "back"
		hc = _spot("back", 1.4, 1.2, 1.9, _S * 0.5)
	if not is_nan(hc):
		_lab_coats(hooks_wall, hc)
	var shower_c := _spot(hooks_wall, 0.6, 1.5, 2.3, hc + 1.2 if not is_nan(hc) else _S * 0.3)
	if not is_nan(shower_c):
		_safety_shower(hooks_wall, shower_c)


func _geography_room() -> void:
	_map_somewhere(false, "De wereld", 2.2, 1.3)
	_poster_somewhere(Color("#e7f0e3"), "Klimaatzones", "A  tropisch\nB  droog\nC  gematigd\nD  landklimaat\nE  poolklimaat")


func _history_room() -> void:
	_timeline()
	_map_somewhere(true, "Republiek der Zeven Verenigde Provinciën", 1.6, 1.2)
	_poster_somewhere(Color("#efe4c8"), "Tijdvakken", "jagers en boeren\ngrieken en romeinen\nmonniken en ridders\npruiken en revoluties")


func _economics_room() -> void:
	_chart_somewhere("Vraag en aanbod", true)
	_chart_somewhere("BBP Nederland", false)
	_poster_somewhere(Color("#eef1f4"), "Begrippen", "inflatie  rente\nbegroting  belasting\nschaarste  keuzes")


func _philosophy_room() -> void:
	var quotes := [
		["Ik weet dat ik niets weet.", "Socrates"],
		["Ik denk, dus ik ben.", "Descartes"],
		["De mens is de maat van alle dingen.", "Protagoras"],
		["Wat mij niet doodt, maakt mij sterker.", "Nietzsche"],
	]
	for q in quotes:
		_poster_somewhere(Color("#f4f1ea") if q[1] != "Nietzsche" else Color("#2a2a2c"), "", "\"%s\"\n\n%s" % [q[0], q[1]], 1.0, 0.7, Color("#e9e6dd") if q[1] == "Nietzsche" else Color("#222222"))


# ----------------------------------------------------------------- lokaal naar de foto's

## Kleuren van tafels, stoelen en bordwand per vak, naar de foto's: lichte bladen op grijze
## frames (28), wit op rood in het Grieks lokaal (77), grijs bij de talen (68), lichtblauw bij
## scheikunde (39), hout op donker in de oude lokalen (42), lichthout bij muziek (84).
func _style_for(subject: String) -> void:
	_chair_seat = "stoel_beuk"
	_board_panel = "bordwand_blauw"
	_desk_frame = "frame_grijs"
	match subject:
		"klassieke_talen":
			_desk_top = "tafel_wit"
			_desk_frame = "frame_rood"
			_board_panel = "bordwand_geel"
		"scheikunde":
			_desk_top = "tafel_blauw"
		"frans", "nederlands", "duits", "engels":
			_desk_top = "tafel_grijs"
			if subject == "frans":
				_board_panel = "bordwand_geel"
		"muziek":
			_desk_top = "tafel_hout"
			_board_panel = "bordwand_geel"
		"geschiedenis", "filosofie":
			_desk_top = "tafel_hout"
			_desk_frame = "frame_donker"
		_:
			_desk_top = "tafel_licht"


## Bordwand naar de foto's 28, 55 en 79: een gekleurd paneel met links en rechts een whiteboard
## (of krijtbord) en in het midden het digibord, luidsprekers, een rij witte kastjes over de hele
## muur erboven en rechts een houten paneel met de klok en een telefoonhotel.
func _board_wall(xf: Transform3D, width: float, chalk: bool) -> void:
	var pw := width + 0.5
	_xb(_board_panel, null, xf, Vector3(0, 1.575, 0.006), Vector3(pw, 1.45, 0.012))
	_xb("paneel_hout", null, xf, Vector3(0, 0.84, 0.03), Vector3(pw + 0.04, 0.035, 0.06))
	var surface := "krijtbord" if chalk else "whiteboard"
	var inner := 1.04
	var outer := width * 0.5
	if outer - inner > 0.4:
		var bw := outer - inner
		for sgn: float in [-1.0, 1.0]:
			var cx := sgn * (inner + outer) * 0.5
			_xb(surface, null, xf, Vector3(cx, 1.6, 0.02), Vector3(bw, 1.0, 0.02))
			for y: float in [1.1, 2.1]:
				_xb("bord_lijst", null, xf, Vector3(cx, y, 0.025), Vector3(bw + 0.04, 0.025, 0.035))
			for x: float in [cx - bw * 0.5, cx + bw * 0.5]:
				_xb("bord_lijst", null, xf, Vector3(x, 1.6, 0.025), Vector3(0.025, 1.02, 0.035))
			_xb("bord_lijst", null, xf, Vector3(cx, 1.08, 0.06), Vector3(bw * 0.7, 0.02, 0.07))
	# soundbar onder het scherm, luidsprekers in de bovenhoeken van het paneel
	_xb("scherm_rand", null, xf, Vector3(0, 0.935, 0.06), Vector3(0.9, 0.05, 0.07))
	for sgn: float in [-1.0, 1.0]:
		_xb("kastjes_wit" if sgn < 0.0 else "scherm_rand", null, xf, Vector3(sgn * (pw * 0.5 - 0.12), 2.15, 0.1), Vector3(0.15, 0.22, 0.17))
	# houten paneel rechts van het bord (+x is rechts, gezien vanuit de klas)
	var x0 := pw * 0.5 + 0.06
	var x1 := minf(x0 + 0.62, _S * 0.5 - 0.12)
	if x1 - x0 > 0.36 and _free("front", _S * 0.5 - x1, _S * 0.5 - x0, 0.85, 2.3):
		var px := (x0 + x1) * 0.5
		_xb("paneel_hout", null, xf, Vector3(px, 1.575, 0.012), Vector3(x1 - x0, 1.45, 0.024))
		_clock_c = _S * 0.5 - px
		# telefoonhotel: zakjes voor de telefoons die in de les niet mogen
		_xb("scherm_rand", null, xf, Vector3(px, 1.32, 0.03), Vector3(0.34, 0.5, 0.012))
		var phones := ["laptop", "kunststof_rood", "schrift_0", "laptop"]
		for r in 5:
			_xb("frame_donker", null, xf, Vector3(px, 1.12 + r * 0.095, 0.04), Vector3(0.32, 0.012, 0.012))
			for k in 3:
				if _rng.randf() < 0.35:
					_xb(phones[_rng.randi() % phones.size()], null, xf, Vector3(px - 0.1 + k * 0.1, 1.15 + r * 0.095, 0.04), Vector3(0.06, 0.07, 0.008))
	_upper_cabinets()


## Rij witte kastjes over de hele bordmuur, boven het bord (foto's 28, 55, 79), met af en toe
## een poster op de deurtjes en lijstjes erboven als het plafond hoog genoeg is.
func _upper_cabinets() -> void:
	var y0 := 2.38
	var y1 := minf(_H - 0.12, 3.15)
	if y1 - y0 < 0.45:
		return
	var mw := 0.6
	var n := int((_S - 0.1) / mw)
	var start := (_S - n * mw) * 0.5
	var hgt := y1 - y0
	var posters := 0
	for k in n:
		var c := start + (k + 0.5) * mw
		if not _free("front", c - mw * 0.5, c + mw * 0.5, y0 - 0.05, y1):
			continue
		var xf := _wall_xf("front", c, 0.0)
		_xb("kastjes_wit", null, xf, Vector3(0, y0 + hgt * 0.5, 0.19), Vector3(mw, hgt, 0.38))
		_xb("kastjes_voeg", null, xf, Vector3(mw * 0.5 - 0.003, y0 + hgt * 0.5, 0.381), Vector3(0.006, hgt - 0.02, 0.004))
		_xb("kastjes_voeg", null, xf, Vector3(mw * 0.5 - 0.06, y0 + 0.05, 0.385), Vector3(0.08, 0.012, 0.01))
		if k in [1, n - 2] and posters < 2 and hgt > 0.6:
			posters += 1
			var pxf := xf * Transform3D(Basis(), Vector3(0, y0 + hgt * 0.5, 0.384))
			_flat(pxf, Vector2(mw - 0.08, hgt - 0.12), _color_mat(Color("#1f4a3c") if posters == 1 else Color("#2b2f63")), false)
	# lijstjes en posters boven de kastjes
	if _H - y1 > 0.55:
		var colors := [Color("#c9b98f"), Color("#7a8aa0"), Color("#a3574a"), Color("#d8d2c2")]
		for f: float in [0.2, 0.4, 0.62, 0.8]:
			var c := _S * f
			if _rng.randf() < 0.3 or not _free("front", c - 0.25, c + 0.25, y1, _H):
				continue
			var hh := minf(0.45, _H - y1 - 0.15)
			var xf := _wall_xf("front", c, y1 + 0.08 + hh * 0.5, 0.0)
			_xb("frame_donker", null, xf, Vector3(0, 0, 0.01), Vector3(0.36, hh, 0.02))
			_flat(xf * Transform3D(Basis(), Vector3(0, 0, 0.018)), Vector2(0.3, hh - 0.06), _color_mat(colors[_rng.randi() % colors.size()]))


## Lamellen voor de ramen, half neergelaten (foto's 55, 58, 77).
func _blinds() -> void:
	for o in _open:
		if o.kind != "window":
			continue
		var w: float = o.half * 2.0 + 0.08
		var top: float = o.y1
		var drop := (top - float(o.y0)) * _rng.randf_range(0.3, 0.75)
		var xf := _wall_xf(o.wall, o.c, 0.0, 0.0)
		_xb("kastjes_wit", null, xf, Vector3(0, top + 0.03, 0.05), Vector3(w + 0.04, 0.06, 0.06))
		var n := int(drop / 0.045)
		for k in n:
			_xb("lamel", null, xf, Vector3(0, top - 0.03 - k * 0.045, 0.05), Vector3(w, 0.036, 0.008))
		_xb("kastjes_wit", null, xf, Vector3(0, top - drop - 0.01, 0.05), Vector3(w, 0.02, 0.03))


## Reageerbuisrekjes op de tafels in het scheikundelokaal (foto 39).
func _tube_racks(seat_pos: Array) -> void:
	var liquids := ["bak_blauw", "bak_geel", "kunststof_groen", "bak_rood"]
	for i in seat_pos.size():
		if i % 2 == 1 or _rng.randf() < 0.3:
			continue
		var a: float = float(seat_pos[i][0]) - 0.1
		var sc: float = float(seat_pos[i][1]) + _rng.randf_range(-0.12, 0.12)
		_rb("kastjes_wit", null, a - 0.04, a + 0.04, 0.756, 0.77, sc - 0.08, sc + 0.08)
		_rb("kastjes_wit", null, a - 0.04, a + 0.04, 0.84, 0.85, sc - 0.08, sc + 0.08)
		for k in 4:
			var ss := sc - 0.06 + k * 0.04
			_rb("whiteboard", null, a - 0.01, a + 0.01, 0.77, 0.9, ss - 0.008, ss + 0.008)
			_rb(liquids[(i + k) % liquids.size()], null, a - 0.009, a + 0.009, 0.775, 0.82, ss - 0.007, ss + 0.007)


## Scheikundelokaal 108 (foto's 39, 55 tot 58): periodiek systeem, veiligheidsregels,
## ventilatiekoker langs het plafond en een spoelbak tegen de zijmuur.
func _chem_class_room(last_back: float, real_coats := false) -> void:
	_periodic_somewhere(2.4, 1.4)
	_poster_somewhere(Color("#fff2c4"), "Veiligheid", "Labjas aan.\nBril op.\nHaren vast.\nNooit proeven.")
	# zwarte ventilatiekoker evenwijdig aan het bord
	var r := 0.17
	var y := _H - 0.28
	if _H > 3.2:
		var cm := CylinderMesh.new()
		cm.top_radius = r
		cm.bottom_radius = r
		cm.height = _S - 0.6
		cm.radial_segments = 14
		cm.rings = 1
		_prim("luchtkoker", cm, Transform3D(_xf.basis * Basis(Vector3.RIGHT, PI * 0.5), _xf * Vector3(2.3, y, _S * 0.5)))
		for f: float in [0.25, 0.75]:
			_rb("aluminium", null, 2.28, 2.32, y, _H, _S * f - 0.02, _S * f + 0.02)
	# spoelbak op een kastje tegen de zijmuur achterin
	for wall in ["left", "right"]:
		var c := _spot(wall, 1.2, 0.0, 1.0, _D - 1.0, last_back * 0.5, _D)
		if is_nan(c) or not _clear(_footprint(wall, c, 1.2, 0.65)):
			continue
		var xf := _wall_xf(wall, c, 0.0, 0.0)
		_xb("labtafel_kast", _body, xf, Vector3(0, 0.44, 0.3), Vector3(1.2, 0.88, 0.6))
		_xb("labtafel_blad", null, xf, Vector3(0, 0.9, 0.31), Vector3(1.24, 0.04, 0.62))
		_xb("rvs", null, xf, Vector3(0.2, 0.9, 0.33), Vector3(0.4, 0.045, 0.34))
		_faucet(xf * Vector3(0.2, 0.92, 0.1), xf.basis)
		_glassware(xf * Vector3(-0.35, 0.92, 0.3), 2)
		break
	# lange practicumtafel met krukken tegen de achtermuur (foto 56)
	if _D - last_back > 1.5:
		for seg in _runs("back", 0.0, 0.95, 1.3):
			var c0: float = float(seg[0]) + 0.1
			var c1: float = minf(float(seg[1]) - 0.1, c0 + 4.5)
			if c1 - c0 < 1.5:
				continue
			var xf := _wall_xf("back", (c0 + c1) * 0.5, 0.0)
			_xb("labtafel_grijs", null, xf, Vector3(0, 0.9, 0.35), Vector3(c1 - c0, 0.04, 0.7))
			for x: float in [-(c1 - c0) * 0.5 + 0.06, (c1 - c0) * 0.5 - 0.06]:
				_xb("frame_grijs", null, xf, Vector3(x, 0.44, 0.35), Vector3(0.05, 0.88, 0.62))
			_xb("frame_grijs", null, xf, Vector3(0, 0.15, 0.35), Vector3(c1 - c0 - 0.1, 0.04, 0.04))
			_col_box(xf, Vector3(0, 0.46, 0.35), Vector3(c1 - c0, 0.92, 0.7))
			for k in int((c1 - c0) / 0.8):
				var x := -(c1 - c0) * 0.5 + 0.4 + k * 0.8
				if _rng.randf() < 0.5:
					b._box("schrift_2", null, xf * Vector3(x, 0.93, 0.3), Vector3(0.3, 0.004, 0.22), xf.basis)
				_stool(xf * Vector3(x, 0.0, 0.95))
			break
	# 109: labjassen om aan te trekken en de nooddouche
	if real_coats:
		_coats_and_shower()
		return
	# rolrek met witte labjassen langs de muur bij de deur (foto 56); alleen om te zien, de
	# jassen die je kunt aantrekken hangen in 109
	var door := _first_door()
	if not door.is_empty():
		var length := _S if door.wall in ["front", "back"] else _D
		var c: float = door.c + (door.half + 1.1) * (1.0 if door.c < length * 0.5 else -1.0)
		if c > 0.8 and c < length - 0.8 and _room_for(_footprint(door.wall, c, 1.5, 1.0)):
			var xf := _wall_xf(door.wall, c, 0.0, 0.45)
			_xb("chroom", null, xf, Vector3(0, 1.75, 0), Vector3(1.4, 0.03, 0.03))
			for x: float in [-0.7, 0.7]:
				_xb("chroom", null, xf, Vector3(x, 0.88, 0), Vector3(0.03, 1.75, 0.03))
				_xb("chroom", null, xf, Vector3(x, 0.06, 0), Vector3(0.04, 0.03, 0.5))
			for k in 7:
				var x := -0.6 + k * 0.2
				_xb("toets_wit", null, xf, Vector3(x, 1.22, 0.0), Vector3(0.09, 1.0, 0.5))
				_xb("toets_wit", null, xf, Vector3(x, 1.7, 0.0), Vector3(0.05, 0.08, 0.4))
			_col_box(xf, Vector3(0, 0.9, 0), Vector3(1.45, 1.8, 0.55))


## SurfaceTool van een materiaal in de samengevoegde mesh van de huidige ruimte.
func _part(mat: String) -> SurfaceTool:
	if not b._parts.has(mat):
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		b._parts[mat] = st
	return b._parts[mat]


## Voegt een (bol, cilinder) vorm toe aan de samengevoegde mesh van de huidige ruimte.
func _prim(mat: String, mesh: PrimitiveMesh, xf: Transform3D) -> void:
	_part(mat).append_from(mesh, 0, xf)


## Ellipsoïde (bol geschaald naar halve assen r) in de samengevoegde mesh.
func _blob(mat: String, p: Vector3, r: Vector3, basis := Basis()) -> void:
	if not _mesh_cache.has("blob"):
		var sm := SphereMesh.new()
		sm.radius = 1.0
		sm.height = 2.0
		sm.radial_segments = 10
		sm.rings = 6
		_mesh_cache["blob"] = sm
	_prim(mat, _mesh_cache["blob"], Transform3D(basis * Basis.from_scale(r), p))


## Stukken langs een muur zonder deur of raam tussen y0 en y1 en (bij depth > 0) zonder
## loopruimte van een deur tot die diepte, als [van, tot].
func _runs(wall: String, y0: float, y1: float, depth := 0.0) -> Array:
	var length := _S if wall in ["front", "back"] else _D
	var out: Array = []
	var seg0 := -1.0
	var step := 0.1
	var c := 0.15
	while c < length - 0.15:
		var ok := _free(wall, c - step * 0.5, c + step * 0.5, y0, y1, 0.05)
		if ok and depth > 0.0:
			ok = _clear(_footprint(wall, c, step, depth))
		if ok and seg0 < 0.0:
			seg0 = c - step * 0.5
		elif not ok and seg0 >= 0.0:
			out.append([seg0, c - step * 0.5])
			seg0 = -1.0
		c += step
	if seg0 >= 0.0:
		out.append([seg0, length - 0.15])
	return out


## Witte houten spanten met schoren onder het plafond, dwars door de ruimte (betalab,
## tekenlokaal; foto's 59 en 80).
func _trusses(every: float) -> void:
	if _H < 3.0:
		return
	var y := _H - 0.32
	var n := int(_D / every)
	for k in n:
		var a := (k + 0.5) * _D / n
		_rb("spant", null, a - 0.07, a + 0.07, y - 0.09, y + 0.09, 0.0, _S)
		_rb("spant", null, a - 0.06, a + 0.06, y + 0.09, _H, _S * 0.5 - 0.06, _S * 0.5 + 0.06)
		for sgn: float in [-1.0, 1.0]:
			var s_wall := 0.0 if sgn < 0.0 else _S
			var s_in := s_wall - sgn * minf(1.0, _S * 0.2)
			_beam("spant", _xf * Vector3(a, y - 0.75, s_wall - sgn * 0.06), _xf * Vector3(a, y - 0.05, s_in), 0.11)
			var w0 := 0.0 if sgn < 0.0 else _S - 0.08
			_rb("spant", null, a - 0.06, a + 0.06, y - 0.9, y - 0.6, w0, w0 + 0.08)


## Stoelen met een lichthouten zitting en rugleuning op een stalen frame, als één MultiMesh
## (mediatheek, balkon). frame is het materiaal van het frame. Elke stoel krijgt een botsvorm.
func _wood_chairs(xfs: Array, frame: String, seat := "stoel_beuk", high := false) -> void:
	if xfs.is_empty():
		return
	var key := "stoel%s%s%s@%.2f" % [frame, seat, str(high), _elev]
	var mesh: ArrayMesh = _mesh_cache.get(key)
	if mesh == null:
		var sy := 0.75 if high else 0.46
		var w := SurfaceTool.new()
		w.begin(Mesh.PRIMITIVE_TRIANGLES)
		var f := SurfaceTool.new()
		f.begin(Mesh.PRIMITIVE_TRIANGLES)
		b._append_box(w, Vector3(0, sy, 0), Vector3(0.42, 0.02, 0.4), Basis(Vector3.RIGHT, 0.05))
		b._append_box(w, Vector3(0, sy + 0.32, 0.2), Vector3(0.4, 0.2, 0.016), Basis(Vector3.RIGHT, -0.12))
		for x: float in [-0.19, 0.19]:
			b._append_box(f, Vector3(x, sy * 0.5, -0.16), Vector3(0.022, sy, 0.022))
			b._append_box(f, Vector3(x, (sy + 0.42) * 0.5, 0.18), Vector3(0.022, sy + 0.42, 0.022))
			b._append_box(f, Vector3(x, sy - 0.02, 0.01), Vector3(0.02, 0.02, 0.36))
			if high:
				b._append_box(f, Vector3(x, 0.3, 0.01), Vector3(0.02, 0.02, 0.36))
		b._append_box(f, Vector3(0, 0.3 if high else 0.2, -0.16), Vector3(0.38, 0.02, 0.02))
		mesh = ArrayMesh.new()
		w.commit(mesh)
		mesh.surface_set_material(0, b._material(seat, _elev))
		f.commit(mesh)
		mesh.surface_set_material(1, b._material(frame, _elev))
		_mesh_cache[key] = mesh
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	mm.instance_count = xfs.size()
	for i in xfs.size():
		var t: Transform3D = xfs[i]
		mm.set_instance_transform(i, t)
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = Vector3(0.42, 1.2 if high else 0.88, 0.42)
		cs.shape = shape
		cs.transform = t * Transform3D(Basis(), Vector3(0, shape.size.y * 0.5, 0))
		_body.add_child(cs)
	var mmi := MultiMeshInstance3D.new()
	mmi.name = "Stoelen"
	mmi.multimesh = mm
	_node.add_child(mmi)


## Stoel in kamer-coördinaten (a, s), kijkend naar richting yaw (0 = naar het bord, -a).
func _chair_at(a: float, s: float, yaw: float) -> Transform3D:
	return Transform3D(_xf.basis * Basis(Vector3.UP, PI * 0.5 + yaw), _xf * Vector3(a, 0, s))


# ----------------------------------------------------------------- betalab

## Lange grijze practicumtafels in de lengte van de zaal, met een opstand met stopcontacten,
## microscopen en kruken aan beide kanten (foto's 33 en 80).
func _betalab_benches(_last_back: float) -> void:
	var a0 := 2.2
	var a1 := _D - 2.0
	var lanes: Array = [_S * 0.5]
	if _S >= 5.6:
		lanes = [_S * 0.3, _S * 0.7]
	for sc: float in lanes:
		var a := a0
		while a + 1.4 <= a1:
			var e := minf(a + 3.0, a1)
			if _clear(Rect2(a, sc - 0.95, e - a, 1.9)):
				_long_bench(a, e, sc)
			a = e + 0.8


func _long_bench(a0: float, a1: float, sc: float) -> void:
	var hw := 0.45
	_rb("labtafel_grijs", null, a0, a1, 0.88, 0.92, sc - hw, sc + hw)
	_rb("tafel_rand", null, a0 - 0.005, a1 + 0.005, 0.87, 0.9, sc - hw - 0.005, sc + hw + 0.005)
	_col_box(_xf, Vector3((a0 + a1) * 0.5, 0.46, sc), Vector3(a1 - a0, 0.92, hw * 2.0))
	for a: float in [a0 + 0.06, a1 - 0.06]:
		for sg: float in [-1.0, 1.0]:
			_rb("frame_grijs", null, a - 0.03, a + 0.03, 0.0, 0.87, sc + sg * (hw - 0.06) - 0.03, sc + sg * (hw - 0.06) + 0.03)
	_rb("kast_grijs", null, a0 + 0.1, a1 - 0.1, 0.12, 0.8, sc - 0.12, sc + 0.12)
	_rb("frame_grijs", null, a0 + 0.04, a1 - 0.04, 0.08, 0.12, sc - hw + 0.05, sc + hw - 0.05)
	# opstand in het midden met stopcontacten
	_rb("labtafel_grijs", null, a0 + 0.05, a1 - 0.05, 0.92, 1.06, sc - 0.08, sc + 0.08)
	var n := int((a1 - a0) / 0.75)
	for k in n:
		var a := a0 + (k + 0.5) * (a1 - a0) / n
		for sg: float in [-1.0, 1.0]:
			_rb("toets_wit", null, a - 0.05, a + 0.05, 0.96, 1.02, sc + sg * 0.08 - 0.004, sc + sg * 0.08 + 0.004)
			if _rng.randf() < 0.75:
				_microscope(a, sc + sg * 0.28, sg)
			if _rng.randf() < 0.8:
				_stool(_xf * Vector3(a + _rng.randf_range(-0.08, 0.08), 0, sc + sg * (hw + 0.3)))


## Microscoop op een tafel bij (a, s), met het oculair naar de kant sg (+1 of -1 langs s).
func _microscope(a: float, sc: float, sg: float) -> void:
	var y := 0.92
	_rb("toets_wit", null, a - 0.06, a + 0.06, y, y + 0.03, sc - 0.08, sc + 0.08)
	_rb("toets_wit", null, a - 0.025, a + 0.025, y + 0.03, y + 0.27, sc - sg * 0.07 - 0.02, sc - sg * 0.07 + 0.02)
	_rb("spot_zwart", null, a - 0.05, a + 0.05, y + 0.12, y + 0.135, sc - 0.05, sc + 0.05)
	_rb("spot_zwart", null, a - 0.035, a + 0.035, y + 0.06, y + 0.1, sc - sg * 0.07 - 0.035, sc - sg * 0.07 + 0.035)
	var tube := _xf * Vector3(a, y + 0.27, sc - sg * 0.02)
	b._box("toets_wit", null, tube, Vector3(0.04, 0.16, 0.04), _xf.basis * Basis(Vector3.RIGHT, sg * 0.5))
	b._box("spot_zwart", null, tube + _xf.basis * Vector3(0, 0.08, sg * 0.04), Vector3(0.025, 0.06, 0.025), _xf.basis * Basis(Vector3.RIGHT, sg * 0.5))


## Betalab (foto's 33, 34, 80 tot 82): vitrines vol schedels, schelpen, skeletten en
## opgezette dieren, lage ladekasten langs de ramen, hoge witte kasten, een zuurkast, huiden en
## een gewei aan de muur, witte spanten en luchtkokers, een skelet in de hoek, labjassen.
func _betalab(last_back: float) -> void:
	# vitrines tegen de voormuur
	var stuffed := 0
	for seg in _runs("front", 0.0, 2.4, 0.6):
		var c0: float = seg[0]
		var c1: float = seg[1]
		var n := int((c1 - c0) / 1.25)
		for k in n:
			var c := c0 + (c1 - c0 - n * 1.25) * 0.5 + (k + 0.5) * 1.25
			_vitrine("front", c, 1.2, stuffed < 2 and k % 2 == 0)
			if k % 2 == 0:
				stuffed += 1
	# lage ladekasten met wit blad langs de lange muren (onder de ramen)
	for wall in ["left", "right"]:
		for seg in _runs(wall, 0.0, 0.95, 0.65):
			var c0: float = seg[0]
			var c1: float = seg[1]
			if c1 - c0 < 0.8:
				continue
			var xf := _wall_xf(wall, (c0 + c1) * 0.5, 0.0)
			var ln := c1 - c0 - 0.05
			_xb("kast_grijs", _body, xf, Vector3(0, 0.44, 0.3), Vector3(ln, 0.88, 0.58))
			_xb("werkblad_wit", null, xf, Vector3(0, 0.9, 0.31), Vector3(ln + 0.03, 0.04, 0.62))
			var nd := int(ln / 0.6)
			for k in nd:
				var x := -ln * 0.5 + (k + 0.5) * ln / nd
				for r in 3:
					_xb("chroom", null, xf, Vector3(x, 0.2 + r * 0.25, 0.595), Vector3(0.14, 0.02, 0.012))
			# wat er op het blad staat: potten, een schedel, een doos
			for k in int(ln / 1.3):
				var x := -ln * 0.5 + 0.4 + k * 1.3 + _rng.randf_range(0.0, 0.4)
				var p := xf * Vector3(x, 0.92, 0.3)
				match _rng.randi() % 3:
					0:
						_skull(p, xf.basis, 0.07)
					1:
						_glassware(p, 2)
					_:
						b._box("kurk", null, p + Vector3.UP * 0.08, Vector3(0.3, 0.16, 0.22), xf.basis)
	# hoge witte kasten en de zuurkast tegen de achtermuur
	var fume_done := false
	for seg in _runs("back", 0.0, 2.4, 0.7):
		var c0: float = seg[0]
		var c1: float = seg[1]
		var c := c0
		while c + 0.6 <= c1:
			if not fume_done and c1 - c >= 1.6:
				_fume_hood("back", c + 0.8)
				fume_done = true
				c += 1.7
				continue
			var xf := _wall_xf("back", c + 0.3, 0.0)
			_xb("werkblad_wit", _body, xf, Vector3(0, 1.15, 0.3), Vector3(0.6, 2.3, 0.6))
			_xb("kastjes_voeg", null, xf, Vector3(0.297, 1.15, 0.602), Vector3(0.006, 2.26, 0.004))
			_xb("chroom", null, xf, Vector3(0.2, 1.1, 0.605), Vector3(0.1, 0.025, 0.012))
			c += 0.6
	# een opgezet dier op een kast en een staand skelet in een hoek
	_skeleton_stand()
	# huiden en een gewei hoog aan de voormuur
	var hxf := _wall_xf("front", _S * 0.3, 2.95, 0.0)
	if _H > 3.4 and _free("front", _S * 0.3 - 0.6, _S * 0.3 + 0.6, 2.5, 3.4):
		_xb("huid", null, hxf, Vector3(0, 0, 0.015), Vector3(0.9, 0.6, 0.02))
		_xb("huid", null, hxf, Vector3(0, 0, 0.012), Vector3(0.5, 0.85, 0.02))
		for sg: float in [-1.0, 1.0]:
			_xb("huid", null, hxf, Vector3(sg * 0.5, 0.25, 0.012), Vector3(0.3, 0.12, 0.02))
			_xb("huid", null, hxf, Vector3(sg * 0.42, -0.35, 0.012), Vector3(0.28, 0.12, 0.02))
	if _H > 3.4 and _free("front", _S * 0.72 - 0.4, _S * 0.72 + 0.4, 2.5, 3.4):
		_antlers(_wall_xf("front", _S * 0.72, 2.85, 0.0))
	_vault()
	_coats_and_shower()


## Gewelfd plafond met witte spanten (betalab, foto's 80 en 81): een flauwe boog over de
## breedte boven de ramen, witte ribben die de boog volgen, trekbalken met schoren en twee
## lichtgrijze luchtkokers in de lengte. Het gewelf werpt geen schaduw, zodat de lampen erboven
## de zaal blijven verlichten.
func _vault() -> void:
	var y0 := 0.0
	for o in _open:
		if o.wall in ["left", "right"]:
			y0 = maxf(y0, float(o.y1))
	y0 = maxf(y0 + 0.06, _H - 0.75)
	var rise := _H - 0.03 - y0
	if rise < 0.15:
		_trusses(2.6)
		return
	var arc := func(sv: float) -> float:
		var u := (sv - _S * 0.5) / (_S * 0.5)
		return y0 + rise * (1.0 - u * u)
	var n := 14
	for k in n:
		var sa := k * _S / n
		var sb := (k + 1) * _S / n
		var ya: float = arc.call(sa)
		var yb: float = arc.call(sb)
		var ang := -atan2(yb - ya, sb - sa)
		var c := _xf * Vector3(_D * 0.5, (ya + yb) * 0.5, (sa + sb) * 0.5)
		var ln := Vector2(sb - sa, yb - ya).length()
		b._box("gewelf", null, c, Vector3(_D, 0.03, ln + 0.01), _xf.basis * Basis(Vector3.RIGHT, ang))
	# ribben, trekbalken en schoren
	var nr := maxi(2, int(_D / 2.6))
	for r in nr:
		var a := (r + 0.5) * _D / nr
		for k in n:
			var sa := k * _S / n
			var sb := (k + 1) * _S / n
			_beam("spant", _xf * Vector3(a, float(arc.call(sa)) - 0.07, sa), _xf * Vector3(a, float(arc.call(sb)) - 0.07, sb), 0.13)
		_rb("spant", null, a - 0.06, a + 0.06, y0 - 0.16, y0 - 0.02, 0.0, _S)
		for sg: float in [-1.0, 1.0]:
			var sw2 := 0.0 if sg < 0.0 else _S
			_beam("spant", _xf * Vector3(a, y0 - 0.8, sw2 - sg * 0.07), _xf * Vector3(a, y0 - 0.1, sw2 - sg * 0.8), 0.1)
	# twee luchtkokers in de lengte, onder het gewelf
	for f: float in [0.32, 0.68]:
		var cm := CylinderMesh.new()
		cm.top_radius = 0.2
		cm.bottom_radius = 0.2
		cm.height = _D - 1.2
		cm.radial_segments = 16
		cm.rings = 1
		var y: float = float(arc.call(_S * f)) - 0.45
		_prim("aluminium", cm, Transform3D(_xf.basis * Basis(Vector3(0, 0, 1), PI * 0.5), _xf * Vector3(_D * 0.5, y, _S * f)))
		for k in 4:
			var a := 1.0 + k * (_D - 2.0) / 3.0
			_rb("aluminium", null, a - 0.02, a + 0.02, y, float(arc.call(_S * f)), _S * f - 0.01, _S * f + 0.01)


## Vitrine: wit onderkastje, glazen kast met glazen planken vol schedels, schelpen en botten,
## soms een opgezet dier erbovenop.
func _vitrine(wall: String, c: float, w: float, animal_on_top: bool) -> void:
	var xf := _wall_xf(wall, c, 0.0, 0.0)
	var d := 0.5
	_xb("werkblad_wit", _body, xf, Vector3(0, 0.45, d * 0.5), Vector3(w, 0.9, d))
	_col_box(xf, Vector3(0, 1.6, d * 0.5), Vector3(w, 1.4, d))
	_xb("kastjes_wit", null, xf, Vector3(0, 2.29, d * 0.5), Vector3(w, 0.04, d))
	for x: float in [-w * 0.5 + 0.015, w * 0.5 - 0.015]:
		_xb("kastjes_wit", null, xf, Vector3(x, 1.6, d - 0.015), Vector3(0.03, 1.4, 0.03))
	_xb("nachtglas", null, xf, Vector3(0, 1.6, d - 0.01), Vector3(w - 0.03, 1.36, 0.008))
	for x: float in [-w * 0.5 + 0.005, w * 0.5 - 0.005]:
		_xb("nachtglas", null, xf, Vector3(x, 1.6, d * 0.5), Vector3(0.008, 1.36, d - 0.04))
	for k in 3:
		var y := 0.95 + k * 0.45
		_xb("nachtglas", null, xf, Vector3(0, y, d * 0.5), Vector3(w - 0.04, 0.01, d - 0.06))
		var x := -w * 0.5 + 0.12
		while x < w * 0.5 - 0.12:
			var p := xf * Vector3(x, y + 0.005, d * 0.5 + _rng.randf_range(-0.08, 0.08))
			match _rng.randi() % 5:
				0, 1:
					_skull(p, xf.basis * Basis(Vector3.UP, _rng.randf_range(-0.6, 0.6)), _rng.randf_range(0.05, 0.09))
				2:
					_blob("schelp", p + Vector3.UP * 0.03, Vector3(0.07, 0.03, 0.05), xf.basis * Basis(Vector3.UP, _rng.randf_range(0, TAU)))
				3:
					_small_skeleton(p, xf.basis)
				_:
					_blob("vacht_grijs" if _rng.randf() < 0.5 else "vacht_rood", p + Vector3.UP * 0.07, Vector3(0.05, 0.07, 0.04), xf.basis)
					_blob("bot", p + Vector3.UP * 0.15, Vector3(0.025, 0.025, 0.03), xf.basis)
			x += _rng.randf_range(0.18, 0.3)
	if animal_on_top:
		_stuffed_animal(xf * Vector3(0, 2.31, d * 0.5), xf.basis * Basis(Vector3.UP, PI * 0.5 + _rng.randf_range(-0.4, 0.4)))


## Schedel van een dier: schedelkap, snuit en onderkaak. basis -z is de snuit.
func _skull(p: Vector3, basis: Basis, size: float) -> void:
	_blob("bot", p + Vector3.UP * size * 0.7, Vector3(size * 0.75, size * 0.6, size * 0.8), basis)
	_blob("bot", p + Vector3.UP * size * 0.45 + basis * Vector3(0, 0, -size * 1.1), Vector3(size * 0.4, size * 0.3, size * 0.8), basis)
	b._box("bot", null, p + Vector3.UP * size * 0.12 + basis * Vector3(0, 0, -size * 0.8), Vector3(size * 0.6, size * 0.12, size * 1.4), basis)
	for sg: float in [-1.0, 1.0]:
		_blob("spot_zwart", p + Vector3.UP * size * 0.8 + basis * Vector3(sg * size * 0.4, 0, -size * 0.55), Vector3(size * 0.16, size * 0.16, size * 0.1), basis)


## Klein skelet op een voetje (een rat of een vogel).
func _small_skeleton(p: Vector3, basis: Basis) -> void:
	b._box("frame_donker", null, p + Vector3.UP * 0.008, Vector3(0.16, 0.016, 0.08), basis)
	for k in 6:
		var q := p + Vector3.UP * (0.07 + sin(k * 0.5) * 0.015) + basis * Vector3(-0.06 + k * 0.022, 0, 0)
		b._box("bot", null, q, Vector3(0.016, 0.016, 0.016), basis)
		if k > 0 and k < 5:
			b._box("bot", null, q + Vector3.DOWN * 0.02, Vector3(0.006, 0.035, 0.04), basis)
	for x: float in [-0.05, 0.05]:
		b._box("bot", null, p + Vector3.UP * 0.035 + basis * Vector3(x, 0, 0), Vector3(0.006, 0.05, 0.006), basis)
	_blob("bot", p + Vector3.UP * 0.075 + basis * Vector3(0.08, 0, 0), Vector3(0.025, 0.018, 0.016), basis)


## Opgezet dier (een das of een bever, foto 34): lijf, kop, snuit, oren, pootjes en staart.
## basis -z is de kop.
func _stuffed_animal(p: Vector3, basis: Basis) -> void:
	var fur := "vacht_bruin"
	_blob(fur, p + Vector3.UP * 0.14, Vector3(0.14, 0.12, 0.28), basis)
	_blob(fur, p + Vector3.UP * 0.18 + basis * Vector3(0, 0, -0.3), Vector3(0.08, 0.07, 0.1), basis)
	_blob("spot_zwart", p + Vector3.UP * 0.16 + basis * Vector3(0, 0, -0.4), Vector3(0.025, 0.02, 0.03), basis)
	for sg: float in [-1.0, 1.0]:
		_blob(fur, p + Vector3.UP * 0.25 + basis * Vector3(sg * 0.05, 0, -0.26), Vector3(0.02, 0.025, 0.012), basis)
		_blob("spot_zwart", p + Vector3.UP * 0.2 + basis * Vector3(sg * 0.045, 0, -0.36), Vector3(0.008, 0.008, 0.008), basis)
		for z: float in [-0.16, 0.16]:
			b._box(fur, null, p + Vector3.UP * 0.04 + basis * Vector3(sg * 0.08, 0, z), Vector3(0.05, 0.08, 0.06), basis)
	_blob(fur, p + Vector3.UP * 0.08 + basis * Vector3(0, 0, 0.34), Vector3(0.07, 0.03, 0.14), basis)
	b._box("frame_donker", null, p + Vector3.UP * 0.01, Vector3(0.36, 0.02, 0.7), basis)


## Gewei op een houten schild aan de muur; xf is een muurassenstelsel.
func _antlers(xf: Transform3D) -> void:
	_xb("eiken", null, xf, Vector3(0, 0, 0.02), Vector3(0.3, 0.4, 0.04))
	_blob("vacht_bruin", xf * Vector3(0, -0.02, 0.12), Vector3(0.07, 0.09, 0.12), xf.basis)
	_blob("vacht_bruin", xf * Vector3(0, -0.12, 0.2), Vector3(0.045, 0.05, 0.09), xf.basis)
	for sg: float in [-1.0, 1.0]:
		var base := xf * Vector3(sg * 0.05, 0.06, 0.14)
		var tip := xf * Vector3(sg * 0.35, 0.5, 0.2)
		_beam("bot", base, tip, 0.03)
		for k in 3:
			var t := 0.3 + k * 0.25
			var q := base.lerp(tip, t)
			_beam("bot", q, q + xf.basis * Vector3(sg * 0.02, 0.16, 0.08), 0.02)


## Mensenskelet aan een standaard in een vrije hoek (foto 82).
func _skeleton_stand() -> void:
	for corner: Vector2 in [Vector2(0.45, _S - 0.45), Vector2(0.45, 0.45), Vector2(_D - 0.45, 0.45)]:
		if not _clear(Rect2(corner.x - 0.35, corner.y - 0.35, 0.7, 0.7)):
			continue
		var p := _xf * Vector3(corner.x, 0, corner.y)
		var basis := _xf.basis * Basis(Vector3.UP, -PI * 0.5 if corner.x < _D * 0.5 else PI * 0.5)
		b._box("frame_grijs", null, p + Vector3.UP * 0.01, Vector3(0.4, 0.02, 0.4), basis)
		b._box("frame_grijs", null, p + Vector3.UP * 0.85 + basis * Vector3(0, 0, 0.12), Vector3(0.02, 1.7, 0.02), basis)
		b._box("bot", null, p + Vector3.UP * 1.18, Vector3(0.025, 0.55, 0.025), basis)
		for k in 7:
			var y := 1.22 + k * 0.045
			b._box("bot", null, p + Vector3.UP * y, Vector3(0.26 - absf(k - 3) * 0.02, 0.012, 0.16), basis)
		b._box("bot", null, p + Vector3.UP * 0.95, Vector3(0.24, 0.1, 0.1), basis)
		_blob("bot", p + Vector3.UP * 1.62, Vector3(0.085, 0.11, 0.1), basis)
		b._box("bot", null, p + Vector3.UP * 1.53 + basis * Vector3(0, 0, -0.04), Vector3(0.08, 0.04, 0.06), basis)
		for sg: float in [-1.0, 1.0]:
			b._box("bot", null, p + Vector3.UP * 0.48 + basis * Vector3(sg * 0.09, 0, 0), Vector3(0.025, 0.85, 0.025), basis)
			b._box("bot", null, p + Vector3.UP * 1.18 + basis * Vector3(sg * 0.2, 0, 0), Vector3(0.02, 0.6, 0.02), basis * Basis(Vector3(0, 0, 1), sg * 0.08))
		_col_box(Transform3D(basis, p), Vector3(0, 0.85, 0), Vector3(0.45, 1.7, 0.4))
		return


# ----------------------------------------------------------------- tekenlokaal en muzieklokaal

## Tekenlokaal (foto's 59 tot 62): lange witte werktafels met open planken eronder in een U
## langs de muren, en een grote houten tafel in het midden.
func _art_tables(_last_back: float) -> void:
	# de U staat los van de muren: je zit tussen de tafel en de muur (foto's 59 en 60)
	var off := 0.9
	var dep := 0.8
	var pieces := [
		[_D - off - dep, _D - off, off, _S - off, false, 0.0],
		[2.2, _D - off - dep, off, off + dep, true, -1.0],
		[2.2, _D - off - dep, _S - off - dep, _S - off, true, 1.0],
	]
	for pc in pieces:
		var a0: float = pc[0]
		var a1: float = pc[1]
		var s0: float = pc[2]
		var s1: float = pc[3]
		var along_a: bool = pc[4]
		# in stukken van 0,6 m; stukken voor de loopruimte van een deur vervallen
		var step := 0.6
		var t0 := a0 if along_a else s0
		var t1 := a1 if along_a else s1
		var run0 := -1.0
		var t := t0
		while t < t1 + 0.001:
			var piece := Rect2(t, s0, minf(step, t1 - t), s1 - s0) if along_a else Rect2(a0, t, a1 - a0, minf(step, t1 - t))
			var ok := t < t1 - 0.05 and _clear(piece.grow(0.3))
			if ok and run0 < 0.0:
				run0 = t
			if (not ok or t + step >= t1) and run0 >= 0.0:
				var run1 := minf(t + step, t1) if ok else t
				if run1 - run0 > 0.9:
					if along_a:
						_art_table(run0, run1, s0, s1, true, float(pc[5]))
					else:
						_art_table(a0, a1, run0, run1, false, 0.0)
				run0 = -1.0
			t += step
	# grote, lange, smalle houten werktafel in het midden, zonder krukken
	var la := minf(4.6, _D - off - dep - 3.4)
	var am := 2.4 + la * 0.5
	var sm := _S * 0.5
	if la > 1.2 and _clear(Rect2(am - la * 0.5 - 0.3, sm - 0.8, la + 0.6, 1.6)):
		_rb("eiken", null, am - la * 0.5, am + la * 0.5, 0.8, 0.86, sm - 0.5, sm + 0.5)
		for x: float in [am - la * 0.5 + 0.1, am + la * 0.5 - 0.1]:
			for y: float in [sm - 0.42, sm + 0.42]:
				_rb("eiken", null, x - 0.05, x + 0.05, 0.0, 0.8, y - 0.05, y + 0.05)
		_col_box(_xf, Vector3(am, 0.43, sm), Vector3(la, 0.86, 1.0))
		_keep_clear.append(Rect2(am - la * 0.5, sm - 0.5, la, 1.0))


## Witte werktafel met twee open planken eronder op houten blokjes; stoel_side is de kant
## (langs s) waar de krukken staan, 0 = geen krukken.
func _art_table(a0: float, a1: float, s0: float, s1: float, along_a: bool, stool_side: float) -> void:
	_rb("werkblad_wit", null, a0, a1, 0.82, 0.86, s0, s1)
	for y: float in [0.1, 0.42]:
		_rb("werkblad_wit", null, a0 + 0.02, a1 - 0.02, y, y + 0.025, s0 + 0.02, s1 - 0.02)
	_col_box(_xf, Vector3((a0 + a1) * 0.5, 0.43, (s0 + s1) * 0.5), Vector3(a1 - a0, 0.86, s1 - s0))
	_keep_clear.append(Rect2(a0, s0, a1 - a0, s1 - s0))
	var ln := (a1 - a0) if along_a else (s1 - s0)
	var n := maxi(1, int(ln / 1.1))
	for k in n + 1:
		var t := (a0 if along_a else s0) + 0.04 + k * (ln - 0.08) / n
		for y: float in [0.06, 0.38, 0.72]:
			if along_a:
				_rb("tijdlijn", null, t - 0.04, t + 0.04, y, y + 0.08 if y < 0.7 else 0.82, s0 + 0.05, s1 - 0.05)
			else:
				_rb("tijdlijn", null, a0 + 0.05, a1 - 0.05, y, y + 0.08 if y < 0.7 else 0.82, t - 0.04, t + 0.04)
	# tekeningen op de planken en het blad
	for k in int(ln / 0.55):
		var t := (a0 if along_a else s0) + 0.3 + k * 0.55
		var lvl := 0.13 if _rng.randf() < 0.6 else 0.862
		if along_a:
			_rb("schrift_2", null, t - 0.2, t + 0.2, lvl, lvl + 0.003, s0 + 0.15, s1 - 0.15)
		else:
			_rb("schrift_2", null, a0 + 0.15, a1 - 0.15, lvl, lvl + 0.003, t - 0.2, t + 0.2)
	if stool_side != 0.0:
		var ss := (s0 - 0.45) if stool_side < 0.0 else (s1 + 0.45)
		var m := int((a1 - a0) / 0.8)
		for k in m:
			if _rng.randf() < 0.75:
				_stool(_xf * Vector3(a0 + (k + 0.5) * (a1 - a0) / m, 0, ss))


## Aankleding van het tekenlokaal: ladekast voor tekenpapier, gipsen beeld, schilderijen,
## witte spanten.
func _art_room(_last_back: float) -> void:
	# ladekast tegen de voormuur, links van het bord
	var c := _spot("front", 1.0, 0.0, 1.0, _S * 0.15)
	if not is_nan(c) and _clear(_footprint("front", c, 1.0, 0.8)):
		var xf := _wall_xf("front", c, 0.0)
		_xb("eiken", _body, xf, Vector3(0, 0.45, 0.35), Vector3(1.0, 0.9, 0.7))
		for k in 6:
			_xb("tijdlijn", null, xf, Vector3(0, 0.12 + k * 0.14, 0.705), Vector3(0.95, 0.008, 0.01))
			_xb("chroom", null, xf, Vector3(0, 0.18 + k * 0.14, 0.71), Vector3(0.14, 0.02, 0.015))
	# gipsen beeld op een sokkel
	var bc := _spot("front", 0.7, 0.0, 2.6, _S * 0.85)
	if not is_nan(bc) and _clear(_footprint("front", bc, 0.7, 0.8)):
		var xf := _wall_xf("front", bc, 0.0, 0.4)
		_xb("gips", _body, xf, Vector3(0, 0.25, 0), Vector3(0.5, 0.5, 0.5))
		var robe := Humanoid.tube([Vector4(0.0, 0.2, 0.17, 0.0), Vector4(0.6, 0.15, 0.12, 0.0), Vector4(1.15, 0.17, 0.12, 0.0), Vector4(1.3, 0.08, 0.06, 0.0)], 12)
		var mi := MeshInstance3D.new()
		mi.mesh = robe
		mi.material_override = _color_mat(Color(0.9, 0.88, 0.83))
		mi.transform = Transform3D(xf.basis, xf * Vector3(0, 0.5, 0))
		_node.add_child(mi)
		_blob("gips", xf * Vector3(0, 1.93, 0), Vector3(0.1, 0.13, 0.11), xf.basis)
		_blob("gips", xf * Vector3(0, 1.85, 0.06), Vector3(0.08, 0.08, 0.06), xf.basis)
		_col_box(xf, Vector3(0, 1.25, 0), Vector3(0.45, 1.5, 0.4))
	# schilderijen en posters
	for k in 3:
		var where := _wall_place(1.1, 1.4, 2.2)
		if where.is_empty():
			break
		var xf := _wall_xf(where.wall, where.c, 1.8, 0.0)
		_xb("eiken", null, xf, Vector3(0, 0, 0.015), Vector3(1.1, 0.8, 0.03))
		var mat := StandardMaterial3D.new()
		mat.albedo_texture = _painting_tex(k)
		mat.roughness = 0.9
		_flat(xf * Transform3D(Basis(), Vector3(0, 0, 0.026)), Vector2(1.0, 0.7), mat)
	# hoge witte kasten tegen de achtermuur, achter de U (foto 59)
	var kc := _spot("back", 2.7, 0.0, 2.1, _S * 0.5)
	if not is_nan(kc):
		var xf := _wall_xf("back", kc, 0.0)
		_xb("werkblad_wit", _body, xf, Vector3(0, 1.0, 0.25), Vector3(2.7, 2.0, 0.5))
		for k in 3:
			_xb("kastjes_voeg", null, xf, Vector3(-0.9 + k * 0.9 + 0.45, 1.0, 0.502), Vector3(0.006, 1.96, 0.004))
			_xb("chroom", null, xf, Vector3(-0.9 + k * 0.9 + 0.38, 1.0, 0.51), Vector3(0.02, 0.2, 0.02))
		for k in 4:
			b._box("kurk", null, xf * Vector3(-1.1 + k * 0.6, 2.13, 0.25), Vector3(0.45, 0.26, 0.35), xf.basis)
	_poster_somewhere(Color("#f2c94c"), "Kleurencirkel", "rood  oranje  geel\ngroen  blauw  paars\ncomplementair:\nrood en groen")
	_trusses(2.5)


## Schilderij uit blokken kleur: een zeegezicht met een schip of een stilleven.
func _painting_tex(kind: int) -> Texture2D:
	var key := "schilderij_%d" % kind
	if _tex_cache.has(key):
		return _tex_cache[key]
	var w := 64
	var h := 44
	var img := Image.create(w, h, false, Image.FORMAT_RGB8)
	var n := FastNoiseLite.new()
	n.seed = 5 + kind
	n.frequency = 0.08
	for y in h:
		for x in w:
			var v := n.get_noise_2d(x, y) * 0.08
			var col: Color
			if kind % 2 == 0:
				col = Color(0.55 + v, 0.68 + v, 0.82) if y < 26 else Color(0.18, 0.32 + v, 0.45 + v)
			else:
				col = Color(0.32 + v, 0.24 + v, 0.18) if y < 30 else Color(0.5 + v, 0.38, 0.25)
			img.set_pixel(x, y, col)
	if kind % 2 == 0:
		img.fill_rect(Rect2i(20, 22, 22, 5), Color("#4a2c18"))
		img.fill_rect(Rect2i(26, 6, 2, 16), Color("#3a2416"))
		img.fill_rect(Rect2i(36, 9, 2, 13), Color("#3a2416"))
		img.fill_rect(Rect2i(22, 8, 10, 10), Color("#efe9da"))
		img.fill_rect(Rect2i(33, 11, 8, 9), Color("#efe9da"))
		img.fill_rect(Rect2i(28, 2, 6, 2), Color("#ae1c28"))
	else:
		img.fill_rect(Rect2i(14, 22, 12, 10), Color("#b8432a"))
		img.fill_rect(Rect2i(30, 18, 8, 14), Color("#d9c36a"))
		img.fill_rect(Rect2i(40, 24, 12, 8), Color("#6a8a3a"))
	img.generate_mipmaps()
	var tex := ImageTexture.create_from_image(img)
	_tex_cache[key] = tex
	return tex


## Muzieklokaal (foto's 83 tot 85): een zwarte piano, een drumstel, keyboards op standaards en
## gitaren aan de muur.
func _music_room(last_back: float) -> void:
	# piano tegen een zijmuur, voorin
	for wall in ["left", "right", "back"]:
		var length := _S if wall == "back" else _D
		var c := _spot(wall, 1.5, 0.0, 0.9, 0.85 if wall != "back" else length * 0.5, 0.1, length)
		if is_nan(c) or not _room_for(_footprint(wall, c, 1.5, 1.25)):
			continue
		var xf := _wall_xf(wall, c, 0.0)
		_xb("piano_zwart", _body, xf, Vector3(0, 0.63, 0.3), Vector3(1.5, 1.26, 0.6))
		_xb("piano_zwart", null, xf, Vector3(0, 0.72, 0.68), Vector3(1.46, 0.04, 0.3))
		_xb("toets_wit", null, xf, Vector3(0, 0.75, 0.68), Vector3(1.3, 0.02, 0.15))
		for k in 36:
			if k % 7 in [2, 6]:
				continue
			_xb("piano_zwart", null, xf, Vector3(-0.63 + k * 0.036, 0.765, 0.64), Vector3(0.014, 0.015, 0.08))
		for x: float in [-0.68, 0.68]:
			_xb("piano_zwart", null, xf, Vector3(x, 0.35, 0.74), Vector3(0.06, 0.7, 0.06))
		var bench := xf * Vector3(0, 0, 1.05)
		b._box("piano_zwart", _body, bench + Vector3.UP * 0.24, Vector3(0.7, 0.48, 0.32), xf.basis)
		break
	# drumstel in de andere voorhoek
	for corner: Vector2 in [Vector2(1.0, 0.9), Vector2(1.0, _S - 0.9), Vector2(_D - 0.9, 0.9), Vector2(_D - 0.9, _S - 0.9)]:
		if not _room_for(Rect2(corner.x - 0.7, corner.y - 0.65, 1.4, 1.3)):
			continue
		_drum_kit(_xf * Vector3(corner.x, 0, corner.y), _xf.basis * Basis(Vector3.UP, PI * 0.5 if corner.x < _D * 0.5 else -PI * 0.5))
		break
	# keyboards op een kruisstandaard in een rij langs de muur met de ramen (foto 83)
	var kwall := "left"
	var kmost := -1
	for wall in ["left", "right"]:
		var n := 0
		for o in _open:
			if o.wall == wall and o.kind == "window":
				n += 1
		if n > kmost:
			kmost = n
			kwall = wall
	var kc := 2.2
	var keys := 0
	while kc < _D - 0.8 and keys < 4:
		if _room_for(_footprint(kwall, kc, 1.1, 0.8)):
			var xf := _wall_xf(kwall, kc, 0.0, 0.45)
			for sg: float in [-1.0, 1.0]:
				_beam("spot_zwart", xf * Vector3(-0.35, 0.0, sg * 0.22), xf * Vector3(-0.35, 0.78, -sg * 0.22), 0.025)
				_beam("spot_zwart", xf * Vector3(0.35, 0.0, sg * 0.22), xf * Vector3(0.35, 0.78, -sg * 0.22), 0.025)
			_xb("spot_zwart", _body, xf, Vector3(0, 0.82, 0), Vector3(1.0, 0.08, 0.3))
			_xb("toets_wit", null, xf, Vector3(0, 0.865, 0.05), Vector3(0.88, 0.012, 0.14))
			_col_box(xf, Vector3(0, 0.4, 0), Vector3(1.0, 0.8, 0.4))
			keys += 1
		kc += 1.25
	# een rij gitaren aan de achtermuur met een prikbord eronder (foto 83)
	var gc := 0.7
	var hung := 0
	while gc < _S - 0.6:
		if _free("back", gc - 0.17, gc + 0.17, 1.3, 2.45):
			_guitar(_wall_xf("back", gc, 1.85, 0.0), _rng.randf() < 0.4)
			hung += 1
		gc += 0.38
	if hung > 3 and _free("back", _S * 0.5 - 0.5, _S * 0.5 + 0.5, 0.9, 1.4):
		var pxf := _wall_xf("back", _S * 0.5, 1.15, 0.0)
		_xb("kunststof_groen", null, pxf, Vector3(0, 0, 0.01), Vector3(0.9, 0.5, 0.02))
		for k in 3:
			_flat(pxf * Transform3D(Basis(), Vector3(-0.3 + k * 0.3, 0, 0.022)), Vector2(0.22, 0.3), _color_mat(Color("#efe9da")), false)
	# congatrommels in een achterhoek
	for corner: Vector2 in [Vector2(_D - 0.45, _S - 0.45), Vector2(_D - 0.45, 0.45)]:
		if not _room_for(Rect2(corner.x - 0.35, corner.y - 0.35, 0.7, 0.7)):
			continue
		for k in 2:
			var cm := CylinderMesh.new()
			cm.top_radius = 0.14
			cm.bottom_radius = 0.11
			cm.height = 0.75
			cm.radial_segments = 12
			cm.rings = 1
			_prim("piano_zwart", cm, Transform3D(Basis(), _xf * Vector3(corner.x - k * 0.08, 0.375, corner.y + (k - 0.5) * 0.3)))
		_col_box(_xf, Vector3(corner.x, 0.4, corner.y), Vector3(0.4, 0.8, 0.65))
		break
	_poster_somewhere(Color("#f4f0e4"), "JAZZ", "saxofoon  trompet\ncontrabas  piano\ndrums  gitaar", 0.7, 0.9)
	_poster_somewhere(Color("#e9e2cf"), "Notenbalk", "do re mi fa sol la si do\nhele, halve, kwart noot")


## Muzieklokaal: lichthouten tafels in groepjes van vier, twee aan twee tegen elkaar met de
## stoelen aan de lange kanten (foto's 83 en 84), in plaats van rijen.
func _music_groups() -> void:
	var dw := 0.7
	var mesh := _desk_chair_mesh(dw)
	var xfs: Array[Transform3D] = []
	var ncol := maxi(1, int((_S - 0.8) / 2.5))
	var ga := 2.75
	while ga + 1.15 <= _D - 0.1:
		for k in ncol:
			var gs := (k + 0.5) * _S / ncol
			var r := Rect2(ga - 1.2, gs - 0.75, 2.4, 1.5)
			if not _clear(r):
				continue
			_seat_rects.append(r)
			for side: float in [-1.0, 1.0]:
				# side 1: naar het bord gekeerd (stoel aan de achterkant), -1: andersom
				var face := _xf.basis * Basis(Vector3.UP, PI * 0.5 if side > 0.0 else -PI * 0.5)
				for off: float in [-dw * 0.5, dw * 0.5]:
					var xf := Transform3D(face * Basis(Vector3.UP, _rng.randf_range(-0.02, 0.02)), _xf * Vector3(ga + side * 0.25, 0, gs + off))
					xfs.append(xf)
					_col_box(xf, Vector3(0, 0.38, 0), Vector3(dw - 0.02, 0.76, 0.5))
					_col_box(xf, Vector3(0, 0.43, 0.46), Vector3(0.42, 0.86, 0.4))
					_register_chair(xf * Transform3D(Basis(), Vector3(0, 0, 0.46)))
		ga += 2.5
	if xfs.is_empty():
		return
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	mm.instance_count = xfs.size()
	for i in xfs.size():
		mm.set_instance_transform(i, xfs[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.name = "Tafeltjes"
	mmi.multimesh = mm
	_node.add_child(mmi)


## Stoel waarop je kunt gaan zitten (kijkrichting -z, oorsprong onder het midden van de zitting).
func _register_chair(t: Transform3D) -> void:
	chair_spots.append(Transform3D(t.basis, t.origin + Vector3.UP * _elev))
	SeatSet.add_at(_node, t.origin, -t.basis.z)


## Vrij van deuren, het bureau en de tafeltjes? Wat erin komt, telt daarna ook als bezet.
func _room_for(r: Rect2) -> bool:
	if not _clear(r):
		return false
	for sr in _seat_rects:
		if sr.intersects(r):
			return false
	_keep_clear.append(r)
	return true


func _guitar(xf: Transform3D, dark: bool) -> void:
	# akoestisch hout, of een elektrische in rood, blauw of zwart (foto 83)
	var wood := "gitaar_donker" if dark else "gitaar_hout"
	if dark:
		wood = ["gitaar_donker", "drum_rood", "kast_blauw", "piano_zwart"][_rng.randi() % 4]
	_xb("frame_donker", null, xf, Vector3(0, 0.45, 0.02), Vector3(0.05, 0.03, 0.04))
	_blob(wood, xf * Vector3(0, -0.28, 0.07), Vector3(0.19, 0.2, 0.05), xf.basis)
	_blob(wood, xf * Vector3(0, -0.02, 0.07), Vector3(0.14, 0.13, 0.05), xf.basis)
	_blob("spot_zwart", xf * Vector3(0, -0.12, 0.118), Vector3(0.045, 0.045, 0.006), xf.basis)
	_xb("gitaar_donker", null, xf, Vector3(0, 0.25, 0.08), Vector3(0.05, 0.42, 0.025))
	_xb("gitaar_donker", null, xf, Vector3(0, 0.5, 0.075), Vector3(0.07, 0.12, 0.02))


func _drum_kit(p: Vector3, basis: Basis) -> void:
	var cyl := func(mat: String, r: float, h: float, c: Vector3, rot: Basis) -> void:
		var cm := CylinderMesh.new()
		cm.top_radius = r
		cm.bottom_radius = r
		cm.height = h
		cm.radial_segments = 14
		cm.rings = 1
		_prim(mat, cm, Transform3D(basis * rot, p + basis * c))
	cyl.call("drum_rood", 0.27, 0.4, Vector3(0, 0.28, -0.2), Basis(Vector3.RIGHT, PI * 0.5))
	cyl.call("toets_wit", 0.255, 0.405, Vector3(0, 0.28, -0.2), Basis(Vector3.RIGHT, PI * 0.5))
	cyl.call("drum_rood", 0.17, 0.16, Vector3(0.38, 0.55, 0.05), Basis())
	cyl.call("drum_rood", 0.12, 0.13, Vector3(-0.12, 0.72, -0.2), Basis(Vector3.RIGHT, 0.3))
	cyl.call("drum_rood", 0.13, 0.14, Vector3(0.14, 0.72, -0.2), Basis(Vector3.RIGHT, 0.3))
	cyl.call("drum_rood", 0.2, 0.42, Vector3(-0.45, 0.3, 0.1), Basis())
	for c: Vector3 in [Vector3(0.55, 1.0, -0.15), Vector3(-0.5, 1.15, -0.25)]:
		cyl.call("bekken", 0.2, 0.01, c, Basis(Vector3.RIGHT, 0.2))
		b._box("chroom", null, p + basis * Vector3(c.x, c.y * 0.5, c.z), Vector3(0.02, c.y, 0.02), basis)
	b._box("chroom", null, p + basis * Vector3(0.38, 0.27, 0.05), Vector3(0.02, 0.54, 0.02), basis)
	cyl.call("spot_zwart", 0.17, 0.08, Vector3(0, 0.5, 0.45), Basis())
	b._box("chroom", null, p + basis * Vector3(0, 0.23, 0.45), Vector3(0.03, 0.46, 0.03), basis)
	_col_box(Transform3D(basis, p), Vector3(0, 0.55, 0.0), Vector3(1.3, 1.1, 1.1))


# ----------------------------------------------------------------- Grieks lokaal en Frans 008

## Oude wandkaart hoog aan de muur, boven 2,5 m (foto's 76 en 77).
func _high_map(title: String, w: float, h: float) -> void:
	var y0 := minf(2.5, _H - h - 0.15)
	if y0 < 1.6:
		_map_somewhere(true, title, w, h)
		return
	var where := _wall_place(w, y0, y0 + h)
	if where.is_empty():
		return
	var xf := _wall_xf(where.wall, where.c, y0 + h * 0.5, 0.0)
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = _map_tex(true)
	mat.roughness = 0.85
	_flat(xf, Vector2(w, h), mat)
	for yy: float in [h * 0.5 + 0.015, -h * 0.5 - 0.015]:
		_xb("frame_donker", null, xf, Vector3(0, yy, 0.02), Vector3(w + 0.08, 0.03, 0.03))
	var t := _label(title, 40, 0.0016, Color("#2b2418"), w)
	t.transform = xf * Transform3D(Basis(), Vector3(0, h * 0.5 - 0.06, 0.008))
	_node.add_child(t)


## Collage van foto's en gekleurde vellen op een muur, op ooghoogte.
func _collage_somewhere() -> void:
	var w := _rng.randf_range(1.0, 1.6)
	var where := _wall_place(w, 1.35, 2.1)
	if where.is_empty():
		return
	var xf := _wall_xf(where.wall, where.c, 1.72, 0.0)
	var cols := [Color("#d8c9a2"), Color("#e0447a"), Color("#e8873a"), Color("#c8302c"), Color("#7aa0b8"), Color("#eee8d8")]
	_flat(xf, Vector2(w, 0.7), _color_mat(cols[_rng.randi() % 3]))
	for k in int(w / 0.2):
		var x := -w * 0.5 + 0.12 + k * 0.2
		_flat(xf * Transform3D(Basis(), Vector3(x, _rng.randf_range(-0.15, 0.15), 0.003)), Vector2(0.16, 0.12), _color_mat(cols[_rng.randi() % cols.size()]), false)


## Geel-zwarte tape op de vloer om het stuk voor het bord (foto's 69, 77, 84).
func _floor_tape() -> void:
	var w := minf(4.6, _S - 1.2)
	var a1 := 1.7
	var s0 := _S * 0.5 - w * 0.5
	var s1 := _S * 0.5 + w * 0.5
	var segs := [[0.05, a1, s0, s0 + 0.05], [0.05, a1, s1 - 0.05, s1], [a1 - 0.05, a1, s0, s1]]
	for sg in segs:
		var a0: float = sg[0]
		var aa: float = sg[1]
		var b0: float = sg[2]
		var b1: float = sg[3]
		var along_a := aa - a0 > b1 - b0
		var ln := (aa - a0) if along_a else (b1 - b0)
		var n := int(ln / 0.1)
		for k in n:
			var mat := "lijn_geel" if k % 2 == 0 else "frame_donker"
			if along_a:
				_rb(mat, null, a0 + k * ln / n, a0 + (k + 1) * ln / n, 0.0, 0.004, b0, b1)
			else:
				_rb(mat, null, a0, aa, 0.0, 0.004, b0 + k * ln / n, b0 + (k + 1) * ln / n)


## Bureau van de docent op een grijze verhoging bij de ramen (Frans 008, foto 69).
func _podium_desk(subject: String) -> void:
	var ph := 0.2
	var span := _front_span(1.0, 1.75, 1.5)
	var s0: float = span[0] - 0.3
	var s1: float = span[1] + 0.3
	var r := Rect2(0.15, s0, 2.2, s1 - s0)
	if not _clear(r):
		_teacher_desk(subject)
		return
	_rb("kastjes_voeg", _body, r.position.x, r.end.x, 0.0, ph, r.position.y, r.end.y)
	_rb("aluminium", null, r.end.x - 0.03, r.end.x + 0.003, 0.0, ph + 0.003, r.position.y, r.end.y)
	var keep := _xf
	_xf.origin += Vector3.UP * ph
	_teacher_desk(subject)
	_xf = keep


# ----------------------------------------------------------------- wanddingen

## Poster op de eerste vrije plek: achtermuur, dan zijmuren.
func _poster_somewhere(bg: Color, title: String, text: String, w := 0.9, h := 0.65, fg := Color("#1d1d1f")) -> void:
	var where := _wall_place(w, 1.35, 1.35 + h)
	if where.is_empty():
		return
	var xf := _wall_xf(where.wall, where.c, 1.35 + h * 0.5, 0.0)
	_flat(xf, Vector2(w, h), _color_mat(bg))
	if title != "":
		var t := _label(title, 44, 0.0016, fg, w - 0.1)
		t.transform = xf * Transform3D(Basis(), Vector3(0, h * 0.5 - 0.07, 0.006))
		_node.add_child(t)
	var body := _label(text, 30, 0.0014, fg, w - 0.12)
	body.vertical_alignment = VERTICAL_ALIGNMENT_TOP
	body.transform = xf * Transform3D(Basis(), Vector3(0, h * 0.5 - (0.15 if title != "" else 0.08), 0.006))
	_node.add_child(body)


## Vrije plek op een muur op de hoogte y0..y1, niet te dicht bij al gebruikte plekken.
func _wall_place(width: float, y0: float, y1: float) -> Dictionary:
	for wall in ["back", "left", "right"]:
		var length := _S if wall == "back" else _D
		var lo := 0.3 if wall == "back" else 2.0
		var c := lo + width * 0.5
		while c + width * 0.5 < length - 0.3:
			if _free(wall, c - width * 0.5, c + width * 0.5, y0, y1) and not _taken(wall, c, width):
				_used[wall + str(snappedf(c, 0.01))] = [wall, c, width]
				return {"wall": wall, "c": c}
			c += 0.2
	return {}


func _taken(wall: String, c: float, width: float) -> bool:
	for k in _used:
		var u: Array = _used[k]
		if u[0] == wall and absf(float(u[1]) - c) < (float(u[2]) + width) * 0.5 + 0.25:
			return true
	return false


func _flag_somewhere(subject: String) -> void:
	var where := _wall_place(0.75, 1.5, 2.0)
	if where.is_empty():
		return
	var xf := _wall_xf(where.wall, where.c, 1.75, 0.0)
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = _flag_tex(subject)
	mat.roughness = 0.9
	_flat(xf, Vector2(0.75, 0.5), mat)


func _map_somewhere(old: bool, title: String, w: float, h: float) -> void:
	var where := _wall_place(w, 1.0, 1.0 + h)
	if where.is_empty():
		where = _wall_place(w * 0.7, 1.2, 1.2 + h * 0.7)
		if where.is_empty():
			return
		w *= 0.7
		h *= 0.7
	var y := 1.0 + h * 0.5 + 0.1
	var xf := _wall_xf(where.wall, where.c, y, 0.0)
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = _map_tex(old)
	mat.roughness = 0.85
	_flat(xf, Vector2(w, h), mat)
	# rollat boven en onder, zoals een oude schoolkaart
	for yy: float in [h * 0.5 + 0.015, -h * 0.5 - 0.015]:
		_xb("stoel_hout", null, xf, Vector3(0, yy, 0.02), Vector3(w + 0.08, 0.03, 0.03))
	var t := _label(title, 40, 0.0016, Color("#2b2418") if old else Color("#10233a"), w)
	t.transform = xf * Transform3D(Basis(), Vector3(0, h * 0.5 - 0.06, 0.008))
	_node.add_child(t)


func _chart_somewhere(title: String, supply: bool) -> void:
	var where := _wall_place(0.9, 1.3, 2.05)
	if where.is_empty():
		return
	var xf := _wall_xf(where.wall, where.c, 1.675, 0.0)
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = _chart_tex(supply)
	mat.roughness = 0.9
	_flat(xf, Vector2(0.9, 0.75), mat)
	var t := _label(title, 40, 0.0016, Color("#1d1d1f"), 0.85)
	t.transform = xf * Transform3D(Basis(), Vector3(0, 0.31, 0.006))
	_node.add_child(t)


func _periodic_somewhere(w := 1.6, h := 1.0) -> void:
	var where := _wall_place(w, 1.3, 1.3 + h)
	if where.is_empty():
		return
	var xf := _wall_xf(where.wall, where.c, 1.3 + h * 0.5, 0.0)
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = _periodic_tex()
	mat.roughness = 0.9
	_flat(xf, Vector2(w, h), mat)
	var t := _label("Periodiek systeem der elementen", 40, 0.0016, Color("#1d1d1f"), w - 0.1)
	t.transform = xf * Transform3D(Basis(), Vector3(0, h * 0.5 - 0.05, 0.006))
	_node.add_child(t)


## Tijdlijn over de achtermuur.
func _timeline() -> void:
	var width := minf(_S - 1.0, 5.0)
	var c := _S * 0.5
	if not _free("back", c - width * 0.5, c + width * 0.5, 2.0, 2.4):
		width = 2.5
		c = _spot("back", width, 2.0, 2.4, _S * 0.5)
		if is_nan(c):
			return
	var xf := _wall_xf("back", c, 2.2, 0.0)
	_xb("tijdlijn", null, xf, Vector3(0, 0, 0.01), Vector3(width, 0.04, 0.015))
	var years := ["3000 v.Chr.", "500", "1000", "1500", "1600", "1700", "1800", "1900", "2000"]
	for i in years.size():
		var x := -width * 0.5 + (i + 0.5) * width / years.size()
		_xb("tijdlijn", null, xf, Vector3(x, -0.05, 0.012), Vector3(0.015, 0.12, 0.015))
		var l := _label(years[i], 30, 0.0014, Color("#2a2420"), 0.5)
		l.transform = xf * Transform3D(Basis(), Vector3(x, 0.09, 0.012))
		_node.add_child(l)
	_used["timeline"] = ["back", c, width]


## Lage boekenkast tegen de achtermuur, vol boeken.
func _bookcase_back(last_back: float) -> void:
	if _D - last_back < 0.5:
		return
	var width := minf(2.4, _S * 0.35)
	var c := _spot("back", width, 0.0, 1.2, _S * 0.5)
	if is_nan(c):
		return
	if not _clear(Rect2(_D - 0.45, c - width * 0.5, 0.45, width)):
		return
	_bookcase(_wall_xf("back", c, 0.0, 0.0), width, 1.15, 0.35, 3)


# ----------------------------------------------------------------- meubels

## Demonstratietafel (natuurkunde) of docententafel met spoelbak (scheikunde), rechtsvoor.
func _demo_table(physics: bool) -> void:
	var a0 := 1.0
	var a1 := 1.8
	var span := _front_span(a0, a1, minf(2.6, _S * 0.4))
	var s0: float = span[0]
	var s1: float = span[1]
	_rb("labtafel_blad", _body, a0, a1, 0.88, 0.92, s0, s1)
	_rb("labtafel_kast", _body, a0 + 0.04, a1 - 0.04, 0.05, 0.88, s0 + 0.02, s1 - 0.02)
	_rb("plint", null, a0 + 0.08, a1 - 0.08, 0.0, 0.05, s0 + 0.06, s1 - 0.06)
	# laden en deurtjes aan de klaskant
	for k in int((s1 - s0) / 0.5):
		var ss := s0 + 0.05 + k * 0.5
		_rb("bord_lijst", null, a1 - 0.035, a1 - 0.03, 0.75, 0.77, ss + 0.15, ss + 0.32)
	# spoelbak met kraan
	var sk := s0 + 0.4
	_rb("rvs", null, a0 + 0.2, a0 + 0.55, 0.86, 0.925, sk - 0.2, sk + 0.2)
	_rb("spot_zwart", null, a0 + 0.23, a0 + 0.52, 0.87, 0.927, sk - 0.17, sk + 0.17)
	_faucet(_xf * Vector3(a0 + 0.12, 0.92, sk), _xf.basis * Basis(Vector3.UP, -PI * 0.5))
	# stopcontacten of gaskranen op een opstaande rand
	_rb("labtafel_kast", null, a0, a0 + 0.08, 0.92, 1.05, s0 + 0.8, s1)
	for k in 4:
		var ss := s0 + 1.0 + k * (s1 - s0 - 1.1) / 4.0
		_rb("kunststof_rood" if physics else "gaskraan", null, a0 + 0.08, a0 + 0.1, 0.96, 1.01, ss - 0.03, ss + 0.03)
	if physics:
		# statief met een slinger
		var p := _xf * Vector3(a0 + 0.45, 0.92, s1 - 0.5)
		b._box("bord_lijst", null, p + Vector3.UP * 0.01, Vector3(0.25, 0.02, 0.15), _xf.basis)
		b._box("radiator", null, p + Vector3.UP * 0.4, Vector3(0.015, 0.8, 0.015), _xf.basis)
		var arm := p + Vector3.UP * 0.78 + _xf.basis * Vector3(0, 0, -0.13)
		b._box("radiator", null, p + Vector3.UP * 0.78 + _xf.basis * Vector3(0, 0, -0.065), Vector3(0.012, 0.012, 0.15), _xf.basis)
		b._box("touw", null, arm + Vector3.DOWN * 0.25, Vector3(0.004, 0.5, 0.004), _xf.basis)
		var bob := MeshInstance3D.new()
		var sm := SphereMesh.new()
		sm.radius = 0.035
		sm.height = 0.07
		bob.mesh = sm
		bob.material_override = _metal_mat()
		bob.position = arm + Vector3.DOWN * 0.52
		_node.add_child(bob)
		# voeding met knoppen
		b._box("digibord", null, _xf * Vector3(a0 + 0.4, 1.0, s0 + 1.3), Vector3(0.22, 0.16, 0.3), _xf.basis)
	else:
		_glassware(_xf * Vector3(a0 + 0.45, 0.92, s1 - 0.6), 5)
	# kruk erachter
	var ks := s0 + 1.2
	_stool(_xf * Vector3(a0 - 0.4, 0, ks))


## Plek voor het bureau of de demonstratietafel voorin: rechtsvoor, tenzij daar de loopruimte
## van een deur ligt; dan linksvoor. Geeft [s0, s1].
func _front_span(a0: float, a1: float, length: float) -> Array:
	var s1 := _S - 0.35
	if _desk_side == "left":
		return [0.35, 0.35 + length]
	if _desk_side == "right" or _clear(Rect2(a0 - 0.6, s1 - length, a1 - a0 + 0.6, length)):
		return [s1 - length, s1]
	return [0.35, 0.35 + length]


## Labtafels in rijen met spoelbakken, gaskranen en krukken.
func _lab_benches(rows: int, first: float, pitch: float, spans: Array, dw: float) -> void:
	for r in rows:
		var a := first + r * pitch
		for sp in spans:
			var s0: float = sp[0] - 0.04
			var s1: float = sp[1] + 0.04
			# geen labtafel (met krukken) voor een deur
			if not _clear(Rect2(a - 0.33, s0, 1.15, s1 - s0)):
				continue
			_rb("labtafel_blad", _body, a - 0.33, a + 0.33, 0.86, 0.9, s0, s1)
			_rb("labtafel_kast", _body, a - 0.3, a + 0.25, 0.06, 0.86, s0 + 0.03, s1 - 0.03)
			_rb("plint", null, a - 0.27, a + 0.22, 0.0, 0.06, s0 + 0.06, s1 - 0.06)
			# opstand met gaskranen aan de bordkant
			_rb("labtafel_kast", null, a - 0.33, a - 0.25, 0.9, 1.02, s0, s1)
			var n := int(round((s1 - s0) / dw))
			for k in n:
				var ss := s0 + (k + 0.5) * (s1 - s0) / n
				_rb("gaskraan", null, a - 0.25, a - 0.22, 0.94, 0.98, ss - 0.025, ss + 0.025)
				_rb("kunststof_rood", null, a - 0.25, a - 0.23, 0.95, 0.97, ss + 0.04, ss + 0.07)
				_stool(_xf * Vector3(a + 0.62, 0, ss))
			# kleine spoelbak per groep
			var sm := (s0 + s1) * 0.5
			_rb("rvs", null, a - 0.22, a + 0.05, 0.85, 0.905, sm - 0.14, sm + 0.14)
			_rb("spot_zwart", null, a - 0.19, a + 0.02, 0.86, 0.907, sm - 0.11, sm + 0.11)
			_faucet(_xf * Vector3(a - 0.27, 1.02, sm), _xf.basis * Basis(Vector3.UP, -PI * 0.5))
			if _rng.randf() < 0.45:
				_glassware(_xf * Vector3(a + 0.1, 0.9, s0 + 0.25), _rng.randi_range(1, 3))


## Kruk met zitting, poot en voetring.
func _stool(p: Vector3) -> void:
	b._box("bureaustoel", null, p + Vector3.UP * 0.62, Vector3(0.34, 0.04, 0.34))
	b._box("radiator", null, p + Vector3.UP * 0.31, Vector3(0.04, 0.6, 0.04))
	b._box("radiator", null, p + Vector3.UP * 0.25, Vector3(0.3, 0.02, 0.03))
	b._box("radiator", null, p + Vector3.UP * 0.25, Vector3(0.03, 0.02, 0.3))
	b._box("radiator", null, p + Vector3.UP * 0.015, Vector3(0.36, 0.03, 0.36))
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(0.34, 0.64, 0.34)
	cs.shape = shape
	cs.position = p + Vector3.UP * 0.32
	_body.add_child(cs)


## Zwanenhalskraan; basis kijkt met -z in de richting van de uitloop.
func _faucet(p: Vector3, basis: Basis) -> void:
	b._box("rvs", null, p + basis * Vector3(0, 0.15, 0), Vector3(0.025, 0.3, 0.025), basis)
	b._box("rvs", null, p + basis * Vector3(0, 0.3, -0.08), Vector3(0.025, 0.025, 0.18), basis)
	b._box("rvs", null, p + basis * Vector3(0, 0.25, -0.16), Vector3(0.022, 0.1, 0.022), basis)


## Bekerglazen en erlenmeyers met wat vloeistof erin.
func _glassware(p: Vector3, count: int) -> void:
	var glass := b.glass_material()
	var liquids := [Color(0.2, 0.7, 0.35, 0.6), Color(0.85, 0.5, 0.1, 0.6), Color(0.3, 0.45, 0.9, 0.6), Color(0.75, 0.1, 0.15, 0.6)]
	for i in count:
		var q := p + _xf.basis * Vector3(_rng.randf_range(-0.12, 0.12), 0, i * 0.16)
		var flask := _rng.randf() < 0.5
		var gm := CylinderMesh.new()
		gm.height = 0.16 if flask else 0.12
		gm.top_radius = 0.018 if flask else 0.04
		gm.bottom_radius = 0.06 if flask else 0.04
		gm.radial_segments = 12
		gm.rings = 1
		var g := MeshInstance3D.new()
		g.mesh = gm
		g.material_override = glass
		g.position = q + Vector3.UP * gm.height * 0.5
		g.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_node.add_child(g)
		var lm := CylinderMesh.new()
		lm.height = 0.05
		lm.top_radius = 0.045 if flask else 0.036
		lm.bottom_radius = 0.055 if flask else 0.036
		lm.radial_segments = 12
		lm.rings = 1
		var l := MeshInstance3D.new()
		l.mesh = lm
		var mat := StandardMaterial3D.new()
		mat.albedo_color = liquids[_rng.randi() % liquids.size()]
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.roughness = 0.1
		l.material_override = mat
		l.position = q + Vector3.UP * 0.027
		_node.add_child(l)


## Zuurkast: onderkast, werkblad, glazen schuifraam, kap met afzuiging.
func _fume_hood(wall: String, c: float) -> void:
	var xf := _wall_xf(wall, c, 0.0, 0.0)
	var w := 1.5
	_xb("labtafel_kast", _body, xf, Vector3(0, 0.45, 0.4), Vector3(w, 0.9, 0.78))
	_xb("labtafel_blad", null, xf, Vector3(0, 0.92, 0.4), Vector3(w, 0.04, 0.8))
	_xb("labtafel_kast", _body, xf, Vector3(-w * 0.5 + 0.04, 1.65, 0.4), Vector3(0.08, 1.45, 0.8))
	_xb("labtafel_kast", _body, xf, Vector3(w * 0.5 - 0.04, 1.65, 0.4), Vector3(0.08, 1.45, 0.8))
	_xb("labtafel_kast", null, xf, Vector3(0, 1.65, 0.03), Vector3(w, 1.45, 0.04))
	_xb("labtafel_kast", _body, xf, Vector3(0, 2.5, 0.4), Vector3(w, 0.35, 0.8))
	_xb("nachtglas", null, xf, Vector3(0, 1.55, 0.78), Vector3(w - 0.16, 0.95, 0.015))
	_xb("bord_lijst", null, xf, Vector3(0, 1.05, 0.79), Vector3(w - 0.16, 0.04, 0.04))
	_xb("radiator", null, xf, Vector3(0.35, 2.95, 0.35), Vector3(0.2, 0.6 if _H > 3.6 else 0.3, 0.2))
	_col_box(xf, Vector3(0, 1.55, 0.78), Vector3(w - 0.16, 0.95, 0.04))
	var gw := xf * Vector3(-0.3, 0.94, 0.4)
	_glassware(gw, 2)


## Open stalen rek met gekleurde bakken en bruine flessen.
func _bin_rack(wall: String, c: float) -> void:
	var xf := _wall_xf(wall, c, 0.0, 0.0)
	var w := 1.5
	for x: float in [-w * 0.5, w * 0.5]:
		_xb("radiator", null, xf, Vector3(x, 1.0, 0.25), Vector3(0.03, 2.0, 0.45))
	_col_box(xf, Vector3(0, 1.0, 0.25), Vector3(w, 2.0, 0.48))
	var bins := ["bak_blauw", "bak_geel", "bak_rood", "bak_grijs"]
	for k in 4:
		var y := 0.15 + k * 0.5
		_xb("radiator", null, xf, Vector3(0, y, 0.25), Vector3(w, 0.025, 0.45))
		if k == 3:
			# flessen op de bovenste plank
			for f in 7:
				var bottle := MeshInstance3D.new()
				var cm := CylinderMesh.new()
				cm.top_radius = 0.025
				cm.bottom_radius = 0.045
				cm.height = 0.22
				cm.radial_segments = 10
				cm.rings = 1
				bottle.mesh = cm
				bottle.material_override = _color_mat(Color("#4a2a12") if f % 3 else Color("#d8d6cf"))
				bottle.transform = xf * Transform3D(Basis(), Vector3(-w * 0.5 + 0.15 + f * 0.2, y + 0.125, 0.25))
				_node.add_child(bottle)
			continue
		for n in 3:
			var bin: String = bins[(k + n + _rng.randi() % 2) % bins.size()]
			_xb(bin, null, xf, Vector3(-w * 0.5 + 0.27 + n * 0.48, y + 0.13, 0.25), Vector3(0.42, 0.24, 0.4))


## Kapstokrail met labjassen die je kunt aantrekken.
func _lab_coats(wall: String, c: float) -> void:
	var xf := _wall_xf(wall, c, 1.75, 0.0)
	_xb("stoel_hout", null, xf, Vector3(0, 0, 0.02), Vector3(1.4, 0.1, 0.03))
	for k in 5:
		var x := -0.56 + k * 0.28
		_xb("radiator", null, xf, Vector3(x, 0.0, 0.06), Vector3(0.02, 0.02, 0.07))
		if k == 2 and _rng.randf() < 0.4:
			continue
		var coat := LabCoat.new()
		_node.add_child(coat)
		coat.transform = Transform3D(xf.basis, xf * Vector3(x, 0.0, 0.08))


## Nooddouche aan het plafond met trekstang en groen bordje.
func _safety_shower(wall: String, c: float) -> void:
	var xf := _wall_xf(wall, c, 0.0, 0.0)
	_xb("radiator", null, xf, Vector3(0, (_H + 2.2) * 0.5, 0.08), Vector3(0.04, _H - 2.2, 0.04))
	_xb("radiator", null, xf, Vector3(0, 2.22, 0.3), Vector3(0.04, 0.04, 0.45))
	var head := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.04
	cm.bottom_radius = 0.16
	cm.height = 0.12
	head.mesh = cm
	head.material_override = _metal_mat()
	head.transform = xf * Transform3D(Basis(), Vector3(0, 2.14, 0.52))
	_node.add_child(head)
	_xb("radiator", null, xf, Vector3(0.14, 1.85, 0.52), Vector3(0.012, 0.7, 0.012))
	_xb("nood_groen", null, xf, Vector3(0.14, 1.48, 0.52), Vector3(0.1, 0.06, 0.02))
	_xb("nood_groen", null, xf, Vector3(0, 2.45, 0.006), Vector3(0.3, 0.3, 0.01))
	var l := _label("Nooddouche", 32, 0.0012, Color.WHITE, 0.3)
	l.transform = xf * Transform3D(Basis(), Vector3(0, 2.35, 0.013))
	_node.add_child(l)


func _first_door() -> Dictionary:
	for o in _open:
		if o.kind == "door":
			return o
	return {}


## Boekenkast; xf heeft zijn oorsprong onderaan het midden van de achterkant, z naar voren.
func _bookcase(xf: Transform3D, width: float, height: float, depth: float, shelves: int, both_sides := false, mat := "boekenkast") -> void:
	var front := depth if not both_sides else depth * 0.5
	var back := 0.0 if not both_sides else -depth * 0.5
	var mid := (front + back) * 0.5
	_xb(mat, null, xf, Vector3(-width * 0.5 + 0.01, height * 0.5, mid), Vector3(0.025, height, front - back))
	_xb(mat, null, xf, Vector3(width * 0.5 - 0.01, height * 0.5, mid), Vector3(0.025, height, front - back))
	_xb(mat, null, xf, Vector3(0, height - 0.012, mid), Vector3(width, 0.025, front - back))
	_xb(mat, null, xf, Vector3(0, 0.05, mid), Vector3(width, 0.1, front - back))
	_xb(mat, null, xf, Vector3(0, height * 0.5, back + 0.008), Vector3(width, height, 0.015))
	_col_box(xf, Vector3(0, height * 0.5, mid), Vector3(width, height, front - back))
	var gap := (height - 0.12) / shelves
	for k in shelves:
		var y := 0.1 + k * gap
		if k > 0:
			_xb(mat, null, xf, Vector3(0, y, mid), Vector3(width - 0.03, 0.02, front - back))
		for side: float in ([1.0, -1.0] if both_sides else [1.0]):
			var sxf := xf
			if side < 0.0:
				sxf = xf * Transform3D(Basis(Vector3.UP, PI), Vector3.ZERO)
			var origin := Vector3(-width * 0.5 + 0.03, y + 0.01, 0.017 if not both_sides else 0.012)
			_fill_shelf(sxf, origin, width - 0.06, gap - 0.05, (front - back) * (0.8 if not both_sides else 0.42))


## Rij boeken op een plank; xf/origin zoals bij _bookcase, boeken lopen langs +x.
func _fill_shelf(xf: Transform3D, origin: Vector3, length: float, room_h: float, depth: float) -> void:
	var x := 0.0
	var palette := [Color("#7a1f1f"), Color("#1f3a5f"), Color("#2f4f2f"), Color("#8a6d3b"), Color("#3b3b3b"), Color("#c9b37a"), Color("#5a2e4a"), Color("#a0522d"), Color("#d8d2c4"), Color("#24434f")]
	while x < length - 0.03:
		if _rng.randf() < 0.05:
			x += _rng.randf_range(0.05, 0.2)
			continue
		var t := _rng.randf_range(0.018, 0.05)
		if x + t > length:
			break
		var h := minf(room_h, _rng.randf_range(0.17, 0.3))
		var dd := minf(depth, _rng.randf_range(0.13, 0.22))
		var lean := 0.0
		if _rng.randf() < 0.04:
			lean = _rng.randf_range(0.15, 0.3)
		var basis := xf.basis * Basis(Vector3(0, 0, 1), lean) * Basis.from_scale(Vector3(t, h, dd))
		var pos := xf * (origin + Vector3(x + t * 0.5 + lean * h * 0.5, h * 0.5 * cos(lean), dd * 0.5))
		_books_xf.append(Transform3D(basis, pos))
		var col: Color = palette[_rng.randi() % palette.size()]
		_books_col.append(col.darkened(_rng.randf_range(0.0, 0.35)))
		x += t + 0.002 + lean * h * 0.6


func _commit_books() -> void:
	if _books_xf.is_empty():
		return
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	var bm := BoxMesh.new()
	bm.size = Vector3.ONE
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.roughness = 0.8
	bm.material = mat
	mm.mesh = bm
	mm.instance_count = _books_xf.size()
	for i in _books_xf.size():
		mm.set_instance_transform(i, _books_xf[i])
		mm.set_instance_color(i, _books_col[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.name = "Boeken"
	mmi.multimesh = mm
	_node.add_child(mmi)
	_books_xf.clear()
	_books_col = PackedColorArray()


## Gipsen borstbeeld: borst, schouders, hals en hoofd.
func _bust(p: Vector3, basis: Basis) -> void:
	var gips := _color_mat(Color(0.9, 0.88, 0.83))
	var chest := Humanoid.tube([Vector4(0.0, 0.17, 0.11, 0.0), Vector4(0.12, 0.2, 0.12, 0.0), Vector4(0.24, 0.16, 0.1, 0.0), Vector4(0.3, 0.06, 0.05, 0.0)], 14)
	var mi := MeshInstance3D.new()
	mi.mesh = chest
	mi.material_override = gips
	mi.transform = Transform3D(basis, p)
	_node.add_child(mi)
	var head := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.1
	sm.height = 0.25
	head.mesh = sm
	head.material_override = gips
	head.transform = Transform3D(basis, p + Vector3.UP * 0.42)
	_node.add_child(head)
	var neck := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.045
	cm.bottom_radius = 0.055
	cm.height = 0.12
	neck.mesh = cm
	neck.material_override = gips
	neck.transform = Transform3D(basis, p + Vector3.UP * 0.31)
	_node.add_child(neck)


func _globe(p: Vector3) -> void:
	b._box("stoel_hout", null, p + Vector3.UP * 0.02, Vector3(0.16, 0.04, 0.16))
	b._box("radiator", null, p + Vector3.UP * 0.12, Vector3(0.015, 0.18, 0.015))
	var g := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.15
	sm.height = 0.3
	g.mesh = sm
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = _map_tex(false)
	mat.roughness = 0.4
	g.material_override = mat
	g.position = p + Vector3.UP * 0.36
	g.rotation = Vector3(0.41, 0.8, 0)
	_node.add_child(g)


# ================================================================= mediatheek

## Mediatheek, precies naar de foto's 32 en 43 tot 46:
## - blauwgrijs linoleum, met lichtgeel hout onder en tussen de kasten;
## - lijnen witte open boekenkasten (2,2 m) met vierkante pijlers tot het plafond: fel oranje,
##   en lichtblauwe of lichtgroene pijlers met een nis waarin een gipsen buste staat;
## - de muur zonder ramen is de oude bakstenen gevel met een lichte stenen band en raampjes,
##   met donkerblauwe kasten ervoor;
## - twee lange lichthouten leestafels, één onderbroken door een wit blok, stoelen met
##   lichthouten zitting en rug op verchroomde poten; een witte balie met boeken en stoelen ervoor;
##   vitrinekasten met bustes erop en schilderijen erboven;
## - langs de glazen pui (rolgordijnen half omlaag) een verhoging met een oranjebruine houten
##   vloer en een lichthouten rand, met witte hoekige tafels op chromen poten, een lange witte
##   tafel langs de ramen, een bordeauxrode en een roestbruine bank, een witte vakkenkast en een
##   wand van lichthouten lamellen;
## - een glazen kamer met een liggende sfinx naast de verhoging;
## - lichtgele verlaagde plafondranden met inbouwspots. Geen computers.
func library(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	var front := "west" if float(rc[2]) >= float(rc[3]) else "north"
	_begin(room, level, node, elev, front, "Mediatheek", 2.0)
	_rng.seed = hash(String(room.get("id", "mediatheek")))
	# de lange muur met de meeste ramen is de glazen pui; de andere is de oude gevel
	var win_wall := "right"
	var most := -1
	for wall in ["left", "right"]:
		var n := 0
		for o in _open:
			if o.wall == wall and o.kind == "window":
				n += 1
		if n > most:
			most = n
			win_wall = wall
	var old_wall := "left" if win_wall == "right" else "right"
	# s gemeten vanaf de oude gevel (0) naar de pui (_S)
	_lib_flip = old_wall != "left"
	var chairs: Array = []
	_rb("vloer_blauwgrijs", null, 0.0, _D, 0.0, 0.01, 0.0, _S)

	# --- oude bakstenen gevel met een stenen band, raampjes en donkerblauwe kasten ervoor
	for seg in _runs(old_wall, 0.0, _H - 0.1):
		var c0: float = seg[0]
		var c1: float = seg[1]
		var xf := _wall_xf(old_wall, (c0 + c1) * 0.5, 0.0)
		_xb("baksteen_oud", null, xf, Vector3(0, _H * 0.5, 0.02), Vector3(c1 - c0, _H, 0.04))
		_xb("sokkel_steen", null, xf, Vector3(0, 2.45, 0.06), Vector3(c1 - c0, 0.16, 0.06))
		var k := 0
		var c := c0 + 2.0
		while c < c1 - 1.5:
			var wxf := _wall_xf(old_wall, c, 0.0)
			_xb("kozijn", null, wxf, Vector3(0, 3.3, 0.05), Vector3(1.1, 1.3, 0.04))
			_xb("lichtstraat", null, wxf, Vector3(0, 3.3, 0.075), Vector3(0.94, 1.14, 0.01))
			_xb("kozijn", null, wxf, Vector3(0, 3.3, 0.08), Vector3(0.05, 1.14, 0.02))
			c += 4.5 + 1.5 * (k % 2)
			k += 1
	for seg in _runs(old_wall, 0.0, 2.2, 0.5):
		var c0: float = seg[0]
		var c1: float = minf(seg[1], _D * 0.55)
		var c := c0 + 0.55
		while c + 0.5 < c1:
			_bookcase(_wall_xf(old_wall, c, 0.0, 0.06), 1.0, 2.1, 0.34, 6, false, "kast_blauw")
			c += 1.02

	# --- lijnen witte open boekenkasten met pijlers, lichtgeel hout eronder en ertussen
	var st0 := 3.0
	var st1 := _D * 0.55
	var lines: Array = [_sw(2.0), _sw(4.0), _sw(6.0)]
	_rb("vloer_geelhout", null, st0 - 0.4, st1 + 0.4, 0.01, 0.015, minf(lines[0], lines[2]) - 0.9, maxf(lines[0], lines[2]) + 0.9)
	var colors := ["pijler_blauw", "pijler_groen"]
	for li in lines.size():
		var ls: float = lines[li]
		var a := st0 + li * 0.9
		var idx := 0
		while a + 1.8 <= st1:
			# kast van twee vakken, dubbelzijdig, langs a
			if _clear(Rect2(a, ls - 0.4, 1.8, 0.8)):
				var xf := Transform3D(_xf.basis, _xf * Vector3(a + 0.9, 0, ls))
				_bookcase(xf, 1.8, 2.2, 0.6, 6, true, "boekenkast_wit")
			a += 1.8
			var pc := a + 0.3
			if pc + 0.3 > st1 or not _clear(Rect2(pc - 0.35, ls - 0.35, 0.7, 0.7)):
				a += 1.4
				continue
			if li == 0 or idx % 3 != 1:
				_rb("pijler_oranje", _body, pc - 0.28, pc + 0.28, 0.0, _H, ls - 0.28, ls + 0.28)
			else:
				# pijler met een nis: gekleurd blok onder, buste in de nis, gekleurd blok erboven
				var col: String = colors[(idx / 3) % 2]
				_rb(col, _body, pc - 0.3, pc + 0.3, 0.0, 1.15, ls - 0.3, ls + 0.3)
				_rb(col, null, pc - 0.3, pc + 0.3, 2.05, 2.9, ls - 0.3, ls + 0.3)
				_rb("boekenkast_wit", null, pc - 0.29, pc + 0.29, 1.15, 2.05, ls - 0.29 if li % 2 == 1 else ls - 0.05, ls + 0.05 if li % 2 == 1 else ls + 0.29)
				_bust(_xf * Vector3(pc, 1.15, ls), _xf.basis * Basis(Vector3.UP, PI * 0.5 if old_wall == "left" else -PI * 0.5))
			a = pc + 0.3
			idx += 1
			# een smal pad na elke drie kasten (foto 43: bijna elke ruimte is een kast)
			if idx % 3 == 0:
				a += 1.0
	# een kast haaks op het eind van elke lijn
	for ls: float in lines:
		var a := st1 + 0.5
		if _clear(Rect2(a - 0.4, minf(ls, _sw(4.2)) , 0.8, 1.8)):
			var mid := (ls + _sw(4.2)) * 0.5
			var xf := Transform3D(_xf.basis * Basis(Vector3.UP, PI * 0.5), _xf * Vector3(a, 0, mid))
			_bookcase(xf, 1.4, 2.2, 0.6, 6, true, "boekenkast_wit")

	# --- vitrinekasten met bustes erop tegen de voormuur, schilderijen erboven
	var vit := 0
	for seg in _runs("front", 0.0, 2.6, 0.7):
		var c := float(seg[0]) + 0.7
		while c + 0.6 < float(seg[1]) and vit < 4:
			var xf := _wall_xf("front", c, 0.0)
			_xb("eiken", _body, xf, Vector3(0, 0.45, 0.25), Vector3(1.1, 0.9, 0.5))
			_xb("eiken", null, xf, Vector3(0, 1.95, 0.25), Vector3(1.1, 0.04, 0.5))
			_xb("nachtglas", null, xf, Vector3(0, 1.42, 0.49), Vector3(1.06, 1.0, 0.01))
			_col_box(xf, Vector3(0, 1.42, 0.25), Vector3(1.1, 1.0, 0.5))
			for k in 2:
				var p := xf * Vector3(-0.3 + k * 0.6, 0.92, 0.25)
				for q in 6:
					b._box("schrift_%d" % (q % 3), null, p + xf.basis * Vector3(-0.12 + q * 0.05, 0.12, 0), Vector3(0.035, 0.24, 0.17), xf.basis)
			_bust(xf * Vector3(0, 1.97, 0.25), xf.basis)
			var pxf := _wall_xf("front", c, 2.75, 0.0)
			_xb("eiken", null, pxf, Vector3(0, 0, 0.015), Vector3(0.7, 0.85, 0.03))
			var mat := StandardMaterial3D.new()
			mat.albedo_texture = _painting_tex(vit + 3)
			_flat(pxf * Transform3D(Basis(), Vector3(0, 0, 0.026)), Vector2(0.6, 0.75), mat)
			vit += 1
			c += 1.6

	# --- witte balie met boeken, stoelen ervoor (foto 43)
	var ba := 2.0
	var bs := _sw(8.6)
	if _clear(Rect2(ba - 0.4, bs - 1.6, 1.6, 3.2)):
		_rb("werkblad_wit", _body, ba - 0.35, ba + 0.35, 0.0, 1.05, bs - 1.5, bs + 1.5)
		_rb("werkblad_wit", null, ba - 0.4, ba + 0.4, 1.05, 1.09, bs - 1.55, bs + 1.55)
		for k in 14:
			if _rng.randf() < 0.75:
				_rb("schrift_%d" % (k % 3), null, ba - 0.12, ba + 0.08, 1.09, 1.09 + _rng.randf_range(0.2, 0.26), bs - 1.4 + k * 0.2, bs - 1.37 + k * 0.2)
		_bust(_xf * Vector3(ba, 1.09, bs + 1.35), _xf.basis * Basis(Vector3.UP, PI * 0.5))
		for k in 5:
			chairs.append(_chair_at(ba + 0.75, bs - 1.2 + k * 0.6, 0.0))

	# --- twee lange lichthouten leestafels in een lijn, één met een wit blok ertussen
	var ta0 := 4.6
	for ts: float in [_sw(7.9), _sw(_S - 1.6)]:
		var with_block := ts == _sw(7.9)
		# met het witte blok: tafel, blok, tafel; de andere is één losse tafel (foto 44)
		var ta1 := minf(st1 - 0.4, ta0 + (7.8 if with_block else 3.2))
		if ta1 - ta0 < 3.0:
			break
		var a := ta0
		while a + 2.4 <= ta1:
			var la := minf(3.2, ta1 - a)
			if with_block and a > ta0:
				# wit blok op tafelhoogte, de tafels liggen ertegen
				if _clear(Rect2(a, ts - 0.5, 1.4, 1.0)):
					_rb("werkblad_wit", _body, a, a + 1.4, 0.0, 0.76, ts - 0.5, ts + 0.5)
				a += 1.4
				la = minf(3.2, ta1 - a)
				if la < 1.6:
					break
			if _clear(Rect2(a, ts - 1.1, la, 2.2)):
				_rb("tafel_hout", null, a, a + la, 0.73, 0.76, ts - 0.5, ts + 0.5)
				for la2: float in [a + 0.06, a + la - 0.06]:
					for ls2: float in [ts - 0.44, ts + 0.44]:
						_rb("chroom", null, la2 - 0.025, la2 + 0.025, 0.0, 0.73, ls2 - 0.025, ls2 + 0.025)
				_col_box(_xf, Vector3(a + la * 0.5, 0.38, ts), Vector3(la, 0.76, 1.0))
				var n := int(la / 0.75)
				for k in n:
					for sg: float in [-1.0, 1.0]:
						if _rng.randf() < 0.8:
							chairs.append(_chair_at(a + (k + 0.5) * la / n + _rng.randf_range(-0.06, 0.06), ts + sg * 0.75, (PI * 0.5 if sg > 0.0 else -PI * 0.5) + _rng.randf_range(-0.2, 0.2)))
			a += la

	# --- glazen kamer met een liggende sfinx, en de verhoging langs de pui
	var pd := minf(3.6, _S * 0.32)
	var ps := _sw(_S - pd)
	var p_in := _S - pd
	var gr0 := st1 + 0.6
	var gr1 := gr0 + 4.0
	var pa0 := gr1 + 0.15
	var pa1 := _D - 0.1
	if most > 0 and pa1 - pa0 > 5.0:
		# glazen kamer: stalen stijlen en glas aan de kant van de zaal en de verhoging
		var g_s0 := minf(_sw(p_in - 0.2), _sw(_S))
		var g_s1 := maxf(_sw(p_in - 0.2), _sw(_S))
		var inner := _sw(p_in - 0.2)
		_rb("nachtglas", null, gr0, gr1, 0.0, 2.8, inner - 0.01, inner + 0.01)
		_rb("nachtglas", null, gr1 - 0.01, gr1 + 0.01, 0.0, 2.8, g_s0, g_s1)
		_rb("frame_grijs", null, gr0, gr1, 2.8, _H, inner - 0.06, inner + 0.06)
		_rb("frame_grijs", null, gr1 - 0.06, gr1 + 0.06, 2.8, _H, g_s0, g_s1)
		var n := int((gr1 - gr0) / 1.0)
		for k in n + 1:
			var a := gr0 + k * (gr1 - gr0) / n
			_rb("frame_grijs", null, a - 0.03, a + 0.03, 0.0, 2.8, inner - 0.04, inner + 0.04)
		for k in 4:
			var s := lerpf(g_s0, g_s1, k / 3.0)
			_rb("frame_grijs", null, gr1 - 0.04, gr1 + 0.04, 0.0, 2.8, s - 0.03, s + 0.03)
		_col_box(_xf, Vector3((gr0 + gr1) * 0.5, 1.4, inner), Vector3(gr1 - gr0, 2.8, 0.1))
		_col_box(_xf, Vector3(gr1, 1.4, (g_s0 + g_s1) * 0.5), Vector3(0.1, 2.8, g_s1 - g_s0))
		_keep_clear.append(Rect2(gr0 - 0.3, g_s0 - 0.3, gr1 - gr0 + 0.6, g_s1 - g_s0 + 0.6))
		_sphinx(_xf * Vector3((gr0 + gr1) * 0.5, 0, (g_s0 + g_s1) * 0.5), _xf.basis * Basis(Vector3.UP, PI * 0.5))
		# klok boven de glazen wand
		var cxf := Transform3D(_xf.basis * Basis(Vector3.UP, -PI * 0.5 if old_wall == "left" else PI * 0.5), _xf * Vector3((gr0 + gr1) * 0.5, 3.1, inner + (0.07 if old_wall == "right" else -0.07)))
		var rim := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.18
		cm.bottom_radius = 0.18
		cm.height = 0.05
		rim.mesh = cm
		rim.material_override = _color_mat(Color("#2a2420"))
		rim.transform = cxf * Transform3D(Basis(Vector3.RIGHT, PI * 0.5), Vector3.ZERO)
		_node.add_child(rim)

		# verhoging: oranjebruine houten vloer met een lichthouten rand
		var ph := 0.25
		var s0 := minf(ps, _sw(_S))
		var s1 := maxf(ps, _sw(_S))
		_rb("vloer_oranjehout", _body, pa0, pa1, 0.0, ph, s0, s1)
		_rb("paneel_hout", null, pa0, pa1, 0.0, ph + 0.004, ps - 0.06, ps + 0.06)
		_rb("paneel_hout", null, pa0 - 0.06, pa0 + 0.06, 0.0, ph + 0.004, s0, s1)
		_keep_clear.append(Rect2(pa0, s0, pa1 - pa0, s1 - s0))
		var into := -1.0 if old_wall == "left" else 1.0   # van de pui de zaal in, langs s
		var win_s := _sw(_S - 0.5)
		# lange witte tafel langs de ramen met stoelen aan de zaalkant
		var lt1 := pa0 + minf(5.0, (pa1 - pa0) * 0.45)
		_white_table((pa0 + 0.5 + lt1) * 0.5, win_s, ph, lt1 - pa0 - 0.5, 0.75)
		var nlt := int((lt1 - pa0 - 0.5) / 0.8)
		for k in nlt:
			var t := _chair_at(pa0 + 0.5 + (k + 0.5) * (lt1 - pa0 - 0.5) / nlt, win_s + into * 0.7, PI * 0.5 if into > 0.0 else -PI * 0.5)
			t.origin.y += ph
			chairs.append(t)
		# twee witte hoekige tafels die samen een driehoek maken (foto 45)
		var ca := pa0 + 2.2
		var cs := _sw(_S - pd * 0.55)
		for k in 2:
			var ang := 0.55 * (1.0 if k == 0 else -1.0)
			var tb := _xf.basis * Basis(Vector3.UP, ang)
			var c := _xf * Vector3(ca + k * 0.85, 0, cs)
			b._box("tafel_wit", null, c + Vector3.UP * (ph + 0.735), Vector3(1.6, 0.03, 0.75), tb)
			for lx: float in [-0.72, 0.72]:
				for lz: float in [-0.3, 0.3]:
					b._box("chroom", null, c + tb * Vector3(lx, ph + 0.36, lz), Vector3(0.05, 0.72, 0.05), tb)
			var cs2 := CollisionShape3D.new()
			var sh := BoxShape3D.new()
			sh.size = Vector3(1.6, 0.75, 0.75)
			cs2.shape = sh
			cs2.transform = Transform3D(tb, c + Vector3.UP * (ph + 0.375))
			_body.add_child(cs2)
			for side: float in [-1.0, 1.0]:
				var q := c + tb * Vector3(0.3 * side, 0, side * 0.75)
				var t := Transform3D(Basis.looking_at(c - q, Vector3.UP), q + Vector3.UP * ph)
				chairs.append(t)
		# banken: roestbruin en bordeauxrood, een witte vakkenkast tegen de lamellenwand
		var sa := pa1 - 2.6
		for k in 2:
			var mat := "bank_roest" if k == 0 else "bank_bordeaux"
			var bsx := _sw(_S - pd * (0.3 + 0.45 * k))
			var bl := 1.8 if k == 0 else 2.3
			var a0 := sa - 0.5 * k
			_rb(mat, _body, a0 - bl * 0.5, a0 + bl * 0.5, ph, ph + 0.42, bsx - 0.42, bsx + 0.42)
			_rb(mat, null, a0 - bl * 0.5, a0 + bl * 0.5, ph + 0.42, ph + 0.82, bsx + into * 0.32 - 0.12, bsx + into * 0.32 + 0.12)
			for e: float in [a0 - bl * 0.5 + 0.1, a0 + bl * 0.5 - 0.1]:
				_rb(mat, null, e - 0.1, e + 0.1, ph + 0.42, ph + 0.66, bsx - 0.42, bsx + 0.42)
		var cube_s := _sw(_S - pd * 0.5)
		var cxf2 := _wall_xf("back", cube_s, 0.0)
		cxf2.origin.y += ph
		_xb("boekenkast_wit", _body, cxf2, Vector3(0, 0.58, 0.2), Vector3(1.1, 1.16, 0.4))
		for r in 3:
			for q in 3:
				_xb("kastjes_voeg", null, cxf2, Vector3(-0.37 + q * 0.37, 0.2 + r * 0.38, 0.39), Vector3(0.32, 0.33, 0.02))
				if _rng.randf() < 0.7:
					_xb("schrift_%d" % ((r + q) % 3), null, cxf2, Vector3(-0.37 + q * 0.37, 0.18 + r * 0.38, 0.3), Vector3(0.26, 0.26, 0.12))
		# glazen pui langs de verhoging en de glazen kamer: de muurdelen tussen de ramen krijgen
		# glas (licht overdag op, net als de ramen) en alles krijgt witte stijlen en een regel
		b._mat_cache["nachtglas@pui%.2f" % _elev] = b._material("lichtstraat", _elev)
		var pu0 := gr0
		for seg in _runs(win_wall, 0.3, 2.6):
			var c0: float = maxf(seg[0], pu0)
			var c1: float = seg[1]
			if c1 - c0 < 0.1:
				continue
			var xf := _wall_xf(win_wall, (c0 + c1) * 0.5, 0.0)
			_xb("lichtstraat", null, xf, Vector3(0, (0.3 + _H - 0.25) * 0.5, 0.015), Vector3(c1 - c0, _H - 0.55, 0.01))
		var pxf := _wall_xf(win_wall, (pu0 + _D) * 0.5, 0.0)
		_xb("kozijn", null, pxf, Vector3(0, 2.9, 0.04), Vector3(_D - pu0, 0.08, 0.06))
		_xb("kozijn", null, pxf, Vector3(0, _H - 0.28, 0.04), Vector3(_D - pu0, 0.08, 0.06))
		var nm := int((_D - pu0) / 0.9)
		for k in nm + 1:
			var c := pu0 + k * (_D - pu0) / nm
			_xb("kozijn", null, _wall_xf(win_wall, c, 0.0), Vector3(0, _H * 0.5, 0.045), Vector3(0.07, _H, 0.07))
		# rolgordijnen half omlaag voor de ramen van de pui
		for o in _open:
			if o.wall != win_wall or o.kind != "window":
				continue
			var top: float = o.y1
			var drop := (top - float(o.y0)) * 0.45
			var wxf := _wall_xf(win_wall, o.c, 0.0)
			_xb("kastjes_wit", null, wxf, Vector3(0, top + 0.04, 0.06), Vector3(o.half * 2.0 + 0.1, 0.08, 0.08))
			_xb("rolgordijn", null, wxf, Vector3(0, top - drop * 0.5, 0.06), Vector3(o.half * 2.0 + 0.04, drop, 0.01))
	# lamellenwand van licht hout tegen de achtermuur, alleen achter de verhoging
	var lam0 := minf(_sw(_S - pd - 0.6), _sw(_S))
	var lam1 := maxf(_sw(_S - pd - 0.6), _sw(_S))
	for seg in _runs("back", 0.0, 3.2):
		var c0: float = maxf(seg[0], lam0)
		var c1: float = minf(seg[1], lam1)
		if c1 - c0 < 1.0:
			continue
		var xf := _wall_xf("back", (c0 + c1) * 0.5, 0.0)
		var hgt := minf(3.2, _H - 0.4)
		_xb("tijdlijn", null, xf, Vector3(0, hgt * 0.5, 0.005), Vector3(c1 - c0, hgt, 0.01))
		var n := int(hgt / 0.06)
		for k in n:
			_xb("paneel_hout", null, xf, Vector3(0, (k + 0.5) * hgt / n, 0.02), Vector3(c1 - c0, 0.04, 0.025))
	# lichtgele verlaagde plafondranden met inbouwspots boven de kastlijnen en de verhoging
	var bands: Array = [[st0 - 0.6, st1 + 0.6, _sw(0.9)], [st0 - 0.6, st1 + 0.6, _sw(7.0)], [pa0, _D, _sw(_S - pd - 0.4)]]
	for bd in bands:
		var a0: float = bd[0]
		var a1: float = bd[1]
		var bsc: float = bd[2]
		_rb("soffiet_geel", null, a0, a1, _H - 0.4, _H, bsc - 0.5, bsc + 0.5)
		var n := int((a1 - a0) / 1.6)
		for k in n:
			_rb("lichtkoepel", null, a0 + (k + 0.5) * (a1 - a0) / n - 0.06, a0 + (k + 0.5) * (a1 - a0) / n + 0.06, _H - 0.405, _H - 0.4, bsc - 0.06, bsc + 0.06)
	_wood_chairs(chairs, "chroom")
	_end()


## Afstand d vanaf de oude gevel van de mediatheek, als s.
func _sw(d: float) -> float:
	return _S - d if _lib_flip else d


## Liggende sfinx van gips: leeuwenlijf, voorpoten, hoofd met hoofddoek. basis -z is de kop.
func _sphinx(p: Vector3, basis: Basis) -> void:
	b._box("sokkel_steen", null, p + Vector3.UP * 0.2, Vector3(0.9, 0.4, 2.2), basis)
	_blob("gips", p + Vector3.UP * 0.62 + basis * Vector3(0, 0, 0.25), Vector3(0.32, 0.25, 0.7), basis)
	for sg: float in [-1.0, 1.0]:
		_blob("gips", p + Vector3.UP * 0.48 + basis * Vector3(sg * 0.17, 0, -0.55), Vector3(0.09, 0.07, 0.4), basis)
	_blob("gips", p + Vector3.UP * 0.98 + basis * Vector3(0, 0, -0.45), Vector3(0.17, 0.2, 0.16), basis)
	_blob("gips", p + Vector3.UP * 0.85 + basis * Vector3(0, 0, -0.38), Vector3(0.26, 0.2, 0.08), basis)
	_col_box(Transform3D(basis, p), Vector3(0, 0.6, 0), Vector3(0.9, 1.2, 2.2))


## Witte tafel op stalen poten (a, s in het midden, y = vloerhoogte), da langs a en ds langs s.
func _white_table(a: float, s: float, y: float, da: float, ds: float) -> void:
	_rb("tafel_wit", null, a - da * 0.5, a + da * 0.5, y + 0.72, y + 0.75, s - ds * 0.5, s + ds * 0.5)
	for la: float in [a - da * 0.5 + 0.06, a + da * 0.5 - 0.06]:
		for ls: float in [s - ds * 0.5 + 0.06, s + ds * 0.5 - 0.06]:
			_rb("chroom", null, la - 0.02, la + 0.02, y, y + 0.72, ls - 0.02, ls + 0.02)
	_col_box(_xf, Vector3(a, y + 0.375, s), Vector3(da, 0.75, ds))


# ----------------------------------------------------------------- drama en overleg

## Dramalokaal: een lege vloer om te spelen, een zwart toneelgordijn langs de achtermuur, een
## spiegelwand langs een zijmuur en stoelen langs de andere zijmuur, een stapel in een hoek.
func _drama_room() -> void:
	for seg in _runs("back", 0.0, _H - 0.25, 0.45):
		var c0: float = seg[0]
		var c1: float = seg[1]
		if c1 - c0 < 1.0:
			continue
		var xf := _wall_xf("back", (c0 + c1) * 0.5, 0.0)
		var ln := c1 - c0
		var h := minf(_H - 0.3, 3.4)
		_xb("frame_donker", null, xf, Vector3(0, h + 0.03, 0.15), Vector3(ln, 0.04, 0.04))
		var n := int(ln / 0.16)
		for k in n:
			_xb("doek_zwart", null, xf, Vector3(-ln * 0.5 + (k + 0.5) * ln / n, h * 0.5 + 0.01, 0.1 + 0.05 * (k % 2)), Vector3(ln / n + 0.03, h, 0.05))
		_col_box(xf, Vector3(0, h * 0.5, 0.13), Vector3(ln, h, 0.2))
	var chair_wall := ""
	for wall in ["left", "right"]:
		var done := false
		for seg in _runs(wall, 0.3, 2.3, 0.25):
			var c0: float = seg[0]
			var c1: float = seg[1]
			if c1 - c0 < 1.5:
				continue
			var xf := _wall_xf(wall, (c0 + c1) * 0.5, 0.0)
			_xb("spiegel", null, xf, Vector3(0, 1.3, 0.012), Vector3(c1 - c0 - 0.1, 2.0, 0.012))
			_xb("chroom", null, xf, Vector3(0, 0.29, 0.02), Vector3(c1 - c0 - 0.06, 0.03, 0.03))
			_xb("chroom", null, xf, Vector3(0, 2.31, 0.02), Vector3(c1 - c0 - 0.06, 0.03, 0.03))
			done = true
		if done:
			chair_wall = "right" if wall == "left" else "left"
			break
	if chair_wall == "":
		chair_wall = "left"
	var xfs: Array = []
	for seg in _runs(chair_wall, 0.0, 1.0, 0.8):
		var c := float(seg[0]) + 0.3
		while c < float(seg[1]) - 0.3:
			var p := _wall_xf(chair_wall, c, 0.0, 0.35)
			xfs.append(Transform3D(p.basis * Basis(Vector3.UP, PI), p.origin))
			c += 0.55
	# stapel stoelen in een achterhoek
	var corner := Vector2(_D - 0.6, 0.6 if chair_wall == "right" else _S - 0.6)
	if _clear(Rect2(corner.x - 0.35, corner.y - 0.35, 0.7, 0.7)):
		for k in 5:
			var t := _chair_at(corner.x, corner.y, PI)
			t.origin.y += k * 0.07
			xfs.append(t)
	_wood_chairs(xfs, "frame_grijs")
	_poster_somewhere(Color("#1d1d1f"), "TONEEL", "Opkomst links.\nAfgang rechts.\nNooit je rug naar de zaal.", 0.9, 0.65, Color("#e9e6dd"))


## Kleine overlegkamer (type "meeting_room"): alleen een ronde tafel met drie stoelen.
func meeting_room(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	office(room, level, node, elev)


func _meeting_table() -> void:
	var r := clampf(minf(_D, _S) * 0.17, 0.45, 0.7)
	var a := _D * 0.5
	var s := _S * 0.5
	var p := _xf * Vector3(a, 0, s)
	var cm := CylinderMesh.new()
	cm.top_radius = r
	cm.bottom_radius = r
	cm.height = 0.03
	cm.radial_segments = 24
	cm.rings = 1
	_prim("tafel_wit", cm, Transform3D(Basis(), p + Vector3.UP * 0.735))
	b._box("chroom", null, p + Vector3.UP * 0.36, Vector3(0.07, 0.72, 0.07))
	b._box("chroom", null, p + Vector3.UP * 0.015, Vector3(0.5, 0.03, 0.5))
	var cs := CollisionShape3D.new()
	var shape := CylinderShape3D.new()
	shape.radius = r
	shape.height = 0.76
	cs.shape = shape
	cs.position = p + Vector3.UP * 0.38
	_body.add_child(cs)
	var xfs: Array = []
	for k in 3:
		var ang := k * TAU / 3.0 + 0.5
		var q := _xf * Vector3(a + cos(ang) * (r + 0.42), 0, s + sin(ang) * (r + 0.42))
		xfs.append(Transform3D(Basis.looking_at(p - q, Vector3.UP), q))
	_wood_chairs(xfs, "frame_grijs")


func _footprint(wall: String, c: float, width: float, depth: float) -> Rect2:
	match wall:
		"front":
			return Rect2(0.0, c - width * 0.5, depth, width)
		"back":
			return Rect2(_D - depth, c - width * 0.5, depth, width)
		"left":
			return Rect2(c - width * 0.5, 0.0, width, depth)
		_:
			return Rect2(c - width * 0.5, _S - depth, width, depth)


## Uitleenbalie haaks op de muur naast de deur, met een scherm.
func _desk_counter(door: Dictionary) -> void:
	var wall: String = door.wall
	var length := _S if wall in ["front", "back"] else _D
	var dir := 1.0 if door.c < length * 0.5 else -1.0
	var c: float = door.c + dir * (door.half + 1.9)
	var xf := _wall_xf(wall, c, 0.0, 0.9)
	_xb("bureau_onder", _body, xf, Vector3(0, 0.5, 0), Vector3(2.4, 1.0, 0.6))
	_xb("bureau_blad", null, xf, Vector3(0, 1.02, 0.05), Vector3(2.5, 0.04, 0.75))
	_xb("digibord", null, xf, Vector3(0.6, 1.25, -0.15), Vector3(0.48, 0.3, 0.03))
	_xb("bord_lijst", null, xf, Vector3(-0.6, 1.07, 0.0), Vector3(0.3, 0.06, 0.2))
	_keep_clear.append(_footprint(wall, c, 3.0, 1.6))


## Houten stoel met metalen poten; basis kijkt met -z naar voren.
func _chair_wood(p: Vector3, basis: Basis) -> void:
	b._box("stoel_hout", null, p + basis * Vector3(0, 0.45, 0), Vector3(0.42, 0.025, 0.4), basis)
	b._box("stoel_hout", null, p + basis * Vector3(0, 0.75, 0.19), Vector3(0.42, 0.22, 0.02), basis)
	for q in [Vector3(-0.18, 0.22, -0.17), Vector3(0.18, 0.22, -0.17), Vector3(-0.18, 0.43, 0.18), Vector3(0.18, 0.43, 0.18)]:
		var hgt := 0.44 if q.z < 0.0 else 0.86
		b._box("duotafel_frame", null, p + basis * Vector3(q.x, hgt * 0.5, q.z), Vector3(0.022, hgt, 0.022), basis)
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(0.42, 0.86, 0.42)
	cs.shape = shape
	cs.transform = Transform3D(basis, p + Vector3.UP * 0.43)
	_body.add_child(cs)
	SeatSet.add_at(_node, p, -basis.z)


# ================================================================= aula

## Naar de foto's: grijze vloer, ronde en rechte tafels met oranje, groene en grijze
## stoelen, kluisjeswand met oud metselwerk erboven, witte kolommen, lichtbrug met spots.
func aula(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	var front := "west" if float(rc[2]) >= float(rc[3]) else "north"
	_begin(room, level, node, elev, front, "Aula")
	_rng.seed = hash(String(room.get("id", "aula")))

	# kluisjeswand tegen de lange muur met de minste openingen
	var locker_wall := "left"
	var best := -1.0
	for wall in ["left", "right"]:
		var free_len := 0.0
		var c := 0.3
		while c < _D - 0.3:
			if _free(wall, c - 0.2, c + 0.2, 0.0, 1.6, 0.05):
				free_len += 0.4
			c += 0.4
		if free_len > best:
			best = free_len
			locker_wall = wall
	var colors := ["kluis_oranje", "kluis_wit", "kluis_grijs"]
	var c := 0.5
	while c < _D - 0.5:
		# vijf rijen kleine kastjes tot 2,1 m (foto's 64 en 65)
		if _free(locker_wall, c - 0.22, c + 0.22, 0.0, 2.15, 0.05) and _clear(_footprint(locker_wall, c, 0.44, 0.55)):
			var xf := _wall_xf(locker_wall, c, 0.0, 0.0)
			_xb("kluis_wit", _body, xf, Vector3(0, 1.05, 0.25), Vector3(0.44, 1.98, 0.5))
			_xb("plint", null, xf, Vector3(0, 0.04, 0.24), Vector3(0.44, 0.08, 0.48))
			_xb("kluis_wit", null, xf, Vector3(0, 2.06, 0.27), Vector3(0.46, 0.04, 0.56))
			for k in 5:
				var roll := _rng.randf()
				var mat: String = colors[0] if roll < 0.4 else (colors[1] if roll < 0.75 else colors[2])
				_xb(mat, null, xf, Vector3(0, 0.27 + k * 0.38, 0.505), Vector3(0.41, 0.36, 0.015))
				_xb("radiator", null, xf, Vector3(0, 0.37 + k * 0.38, 0.515), Vector3(0.1, 0.03, 0.012))
		c += 0.45
	# oud metselwerk boven de kluisjes
	var bh := _H - 2.2
	if bh > 0.4 and bool(room.get("brick", true)):
		var seg_start := 0.2
		var cc := 0.2
		while cc <= _D - 0.2:
			var ok := _free(locker_wall, cc - 0.1, cc + 0.1, 2.15, _H - 0.05, 0.02)
			if not ok or cc + 0.2 > _D - 0.2:
				var end := cc if not ok else cc + 0.2
				if end - seg_start > 0.4:
					var xf := _wall_xf(locker_wall, (seg_start + end) * 0.5, 0.0, 0.0)
					_xb("baksteen_oud", null, xf, Vector3(0, 2.15 + bh * 0.5, 0.03), Vector3(end - seg_start, bh, 0.06))
					_xb("kolom_wit", null, xf, Vector3(0, 2.12, 0.08), Vector3(end - seg_start, 0.1, 0.16))
				seg_start = cc + 0.2
			cc += 0.2

	# groengrijze vloer (foto's 64 tot 66)
	_rb("vloer_groengrijs", null, 0.0, _D, 0.0, 0.008, 0.0, _S)
	# raampjes met witte kozijnen en een buste op een richel in de oude gevel (foto 66)
	if bh > 2.0 and bool(room.get("brick", true)):
		var wy := 2.15 + minf(bh * 0.55, 2.4)
		var wc := 2.5
		var wk := 0
		while wc < _D - 2.0:
			if _free(locker_wall, wc - 0.8, wc + 0.8, 2.2, _H - 0.1):
				var xf := _wall_xf(locker_wall, wc, wy, 0.0)
				if wk % 3 == 1:
					_xb("kolom_wit", null, xf, Vector3(0, -0.6, 0.12), Vector3(0.6, 0.05, 0.22))
					_bust(xf * Vector3(0, -0.575, 0.12), xf.basis)
				else:
					_xb("kozijn", null, xf, Vector3(0, 0, 0.07), Vector3(1.2, 1.4, 0.05))
					_xb("lichtstraat", null, xf, Vector3(0, 0, 0.1), Vector3(1.04, 1.24, 0.01))
					_xb("kozijn", null, xf, Vector3(0, 0, 0.105), Vector3(0.05, 1.24, 0.02))
					_xb("kozijn", null, xf, Vector3(0, 0.2, 0.105), Vector3(1.04, 0.05, 0.02))
				wk += 1
			wc += 3.1
	# grote reproducties en akoestische panelen hoog op de witte wand tegenover (foto 64)
	var hi_wall := "right" if locker_wall == "left" else "left"
	if _H > 5.0:
		var py := minf(_H - 1.6, 4.2)
		var pc := 2.0
		var pk := 0
		while pc < _D - 1.5:
			if _free(hi_wall, pc - 0.8, pc + 0.8, py - 1.0, py + 1.0):
				var xf := _wall_xf(hi_wall, pc, py, 0.0)
				if pk % 2 == 0:
					var mat := StandardMaterial3D.new()
					mat.albedo_texture = _painting_tex(pk + 1)
					mat.roughness = 0.9
					_flat(xf, Vector2(1.4, 1.9), mat)
				else:
					_xb("akoestisch", null, xf, Vector3(0, 0.2, 0.02), Vector3(1.2, 1.2, 0.04))
				pk += 1
			pc += 2.4
	# witte kolommen
	var other := 0.0 if locker_wall == "right" else _S
	var col_s := lerpf(other, _S - other, 0.3)
	for f: float in [0.33, 0.66]:
		var ca := _D * f
		for k in 2:
			b._box("kolom_wit", _body, _xf * Vector3(ca, _H * 0.5, col_s), Vector3(0.28, _H, 0.28), _xf.basis * Basis(Vector3.UP, k * PI * 0.25))

	# lichtbrug met spots aan de voorkant
	var ta := 2.2
	var ty := _H - 0.7
	for dy: float in [0.0, 0.3]:
		for ds: float in [-0.15, 0.15]:
			_rb("aluminium", null, ta + ds - 0.025, ta + ds + 0.025, ty + dy - 0.025, ty + dy + 0.025, 0.5, _S - 0.5)
	var zig := int((_S - 1.0) / 0.3)
	for k in zig:
		var s0 := 0.5 + k * 0.3
		var p0 := _xf * Vector3(ta - 0.15, ty, s0)
		var p1 := _xf * Vector3(ta - 0.15, ty + 0.3, s0 + 0.3)
		_beam("aluminium", p0, p1, 0.02)
		var q0 := _xf * Vector3(ta + 0.15, ty + 0.3, s0)
		var q1 := _xf * Vector3(ta + 0.15, ty, s0 + 0.3)
		_beam("aluminium", q0, q1, 0.02)
	for k in 6:
		var ss := 1.0 + k * (_S - 2.0) / 5.0
		var p := _xf * Vector3(ta, ty - 0.25, ss)
		var basis := _xf.basis * Basis(Vector3(0, 0, 1), -0.6 - _rng.randf() * 0.3)
		b._box("spot_zwart", null, p, Vector3(0.3, 0.22, 0.22), basis)
		b._box("spot_zwart", null, p + Vector3.UP * 0.18, Vector3(0.04, 0.16, 0.04))
	# kabels die van de lichtbrug hangen
	for k in 4:
		var ss := _rng.randf_range(1.0, _S - 1.0)
		var hang := _rng.randf_range(0.4, 1.2)
		_rb("spot_zwart", null, ta + 0.2, ta + 0.215, ty - hang, ty, ss, ss + 0.015)

	# lichtkoepels in het plafond
	for f: float in [0.35, 0.7]:
		_rb("nachtglas", null, _D * f - 1.2, _D * f + 1.2, _H - 0.02, _H + 0.05, _S * 0.5 - 1.0, _S * 0.5 + 1.0)

	# televisie aan de voormuur
	var tv := _spot("front", 1.2, 1.8, 2.5, _S * 0.75)
	if not is_nan(tv):
		var xf := _wall_xf("front", tv, 2.15, 0.0)
		_xb("digibord", null, xf, Vector3(0, 0, 0.05), Vector3(1.1, 0.65, 0.06))

	# tafels: ronde tafels in het voorste deel, rechte tafels achterin
	var chairs: Array = []
	var a := 4.0
	var lock_s := 0.0 if locker_wall == "left" else _S
	while a < _D - 1.2:
		var round_zone := a < _D * 0.55
		var s := 1.7
		while s < _S - 1.4:
			if absf(s - lock_s) < 1.6 or (absf(s - col_s) < 1.3 and (absf(a - _D * 0.33) < 1.3 or absf(a - _D * 0.66) < 1.3)):
				s += 2.8
				continue
			if round_zone:
				if _clear(Rect2(a - 1.3, s - 1.3, 2.6, 2.6)):
					_round_table(_xf * Vector3(a, 0, s))
					var n := 6
					for k in n:
						var ang := k * TAU / n + 0.3
						if _rng.randf() < 0.15:
							continue
						var dir := Vector3(cos(ang), 0, sin(ang))
						var pos := _xf * Vector3(a + dir.x * 1.15, 0, s + dir.z * 1.15)
						var to_center := (_xf * Vector3(a, 0, s)) - pos
						var yaw := atan2(to_center.x, to_center.z) + PI + _rng.randf_range(-0.3, 0.3)
						chairs.append(Transform3D(Basis(Vector3.UP, yaw), pos))
			else:
				# twee losse witte tafels tegen elkaar (foto 65)
				if _clear(Rect2(a - 0.9, s - 1.3, 1.8, 2.6)):
					_rb("aula_tafel", null, a - 0.4, a + 0.4, 0.72, 0.75, s - 1.2, s + 1.2)
					_rb("tafel_rand", null, a - 0.005, a + 0.005, 0.72, 0.75, s - 1.2, s + 1.2)
					for ls: float in [s - 1.15, s - 0.05, s + 0.05, s + 1.15]:
						for la: float in [a - 0.36, a + 0.36]:
							_rb("aluminium", null, la - 0.02, la + 0.02, 0.0, 0.72, ls - 0.02, ls + 0.02)
					_col_box(_xf, Vector3(a, 0.375, s), Vector3(0.8, 0.75, 2.4))
					for side: float in [-1.0, 1.0]:
						for off: float in [-0.8, 0.0, 0.8]:
							if _rng.randf() < 0.12:
								continue
							var pos := _xf * Vector3(a + side * 0.65, 0, s + off + _rng.randf_range(-0.08, 0.08))
							var fwd := _xf.basis * Vector3(-side, 0, 0)
							var yaw := atan2(fwd.x, fwd.z) + PI + _rng.randf_range(-0.25, 0.25)
							chairs.append(Transform3D(Basis(Vector3.UP, yaw), pos))
			s += 2.8
		a += 2.8
	_aula_chairs(chairs)
	_end()
	_balconies(room, level, node, elev)


## Rij kluisjes tegen een muur ("left", "right", "front" of "back"), drie deurtjes hoog.
func _locker_row(wall: String, length: float) -> void:
	var colors := ["kluis_oranje", "kluis_wit", "kluis_grijs"]
	var c := 0.5
	while c < length - 0.5:
		if _free(wall, c - 0.22, c + 0.22, 0.0, 1.65, 0.05) and _clear(_footprint(wall, c, 0.44, 0.55)):
			var xf := _wall_xf(wall, c, 0.0, 0.0)
			_xb("kluis_wit", _body, xf, Vector3(0, 0.82, 0.25), Vector3(0.44, 1.5, 0.5))
			_xb("plint", null, xf, Vector3(0, 0.04, 0.24), Vector3(0.44, 0.08, 0.48))
			_xb("kluis_grijs", null, xf, Vector3(0, 1.6, 0.27), Vector3(0.46, 0.04, 0.56))
			for k in 3:
				var roll := _rng.randf()
				var mat: String = colors[0] if roll < 0.4 else (colors[1] if roll < 0.75 else colors[2])
				_xb(mat, null, xf, Vector3(0, 0.33 + k * 0.48, 0.505), Vector3(0.41, 0.45, 0.015))
				_xb("radiator", null, xf, Vector3(0.12, 0.33 + k * 0.48, 0.515), Vector3(0.06, 0.03, 0.012))
		c += 0.45


## Gang met kluisjes langs beide lange muren (type "lockers").
func lockers(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	var front := "north" if float(rc[3]) >= float(rc[2]) else "west"
	_begin(room, level, node, elev, front, "Kluisjes", 0.9)
	_rng.seed = hash(String(room.get("id", "kluisjes")))
	_locker_row("left", _D)
	if _S > 2.6:
		_locker_row("right", _D)
	# brede ruimte: ook rijen kluisjes rug aan rug in het midden, met doorgangen ertussen
	if _S > 7.0 and _D > 7.0:
		var colors := ["kluis_oranje", "kluis_wit", "kluis_grijs"]
		var s := 3.2
		while s < _S - 3.0:
			var a := 1.6
			while a < _D - 1.6:
				var seg_end := minf(a + 4.4, _D - 1.6)
				var c := a + 0.22
				while c < seg_end:
					if _clear(Rect2(c - 0.3, s - 0.7, 0.6, 1.4)):
						for face in [1.0, -1.0]:
							var xf := _xf * Transform3D(Basis(Vector3.UP, 0.0 if face > 0.0 else PI), Vector3(c, 0, s + (0.02 if face > 0.0 else -0.02)))
							_xb("kluis_wit", _body, xf, Vector3(0, 0.82, 0.25), Vector3(0.44, 1.5, 0.5))
							_xb("plint", null, xf, Vector3(0, 0.04, 0.24), Vector3(0.44, 0.08, 0.48))
							_xb("kluis_grijs", null, xf, Vector3(0, 1.6, 0.27), Vector3(0.46, 0.04, 0.56))
							for k in 3:
								var roll := _rng.randf()
								var mat: String = colors[0] if roll < 0.4 else (colors[1] if roll < 0.75 else colors[2])
								_xb(mat, null, xf, Vector3(0, 0.33 + k * 0.48, 0.505), Vector3(0.41, 0.45, 0.015))
								_xb("radiator", null, xf, Vector3(0.12, 0.33 + k * 0.48, 0.515), Vector3(0.06, 0.03, 0.012))
					c += 0.45
				a = seg_end + 1.6
			s += 3.3
	_end()


## Kantine (type "canteen"): balie met vitrine langs de korte muur, tafels met stoelen.
func canteen(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	var front := "north" if float(rc[3]) >= float(rc[2]) else "west"
	# de kantine zit onder het balkon met de open kant naar de aula: balie en automaten staan
	# tegen de achtermuur, tegenover de open kant (schets 90, foto 65)
	var open_sides: Array = room.get("open_sides", [])
	if not open_sides.is_empty():
		front = {"west": "east", "east": "west", "north": "south", "south": "north"}.get(String(open_sides[0]), front)
	_begin(room, level, node, elev, front, "Kantine")
	_rng.seed = hash(String(room.get("id", "kantine")))
	# balie: dicht front, werkblad, glazen vitrine erop, achter de balie een koelkast
	# de balie laat aan het eind een doorgang vrij naar de ruimte erachter
	# niet voor een trap of de voet ervan (de trap van het balkon komt in de kantine uit)
	var s0 := 0.4
	var s1 := minf(_S - 1.3, 6.0)
	var span := s1 - s0
	var found := false
	while span >= 2.4 and not found:
		var c := 0.4
		while c + span <= _S - 0.3:
			if _clear(Rect2(0.0, c, 2.2, span)):
				s0 = c
				s1 = c + span
				found = true
				break
			c += 0.1
		if not found:
			span -= 0.5
	if found:
		_keep_clear.append(Rect2(0.0, s0, 2.2, s1 - s0))
	_vending_row()
	if found:
		_canteen_counter(s0, s1)
	# tafels in rijen
	_canteen_tables()
	_end()


func _canteen_counter(s0: float, s1: float) -> void:
	_rb("bureau_onder", _body, 1.1, 1.7, 0.0, 0.95, s0, s1)
	_rb("bureau_blad", null, 1.05, 1.75, 0.95, 1.0, s0, s1)
	_rb("nachtglas", null, 1.35, 1.38, 1.0, 1.4, s0 + 0.2, s1 - 0.6)
	_rb("aluminium", null, 1.3, 1.65, 1.4, 1.42, s0 + 0.2, s1 - 0.6)
	_rb("kluis_wit", _body, 0.05, 0.75, 0.0, 1.9, s1 - 0.9, s1 - 0.2)
	_rb("aluminium", null, 0.74, 0.76, 0.9, 1.6, s1 - 0.3, s1 - 0.27)
	# lichtbak met prijzen boven de balie
	var lbl := _label("KANTINE
broodje kaas  1,50
tosti  2,00
koffie  0,80", 30, 0.0022, Color("#1d1d1f"), 1.6)
	lbl.transform = Transform3D(_xf.basis * Basis(Vector3.UP, -PI * 0.5), _xf * Vector3(0.06, 2.2, (s0 + s1) * 0.5))
	_node.add_child(lbl)
	_rb("whiteboard", null, 0.02, 0.05, 1.9, 2.5, (s0 + s1) * 0.5 - 0.95, (s0 + s1) * 0.5 + 0.95)


func _canteen_tables() -> void:
	var chairs: Array = []
	var a := 3.0
	while a < _D - 1.0:
		var s := 1.2
		while s < _S - 1.0:
			if _clear(Rect2(a - 0.9, s - 1.0, 1.8, 2.0)):
				_rb("aula_tafel", _body, a - 0.4, a + 0.4, 0.72, 0.75, s - 0.8, s + 0.8)
				for la: float in [a - 0.33, a + 0.33]:
					_rb("aluminium", null, la - 0.02, la + 0.02, 0.0, 0.72, s - 0.02, s + 0.02)
				for side: float in [-1.0, 1.0]:
					for off: float in [-0.4, 0.4]:
						if _rng.randf() < 0.2:
							continue
						var pos := _xf * Vector3(a + side * 0.65, 0, s + off)
						var fwd := _xf.basis * Vector3(-side, 0, 0)
						var yaw := atan2(fwd.x, fwd.z) + PI + _rng.randf_range(-0.3, 0.3)
						chairs.append(Transform3D(Basis(Vector3.UP, yaw), pos))
			s += 2.4
		a += 2.4
	_aula_chairs(chairs)


## Rij automaten met een verlicht front (foto 65), tegen de achtermuur of anders een zijmuur.
## Het front licht ook op als de stroom uitvalt: ze hangen aan een eigen groep.
func _vending_row() -> void:
	for wall in ["front", "back", "left", "right"]:
		for seg in _runs(wall, 0.0, 1.95, 1.1):
			var c0: float = seg[0]
			var c1: float = seg[1]
			var n := mini(3, int((c1 - c0) / 0.95))
			if n < 1:
				continue
			var start := (c0 + c1) * 0.5 - n * 0.95 * 0.5
			for k in n:
				var c := start + (k + 0.5) * 0.95
				var xf := _wall_xf(wall, c, 0.0, 0.0)
				_xb("automaat", _body, xf, Vector3(0, 0.95, 0.42), Vector3(0.9, 1.9, 0.8))
				_xb("automaat_licht", null, xf, Vector3(-0.1, 1.15, 0.825), Vector3(0.58, 1.2, 0.01))
				_xb("aluminium", null, xf, Vector3(-0.1, 0.32, 0.83), Vector3(0.58, 0.18, 0.02))
				_xb("spot_zwart", null, xf, Vector3(0.3, 1.25, 0.83), Vector3(0.14, 0.3, 0.02))
				for r in 5:
					_xb("aluminium", null, xf, Vector3(-0.1, 0.7 + r * 0.22, 0.81), Vector3(0.56, 0.012, 0.02))
					for q in 5:
						_xb(["bak_rood", "bak_blauw", "bak_geel", "kunststof_groen"][(r + q + k) % 4], null, xf, Vector3(-0.32 + q * 0.11, 0.76 + r * 0.22, 0.79), Vector3(0.06, 0.1, 0.03))
			_keep_clear.append(_footprint(wall, (c0 + c1) * 0.5, n * 0.95, 1.4))
			return


# ----------------------------------------------------------------- balkon boven de aula

## Balkons boven de aula: ruimtes op een hogere verdieping die tegen of boven de aula liggen en
## een balustrade hebben (of "balkon" in naam of id). Ze worden hier ingericht omdat het
## balkon zelf een gang is.
func _balconies(aula_room: Dictionary, aula_level: Dictionary, node: Node3D, elev: float) -> void:
	var arc: Array = aula_room.get("rect")
	var area := Rect2(float(arc[0]), float(arc[1]), float(arc[2]), float(arc[3])).grow(0.6)
	var top := elev + float(aula_room.get("height", aula_level.get("height", 3.6)))
	for lv in b.data.get("levels", []):
		var e := float(lv.get("elevation", 0.0))
		if e < elev + 1.5 or e > top - 1.5:
			continue
		for r in lv.get("rooms", []):
			var id := String(r.get("id", "")).to_lower()
			var nm := String(r.get("name", "")).to_lower()
			if not (r.has("balustrade") or id.contains("balkon") or nm.contains("balkon")):
				continue
			if String(r.get("type", "")) in ["classroom", "library", "aula", "outdoor"]:
				continue
			var rr: Array = r.get("rect", [0, 0, 0, 0])
			if not area.intersects(Rect2(float(rr[0]), float(rr[1]), float(rr[2]), float(rr[3]))):
				continue
			var sub := Node3D.new()
			sub.name = "Balkon"
			sub.position.y = e - elev
			node.add_child(sub)
			_balcony(r, lv, sub, e)


## Balkon (foto 31): witte hoge tafels in rijen langs de balustrade met grijze stoelen op een
## stalen frame, een witte lage kast langs de muur, een truss met spots, lichtkoepels.
func _balcony(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var sides: Array = room.get("balustrade", room.get("open_sides", ["west"]))
	var open_side := String(sides[0]) if not sides.is_empty() else "west"
	_begin(room, level, node, elev, open_side, "Balkon", 1.4)
	_rng.seed = hash(String(room.get("id", "balkon")))
	# trappen die op dit balkon uitkomen en de gaten in de balustrade blijven vrij
	var inv := _xf.affine_inverse()
	for st in b.data.get("stairs", []):
		if String(st.get("to", "")) != String(level.get("id", "")):
			continue
		var rc: Array = st.get("rect", [0, 0, 0, 0])
		var lo := Vector2(INF, INF)
		var hi := Vector2(-INF, -INF)
		for corner: Vector3 in [Vector3(rc[0], 0, rc[1]), Vector3(float(rc[0]) + float(rc[2]), 0, rc[1]), Vector3(rc[0], 0, float(rc[1]) + float(rc[3])), Vector3(float(rc[0]) + float(rc[2]), 0, float(rc[1]) + float(rc[3]))]:
			var lp := inv * corner
			lo = Vector2(minf(lo.x, lp.x), minf(lo.y, lp.z))
			hi = Vector2(maxf(hi.x, lp.x), maxf(hi.y, lp.z))
		_keep_clear.append(Rect2(lo - Vector2(0.6, 0.6), hi - lo + Vector2(1.2, 1.2)))
	var gaps: Dictionary = room.get("balustrade_gaps", {})
	for side in gaps:
		for g in gaps[side]:
			var axis_z := String(side) in ["west", "east"]
			var lp0 := inv * (Vector3(0, 0, float(g[0])) if axis_z else Vector3(float(g[0]), 0, 0))
			var lp1 := inv * (Vector3(0, 0, float(g[1])) if axis_z else Vector3(float(g[1]), 0, 0))
			var s0 := minf(lp0.z, lp1.z)
			var s1 := maxf(lp0.z, lp1.z)
			_keep_clear.append(Rect2(-0.5, s0 - 1.0, _D + 1.0, s1 - s0 + 2.0))
	# rij hoge witte tafels langs de balustrade, en een tweede rij als het balkon diep genoeg is
	_rb("vloer_grijs", null, 0.0, _D, 0.0, 0.008, 0.0, _S)
	# witte wanden: de tegellambrisering van de gang hoort niet bij het balkon (foto 31)
	# alleen tegen echte muren: aan een open kant (naar de rest van het balkon of het trapgat)
	# stond anders een wit paneel dwars over de doorgang, dat eruitzag als een muur
	var open_sides: Array = room.get("open_sides", [])
	for wall in ["back", "left", "right"]:
		if _wall_compass(wall) in open_sides:
			continue
		for seg in _runs(wall, 0.0, 1.5, 0.3):
			var c0: float = seg[0]
			var c1: float = seg[1]
			var xf := _wall_xf(wall, (c0 + c1) * 0.5, 0.0)
			_xb("kolom_wit", null, xf, Vector3(0, 0.76, 0.012), Vector3(c1 - c0, 1.5, 0.024))
	var chairs: Array = []
	var rows: Array = [0.35]
	if _D >= 5.4:
		rows.append(_D * 0.5)
	for ta: float in rows:
		var s := 0.3
		while s + 1.6 <= _S - 0.3:
			var rect := Rect2(ta, s, 1.35, 1.6)
			if _clear(rect):
				_rb("tafel_wit", null, ta, ta + 0.6, 1.02, 1.05, s, s + 1.6)
				_rb("tafel_rand", null, ta - 0.002, ta + 0.602, 1.01, 1.025, s - 0.002, s + 1.602)
				for sl: float in [s + 0.08, s + 1.52]:
					_rb("frame_grijs", null, ta + 0.27, ta + 0.33, 0.0, 1.01, sl - 0.03, sl + 0.03)
					_rb("frame_grijs", null, ta + 0.05, ta + 0.55, 0.0, 0.03, sl - 0.03, sl + 0.03)
				_col_box(_xf, Vector3(ta + 0.3, 0.525, s + 0.8), Vector3(0.6, 1.05, 1.6))
				for off: float in [0.4, 1.2]:
					if _rng.randf() < 0.85:
						chairs.append(_chair_at(ta + 0.95 + _rng.randf_range(-0.05, 0.08), s + off, _rng.randf_range(-0.25, 0.25)))
			s += 1.75
	_wood_chairs(chairs, "frame_grijs", "kunststof_grijs", true)
	# witte lage kast langs de muur tegenover de balustrade
	for seg in _runs("back", 0.0, 0.85, 0.6):
		var c0: float = seg[0]
		var c1: float = seg[1]
		if c1 - c0 < 1.0:
			continue
		var xf := _wall_xf("back", (c0 + c1) * 0.5, 0.0)
		_xb("kastjes_wit", _body, xf, Vector3(0, 0.4, 0.22), Vector3(c1 - c0 - 0.1, 0.8, 0.44))
		var n := int((c1 - c0) / 0.6)
		for k in n:
			_xb("kastjes_voeg", null, xf, Vector3(-(c1 - c0) * 0.5 + 0.05 + (k + 1) * (c1 - c0 - 0.1) / n, 0.4, 0.442), Vector3(0.006, 0.76, 0.004))
	# truss met spots boven de balustrade
	var ty := _H - 0.45
	if _H > 2.9:
		for dy: float in [0.0, 0.3]:
			for ds: float in [-0.15, 0.15]:
				_rb("aluminium", null, 0.6 + ds - 0.025, 0.6 + ds + 0.025, ty + dy - 0.025, ty + dy + 0.025, 0.3, _S - 0.3)
		var zig := int((_S - 0.6) / 0.3)
		for k in zig:
			var s0 := 0.3 + k * 0.3
			_beam("aluminium", _xf * Vector3(0.45, ty, s0), _xf * Vector3(0.45, ty + 0.3, s0 + 0.3), 0.02)
			_beam("aluminium", _xf * Vector3(0.75, ty + 0.3, s0), _xf * Vector3(0.75, ty, s0 + 0.3), 0.02)
		for k in 4:
			var ss := 0.8 + k * (_S - 1.6) / 3.0
			var p := _xf * Vector3(0.6, ty - 0.22, ss)
			b._box("spot_zwart", null, p, Vector3(0.26, 0.2, 0.2), _xf.basis * Basis(Vector3(0, 0, 1), 0.7))
			b._box("spot_zwart", null, p + Vector3.UP * 0.16, Vector3(0.04, 0.14, 0.04))
	# lichtkoepels in het plafond
	for f: float in [0.25, 0.75]:
		_rb("lichtkoepel", null, _D * 0.55 - 0.6, _D * 0.55 + 0.6, _H - 0.06, _H - 0.045, _S * f - 0.6, _S * f + 0.6)
		_rb("kastjes_wit", null, _D * 0.55 - 0.72, _D * 0.55 + 0.72, _H - 0.045, _H - 0.02, _S * f - 0.72, _S * f + 0.72)
	_end()


func _round_table(p: Vector3) -> void:
	var top := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.85
	cm.bottom_radius = 0.85
	cm.height = 0.03
	cm.radial_segments = 28
	cm.rings = 1
	top.mesh = cm
	top.material_override = b._material("tafel_hout", _elev)
	top.position = p + Vector3.UP * 0.735
	_node.add_child(top)
	b._box("aluminium", null, p + Vector3.UP * 0.36, Vector3(0.08, 0.72, 0.08))
	b._box("aluminium", null, p + Vector3.UP * 0.02, Vector3(0.7, 0.03, 0.08))
	b._box("aluminium", null, p + Vector3.UP * 0.02, Vector3(0.08, 0.03, 0.7))
	var cs := CollisionShape3D.new()
	var shape := CylinderShape3D.new()
	shape.radius = 0.85
	shape.height = 0.76
	cs.shape = shape
	cs.position = p + Vector3.UP * 0.38
	_body.add_child(cs)


## Kunststof kuipstoelen in oranje, groen en grijs, als één MultiMesh met kleur per stoel.
func _aula_chairs(xfs: Array) -> void:
	if xfs.is_empty():
		return
	var shell := SurfaceTool.new()
	shell.begin(Mesh.PRIMITIVE_TRIANGLES)
	var legs := SurfaceTool.new()
	legs.begin(Mesh.PRIMITIVE_TRIANGLES)
	b._append_box(shell, Vector3(0, 0.46, 0), Vector3(0.44, 0.025, 0.42))
	b._append_box(shell, Vector3(0, 0.72, 0.22), Vector3(0.42, 0.4, 0.025), Basis(Vector3.RIGHT, -0.18))
	for x: float in [-0.19, 0.19]:
		b._append_box(legs, Vector3(x, 0.23, -0.17), Vector3(0.02, 0.46, 0.02))
		b._append_box(legs, Vector3(x, 0.23, 0.17), Vector3(0.02, 0.46, 0.02))
		b._append_box(legs, Vector3(x, 0.02, 0.0), Vector3(0.02, 0.02, 0.38))
	var mesh := ArrayMesh.new()
	shell.commit(mesh)
	var sm := StandardMaterial3D.new()
	sm.vertex_color_use_as_albedo = true
	sm.roughness = 0.5
	mesh.surface_set_material(0, sm)
	legs.commit(mesh)
	mesh.surface_set_material(1, _metal_mat())
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = mesh
	mm.instance_count = xfs.size()
	# blauw, grijs en oranje, zoals op de foto's 64 en 65
	var palette := [Color("#3c5ba6"), Color("#5d6168"), Color("#e0602a"), Color("#2f4a8c"), Color("#d8572a"), Color("#6b6f76")]
	for i in xfs.size():
		mm.set_instance_transform(i, xfs[i])
		mm.set_instance_color(i, palette[_rng.randi() % palette.size()])
		var t: Transform3D = xfs[i]
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = Vector3(0.44, 0.9, 0.44)
		cs.shape = shape
		cs.transform = t * Transform3D(Basis(), Vector3(0, 0.45, 0))
		_body.add_child(cs)
		SeatSet.add_at(_node, t.origin, -t.basis.z)
	var mmi := MultiMeshInstance3D.new()
	mmi.name = "Stoelen"
	mmi.multimesh = mm
	_node.add_child(mmi)


# ================================================================= bordjes

## Groene nooduitgangbordjes boven deuren aan de kant van een gang, hal of trappenhuis.
## Ze hangen aan een noodaccu: bij de stroomstoring blijven ze zwak branden.
func emergency_signs(level: Dictionary, lvl: Node3D) -> void:
	var rooms: Array = level.get("rooms", [])
	var node := Node3D.new()
	node.name = "Noodverlichting"
	lvl.add_child(node)
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(String(level.get("id", ""))) + 11
	var tex := _exit_tex()
	var lit := StandardMaterial3D.new()
	lit.albedo_texture = tex
	lit.emission_enabled = true
	lit.emission_texture = tex
	lit.emission_energy_multiplier = 1.6
	var dead := StandardMaterial3D.new()
	dead.albedo_texture = tex
	dead.albedo_color = Color(0.35, 0.35, 0.35)
	var housing := _color_mat(Color("#e9e8e2"))
	var done := {}
	for d in level.get("doors", []):
		if bool(d.get("opening", false)):
			continue
		var at: Array = d.get("at", [0, 0])
		var axis := String(d.get("axis", "x"))
		var normal := Vector3(0, 0, 1) if axis == "x" else Vector3(1, 0, 0)
		var dh := float(d.get("height", b.defaults.get("door_height", 2.15)))
		for sgn: float in [-1.0, 1.0]:
			var probe := Vector3(float(at[0]), 0, float(at[1])) + normal * sgn * 0.6
			var rt := _room_type_at(rooms, probe)
			if not rt in ["corridor", "stairwell", "hall"]:
				continue
			var key := "%.1f_%.1f_%d" % [float(at[0]), float(at[1]), int(sgn)]
			if done.has(key):
				continue
			done[key] = true
			var n := normal * sgn
			var pos := Vector3(float(at[0]), dh + 0.24, float(at[1])) + n * (b.wall_t + 0.05)
			var basis := Basis(Vector3.UP.cross(n), Vector3.UP, n)
			var box := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(0.38, 0.16, 0.05)
			box.mesh = bm
			box.material_override = housing
			box.transform = Transform3D(basis, pos - n * 0.02)
			node.add_child(box)
			var face := MeshInstance3D.new()
			var qm := QuadMesh.new()
			qm.size = Vector2(0.34, 0.12)
			face.mesh = qm
			var works := rng.randf() > 0.08
			face.material_override = lit if works else dead
			face.transform = Transform3D(basis, pos + n * 0.006)
			face.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			node.add_child(face)
			if works:
				var l := OmniLight3D.new()
				l.light_color = Color(0.35, 1.0, 0.55)
				l.light_energy = 0.16
				l.omni_range = 2.6
				l.omni_attenuation = 1.6
				l.shadow_enabled = false
				l.light_volumetric_fog_energy = 0.5
				l.position = pos + n * 0.25 + Vector3.DOWN * 0.1
				node.add_child(l)


## Nummerbordjes naast de deuren van lokalen, aan de gangkant.
func number_plates(level: Dictionary, lvl: Node3D) -> void:
	var rooms: Array = level.get("rooms", [])
	var plate := _color_mat(Color("#1f3b6b"))
	for room in rooms:
		var num := String(room.get("number", ""))
		if num == "":
			continue
		var rc: Array = room.get("rect", [0, 0, 0, 0])
		for d in level.get("doors", []):
			var at: Array = d.get("at", [0, 0])
			var p := Vector3(float(at[0]), 0, float(at[1]))
			var axis := String(d.get("axis", "x"))
			var normal := Vector3(0, 0, 1) if axis == "x" else Vector3(1, 0, 0)
			var inside_a := _in_rect(rc, p + normal * 0.6)
			var inside_b := _in_rect(rc, p - normal * 0.6)
			if inside_a == inside_b:
				continue
			var n := -normal if inside_a else normal
			var along := Vector3(1, 0, 0) if axis == "x" else Vector3(0, 0, 1)
			var half := float(d.get("width", b.defaults.get("door_width", 1.0))) * 0.5
			var pos := p + n * (b.wall_t + 0.012) + along * (half + 0.28) + Vector3.UP * 1.65
			var basis := Basis(Vector3.UP.cross(n), Vector3.UP, n)
			var mi := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(0.22, 0.12, 0.012)
			mi.mesh = bm
			mi.material_override = plate
			mi.transform = Transform3D(basis, pos)
			lvl.add_child(mi)
			var l := _label(num, 64, 0.0012, Color("#f2f0ea"), 0.2)
			l.transform = Transform3D(basis, pos + n * 0.008)
			lvl.add_child(l)
			break


func _room_type_at(rooms: Array, p: Vector3) -> String:
	for r in rooms:
		if _in_rect(r.get("rect", [0, 0, 0, 0]), p):
			return String(r.get("type", "room"))
	return ""


func _in_rect(rc: Array, p: Vector3) -> bool:
	return p.x > float(rc[0]) and p.x < float(rc[0]) + float(rc[2]) and p.z > float(rc[1]) and p.z < float(rc[1]) + float(rc[3])


# ================================================================= hulpjes

func _label(text: String, size: int, pixel: float, color: Color, width_m: float) -> Label3D:
	var l := Label3D.new()
	l.text = text
	l.font_size = size
	l.pixel_size = pixel
	l.modulate = color
	l.outline_size = 0
	l.shaded = true
	l.double_sided = false
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.width = maxf(10.0, width_m / pixel)
	l.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if _font != null and not _has_greek(text):
		l.font = _font
	return l


## Het lettertype van de posters kent geen Griekse letters.
func _has_greek(text: String) -> bool:
	for i in text.length():
		var u := text.unicode_at(i)
		if u >= 0x370 and u <= 0x3FF or u >= 0x1F00 and u <= 0x1FFF:
			return true
	return false


## Vlak (poster, kaart) net voor de muur.
func _flat(xf: Transform3D, size: Vector2, mat: Material, on_wall := true) -> void:
	var mi := MeshInstance3D.new()
	var qm := QuadMesh.new()
	qm.size = size
	mi.mesh = qm
	mi.material_override = mat
	mi.transform = xf * Transform3D(Basis(), Vector3(0, 0, 0.004))
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if on_wall:
		mi.add_to_group("wall_flat")
	_node.add_child(mi)


func _beam(mat: String, pa: Vector3, pb: Vector3, thick: float) -> void:
	var dir := pb - pa
	var length := dir.length()
	if length < 0.01:
		return
	var x := dir / length
	var up := Vector3.UP - x * x.dot(Vector3.UP)
	if up.length() < 0.01:
		up = Vector3.RIGHT
	up = up.normalized()
	b._box(mat, null, (pa + pb) * 0.5, Vector3(length, thick, thick), Basis(x, up, x.cross(up)))


func _color_mat(c: Color) -> StandardMaterial3D:
	var key := c.to_html()
	if _mat_cache.has(key):
		return _mat_cache[key]
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = 0.8
	_mat_cache[key] = m
	return m


func _metal_mat() -> StandardMaterial3D:
	if _mat_cache.has("metal"):
		return _mat_cache["metal"]
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.72, 0.73, 0.75)
	m.metallic = 0.8
	m.roughness = 0.3
	_mat_cache["metal"] = m
	return m


## Wereldkaart uit ruis: zee, land, graadnet. "old" geeft een vergeelde kaart.
func _map_tex(old: bool) -> Texture2D:
	var key := "map_old" if old else "map"
	if _tex_cache.has(key):
		return _tex_cache[key]
	var w := 256
	var h := 160
	var img := Image.create(w, h, false, Image.FORMAT_RGB8)
	var n := FastNoiseLite.new()
	n.seed = 31 if old else 7
	n.frequency = 0.018
	n.fractal_octaves = 4
	for y in h:
		for x in w:
			var lat := absf(y - h * 0.5) / (h * 0.5)
			var v := n.get_noise_2d(x, y * 1.3) - lat * lat * 0.3 + 0.03
			var col: Color
			if old:
				col = Color(0.86, 0.79, 0.62) if v < 0.06 else Color(0.74, 0.62, 0.44).darkened(clampf(v * 0.6, 0.0, 0.3))
				if absf(v - 0.06) < 0.012:
					col = Color(0.42, 0.3, 0.18)
			else:
				col = Color(0.42, 0.62, 0.8).darkened(clampf(-v * 0.8, 0.0, 0.35)) if v < 0.06 else (Color(0.48, 0.66, 0.38) if v < 0.25 else Color(0.66, 0.55, 0.38))
				if lat > 0.86:
					col = Color(0.92, 0.94, 0.95)
			if x % 32 == 0 or y % 32 == 0:
				col = col.darkened(0.25)
			img.set_pixel(x, y, col)
	img.generate_mipmaps()
	var tex := ImageTexture.create_from_image(img)
	_tex_cache[key] = tex
	return tex


func _flag_tex(subject: String) -> Texture2D:
	var key := "flag_" + subject
	if _tex_cache.has(key):
		return _tex_cache[key]
	var w := 96
	var h := 64
	var img := Image.create(w, h, false, Image.FORMAT_RGB8)
	match subject:
		"frans":
			img.fill_rect(Rect2i(0, 0, 32, h), Color("#0b3c8c"))
			img.fill_rect(Rect2i(32, 0, 32, h), Color("#f4f4f4"))
			img.fill_rect(Rect2i(64, 0, 32, h), Color("#d22b2b"))
		"duits":
			img.fill_rect(Rect2i(0, 0, w, 22), Color("#141414"))
			img.fill_rect(Rect2i(0, 22, w, 21), Color("#cc1f1f"))
			img.fill_rect(Rect2i(0, 43, w, 21), Color("#f2c200"))
		"engels":
			img.fill(Color("#163a7a"))
			for t in range(-6, 7):
				for x in w:
					var y1 := int(round(x * float(h) / w)) + t
					var y2 := int(round((w - 1 - x) * float(h) / w)) + t
					for yy in [y1, y2]:
						if yy >= 0 and yy < h:
							img.set_pixel(x, yy, Color("#f4f4f4") if absi(t) > 2 else Color("#c8202e"))
			img.fill_rect(Rect2i(0, 24, w, 16), Color("#f4f4f4"))
			img.fill_rect(Rect2i(40, 0, 16, h), Color("#f4f4f4"))
			img.fill_rect(Rect2i(0, 28, w, 8), Color("#c8202e"))
			img.fill_rect(Rect2i(44, 0, 8, h), Color("#c8202e"))
		_:
			img.fill_rect(Rect2i(0, 0, w, 22), Color("#ae1c28"))
			img.fill_rect(Rect2i(0, 22, w, 21), Color("#f4f4f4"))
			img.fill_rect(Rect2i(0, 43, w, 21), Color("#21468b"))
	img.generate_mipmaps()
	var tex := ImageTexture.create_from_image(img)
	_tex_cache[key] = tex
	return tex


## Periodiek systeem: vakjes in de vorm van de echte tabel, gekleurd per blok.
func _periodic_tex() -> Texture2D:
	if _tex_cache.has("periodic"):
		return _tex_cache["periodic"]
	var cell := 14
	var w := 18 * cell + 8
	var h := 11 * cell + 8
	var img := Image.create(w, h, false, Image.FORMAT_RGB8)
	img.fill(Color("#f3f1ea"))
	var put := func(col: int, row: int, c: Color) -> void:
		img.fill_rect(Rect2i(4 + col * cell, 14 + row * cell, cell - 2, cell - 2), c)
	var s_block := Color("#e07a6a")
	var p_block := Color("#e8cf6a")
	var d_block := Color("#7aa6d6")
	var f_block := Color("#b38ad1")
	var noble := Color("#f0a35a")
	put.call(0, 0, s_block)
	put.call(17, 0, noble)
	for row in range(1, 7):
		put.call(0, row, s_block)
		put.call(1, row, s_block)
		for col in range(12, 17):
			put.call(col, row, p_block)
		put.call(17, row, noble)
		if row >= 3:
			for col in range(2, 12):
				put.call(col, row, d_block)
	for row in [8, 9]:
		for col in range(2, 17):
			put.call(col, row, f_block)
	img.generate_mipmaps()
	var tex := ImageTexture.create_from_image(img)
	_tex_cache["periodic"] = tex
	return tex


## Grafiek: vraag en aanbod (twee lijnen die elkaar snijden) of staafjes met een trendlijn.
func _chart_tex(supply: bool) -> Texture2D:
	var key := "chart_%s" % supply
	if _tex_cache.has(key):
		return _tex_cache[key]
	var w := 160
	var h := 128
	var img := Image.create(w, h, false, Image.FORMAT_RGB8)
	img.fill(Color("#f6f5f0"))
	img.fill_rect(Rect2i(16, 24, 2, h - 40), Color("#222222"))
	img.fill_rect(Rect2i(16, h - 18, w - 30, 2), Color("#222222"))
	if supply:
		_line(img, Vector2(22, 30), Vector2(w - 20, h - 24), Color("#c0392b"), 2)
		_line(img, Vector2(22, h - 24), Vector2(w - 20, 30), Color("#1f5fa8"), 2)
	else:
		var vals := [0.3, 0.38, 0.35, 0.5, 0.56, 0.52, 0.7, 0.78]
		for i in vals.size():
			var bh := int(vals[i] * (h - 50))
			img.fill_rect(Rect2i(24 + i * 16, h - 18 - bh, 11, bh), Color("#3f7f5f"))
		_line(img, Vector2(28, h - 18 - 0.3 * (h - 50) - 6), Vector2(w - 20, h - 18 - 0.8 * (h - 50) - 6), Color("#c0392b"), 1)
	img.generate_mipmaps()
	var tex := ImageTexture.create_from_image(img)
	_tex_cache[key] = tex
	return tex


func _line(img: Image, a: Vector2, c: Vector2, col: Color, thick: int) -> void:
	var steps := int(a.distance_to(c))
	for i in steps + 1:
		var p := a.lerp(c, float(i) / maxf(1.0, steps))
		img.fill_rect(Rect2i(int(p.x) - thick / 2, int(p.y) - thick / 2, thick, thick), col)


## Nooduitgangpictogram: wit poppetje dat naar een deur rent, op groen.
func _exit_tex() -> Texture2D:
	if _tex_cache.has("exit"):
		return _tex_cache["exit"]
	var w := 96
	var h := 34
	var img := Image.create(w, h, false, Image.FORMAT_RGB8)
	img.fill(Color("#0f9d58"))
	var white := Color("#f4fff6")
	# deur rechts
	img.fill_rect(Rect2i(66, 4, 2, 26), white)
	img.fill_rect(Rect2i(66, 4, 16, 2), white)
	img.fill_rect(Rect2i(80, 4, 2, 26), white)
	# rennend poppetje
	img.fill_rect(Rect2i(46, 5, 6, 6), white)
	_line(img, Vector2(47, 12), Vector2(42, 21), white, 4)
	_line(img, Vector2(42, 21), Vector2(48, 29), white, 3)
	_line(img, Vector2(42, 21), Vector2(35, 27), white, 3)
	_line(img, Vector2(46, 14), Vector2(54, 18), white, 3)
	_line(img, Vector2(45, 14), Vector2(38, 15), white, 3)
	# pijl links
	img.fill_rect(Rect2i(10, 15, 18, 4), white)
	_line(img, Vector2(10, 17), Vector2(17, 10), white, 3)
	_line(img, Vector2(10, 17), Vector2(17, 24), white, 3)
	img.generate_mipmaps()
	var tex := ImageTexture.create_from_image(img)
	_tex_cache["exit"] = tex
	return tex


# ----------------------------------------------------------------- gymzaal en kleedkamers

## Gymzaal (type "gym"), naar de foto's 29, 30 en 70 tot 72: blauwe sportvloer met witte, gele,
## lichtblauwe en rode lijnen, grijze zachte wandbekleding onder en lichte stenen wanden erboven,
## een lichtstraat bovenin aan een lange kant, rode wandrekken aan de korte kanten, vier
## basketbalborden (twee aan de korte muren met een blauwe rand, twee aan rode zwenkarmen),
## touwnetten en ringen aan het plafond, banken, tafeltennistafels en matten.
func gym(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	_begin(room, level, node, elev, "west" if float(rc[2]) >= float(rc[3]) else "north", "Gymzaal")
	_rng.seed = hash(String(room.get("id", "gym")))
	# vloer en lijnen
	_rb("sportvloer_blauw", null, 0.0, _D, 0.0, 0.012, 0.0, _S)
	var lw := 0.05
	_rect_line("lijn_wit", 0.8, lw)
	_rect_line("lijn_geel", 1.6, lw)
	_rect_line("lijn_lichtblauw", 2.5, lw)
	_floor_line("lijn_wit", _D * 0.5 - lw * 0.5, _D * 0.5 + lw * 0.5, 0.8, _S - 0.8)
	_floor_line("lijn_lichtblauw", 0.8, _D - 0.8, _S * 0.5 - lw * 0.5, _S * 0.5 + lw * 0.5)
	for f: float in [0.3, 0.7]:
		_floor_line("lijn_geel", _D * f - lw * 0.5, _D * f + lw * 0.5, 1.6, _S - 1.6)
	# rode middencirkel en bogen bij de korte kanten
	var arcs := [[_D * 0.5, minf(1.8, _S * 0.2), 0.0, TAU], [0.8, minf(3.2, _S * 0.33), -PI * 0.5, PI * 0.5], [_D - 0.8, minf(3.2, _S * 0.33), PI * 0.5, PI * 1.5]]
	for arc in arcs:
		var ca: float = arc[0]
		var r: float = arc[1]
		var n := 36
		for k in n:
			var ang := lerpf(float(arc[2]), float(arc[3]), (k + 0.5) / n)
			var p := Vector3(ca + cos(ang) * r, 0.014, _S * 0.5 + sin(ang) * r)
			if p.x < 0.05 or p.x > _D - 0.05:
				continue
			b._box("lijn_rood", null, _xf * p, Vector3(lw, 0.004, (float(arc[3]) - float(arc[2])) * r / n + 0.01), _xf.basis * Basis(Vector3.UP, -ang))
	# korte wanden: lichte stenen blokken van vloer tot plafond (foto 70)
	for wall in ["front", "back"]:
		for band in [[0.0, 2.6], [2.6, _H]]:
			var y0: float = band[0]
			var y1: float = band[1]
			for seg in _runs(wall, y0 + 0.02, y1 - 0.02):
				var c0: float = seg[0]
				var c1: float = seg[1]
				var xf := _wall_xf(wall, (c0 + c1) * 0.5, 0.0)
				_xb("wand_blokken", null, xf, Vector3(0, (y0 + y1) * 0.5, 0.008), Vector3(c1 - c0, y1 - y0, 0.016))
	# lange wanden: zachte grijze panelen tot 2 m, daarboven lichte steen (foto's 70, 71)
	for wall in ["left", "right"]:
		for seg in _runs(wall, 0.0, 2.0):
			var c0: float = seg[0]
			var c1: float = seg[1]
			var n := maxi(1, int(round((c1 - c0) / 1.2)))
			var pw := (c1 - c0) / n
			for k in n:
				var xf := _wall_xf(wall, c0 + (k + 0.5) * pw, 0.0)
				_xb("wand_zacht", null, xf, Vector3(0, 1.04, 0.03), Vector3(pw - 0.02, 1.92, 0.06))
		for band in [[2.05, 2.6], [2.6, _H]]:
			var y0: float = band[0]
			var y1: float = band[1]
			for seg in _runs(wall, y0, y1 - 0.02):
				var c0: float = seg[0]
				var c1: float = seg[1]
				var xf := _wall_xf(wall, (c0 + c1) * 0.5, 0.0)
				_xb("wand_glad", null, xf, Vector3(0, (y0 + y1) * 0.5, 0.008), Vector3(c1 - c0, y1 - y0, 0.016))
	# lichtstraat bovenin langs de lange muur met de minste openingen
	var lwall := "left"
	var fewest := 1000
	for wall in ["left", "right"]:
		var cnt := 0
		for o in _open:
			if o.wall == wall:
				cnt += 1
		if cnt < fewest:
			fewest = cnt
			lwall = wall
	if _H > 4.0:
		var y0 := _H - 1.5
		var y1 := _H - 0.3
		# het glas licht overdag op en is 's nachts donker, net als de echte ramen
		b._mat_cache["nachtglas@lichtstraat%.2f" % _elev] = b._material("lichtstraat", _elev)
		for seg in _runs(lwall, y0, y1):
			var c0: float = seg[0] + 0.3
			var c1: float = seg[1] - 0.3
			if c1 - c0 < 1.0:
				continue
			var xf := _wall_xf(lwall, (c0 + c1) * 0.5, 0.0)
			_xb("lichtstraat", null, xf, Vector3(0, (y0 + y1) * 0.5, 0.02), Vector3(c1 - c0, y1 - y0, 0.02))
			_xb("frame_grijs", null, xf, Vector3(0, y0 - 0.04, 0.05), Vector3(c1 - c0 + 0.1, 0.08, 0.1))
			_xb("frame_grijs", null, xf, Vector3(0, y1 + 0.03, 0.04), Vector3(c1 - c0 + 0.1, 0.06, 0.08))
			var n := maxi(1, int((c1 - c0) / 1.0))
			for k in n + 1:
				_xb("frame_grijs", null, xf, Vector3(-(c1 - c0) * 0.5 + k * (c1 - c0) / n, (y0 + y1) * 0.5, 0.04), Vector3(0.06, y1 - y0, 0.05))
	# basketbalborden: aan de korte muren met een blauwe rand, aan de lange muur op een zwenkarm
	for wall in ["front", "back"]:
		_basket(wall, _S * 0.5, 1.0, true)
	# op elke lange wand één bord op een rode zwenkarm, schuin tegenover elkaar (foto's 70, 71)
	for pr in [["left", 0.36], ["right", 0.64]]:
		var wall: String = pr[0]
		var f: float = pr[1]
		if _free(wall, _D * f - 1.0, _D * f + 1.0, 2.3, 4.2):
			_basket(wall, _D * f, 1.2, false)
	# rode wandrekken aan weerszijden van de borden op de korte muren
	for wall in ["front", "back"]:
		for off: float in [-2.6, -1.6, 1.6, 2.6]:
			var c := _S * 0.5 + off
			if c > 0.6 and c < _S - 0.6 and _free(wall, c - 0.48, c + 0.48, 0.0, 2.8, 0.05) and _clear(_footprint(wall, c, 0.96, 0.3)):
				_wall_bars(_wall_xf(wall, c, 0.0, 0.06))
	# touwnetten in rode ramen en ringen aan het plafond
	if _H > 4.5:
		for f: float in [0.3, 0.7]:
			var a := _D * f
			var s := _S * 0.3
			var hy := _H - 0.6
			for sg: float in [-1.0, 1.0]:
				_rb("rek_rood", null, a - 1.4, a + 1.4, hy - 0.04, hy + 0.04, s + sg * 1.0 - 0.04, s + sg * 1.0 + 0.04)
				_rb("rek_rood", null, a + sg * 1.4 - 0.04, a + sg * 1.4 + 0.04, hy - 0.04, hy + 0.04, s - 1.0, s + 1.0)
				_rb("kapstok", null, a + sg * 1.2 - 0.01, a + sg * 1.2 + 0.01, hy, _H, s - 0.01, s + 0.01)
			for k in 7:
				var aa := a - 1.2 + k * 0.4
				_beam("touw", _xf * Vector3(aa, hy, s - 1.0), _xf * Vector3(aa, hy - 0.35, s), 0.015)
				_beam("touw", _xf * Vector3(aa, hy - 0.35, s), _xf * Vector3(aa, hy, s + 1.0), 0.015)
			for k in 5:
				var ss := s - 0.8 + k * 0.4
				var sag := 0.35 * (1.0 - pow(ss - s, 2.0))
				_beam("touw", _xf * Vector3(a - 1.4, hy, ss), _xf * Vector3(a, hy - sag, ss), 0.015)
				_beam("touw", _xf * Vector3(a, hy - sag, ss), _xf * Vector3(a + 1.4, hy, ss), 0.015)
		# twee paar ringen
		for k in 2:
			var a := _D * 0.5 + (k - 0.5) * 1.2
			var s := _S * 0.72
			for sg: float in [-1.0, 1.0]:
				var top := _xf * Vector3(a, _H, s + sg * 0.25)
				var low := _xf * Vector3(a, 2.4, s + sg * 0.25)
				_beam("touw", top, low, 0.02)
				var tm := TorusMesh.new()
				tm.inner_radius = 0.09
				tm.outer_radius = 0.11
				tm.rings = 12
				tm.ring_segments = 6
				_prim("eiken", tm, Transform3D(_xf.basis * Basis(Vector3.RIGHT, PI * 0.5), low + Vector3.DOWN * 0.1))
	# gymbanken op de vloer
	for k in 2:
		var a := _D * (0.38 + 0.24 * k)
		var s := _S * 0.42
		if _clear(Rect2(a - 0.3, s - 1.9, 0.6, 3.8)):
			var xf := Transform3D(_xf.basis * Basis(Vector3.UP, PI * 0.5), _xf * Vector3(a, 0, s))
			_xb("bank_hout", _body, xf, Vector3(0, 0.33, 0), Vector3(3.5, 0.05, 0.26))
			_xb("bank_hout", null, xf, Vector3(0, 0.06, 0), Vector3(3.3, 0.04, 0.1))
			for x: float in [-1.5, -0.5, 0.5, 1.5]:
				_xb("chroom", null, xf, Vector3(x, 0.16, 0), Vector3(0.04, 0.3, 0.3))
	# tafeltennistafels langs de lange muur tegenover de lichtstraat
	var ts := _S - 1.6 if lwall == "left" else 1.6
	for f: float in [0.2, 0.8]:
		var a := _D * f
		if _clear(Rect2(a - 1.5, ts - 0.9, 3.0, 1.8)):
			_rb("tafeltennis", null, a - 1.37, a + 1.37, 0.74, 0.76, ts - 0.76, ts + 0.76)
			_rb("lijn_wit", null, a - 1.37, a + 1.37, 0.761, 0.763, ts - 0.01, ts + 0.01)
			_rb("lijn_wit", null, a - 0.012, a + 0.012, 0.76, 0.92, ts - 0.8, ts + 0.8)
			for x: float in [a - 1.0, a + 1.0]:
				for y: float in [ts - 0.55, ts + 0.55]:
					_rb("frame_donker", null, x - 0.025, x + 0.025, 0.0, 0.74, y - 0.025, y + 0.025)
				_rb("frame_donker", null, x - 0.025, x + 0.025, 0.1, 0.14, ts - 0.55, ts + 0.55)
			_col_box(_xf, Vector3(a, 0.46, ts), Vector3(2.74, 0.92, 1.52))
	# matten: twee los op de vloer, een stapel in een hoek
	for k in 2:
		var a := _D * (0.12 + 0.76 * k)
		var s := _S * 0.62
		if _clear(Rect2(a - 1.0, s - 0.6, 2.0, 1.2)):
			_rb("mat_blauw", null, a - 1.0, a + 1.0, 0.0, 0.08, s - 0.5, s + 0.5)
			for ca: float in [a - 0.95, a + 0.95]:
				for cs: float in [s - 0.45, s + 0.45]:
					_rb("mat_oranje", null, ca - 0.05, ca + 0.05, 0.0, 0.09, cs - 0.05, cs + 0.05)
	var corner := Vector2(_D - 1.6, 1.2 if lwall == "right" else _S - 1.2)
	if _clear(Rect2(corner.x - 1.1, corner.y - 0.6, 2.2, 1.2)):
		var p := _xf * Vector3(corner.x, 0, corner.y)
		for k in 5:
			b._box("mat_blauw", null, p + Vector3.UP * (0.04 + k * 0.08), Vector3(2.0, 0.075, 1.0), _xf.basis * Basis(Vector3.UP, _rng.randf_range(-0.06, 0.06)))
		_col_box(Transform3D(_xf.basis, p), Vector3(0, 0.22, 0), Vector3(2.0, 0.44, 1.0))
	_end()


## Lijn op de vloer van a0 tot a1 en van s0 tot s1.
func _floor_line(mat: String, a0: float, a1: float, s0: float, s1: float) -> void:
	_rb(mat, null, a0, a1, 0.012, 0.016, s0, s1)


## Rechthoek van lijnen, m van de muren af.
func _rect_line(mat: String, m: float, lw: float) -> void:
	if _D - 2.0 * m < 2.0 or _S - 2.0 * m < 2.0:
		return
	_floor_line(mat, m, _D - m, m, m + lw)
	_floor_line(mat, m, _D - m, _S - m - lw, _S - m)
	_floor_line(mat, m, m + lw, m, _S - m)
	_floor_line(mat, _D - m - lw, _D - m, m, _S - m)


## Basketbalbord: wit bord met een zwart vierkant, oranje ring met netje. Aan de korte muur op
## een beugel (blauwe rand), aan de lange muur op een rode zwenkarm.
func _basket(wall: String, c: float, out: float, blue: bool) -> void:
	var xf := _wall_xf(wall, c, 0.0)
	var y := 3.35
	_xb("bord_wit", null, xf, Vector3(0, y, out), Vector3(1.8, 1.05, 0.03))
	if blue:
		_xb("bord_blauw", null, xf, Vector3(0, y - 0.5, out - 0.005), Vector3(1.84, 0.08, 0.03))
		for x: float in [-0.9, 0.9]:
			_xb("bord_blauw", null, xf, Vector3(x, y, out - 0.005), Vector3(0.05, 1.08, 0.03))
	for yy: float in [y + 0.07, y - 0.29]:
		_xb("spot_zwart", null, xf, Vector3(0, yy, out + 0.02), Vector3(0.59, 0.03, 0.01))
	for x: float in [-0.28, 0.28]:
		_xb("spot_zwart", null, xf, Vector3(x, y - 0.11, out + 0.02), Vector3(0.03, 0.39, 0.01))
	for x: float in [-0.7, 0.7]:
		_xb("rek_rood", null, xf, Vector3(x, y, out * 0.5), Vector3(0.07, 0.07, out))
		_beam("rek_rood", xf * Vector3(x, y - 1.0, 0.03), xf * Vector3(x, y - 0.1, out - 0.05), 0.05)
	var ring_c := Vector3(0, y - 0.3, out + 0.15 + 0.23)
	for k in 16:
		var ang := k * TAU / 16.0
		var p := xf * (ring_c + Vector3(cos(ang) * 0.23, 0, sin(ang) * 0.23))
		b._box("korf_oranje", null, p, Vector3(0.02, 0.02, 0.1), xf.basis * Basis(Vector3.UP, -ang))
		if k % 2 == 0:
			var q := xf * (ring_c + Vector3(cos(ang) * 0.16, -0.24, sin(ang) * 0.16))
			_beam("touw", p, q, 0.008)
	_xb("korf_oranje", null, xf, ring_c + Vector3(0, 0, -0.24), Vector3(0.1, 0.03, 0.1))


## Rood wandrek met houten sporten; xf staat op de muur, onderaan het midden.
func _wall_bars(xf: Transform3D) -> void:
	for x: float in [-0.44, 0.44]:
		_xb("rek_rood", null, xf, Vector3(x, 1.4, 0.06), Vector3(0.06, 2.8, 0.08))
	_xb("rek_rood", null, xf, Vector3(0, 2.78, 0.06), Vector3(0.94, 0.06, 0.08))
	for k in 17:
		_xb("rek_hout", null, xf, Vector3(0, 0.2 + k * 0.152, 0.06), Vector3(0.84, 0.035, 0.035))
	_col_box(xf, Vector3(0, 1.4, 0.06), Vector3(0.96, 2.8, 0.12))


## Kleedkamer: banken langs de lange muren met een kapstokrail erboven, wat kleren aan de haken,
## en tegels met douchekoppen tegen de achterwand.
func changing_room(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	_begin(room, level, node, elev, "west" if float(rc[2]) >= float(rc[3]) else "north", "Kleedkamer", 1.0)
	_rng.seed = hash(String(room.get("id", "kleedkamer")))
	var walls := ["left", "right"] if _S >= 2.6 else ["left"]
	for wall in walls:
		for seg in _free_runs(wall, 0.5, 1.9):
			if float(seg[1]) - float(seg[0]) > 0.8:
				_bench_with_hooks(wall, float(seg[0]) + 0.05, float(seg[1]) - 0.05)
	# douchewand: tegels en drie douchekoppen tegen de achterwand
	if _free("back", 0.3, _S - 0.3, 0.0, 2.2, 0.05):
		var xf := _wall_xf("back", _S * 0.5, 0.0)
		_xb("tegel_douche", null, xf, Vector3(0, 1.1, 0.01), Vector3(_S - 0.4, 2.2, 0.02))
		for k in 3:
			var x := (k - 1) * minf(0.9, (_S - 0.8) / 3.0)
			_xb("rvs", null, xf, Vector3(x, 1.95, 0.08), Vector3(0.03, 0.03, 0.15))
			_xb("rvs", null, xf, Vector3(x, 1.92, 0.16), Vector3(0.12, 0.03, 0.12))
			_xb("rvs", null, xf, Vector3(x, 1.0, 0.04), Vector3(0.06, 0.1, 0.05))
	_end()


## Stukken langs een muur waar niets in de weg zit (geen deur of raam tot hoogte y1, geen
## loopruimte bij een deur tot diepte depth), als [van, tot].
func _free_runs(wall: String, depth: float, y1: float) -> Array:
	var length := _S if wall in ["front", "back"] else _D
	var out: Array = []
	var seg0 := -1.0
	var step := 0.1
	var c := 0.15
	while c < length - 0.15:
		var ok := _free(wall, c - step * 0.5, c + step * 0.5, 0.0, y1, 0.05) and _clear(_footprint(wall, c, step, depth))
		if ok and seg0 < 0.0:
			seg0 = c - step * 0.5
		elif not ok and seg0 >= 0.0:
			out.append([seg0, c - step * 0.5])
			seg0 = -1.0
		c += step
	if seg0 >= 0.0:
		out.append([seg0, length - 0.15])
	return out


func _bench_with_hooks(wall: String, c0: float, c1: float) -> void:
	var mid := (c0 + c1) * 0.5
	var length := c1 - c0
	var xf := _wall_xf(wall, mid, 0.0)
	_xb("bank_hout", _body, xf, Vector3(0, 0.44, 0.22), Vector3(length, 0.04, 0.36))
	var legs := maxi(1, int(length / 0.9))
	for x in legs + 1:
		var px := -length * 0.5 + 0.1 + x * (length - 0.2) / legs
		_xb("kapstok", null, xf, Vector3(px, 0.22, 0.22), Vector3(0.04, 0.44, 0.32))
	# rail met haken, af en toe een jas of tas eraan
	_xb("bank_hout", null, xf, Vector3(0, 1.62, 0.02), Vector3(length, 0.12, 0.03))
	var n := maxi(1, int(length / 0.3))
	for k in n:
		var hx := -length * 0.5 + (k + 0.5) * length / n
		_xb("kapstok", null, xf, Vector3(hx, 1.6, 0.07), Vector3(0.015, 0.015, 0.09))
		if _rng.randf() < 0.25:
			_xb("kleding_%d" % (_rng.randi() % 3 + 1), null, xf, Vector3(hx, 1.25, 0.1), Vector3(0.36, 0.7, 0.08))
		elif _rng.randf() < 0.1:
			_xb("kleding_%d" % (_rng.randi() % 3 + 1), null, xf, Vector3(hx, 0.6, 0.25), Vector3(0.35, 0.25, 0.22))


## Ruimte met bankjes (type "commons"): banken met rugleuning langs de muur met de ramen,
## en een paar ronde tafeltjes.
func commons(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	_begin(room, level, node, elev, "west" if float(rc[2]) >= float(rc[3]) else "north", "Bankjes", 1.1)
	_rng.seed = hash(String(room.get("id", "bankjes")))
	# de muur met de meeste ramen
	var best := "left"
	var most := -1
	for wall in ["left", "right", "front", "back"]:
		var n := 0
		for o in _open:
			if o.wall == wall and o.kind == "window":
				n += 1
		if n > most:
			most = n
			best = wall
	for seg in _free_runs(best, 0.6, 0.95):
		var bl := float(seg[1]) - float(seg[0]) - 0.1
		if bl < 1.0:
			continue
		var xf := _wall_xf(best, (float(seg[0]) + float(seg[1])) * 0.5, 0.0)
		_xb("bank_hout", _body, xf, Vector3(0, 0.45, 0.3), Vector3(bl, 0.05, 0.45))
		_xb("bank_hout", null, xf, Vector3(0, 0.75, 0.09), Vector3(bl, 0.4, 0.04))
		var legs := int(bl / 1.2) + 1
		for k in legs + 1:
			_xb("kapstok", null, xf, Vector3(-bl * 0.5 + 0.08 + k * (bl - 0.16) / legs, 0.22, 0.3), Vector3(0.05, 0.44, 0.4))
	# een paar ronde tafeltjes, aan de kant tegenover de banken
	var length := _S if best in ["front", "back"] else _D
	var n_tables := clampi(int(length / 4.5), 1, 4)
	for k in n_tables:
		var along := (k + 0.5) * length / n_tables
		var a := along
		var s := _S * (0.62 if best == "left" else 0.38)
		if best in ["front", "back"]:
			a = _D * (0.62 if best == "front" else 0.38)
			s = along
		if _clear(Rect2(a - 1.0, s - 1.0, 2.0, 2.0)):
			_round_table(_xf * Vector3(a, 0, s))
	_end()


# ----------------------------------------------------------------- schaaklokaal

## Schaakborden op ongeveer de helft van de tafeltjes, met een paar stukken erop.
func _chess_sets(seat_pos: Array, dw: float) -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = _checker_tex()
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
	mat.roughness = 0.5
	var face := _xf.basis * Basis(Vector3.UP, PI * 0.5)
	for sp in seat_pos:
		if _rng.randf() > 0.55:
			continue
		var base := _xf * Vector3(float(sp[0]), 0.755, float(sp[1]))
		var size := minf(0.36, dw - 0.06)
		var turn := face * Basis(Vector3.UP, _rng.randf_range(-0.08, 0.08))
		var mi := MeshInstance3D.new()
		var pm := PlaneMesh.new()
		pm.size = Vector2(size, size)
		mi.mesh = pm
		mi.material_override = mat
		mi.transform = Transform3D(turn, base + Vector3.UP * 0.0035)
		_node.add_child(mi)
		b._box("schaak_donker", null, base, Vector3(size + 0.02, 0.006, size + 0.02), turn)
		for k in _rng.randi_range(5, 12):
			var fx := (float(_rng.randi() % 8) - 3.5) / 8.0 * size
			var fz := (float(_rng.randi() % 8) - 3.5) / 8.0 * size
			var tall := _rng.randf_range(0.025, 0.055)
			var mat_name := "stuk_wit" if _rng.randf() < 0.5 else "stuk_zwart"
			var p := base + turn * Vector3(fx, 0.004 + tall * 0.5, fz)
			b._box(mat_name, null, p, Vector3(0.02, tall, 0.02), turn * Basis(Vector3.UP, 0.78))
			b._box(mat_name, null, p + Vector3.DOWN * (tall * 0.5 - 0.004), Vector3(0.03, 0.008, 0.03), turn)


func _checker_tex() -> Texture2D:
	if _tex_cache.has("schaakbord"):
		return _tex_cache["schaakbord"]
	var img := Image.create(8, 8, false, Image.FORMAT_RGB8)
	for x in 8:
		for y in 8:
			img.set_pixel(x, y, Color("#e6d3ae") if (x + y) % 2 == 0 else Color("#6f4a2c"))
	var t := ImageTexture.create_from_image(img)
	_tex_cache["schaakbord"] = t
	return t


# ----------------------------------------------------------------- kantoren en lerarenkamer

## Kantoor (type "office"). De naam bepaalt de inrichting: "rector" krijgt een groot eikenhouten
## bureau met leren stoel, bezoekersstoelen, boekenkasten, een kleed en portretten; "administratie"
## bureaus met schermen, archiefkasten en een kopieerapparaat; anders twee bureaus en een
## vergadertafel.
func office(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	_begin(room, level, node, elev, "west" if float(rc[2]) >= float(rc[3]) else "north", "Kantoor", 1.1)
	_rng.seed = hash(String(room.get("id", "kantoor")))
	var nm := String(room.get("name", "")).to_lower()
	if String(room.get("type", "")) == "meeting_room" or nm.contains("overleg"):
		_meeting_table()
	elif nm.contains("rector"):
		_rector_room()
	elif nm.contains("administratie"):
		_admin_room()
	else:
		_board_room()
	_end()


func _rector_room() -> void:
	# kleed in het midden
	_rb("kleed_rood", null, _D * 0.2, _D * 0.8, 0.0, 0.012, _S * 0.2, _S * 0.8)
	# groot bureau dwars in de kamer, de rector met zijn rug naar het raam (achterkant)
	var a := _D * 0.62
	var s0 := _S * 0.5 - 1.0
	var s1 := _S * 0.5 + 1.0
	if _clear(Rect2(a - 0.6, s0, 1.2, 2.0)):
		_rb("eiken", _body, a - 0.45, a + 0.45, 0.74, 0.8, s0, s1)
		_rb("eiken", _body, a - 0.42, a + 0.42, 0.0, 0.74, s0 + 0.03, s0 + 0.5)
		_rb("eiken", _body, a - 0.42, a + 0.42, 0.0, 0.74, s1 - 0.5, s1 - 0.03)
		_rb("eiken", null, a - 0.43, a - 0.4, 0.1, 0.72, s0 + 0.5, s1 - 0.5)
		_rb("leer_groen", null, a - 0.3, a + 0.3, 0.8, 0.805, s0 + 0.4, s1 - 0.4)
		# leren stoel achter het bureau
		_rb("leer_bruin", _body, a + 0.6, a + 1.15, 0.0, 0.5, _S * 0.5 - 0.3, _S * 0.5 + 0.3)
		_rb("leer_bruin", null, a + 1.05, a + 1.2, 0.5, 1.35, _S * 0.5 - 0.3, _S * 0.5 + 0.3)
		# lamp, inktstel, stapel papier
		_rb("rvs", null, a - 0.25, a - 0.15, 0.8, 1.15, s0 + 0.2, s0 + 0.3)
		_rb("kunststof_groen", null, a - 0.32, a - 0.08, 1.12, 1.2, s0 + 0.12, s0 + 0.38)
		_rb("schrift_2", null, a - 0.2, a + 0.1, 0.8, 0.86, s1 - 0.5, s1 - 0.25)
		# twee bezoekersstoelen aan de voorkant
		for k in 2:
			var cs := _S * 0.5 + (k - 0.5) * 0.9
			_rb("leer_bruin", _body, a - 1.25, a - 0.75, 0.0, 0.46, cs - 0.25, cs + 0.25)
			_rb("leer_bruin", null, a - 1.3, a - 1.2, 0.46, 0.95, cs - 0.25, cs + 0.25)
	# boekenkasten tegen de zijmuren, portretten erboven of ernaast
	for wall in ["left", "right"]:
		var c := _spot(wall, 1.6, 0.0, 2.2, _D * 0.3)
		if not is_nan(c) and _clear(_footprint(wall, c, 1.6, 0.45)):
			_bookcase(_wall_xf(wall, c, 0.0, 0.0), 1.6, 2.2, 0.4, 5)
	for k in 3:
		var where := _wall_place(0.6, 1.5, 2.3)
		if where.is_empty():
			break
		var xf := _wall_xf(where.wall, where.c, 1.9, 0.0)
		_xb("eiken", null, xf, Vector3(0, 0, 0.02), Vector3(0.62, 0.8, 0.04))
		_xb("portret_%d" % (k % 3), null, xf, Vector3(0, 0, 0.045), Vector3(0.5, 0.66, 0.01))
	# staande klok in een hoek
	_rb("eiken", _body, 0.25, 0.7, 0.0, 2.1, _S - 0.75, _S - 0.3)
	_rb("bord_wit", null, 0.69, 0.71, 1.55, 1.85, _S - 0.68, _S - 0.37)
	_end_plant(Vector3(0.5, 0, 0.5))


func _admin_room() -> void:
	# archiefkasten langs de linkermuur
	var c := 0.4
	while c < _D - 0.4:
		if _free("left", c - 0.25, c + 0.25, 0.0, 1.35, 0.05) and _clear(_footprint("left", c, 0.5, 0.65)):
			var xf := _wall_xf("left", c, 0.0, 0.0)
			_xb("archiefkast", _body, xf, Vector3(0, 0.67, 0.32), Vector3(0.48, 1.34, 0.62))
			for k in 4:
				_xb("radiator", null, xf, Vector3(0, 0.2 + k * 0.32, 0.64), Vector3(0.18, 0.025, 0.02))
		c += 0.5
	# rij bureaus met schermen, met stoel en wat papier
	var desks := clampi(int((_D - 1.5) / 2.0), 1, 4)
	for k in desks:
		var a := 1.2 + k * ((_D - 2.4) / maxf(1.0, desks - 1)) if desks > 1 else _D * 0.5
		var s := _S * 0.55
		if _clear(Rect2(a - 0.9, s - 0.6, 1.8, 1.4)):
			_office_desk(a, s)
	# kopieerapparaat in een hoek
	var corner := Vector3(_D - 0.7, 0, _S - 0.6)
	if _clear(Rect2(corner.x - 0.5, corner.z - 0.4, 1.0, 0.8)):
		_rb("kopieer", _body, corner.x - 0.45, corner.x + 0.45, 0.0, 1.05, corner.z - 0.35, corner.z + 0.35)
		_rb("bord_lijst", null, corner.x - 0.4, corner.x + 0.4, 1.05, 1.12, corner.z - 0.3, corner.z + 0.3)
		_rb("digibord", null, corner.x - 0.2, corner.x + 0.05, 1.12, 1.14, corner.z - 0.1, corner.z + 0.1)
	# prikbord met briefjes
	var where := _wall_place(1.2, 1.3, 2.1)
	if not where.is_empty():
		var xf := _wall_xf(where.wall, where.c, 1.7, 0.0)
		_xb("kurk", null, xf, Vector3(0, 0, 0.015), Vector3(1.2, 0.8, 0.03))
		for k in 9:
			_xb("schrift_%d" % (k % 3), null, xf, Vector3(_rng.randf_range(-0.5, 0.5), _rng.randf_range(-0.3, 0.3), 0.034), Vector3(0.14, 0.18, 0.004))
	_end_plant(Vector3(0.5, 0, _S - 0.5))


func _board_room() -> void:
	# vergadertafel met stoelen
	var a := _D * 0.5
	var s := _S * 0.45
	var la := minf(2.4, _D - 2.4)
	if la > 0.8 and _clear(Rect2(a - la * 0.5 - 0.6, s - 1.1, la + 1.2, 2.2)):
		_rb("eiken", _body, a - la * 0.5, a + la * 0.5, 0.72, 0.77, s - 0.5, s + 0.5)
		for x: float in [a - la * 0.5 + 0.1, a + la * 0.5 - 0.1]:
			_rb("eiken", null, x - 0.04, x + 0.04, 0.0, 0.72, s - 0.04, s + 0.04)
		var n := int(la / 0.7)
		for k in n:
			var ca := a - la * 0.5 + (k + 0.5) * la / n
			for side: float in [-1.0, 1.0]:
				_rb("bureaustoel", _body, ca - 0.22, ca + 0.22, 0.42, 0.48, s + side * 0.75 - 0.22, s + side * 0.75 + 0.22)
				_rb("bureaustoel", null, ca - 0.21, ca + 0.21, 0.48, 0.95, s + side * 0.97 - 0.03, s + side * 0.97 + 0.03)
	# twee bureaus tegen de achtermuur
	for k in 2:
		var sd := _S * (0.25 + 0.5 * k)
		if _clear(Rect2(_D - 1.7, sd - 0.9, 1.6, 1.8)):
			_office_desk(_D - 1.0, sd)
	for wall in ["left"]:
		var c := _spot(wall, 1.2, 0.0, 2.0, _D * 0.5)
		if not is_nan(c) and _clear(_footprint(wall, c, 1.2, 0.45)):
			_bookcase(_wall_xf(wall, c, 0.0, 0.0), 1.2, 2.0, 0.4, 4)


## Bureau met scherm, toetsenbord en bureaustoel; de stoel aan de kant van kleine a.
func _office_desk(a: float, s: float) -> void:
	_rb("bureau_blad", _body, a - 0.4, a + 0.4, 0.72, 0.76, s - 0.8, s + 0.8)
	_rb("bureau_onder", _body, a - 0.38, a + 0.38, 0.0, 0.72, s + 0.35, s + 0.78)
	_rb("bureau_onder", null, a - 0.38, a + 0.38, 0.0, 0.72, s - 0.78, s - 0.74)
	_rb("digibord", null, a + 0.15, a + 0.18, 0.86, 1.2, s - 0.28, s + 0.28)
	_rb("bord_lijst", null, a + 0.1, a + 0.24, 0.76, 0.78, s - 0.1, s + 0.1)
	_rb("bord_lijst", null, a + 0.15, a + 0.17, 0.76, 0.88, s - 0.02, s + 0.02)
	_rb("laptop", null, a - 0.15, a + 0.0, 0.76, 0.78, s - 0.25, s + 0.25)
	for k in _rng.randi_range(0, 4):
		_rb("schrift_%d" % (k % 3), null, a - 0.3, a - 0.05, 0.76 + k * 0.01, 0.77 + k * 0.01, s + 0.4, s + 0.7)
	_rb("bureaustoel", _body, a - 0.95, a - 0.5, 0.42, 0.5, s - 0.23, s + 0.23)
	_rb("bureaustoel", null, a - 1.0, a - 0.93, 0.5, 1.0, s - 0.22, s + 0.22)
	_rb("radiator", null, a - 0.75, a - 0.7, 0.05, 0.42, s - 0.025, s + 0.025)


## Plant in een pot (in kamer-coördinaten, y = 0).
func _end_plant(p: Vector3) -> void:
	if not _clear(Rect2(p.x - 0.3, p.z - 0.3, 0.6, 0.6)):
		return
	_rb("terracotta", _body, p.x - 0.18, p.x + 0.18, 0.0, 0.4, p.z - 0.18, p.z + 0.18)
	# de bladeren zijn ook in de weg: je loopt er niet dwars doorheen
	_col_box(_xf, Vector3(p.x, 0.65, p.z), Vector3(0.55, 0.9, 0.55))
	for k in 7:
		var ang := k * TAU / 7.0
		var tip := _xf * Vector3(p.x + cos(ang) * 0.35, 1.0 + _rng.randf_range(-0.15, 0.2), p.z + sin(ang) * 0.35)
		_beam("blad_groen", _xf * Vector3(p.x, 0.38, p.z), tip, 0.06)


## Lerarenkamer (type "teachers_room"): lange tafel met stoelen, een koffiehoek, postvakjes en
## een bank.
func teachers_room(room: Dictionary, level: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	_begin(room, level, node, elev, "west" if float(rc[2]) >= float(rc[3]) else "north", "Lerarenkamer", 1.1)
	_rng.seed = hash(String(room.get("id", "lerarenkamer")))
	# lange tafel in het midden
	var la := _D - 4.0
	var s := _S * 0.5
	if la > 1.5:
		_rb("eiken", _body, 2.0, 2.0 + la, 0.72, 0.77, s - 0.6, s + 0.6)
		for x: float in [2.15, 1.85 + la]:
			for y: float in [s - 0.5, s + 0.5]:
				_rb("aluminium", null, x - 0.03, x + 0.03, 0.0, 0.72, y - 0.03, y + 0.03)
		var n := int(la / 0.65)
		for k in n:
			var ca := 2.0 + (k + 0.5) * la / n
			for side: float in [-1.0, 1.0]:
				if _rng.randf() < 0.85:
					var off := _rng.randf_range(-0.08, 0.12)
					_rb("bureaustoel", _body, ca - 0.21, ca + 0.21, 0.42, 0.48, s + side * (0.85 + off) - 0.21, s + side * (0.85 + off) + 0.21)
					_rb("bureaustoel", null, ca - 0.2, ca + 0.2, 0.48, 0.92, s + side * (1.06 + off) - 0.03, s + side * (1.06 + off) + 0.03)
					SeatSet.add_at(_node, _xf * Vector3(ca, 0, s + side * (0.85 + off)), _xf.basis.z * -side)
			if _rng.randf() < 0.4:
				_rb("mok", null, ca - 0.04, ca + 0.04, 0.77, 0.87, s - 0.3, s - 0.22)
	# koffiehoek: aanrecht met koffiezetapparaat tegen de voormuur
	var c := _spot("front", 2.4, 0.0, 1.0, _S * 0.3)
	if not is_nan(c):
		var xf := _wall_xf("front", c, 0.0, 0.0)
		_xb("bureau_onder", _body, xf, Vector3(0, 0.45, 0.3), Vector3(2.4, 0.9, 0.6))
		_xb("labtafel_blad", null, xf, Vector3(0, 0.92, 0.31), Vector3(2.44, 0.04, 0.64))
		_xb("laptop", null, xf, Vector3(-0.6, 1.12, 0.25), Vector3(0.3, 0.38, 0.35))
		_xb("rvs", null, xf, Vector3(-0.6, 1.0, 0.42), Vector3(0.12, 0.12, 0.1))
		for k in 5:
			_xb("mok", null, xf, Vector3(0.2 + k * 0.12, 0.99, 0.35), Vector3(0.08, 0.1, 0.08))
	# postvakjes tegen de achtermuur
	var cp := _spot("back", 2.0, 0.9, 2.1, _S * 0.5)
	if not is_nan(cp):
		var xf := _wall_xf("back", cp, 0.0, 0.0)
		_xb("eiken", _body, xf, Vector3(0, 1.5, 0.2), Vector3(2.0, 1.2, 0.4))
		for row in 5:
			for col in 8:
				_xb("radiator", null, xf, Vector3(-0.875 + col * 0.25, 1.0 + row * 0.24, 0.41), Vector3(0.22, 0.2, 0.01))
				if _rng.randf() < 0.45:
					_xb("schrift_%d" % ((row + col) % 3), null, xf, Vector3(-0.875 + col * 0.25, 0.98 + row * 0.24, 0.4), Vector3(0.18, 0.05, 0.03))
	# bank langs een zijmuur, niet voor een kast waar je in kunt kruipen
	for wall in ["right", "left"]:
		var cb := _spot(wall, 2.0, 0.0, 0.9, _D * 0.5)
		if is_nan(cb) or not _clear(_footprint(wall, cb, 2.0, 0.9)):
			continue
		var xf := _wall_xf(wall, cb, 0.0, 0.0)
		var near_hide := false
		for m in level.get("markers", []):
			var at: Array = m.get("at", [0, 0])
			if String(m.get("type", "")) == "verstopplek" and Vector2(float(at[0]), float(at[1])).distance_to(Vector2(xf.origin.x, xf.origin.z)) < 2.0:
				near_hide = true
		if near_hide:
			continue
		_xb("leer_bruin", _body, xf, Vector3(0, 0.22, 0.45), Vector3(2.0, 0.44, 0.8))
		_xb("leer_bruin", null, xf, Vector3(0, 0.6, 0.1), Vector3(2.0, 0.5, 0.2))
		break
	_end_plant(Vector3(_D - 0.5, 0, 0.5))
	_end()
