class_name OutsideBuilder
extends RefCounted
## Buiten: gevels van baksteen om het hele gebouw, natuurstenen banden, kroonlijst, leien
## daken met dakkapellen, trapgevels op de zolder, een plein met fietsenstalling, geparkeerde
## auto's, een muur met poort, de meisjestuin, en een straat rondom met stoepen, bomen,
## lantaarns en huizen aan de overkant (sommige ramen verlicht).
## Instelbaar met "outside" in building.json:
##   { "street_side": "all", "margin": 22, "lamp_spacing": 18,
##     "walls": [[x0, z0, x1, z1], ...], "gate": {"at": [x, z], "width": 4.5},
##     "bike_shed": [x, z, lengte, diepte], "cars": [[x, z, yaw], ...] }
## Alles buiten is los van de navigatie: docenten blijven binnen (zie BuildingBuilder.is_indoor).

const MATERIALS := {
	"gevel_baksteen": {"pattern": "paint", "base": "#86726c", "roughness": 0.9, "grime": 0.35, "pbr": "Bricks059", "pbr_scale": 1.0, "pbr_mode": "full"},
	"dak_lei": {"pattern": "paint", "base": "#7d8590", "roughness": 0.55, "grime": 0.2, "pbr": "RoofingTiles013A", "pbr_scale": 1.6, "pbr_mode": "full"},
	"dak_plat": {"pattern": "paint", "base": "#2b2d30", "roughness": 0.7, "grime": 0.4},
	"dak_zink": {"pattern": "paint", "base": "#6f767c", "roughness": 0.4, "grime": 0.3},
	"straat_asfalt": {"pattern": "paint", "base": "#7a7a7a", "roughness": 0.85, "grime": 0.3, "pbr": "Asphalt010", "pbr_scale": 3.0, "pbr_mode": "full"},
	"stoep_klinker": {"pattern": "paint", "base": "#8a8580", "roughness": 0.8, "grime": 0.35, "pbr": "PavingStones070", "pbr_scale": 1.6, "pbr_mode": "full"},
	"tramrail": {"pattern": "paint", "base": "#7c7f82", "roughness": 0.25, "grime": 0.1},
	"huis_baksteen_a": {"pattern": "paint", "base": "#8c6a5c", "roughness": 0.9, "grime": 0.4, "pbr": "Bricks059", "pbr_scale": 1.0, "pbr_mode": "full"},
	"huis_baksteen_b": {"pattern": "paint", "base": "#6c5c58", "roughness": 0.9, "grime": 0.4, "pbr": "Bricks059", "pbr_scale": 1.0, "pbr_mode": "full"},
	"huis_baksteen_c": {"pattern": "paint", "base": "#a08876", "roughness": 0.9, "grime": 0.4, "pbr": "Bricks059", "pbr_scale": 1.0, "pbr_mode": "full"},
	"huis_pleister": {"pattern": "plaster", "base": "#d6d0c3", "roughness": 0.85, "grime": 0.45},
	"huis_raam": {"pattern": "paint", "base": "#0d1218", "roughness": 0.08, "grime": 0.0},
	"huis_raam_licht": {"pattern": "paint", "base": "#ffc982", "roughness": 0.3, "grime": 0.0, "emission": 1.8},
	"huis_raam_gordijn": {"pattern": "paint", "base": "#c98450", "roughness": 0.6, "grime": 0.0, "emission": 0.7},
	"huis_deur": {"pattern": "paint", "base": "#26332d", "roughness": 0.5, "grime": 0.2},
	"boom_stam": {"pattern": "paint", "base": "#3a3029", "roughness": 0.95, "grime": 0.4},
	"boom_blad": {"pattern": "plaster", "base": "#26341f", "roughness": 0.95, "grime": 0.5},
	"heg": {"pattern": "plaster", "base": "#1e2b19", "roughness": 0.95, "grime": 0.5},
	"gras_tuin": {"pattern": "paint", "base": "#6f7b5e", "roughness": 0.95, "grime": 0.3, "pbr": "Grass004", "pbr_scale": 2.0, "pbr_mode": "full"},
	"smeedijzer": {"pattern": "paint", "base": "#141516", "roughness": 0.45, "grime": 0.1},
	"stalling_hout": {"pattern": "paint", "base": "#e6dfcf", "roughness": 0.6, "grime": 0.3},
	"poort_gewelf": {"pattern": "paint", "base": "#c9a35c", "roughness": 0.85, "grime": 0.3, "pbr": "Bricks059", "pbr_scale": 0.8, "pbr_mode": "full"},
	"auto_wit": {"pattern": "paint", "base": "#d9dbdc", "roughness": 0.2, "grime": 0.1},
	"auto_rood": {"pattern": "paint", "base": "#7e1d1d", "roughness": 0.2, "grime": 0.1},
	"auto_grijs": {"pattern": "paint", "base": "#3a3d42", "roughness": 0.2, "grime": 0.1},
	"auto_blauw": {"pattern": "paint", "base": "#26344c", "roughness": 0.2, "grime": 0.1},
	"auto_glas": {"pattern": "paint", "base": "#0c1014", "roughness": 0.05, "grime": 0.0},
	"rubber": {"pattern": "paint", "base": "#111111", "roughness": 0.8, "grime": 0.0},
}
const CAR_COLORS := ["auto_wit", "auto_rood", "auto_grijs", "auto_blauw", "auto_wit", "auto_grijs"]

var b: BuildingBuilder
var _rooms: Array = []        # [{rect, y0, y1, outdoor, level, room}] over alle verdiepingen
var _wheels: Array[Transform3D] = []
var _bike_wheels: Array[Transform3D] = []
var _crowns: Array[Transform3D] = []
var _rng := RandomNumberGenerator.new()
## Botsvorm voor alles buiten (gevels, bomen, lantaarns): anders loop je erdoorheen.
var _body: StaticBody3D


func _init(builder: BuildingBuilder) -> void:
	b = builder


func build(root: Node3D) -> void:
	var cfg: Dictionary = b.data.get("outside", {})
	if cfg.get("enabled", true) == false:
		return
	var mats: Dictionary = b.data.get("materials", {})
	for k in MATERIALS:
		if not mats.has(k):
			mats[k] = MATERIALS[k]
	b.data["materials"] = mats
	_rng.seed = 1907
	_collect_rooms()

	var node := Node3D.new()
	node.name = "Buiten"
	root.add_child(node)
	var body := StaticBody3D.new()
	body.set_meta("surface", "tile")
	node.add_child(body)
	_body = body

	b._parts = {}
	_facades(body)
	_masses()
	b._commit_parts(node, 0.0)

	b._parts = {}
	_roofs()
	b._commit_parts(node, 0.0)

	b._parts = {}
	_streets(cfg, body, node)
	_courtyard(cfg, body)
	for r in _rooms:
		if r.outdoor and bool(r.room.get("garden", false)):
			_garden(r, body)
	b._commit_parts(node, 0.0)
	_multimeshes(node)


# ---------------------------------------------------------------- ruimtes

func _collect_rooms() -> void:
	_rooms.clear()
	for level in b.data.get("levels", []):
		var e := float(level.get("elevation", 0.0))
		for r in level.get("rooms", []):
			var rc: Array = r.get("rect", [0, 0, 1, 1])
			var outdoor := String(r.get("type", "")) == "outdoor"
			var h := float(r.get("height", 2.6 if outdoor else level.get("height", 3.2)))
			_rooms.append({
				"rect": [float(rc[0]), float(rc[1]), float(rc[2]), float(rc[3])], "y0": e, "y1": e + h,
				"outdoor": outdoor, "level": level, "room": r, "elev": e, "h": h,
			})


## Ligt er tegen deze kant (lijn, richting naar buiten) een binnenruimte op hoogte y?
func _covered(along_x: bool, line: float, outward: float, s: float, e: float, y: float, self_room: Dictionary) -> Array:
	var cover: Array = []
	for o in _rooms:
		if is_same(o, self_room) or o.outdoor:
			continue
		if y < o.y0 - 0.05 or y > o.y1 + 0.25:
			continue
		var rc: Array = o.rect
		var near: float
		var o_s: float
		var o_e: float
		if along_x:
			near = rc[1] if outward > 0.0 else rc[1] + rc[3]
			o_s = rc[0]
			o_e = rc[0] + rc[2]
			# ook een ruimte die over de lijn heen ligt, telt als bedekt
			if absf(near - line) > 0.05 and not (rc[1] < line - 0.05 and rc[1] + rc[3] > line + 0.05):
				continue
		else:
			near = rc[0] if outward > 0.0 else rc[0] + rc[2]
			o_s = rc[1]
			o_e = rc[1] + rc[3]
			if absf(near - line) > 0.05 and not (rc[0] < line - 0.05 and rc[0] + rc[2] > line + 0.05):
				continue
		if o_e > s and o_s < e:
			cover.append([maxf(s, o_s), minf(e, o_e)])
	return _subtract([[s, e]], cover)


func _next_elevation(elev: float) -> float:
	var best := INF
	for level in b.data.get("levels", []):
		var e := float(level.get("elevation", 0.0))
		if e > elev + 0.5 and e < best:
			best = e
	return best if best < INF else elev


func _has_ceiling_hole(r: Dictionary) -> bool:
	var rc: Array = r.rect
	for hole in b.ceiling_holes.get(String(r.level.get("id", "")), []):
		var ox := minf(rc[0] + rc[2], float(hole[0]) + float(hole[2])) - maxf(rc[0], float(hole[0]))
		var oz := minf(rc[1] + rc[3], float(hole[1]) + float(hole[3])) - maxf(rc[1], float(hole[1]))
		if ox > 0.05 and oz > 0.05:
			return true
	return false


## Wandmateriaal van de ruimte die tegen dit stuk muur ligt.
func _cover_mat(along_x: bool, line: float, outward: float, s: float, e: float, y: float, self_room: Dictionary) -> String:
	var mid := (s + e) * 0.5
	for o in _rooms:
		if is_same(o, self_room) or o.outdoor:
			continue
		if y < o.y0 - 0.05 or y > o.y1 + 0.25:
			continue
		if _covered(along_x, line, outward, mid - 0.01, mid + 0.01, y, self_room).is_empty():
			var rc: Array = o.rect
			var near: float = (rc[1] if outward > 0.0 else rc[1] + rc[3]) if along_x else (rc[0] if outward > 0.0 else rc[0] + rc[2])
			var o_s: float = rc[0] if along_x else rc[1]
			var o_e: float = o_s + (rc[2] if along_x else rc[3])
			if absf(near - line) < 0.05 and mid > o_s and mid < o_e:
				return String(o.room.get("wall", "gevel_baksteen"))
	return "gevel_baksteen"


static func _subtract(pieces: Array, holes: Array) -> Array:
	var out := pieces
	for h in holes:
		var next: Array = []
		for p in out:
			if h[1] <= p[0] or h[0] >= p[1]:
				next.append(p)
				continue
			if h[0] > p[0]:
				next.append([p[0], h[0]])
			if h[1] < p[1]:
				next.append([h[1], p[1]])
		out = next
	var clean: Array = []
	for p in out:
		if p[1] - p[0] > 0.05:
			clean.append(p)
	return clean


## Staat er een ruimte op een hogere verdieping boven (een deel van) deze ruimte?
func _has_room_above(r: Dictionary) -> bool:
	var rc: Array = r.rect
	for o in _rooms:
		if o.elev <= r.elev + 0.5 or o.outdoor:
			continue
		var oc: Array = o.rect
		var ox := minf(rc[0] + rc[2], oc[0] + oc[2]) - maxf(rc[0], oc[0])
		var oz := minf(rc[1] + rc[3], oc[1] + oc[3]) - maxf(rc[1], oc[1])
		if ox > 0.3 and oz > 0.3:
			return true
	return false


func _rects_above(r: Dictionary) -> Array:
	var out: Array = []
	for o in _rooms:
		if o.elev > r.elev + 0.5 and not o.outdoor:
			out.append(o.rect)
	return out


# ---------------------------------------------------------------- gevels

## Elke buitenmuur krijgt aan de buitenkant de tweede helft van de muur in baksteen. Grenst er
## een ruimte aan, dan valt die helft precies in de muur van de buurman en zie je hem niet.
func _facades(body: StaticBody3D) -> void:
	var t := b.wall_t
	for r in _rooms:
		if r.outdoor:
			continue
		var room: Dictionary = r.room
		var ctype := String(room.get("ceiling", {}).get("type", "flat"))
		var openings := b._collect_openings(r.level)
		var rc: Array = r.rect
		var elev: float = r.elev
		var h: float = r.h
		var top_room := not _has_room_above(r)
		var open_sides: Array = room.get("open_sides", [])
		for side in BuildingBuilder.SIDES:
			if side in open_sides:
				continue
			var along_x: bool = side in ["north", "south"]
			var outward := -1.0 if side in ["north", "west"] else 1.0
			var line: float = {"north": rc[1], "south": rc[1] + rc[3], "west": rc[0], "east": rc[0] + rc[2]}[side]
			var s: float = rc[0] if along_x else rc[1]
			var e: float = s + (rc[2] if along_x else rc[3])
			var holes: Array = []
			for o in openings:
				if (o.axis == "x") != along_x:
					continue
				var across: float = o.z if along_x else o.x
				var along: float = o.x if along_x else o.z
				if absf(across - line) > t + 0.01 or along < s - 0.01 or along > e + 0.01:
					continue
				holes.append(o)
			if ctype == "pitched":
				_attic_side(room, r, side, along_x, line, outward, s, e, holes)
				continue
			var y_bot := elev - (0.25 if elev < 0.5 else 0.2)
			var y_top := elev + h + 0.2
			# buiten baksteen; waar een buurman ligt, krijgt de muurhelft het materiaal van de buurman,
			# zodat een kier in zijn muur (bij een trapgat) gewoon zijn eigen muur laat zien
			var mid_y := elev + h * 0.5
			var free := _covered(along_x, line, outward, s, e, mid_y, r)
			for piece in free:
				var ps: float = piece[0] - (t if along_x and absf(piece[0] - s) < 0.01 else 0.0)
				var pe: float = piece[1] + (t if along_x and absf(piece[1] - e) < 0.01 else 0.0)
				_skin(along_x, line, outward, ps, pe, y_bot, y_top, elev, holes, "gevel_baksteen", body)
			for piece in _subtract([[s, e]], free):
				var mat := _cover_mat(along_x, line, outward, piece[0], piece[1], mid_y, r)
				_skin(along_x, line, outward, piece[0], piece[1], y_bot, y_top, elev, holes, mat, body)
			# boven een trapgat ontbreekt de plafondplaat: daar loopt de muur door tot de vloer erboven
			var next_e := _next_elevation(elev)
			if next_e > elev + h + 0.05 and _has_ceiling_hole(r):
				var inner := line - outward * (t * 0.5)
				_piece(along_x, inner, t, s, e, elev + h - 0.02, next_e + 0.02, String(room.get("wall", "gevel_baksteen")), body)
			# versieringen alleen waar het echt buiten is
			_window_stone(r, along_x, line, outward, s, e, elev, holes)
			_band(r, along_x, line, outward, s, e, elev - 0.12, 0.24, 0.07, "zandsteen", holes, elev)
			if elev < 0.5:
				_band(r, along_x, line, outward, s, e, 0.15, 0.7, 0.05, "hardsteen", holes, elev)
			if top_room and ctype != "none":
				_band(r, along_x, line, outward, s, e, elev + h + 0.25, 0.4, 0.35, "zandsteen", [], elev)
				_mansard(r, along_x, line, outward, s, e, elev + h + 0.45)


## Muurhelft met gaten voor deuren en ramen.
func _skin(along_x: bool, line: float, outward: float, s: float, e: float, y0: float, y1: float,
		elev: float, holes: Array, mat: String, body: StaticBody3D) -> void:
	var t := b.wall_t - 0.02
	var center := line + outward * (t * 0.5)
	var hs: Array = []
	for o in holes:
		var along: float = o.x if along_x else o.z
		hs.append([along - o.width * 0.5, along + o.width * 0.5, elev + float(o.y0), elev + float(o.y1)])
	hs.sort_custom(func(p, q): return p[0] < q[0])
	var cursor := s
	for hole in hs:
		_piece(along_x, center, t, cursor, hole[0], y0, y1, mat, body)
		_piece(along_x, center, t, hole[0], hole[1], y0, hole[2], mat, body)
		_piece(along_x, center, t, hole[0], hole[1], hole[3], y1, mat, body)
		cursor = maxf(cursor, hole[1])
	_piece(along_x, center, t, cursor, e, y0, y1, mat, body)


func _piece(along_x: bool, center: float, thick: float, s: float, e: float, y0: float, y1: float, mat: String, body: StaticBody3D) -> void:
	if e - s < 0.01 or y1 - y0 < 0.01:
		return
	var mid := (s + e) * 0.5
	if along_x:
		b._box(mat, body, Vector3(mid, (y0 + y1) * 0.5, center), Vector3(e - s, y1 - y0, thick))
	else:
		b._box(mat, body, Vector3(center, (y0 + y1) * 0.5, mid), Vector3(thick, y1 - y0, e - s))


## Een uitstekende band langs de gevel (plint, verdiepingsband, kroonlijst), met onderbrekingen
## waar een deur of raam zit en waar een andere ruimte tegen de muur ligt.
func _band(r: Dictionary, along_x: bool, line: float, outward: float, s: float, e: float, y: float, hgt: float,
		depth: float, mat: String, holes: Array, elev: float) -> void:
	var free := _covered(along_x, line, outward, s, e, y, r)
	var cut: Array = []
	for o in holes:
		if elev + float(o.y0) < y + hgt * 0.5 and elev + float(o.y1) > y - hgt * 0.5:
			var along: float = o.x if along_x else o.z
			cut.append([along - o.width * 0.5 - 0.02, along + o.width * 0.5 + 0.02])
	free = _subtract(free, cut)
	var center := line + outward * (b.wall_t + depth * 0.5 - 0.02)
	for p in free:
		_piece(along_x, center, depth, p[0] - 0.02, p[1] + 0.02, y - hgt * 0.5, y + hgt * 0.5, mat, null)


## Natuurstenen lekdorpel en latei bij elk buitenraam, plus extra roeden in het glas.
func _window_stone(r: Dictionary, along_x: bool, line: float, outward: float, s: float, e: float, elev: float, holes: Array) -> void:
	var t := b.wall_t
	for o in holes:
		if o.kind != "window":
			continue
		var along: float = o.x if along_x else o.z
		var y0: float = elev + float(o.y0)
		var y1: float = elev + float(o.y1)
		var w: float = o.width
		var outside := _covered(along_x, line, outward, along - 0.05, along + 0.05, (y0 + y1) * 0.5, r).size() > 0
		if outside:
			_piece(along_x, line + outward * (t + 0.05), 0.2, along - w * 0.5 - 0.1, along + w * 0.5 + 0.1, y0 - 0.1, y0 + 0.02, "zandsteen", null)
			_piece(along_x, line + outward * (t + 0.02), 0.1, along - w * 0.5 - 0.18, along + w * 0.5 + 0.18, y1, y1 + 0.24, "zandsteen", null)
		# roedeverdeling: zes ruiten per raamvak (de builder maakt al de middenstijl en het kalf)
		var hgt := y1 - y0
		var glass := line + outward * 0.03
		for f: float in [0.25, 0.75]:
			_piece(along_x, glass, 0.03, along - w * 0.5 + w * f - 0.018, along - w * 0.5 + w * f + 0.018, y0, y1, "kozijn", null)
		for f: float in [0.35, 0.82]:
			var yy := y0 + hgt * f
			_piece(along_x, glass, 0.03, along - w * 0.5, along + w * 0.5, yy - 0.018, yy + 0.018, "kozijn", null)


## Steil leien dakvlak (mansardekap) langs de buitenkant van de bovenste ruimtes, met dakkapellen.
func _mansard(r: Dictionary, along_x: bool, line: float, outward: float, s: float, e: float, y: float) -> void:
	var free := _covered(along_x, line, outward, s, e, y - 0.6, r)
	var rise := 2.4
	var ang := deg_to_rad(64.0)
	var run := rise / tan(ang)
	var slant := rise / sin(ang)
	var out_v := Vector3(0, 0, outward) if along_x else Vector3(outward, 0, 0)
	var u := Vector3.RIGHT if along_x else Vector3.BACK
	var up_dir := (Vector3.UP * sin(ang) - out_v * cos(ang)).normalized()
	var n := u.cross(up_dir)
	var basis := Basis(u, up_dir, n)
	var foot_off := b.wall_t + 0.3
	for p in free:
		var mid := (float(p[0]) + float(p[1])) * 0.5
		var length := float(p[1]) - float(p[0]) + 0.6
		var foot := (Vector3(mid, y, line) if along_x else Vector3(line, y, mid)) + out_v * foot_off
		b._box("dak_lei", null, foot + up_dir * (slant * 0.5), Vector3(length, slant, 0.14), basis)
		# goot
		b._box("dak_zink", null, foot + Vector3.UP * 0.05 + out_v * 0.05, (Vector3(length, 0.14, 0.2) if along_x else Vector3(0.2, 0.14, length)))
		# dakkapellen om de 4,5 m: voorkant 0,7 m buiten de muurlijn, door het dakvlak heen
		var count := int((float(p[1]) - float(p[0]) - 1.5) / 4.5)
		for i in count:
			var c := float(p[0]) + (float(p[1]) - float(p[0])) * (i + 0.5) / count
			var base := Vector3(c, y + 0.35, line) if along_x else Vector3(line, y + 0.35, c)
			b._box("gevel_baksteen", null, base + Vector3.UP * 0.8, _flat(u, 1.3, 1.6, 1.4))
			b._box("dak_lei", null, base + Vector3.UP * 1.66, _flat(u, 1.5, 0.14, 1.6))
			b._box("kozijn", null, base + Vector3.UP * 0.85 + out_v * 0.7, _flat(u, 0.9, 1.1, 0.04))
			b._box("huis_raam", null, base + Vector3.UP * 0.85 + out_v * 0.72, _flat(u, 0.72, 0.92, 0.04))


## Zolder: baksteen tot de knieschot, trapgevels op de kopse kanten.
func _attic_side(room: Dictionary, r: Dictionary, side: String, along_x: bool, line: float, outward: float,
		s: float, e: float, holes: Array) -> void:
	var c: Dictionary = room.get("ceiling", {})
	var knee := float(c.get("knee_height", 1.0))
	var ridge := float(c.get("ridge_height", 4.0))
	var ridge_x := String(c.get("ridge_axis", "x")) == "x"
	var elev: float = r.elev
	var t := b.wall_t
	var gable := along_x != ridge_x
	_skin(along_x, line, outward, s - t, e + t, elev - 0.2, elev + knee + 0.15, elev, holes, "gevel_baksteen", null)
	if not gable:
		return
	# trapgevel: treden die boven het dakvlak uitsteken
	var steps := 5
	var span := e - s
	var dh := (ridge - knee + 0.9) / steps
	var center := line + outward * ((t - 0.02) * 0.5)
	for i in steps:
		var y0 := elev + knee + dh * i
		var frac := float(i) / steps
		var half := span * 0.5 * (1.0 - frac) + 0.25
		var mid := (s + e) * 0.5
		# niet waar een ruimte tegen de gevel ligt (de torenkamer) en niet door een deur heen
		var free := _covered(along_x, line, outward, mid - half, mid + half, y0 + dh * 0.5, r)
		var cut: Array = []
		for o in holes:
			if elev + float(o.y1) > y0 and elev + float(o.y0) < y0 + dh:
				var along: float = o.x if along_x else o.z
				cut.append([along - o.width * 0.5, along + o.width * 0.5])
		for pc in _subtract(free, cut):
			_piece(along_x, center, t - 0.02, pc[0], pc[1], y0, y0 + dh + 0.02, "gevel_baksteen", null)
		_piece(along_x, line + outward * (t * 0.5), t + 0.12, mid - half - 0.06, mid - half + 0.5, y0 + dh, y0 + dh + 0.12, "zandsteen", null)
		_piece(along_x, line + outward * (t * 0.5), t + 0.12, mid + half - 0.5, mid + half + 0.06, y0 + dh, y0 + dh + 0.12, "zandsteen", null)


## Waar een verdieping uitsteekt boven een plek zonder ruimte eronder, komt metselwerk tot op
## de verdieping eronder (of de grond), zodat niets in de lucht zweeft.
func _masses() -> void:
	var levels: Array = b.data.get("levels", []).duplicate()
	levels.sort_custom(func(p, q): return float(p.get("elevation", 0.0)) < float(q.get("elevation", 0.0)))
	for li in range(1, levels.size()):
		for room in levels[li].get("rooms", []):
			if String(room.get("type", "")) == "outdoor":
				continue
			var rc: Array = room.get("rect")
			var region: Array = [[float(rc[0]), float(rc[1]), float(rc[0]) + float(rc[2]), float(rc[1]) + float(rc[3])]]
			for k in range(li - 1, -1, -1):
				var below: Array = []
				for o in levels[k].get("rooms", []):
					below.append(o.get("rect"))
				var next: Array = []
				for piece in region:
					var rest := BuildingBuilder.subtract_rects(piece, below)
					next.append_array(rest)
				region = next
				var y0 := float(levels[k].get("elevation", 0.0)) - (0.3 if k == 0 else 0.0)
				var y1 := float(levels[k + 1].get("elevation", 0.0)) - 0.2
				# een blok dat voor een raam zou staan, komt er helemaal niet (geen gaten erin
				# snijden: dat gaf rafelige inkepingen in de gevel)
				var clear := _window_clearance(levels[k])
				for piece in region:
					var w: float = piece[2] - piece[0]
					var d: float = piece[3] - piece[1]
					if w <= 0.05 or d <= 0.05:
						continue
					var blocks := false
					for c in clear:
						if float(c[0]) < piece[2] and float(c[0]) + float(c[2]) > piece[0] and float(c[1]) < piece[3] and float(c[1]) + float(c[3]) > piece[1]:
							blocks = true
					if not blocks:
						b._box("gevel_baksteen", _body, Vector3(piece[0] + w * 0.5, (y0 + y1) * 0.5, piece[1] + d * 0.5), Vector3(w, y1 - y0, d))
				if region.is_empty():
					break


## Rechthoeken van 3 m diep voor elk buitenraam van deze verdieping, aan de buitenkant.
func _window_clearance(level: Dictionary) -> Array:
	var out: Array = []
	var rooms: Array = level.get("rooms", [])
	for o in b._collect_openings(level):
		if o.kind != "window":
			continue
		var x: float = o.x
		var z: float = o.z
		var half: float = o.width * 0.5 + 0.4
		var depth := 3.0
		for sgn: float in [-1.0, 1.0]:
			var probe := Vector2(x, z + sgn * 0.4) if o.axis == "x" else Vector2(x + sgn * 0.4, z)
			var inside := false
			for r in rooms:
				var rc: Array = r.get("rect")
				if probe.x > float(rc[0]) and probe.x < float(rc[0]) + float(rc[2]) and probe.y > float(rc[1]) and probe.y < float(rc[1]) + float(rc[3]):
					inside = true
			if inside:
				continue
			if o.axis == "x":
				out.append([x - half, z if sgn > 0.0 else z - depth, half * 2.0, depth])
			else:
				out.append([x if sgn > 0.0 else x - depth, z - half, depth, half * 2.0])
	return out


# ---------------------------------------------------------------- daken

func _roofs() -> void:
	for r in _rooms:
		if r.outdoor:
			continue
		var room: Dictionary = r.room
		var ctype := String(room.get("ceiling", {}).get("type", "flat"))
		var rc: Array = r.rect
		if ctype == "pitched":
			_attic_roof(room, r)
			continue
		# open naar boven (een keldertrap naar buiten): geen dak
		if ctype == "none":
			continue
		var y: float = r.y1 + 0.2
		var pieces := BuildingBuilder.subtract_rects([rc[0], rc[1], rc[0] + rc[2], rc[1] + rc[3]], _rects_above(r))
		var top_room := not _has_room_above(r)
		for p in pieces:
			var w: float = p[2] - p[0]
			var d: float = p[3] - p[1]
			if w < 0.05 or d < 0.05:
				continue
			b._box("dak_plat", null, Vector3(p[0] + w * 0.5, y + 0.12, p[1] + d * 0.5), Vector3(w + 0.02, 0.24, d + 0.02))
			if top_room:
				# platte bovenkant van de mansardekap
				b._box("dak_plat", null, Vector3(p[0] + w * 0.5, y + 2.7, p[1] + d * 0.5), Vector3(w + 0.02, 0.15, d + 0.02))


## Leien zadeldak over de examenzolder, met schoorstenen.
func _attic_roof(room: Dictionary, r: Dictionary) -> void:
	var c: Dictionary = room.get("ceiling", {})
	var knee := float(c.get("knee_height", 1.0))
	var ridge := float(c.get("ridge_height", 4.0))
	var ridge_x := String(c.get("ridge_axis", "x")) == "x"
	var rc: Array = r.rect
	var elev: float = r.elev
	var x0: float = rc[0]
	var z0: float = rc[1]
	var w: float = rc[2]
	var d: float = rc[3]
	var span := d if ridge_x else w
	var length := w if ridge_x else d
	var run := span * 0.5 - b.wall_t
	var rise := ridge - knee
	var ang := atan2(rise, run)
	var over := 0.6
	for sgn: float in [-1.0, 1.0]:
		var across := Vector3(0, 0, 1) if ridge_x else Vector3(1, 0, 0)
		var u := Vector3.RIGHT if ridge_x else Vector3.BACK
		var mid_line := (z0 + d * 0.5) if ridge_x else (x0 + w * 0.5)
		var outer := mid_line + sgn * (span * 0.5 + over)
		var y_low := elev + knee - (over + b.wall_t) * tan(ang) + 0.32 / cos(ang)
		var y_high := elev + ridge + 0.32 / cos(ang)
		var lo := Vector3(0, y_low, 0) + across * outer
		var hi := Vector3(0, y_high, 0) + across * mid_line
		var along_mid := (x0 + w * 0.5) if ridge_x else (z0 + d * 0.5)
		lo += u * along_mid
		hi += u * along_mid
		var dir := hi - lo
		var y_axis := dir.normalized()
		var basis := Basis(u, y_axis, u.cross(y_axis))
		b._box("dak_lei", null, (lo + hi) * 0.5, Vector3(length + 0.8, dir.length() + 0.1, 0.14), basis)
		b._box("dak_zink", null, lo + Vector3.DOWN * 0.08, (Vector3(length + 0.8, 0.14, 0.22) if ridge_x else Vector3(0.22, 0.14, length + 0.8)))
	# nokvorst en twee schoorstenen
	var ridge_p := Vector3(x0 + w * 0.5, elev + ridge + 0.4, z0 + d * 0.5)
	b._box("dak_zink", null, ridge_p, Vector3(w + 0.8, 0.12, 0.3) if ridge_x else Vector3(0.3, 0.12, d + 0.8))
	for f: float in [0.25, 0.75]:
		var p := Vector3(x0 + w * f, 0, z0 + d * 0.5) if ridge_x else Vector3(x0 + w * 0.5, 0, z0 + d * f)
		b._box("gevel_baksteen", null, p + Vector3.UP * (elev + ridge + 0.9), Vector3(0.7, 1.6, 0.9))
		b._box("zandsteen", null, p + Vector3.UP * (elev + ridge + 1.75), Vector3(0.85, 0.12, 1.05))


# ---------------------------------------------------------------- straat

func _streets(cfg: Dictionary, body: StaticBody3D, node: Node3D) -> void:
	var bd: Array = b.bounds
	var yard := 5.0
	var road := 8.0
	var walk := 3.5
	var depth := 10.0
	var x0: float = bd[0] - yard
	var z0: float = bd[1] - yard
	var x1: float = bd[2] + yard
	var z1: float = bd[3] + yard
	# plein en stoep om het gebouw (klinkers), dan asfalt, dan de stoep aan de overkant
	_ground_box("stoep_klinker", body, x0, z0, x1, z1, -0.17, 0.3)
	var rx0 := x0 - road
	var rz0 := z0 - road
	var rx1 := x1 + road
	var rz1 := z1 + road
	_ground_box("straat_asfalt", body, rx0, rz0, rx1, rz1, -0.24, 0.2)
	var wx0 := rx0 - walk
	var wz0 := rz0 - walk
	var wx1 := rx1 + walk
	var wz1 := rz1 + walk
	for rr in [[wx0, wz0, wx1, rz0], [wx0, rz1, wx1, wz1], [wx0, rz0, rx0, rz1], [rx1, rz0, wx1, rz1]]:
		b._box("stoep_klinker", body, Vector3((rr[0] + rr[2]) * 0.5, -0.17, (rr[1] + rr[3]) * 0.5), Vector3(rr[2] - rr[0], 0.3, rr[3] - rr[1]))
	# stoepranden
	for ring in [[x0, z0, x1, z1], [rx0, rz0, rx1, rz1]]:
		_curb(ring)
	# tramrails in de noordstraat
	for off: float in [-2.2, -0.765, 0.765, 2.2]:
		var zc := (z0 + rz0) * 0.5 + off
		b._box("tramrail", null, Vector3((rx0 + rx1) * 0.5, -0.125, zc), Vector3(rx1 - rx0, 0.03, 0.07))
	# gras in de verte, zodat de horizon niet leeg is
	var far := 70.0
	_ground_box("gras", null, x0 - far, z0 - far, x1 + far, z1 + far, -0.36, 0.2)

	# huizen aan de overkant: noord en zuid over de hele lengte, west en oost ertussen
	var hz_n := wz0
	var hz_s := wz1
	_house_row(Vector3(wx0 - depth, 0, hz_n), Vector3.RIGHT, (wx1 + depth) - (wx0 - depth), Vector3(0, 0, -1), depth, body)
	_house_row(Vector3(wx1 + depth, 0, hz_s), Vector3.LEFT, (wx1 + depth) - (wx0 - depth), Vector3(0, 0, 1), depth, body)
	_house_row(Vector3(wx0, 0, wz1), Vector3.FORWARD, wz1 - wz0, Vector3(-1, 0, 0), depth, body)
	_house_row(Vector3(wx1, 0, wz0), Vector3.BACK, wz1 - wz0, Vector3(1, 0, 0), depth, body)

	# bomen op de stoep aan de overkant en lantaarns langs het plein
	var spacing := float(cfg.get("lamp_spacing", 18.0))
	var tree_ring := [wx0 + walk * 0.5, wz0 + walk * 0.5, wx1 - walk * 0.5, wz1 - walk * 0.5]
	for p in _ring_points(tree_ring, 12.0, 3.0):
		_tree(p, 1.0 + _rng.randf() * 0.35)
	var lamp_ring := [x0 + 0.6, z0 + 0.6, x1 - 0.6, z1 - 0.6]
	var i := 0
	for p in _ring_points(lamp_ring, spacing, 2.0):
		_lantern(p, node, i % 3 == 0)
		i += 1


## Plaat op maaiveld, met gaten waar een kelderruimte tot boven het maaiveld reikt (de vide
## van de aula); anders liep de bestrating daar dwars doorheen.
func _ground_box(mat: String, body: StaticBody3D, x0: float, z0: float, x1: float, z1: float, y: float, h: float) -> void:
	var holes: Array = []
	for level in b.data.get("levels", []):
		var e := float(level.get("elevation", 0.0))
		if e < -0.5:
			for r in level.get("rooms", []):
				if e + float(r.get("height", level.get("height", 3.2))) > -0.3:
					holes.append(r.get("rect"))
	# en boven trappen die uit de kelder omhoog komen
	for st in b.data.get("stairs", []):
		var lo := b.level_by_id(String(st.get("level", "")))
		if not lo.is_empty() and float(lo.get("elevation", 0.0)) < -0.5:
			holes.append(st.get("rect"))
	for p in BuildingBuilder.subtract_rects([x0, z0, x1, z1], holes):
		b._box(mat, body, Vector3((p[0] + p[2]) * 0.5, y, (p[1] + p[3]) * 0.5), Vector3(p[2] - p[0], h, p[3] - p[1]))


func _curb(ring: Array) -> void:
	var x0: float = ring[0]
	var z0: float = ring[1]
	var x1: float = ring[2]
	var z1: float = ring[3]
	var y := -0.1
	b._box("hardsteen", null, Vector3((x0 + x1) * 0.5, y, z0), Vector3(x1 - x0 + 0.15, 0.18, 0.15))
	b._box("hardsteen", null, Vector3((x0 + x1) * 0.5, y, z1), Vector3(x1 - x0 + 0.15, 0.18, 0.15))
	b._box("hardsteen", null, Vector3(x0, y, (z0 + z1) * 0.5), Vector3(0.15, 0.18, z1 - z0))
	b._box("hardsteen", null, Vector3(x1, y, (z0 + z1) * 0.5), Vector3(0.15, 0.18, z1 - z0))


## Punten op gelijke afstand langs de rand van een rechthoek.
func _ring_points(ring: Array, spacing: float, corner_gap: float) -> Array:
	var pts: Array = []
	var x0: float = ring[0]
	var z0: float = ring[1]
	var x1: float = ring[2]
	var z1: float = ring[3]
	for edge in [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]]:
		var a := Vector3(edge[0], 0, edge[1])
		var c := Vector3(edge[2], 0, edge[3])
		var length := a.distance_to(c) - corner_gap * 2.0
		var n := maxi(1, int(length / spacing))
		for k in n + 1:
			pts.append(a.lerp(c, (corner_gap + length * float(k) / n) / a.distance_to(c)))
	return pts


## Rij huizen van verschillende breedte en hoogte. "start" en "dir" liggen in het gevelvlak aan
## de straat; "front" wijst van de straat af, het huis in.
func _house_row(start: Vector3, dir: Vector3, length: float, front: Vector3, depth: float, body: StaticBody3D) -> void:
	var pos := 0.0
	var bricks := ["huis_baksteen_a", "huis_baksteen_b", "huis_baksteen_c", "huis_baksteen_a", "huis_pleister"]
	while pos < length - 2.0:
		var w := minf(_rng.randf_range(5.0, 8.5), length - pos)
		var floors := _rng.randi_range(3, 4)
		var fh := 3.1
		var h := 3.5 + fh * (floors - 1)
		var center := start + dir * (pos + w * 0.5) + front * (depth * 0.5)
		var mat: String = bricks[_rng.randi() % bricks.size()]
		var size := Vector3(absf(dir.x) * w + absf(front.x) * depth, h, absf(dir.z) * w + absf(front.z) * depth)
		b._box(mat, body, center + Vector3.UP * (h * 0.5 - 0.1), size)
		# kroonlijst en dak
		var face := start + dir * (pos + w * 0.5)   # gevelvlak aan de straat
		var cl := Vector3(absf(dir.x) * (w + 0.05) + absf(front.x) * 0.5, 0.35, absf(dir.z) * (w + 0.05) + absf(front.z) * 0.5)
		b._box("stalling_hout", null, face + front * 0.0 - front * 0.1 + Vector3.UP * (h - 0.2), cl)
		if _rng.randf() < 0.6:
			# schuin dak met de nok evenwijdig aan de straat
			var rise := _rng.randf_range(2.2, 3.4)
			var run := depth * 0.5
			var ang := atan2(rise, run)
			var slant := sqrt(rise * rise + run * run)
			var y_axis := (Vector3.UP * sin(ang) + front * cos(ang)).normalized()
			var u := dir
			var basis := Basis(u, y_axis, u.cross(y_axis))
			b._box("dak_lei", null, face - front * 0.3 + y_axis * (slant * 0.5) + Vector3.UP * h, Vector3(w, slant + 0.4, 0.15), basis)
			var back := face + front * depth
			var y2 := (Vector3.UP * sin(ang) - front * cos(ang)).normalized()
			b._box("dak_lei", null, back + front * 0.3 + y2 * (slant * 0.5) + Vector3.UP * h, Vector3(w, slant + 0.4, 0.15), Basis(u, y2, u.cross(y2)))
			# zijgevels dicht met een driehoek van treden, alleen aan de twee kopse kanten
			for k in 5:
				var yy := h + rise * (k + 0.5) / 5.0
				var dd := depth * (1.0 - (k + 0.5) / 5.0) + 0.3
				for end: float in [-0.5, 0.5]:
					var gp := face + dir * (w * end - 0.15 * signf(end)) + front * (depth * 0.5) + Vector3.UP * yy
					b._box(mat, null, gp, Vector3(absf(dir.x) * 0.3 + absf(front.x) * dd, rise / 5.0, absf(dir.z) * 0.3 + absf(front.z) * dd))
		# ramen per verdieping aan de straatkant
		var cols := maxi(1, int((w - 0.8) / 2.0))
		for f in floors:
			var y := (0.9 if f == 0 else 3.5 + fh * (f - 1) + 0.8)
			var wh := 2.0 if f == 0 else 1.7
			for c in cols:
				var along := pos + 0.4 + (w - 0.8) * (c + 0.5) / cols
				if f == 0 and c == 0:
					# voordeur
					var dp := start + dir * along - front * 0.04 + Vector3.UP * 1.15
					b._box("huis_deur", null, dp, _flat(dir, 1.0, 2.3))
					continue
				var p := start + dir * along - front * 0.03 + Vector3.UP * (y + wh * 0.5)
				var roll := _rng.randf()
				var glass := "huis_raam"
				if roll < 0.12:
					glass = "huis_raam_licht"
				elif roll < 0.22:
					glass = "huis_raam_gordijn"
				b._box("kozijn", null, p + front * 0.0, _flat(dir, 1.15, wh + 0.12, 0.05))
				b._box(glass, null, p - front * 0.03, _flat(dir, 0.95, wh - 0.06, 0.04))
				b._box("kozijn", null, p - front * 0.06, _flat(dir, 0.05, wh - 0.06, 0.02))
				b._box("kozijn", null, p - front * 0.06 + Vector3.UP * (wh * 0.18), _flat(dir, 0.95, 0.05, 0.02))
				b._box("zandsteen", null, start + dir * along - front * 0.08 + Vector3.UP * (y - 0.04), _flat(dir, 1.25, 0.08, 0.16))
		pos += w


## Vlak element in het gevelvlak: breedte langs de straat, hoogte, dikte dwars op de gevel.
func _flat(dir: Vector3, w: float, h: float, t := 0.06) -> Vector3:
	return Vector3(absf(dir.x) * w + absf(dir.z) * t, h, absf(dir.z) * w + absf(dir.x) * t)


func _tree(p: Vector3, s: float) -> void:
	var trunk_h := 3.2 * s
	b._box("boom_stam", _body, p + Vector3.UP * (trunk_h * 0.5), Vector3(0.28, trunk_h, 0.28) * Vector3(s, 1, s))
	for k in 3:
		var off := Vector3(_rng.randf_range(-0.9, 0.9), trunk_h + _rng.randf_range(0.8, 2.2), _rng.randf_range(-0.9, 0.9)) * Vector3(s, 1, s)
		var r := _rng.randf_range(1.5, 2.3) * s
		_crowns.append(Transform3D(Basis().scaled(Vector3(r, r * 0.85, r)).rotated(Vector3.UP, _rng.randf() * TAU), p + off))


func _lantern(p: Vector3, node: Node3D, shadow: bool) -> void:
	b._box("lantaarnpaal", _body, p + Vector3.UP * 0.25, Vector3(0.3, 0.5, 0.3))
	b._box("lantaarnpaal", _body, p + Vector3.UP * 2.3, Vector3(0.12, 4.2, 0.12))
	b._box("lantaarnpaal", null, p + Vector3.UP * 4.45, Vector3(0.42, 0.08, 0.42))
	b._box("lantaarnpaal", null, p + Vector3.UP * 5.12, Vector3(0.5, 0.12, 0.5))
	b._box("lantaarnpaal", null, p + Vector3.UP * 5.28, Vector3(0.22, 0.2, 0.22))
	for k in 4:
		var o := [Vector3(0.19, 0, 0.19), Vector3(-0.19, 0, 0.19), Vector3(0.19, 0, -0.19), Vector3(-0.19, 0, -0.19)][k] as Vector3
		b._box("lantaarnpaal", null, p + o + Vector3.UP * 4.78, Vector3(0.04, 0.62, 0.04))
	var light := OmniLight3D.new()
	light.light_color = Color(1.0, 0.7, 0.4)
	light.light_energy = 2.6
	light.omni_range = 18.0
	light.omni_attenuation = 1.4
	light.shadow_enabled = shadow
	light.light_volumetric_fog_energy = 1.2
	light.position = p + Vector3.UP * 4.75
	node.add_child(light)
	var glow := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(0.34, 0.56, 0.34)
	glow.mesh = bm
	glow.material_override = _glow_material()
	glow.position = p + Vector3.UP * 4.78
	glow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	node.add_child(glow)


var _glow: StandardMaterial3D
func _glow_material() -> StandardMaterial3D:
	if _glow == null:
		_glow = StandardMaterial3D.new()
		_glow.emission_enabled = true
		_glow.emission = Color(1.0, 0.72, 0.42)
		_glow.emission_energy_multiplier = 4.0
		_glow.albedo_color = Color(1.0, 0.85, 0.65)
	return _glow


# ---------------------------------------------------------------- plein, poort, stalling, tuin

func _courtyard(cfg: Dictionary, body: StaticBody3D) -> void:
	for wdef in cfg.get("walls", []):
		_garden_wall(Vector3(float(wdef[0]), 0, float(wdef[1])), Vector3(float(wdef[2]), 0, float(wdef[3])), cfg.get("gate", {}), body)
	var gate: Dictionary = cfg.get("gate", {})
	if not gate.is_empty():
		_gate(gate, body)
	var shed: Array = cfg.get("bike_shed", [])
	if shed.size() == 4:
		_bike_shed(float(shed[0]), float(shed[1]), float(shed[2]), float(shed[3]), body)
	# extra stallingen: {"at": [x, z], "length", "depth", "axis": "x"|"z", "bikes": n, "abandoned": true}
	for sd in cfg.get("bike_sheds", []):
		var at: Array = sd.get("at", [0, 0])
		var length := float(sd.get("length", 8.0))
		var depth := float(sd.get("depth", 3.4))
		var xf := Transform3D(Basis(), Vector3(float(at[0]), 0, float(at[1])))
		if String(sd.get("axis", "x")) == "z":
			# lengte langs z, achterwand aan de oostkant
			xf = Transform3D(Basis(Vector3.UP, -PI * 0.5), Vector3(float(at[0]), 0, float(at[1])))
		_bike_shed(-length * 0.5, -depth * 0.5, length, depth, body, xf, int(sd.get("bikes", -1)), bool(sd.get("abandoned", false)))
	for c in cfg.get("cars", []):
		_car(Vector3(float(c[0]), 0, float(c[1])), deg_to_rad(float(c[2]) if c.size() > 2 else 0.0), body)


## Tuinmuur met penanten en een natuurstenen afdekking; open waar de poort staat.
func _garden_wall(a: Vector3, c: Vector3, gate: Dictionary, body: StaticBody3D) -> void:
	var h := 3.0
	var dir := (c - a).normalized()
	var length := a.distance_to(c)
	var gaps: Array = []
	if not gate.is_empty():
		var at: Array = gate.get("at", [0, 0])
		var g := Vector3(float(at[0]), 0, float(at[1]))
		var along := (g - a).dot(dir)
		var dist := ((g - a) - dir * along).length()
		if dist < 1.0 and along > 0.0 and along < length:
			var half := (float(gate.get("width", 4.5)) + 5.0) * 0.5 - 0.2
			gaps.append([along - half, along + half])
	var pieces := _subtract([[0.0, length]], gaps)
	for p in pieces:
		var s: float = p[0]
		var e: float = p[1]
		var mid := a + dir * ((s + e) * 0.5)
		b._box("gevel_baksteen", body, mid + Vector3.UP * (h * 0.5 - 0.1), _flat(dir, e - s, h, 0.35))
		b._box("zandsteen", null, mid + Vector3.UP * (h - 0.02), _flat(dir, e - s, 0.12, 0.5))
		var n := int((e - s) / 3.5)
		for k in n + 1:
			var q := a + dir * (s + (e - s) * float(k) / maxf(1.0, n))
			b._box("gevel_baksteen", null, q + Vector3.UP * (h * 0.5), _flat(dir, 0.6, h + 0.3, 0.6))
			b._box("zandsteen", null, q + Vector3.UP * (h + 0.22), _flat(dir, 0.75, 0.16, 0.75))


## Poortgebouw met een gewelfde doorgang en smeedijzeren hekken (zoals op foto 15).
func _gate(gate: Dictionary, body: StaticBody3D) -> void:
	var at: Array = gate.get("at", [0, 0])
	var p := Vector3(float(at[0]), 0, float(at[1]))
	var axis := String(gate.get("axis", "x"))   # richting van de muur waarin de poort staat
	var u := Vector3.RIGHT if axis == "x" else Vector3.BACK
	var v := Vector3.BACK if axis == "x" else Vector3.RIGHT
	var width := float(gate.get("width", 4.5))
	var depth := float(gate.get("depth", 7.0))
	var total := width + 5.0
	var h := 10.0
	var sz := func(a: float, hh: float, dd: float) -> Vector3:
		return Vector3(absf(u.x) * a + absf(v.x) * dd, hh, absf(u.z) * a + absf(v.z) * dd)
	# zijmassa's en het blok boven de doorgang
	for sgn: float in [-1.0, 1.0]:
		var c := p + u * sgn * (width * 0.5 + 1.25)
		b._box("gevel_baksteen", body, c + Vector3.UP * (h * 0.5), sz.call(2.5, h, depth))
	b._box("gevel_baksteen", null, p + Vector3.UP * (6.15 + (h - 6.15) * 0.5), sz.call(width, h - 6.15, depth))
	# tongewelf: ronde boog van smalle stenen langs de doorgang, metselwerk erboven
	var spring := 3.2
	var rad := width * 0.5
	var crown := spring + rad
	var segs := 18
	for k in segs:
		var a0 := PI * float(k) / segs
		var a1 := PI * float(k + 1) / segs
		var am := (a0 + a1) * 0.5
		var mid := p + u * (cos(am) * (rad + 0.15)) + Vector3.UP * (spring + sin(am) * (rad + 0.15))
		var chord := 2.0 * (rad + 0.3) * sin((a1 - a0) * 0.5) + 0.03
		var tangent := (u * -sin(am) + Vector3.UP * cos(am)).normalized()
		var radial := (u * cos(am) + Vector3.UP * sin(am)).normalized()
		b._box("poort_gewelf", null, mid, Vector3(chord, 0.3, depth), Basis(tangent, radial, tangent.cross(radial)))
	var slices := 24
	for k in slices:
		var x0 := -rad + width * float(k) / slices
		var x1 := x0 + width / slices
		var xe := maxf(absf(x0), absf(x1))
		var y_arc := spring + sqrt(maxf(0.0, rad * rad - xe * xe))
		b._box("gevel_baksteen", null, p + u * ((x0 + x1) * 0.5) + Vector3.UP * ((y_arc + crown + 0.7) * 0.5), sz.call(width / slices + 0.01, crown + 0.7 - y_arc, depth))
	for sgn: float in [-1.0, 1.0]:
		var face := p + v * sgn * (depth * 0.5 + 0.05)
		for k in segs:
			var am := PI * (float(k) + 0.5) / segs
			var tangent := (u * -sin(am) + Vector3.UP * cos(am)).normalized()
			var radial := (u * cos(am) + Vector3.UP * sin(am)).normalized()
			var bp := face + u * (cos(am) * (rad + 0.22)) + Vector3.UP * (spring + sin(am) * (rad + 0.22))
			b._box("zandsteen", null, bp, Vector3(2.0 * (rad + 0.22) * sin(PI / segs * 0.5) + 0.04, 0.42, 0.12), Basis(tangent, radial, tangent.cross(radial)))
		b._box("zandsteen", null, face + u * (-rad - 0.35) + Vector3.UP * spring, sz.call(0.7, 0.3, 0.14))
		b._box("zandsteen", null, face + u * (rad + 0.35) + Vector3.UP * spring, sz.call(0.7, 0.3, 0.14))
	# natuurstenen boogrand aan beide kanten, banden, dak
	for sgn: float in [-1.0, 1.0]:
		var face := p + v * sgn * (depth * 0.5 + 0.06)
		b._box("zandsteen", null, face + Vector3.UP * 7.2, sz.call(total, 0.22, 0.14))
		for k in 2:
			var wp := face + u * (-1.1 + 2.2 * k) + Vector3.UP * 8.3
			b._box("kozijn", null, wp, sz.call(1.0, 1.4, 0.08))
			b._box("huis_raam", null, wp + v * sgn * 0.03, sz.call(0.8, 1.2, 0.04))
	b._box("dak_lei", null, p + Vector3.UP * (h + 1.4), sz.call(total + 0.4, 2.8, depth + 0.4) * Vector3(0.82, 1, 0.82))
	b._box("zandsteen", null, p + Vector3.UP * (h + 0.05), sz.call(total + 0.3, 0.3, depth + 0.3))
	# hekken aan de straatkant: ze staan open tegen de muren van de doorgang en draaien dicht
	# als de tijd om is (CourtyardGate, aangestuurd door de regie)
	var front := p - v * (depth * 0.5 - 0.25)
	var cg := CourtyardGate.new()
	cg.name = "Poorthekken"
	cg.u = u
	cg.v = v
	cg.leaf = width * 0.5 - 0.06
	cg.hinge_a = front - u * (width * 0.5 - 0.06)
	cg.hinge_b = front + u * (width * 0.5 - 0.06)
	cg.material = b._material("smeedijzer", 0.0)
	body.get_parent().add_child(cg)
	b.gate = cg
	# lantaarn aan de poort
	b._box("smeedijzer", null, p - v * (depth * 0.5 + 0.35) + u * (width * 0.5 + 0.7) + Vector3.UP * 4.0, sz.call(0.3, 0.5, 0.3))


## Fietsenstalling: zwarte palen, witte houten consoles en een schuin dak, vol fietsen.
func _bike_shed(x: float, z: float, length: float, depth: float, body: StaticBody3D, xf := Transform3D.IDENTITY, bikes_max := -1, abandoned := false) -> void:
	# alles in lokale coördinaten (lengte langs x, diepte langs z); xf draait en verplaatst
	var box := func(mat: String, col: StaticBody3D, pos: Vector3, size: Vector3, basis := Basis()) -> void:
		b._box(mat, col, xf * pos, size, xf.basis * basis)
	var h := 2.6
	var n := int(length / 3.0)
	for k in n + 1:
		var px := x + length * float(k) / n
		box.call("smeedijzer", body, Vector3(px, h * 0.5, z + depth - 0.3), Vector3(0.14, h, 0.14))
		box.call("stalling_hout", null, Vector3(px, h - 0.25, z + depth - 0.75), Vector3(0.12, 0.12, 1.1))
		box.call("stalling_hout", null, Vector3(px, h + 0.05, z + depth * 0.5), Vector3(0.1, 0.12, depth + 0.6))
	box.call("stalling_hout", null, Vector3(x + length * 0.5, h + 0.1, z + depth - 0.3), Vector3(length + 0.2, 0.22, 0.16))
	var tilt := Basis(Vector3.RIGHT, -deg_to_rad(12.0))
	box.call("dak_lei", null, Vector3(x + length * 0.5, h + 0.35, z + depth * 0.5), Vector3(length + 0.8, 0.08, depth + 1.2), tilt)
	box.call("stalling_hout", null, Vector3(x + length * 0.5, h + 0.29, z + depth * 0.5), Vector3(length + 0.7, 0.04, depth + 1.1), tilt)
	box.call("gevel_baksteen", body, Vector3(x + length * 0.5, 1.3, z + 0.15), Vector3(length + 0.4, 2.6, 0.3))
	# fietsen: twee wielen en een frame. Achtergelaten: maar een paar, scheef, eentje omgevallen
	var slots := int(length / 0.62)
	var placed := 0
	for k in slots:
		if bikes_max >= 0:
			if placed >= bikes_max or _rng.randf() < 0.55:
				continue
		elif _rng.randf() < 0.25:
			continue
		placed += 1
		var bx := x + 0.4 + k * 0.62 + _rng.randf_range(-0.05, 0.05)
		var bz := z + 0.6
		var lean := _rng.randf_range(-0.12, 0.12)
		var fallen := abandoned and _rng.randf() < 0.3
		var fb := Basis(Vector3.FORWARD, PI * 0.5 - 0.08) if fallen else Basis(Vector3.FORWARD, lean)
		var base := Vector3(bx, 0.0, bz)
		var off := func(local: Vector3) -> Vector3:
			return base + fb * local
		var wheel_basis := fb * Basis(Vector3.FORWARD, PI * 0.5)
		for wz: float in [0.0, 1.05]:
			_bike_wheels.append(Transform3D(xf.basis * wheel_basis, xf * off.call(Vector3(0, 0.34, wz))))
		box.call("smeedijzer", null, off.call(Vector3(0, 0.62, 0.52)), Vector3(0.04, 0.05, 1.0), fb)
		box.call("smeedijzer", null, off.call(Vector3(0, 0.85, 0.15)), Vector3(0.04, 0.5, 0.04), fb)
		box.call("rubber", null, off.call(Vector3(0, 1.05, 0.15)), Vector3(0.55, 0.04, 0.04), fb)
		box.call("rubber", null, off.call(Vector3(0, 0.95, 0.85)), Vector3(0.14, 0.05, 0.26), fb)
		if abandoned and not fallen and _rng.randf() < 0.5:
			# een slot dat nog om het wiel zit, of een losse tas
			box.call("rubber", null, off.call(Vector3(0.05, 0.3, 1.05)), Vector3(0.05, 0.12, 0.12), fb)


func _car(p: Vector3, yaw: float, body: StaticBody3D) -> void:
	var basis := Basis(Vector3.UP, yaw)
	var col: String = CAR_COLORS[_rng.randi() % CAR_COLORS.size()]
	b._box(col, body, p + basis * Vector3(0, 0.62, 0), Vector3(1.78, 0.7, 4.3), basis)
	b._box(col, null, p + basis * Vector3(0, 1.2, 0.25), Vector3(1.6, 0.5, 2.3), basis)
	b._box("auto_glas", null, p + basis * Vector3(0, 1.2, 0.25), Vector3(1.64, 0.4, 2.1), basis)
	for wx: float in [-0.8, 0.8]:
		for wz: float in [-1.35, 1.35]:
			_wheels.append(Transform3D(basis * Basis(Vector3.FORWARD, PI * 0.5) * Basis.from_scale(Vector3(0.33, 0.22, 0.33)), p + basis * Vector3(wx, 0.33, wz)))


## Meisjestuin: gazon met grindpad eromheen, heesters, twee bomen en een bank.
func _garden(r: Dictionary, body: StaticBody3D) -> void:
	var rc: Array = r.rect
	var x0: float = rc[0]
	var z0: float = rc[1]
	var w: float = rc[2]
	var d: float = rc[3]
	var inset := 2.2
	b._box("gras_tuin", null, Vector3(x0 + w * 0.5, 0.02, z0 + d * 0.5), Vector3(w - inset * 2.0, 0.05, d - inset * 2.0))
	b._box("hardsteen", null, Vector3(x0 + w * 0.5, 0.03, z0 + inset), Vector3(w - inset * 2.0, 0.06, 0.08))
	b._box("hardsteen", null, Vector3(x0 + w * 0.5, 0.03, z0 + d - inset), Vector3(w - inset * 2.0, 0.06, 0.08))
	# heesters langs de muren
	for k in int(w / 2.2):
		var hx := x0 + 1.0 + k * 2.2
		b._box("heg", body, Vector3(hx, 0.55, z0 + 0.75), Vector3(1.8, 1.1, 1.0) * Vector3(1, _rng.randf_range(0.8, 1.3), 1))
	_tree(Vector3(x0 + w * 0.3, 0, z0 + d * 0.5), 1.6)
	_tree(Vector3(x0 + w * 0.72, 0, z0 + d * 0.45), 1.3)
	# bank
	var bp := Vector3(x0 + w - 3.0, 0, z0 + d - 1.2)
	b._box("stalling_hout", body, bp + Vector3.UP * 0.45, Vector3(1.6, 0.06, 0.5))
	b._box("stalling_hout", null, bp + Vector3(0, 0.75, 0.22), Vector3(1.6, 0.4, 0.05))
	for sx: float in [-0.7, 0.7]:
		b._box("stalling_hout", null, bp + Vector3(sx, 0.22, 0), Vector3(0.06, 0.45, 0.45))


# ---------------------------------------------------------------- wielen en boomkruinen

func _multimeshes(node: Node3D) -> void:
	if not _wheels.is_empty():
		var cyl := CylinderMesh.new()
		cyl.top_radius = 1.0
		cyl.bottom_radius = 1.0
		cyl.height = 1.0
		cyl.radial_segments = 14
		cyl.rings = 1
		_mm(node, "Wielen", cyl, _wheels, b._material("rubber", 0.0))
	if not _bike_wheels.is_empty():
		var tor := TorusMesh.new()
		tor.inner_radius = 0.29
		tor.outer_radius = 0.34
		tor.rings = 16
		tor.ring_segments = 5
		_mm(node, "Fietswielen", tor, _bike_wheels, b._material("rubber", 0.0))
	if not _crowns.is_empty():
		var sph := SphereMesh.new()
		sph.radius = 1.0
		sph.height = 2.0
		sph.radial_segments = 10
		sph.rings = 6
		_mm(node, "Boomkruinen", sph, _crowns, b._material("boom_blad", 0.0))


func _mm(node: Node3D, nm: String, mesh: Mesh, xforms: Array[Transform3D], mat: Material) -> void:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	mm.instance_count = xforms.size()
	for i in xforms.size():
		mm.set_instance_transform(i, xforms[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.name = nm
	mmi.multimesh = mm
	mmi.material_override = mat
	node.add_child(mmi)
