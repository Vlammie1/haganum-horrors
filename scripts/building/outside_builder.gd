class_name OutsideBuilder
extends RefCounted
## Buiten: gevels van donkerrode baksteen om het hele gebouw, natuurstenen banden, kroonlijst,
## regenpijpen en gevelankers, leien daken met dakkapellen, trapgevels op de zolder, het
## torentje (TowerBuilder), een plein met fietsenstalling, geparkeerde auto's, een muur met de
## zandstenen poort, woonhuizen naast de poort, de meisjestuin met grind en zitblokken, een hek
## om het hele terrein, en een straat rondom met stoepen, bomen, lantaarns, de bovenleiding van
## de tram en huizen aan de overkant (sommige ramen verlicht).
## Instelbaar met "outside" in building.json (zie docs/GEBOUW_FORMAAT.md):
##   { "street_side": "all", "margin": 22, "lamp_spacing": 18,
##     "walls": [[x0, z0, x1, z1], ...], "gate": {"at": [x, z], "width": 4.5},
##     "bike_shed": [x, z, lengte, diepte], "cars": [[x, z, yaw], ...],
##     "tower": {...}, "garden": {...}, "houses": [...], "fence": {...}, "tram": {...},
##     "railings": [ruimte-id, ...], "wall_doors": [[x, z, as], ...] }
## Alles buiten is los van de navigatie: docenten blijven binnen (zie BuildingBuilder.is_indoor).

const MATERIALS := {
	# donkerrode, bijna paarsbruine baksteen zoals op de foto's (textuur geeft alleen het verband)
	"gevel_baksteen": {"pattern": "paint", "base": "#6f3d33", "roughness": 0.9, "grime": 0.3, "pbr": "Bricks059", "pbr_scale": 1.0, "pbr_mode": "detail", "pbr_strength": 0.9},
	"gevel_rood": {"pattern": "paint", "base": "#9a3a2c", "roughness": 0.85, "grime": 0.3, "pbr": "Bricks059", "pbr_scale": 1.0, "pbr_mode": "detail", "pbr_strength": 0.6},
	"koepel_lood": {"pattern": "paint", "base": "#55605f", "roughness": 0.45, "grime": 0.35},
	"regenpijp": {"pattern": "paint", "base": "#8a9092", "roughness": 0.35, "grime": 0.25},
	"grind": {"pattern": "paint", "base": "#b9a47f", "roughness": 0.95, "grime": 0.1, "pbr": "Gravel022", "pbr_scale": 1.6, "pbr_mode": "detail", "pbr_strength": 0.7},
	"zitblok_blauw": {"pattern": "paint", "base": "#243f86", "roughness": 0.6, "grime": 0.15},
	"zitblok_groen": {"pattern": "paint", "base": "#2f6d47", "roughness": 0.6, "grime": 0.15},
	"zitblok_creme": {"pattern": "paint", "base": "#e3d9c1", "roughness": 0.6, "grime": 0.2},
	"zitblok_roze": {"pattern": "paint", "base": "#c68a8f", "roughness": 0.6, "grime": 0.15},
	"poort_steen": {"pattern": "stone", "base": "#cdb48a", "grout": "#b49b72", "grime": 0.45, "pbr": "Concrete034", "pbr_scale": 1.2, "pbr_strength": 0.5},
	"poort_relief": {"pattern": "plaster", "base": "#bfa77f", "roughness": 0.9, "grime": 0.55},
	"dak_lei": {"pattern": "paint", "base": "#7d8590", "roughness": 0.55, "grime": 0.2, "pbr": "RoofingTiles013A", "pbr_scale": 1.6, "pbr_mode": "full"},
	"dak_plat": {"pattern": "paint", "base": "#2b2d30", "roughness": 0.7, "grime": 0.4},
	"dak_zink": {"pattern": "paint", "base": "#6f767c", "roughness": 0.4, "grime": 0.3},
	"straat_asfalt": {"pattern": "paint", "base": "#7a7a7a", "roughness": 0.85, "grime": 0.3, "pbr": "Asphalt010", "pbr_scale": 3.0, "pbr_mode": "full"},
	"stoep_klinker": {"pattern": "paint", "base": "#8a8580", "roughness": 0.8, "grime": 0.35, "pbr": "PavingStones070", "pbr_scale": 1.6, "pbr_mode": "full"},
	"plein_klinker": {"pattern": "paint", "base": "#7d5a4c", "roughness": 0.85, "grime": 0.3, "pbr": "PavingStones070", "pbr_scale": 1.3, "pbr_mode": "detail", "pbr_strength": 0.9},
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
	"boom_blad": {"pattern": "plaster", "base": "#3a5229", "roughness": 0.95, "grime": 0.35, "pbr": "Grass004", "pbr_scale": 0.5, "pbr_strength": 0.8},
	"heg": {"pattern": "plaster", "base": "#2a3f1f", "roughness": 0.95, "grime": 0.35, "pbr": "Grass004", "pbr_scale": 0.7, "pbr_strength": 0.8},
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

	# het torentje: rond trappenhuis met de wenteltrap, toren en koepeltje boven het dak
	if cfg.has("tower"):
		b._parts = {}
		TowerBuilder.new(b).build(cfg.get("tower", {}), body)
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
			var y_bot := elev - (0.45 if elev < 0.5 else 0.2)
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
			# doorlopende lichte banden op vensterbank- en kozijnhoogte (foto 23 en 53)
			var y_sill := INF
			var y_head := -INF
			for o in holes:
				if o.kind == "window":
					y_sill = minf(y_sill, float(o.y0))
					y_head = maxf(y_head, float(o.y1))
			if y_sill < INF:
				_band(r, along_x, line, outward, s, e, elev + y_sill - 0.06, 0.1, 0.05, "zandsteen", holes, elev)
				if elev + y_head + 0.3 < elev + h:
					_band(r, along_x, line, outward, s, e, elev + y_head + 0.3, 0.1, 0.05, "zandsteen", holes, elev)
			if elev < 0.5:
				_band(r, along_x, line, outward, s, e, 0.05, 0.9, 0.05, "hardsteen", holes, elev)
			if top_room and ctype != "none":
				_band(r, along_x, line, outward, s, e, elev + h + 0.25, 0.4, 0.35, "zandsteen", [], elev)
				_mansard(r, along_x, line, outward, s, e, elev + h + 0.45)
			if elev > -0.5 and ctype != "none":
				_anchors_and_pipes(r, along_x, line, outward, s, e, elev, h, holes, top_room and ctype != "none")


## Smeedijzeren gevelankers onder elke verdiepingsvloer tussen de ramen, en zinken regenpijpen
## van de goot omlaag (foto 23, 51 en 53), alleen waar de gevel echt buiten ligt.
func _anchors_and_pipes(r: Dictionary, along_x: bool, line: float, outward: float, s: float, e: float,
		elev: float, h: float, holes: Array, top: bool) -> void:
	var y := elev + h - 0.3
	var free := _covered(along_x, line, outward, s, e, y, r)
	var face := line + outward * (b.wall_t + 0.02)
	for p in free:
		var a: float = p[0]
		var c: float = p[1]
		var n := int((c - a) / 3.3)
		for k in n:
			var x := a + (c - a) * (k + 0.5) / n
			var clear := true
			for o in holes:
				var along: float = o.x if along_x else o.z
				if absf(along - x) < o.width * 0.5 + 0.22:
					clear = false
			if not clear:
				continue
			_piece(along_x, face, 0.03, x - 0.025, x + 0.025, y - 0.38, y + 0.38, "smeedijzer", null)
			_piece(along_x, face, 0.03, x - 0.16, x + 0.16, y - 0.025, y + 0.025, "smeedijzer", null)
			_piece(along_x, face + outward * 0.01, 0.03, x - 0.07, x + 0.07, y + 0.3, y + 0.38, "smeedijzer", null)
			_piece(along_x, face + outward * 0.01, 0.03, x - 0.07, x + 0.07, y - 0.38, y - 0.3, "smeedijzer", null)
	if not top:
		return
	# regenpijpen: om de 10 m, op een plek waar op geen enkele verdieping een raam zit
	var gutter := elev + h + 0.5
	var pipe_c := line + outward * (b.wall_t + 0.14)
	for p in _covered(along_x, line, outward, s, e, gutter - 0.8, r):
		var a: float = p[0]
		var c: float = p[1]
		if c - a < 3.0:
			continue
		var n := maxi(1, int((c - a) / 10.0))
		for k in n:
			var want := a + (c - a) * (k + 0.5) / n
			var x := _pipe_spot(along_x, line, want, a + 0.3, c - 0.3)
			if is_nan(x):
				continue
			# omlaag tot de grond of tot een lager dak dat tegen de gevel ligt
			var bottom := -0.3
			var yy := gutter - 1.0
			while yy > 0.3:
				if _covered(along_x, line, outward, x - 0.05, x + 0.05, yy, {}).is_empty():
					bottom = yy + 0.5
					break
				yy -= 1.0
			_piece(along_x, pipe_c, 0.11, x - 0.055, x + 0.055, bottom, gutter, "regenpijp", null)
			_piece(along_x, pipe_c - outward * 0.04, 0.2, x - 0.1, x + 0.1, gutter - 0.25, gutter + 0.05, "regenpijp", null)
			var yb := bottom + 1.2
			while yb < gutter - 0.5:
				_piece(along_x, pipe_c - outward * 0.05, 0.1, x - 0.075, x + 0.075, yb, yb + 0.05, "smeedijzer", null)
				yb += 2.2


var _all_openings: Array = []


## Plek dicht bij want waar op geen enkele verdieping een deur of raam in deze gevellijn zit.
func _pipe_spot(along_x: bool, line: float, want: float, lo: float, hi: float) -> float:
	if _all_openings.is_empty():
		for level in b.data.get("levels", []):
			_all_openings.append_array(b._collect_openings(level))
	var spans: Array = []
	for o in _all_openings:
		if (o.axis == "x") != along_x:
			continue
		var across: float = o.z if along_x else o.x
		var along: float = o.x if along_x else o.z
		if absf(across - line) < b.wall_t + 0.05 and along > lo - 2.0 and along < hi + 2.0:
			spans.append([along - o.width * 0.5 - 0.2, along + o.width * 0.5 + 0.2])
	var best := NAN
	var best_d := INF
	var x := lo
	while x <= hi:
		var ok := true
		for sp in spans:
			if x > sp[0] and x < sp[1]:
				ok = false
				break
		if ok and absf(x - want) < best_d:
			best_d = absf(x - want)
			best = x
		x += 0.2
	return best


## Muurhelft met gaten voor deuren en ramen.
func _skin(along_x: bool, line: float, outward: float, s: float, e: float, y0: float, y1: float,
		elev: float, holes: Array, mat: String, body: StaticBody3D) -> void:
	var t := b.wall_t - 0.02
	var center := line + outward * (t * 0.5)
	# alleen de gaten die in dit stuk liggen, afgeknipt op het stuk (anders liep er baksteen van
	# een gat buiten het stuk tot het volgende gat, dwars door de buurruimte)
	var hs: Array = []
	for o in holes:
		var along: float = o.x if along_x else o.z
		var h0: float = along - o.width * 0.5
		var h1: float = along + o.width * 0.5
		if h1 <= s or h0 >= e:
			continue
		var top: float = float(o.get("top", o.y1))
		hs.append([maxf(h0, s), minf(h1, e), elev + float(o.y0), elev + top, float(o.get("rise", 0.0)), h0, h1])
	hs.sort_custom(func(p, q): return p[0] < q[0])
	var cursor := s
	for hole in hs:
		if hole[0] > cursor:
			_piece(along_x, center, t, cursor, hole[0], y0, y1, mat, body)
		_piece(along_x, center, t, hole[0], hole[1], y0, hole[2], mat, body)
		_piece(along_x, center, t, hole[0], hole[1], hole[3], y1, mat, body)
		# rondboog: de hoeken boven in het gat dicht, zoals de bouwer binnen doet
		if float(hole[4]) > 0.0 and b.has_method("_arch_fill"):
			b.call("_arch_fill", mat, along_x, center, t, hole[5], hole[6], float(hole[3]) - float(hole[4]), float(hole[4]), float(hole[3]))
		cursor = maxf(cursor, hole[1])
	if e > cursor:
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


## Natuurstenen lekdorpel en latei bij elk buitenraam. De roedeverdeling hoort bij het kozijn
## (BuildingBuilder), niet hier: twee verdelingen over elkaar gaven een rommelig raster.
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
			var rise := float(o.get("rise", 0.0))
			if rise <= 0.0:
				_piece(along_x, line + outward * (t + 0.02), 0.1, along - w * 0.5 - 0.18, along + w * 0.5 + 0.18, y1, y1 + 0.24, "zandsteen", null)
			else:
				# rondboograam: boogstenen om en om licht en rood (foto 51 en 52)
				var top: float = elev + float(o.get("top", o.y1))
				var spring := top - rise
				var u := Vector3.RIGHT if along_x else Vector3.BACK
				var out := (Vector3(0, 0, outward) if along_x else Vector3(outward, 0, 0))
				var face := (Vector3(along, 0, line) if along_x else Vector3(line, 0, along)) + out * (t + 0.05)
				var rx := w * 0.5 + 0.13
				var ry := rise + 0.13
				for k in 9:
					var am := PI * (k + 0.5) / 9.0
					var pos := face + u * (cos(am) * rx) + Vector3.UP * (spring + sin(am) * ry)
					var tg := (u * (-sin(am) * rx) + Vector3.UP * (cos(am) * ry)).normalized()
					b._box("zandsteen" if k % 2 == 0 else "gevel_rood", null, pos, Vector3(PI * rx / 9.0 + 0.03, 0.26, 0.1), _face_basis(tg, out))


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
		# het ronde trappenhuis krijgt zijn dak van de toren (TowerBuilder); een kelderruimte die
		# helemaal onder de grond ligt, heeft geen dak nodig (het lag boven het grind van de tuin)
		if bool(room.get("round", false)) or float(r.y1) < -0.1:
			continue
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
	_ground_box("plein_klinker", body, x0, z0, x1, z1, -0.17, 0.3)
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
		# niet midden in een rij huizen die aan het plein staat
		if _in_houses(cfg, p, 1.0):
			continue
		_lantern(p, node, i % 3 == 0)
		i += 1
	# grote bomen aan de schoolkant, tussen het hek en de straat (foto 23 en 24)
	var fz := float(cfg.get("fence", {}).get("front", INF))
	if fz < INF:
		var tz := (fz + z0) * 0.5
		var tx := x0 + 4.0
		var gate_x := float(cfg.get("gate", {}).get("at", [INF, 0])[0])
		while tx < x1 - 4.0:
			if absf(tx - gate_x) > 7.0 and not _in_houses(cfg, Vector3(tx, 0, tz), 0.5):
				_tree(Vector3(tx, 0, tz), 1.25 + _rng.randf() * 0.3)
			tx += 11.0
	var tram: Dictionary = cfg.get("tram", {})
	if not tram.is_empty():
		_tram(tram, z0, rz0, rx0, rx1)
	var fence: Dictionary = cfg.get("fence", {})
	if not fence.is_empty():
		_fence_ring(fence, cfg, body)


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
	# en onder het gebouw zelf: de vloer van de begane grond ligt maar 2 cm hoger, dat flikkerde
	for level in b.data.get("levels", []):
		if absf(float(level.get("elevation", 0.0))) < 0.5:
			for r in level.get("rooms", []):
				if String(r.get("type", "")) != "outdoor":
					holes.append(r.get("rect"))
	# en boven trappen die uit de kelder omhoog komen
	for st in b.data.get("stairs", []):
		var lo := b.level_by_id(String(st.get("level", "")))
		if not lo.is_empty() and float(lo.get("elevation", 0.0)) < -0.5:
			holes.append(st.get("rect"))
	# de meisjestuin ligt lager dan het plein
	holes.append_array(_garden_areas())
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
func _house_row(start: Vector3, dir: Vector3, length: float, front: Vector3, depth: float, body: StaticBody3D, back_windows := false) -> void:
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
				if roll < 0.2:
					glass = "huis_raam_licht"
				elif roll < 0.34:
					glass = "huis_raam_gordijn"
				b._box("kozijn", null, p + front * 0.0, _flat(dir, 1.15, wh + 0.12, 0.05))
				b._box(glass, null, p - front * 0.03, _flat(dir, 0.95, wh - 0.06, 0.04))
				b._box("kozijn", null, p - front * 0.06, _flat(dir, 0.05, wh - 0.06, 0.02))
				b._box("kozijn", null, p - front * 0.06 + Vector3.UP * (wh * 0.18), _flat(dir, 0.95, 0.05, 0.02))
				b._box("zandsteen", null, start + dir * along - front * 0.08 + Vector3.UP * (y - 0.04), _flat(dir, 1.25, 0.08, 0.16))
				# achtergevel: ruimere ramen (erkers en balkondeuren zie je boven de tuinmuur)
				if back_windows and f > 0:
					var bp := start + dir * along + front * (depth + 0.03) + Vector3.UP * (y + wh * 0.5)
					b._box("kozijn", null, bp, _flat(dir, 1.35, wh + 0.2, 0.05))
					b._box(glass, null, bp + front * 0.03, _flat(dir, 1.15, wh, 0.04))
					b._box("kozijn", null, bp + front * 0.06, _flat(dir, 0.05, wh, 0.02))
		pos += w


## Vlak element in het gevelvlak: breedte langs de straat, hoogte, dikte dwars op de gevel.
func _flat(dir: Vector3, w: float, h: float, t := 0.06) -> Vector3:
	return Vector3(absf(dir.x) * w + absf(dir.z) * t, h, absf(dir.z) * w + absf(dir.x) * t)


func _tree(p: Vector3, s: float) -> void:
	var trunk_h := 3.4 * s
	b._box("boom_stam", _body, p + Vector3.UP * (trunk_h * 0.5), Vector3(0.28, trunk_h, 0.28) * Vector3(s, 1, s))
	# losse, kleinere bollen in een brede kroon: oogt als blad in plaats van een bal
	for k in 7:
		var ang := TAU * float(k) / 7.0 + _rng.randf() * 0.6
		var spread := (0.0 if k == 0 else _rng.randf_range(1.1, 2.0)) * s
		var off := Vector3(cos(ang) * spread, trunk_h + _rng.randf_range(0.9, 2.6) * s, sin(ang) * spread)
		var r := _rng.randf_range(1.1, 1.6) * s
		_crowns.append(Transform3D(Basis().scaled(Vector3(r, r * 0.8, r)).rotated(Vector3.UP, _rng.randf() * TAU), p + off))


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
	for wd in cfg.get("wall_doors", []):
		_wall_door(Vector3(float(wd[0]), 0, float(wd[1])), String(wd[2]) if wd.size() > 2 else "x")
	for hdef in cfg.get("houses", []):
		var a: Array = hdef.get("from", [0, 0])
		var c: Array = hdef.get("to", [0, 0])
		var pa := Vector3(float(a[0]), 0, float(a[1]))
		var pc := Vector3(float(c[0]), 0, float(c[1]))
		var dir := (pc - pa).normalized()
		# de voorgevel staat aan de straat; het huis loopt de kant op waar het gebouw ligt
		var front := Vector3(-dir.z, 0, dir.x)
		var mid := (pa + pc) * 0.5
		var bd: Array = b.bounds
		var center := Vector3((float(bd[0]) + float(bd[2])) * 0.5, 0, (float(bd[1]) + float(bd[3])) * 0.5)
		if front.dot(center - mid) < 0.0:
			front = -front
		var keep := _rng.seed
		_rng.seed = int(hdef.get("seed", 24))
		_house_row(pa, dir, pa.distance_to(pc), front, float(hdef.get("depth", 6.0)), body, true)
		_rng.seed = keep
	for rid in cfg.get("railings", []):
		_stair_railing(String(rid), body)
	var gate: Dictionary = cfg.get("gate", {})
	if not gate.is_empty():
		_gate(gate, body)
	_main_entrance(body)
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
	var h := 12.5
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
	# binnenplaatskant: stenen band en twee rijen ramen (foto 52)
	var yard := p + v * (depth * 0.5 + 0.06)
	b._box("zandsteen", null, yard + Vector3.UP * 6.6, sz.call(total, 0.22, 0.14))
	for row: float in [7.4, 10.3]:
		for k in 2:
			var wp := yard + u * (-1.3 + 2.6 * k) + Vector3.UP * (row + 0.75)
			b._box("kozijn", null, wp, sz.call(1.1, 1.6, 0.08))
			b._box("huis_raam", null, wp + v * 0.03, sz.call(0.9, 1.4, 0.04))
			b._box("zandsteen", null, wp + v * 0.05 + Vector3.UP * -0.84, sz.call(1.3, 0.1, 0.16))
	# straatkant: zandstenen portaal (foto 25 en 27)
	_gate_portal(p - v * (depth * 0.5), u, -v, width, spring, rad, sz)
	for k in 2:
		var wp := p - v * (depth * 0.5 + 0.06) + u * (-1.3 + 2.6 * k) + Vector3.UP * 11.0
		b._box("kozijn", null, wp, sz.call(1.1, 1.5, 0.08))
		b._box("huis_raam", null, wp - v * 0.03, sz.call(0.9, 1.3, 0.04))
		b._box("zandsteen", null, wp - v * 0.05 + Vector3.UP * -0.8, sz.call(1.3, 0.1, 0.16))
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
	# lantaarn aan een krul aan de binnenplaatskant (foto 52)
	var lp := p + v * (depth * 0.5 + 0.45) + u * (width * 0.5 + 1.0) + Vector3.UP * 4.3
	b._box("smeedijzer", null, lp, sz.call(0.32, 0.5, 0.32))
	b._box("smeedijzer", null, lp - v * 0.25 + Vector3.UP * 0.3, sz.call(0.05, 0.05, 0.5))


## Zandstenen poortomlijsting aan de straatkant (foto 25 en 27), vereenvoudigd: geblokte
## pilasters naast de rondboog, stenen boogvelden, een fries met "GYMNASIUM" en "HAGANUM" en
## een sluitsteen, daarboven een reliëf met twee liggende figuren rond een cartouche en een
## fronton. face ligt in het gevelvlak, out wijst naar de straat.
func _gate_portal(face: Vector3, u: Vector3, out: Vector3, width: float, spring: float, rad: float, sz: Callable) -> void:
	var st := "poort_steen"
	var at := func(a: float, y: float, d: float) -> Vector3:
		return face + u * a + Vector3.UP * y + out * d
	var top := 5.95
	# pilasters met blokken (rustica) en een sokkel
	for sgn: float in [-1.0, 1.0]:
		for pc: Array in [[rad + 0.62, 0.78], [rad + 1.42, 0.62]]:
			var a: float = sgn * float(pc[0])
			var w: float = pc[1]
			b._box(st, _body, at.call(a, top * 0.5, 0.17), sz.call(w, top, 0.34))
			b._box("hardsteen", null, at.call(a, 0.35, 0.22), sz.call(w + 0.12, 0.7, 0.44))
			var y := 0.95
			while y < top - 0.3:
				b._box(st, null, at.call(a, y, 0.36), sz.call(w + 0.06, 0.34, 0.06))
				y += 0.55
			b._box(st, null, at.call(a, spring - 0.1, 0.4), sz.call(w + 0.14, 0.22, 0.12))
	# boogvelden: steen tussen de boog en het fries, in smalle stroken
	var ro := rad + 0.45
	var span := rad + 1.0
	var slices := 20
	for k in slices:
		var x0 := -span + 2.0 * span * float(k) / slices
		var x1 := x0 + 2.0 * span / slices
		var xe := minf(absf(x0), absf(x1)) if x0 * x1 > 0.0 else 0.0
		var y_arc := spring + sqrt(maxf(0.0, ro * ro - xe * xe)) if xe < ro else spring
		if top - y_arc < 0.05:
			continue
		b._box(st, null, at.call((x0 + x1) * 0.5, (y_arc + top) * 0.5, 0.08), sz.call(x1 - x0 + 0.01, top - y_arc, 0.16))
	# medaillons in de boogvelden
	for sgn: float in [-1.0, 1.0]:
		for k in 2:
			b._box(st, null, at.call(sgn * (rad + 0.15), spring + 1.55, 0.2), sz.call(0.42, 0.42, 0.1), Basis(out, PI * 0.25 * k))
	# fries met de naam, sluitsteen in het midden, kroonlijst
	var fw := rad + 1.85
	b._box(st, null, at.call(0.0, top + 0.4, 0.3), sz.call(fw * 2.0, 0.8, 0.6))
	b._box(st, null, at.call(0.0, top + 0.86, 0.38), sz.call(fw * 2.0 + 0.3, 0.14, 0.76))
	b._box(st, null, at.call(0.0, top + 1.0, 0.33), sz.call(fw * 2.0 + 0.1, 0.14, 0.66))
	b._box(st, null, at.call(0.0, spring + rad + 0.45, 0.52), sz.call(0.5, 1.5, 0.3))
	b._box("poort_relief", null, at.call(0.0, top + 0.5, 0.68), sz.call(0.36, 0.5, 0.1))
	# van de straat af gezien staat GYMNASIUM links: dat is de kant van -u x out
	var left := -u.cross(Vector3.UP).dot(out)
	for pair: Array in [["GYMNASIUM", left], ["HAGANUM", -left]]:
		var lbl := Label3D.new()
		lbl.text = String(pair[0])
		lbl.font = load("res://assets/fonts/Gloock-Regular.ttf")
		lbl.font_size = 72
		lbl.pixel_size = 0.0042
		lbl.modulate = Color("#5b4d3a")
		lbl.outline_size = 0
		lbl.shaded = true
		lbl.double_sided = false
		lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		lbl.position = at.call(float(pair[1]) * (rad + 0.2), top + 0.4, 0.61)
		lbl.basis = Basis.looking_at(-out, Vector3.UP)
		_body.get_parent().add_child(lbl)
	# reliëf: paneel met lijst, cartouche in het midden, twee liggende figuren
	var ry := top + 1.07
	var rh := 1.45
	var rw := rad + 1.4
	b._box("poort_relief", null, at.call(0.0, ry + rh * 0.5, 0.2), sz.call(rw * 2.0, rh, 0.4))
	b._box(st, null, at.call(0.0, ry + rh * 0.5, 0.46), sz.call(1.3, 1.1, 0.14))
	b._box("poort_relief", null, at.call(0.0, ry + rh * 0.5, 0.52), sz.call(1.0, 0.8, 0.06))
	for sgn: float in [-1.0, 1.0]:
		# lijf schuin liggend, hoofd bij de cartouche, benen naar buiten, een arm omhoog
		var lean := Basis(out, -sgn * 0.22)
		b._box(st, null, at.call(sgn * 1.45, ry + 0.48, 0.5), sz.call(1.2, 0.36, 0.34), lean)
		b._box(st, null, at.call(sgn * 0.88, ry + 0.82, 0.55), sz.call(0.3, 0.32, 0.3))
		b._box(st, null, at.call(sgn * 2.3, ry + 0.3, 0.48), sz.call(0.9, 0.26, 0.3), Basis(out, -sgn * 0.08))
		b._box(st, null, at.call(sgn * 1.15, ry + 0.95, 0.5), sz.call(0.14, 0.55, 0.14), Basis(out, sgn * 0.5))
		# draperie eronder
		b._box("poort_relief", null, at.call(sgn * 1.7, ry + 0.2, 0.46), sz.call(1.7, 0.2, 0.26))
		# krul aan het eind
		b._box(st, null, at.call(sgn * (rw - 0.15), ry + rh * 0.5, 0.42), sz.call(0.3, rh - 0.1, 0.2))
	# fronton: lijst, schuine lijsten, gevuld timpaan, schelp in het midden
	var py := ry + rh
	var pw := rw + 0.2
	var peak := 1.25
	b._box(st, null, at.call(0.0, py + 0.08, 0.4), sz.call(pw * 2.0, 0.16, 0.7))
	for i in 6:
		var f := float(i) / 6.0
		var hw := pw * (1.0 - f) - 0.1
		b._box("poort_relief", null, at.call(0.0, py + 0.16 + peak * (f + 1.0 / 12.0), 0.2), sz.call(hw * 2.0, peak / 6.0 + 0.01, 0.3))
	var ang := atan2(peak, pw)
	var slant := sqrt(pw * pw + peak * peak) + 0.2
	for sgn: float in [-1.0, 1.0]:
		var mid: Vector3 = at.call(sgn * pw * 0.5, py + 0.2 + peak * 0.5, 0.4)
		b._box(st, null, mid, sz.call(slant, 0.2, 0.62), Basis(out, sgn * ang))
	b._box(st, null, at.call(0.0, py + 0.55, 0.42), sz.call(0.6, 0.4, 0.12))
	for k in 2:
		b._box(st, null, at.call(0.0, py + 0.55, 0.46), sz.call(0.36, 0.36, 0.1), Basis(out, PI * 0.25 * (k * 2 + 1)))


## Hoofdingang aan de binnenplaats (foto 51): zandstenen omlijsting met rondboog om de groene
## deur, gedenksteen met krullen en een fronton erboven, een halfrond bordes van twee lage
## treden met zwarte leuningen, en langs dezelfde gevel rondbogen boven de ramen (steen en rode
## baksteen om en om) tussen zandstenen halfzuilen, met zwarte hekjes voor de lichtschachten.
func _main_entrance(body: StaticBody3D) -> void:
	var bg := b.level_by_id("begane_grond")
	var door: Dictionary = {}
	for d in bg.get("doors", []):
		if String(d.get("label", "")) == "Hoofdingang":
			door = d
	if door.is_empty():
		return
	var at: Array = door.get("at", [0, 0])
	var dp := Vector3(float(at[0]), 0, float(at[1]))
	var axis := String(door.get("axis", "z"))
	var u := Vector3.BACK if axis == "z" else Vector3.RIGHT
	var n := Vector3(-u.z, 0, u.x)
	var out := n if not b._inside_room(bg.get("rooms", []), Vector2(dp.x + n.x * 0.6, dp.z + n.z * 0.6)) else -n
	var t := b.wall_t
	var face := dp + out * t
	var dw := float(door.get("width", 1.0))
	var dh := float(door.get("height", b.defaults.get("door_height", 2.15)))
	var st := "zandsteen"
	var at3 := func(a: float, y: float, d: float) -> Vector3:
		return face + u * a + Vector3.UP * y + out * d
	var sz := func(a: float, hh: float, dd: float) -> Vector3:
		return Vector3(absf(u.x) * a + absf(out.x) * dd, hh, absf(u.z) * a + absf(out.z) * dd)
	# omlijsting: pilasters, rondboog met sluitsteen, hoofdgestel, gedenksteen, fronton
	var half := dw * 0.5
	var rad := half + 0.05
	var spring := dh + 0.05
	for sgn: float in [-1.0, 1.0]:
		b._box(st, body, at3.call(sgn * (half + 0.3), spring * 0.5, 0.12), sz.call(0.5, spring, 0.24))
		b._box(st, body, at3.call(sgn * (half + 0.3), 0.3, 0.16), sz.call(0.62, 0.6, 0.32))
		b._box(st, null, at3.call(sgn * (half + 0.3), spring, 0.2), sz.call(0.62, 0.16, 0.3))
		b._box(st, body, at3.call(sgn * (half + 0.95), (spring + rad + 0.9) * 0.5, 0.14), sz.call(0.42, spring + rad + 0.9, 0.28))
	for k in 11:
		var am := PI * (k + 0.5) / 11.0
		var p: Vector3 = at3.call(cos(am) * (rad + 0.2), spring + sin(am) * (rad + 0.2), 0.12)
		b._box(st, null, p, Vector3(0.34, 0.4, 0.24), _arc_basis(u, am, out))
	# boogveld boven de deur: donker bovenlicht met roeden
	var slices := 10
	for k in slices:
		var x0 := -rad + 2.0 * rad * float(k) / slices
		var x1 := x0 + 2.0 * rad / slices
		var xe := maxf(absf(x0), absf(x1))
		var hh := sqrt(maxf(0.0, rad * rad - xe * xe))
		if hh > 0.02:
			b._box("huis_raam", null, at3.call((x0 + x1) * 0.5, spring + hh * 0.5, -0.05), sz.call(x1 - x0 + 0.01, hh, 0.04))
	b._box("kozijn", null, at3.call(0.0, spring + 0.02, -0.02), sz.call(dw + 0.1, 0.08, 0.06))
	for k in 3:
		var am := PI * (k + 1) / 4.0
		b._box("kozijn", null, at3.call(cos(am) * rad * 0.5, spring + sin(am) * rad * 0.5, -0.02), Vector3(0.04, rad, 0.04), _arc_basis(u, am, out))
	b._box("poort_relief", null, at3.call(0.0, spring + rad + 0.12, 0.3), sz.call(0.32, 0.42, 0.14))
	var ent := spring + rad + 0.55
	b._box(st, null, at3.call(0.0, ent, 0.22), sz.call(dw + 2.5, 0.36, 0.44))
	b._box(st, null, at3.call(0.0, ent + 0.24, 0.28), sz.call(dw + 2.7, 0.12, 0.56))
	# gedenksteen met krullen en een klein fronton
	var ty := ent + 0.3
	b._box(st, null, at3.call(0.0, ty + 0.7, 0.14), sz.call(dw + 0.9, 1.4, 0.28))
	b._box("poort_relief", null, at3.call(0.0, ty + 0.7, 0.3), sz.call(dw + 0.3, 1.0, 0.06))
	for sgn: float in [-1.0, 1.0]:
		b._box(st, null, at3.call(sgn * (half + 0.62), ty + 0.5, 0.2), sz.call(0.3, 1.0, 0.3))
		b._box(st, null, at3.call(sgn * (half + 0.3), ty + 1.62, 0.22), Vector3(dw * 0.5 + 0.95, 0.16, 0.4), _face_basis((u - Vector3.UP * sgn * 0.33).normalized(), out))
	b._box(st, null, at3.call(0.0, ty + 1.55, 0.18), sz.call(0.9, 0.3, 0.3))

	# halfrond bordes: twee lage treden (de vloer erachter ligt op 0)
	for ring: Array in [[2.3, 0.1], [1.75, 0.2]]:
		var r: float = ring[0]
		var top: float = ring[1]
		for k in 12:
			var am := -PI * 0.5 + PI * (float(k) + 0.5) / 12.0
			var chord := 2.0 * r * sin(PI / 24.0) * 1.1
			var dir := (out * cos(am) + u * sin(am)).normalized()
			b._box("hardsteen", body, face + dir * (r * 0.5) + Vector3.UP * (top * 0.5 - 0.05), Vector3(r, top + 0.1, chord), Basis(dir, Vector3.UP, dir.cross(Vector3.UP)))
	# zwarte leuningen langs het bordes, met een krul aan het eind
	for sgn: float in [-1.0, 1.0]:
		var base := face + u * sgn * (half + 0.75)
		var posts := [base + out * 0.15, base + out * 0.9, base + out * 1.55 + u * sgn * 0.25]
		for pp in posts:
			b._box("smeedijzer", null, pp + Vector3.UP * 0.6, Vector3(0.05, 1.0, 0.05))
		_beam_mat("smeedijzer", posts[0] + Vector3.UP * 1.08, posts[1] + Vector3.UP * 1.08, 0.05)
		_beam_mat("smeedijzer", posts[1] + Vector3.UP * 1.08, posts[2] + Vector3.UP * 0.85, 0.05)
		_beam_mat("smeedijzer", posts[0] + Vector3.UP * 0.5, posts[2] + Vector3.UP * 0.45, 0.03)
		var rail_dir: Vector3 = (posts[2] - posts[0]).normalized()
		_col_box(body, (posts[0] + posts[2]) * 0.5 + Vector3.UP * 0.55, Vector3(posts[0].distance_to(posts[2]), 1.0, 0.1), Basis(rail_dir, Vector3.UP, rail_dir.cross(Vector3.UP)))
		b._box("smeedijzer", null, posts[2] + Vector3.UP * 0.78 + out * 0.1, Vector3(0.14, 0.14, 0.05) if absf(out.x) > 0.5 else Vector3(0.05, 0.14, 0.14))

	# ramen van dezelfde ruimte op deze gevel: rondbogen en halfzuilen
	var line := dp.x if axis == "z" else dp.z
	var room := {}
	for r in bg.get("rooms", []):
		if b._inside_room([r], Vector2(dp.x - out.x * 0.6, dp.z - out.z * 0.6)):
			room = r
	if room.is_empty():
		return
	var rc: Array = room.get("rect")
	var s0 := float(rc[1]) if axis == "z" else float(rc[0])
	var s1 := s0 + (float(rc[3]) if axis == "z" else float(rc[2]))
	var wins: Array = []
	for o in b._collect_openings(bg):
		if o.kind != "window" or o.axis != axis:
			continue
		var across: float = o.x if axis == "z" else o.z
		var along: float = o.z if axis == "z" else o.x
		if absf(across - line) < t and along > s0 and along < s1:
			wins.append(o)
	var d_along := dp.z if axis == "z" else dp.x
	var cols: Array = []
	for o in wins:
		var along: float = (o.z if axis == "z" else o.x) - d_along
		var w: float = o.width
		cols.append(along - w * 0.5 - 0.35)
		cols.append(along + w * 0.5 + 0.35)
		# heeft het raam zelf al een rondboog (kozijn van de bouwer), dan zet _window_stone de boog
		if float(o.get("rise", 0.0)) > 0.0:
			continue
		var r := w * 0.5 + 0.06
		var y0 := float(o.y1)
		for k in 9:
			var am := PI * (k + 0.5) / 9.0
			var mat := st if k % 2 == 0 else "gevel_rood"
			var p: Vector3 = at3.call(along + cos(am) * (r + 0.14), y0 + sin(am) * (r + 0.14), 0.06)
			b._box(mat, null, p, Vector3(0.3, 0.26, 0.12), _arc_basis(u, am, out))
		# boogveld als waaiervormig bovenlicht
		for k in 8:
			var x0 := -r + 2.0 * r * float(k) / 8.0
			var x1 := x0 + 2.0 * r / 8.0
			var xe := maxf(absf(x0), absf(x1))
			var hh := sqrt(maxf(0.0, r * r - xe * xe))
			if hh > 0.02:
				b._box("huis_raam", null, at3.call(along + (x0 + x1) * 0.5, y0 + hh * 0.5, -0.04), sz.call(x1 - x0 + 0.01, hh, 0.04))
		for k in 3:
			var am := PI * (k + 1) / 4.0
			b._box("kozijn", null, at3.call(along + cos(am) * r * 0.5, y0 + sin(am) * r * 0.5, -0.01), Vector3(0.04, r, 0.04), _arc_basis(u, am, out))
		b._box("kozijn", null, at3.call(along, y0 + 0.02, -0.01), sz.call(w, 0.06, 0.05))
	# halfzuilen tussen de ramen (niet tegen de omlijsting van de deur)
	cols.sort()
	var placed: Array = []
	for c in cols:
		if absf(c) < half + 1.3:
			continue
		var dup := false
		for q in placed:
			if absf(float(q) - c) < 0.5:
				dup = true
		if dup:
			continue
		placed.append(c)
		for k in 2:
			b._box(st, body, at3.call(c, 2.4, 0.12), sz.call(0.36, 3.2, 0.36), Basis(Vector3.UP, PI * 0.25 * k))
		b._box(st, body, at3.call(c, 0.75, 0.16), sz.call(0.56, 0.5, 0.36))
		b._box(st, null, at3.call(c, 4.05, 0.18), sz.call(0.56, 0.24, 0.4))
	# zwarte hekjes voor de lichtschachten, van het bordes tot het eind van de gevel
	for sgn: float in [-1.0, 1.0]:
		var a0 := half + 1.3
		var a1: float = (s1 - d_along - 0.4) if sgn > 0.0 else (d_along - s0 - 0.4)
		if a1 - a0 < 1.0:
			continue
		var pa: Vector3 = at3.call(sgn * a0, 0.0, 1.0)
		var pb: Vector3 = at3.call(sgn * a1, 0.0, 1.0)
		var mid := (pa + pb) * 0.5
		var dir := (pb - pa).normalized()
		b._box("smeedijzer", null, mid + Vector3.UP * 1.0, _flat(dir, a1 - a0, 0.05, 0.05))
		b._box("smeedijzer", null, mid + Vector3.UP * 0.1, _flat(dir, a1 - a0, 0.04, 0.04))
		_col_box(body, mid + Vector3.UP * 0.55, _flat(dir, a1 - a0, 1.0, 0.1))
		var bars := int((a1 - a0) / 0.13)
		for i in bars:
			_bars.append(Transform3D(Basis.from_scale(Vector3(0.02, 0.9, 0.02)), pa.lerp(pb, (i + 0.5) / bars) + Vector3.UP * 0.55))
		for end: Vector3 in [pa, pb]:
			var back := end - out * 0.95
			b._box("smeedijzer", null, (end + back) * 0.5 + Vector3.UP * 1.0, _flat(out, 0.95, 0.05, 0.05))
			_col_box(body, (end + back) * 0.5 + Vector3.UP * 0.55, _flat(out, 0.95, 1.0, 0.1))
			b._box("smeedijzer", null, end + Vector3.UP * 0.52, Vector3(0.06, 1.04, 0.06))
		# rooster over de lichtschacht
		b._box("smeedijzer", null, mid - out * 0.5 + Vector3.UP * -0.01, _flat(dir, a1 - a0, 0.04, 0.9))


## Assenstelsel voor een steen in een boog in het gevelvlak: lokaal x langs de boog, y naar het
## middelpunt toe of ervan af, z uit de gevel. am = hoek vanaf de kant van u.
static func _arc_basis(u: Vector3, am: float, out: Vector3) -> Basis:
	var t := -u * sin(am) + Vector3.UP * cos(am)
	var r := u * cos(am) + Vector3.UP * sin(am)
	if t.cross(r).dot(out) < 0.0:
		t = -t
	return Basis(t, r, out)


## Assenstelsel voor een schuine lijst in het gevelvlak: lokaal x langs dir, z uit de gevel.
static func _face_basis(dir: Vector3, out: Vector3) -> Basis:
	return Basis(dir, out.cross(dir), out)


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


## Meisjestuin zoals nu (foto 36): een grindveld dat iets lager ligt dan het plein, losse
## rechthoekige zitblokken in blauw, groen, crème en roze (sommige gestapeld, je kunt erop
## staan), een haag langs de tuinmuren, en trapjes van de deuren naar het grind.
## outside.garden: { "room", "extra": [[x, z, b, d]], "sunken": 0.3, "walls": [[x0, z0, x1, z1]], "blocks_at": [x, z],
##   "gaps": [[x0, z0, x1, z1]] (doorgangen in de muren) }
func _garden(_r: Dictionary, body: StaticBody3D) -> void:
	var cfg: Dictionary = b.data.get("outside", {}).get("garden", {})
	var sd := float(cfg.get("sunken", 0.0))
	var areas := _garden_areas()
	if areas.is_empty():
		return
	# grind, met een eigen botsvorm zodat stappen knerpen
	var gbody := StaticBody3D.new()
	gbody.set_meta("surface", "grass")
	body.get_parent().add_child(gbody)
	# niet onder binnenruimtes en niet in trapgaten (de wenteltrap loopt hier omlaag)
	var skip: Array = []
	for level in b.data.get("levels", []):
		if absf(float(level.get("elevation", 0.0))) > 0.5:
			continue
		for room in level.get("rooms", []):
			if String(room.get("type", "")) != "outdoor":
				skip.append(room.get("rect"))
	for st in b.data.get("stairs", []):
		skip.append(st.get("rect"))
	for q in areas:
		for pc in BuildingBuilder.subtract_rects([float(q[0]), float(q[1]), float(q[0]) + float(q[2]), float(q[1]) + float(q[3])], skip):
			var w: float = pc[2] - pc[0]
			var dd: float = pc[3] - pc[1]
			if w > 0.02 and dd > 0.02:
				b._box("grind", gbody, Vector3(pc[0] + w * 0.5, -sd - 0.09, pc[1] + dd * 0.5), Vector3(w, 0.2, dd))
	# tuinmuren met een haag ervoor, open bij de doorgangen
	var gaps: Array = cfg.get("gaps", [])
	for wdef in cfg.get("walls", []):
		_garden_side_wall(Vector3(float(wdef[0]), 0, float(wdef[1])), Vector3(float(wdef[2]), 0, float(wdef[3])), gaps, sd, body, areas)
	for g in gaps:
		var ga := Vector3(float(g[0]), 0, float(g[1]))
		var gc := Vector3(float(g[2]), 0, float(g[3]))
		var dir := (gc - ga).normalized()
		var n := Vector3(-dir.z, 0, dir.x)
		var mid := (ga + gc) * 0.5
		var into := n if _in_areas(areas, mid + n * 0.6) else -n
		var w := ga.distance_to(gc)
		# drempel in de muur op pleinhoogte en een tree omlaag naar het grind
		b._box("hardsteen", body, mid + Vector3.UP * -0.1, _flat(dir, w, 0.16, 0.5))
		b._box("hardsteen", body, mid + into * 0.45 + Vector3.UP * (-sd * 0.5 - 0.1), _flat(dir, w, sd * 0.5 + 0.2, 0.4))
	# trapjes bij de deuren die op de tuin uitkomen
	var bg := b.level_by_id("begane_grond")
	for d in bg.get("doors", []):
		if bool(d.get("opening", false)):
			continue
		var at: Array = d.get("at", [0, 0])
		var dp := Vector3(float(at[0]), 0, float(at[1]))
		var along := Vector3.RIGHT if String(d.get("axis", "x")) == "x" else Vector3.BACK
		var n := Vector3(-along.z, 0, along.x)
		var into := Vector3.ZERO
		if _in_areas(areas, dp + n * 0.8):
			into = n
		elif _in_areas(areas, dp - n * 0.8):
			into = -n
		if into == Vector3.ZERO:
			continue
		_stoop(dp, along, into, float(d.get("width", 1.0)), sd, body)
	# zitblokken in hun opstelling van foto 36: een losse groep midden op het grind
	var cc: Array = cfg.get("blocks_at", [-4.5, 7.6])
	var center := Vector3(float(cc[0]), -sd, float(cc[1]))
	for bl in GARDEN_BLOCKS:
		var base := center + Vector3(bl[0], 0, bl[1])
		var size := Vector3(bl[2], bl[4], bl[3])
		b._box(bl[5], body, base + Vector3.UP * (size.y * 0.5 - 0.02), size - Vector3(0, 0.04, 0))
		b._box(bl[6], null, base + Vector3.UP * (size.y - 0.02), Vector3(size.x + 0.02, 0.04, size.z + 0.02))
		if bl.size() > 7:
			# een kleiner blok half erop, als een tree
			var long_x: bool = size.x >= size.z
			var s2 := Vector3(size.x * 0.5 if long_x else size.x, 0.3, size.z if long_x else size.z * 0.5)
			var p2 := base + Vector3((size.x - s2.x) * 0.5 if long_x else 0.0, size.y, 0.0 if long_x else (size.z - s2.z) * 0.5)
			b._box(bl[7], body, p2 + Vector3.UP * 0.13, s2 - Vector3(0, 0.04, 0))
			b._box("zitblok_creme" if bl[7] != "zitblok_creme" else "zitblok_groen", null, p2 + Vector3.UP * 0.28, Vector3(s2.x + 0.02, 0.04, s2.z + 0.02))
	# houten bankje voor de haag (foto 36 links)
	var walls0: Array = cfg.get("walls", [])
	if not walls0.is_empty():
		var wa0 := Vector3(float(walls0[0][0]), 0, float(walls0[0][1]))
		var wc0 := Vector3(float(walls0[0][2]), 0, float(walls0[0][3]))
		var d0 := (wc0 - wa0).normalized()
		var n0 := Vector3(-d0.z, 0, d0.x)
		var in0 := n0 if _in_areas(areas, (wa0 + wc0) * 0.5 + n0 * 0.8) else -n0
		var bp := wa0.lerp(wc0, 0.55) + in0 * 1.6 + Vector3.UP * -sd
		b._box("stalling_hout", body, bp + Vector3.UP * 0.45, _flat(d0, 1.8, 0.06, 0.45))
		b._box("stalling_hout", null, bp - in0 * 0.22 + Vector3.UP * 0.75, _flat(d0, 1.8, 0.35, 0.05))
		for sx: float in [-0.8, 0.8]:
			b._box("smeedijzer", null, bp + d0 * sx + Vector3.UP * 0.22, _flat(d0, 0.06, 0.45, 0.42))
	# een boom achter de eerste tuinmuur, zodat er blad boven de muur hangt
	var walls: Array = cfg.get("walls", [])
	if not walls.is_empty():
		var wa := Vector3(float(walls[0][0]), 0, float(walls[0][1]))
		var wc := Vector3(float(walls[0][2]), 0, float(walls[0][3]))
		var dir := (wc - wa).normalized()
		var n := Vector3(-dir.z, 0, dir.x)
		var away := -n if _in_areas(areas, (wa + wc) * 0.5 + n * 0.8) else n
		_tree((wa + wc) * 0.5 + away * 2.5 + dir * 1.5, 1.5)


## Zitblokken van foto 36, vanaf het midden van de groep: [dx, dz, breedte (x), diepte (z),
## hoogte, kleur, kleur bovenkant, (kleur van een blok half erop)]. Dicht op elkaar, recht op
## de gevels; blauw en groen met een crème bovenkant, crème met groen, oudroze.
const GARDEN_BLOCKS := [
	[-4.2, -1.6, 1.8, 0.7, 0.45, "zitblok_blauw", "zitblok_creme"],
	[-2.2, -1.9, 0.9, 0.9, 0.45, "zitblok_groen", "zitblok_creme"],
	[-0.9, -1.2, 1.6, 0.7, 0.3, "zitblok_creme", "zitblok_groen"],
	[0.8, -2.0, 1.1, 0.8, 0.45, "zitblok_blauw", "zitblok_creme"],
	[2.5, -1.4, 2.0, 0.7, 0.3, "zitblok_roze", "zitblok_creme"],
	[-3.4, 0.2, 1.0, 1.0, 0.45, "zitblok_groen", "zitblok_creme", "zitblok_blauw"],
	[-1.6, 0.4, 1.8, 0.8, 0.3, "zitblok_blauw", "zitblok_creme"],
	[0.3, 0.0, 0.9, 0.9, 0.5, "zitblok_creme", "zitblok_creme", "zitblok_groen"],
	[1.8, 0.6, 1.4, 0.7, 0.45, "zitblok_groen", "zitblok_creme"],
	[3.6, 0.1, 1.0, 0.8, 0.45, "zitblok_blauw", "zitblok_creme"],
	[-4.6, 1.9, 1.4, 0.7, 0.3, "zitblok_roze", "zitblok_creme"],
	[-2.6, 2.2, 0.9, 0.9, 0.45, "zitblok_blauw", "zitblok_creme", "zitblok_creme"],
	[-0.6, 2.1, 2.0, 0.7, 0.45, "zitblok_creme", "zitblok_groen"],
	[1.4, 2.5, 0.9, 0.9, 0.3, "zitblok_blauw", "zitblok_creme"],
	[3.1, 2.1, 1.6, 0.7, 0.45, "zitblok_groen", "zitblok_creme"],
	[5.0, -1.0, 0.9, 0.9, 0.3, "zitblok_creme", "zitblok_roze"],
	[5.2, 1.5, 1.2, 0.7, 0.3, "zitblok_blauw", "zitblok_creme"],
]


## Rechthoeken [x, z, b, d] van het grind van de meisjestuin.
func _garden_areas() -> Array:
	var cfg: Dictionary = b.data.get("outside", {}).get("garden", {})
	if cfg.is_empty():
		return []
	var out: Array = []
	var rid := String(cfg.get("room", ""))
	for level in b.data.get("levels", []):
		for room in level.get("rooms", []):
			if String(room.get("id", "")) == rid:
				out.append(room.get("rect"))
	out.append_array(cfg.get("extra", []))
	return out


func _in_areas(areas: Array, p: Vector3) -> bool:
	for q in areas:
		if p.x > float(q[0]) and p.x < float(q[0]) + float(q[2]) and p.z > float(q[1]) and p.z < float(q[1]) + float(q[3]):
			return true
	return false


func _tower_center() -> Vector3:
	var id := String(b.data.get("outside", {}).get("tower", {}).get("stair", ""))
	for st in b.data.get("stairs", []):
		if String(st.get("id", "")) == id:
			var rc: Array = st.get("rect")
			return Vector3(float(rc[0]) + float(rc[2]) * 0.5, 0, float(rc[1]) + float(rc[3]) * 0.5)
	return Vector3.INF


## Bordesje voor een deur naar de lager gelegen tuin: een stenen plaat op vloerhoogte, een
## tree omlaag naar het grind en zwarte leuningen opzij.
func _stoop(dp: Vector3, along: Vector3, into: Vector3, width: float, sd: float, body: StaticBody3D) -> void:
	var w := width + 0.8
	var t := b.wall_t
	var land := 0.8
	var c := dp + into * (t + land * 0.5)
	b._box("hardsteen", body, c + Vector3.UP * (-sd * 0.5 - 0.06), _flat(along, w, sd + 0.12, land))
	var c2 := dp + into * (t + land + 0.18)
	b._box("hardsteen", body, c2 + Vector3.UP * (-sd * 0.75 - 0.06), _flat(along, w, sd * 0.5 + 0.12, 0.36))
	for sgn: float in [-1.0, 1.0]:
		var side := dp + along * sgn * (w * 0.5 - 0.05) + into * t
		for k in 3:
			var pp := side + into * (0.08 + 0.4 * k)
			var top := 0.95 - (sd * 0.5 if k == 2 else 0.0)
			var foot := -sd * 0.5 if k == 2 else 0.0
			b._box("smeedijzer", null, pp + Vector3.UP * ((top + foot) * 0.5), Vector3(0.045, top - foot, 0.045))
		var r0 := side + into * 0.08 + Vector3.UP * 0.95
		var r1 := side + into * 0.88 + Vector3.UP * (0.95 - sd * 0.5)
		_beam_mat("smeedijzer", r0, r1, 0.05)
		_col_box(body, (r0 + r1) * 0.5 + Vector3.DOWN * 0.45, _flat(into, 0.85, 0.95, 0.08))


## Balk van a naar b, voor leuningen en draden.
func _beam_mat(mat: String, pa: Vector3, pb: Vector3, thick: float) -> void:
	var d := pb - pa
	var length := d.length()
	if length < 0.01:
		return
	var x := d / length
	var up := Vector3.UP - x * x.dot(Vector3.UP)
	if up.length() < 0.01:
		up = Vector3.RIGHT
	up = up.normalized()
	b._box(mat, null, (pa + pb) * 0.5, Vector3(length, thick, thick), Basis(x, up, x.cross(up)))


## Alleen een botsvorm, zonder beeld.
func _col_box(body: StaticBody3D, pos: Vector3, size: Vector3, basis := Basis()) -> void:
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	cs.shape = shape
	cs.transform = Transform3D(basis, pos)
	body.add_child(cs)


## Tuinmuur van de meisjestuin (foto 36): baksteen met een stenen afdekking en penanten,
## vanaf het verlaagde grind, met een haag ervoor. Waar een binnenruimte tegen de lijn ligt
## (een lokaal dat later is getekend), komt geen muur.
func _garden_side_wall(a: Vector3, c: Vector3, gaps: Array, sd: float, body: StaticBody3D, areas: Array) -> void:
	var dir := (c - a).normalized()
	var length := a.distance_to(c)
	var n := Vector3(-dir.z, 0, dir.x)
	var into := n if _in_areas(areas, (a + c) * 0.5 + n * 0.8) else -n
	var cut: Array = []
	for g in gaps:
		var ga := Vector3(float(g[0]), 0, float(g[1]))
		var gc := Vector3(float(g[2]), 0, float(g[3]))
		var s0 := (ga - a).dot(dir)
		var s1 := (gc - a).dot(dir)
		if ((ga - a) - dir * s0).length() < 0.3:
			cut.append([minf(s0, s1), maxf(s0, s1)])
	# stukken waar een binnenruimte aan de buitenkant tegen de lijn ligt, vallen af
	var along_x := absf(dir.x) > 0.5
	var line := a.z if along_x else a.x
	var lo := minf(a.x, c.x) if along_x else minf(a.z, c.z)
	var hi := maxf(a.x, c.x) if along_x else maxf(a.z, c.z)
	var outward := -(into.z if along_x else into.x)
	var keep: Array = []
	for f in _covered(along_x, line, outward, lo, hi, 1.0, {}):
		var f0: float = (float(f[0]) - (a.x if along_x else a.z)) * (signf(dir.x) if along_x else signf(dir.z))
		var f1: float = (float(f[1]) - (a.x if along_x else a.z)) * (signf(dir.x) if along_x else signf(dir.z))
		keep.append([minf(f0, f1), maxf(f0, f1)])
	var pieces: Array = []
	for k in keep:
		pieces.append_array(_subtract([k], cut))
	var h := 2.4
	var y0 := -sd - 0.1
	for p in pieces:
		var s: float = p[0]
		var e: float = p[1]
		if e - s < 0.2:
			continue
		var mid := a + dir * ((s + e) * 0.5)
		b._box("gevel_baksteen", body, mid + Vector3.UP * ((y0 + h) * 0.5), _flat(dir, e - s, h - y0, 0.35))
		b._box("zandsteen", null, mid + Vector3.UP * (h + 0.05), _flat(dir, e - s + 0.1, 0.1, 0.48))
		var nn := int((e - s) / 3.6)
		for k in nn + 1:
			var q := a + dir * (s + (e - s) * float(k) / maxf(1.0, nn))
			b._box("gevel_baksteen", null, q + Vector3.UP * ((y0 + h + 0.25) * 0.5), _flat(dir, 0.5, h + 0.25 - y0, 0.55))
			b._box("zandsteen", null, q + Vector3.UP * (h + 0.3), _flat(dir, 0.62, 0.12, 0.66))
		# haag aan de tuinkant, met kleine verschillen in hoogte
		var cnt := maxi(1, int((e - s - 0.6) / 1.6))
		for k in cnt:
			var f := (k + 0.5) / cnt
			var hp := a + dir * (s + 0.3 + (e - s - 0.6) * f) + into * 0.72
			var hh := 1.2 + 0.15 * sin(float(k) * 2.1)
			b._box("heg", body, hp + Vector3.UP * (y0 + hh * 0.5), _flat(dir, (e - s - 0.6) / cnt + 0.1, hh, 0.9))


## Groene deur onder een bakstenen rondboog in een tuinmuur (foto 52). Alleen decor.
func _wall_door(p: Vector3, axis: String) -> void:
	var u := Vector3.RIGHT if axis == "x" else Vector3.BACK
	var v := Vector3(-u.z, 0, u.x)
	for sgn: float in [-1.0, 1.0]:
		var face := p + v * sgn * 0.19
		b._box("deur_groen", null, face + Vector3.UP * 1.05, _flat(u, 1.1, 2.1, 0.05))
		b._box("zandsteen", null, face + v * sgn * 0.01 + Vector3.UP * 0.04, _flat(u, 1.3, 0.08, 0.06))
		for k in 9:
			var am := PI * (k + 0.5) / 9.0
			var bp := face + u * (cos(am) * 0.66) + Vector3.UP * (2.1 + sin(am) * 0.5) + v * sgn * 0.02
			b._box("zandsteen", null, bp, _flat(u, 0.26, 0.16, 0.06), Basis(v, am - PI * 0.5))
		b._box("smeedijzer", null, face + v * sgn * 0.03 + u * 0.38 + Vector3.UP * 1.0, _flat(u, 0.04, 0.12, 0.04))


## Ligt p in (of vlak bij) een rij woonhuizen?
func _in_houses(cfg: Dictionary, p: Vector3, margin: float) -> bool:
	for hdef in cfg.get("houses", []):
		var a: Array = hdef.get("from", [0, 0])
		var c: Array = hdef.get("to", [0, 0])
		var depth := float(hdef.get("depth", 6.0))
		var x0 := minf(float(a[0]), float(c[0])) - margin
		var x1 := maxf(float(a[0]), float(c[0])) + margin
		var z0 := minf(float(a[1]), float(c[1])) - margin
		var z1 := maxf(float(a[1]), float(c[1])) + margin
		if absf(float(a[1]) - float(c[1])) < 0.01:
			z0 -= depth
			z1 += depth
		else:
			x0 -= depth
			x1 += depth
		if p.x > x0 and p.x < x1 and p.z > z0 and p.z < z1:
			return true
	return false


# ---------------------------------------------------------------- hek, tram, hekjes

var _bars: Array[Transform3D] = []


## Hek om het hele terrein (foto 23 en 24): bakstenen pijlers met een stenen kap, een lage
## bakstenen voet en zwarte smeedijzeren spijlen. Aan de straatkant vlak voor de gevel, verder
## op "offset" van het gebouw. Alleen de poort leidt erdoor naar de straat.
func _fence_ring(fence: Dictionary, cfg: Dictionary, body: StaticBody3D) -> void:
	var bd: Array = b.bounds
	var off := float(fence.get("offset", 3.5))
	var x0 := float(bd[0]) - off
	var x1 := float(bd[2]) + off
	var z1 := float(bd[3]) + off
	var front := float(fence.get("front", float(bd[1]) - off))
	var gate: Dictionary = cfg.get("gate", {})
	var gx := x1
	if not gate.is_empty():
		var gat: Array = gate.get("at", [0, 0])
		gx = float(gat[0]) - (float(gate.get("width", 4.5)) + 5.0) * 0.5
	_fence_line(Vector3(x0, 0, front), Vector3(gx, 0, front), body)
	_fence_line(Vector3(x0, 0, front), Vector3(x0, 0, z1), body)
	_fence_line(Vector3(x0, 0, z1), Vector3(x1, 0, z1), body)
	# oostkant: tot de rooilijn van de huizen, en dan dicht tegen de huizen aan
	var zn := front
	var hx := float(bd[2])
	for hdef in cfg.get("houses", []):
		var ha: Array = hdef.get("from", [0, 0])
		var hc: Array = hdef.get("to", [0, 0])
		zn = maxf(zn, float(ha[1]))
		hx = maxf(hx, maxf(float(ha[0]), float(hc[0])))
	_fence_line(Vector3(x1, 0, z1), Vector3(x1, 0, zn), body)
	if x1 - hx > 0.3:
		_fence_line(Vector3(x1, 0, zn), Vector3(hx, 0, zn), body)


func _fence_line(a: Vector3, c: Vector3, body: StaticBody3D) -> void:
	var dir := (c - a).normalized()
	var length := a.distance_to(c)
	if length < 0.3:
		return
	var n := int(ceil(length / 3.2))
	for k in n + 1:
		var q := a + dir * (length * float(k) / n)
		b._box("gevel_baksteen", body, q + Vector3.UP * 0.95, _flat(dir, 0.48, 1.9, 0.48))
		for by: float in [0.75, 1.35]:
			b._box("zandsteen", null, q + Vector3.UP * by, _flat(dir, 0.5, 0.12, 0.5))
		b._box("zandsteen", null, q + Vector3.UP * 1.96, _flat(dir, 0.58, 0.12, 0.58))
		b._box("zandsteen", null, q + Vector3.UP * 2.07, _flat(dir, 0.3, 0.1, 0.3))
	for k in n:
		var s := length * float(k) / n + 0.24
		var e := length * float(k + 1) / n - 0.24
		var mid := a + dir * ((s + e) * 0.5)
		b._box("gevel_baksteen", body, mid + Vector3.UP * 0.2, _flat(dir, e - s, 0.4, 0.3))
		b._box("zandsteen", null, mid + Vector3.UP * 0.42, _flat(dir, e - s, 0.06, 0.36))
		b._box("smeedijzer", null, mid + Vector3.UP * 0.55, _flat(dir, e - s, 0.05, 0.05))
		b._box("smeedijzer", null, mid + Vector3.UP * 1.62, _flat(dir, e - s, 0.05, 0.05))
		_col_box(body, mid + Vector3.UP * 1.2, _flat(dir, e - s, 1.6, 0.12))
		var bars := int((e - s) / 0.13)
		for i in bars:
			var bp := a + dir * (s + (e - s) * (i + 0.5) / bars)
			_bars.append(Transform3D(Basis.from_scale(Vector3(0.025, 1.3, 0.025)), bp + Vector3.UP * 1.1))


## Zwart stalen hekje rond een keldertrap naar buiten (foto 52 en 54), open aan de bovenkant
## van de trap.
func _stair_railing(room_id: String, body: StaticBody3D) -> void:
	var rect: Array = []
	for level in b.data.get("levels", []):
		for room in level.get("rooms", []):
			if String(room.get("id", "")) == room_id:
				rect = room.get("rect")
	if rect.is_empty():
		return
	var open := ""
	for st in b.data.get("stairs", []):
		var q: Array = st.get("rect")
		if absf(float(q[0]) - float(rect[0])) < 0.05 and absf(float(q[1]) - float(rect[1])) < 0.05:
			open = String({"west": "east", "east": "west", "north": "south", "south": "north"}.get(String(st.get("start", "west")), ""))
	var x0 := float(rect[0]) - 0.1
	var z0 := float(rect[1]) - 0.1
	var x1 := float(rect[0]) + float(rect[2]) + 0.1
	var z1 := float(rect[1]) + float(rect[3]) + 0.1
	var lines := {"north": [Vector3(x0, 0, z0), Vector3(x1, 0, z0)], "south": [Vector3(x0, 0, z1), Vector3(x1, 0, z1)],
		"west": [Vector3(x0, 0, z0), Vector3(x0, 0, z1)], "east": [Vector3(x1, 0, z0), Vector3(x1, 0, z1)]}
	for side in lines:
		if side == open:
			continue
		var a: Vector3 = lines[side][0]
		var c: Vector3 = lines[side][1]
		var dir := (c - a).normalized()
		var length := a.distance_to(c)
		var mid := (a + c) * 0.5
		b._box("smeedijzer", null, mid + Vector3.UP * 1.08, _flat(dir, length, 0.05, 0.05))
		b._box("smeedijzer", null, mid + Vector3.UP * 0.12, _flat(dir, length, 0.04, 0.04))
		_col_box(body, mid + Vector3.UP * 0.6, _flat(dir, length, 1.1, 0.1))
		var posts := int(length / 1.5)
		for k in posts + 1:
			var q := a + dir * (length * float(k) / maxf(1.0, posts))
			b._box("smeedijzer", null, q + Vector3.UP * 0.56, Vector3(0.06, 1.12, 0.06))
		var bars := int(length / 0.12)
		for i in bars:
			var bp := a + dir * (length * (i + 0.5) / bars)
			_bars.append(Transform3D(Basis.from_scale(Vector3(0.02, 0.98, 0.02)), bp + Vector3.UP * 0.6))


## Bovenleiding van de tram (foto 24): hoge grijze masten aan beide kanten van de straat met
## een lamp aan een arm, een spandraad ertussen en een rijdraad boven elk spoor.
func _tram(tram: Dictionary, z0: float, rz0: float, rx0: float, rx1: float) -> void:
	var spacing := float(tram.get("pole_spacing", 24.0))
	var zc := (z0 + rz0) * 0.5
	var za := z0 - 0.5
	var zb := rz0 + 0.5
	var y := 6.3
	var n := maxi(1, int((rx1 - rx0 - 8.0) / spacing))
	for k in n + 1:
		var x := rx0 + 4.0 + (rx1 - rx0 - 8.0) * float(k) / n
		for zz: float in [za, zb]:
			var toward := signf(zc - zz)
			b._box("lantaarnpaal", _body, Vector3(x, 3.6, zz), Vector3(0.2, 7.2, 0.2))
			b._box("lantaarnpaal", null, Vector3(x, 0.4, zz), Vector3(0.32, 0.8, 0.32))
			b._box("lantaarnpaal", null, Vector3(x, 7.0, zz + toward * 0.8), Vector3(0.08, 0.08, 1.6))
			b._box("lantaarnpaal", null, Vector3(x, 6.92, zz + toward * 1.55), Vector3(0.28, 0.12, 0.5))
		_beam_mat("smeedijzer", Vector3(x, y + 0.25, za), Vector3(x, y + 0.25, zb), 0.025)
	for off: float in [-1.48, 1.48]:
		b._box("smeedijzer", null, Vector3((rx0 + rx1) * 0.5, y, zc + off), Vector3(rx1 - rx0, 0.025, 0.025))


# ---------------------------------------------------------------- wielen en boomkruinen

func _multimeshes(node: Node3D) -> void:
	if not _bars.is_empty():
		var bar := BoxMesh.new()
		bar.size = Vector3.ONE
		_mm(node, "Spijlen", bar, _bars, b._material("smeedijzer", 0.0))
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
