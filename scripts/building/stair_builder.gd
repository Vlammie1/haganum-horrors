class_name StairBuilder
extends RefCounted
## Trappen uit building.json:
##   switchback (bordestrap): steekboom A omhoog, bordes, steekboom B terug, met een open
##     trapgat (vide) ertussen zoals de stenen trap op de foto's.
##   spiral (wenteltrap): treden rond een middenkolom, binnen een ronde muur met leuning.
## "start" is de kant van de rechthoek waar je onderaan opstapt (north, south, west, east);
## bij een wenteltrap is "end" de kant waar je bovenaan uitstapt.
## Optioneel: "flight_width" (breedte van een steekboom, standaard hooguit 2,4 m), "landing"
## (diepte van het bordes) en "mirror" (de eerste steekboom aan de andere kant).
##
## Elke trede is een dichte doos (met stootbord) met botsing. Onder elke steekboom ligt een
## schuine onderplaat. Langs het trapgat staan balustrades met spijlen, trapboom, leuning en
## botsvorm, zodat je er niet af kunt vallen. Op de verdieping erboven staat een balustrade
## rond het trapgat waar de vloer doorloopt.

const RISE := 0.175
const SPIRAL_RISE := 0.19
## Hoogte van de leuning boven de neuslijn van de treden.
const RAIL_H := 0.92

var b: BuildingBuilder
## Lokaal (u = looprichting, y, v = dwars) naar de ruimte van de trap-node.
var _xf := Transform3D()
var _stone := "balustrade"
var _wood := "leuning_hout"
## Opschriften en wandlampen; worden na het samenvoegen aan de trap-node gehangen.
var _mural_labels: Array = []
## Botsing van de trap die nu gebouwd wordt (trappalen botsen ook).
var _body: StaticBody3D = null
## Wenteltrap: [cx, cz, R, a_start, da, r, n], voor de wandlampen langs de ronde muur.
var _spiral_info: Array = []


func _init(builder: BuildingBuilder) -> void:
	b = builder


func build_all(root: Node3D) -> void:
	for st in b.data.get("stairs", []):
		var lo := b.level_by_id(String(st.get("level", "")))
		var hi := b.level_by_id(String(st.get("to", "")))
		if lo.is_empty() or hi.is_empty() or lo == hi:
			continue
		var e0 := float(lo.get("elevation", 0.0))
		var e1 := float(hi.get("elevation", 0.0))
		if e1 <= e0:
			continue
		var node := Node3D.new()
		node.name = String(st.get("id", "trap"))
		node.position.y = e0
		root.add_child(node)
		var body := StaticBody3D.new()
		body.set_meta("surface", "stone")
		node.add_child(body)
		_body = body
		b._parts = {}
		if String(st.get("type", "switchback")) == "spiral":
			# verdiepingen waar de wenteltrap onderweg langs komt: daar komt een uitgang
			var mids: Array = []
			for l in b.data.get("levels", []):
				var e := float(l.get("elevation", 0.0))
				if e > e0 + 0.01 and e < e1 - 0.01:
					mids.append(e - e0)
			_spiral(st, e1 - e0, body, mids)
		elif String(st.get("type", "switchback")) == "straight":
			_straight(st, e1 - e0, body)
		else:
			_switchback(st, e1 - e0, body)
		if String(st.get("type", "switchback")) == "spiral" and not _spiral_info.is_empty():
			_spiral_lamps()
		b._commit_parts(node, e0)
		for l: Node3D in _mural_labels:
			node.add_child(l)
			if l is FlickerLight:
				b.lights.append(l)
		_mural_labels = []
		_spiral_info = []


# ---------------------------------------------------------------- bordestrap

func _switchback(st: Dictionary, rise: float, body: StaticBody3D) -> void:
	var rc: Array = st.get("rect")
	var x0 := float(rc[0])
	var z0 := float(rc[1])
	var w := float(rc[2])
	var d := float(rc[3])
	var start := String(st.get("start", "west" if w >= d else "north"))
	var run_x := start in ["west", "east"]
	var L := w if run_x else d
	var W := d if run_x else w
	var mat := String(st.get("material", "traptrede"))
	_xf = _frame(x0, z0, w, d, start)

	# steekbomen langs de muren (v = 0 en v = W), het trapgat ertussen
	var fw := minf(float(st.get("flight_width", 2.4)), (W - 0.3) * 0.5)
	# "mirror": de eerste steekboom aan de andere kant (rechts in plaats van links)
	var m := bool(st.get("mirror", false))
	var V := func(v: float) -> float: return W - v if m else v
	var S := -1.0 if m else 1.0
	var va := fw            # binnenrand van steekboom A
	var vb := W - fw        # binnenrand van steekboom B

	var n := maxi(2, int(ceil(rise / RISE)))
	var r := rise / n
	var n1 := int(ceil(n / 2.0))
	var n2 := n - n1
	var landing := clampf(float(st.get("landing", fw + 0.1)), 1.2, 3.2)
	var g := minf(0.3, (L - landing) / float(n1))
	if g < 0.24:
		landing = maxf(1.0, L - n1 * 0.24)
		g = minf(0.3, (L - landing) / float(n1))
	var top_u := L - landing          # waar beide steekbomen het bordes raken
	var a0 := top_u - n1 * g          # eerste tree van A
	var end_u := top_u - n2 * g       # bovenste tree van B
	var mid := n1 * r                 # hoogte van het bordes
	var level_id := String(st.get("level", ""))
	var to_id := String(st.get("to", ""))
	# staat de opstap boven een gat in de vloer (een trap eronder)? Dan een opstapbordes
	var on_hole := false
	for hole in b.floor_holes.get(level_id, []):
		if float(hole[0]) < float(rc[0]) + float(rc[2]) and float(hole[0]) + float(hole[2]) > float(rc[0]) and float(hole[1]) < float(rc[1]) + float(rc[3]) and float(hole[1]) + float(hole[3]) > float(rc[1]):
			on_hole = true
	var continues := _stair_starts_here(st)

	# --- steekboom A: dichte treden met een kleine neus, schuine onderplaat
	for i in n1:
		var u := a0 + i * g
		var top := (i + 1) * r
		_lb(mat, body, u, u + g, V.call(0.0), V.call(fw), maxf(-0.05, top - r - 0.1), top)
		_lb(mat, null, u - 0.025, u, V.call(0.0), V.call(fw), top - 0.04, top)
	_slope(mat, body, a0, 0.0, top_u, mid, V.call(0.0), V.call(fw), -0.24, 0.0)

	# --- bordes over de volle breedte, met dikke rand
	_lb(mat, body, top_u, L, 0.0, W, mid - 0.32, mid)
	_lb(mat, null, top_u - 0.025, top_u, 0.0, W, mid - 0.04, mid)

	# --- steekboom B
	for j in n2:
		var u1 := top_u - j * g
		var top := mid + (j + 1) * r
		_lb(mat, body, u1 - g, u1, V.call(vb), V.call(W), top - r - 0.1, top)
		_lb(mat, null, u1 - g - 0.025, u1 - g, V.call(vb), V.call(W), top - 0.04, top)
	_slope(mat, body, end_u, rise - r, top_u, mid - r, V.call(vb), V.call(W), -0.24, 0.0)

	# --- bovenbordes: vloer op de verdieping erboven tot aan de rand van het trapgat
	if end_u > 0.02:
		_lb(mat, body, 0.0, end_u, V.call(vb), V.call(W), rise - 0.22, rise)
		_lb(mat, null, -0.0, end_u, V.call(vb - 0.025), V.call(vb), rise - 0.04, rise)

	# --- opstapbordes als de vloer hier zelf een trapgat is (trap eronder in dezelfde koker)
	if on_hole and a0 > 0.02:
		_lb(mat, body, 0.0, a0, V.call(0.0), V.call(fw), -0.22, 0.0)
		_rail_line(Vector2(0.0, V.call(va - 0.07)), Vector2(a0, V.call(va - 0.07)), 0.0, body, true)

	# --- balustrades langs het trapgat, met trappalen op de hoeken
	var nose_a0 := r
	_sloped_balustrade(a0, nose_a0, top_u, mid, V.call(va - 0.07), body, g)
	_sloped_balustrade(end_u, rise, top_u, mid, V.call(vb + 0.07), body, g)
	_rail_line(Vector2(top_u + 0.07, V.call(va - 0.07)), Vector2(top_u + 0.07, V.call(vb + 0.07)), mid, body, false)
	_newel(top_u + 0.07, V.call(va - 0.07), mid)
	_newel(top_u + 0.07, V.call(vb + 0.07), mid)
	_newel(a0 - 0.02, V.call(va - 0.07), 0.0)
	if end_u > 0.02:
		_rail_line(Vector2(0.0, V.call(vb + 0.07)), Vector2(end_u, V.call(vb + 0.07)), rise, body, false)
	_newel(end_u, V.call(vb + 0.07), rise)

	# --- leuningen langs de buitenkant: aan de muur, of een balustrade als daar geen muur staat
	for side in [[0.0, -1.0, a0, nose_a0, top_u, mid], [W, 1.0, end_u, rise, top_u, mid]]:
		var vl: float = V.call(side[0])
		var s: float = float(side[1]) * S
		var inward := vl - s * 0.07
		if _edge_open(level_id, true, vl, s, side[2], side[4]):
			_sloped_balustrade(side[2], side[3], side[4], side[5], inward, body, g)
		else:
			_wall_rail(side[2], side[3], side[4], side[5], vl - s * (b.wall_t * 0.5 + 0.07), s)
			_wall_tiles(side[2], side[3], side[4], side[5], vl - s * (b.wall_t + 0.004), s, g)
			# wandlamp halverwege de steekboom, ruim boven de neuslijn
			var um: float = (float(side[2]) + float(side[4])) * 0.5
			var ym: float = (float(side[3]) + float(side[5])) * 0.5
			_lamp(um, ym + 2.3, vl - s * b.wall_t, Vector3(0, 0, -s))
	# bordesmuur
	if _edge_open(level_id, false, L, 1.0, 0.0, W, mid):
		_rail_line(Vector2(L - 0.07, 0.0), Vector2(L - 0.07, W), mid, body, false)
	else:
		# twee wandlampen boven het bordes, aan weerszijden (het midden is voor het schilderij)
		for vv: float in [W * 0.08, W * 0.92]:
			_lamp(L - b.wall_t, mid + 2.35, vv, Vector3(-1, 0, 0))

	# --- vierkante stenen pijlers op de hoeken van het trapgat bij het bordes, van de vloer tot
	# het plafond, met een rondboog ertussen onder het bordes (zoals op de foto's)
	if bool(st.get("pillars", true)) and vb - va > 1.2:
		for pv: float in [V.call(va - 0.3), V.call(vb + 0.3)]:
			_pillar(top_u + 0.3, pv, 0.0, rise - 0.02, body)
	# --- vaag muurschilderij op de bordesmuur boven het tussenbordes (eigen ontwerp, geen kopie),
	# met een Griekse spreuk eronder
	if bool(st.get("mural", String(st.get("id", "")) == "grote_trap")):
		_mural(L, W, mid, rise)
	# --- kruisgewelf van gele baksteen boven het bovenste trappenhuis (er begint geen trap meer)
	if not _stair_above(st) and bool(st.get("vault", true)):
		_stair_vault(st, rise)

	# --- balustrade rond het trapgat op de verdieping erboven, waar de vloer doorloopt
	var y := rise
	if _edge_open(to_id, true, 0.0, -1.0, 0.0, L, y):
		_rail_line(Vector2(0.0, 0.07), Vector2(L, 0.07), y, body, false)
	if _edge_open(to_id, true, W, 1.0, 0.0, L, y):
		_rail_line(Vector2(0.0, W - 0.07), Vector2(L, W - 0.07), y, body, false)
	if _edge_open(to_id, false, L, 1.0, 0.0, W, y):
		_rail_line(Vector2(L - 0.07, 0.0), Vector2(L - 0.07, W), y, body, false)
	if _edge_open(to_id, false, 0.0, -1.0, V.call(va), V.call(vb), y):
		_rail_line(Vector2(0.07, V.call(va - 0.07)), Vector2(0.07, V.call(vb + 0.07)), y, body, false)
		_newel(0.07, V.call(vb + 0.07), y)
		_newel(0.07, V.call(va - 0.07), y)
	if not continues and _edge_open(to_id, false, 0.0, -1.0, V.call(0.0), V.call(va), y):
		_rail_line(Vector2(0.07, V.call(0.0)), Vector2(0.07, V.call(va)), y, body, false)


# ---------------------------------------------------------------- rechte trap

## Rechte trap in één steek, zoals een keldertrap naar buiten: onderaan een bordes van
## 1,2 m (daar draaien de deuren), dan de treden over de volle breedte, bovenaan een kort
## bordes. De muren komen van de ruimte eromheen; hier alleen de treden en leuningen.
func _straight(st: Dictionary, rise: float, body: StaticBody3D) -> void:
	var rc: Array = st.get("rect")
	var w := float(rc[2])
	var d := float(rc[3])
	var start := String(st.get("start", "west" if w >= d else "north"))
	var run_x := start in ["west", "east"]
	var L := w if run_x else d
	var W := d if run_x else w
	var mat := String(st.get("material", "traptrede"))
	_xf = _frame(float(rc[0]), float(rc[1]), w, d, start)
	var n := maxi(2, int(ceil(rise / RISE)))
	var r := rise / n
	var bottom := 1.2
	# "top_landing": bordes bovenaan (standaard 0,5 m); een groter bordes maakt de trap steiler
	var top_land := float(st.get("top_landing", 0.5))
	var g := clampf((L - bottom - top_land) / float(n), 0.22, 0.32)
	var u_end := bottom + n * g
	for i in n:
		var u := bottom + i * g
		var top := (i + 1) * r
		_lb(mat, body, u, u + g, 0.0, W, 0.0, top)
		_lb(mat, null, u - 0.025, u, 0.0, W, top - 0.04, top)
	if u_end < L - 0.02:
		_lb(mat, body, u_end, L, 0.0, W, rise - 0.25, rise)
	# leuning aan beide muren; met "balustrade" staat aan de open kant (v = 0) een balustrade
	# "balustrade": "right" zet hem aan de andere kant (v = W, rechts als je omhoog loopt)
	var off := b.wall_t * 0.5 + 0.07
	var bal: Variant = st.get("balustrade", false)
	if typeof(bal) == TYPE_STRING and String(bal) == "right":
		_sloped_balustrade(bottom, r, u_end, rise, W - 0.08, body, g)
		_newel(bottom - 0.02, W - 0.08, 0.0)
		_wall_rail(bottom, r, u_end, rise, off, -1.0)
		return
	if typeof(bal) == TYPE_BOOL and bool(bal):
		_sloped_balustrade(bottom, r, u_end, rise, 0.08, body, g)
		_newel(bottom - 0.02, 0.08, 0.0)
	else:
		_wall_rail(bottom, r, u_end, rise, off, -1.0)
	_wall_rail(bottom, r, u_end, rise, W - off, 1.0)
	_lamp((bottom + u_end) * 0.5, rise * 0.5 + 2.3, W - b.wall_t * 0.5, Vector3(0, 0, -1))


## Begint er een andere trap op de bovenste verdieping in dezelfde rechthoek?
func _stair_starts_here(st: Dictionary) -> bool:
	for other in b.data.get("stairs", []):
		if other != st and String(other.get("level", "")) == String(st.get("to", "")) and other.get("rect") == st.get("rect"):
			return true
	return false


## Begint er op de bovenste verdieping een trap die deze rechthoek raakt (ook als hij anders ligt)?
func _stair_above(st: Dictionary) -> bool:
	var rc: Array = st.get("rect")
	for other in b.data.get("stairs", []):
		if other == st or String(other.get("level", "")) != String(st.get("to", "")):
			continue
		var ro: Array = other.get("rect", [0, 0, 0, 0])
		if float(ro[0]) < float(rc[0]) + float(rc[2]) and float(ro[0]) + float(ro[2]) > float(rc[0]) and float(ro[1]) < float(rc[1]) + float(rc[3]) and float(ro[1]) + float(ro[3]) > float(rc[1]):
			return true
	return false


## Lokaal assenstelsel van een bordestrap: u langs de looprichting (0 = opstapkant),
## v dwars (0..W). Het is altijd een draaiing, nooit een spiegeling.
func _frame(x0: float, z0: float, w: float, d: float, start: String) -> Transform3D:
	match start:
		"west":
			return Transform3D(Basis(Vector3(1, 0, 0), Vector3.UP, Vector3(0, 0, 1)), Vector3(x0, 0, z0))
		"east":
			return Transform3D(Basis(Vector3(-1, 0, 0), Vector3.UP, Vector3(0, 0, -1)), Vector3(x0 + w, 0, z0 + d))
		"north":
			return Transform3D(Basis(Vector3(0, 0, 1), Vector3.UP, Vector3(-1, 0, 0)), Vector3(x0 + w, 0, z0))
		_:
			return Transform3D(Basis(Vector3(0, 0, -1), Vector3.UP, Vector3(1, 0, 0)), Vector3(x0, 0, z0 + d))


## Loopt de vloer van deze verdieping door over de rand van de trap (geen muur ertussen)?
## Een rand langs u ligt op v = line; een rand langs v op u = line. s wijst naar buiten.
func _edge_open(level_id: String, along_u: bool, line: float, s: float, from: float, to: float, y := 0.0) -> bool:
	var level := b.level_by_id(level_id)
	if level.is_empty():
		return false
	var rooms: Array = level.get("rooms", [])
	for f: float in [0.2, 0.5, 0.8]:
		var c := lerpf(from, to, f)
		var pin := Vector3(c, y, line - s * 0.35) if along_u else Vector3(line - s * 0.35, y, c)
		var pout := Vector3(c, y, line + s * 0.35) if along_u else Vector3(line + s * 0.35, y, c)
		var win := _xf * pin
		var wout := _xf * pout
		for rm in rooms:
			if String(rm.get("type", "")) == "outdoor":
				continue
			var rr: Array = rm.get("rect", [0, 0, 0, 0])
			if _in_rect(rr, win) and _in_rect(rr, wout):
				return true
	return false


func _in_rect(rr: Array, p: Vector3) -> bool:
	return p.x > float(rr[0]) and p.x < float(rr[0]) + float(rr[2]) and p.z > float(rr[1]) and p.z < float(rr[1]) + float(rr[3])


## Rechte doos in lokale trapcoördinaten.
func _lb(mat: String, body: StaticBody3D, u0: float, u1: float, v0: float, v1: float, y0: float, y1: float) -> void:
	var size := Vector3(absf(u1 - u0), y1 - y0, absf(v1 - v0))
	if size.x < 0.005 or size.y < 0.005 or size.z < 0.005:
		return
	b._box(mat, body, _xf * Vector3((u0 + u1) * 0.5, (y0 + y1) * 0.5, (v0 + v1) * 0.5), size, _xf.basis)


## Schuine plaat langs de lijn (ua, ya) naar (ub, yb), van lo tot hi boven die lijn gemeten.
func _slope(mat: String, body: StaticBody3D, ua: float, ya: float, ub: float, yb: float, v0: float, v1: float, lo: float, hi: float, col_only := false) -> void:
	if ub < ua:
		var t := ua
		ua = ub
		ub = t
		t = ya
		ya = yb
		yb = t
	var du := ub - ua
	var dy := yb - ya
	var length := sqrt(du * du + dy * dy)
	if length < 0.01:
		return
	var theta := atan2(dy, du)
	var thick := (hi - lo) * cos(theta)
	var c := Vector3((ua + ub) * 0.5, (ya + yb) * 0.5 + (lo + hi) * 0.5, (v0 + v1) * 0.5)
	var basis := _xf.basis * Basis(Vector3(0, 0, 1), theta)
	var size := Vector3(length, thick, absf(v1 - v0))
	if col_only:
		_col(body, _xf * c, size, basis)
	else:
		b._box(mat, body, _xf * c, size, basis)


## Alleen een botsvorm, zonder mesh.
func _col(body: StaticBody3D, pos: Vector3, size: Vector3, basis: Basis) -> void:
	if body == null:
		return
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	cs.shape = shape
	cs.transform = Transform3D(basis, pos)
	body.add_child(cs)


## Schuine stenen balustrade langs een steekboom. (ua, ya)-(ub, yb) is de neuslijn.
func _sloped_balustrade(ua: float, ya: float, ub: float, yb: float, v: float, body: StaticBody3D, g: float) -> void:
	# trapboom (zijwang) onder de balusters, brede stenen handregel erboven (geen hout: op de
	# foto's is de hele balustrade van grijze zandsteen)
	_slope(_stone, null, ua, ya, ub, yb, v - 0.11, v + 0.11, -0.5, 0.1)
	_slope(_stone, null, ua, ya, ub, yb, v - 0.13, v + 0.13, 0.1, 0.16)
	_slope(_stone, null, ua, ya, ub, yb, v - 0.12, v + 0.12, RAIL_H - 0.06, RAIL_H + 0.06)
	_slope(_stone, null, ua, ya, ub, yb, v - 0.15, v + 0.15, RAIL_H + 0.06, RAIL_H + 0.13)
	# botsvorm over de hele hoogte; een schuine doos steekt aan de uiteinden voorbij de leuning
	# (onzichtbaar, je bleef er op het bordes aan haken), dus die uiteinden inkorten
	var theta := absf(atan2(yb - ya, ub - ua))
	var over := (RAIL_H + 0.65) * 0.5 * sin(minf(theta, PI - theta))
	var dir := signf(ub - ua)
	if absf(ub - ua) > 2.0 * over + 0.1:
		_slope("", body, ua + dir * over, lerpf(ya, yb, over / absf(ub - ua)), ub - dir * over, lerpf(yb, ya, over / absf(ub - ua)), v - 0.08, v + 0.08, -0.5, RAIL_H + 0.15, true)
	# dikke ronde stenen balusters met een buik, ongeveer om de 22 cm
	var lo := minf(ua, ub)
	var hi := maxf(ua, ub)
	var count := maxi(1, int(round((hi - lo) / 0.22)))
	for i in count:
		var u := lo + (i + 0.5) * (hi - lo) / count
		var t := (u - ua) / (ub - ua)
		var line := lerpf(ya, yb, t)
		_baluster(u, v, line + 0.16, line + RAIL_H - 0.06)


## Vlakke balustrade van p0 naar p1 (lokale (u, v), recht langs u of v) op hoogte y.
func _rail_line(p0: Vector2, p1: Vector2, y: float, body: StaticBody3D, low_base: bool) -> void:
	var along_u := absf(p1.x - p0.x) >= absf(p1.y - p0.y)
	var a0 := minf(p0.x, p1.x) if along_u else minf(p0.y, p1.y)
	var a1 := maxf(p0.x, p1.x) if along_u else maxf(p0.y, p1.y)
	if a1 - a0 < 0.05:
		return
	var line := p0.y if along_u else p0.x
	var blk := func(s0: float, s1: float, t0: float, t1: float, y0: float, y1: float, mat: String, col: StaticBody3D) -> void:
		if along_u:
			_lb(mat, col, s0, s1, t0, t1, y0, y1)
		else:
			_lb(mat, col, t0, t1, s0, s1, y0, y1)
	var base := -0.04 if low_base else 0.0
	blk.call(a0, a1, line - 0.12, line + 0.12, y + base, y + 0.12, _stone, body)
	blk.call(a0, a1, line - 0.1, line + 0.1, y + 0.12, y + 0.16, _stone, null)
	blk.call(a0, a1, line - 0.12, line + 0.12, y + RAIL_H - 0.06, y + RAIL_H + 0.06, _stone, body)
	blk.call(a0, a1, line - 0.15, line + 0.15, y + RAIL_H + 0.06, y + RAIL_H + 0.13, _stone, null)
	# botsvorm tussen voet en leuning, zodat je er niet tussendoor glipt
	if body != null:
		var c := Vector3((a0 + a1) * 0.5, y + RAIL_H * 0.5, line) if along_u else Vector3(line, y + RAIL_H * 0.5, (a0 + a1) * 0.5)
		var size := Vector3(a1 - a0, RAIL_H, 0.12) if along_u else Vector3(0.12, RAIL_H, a1 - a0)
		_col(body, _xf * c, size, _xf.basis)
	var n := maxi(1, int((a1 - a0) / 0.22))
	for i in n:
		var c := a0 + (i + 0.5) * (a1 - a0) / n
		if along_u:
			_baluster(c, line, y + 0.16, y + RAIL_H - 0.06)
		else:
			_baluster(line, c, y + 0.16, y + RAIL_H - 0.06)


## Trappaal: dikke vierkante stenen post met voet en kap.
func _newel(u: float, v: float, y: float) -> void:
	_lb(_stone, null, u - 0.17, u + 0.17, v - 0.17, v + 0.17, y - 0.3, y + 0.12)
	_lb(_stone, _body, u - 0.15, u + 0.15, v - 0.15, v + 0.15, y + 0.12, y + RAIL_H + 0.1)
	_lb(_stone, null, u - 0.18, u + 0.18, v - 0.18, v + 0.18, y + RAIL_H + 0.1, y + RAIL_H + 0.17)
	_lb(_stone, null, u - 0.14, u + 0.14, v - 0.14, v + 0.14, y + RAIL_H + 0.17, y + RAIL_H + 0.22)


static var _bal_parts: Array = []

## Ronde stenen baluster van y0 tot y1 (lokale trapcoördinaten): vierkante voet, buik, hals, kop.
func _baluster(u: float, v: float, y0: float, y1: float) -> void:
	if _bal_parts.is_empty():
		var mk := func(rb: float, rt: float) -> CylinderMesh:
			var c := CylinderMesh.new()
			c.bottom_radius = rb
			c.top_radius = rt
			c.height = 1.0
			c.radial_segments = 10
			c.rings = 1
			return c
		# [mesh, van, tot] als deel van de hoogte
		_bal_parts = [[mk.call(0.05, 0.075), 0.08, 0.3], [mk.call(0.075, 0.07), 0.3, 0.42], [mk.call(0.07, 0.035), 0.42, 0.7], [mk.call(0.035, 0.045), 0.7, 0.86]]
	var h := y1 - y0
	_lb(_stone, null, u - 0.065, u + 0.065, v - 0.065, v + 0.065, y0, y0 + h * 0.08)
	_lb(_stone, null, u - 0.065, u + 0.065, v - 0.065, v + 0.065, y0 + h * 0.86, y1)
	for part: Array in _bal_parts:
		var f0: float = part[1]
		var f1: float = part[2]
		var yc := y0 + h * (f0 + f1) * 0.5
		var basis := _xf.basis * Basis.from_scale(Vector3(1, h * (f1 - f0), 1))
		b._mesh_part(_stone, part[0], Transform3D(basis, _xf * Vector3(u, yc, v)))


## Wandlamp op lokale trapcoördinaten (u, y, v), met de voorkant in lokale richting inward.
func _lamp(u: float, y: float, v: float, inward: Vector3) -> void:
	var l := FlickerLight.new()
	l.setup({"fixture": "wall", "state": "on", "group": "blackout", "energy": 0.9, "range": 7.0,
		"shadow": false, "color": "#ffe2b8"}, b.shadows)
	l.position = _xf * Vector3(u, y, v)
	var d := (_xf.basis * inward).normalized()
	l.rotation.y = atan2(d.x, d.z)
	_mural_labels.append(l)


## Wandlampen langs de ronde muur van een wenteltrap: ongeveer elke driekwart rondgang één,
## 2,3 m boven de tree eronder.
func _spiral_lamps() -> void:
	var cx: float = _spiral_info[0]
	var cz: float = _spiral_info[1]
	var R: float = _spiral_info[2]
	var a0: float = _spiral_info[3]
	var da: float = _spiral_info[4]
	var r: float = _spiral_info[5]
	var n: int = _spiral_info[6]
	var step := maxi(6, int(round(PI * 1.5 / maxf(da, 0.05))))
	var i := step / 2
	while i < n:
		var a := a0 + (i + 0.5) * da
		var p := Vector3(cx + cos(a) * (R + 0.02), (i + 1) * r + 2.3, cz + sin(a) * (R + 0.02))
		var l := FlickerLight.new()
		l.setup({"fixture": "wall", "state": "on", "group": "blackout", "energy": 0.7, "range": 6.0,
			"shadow": false, "color": "#ffe2b8"}, b.shadows)
		l.position = p
		var d := Vector3(cx - p.x, 0, cz - p.z).normalized()
		l.rotation.y = atan2(d.x, d.z)
		_mural_labels.append(l)
		i += step


## Muurschilderij op de bordesmuur (u = L), boven de tegels van het bordes, met een band tekst.
func _mural(L: float, W: float, mid: float, rise: float) -> void:
	var y0 := mid + 1.6
	var y1 := minf(y0 + 2.6, rise + 2.2)
	if y1 - y0 < 1.0:
		return
	var face := L - b.wall_t - 0.006
	_lb("muurschildering", null, face - 0.01, face, W * 0.17, W * 0.83, y0, y1)
	_lb("traptrede", null, face - 0.02, face, W * 0.17, W * 0.83, y0 - 0.22, y0 - 0.02)
	var l := Label3D.new()
	l.text = "ΜΗΔΕΙΣ ΑΓΕΩΜΕΤΡΗΤΟΣ ΕΙΣΙΤΩ"
	l.font_size = 56
	l.pixel_size = 0.0028
	l.modulate = Color(0.85, 0.78, 0.6)
	l.shaded = true
	l.double_sided = false
	var p := _xf * Vector3(face - 0.025, y0 - 0.12, W * 0.5)
	var nrm := _xf.basis * Vector3(-1, 0, 0)
	l.position = p
	l.rotation.y = atan2(nrm.x, nrm.z)
	_mural_labels.append(l)


## Tegellambrisering die met de trap mee omhoog loopt: een schuine strook Delftse tegels tegen de
## muur van de neuslijn tot 1,3 m erboven, met een donkere randlijst. (ua, ya)-(ub, yb) is de neuslijn.
func _wall_tiles(ua: float, ya: float, ub: float, yb: float, v: float, s: float, g: float) -> void:
	var lo := -0.35
	var hi := 1.3
	_slope("trap_tegels", null, ua, ya, ub, yb, v, v - s * 0.012, lo, hi)
	_slope("spot_zwart", null, ua, ya, ub, yb, v, v - s * 0.022, hi, hi + 0.035)
	# korte vlakke stukken voor en na de steekboom, zodat de strook aansluit op de vlakke lambrisering
	for end in [[ua, ya], [ub, yb]]:
		var u: float = end[0]
		var y: float = end[1]
		var du := 0.6 * (-1.0 if u == minf(ua, ub) else 1.0)
		_lb("trap_tegels", null, minf(u, u + du), maxf(u, u + du), minf(v, v - s * 0.012), maxf(v, v - s * 0.012), maxf(0.0, y + lo), y + hi)


## Vierkante pijler van grijze natuursteen met voet en kapiteel.
func _pillar(u: float, v: float, y0: float, y1: float, body: StaticBody3D) -> void:
	var r := 0.26
	var m := "trap_pijler"
	_lb(m, body, u - r, u + r, v - r, v + r, y0, y1)
	# geprofileerde voet: plint, terugspringende lijsten
	_lb(m, null, u - r - 0.09, u + r + 0.09, v - r - 0.09, v + r + 0.09, y0, y0 + 0.3)
	_lb(m, null, u - r - 0.06, u + r + 0.06, v - r - 0.06, v + r + 0.06, y0 + 0.3, y0 + 0.4)
	_lb(m, null, u - r - 0.035, u + r + 0.035, v - r - 0.035, v + r + 0.035, y0 + 0.4, y0 + 0.47)
	# kapiteel onder het plafond (uitkragende lijsten) en een band halverwege
	for ring: Array in [[y1 - 0.55, 0.03, 0.06], [y1 - 0.49, 0.07, 0.08], [y1 - 0.41, 0.1, 0.1], [y1 - 0.31, 0.13, 0.12]]:
		var yy: float = ring[0]
		var o: float = ring[1]
		_lb(m, null, u - r - o, u + r + o, v - r - o, v + r + o, yy, yy + float(ring[2]))
	var band := y0 + (y1 - y0) * 0.5
	_lb(m, null, u - r - 0.04, u + r + 0.04, v - r - 0.04, v + r + 0.04, band, band + 0.1)


## Kruisgewelven van gele baksteen onder het plafond van het bovenste trappenhuis, in vakken
## van ongeveer vierkant, met stenen ribben.
func _stair_vault(st: Dictionary, rise: float) -> void:
	var rc: Array = st.get("rect")
	var x0 := float(rc[0]) + b.wall_t
	var z0 := float(rc[1]) + b.wall_t
	var w := float(rc[2]) - b.wall_t * 2.0
	var d := float(rc[3]) - b.wall_t * 2.0
	var hi := b.level_by_id(String(st.get("to", "")))
	var h := float(hi.get("height", 3.9))
	for r in hi.get("rooms", []):
		if r.get("rect") == st.get("rect"):
			h = float(r.get("height", h))
	var top := rise + h - 0.02
	var spring := top - minf(1.6, h * 0.4)
	var n := maxi(1, int(round(maxf(w, d) / minf(w, d))))
	for i in n:
		if w >= d:
			HallBuilder.groin_vault(b, x0 + w * i / n, z0, x0 + w * (i + 1) / n, z0 + d, spring, top)
		else:
			HallBuilder.groin_vault(b, x0, z0 + d * i / n, x0 + w, z0 + d * (i + 1) / n, spring, top)


## Koperen leuning op beugels langs de muur (tegen de tegels), evenwijdig aan de neuslijn.
func _wall_rail(ua: float, ya: float, ub: float, yb: float, v: float, s: float) -> void:
	_slope("messing", null, ua, ya, ub, yb, v - 0.025, v + 0.025, RAIL_H - 0.05, RAIL_H)
	var lo := minf(ua, ub)
	var hi := maxf(ua, ub)
	var n := maxi(2, int((hi - lo) / 1.2) + 1)
	for i in n:
		var u := lerpf(lo + 0.15, hi - 0.15, float(i) / float(n - 1))
		var line := lerpf(ya, yb, (u - ua) / (ub - ua))
		_lb("messing", null, u - 0.012, u + 0.012, minf(v, v + s * 0.08), maxf(v, v + s * 0.08), line + RAIL_H - 0.08, line + RAIL_H - 0.05)


# ---------------------------------------------------------------- wenteltrap

func _spiral(st: Dictionary, rise: float, body: StaticBody3D, mids: Array = []) -> void:
	var rc: Array = st.get("rect")
	var cx := float(rc[0]) + float(rc[2]) * 0.5
	var cz := float(rc[1]) + float(rc[3]) * 0.5
	var half_x := float(rc[2]) * 0.5
	var half_z := float(rc[3]) * 0.5
	var R := minf(half_x, half_z) - 0.18
	var Rw := R + 0.09                      # hart van de ronde muur (14 cm dik)
	var mat := String(st.get("material", "traptrede"))
	var dirs := {"north": -PI * 0.5, "south": PI * 0.5, "west": PI, "east": 0.0}
	var a_start := float(dirs.get(String(st.get("start", "south")), PI * 0.5))
	var a_end := float(dirs.get(String(st.get("end", st.get("start", "south"))), PI * 0.5))
	var n := maxi(4, int(ceil(rise / SPIRAL_RISE)))
	# loopt de trap langs een tussenverdieping, kies dan het aantal treden zo dat er precies
	# een tree op vloerhoogte van die verdieping uitkomt
	if not mids.is_empty():
		var best_n := n
		var best_err := 99.0
		for cand in range(n, n + 30):
			var rr := rise / cand
			var err := 0.0
			for m in mids:
				err += absf(float(m) / rr - round(float(m) / rr)) * rr
			if err < best_err - 0.001:
				best_err = err
				best_n = cand
			if err < 0.01:
				break
		n = best_n
	var r := rise / n
	# draaien met de klok mee, ongeveer 16 treden per rondgang, en precies uitkomen bij "end"
	var base := fposmod(a_end - a_start, TAU)
	var turns := maxf(0.0, round((n * TAU / 16.0 - base) / TAU))
	var a_mid := float(dirs.get(String(st.get("mid_exit", st.get("end", "east"))), 0.0))
	if not mids.is_empty():
		# aantal rondgangen zo kiezen dat de uitgang op de tussenverdieping zo dicht mogelijk
		# bij de gevraagde kant ligt, met een redelijke traptreeverdraaiing
		var best_t := turns
		var best_e := 99.0
		for t in range(0, 8):
			var tot := base + t * TAU
			if tot < PI:
				continue
			var d_try := tot / n
			if d_try < 0.2 or d_try > 0.5:
				continue
			var e_sum := 0.0
			for m in mids:
				var im := int(round(float(m) / r)) - 1
				e_sum += absf(wrapf(a_start + (im + 0.5) * d_try - a_mid, -PI, PI))
			if e_sum < best_e:
				best_e = e_sum
				best_t = t
		turns = best_t
	var total := base + turns * TAU
	if total < PI:
		total += TAU
	var da := total / n
	_spiral_info = [cx, cz, R, a_start, da, r, n]
	# doorgangen in de ronde muur op de tussenverdiepingen: [hoek, hoogte]
	var exits: Array = []
	for m in mids:
		var im := int(round(float(m) / r)) - 1
		exits.append([a_start + (im + 0.5) * da, float(m)])
	var inner := 0.17
	var center := Vector3(cx, 0, cz)

	# treden: dichte blokken die elkaar overlappen, zodat de onderkant een gesloten schroef is
	var step_w := 2.0 * R * sin(minf(da, 1.2) * 0.5) * 1.12
	for i in n:
		var ang := a_start + (i + 0.5) * da
		var mid := (inner + R) * 0.5
		var top := (i + 1) * r
		var hgt := r + 0.12
		var pos := Vector3(cx + cos(ang) * mid, top - hgt * 0.5, cz + sin(ang) * mid)
		b._box(mat, body, pos, Vector3(R - inner + 0.05, hgt, step_w), Basis(Vector3.UP, -ang))

	# achthoekige middenkolom
	for k in 2:
		b._box(_stone, body, Vector3(cx, (rise + 1.1) * 0.5, cz), Vector3(inner * 2.0, rise + 1.1, inner * 2.0), Basis(Vector3.UP, k * PI * 0.25))
	b._box(_stone, null, Vector3(cx, rise + 1.15, cz), Vector3(inner * 2.6, 0.1, inner * 2.6))

	# ronde muur tot het plafond, met een doorgang onderaan bij "start"
	var nseg := 32
	var seg_w := 2.0 * (Rw + 0.07) * sin(PI / nseg) * 1.08
	for k in nseg:
		var phi := (k + 0.5) * TAU / nseg
		# stukken muur, met gaten bij de opstap onderaan en bij de uitgangen onderweg
		var cuts: Array = []
		if absf(wrapf(phi - a_start, -PI, PI)) < deg_to_rad(46.0):
			cuts.append([0.0, 2.3])
		for ex in exits:
			if absf(wrapf(phi - float(ex[0]), -PI, PI)) < deg_to_rad(40.0):
				cuts.append([float(ex[1]) - 0.2, float(ex[1]) + 2.3])
		cuts.sort_custom(func(p, q): return p[0] < q[0])
		var spans: Array = []
		var cur := 0.0
		for c in cuts:
			if float(c[0]) > cur:
				spans.append([cur, float(c[0])])
			cur = maxf(cur, float(c[1]))
		if cur < rise:
			spans.append([cur, rise])
		for sp in spans:
			var y0: float = sp[0]
			var y1: float = sp[1]
			if y1 - y0 < 0.05:
				continue
			var p := Vector3(cx + cos(phi) * Rw, (y0 + y1) * 0.5, cz + sin(phi) * Rw)
			b._box("trap_muur_rond", body, p, Vector3(0.14, y1 - y0, seg_w), Basis(Vector3.UP, -phi))

	# houten leuning op beugels langs de muur, en een touwleuning rond de kolom
	for i in n:
		var t0 := a_start + i * da
		var t1 := a_start + (i + 1) * da
		var y0 := (i + 1) * r + RAIL_H - 0.04
		var y1 := (i + 2) * r + RAIL_H - 0.04
		if i == n - 1:
			y1 = y0
		var pa := Vector3(cx + cos(t0) * (R - 0.04), y0, cz + sin(t0) * (R - 0.04))
		var pb := Vector3(cx + cos(t1) * (R - 0.04), y1, cz + sin(t1) * (R - 0.04))
		var at_exit := false
		for ex in exits:
			if absf(wrapf(t0 - float(ex[0]), -PI, PI)) < deg_to_rad(40.0) and absf(y0 - RAIL_H - float(ex[1])) < 1.0:
				at_exit = true
		# boven de ronde muur uit (de laatste treden) hangt de muurleuning nergens aan: weglaten
		var above_wall := y0 > rise - 0.05
		if (absf(wrapf(t0 - a_start, -PI, PI)) > deg_to_rad(46.0) or y0 > 2.3) and not at_exit and not above_wall:
			_beam(_wood, pa, pb, 0.055)
			if i % 3 == 0:
				var wall := Vector3(cx + cos(t0) * (Rw - 0.07), y0 - 0.06, cz + sin(t0) * (Rw - 0.07))
				_beam("radiator", pa + Vector3.DOWN * 0.06, wall, 0.025)
		var qa := Vector3(cx + cos(t0) * (inner + 0.1), y0 - 0.05, cz + sin(t0) * (inner + 0.1))
		var qb := Vector3(cx + cos(t1) * (inner + 0.1), y1 - 0.05, cz + sin(t1) * (inner + 0.1))
		_beam(_wood, qa, qb, 0.035)

	# bovenaan: balustrade rond het gat, behalve waar je uitstapt
	var y := rise
	for k in nseg:
		var phi0 := k * TAU / nseg
		var phi1 := (k + 1) * TAU / nseg
		var phi := (phi0 + phi1) * 0.5
		var rel := wrapf(phi - a_end, -PI, PI)
		if rel > -deg_to_rad(62.0) and rel < deg_to_rad(4.0):
			continue
		var pa := Vector3(cx + cos(phi0) * Rw, y, cz + sin(phi0) * Rw)
		var pb := Vector3(cx + cos(phi1) * Rw, y, cz + sin(phi1) * Rw)
		_beam(_stone, pa + Vector3.UP * 0.07, pb + Vector3.UP * 0.07, 0.16, 0.14)
		_beam(_stone, pa + Vector3.UP * (RAIL_H + 0.02), pb + Vector3.UP * (RAIL_H + 0.02), 0.18, 0.09)
		_beam(_wood, pa + Vector3.UP * (RAIL_H + 0.09), pb + Vector3.UP * (RAIL_H + 0.09), 0.09, 0.05)
		var pm := (pa + pb) * 0.5
		b._box(_stone, null, pm + Vector3.UP * (RAIL_H * 0.5 + 0.07), Vector3(0.07, RAIL_H - 0.12, 0.07), Basis(Vector3.UP, -phi))
		_col(body, pm + Vector3.UP * (RAIL_H * 0.5 + 0.05), Vector3(0.14, RAIL_H + 0.1, pa.distance_to(pb) + 0.05), Basis(Vector3.UP, -phi))
	# en een dwarse balustrade voorbij de bovenste tree, zodat je niet een rondgang omlaag valt
	var dir := Vector3(cos(a_end + 0.05), 0, sin(a_end + 0.05))
	_xf = Transform3D(Basis(dir, Vector3.UP, dir.cross(Vector3.UP)), center)
	_rail_line(Vector2(inner + 0.02, 0.0), Vector2(Rw, 0.0), y, body, false)

	# vloerstukken in de hoeken tussen de ronde muur en de rand van het (vierkante) trapgat,
	# met een kraag op de muur zodat er geen kiertjes overblijven
	var floor_mat := _room_floor(String(st.get("to", "")), center, mat)
	var collar_len := 2.0 * (Rw + 0.27) * sin(PI / nseg) * 1.06
	var strip := 0.08
	var nx := int(ceil(half_x * 2.0 / strip))
	var outer := Rw + 0.07
	# bovenaan en op elke tussenverdieping waar de trap langs komt
	var floor_ys: Array = [rise]
	floor_ys.append_array(mids)
	for fy in floor_ys:
		var yy := float(fy)
		for k in nseg:
			var phi := (k + 0.5) * TAU / nseg
			var p := Vector3(cx + cos(phi) * (Rw + 0.095), yy - 0.1, cz + sin(phi) * (Rw + 0.095))
			b._box(floor_mat, body, p, Vector3(0.35, 0.2, collar_len), Basis(Vector3.UP, -phi))
		# strookjes; elk begint buiten de cirkel, zodat er niets boven de treden uitsteekt
		for i in nx:
			var xa := -half_x + i * strip
			var xb := minf(half_x, xa + strip)
			var m := minf(absf(xa), absf(xb))
			if xa < 0.0 and xb > 0.0:
				m = 0.0
			var h := 0.0
			if m < outer:
				h = sqrt(outer * outer - m * m)
			if half_z - h < 0.02:
				continue
			for sgn: float in [-1.0, 1.0]:
				var cz_mid := (h + half_z) * 0.5 * sgn
				b._box(floor_mat, body, Vector3(cx + (xa + xb) * 0.5, yy - 0.1, cz + cz_mid), Vector3(xb - xa, 0.2, half_z - h))


## Vloermateriaal van de ruimte waar dit punt op een verdieping in ligt.
func _room_floor(level_id: String, p: Vector3, fallback: String) -> String:
	var level := b.level_by_id(level_id)
	for rm in level.get("rooms", []):
		if _in_rect(rm.get("rect", [0, 0, 0, 0]), p):
			return String(rm.get("floor", fallback))
	return fallback


## Balk van punt a naar punt b (wereld, binnen de trap-node).
func _beam(mat: String, pa: Vector3, pb: Vector3, thick: float, tall := -1.0) -> void:
	var dir := pb - pa
	var length := dir.length()
	if length < 0.01:
		return
	var x := dir / length
	var up := Vector3.UP - x * x.dot(Vector3.UP)
	if up.length() < 0.01:
		up = Vector3.RIGHT
	up = up.normalized()
	var z := x.cross(up)
	b._box(mat, null, (pa + pb) * 0.5, Vector3(length + thick * 0.5, tall if tall > 0.0 else thick, thick), Basis(x, up, z))
