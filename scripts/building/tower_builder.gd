class_name TowerBuilder
extends RefCounted
## Het torentje aan de meisjestuin (foto 20 en 37): het ronde trappenhuis met de wenteltrap van
## de kelder tot de 2e, en erboven een ronde toren met een kroon van torentjes, een lantaarn,
## een koepel en een spits.
##
## De ruimtes van dit trappenhuis hebben in building.json "round": true en geen eigen muren
## (open_sides op alle vier de kanten). Hier komt om de wenteltrap een ronde muur: binnen glad
## gepleisterd, buiten donkerrode baksteen met lichte stenen banden en kleine raampjes. Ligt er
## op een verdieping een andere ruimte tegen een kant, dan blijft de muur daar binnen de
## rechthoek (die buurman heeft zijn eigen muur); aan de vrije kanten bolt de toren naar buiten.
## Bij elke deur van het trappenhuis loopt een doorgang door de dikke muur.
##
## Instelbaar met "tower" in "outside":
##   { "stair": "school_wenteltrap_west", "radius": 2.8, "top": 20.5 }

const SEG := 48
## Dikte van de gepleisterde binnenschil.
const LINER := 0.14

var b: BuildingBuilder
var _body: StaticBody3D
var _c := Vector3.ZERO          # middelpunt van de wenteltrap (y = 0)
var _r_in := 1.73               # buitenkant van de ronde muur van de wenteltrap
var _ro := 2.8                  # buitenstraal van de toren
var _rooms: Array = []          # [{level, elev, y0, y1, rect: [x0, z0, x1, z1], free: {side: bool}, doors: []}]


func _init(builder: BuildingBuilder) -> void:
	b = builder


func build(cfg: Dictionary, body: StaticBody3D) -> void:
	_body = body
	var st := _stair(String(cfg.get("stair", "")))
	if st.is_empty():
		return
	var rc: Array = st.get("rect")
	var half := minf(float(rc[2]), float(rc[3])) * 0.5
	_c = Vector3(float(rc[0]) + float(rc[2]) * 0.5, 0, float(rc[1]) + float(rc[3]) * 0.5)
	# zelfde maten als StairBuilder._spiral: R = half - 0.18, hart muur R + 0.09, 14 cm dik
	_r_in = half - 0.18 + 0.09 + 0.07
	_collect(st)
	if _rooms.is_empty():
		return
	# de toren moet de hoeken van de rechthoek opslokken, anders steken die uit
	var corner := 0.0
	for r in _rooms:
		var q: Array = r.rect
		for p in [Vector2(q[0], q[1]), Vector2(q[2], q[1]), Vector2(q[0], q[3]), Vector2(q[2], q[3])]:
			corner = maxf(corner, (p - Vector2(_c.x, _c.z)).length())
	_ro = maxf(float(cfg.get("radius", 2.8)), corner + 0.06)
	var top := float(cfg.get("top", 20.5))

	for i in _rooms.size():
		var r: Dictionary = _rooms[i]
		_ring(r, r.y0, r.y1, true)
		_strips(r)
	var last: Dictionary = _rooms[_rooms.size() - 1]
	# boven het hoogste trappenhuis: een volle ronde toren tot de kroon
	var above := {"elev": last.y1, "y0": last.y1 - 0.1, "y1": top, "rect": last.rect, "free": {"north": true, "south": true, "west": true, "east": true}, "doors": [], "above": true}
	_ring(above, above.y0, above.y1, false)
	_bands(top)
	_windows(top)
	_crown(top)


func _stair(id: String) -> Dictionary:
	for st in b.data.get("stairs", []):
		if String(st.get("id", "")) == id:
			return st
	# zonder id: de eerste wenteltrap die in een ronde ruimte staat
	for st in b.data.get("stairs", []):
		if String(st.get("type", "")) == "spiral" and _round_room_at(st) != null:
			return st
	return {}


func _round_room_at(st: Dictionary) -> Variant:
	var rc: Array = st.get("rect")
	var p := Vector2(float(rc[0]) + float(rc[2]) * 0.5, float(rc[1]) + float(rc[3]) * 0.5)
	for level in b.data.get("levels", []):
		for room in level.get("rooms", []):
			if bool(room.get("round", false)) and _in(room.get("rect"), p):
				return room
	return null


static func _in(rc: Array, p: Vector2) -> bool:
	return p.x > float(rc[0]) and p.x < float(rc[0]) + float(rc[2]) and p.y > float(rc[1]) and p.y < float(rc[1]) + float(rc[3])


## De ronde ruimtes van onder naar boven, met hun vrije kanten en deuren.
func _collect(st: Dictionary) -> void:
	_rooms.clear()
	var p := Vector2(_c.x, _c.z)
	var found: Array = []
	for level in b.data.get("levels", []):
		for room in level.get("rooms", []):
			if bool(room.get("round", false)) and _in(room.get("rect"), p):
				found.append([level, room])
	found.sort_custom(func(a, c): return float(a[0].get("elevation", 0.0)) < float(c[0].get("elevation", 0.0)))
	for i in found.size():
		var level: Dictionary = found[i][0]
		var room: Dictionary = found[i][1]
		var e := float(level.get("elevation", 0.0))
		var h := float(room.get("height", level.get("height", 3.2)))
		var q: Array = room.get("rect")
		var rect := [float(q[0]), float(q[1]), float(q[0]) + float(q[2]), float(q[1]) + float(q[3])]
		var y1 := e + h + 0.3
		if i + 1 < found.size():
			y1 = float(found[i + 1][0].get("elevation", 0.0))
		var free := {}
		for side in BuildingBuilder.SIDES:
			free[side] = not _neighbour(level, room, rect, side)
		_rooms.append({"level": level, "elev": e, "y0": e - (0.3 if i == 0 else 0.2), "y1": y1, "rect": rect, "free": free, "doors": _doors(level, rect)})


## Ligt er op deze verdieping een andere (binnen)ruimte tegen deze kant?
func _neighbour(level: Dictionary, room: Dictionary, rect: Array, side: String) -> bool:
	for o in level.get("rooms", []):
		if is_same(o, room) or String(o.get("type", "")) == "outdoor":
			continue
		var q: Array = o.get("rect")
		var ox0 := float(q[0])
		var oz0 := float(q[1])
		var ox1 := ox0 + float(q[2])
		var oz1 := oz0 + float(q[3])
		var touch := false
		var overlap := 0.0
		match side:
			"north":
				touch = absf(oz1 - rect[1]) < 0.05
				overlap = minf(ox1, rect[2]) - maxf(ox0, rect[0])
			"south":
				touch = absf(oz0 - rect[3]) < 0.05
				overlap = minf(ox1, rect[2]) - maxf(ox0, rect[0])
			"west":
				touch = absf(ox1 - rect[0]) < 0.05
				overlap = minf(oz1, rect[3]) - maxf(oz0, rect[1])
			"east":
				touch = absf(ox0 - rect[2]) < 0.05
				overlap = minf(oz1, rect[3]) - maxf(oz0, rect[1])
		if touch and overlap > 0.3:
			return true
	return false


## Deuren op de rand van de ruimte: {side, s (langs de kant, vanaf het middelpunt), half, top}.
func _doors(level: Dictionary, rect: Array) -> Array:
	var out: Array = []
	var dh := float(b.defaults.get("door_height", 2.15))
	for d in level.get("doors", []):
		var at: Array = d.get("at", [0, 0])
		var x := float(at[0])
		var z := float(at[1])
		var w := float(d.get("width", b.defaults.get("door_width", 1.0)))
		var h := float(d.get("height", dh))
		if String(d.get("axis", "x")) == "z":
			if z < rect[1] or z > rect[3]:
				continue
			if absf(x - rect[0]) < 0.3:
				out.append({"side": "west", "s": z - _c.z, "half": w * 0.5 + 0.03, "top": h})
			elif absf(x - rect[2]) < 0.3:
				out.append({"side": "east", "s": z - _c.z, "half": w * 0.5 + 0.03, "top": h})
		else:
			if x < rect[0] or x > rect[2]:
				continue
			if absf(z - rect[1]) < 0.3:
				out.append({"side": "north", "s": x - _c.x, "half": w * 0.5 + 0.03, "top": h})
			elif absf(z - rect[3]) < 0.3:
				out.append({"side": "south", "s": x - _c.x, "half": w * 0.5 + 0.03, "top": h})
	return out


const NORMALS := {"north": Vector2(0, -1), "south": Vector2(0, 1), "west": Vector2(-1, 0), "east": Vector2(1, 0)}


## Door welke kant van de rechthoek gaat een straal vanuit het middelpunt naar buiten?
func _exit_side(dir: Vector2, rect: Array) -> String:
	var best := "east"
	var best_t := INF
	var dist := {"west": _c.x - rect[0], "east": rect[2] - _c.x, "north": _c.z - rect[1], "south": rect[3] - _c.z}
	for side in NORMALS:
		var dn: float = dir.dot(NORMALS[side])
		if dn <= 0.0001:
			continue
		var t: float = dist[side] / dn
		if t < best_t:
			best_t = t
			best = side
	return best


## Hoogte boven de vloer vanaf waar de muur dicht is voor een stuk met deze voetafdruk
## (wereld x0, z0, x1, z1); -INF als het niet in de doorgang naar een deur ligt.
func _door_cut(r: Dictionary, x0: float, z0: float, x1: float, z1: float) -> float:
	var cut := -INF
	for d in r.doors:
		var n: Vector2 = NORMALS[d.side]
		var along_x: bool = d.side in ["north", "south"]
		# doorgang: van het middelpunt tot voorbij de rand, zo breed als de deur
		var a0: float = float(d.s) - float(d.half)
		var a1: float = float(d.s) + float(d.half)
		var zx0: float
		var zx1: float
		var zz0: float
		var zz1: float
		if along_x:
			zx0 = _c.x + a0
			zx1 = _c.x + a1
			zz0 = minf(_c.z, _c.z + n.y * 3.0)
			zz1 = maxf(_c.z, _c.z + n.y * 3.0)
		else:
			zz0 = _c.z + a0
			zz1 = _c.z + a1
			zx0 = minf(_c.x, _c.x + n.x * 3.0)
			zx1 = maxf(_c.x, _c.x + n.x * 3.0)
		if x1 > zx0 + 0.001 and x0 < zx1 - 0.001 and z1 > zz0 + 0.001 and z0 < zz1 - 0.001:
			cut = maxf(cut, float(d.top))
	return cut


## Ronde muur van y0 tot y1: binnenschil (pleister) en waar de kant vrij is een bakstenen buitenschil.
func _ring(r: Dictionary, y0: float, y1: float, inner: bool) -> void:
	var with_body := y0 < 13.5
	var col := _body if with_body else null
	for k in SEG:
		var phi := (k + 0.5) * TAU / SEG
		var dir := Vector2(cos(phi), sin(phi))
		var side := _exit_side(dir, r.rect)
		var free: bool = r.free[side]
		var r_out := _ro if free else _r_in + 0.3
		# voetafdruk van dit segment, voor de doorgang bij een deur
		var bx0 := INF
		var bz0 := INF
		var bx1 := -INF
		var bz1 := -INF
		for rr: float in [_r_in, r_out]:
			for da: float in [-PI / SEG, PI / SEG]:
				var q := Vector2(cos(phi + da), sin(phi + da)) * rr
				bx0 = minf(bx0, _c.x + q.x)
				bx1 = maxf(bx1, _c.x + q.x)
				bz0 = minf(bz0, _c.z + q.y)
				bz1 = maxf(bz1, _c.z + q.y)
		var cut := _door_cut(r, bx0, bz0, bx1, bz1)
		var lo := y0
		if cut > -INF:
			lo = maxf(y0, float(r.elev) + cut)
		if y1 - lo < 0.02:
			continue
		var basis := Basis(Vector3.UP, -phi)
		var ym := (lo + y1) * 0.5
		var hh := y1 - lo
		if inner:
			var rm := _r_in + LINER * 0.5
			b._box("trap_muur_rond", col, _c + Vector3(dir.x * rm, ym, dir.y * rm), Vector3(LINER, hh, _chord(_r_in + LINER)), basis)
		var a := _r_in + (LINER if inner else 0.0) - 0.01
		var mat := "gevel_baksteen" if free else "trap_muur_rond"
		var rm2 := (a + r_out) * 0.5
		b._box(mat, col, _c + Vector3(dir.x * rm2, ym, dir.y * rm2), Vector3(r_out - a, hh, _chord(r_out)), basis)


func _chord(rad: float) -> float:
	return 2.0 * rad * sin(PI / SEG) * 1.06


## Aan de kanten waar een buurman ligt: de hoeken tussen de ronde muur en de rechte rand vol
## metselwerk, in smalle stroken, met een rechte doorgang bij een deur.
func _strips(r: Dictionary) -> void:
	var rect: Array = r.rect
	for side in NORMALS:
		if r.free[side]:
			continue
		var along_x: bool = side in ["north", "south"]
		var n: Vector2 = NORMALS[side]
		var dist: float = {"west": _c.x - rect[0], "east": rect[2] - _c.x, "north": _c.z - rect[1], "south": rect[3] - _c.z}[side]
		var s_lo: float = (rect[0] - _c.x) if along_x else (rect[1] - _c.z)
		var s_hi: float = (rect[2] - _c.x) if along_x else (rect[3] - _c.z)
		# breekpunten: om de 12 cm, plus de randen van de deuren
		var cuts: Array = []
		var s := s_lo
		while s < s_hi - 0.001:
			cuts.append(s)
			s += 0.12
		cuts.append(s_hi)
		for d in r.doors:
			if d.side == side:
				cuts.append(float(d.s) - float(d.half))
				cuts.append(float(d.s) + float(d.half))
		cuts.sort()
		for i in cuts.size() - 1:
			var sa: float = cuts[i]
			var sb: float = cuts[i + 1]
			if sb - sa < 0.005 or sa < s_lo - 0.001 or sb > s_hi + 0.001:
				continue
			var m := 0.0 if (sa < 0.0 and sb > 0.0) else minf(absf(sa), absf(sb))
			var c := sqrt(maxf(0.0, _r_in * _r_in - m * m)) if m < _r_in else 0.0
			if dist - c < 0.02:
				continue
			var mid_n := (c + dist) * 0.5
			var mid_s := (sa + sb) * 0.5
			var p2 := n * mid_n + (Vector2(mid_s, 0) if along_x else Vector2(0, mid_s))
			var size := Vector3(sb - sa, r.y1 - r.y0, dist - c) if along_x else Vector3(dist - c, r.y1 - r.y0, sb - sa)
			var cut := _door_cut(r, _c.x + p2.x - size.x * 0.5, _c.z + p2.y - size.z * 0.5, _c.x + p2.x + size.x * 0.5, _c.z + p2.y + size.z * 0.5)
			var lo: float = r.y0
			if cut > -INF:
				lo = maxf(lo, float(r.elev) + cut)
			if r.y1 - lo < 0.02:
				continue
			size.y = r.y1 - lo
			b._box("trap_muur_rond", _body, _c + Vector3(p2.x, (lo + float(r.y1)) * 0.5, p2.y), size)


## Is de richting phi op hoogte y een vrije (buiten)kant?
func _free_at(phi: float, y: float) -> bool:
	for r in _rooms:
		if y >= float(r.elev) and y < float(r.y1):
			return r.free[_exit_side(Vector2(cos(phi), sin(phi)), r.rect)]
	return y >= float(_rooms[_rooms.size() - 1].y1)


## Lichte stenen banden rondom, een hardstenen plint en zwaardere banden op de verdiepingen.
func _bands(top: float) -> void:
	# foto 20: ruim twintig dunne lichte banden, om de ongeveer 0,75 m
	var ys: Array = []
	var y := 0.8
	while y < top - 0.4:
		ys.append([y, 0.09, 0.025])
		y += 0.75
	for r in _rooms:
		if float(r.elev) > 0.5:
			ys.append([float(r.elev) - 0.1, 0.22, 0.06])
	for k in SEG:
		var phi := (k + 0.5) * TAU / SEG
		var dir := Vector3(cos(phi), 0, sin(phi))
		var basis := Basis(Vector3.UP, -phi)
		if _free_at(phi, 0.3):
			b._box("hardsteen", _body, _c + dir * (_ro + 0.03) + Vector3.UP * 0.15, Vector3(0.12, 0.7, _chord(_ro + 0.06)), basis)
		for band in ys:
			var by: float = band[0]
			if not _free_at(phi, by):
				continue
			var dp: float = band[2]
			b._box("zandsteen", null, _c + dir * (_ro + dp * 0.5 - 0.01) + Vector3.UP * by, Vector3(dp + 0.02, band[1], _chord(_ro + dp)), basis)


## Kleine raampjes die met de trap mee omhoog lopen, aan de vrije kanten.
func _windows(top: float) -> void:
	var spots: Array = []
	for i in _rooms.size():
		var r: Dictionary = _rooms[i]
		if float(r.elev) < -0.5:
			continue
		var y := float(r.elev) + 1.7
		spots.append([deg_to_rad(150.0 - 35.0 * (i % 2)), y])
		spots.append([deg_to_rad(205.0 + 20.0 * (i % 2)), y + 1.1])
	var y_hi := float(_rooms[_rooms.size() - 1].y1) + 1.2
	while y_hi < top - 2.2:
		spots.append([deg_to_rad(140.0), y_hi])
		spots.append([deg_to_rad(230.0), y_hi + 0.8])
		spots.append([deg_to_rad(320.0), y_hi + 0.4])
		spots.append([deg_to_rad(50.0), y_hi + 0.2])
		y_hi += 2.6
	for sp in spots:
		var phi: float = sp[0]
		var y: float = sp[1]
		if not _free_at(phi, y) or not _free_at(phi, y + 1.4):
			continue
		var dir := Vector3(cos(phi), 0, sin(phi))
		var basis := Basis(Vector3.UP, -phi)
		var w := 0.95
		var h := 1.5
		var base := _c + dir * _ro + Vector3.UP * y
		b._box("kozijn", null, base + dir * 0.02 + Vector3.UP * (h * 0.5), Vector3(0.1, h + 0.1, w + 0.1), basis)
		b._box("huis_raam", null, base + dir * 0.06 + Vector3.UP * (h * 0.5), Vector3(0.04, h - 0.08, w - 0.1), basis)
		b._box("kozijn", null, base + dir * 0.085 + Vector3.UP * (h * 0.5), Vector3(0.03, h - 0.08, 0.05), basis)
		b._box("kozijn", null, base + dir * 0.085 + Vector3.UP * (h * 0.62), Vector3(0.03, 0.05, w - 0.1), basis)
		b._box("zandsteen", null, base + dir * 0.08 + Vector3.UP * -0.04, Vector3(0.2, 0.1, w + 0.24), basis)
		b._box("zandsteen", null, base + dir * 0.05 + Vector3.UP * (h + 0.14), Vector3(0.12, 0.26, w + 0.34), basis)
		# lichte omlijsting opzij
		for sgn: float in [-1.0, 1.0]:
			b._box("zandsteen", null, base + dir * 0.04 + basis * Vector3(0, h * 0.5, sgn * (w * 0.5 + 0.1)), Vector3(0.1, h + 0.1, 0.14), basis)


## Kroon: uitkragende stenen rand, borstwering met acht torentjes, een achtkantige lantaarn
## met open bogen, een loden koepel en een spits met bol en windvaan.
func _crown(top: float) -> void:
	var ro := _ro
	for k in SEG:
		var phi := (k + 0.5) * TAU / SEG
		var dir := Vector3(cos(phi), 0, sin(phi))
		var basis := Basis(Vector3.UP, -phi)
		# uitkraging in twee lagen, borstwering, afdekking
		b._box("zandsteen", null, _c + dir * (ro + 0.04) + Vector3.UP * (top + 0.08), Vector3(0.2, 0.18, _chord(ro + 0.14)), basis)
		b._box("zandsteen", null, _c + dir * (ro + 0.08) + Vector3.UP * (top + 0.27), Vector3(0.28, 0.2, _chord(ro + 0.22)), basis)
		b._box("gevel_baksteen", null, _c + dir * (ro - 0.05) + Vector3.UP * (top + 0.85), Vector3(0.36, 1.0, _chord(ro + 0.13)), basis)
		b._box("zandsteen", null, _c + dir * (ro - 0.03) + Vector3.UP * (top + 1.4), Vector3(0.46, 0.1, _chord(ro + 0.2)), basis)
	# rij consoles onder de uitkraging
	for k in 32:
		var phi := (k + 0.5) * TAU / 32.0
		var dir := Vector3(cos(phi), 0, sin(phi))
		b._box("zandsteen", null, _c + dir * (ro + 0.08) + Vector3.UP * (top - 0.22), Vector3(0.2, 0.4, 0.16), Basis(Vector3.UP, -phi))
	# dak binnen de borstwering: twee vierkanten maken samen een achthoek
	for k in 2:
		b._box("dak_plat", null, _c + Vector3.UP * (top + 0.42), Vector3(ro * 1.3, 0.12, ro * 1.3), Basis(Vector3.UP, k * PI * 0.25))
	# torentjes op de borstwering
	for k in 8:
		var phi := (k + 0.5) * TAU / 8.0
		var p := _c + Vector3(cos(phi), 0, sin(phi)) * (ro + 0.02)
		var basis := Basis(Vector3.UP, -phi)
		b._box("gevel_baksteen", null, p + Vector3.UP * (top + 1.15), Vector3(0.5, 1.6, 0.5), basis)
		b._box("zandsteen", null, p + Vector3.UP * (top + 1.98), Vector3(0.6, 0.1, 0.6), basis)
		b._box("dak_zink", null, p + Vector3.UP * (top + 2.15), Vector3(0.42, 0.25, 0.42), basis)
		b._box("dak_zink", null, p + Vector3.UP * (top + 2.38), Vector3(0.26, 0.22, 0.26), basis)
		b._box("smeedijzer", null, p + Vector3.UP * (top + 2.65), Vector3(0.04, 0.35, 0.04), basis)
	# lantaarn: sokkel, acht stijlen met donkere openingen ertussen, hoofdgestel
	var lb := top + 0.48
	for k in 2:
		var rot := Basis(Vector3.UP, k * PI * 0.25 + PI / 8.0)
		b._box("zandsteen", null, _c + Vector3.UP * (lb + 0.2), Vector3(2.3, 0.4, 2.3), rot)
		b._box("huis_raam", null, _c + Vector3.UP * (lb + 1.4), Vector3(1.6, 2.0, 1.6), rot)
		b._box("zandsteen", null, _c + Vector3.UP * (lb + 2.5), Vector3(2.25, 0.22, 2.25), rot)
		b._box("zandsteen", null, _c + Vector3.UP * (lb + 2.68), Vector3(2.0, 0.16, 2.0), rot)
	for k in 8:
		var phi := k * TAU / 8.0
		b._box("zandsteen", null, _c + Vector3(cos(phi), 0, sin(phi)) * 0.95 + Vector3.UP * (lb + 1.4), Vector3(0.26, 2.05, 0.26), Basis(Vector3.UP, -phi))
	# koepel in lagen die smaller worden (een klok), dan een lantaarntje en de spits
	var tiers := [[1.95, 0.3], [1.85, 0.3], [1.65, 0.3], [1.38, 0.28], [1.05, 0.26], [0.7, 0.24], [0.38, 0.22]]
	var y := lb + 2.76
	for t in tiers:
		for k in 2:
			b._box("koepel_lood", null, _c + Vector3.UP * (y + float(t[1]) * 0.5), Vector3(t[0], t[1], t[0]), Basis(Vector3.UP, k * PI * 0.25 + PI / 8.0))
		y += float(t[1])
	b._box("koepel_lood", null, _c + Vector3.UP * (y + 0.3), Vector3(0.3, 0.6, 0.3))
	b._box("dak_zink", null, _c + Vector3.UP * (y + 0.65), Vector3(0.42, 0.1, 0.42))
	b._box("smeedijzer", null, _c + Vector3.UP * (y + 1.6), Vector3(0.07, 1.9, 0.07))
	for k in 2:
		b._box("dak_zink", null, _c + Vector3.UP * (y + 1.35), Vector3(0.24, 0.24, 0.24), Basis(Vector3.UP, k * PI * 0.25) * Basis(Vector3.RIGHT, PI * 0.25))
	b._box("smeedijzer", null, _c + Vector3.UP * (y + 2.2), Vector3(0.6, 0.04, 0.04))
	b._box("smeedijzer", null, _c + Vector3(0.22, y + 2.32, 0), Vector3(0.36, 0.22, 0.02))
