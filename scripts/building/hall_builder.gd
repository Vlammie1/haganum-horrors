class_name HallBuilder
extends RefCounted
## De hal zoals op de foto's: ronde zandstenen zuilen op hoge grijze hardstenen sokkels met
## rondbogen ertussen, de beelden tussen de zuilen, een wit balkenplafond met consoles, lange
## houten banken voor de radiatoren onder de ramen, en rond de hoofdingang een wit houten
## tochtportaal met paneelwerk, glas in roeden en een kroonlijst, met aan de halkant een
## tweede groene deur: je loopt door het portaal naar de voordeur.
## In de gang achter de bogen naar de grote trap liggen kruisgewelven van gele baksteen.
##
## Alles gaat via b._box en b._mesh_part, dus per materiaal één mesh voor de hele hal.

var b: BuildingBuilder
static var _cyl := {}


func _init(builder: BuildingBuilder) -> void:
	b = builder


func build(room: Dictionary, level: Dictionary, lvl: Node3D) -> void:
	var rc: Array = room.get("rect")
	var x0 := float(rc[0])
	var z0 := float(rc[1])
	var w := float(rc[2])
	var d := float(rc[3])
	var h := float(room.get("height", level.get("height", 4.4)))
	var elev := float(level.get("elevation", 0.0))
	var node := Node3D.new()
	node.name = "%s_details" % room.get("id", "hal")
	lvl.add_child(node)
	var body := StaticBody3D.new()
	node.add_child(body)
	b._parts = {}

	_arcade(level, x0, z0, w, d, h, body)
	_beams(x0, z0, w, d, h)
	var keep_free: Array = []
	var portals: Array = []
	# tochtportaal alleen om een uitgang in de muur van deze hal (niet om een nooddeur elders)
	for door in level.get("doors", []):
		if not bool(door.get("exit", false)):
			continue
		var at: Array = door.get("at", [0, 0])
		var dx := float(at[0])
		var dz := float(at[1])
		var on_edge := false
		if String(door.get("axis", "x")) == "x":
			on_edge = (absf(dz - z0) < 0.3 or absf(dz - z0 - d) < 0.3) and dx > x0 and dx < x0 + w
		else:
			on_edge = (absf(dx - x0) < 0.3 or absf(dx - x0 - w) < 0.3) and dz > z0 and dz < z0 + d
		if on_edge:
			_portal(door, level, lvl, x0, z0, w, d, body)
			keep_free.append(Vector2(dx, dz))
			portals.append(door)
	_benches(level, x0, z0, w, d, keep_free, body)
	b._commit_parts(node, elev)
	# de deur in het portaal pas na het samenvoegen (b._build_door gebruikt geen onderdelen)
	for door in portals:
		_portal_door(door, level, lvl, x0, z0, w, d)
	_vaults_beside(room, level, lvl, x0, z0, w, d)


static func _cylinder(top: float, bottom: float, height: float, segs := 16) -> CylinderMesh:
	var key := "%.3f/%.3f/%.3f/%d" % [top, bottom, height, segs]
	if not _cyl.has(key):
		var c := CylinderMesh.new()
		c.top_radius = top
		c.bottom_radius = bottom
		c.height = height
		c.radial_segments = segs
		c.rings = 1
		_cyl[key] = c
	return _cyl[key]


func _round(mat: String, base: Vector3, r_bottom: float, r_top: float, height: float) -> void:
	b._mesh_part(mat, _cylinder(r_top, r_bottom, height), Transform3D(Basis(), base + Vector3.UP * height * 0.5))


## Zuilen langs de lijn van de beelden (of 2 m van de langste muur met ramen), bogen ertussen.
## Aan de uiteinden springt de boog uit een stenen console op de muur.
func _arcade(level: Dictionary, x0: float, z0: float, w: float, d: float, h: float, body: StaticBody3D) -> void:
	var along_z := d >= w
	var statues: Array = []
	for m in level.get("markers", []):
		if String(m.get("type", "")) != "beeld":
			continue
		var at: Array = m.get("at")
		var p := Vector2(float(at[0]), float(at[1]))
		if p.x > x0 and p.x < x0 + w and p.y > z0 and p.y < z0 + d:
			statues.append(p)
	var line := (x0 + 2.0) if along_z else (z0 + 2.0)
	if statues.size() >= 2:
		# de lijn waar de meeste beelden op staan
		var best := 0
		for p: Vector2 in statues:
			var c := 0
			var v := p.x if along_z else p.y
			for q: Vector2 in statues:
				if absf((q.x if along_z else q.y) - v) < 0.6:
					c += 1
			if c > best:
				best = c
				line = v
	var a0 := (z0 if along_z else x0) + b.wall_t
	var a1 := (z0 + d if along_z else x0 + w) - b.wall_t
	var along: Array = []
	for p: Vector2 in statues:
		if absf((p.x if along_z else p.y) - line) < 0.6:
			along.append(p.y if along_z else p.x)
	along.sort()
	var cols: Array = []
	if along.size() >= 2:
		for i in along.size() - 1:
			cols.append((along[i] + along[i + 1]) * 0.5)
	else:
		var n := maxi(2, int((a1 - a0) / 2.4))
		for i in range(1, n):
			cols.append(lerpf(a0, a1, float(i) / n))
	var at := func(c: float, y: float) -> Vector3:
		return Vector3(line, y, c) if along_z else Vector3(c, y, line)
	var sz := func(sl: float, sy: float, sa: float) -> Vector3:
		# sl dwars op de zuilenrij, sa langs de rij
		return Vector3(sl, sy, sa) if along_z else Vector3(sa, sy, sl)
	var ped_h := 1.12
	var shaft_h := 1.62
	var foot := ped_h + 0.08
	var cap_y := foot + 0.18 + shaft_h - 0.18
	for c: float in cols:
		var p: Vector3 = at.call(c, 0.0)
		# hoge grijze sokkel van hardsteen: voet, blok, kraallijst en dekplaat
		b._box("hardsteen_grijs", body, p + Vector3.UP * 0.1, Vector3(0.74, 0.2, 0.74))
		b._box("hardsteen_grijs", body, p + Vector3.UP * (ped_h * 0.5 + 0.1), Vector3(0.64, ped_h - 0.2, 0.64))
		b._box("hardsteen_grijs", null, p + Vector3.UP * (ped_h - 0.05), Vector3(0.7, 0.06, 0.7))
		b._box("hardsteen_grijs", null, p + Vector3.UP * (ped_h + 0.03), Vector3(0.74, 0.1, 0.74))
		# zandstenen zuil: voet met ringen, schacht licht taps, kraag, kapiteel en dekplaat
		b._box("zuil_zandsteen", null, p + Vector3.UP * (foot + 0.03), Vector3(0.56, 0.06, 0.56))
		_round("zuil_zandsteen", p + Vector3.UP * (foot + 0.06), 0.26, 0.25, 0.07)
		_round("zuil_zandsteen", p + Vector3.UP * (foot + 0.13), 0.23, 0.22, 0.05)
		_round("zuil_zandsteen", p + Vector3.UP * (foot + 0.18), 0.2, 0.172, shaft_h - 0.18)
		_round("zuil_zandsteen", p + Vector3.UP * (cap_y), 0.19, 0.19, 0.05)
		_round("zuil_zandsteen", p + Vector3.UP * (cap_y + 0.05), 0.19, 0.28, 0.14)
		b._box("zuil_zandsteen", null, p + Vector3.UP * (cap_y + 0.24), Vector3(0.6, 0.1, 0.6))
		b._box("zuil_zandsteen", null, p + Vector3.UP * (cap_y + 0.32), Vector3(0.54, 0.06, 0.54))
		# de schacht botst als één doos (de ronde mesh heeft geen botsvorm)
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = Vector3(0.36, shaft_h, 0.36)
		cs.shape = shape
		cs.position = at.call(c, foot + shaft_h * 0.5)
		body.add_child(cs)
	# bogen: muurwerk van de aanzet tot het plafond, met een witte lijst langs de boog
	var spring := cap_y + 0.35
	var thick := 0.42
	var supports: Array = [a0]
	supports.append_array(cols)
	supports.append(a1)
	for i in supports.size() - 1:
		var c0: float = supports[i]
		var c1: float = supports[i + 1]
		var s0 := c0 + (0.0 if i == 0 else 0.26)
		var s1 := c1 - (0.0 if i == supports.size() - 2 else 0.26)
		var rise := minf((s1 - s0) * 0.5, h - 0.3 - spring)
		b._arch_fill("hal_muur", not along_z, line, thick, s0, s1, spring, rise, h)
		for sgn: float in [-1.0, 1.0]:
			b._arch_ring("hal_balk", not along_z, (s0 + s1) * 0.5, line + sgn * (thick * 0.5 + 0.012), (s1 - s0) * 0.5 + 0.03, spring, rise + 0.03, 0.12, 0.03, 18)
	for c: float in cols:
		b._box("hal_muur", null, at.call(c, (spring + h) * 0.5), sz.call(thick, h - spring, 0.54))
	# consoles op de muur aan de uiteinden (daar springt de boog uit)
	for k in 2:
		var c: float = a0 if k == 0 else a1
		var dir := 1.0 if k == 0 else -1.0
		b._box("zuil_zandsteen", null, at.call(c + dir * 0.14, spring - 0.12), sz.call(thick + 0.06, 0.24, 0.28))
		b._box("zuil_zandsteen", null, at.call(c + dir * 0.09, spring - 0.32), sz.call(thick - 0.04, 0.18, 0.18))
		b._box("zuil_zandsteen", null, at.call(c + dir * 0.05, spring - 0.46), sz.call(thick - 0.12, 0.1, 0.1))


## Balken dwars over de hal met stenen consoles bij de muren.
func _beams(x0: float, z0: float, w: float, d: float, h: float) -> void:
	var along_z := d >= w
	var length := d if along_z else w
	var span := w if along_z else d
	var n := int(length / 2.2)
	for i in n:
		var a := (z0 if along_z else x0) + (i + 0.5) * length / n
		var mid := Vector3(x0 + w * 0.5, h - 0.2, a) if along_z else Vector3(a, h - 0.2, z0 + d * 0.5)
		var size := Vector3(span - 0.5, 0.36, 0.26) if along_z else Vector3(0.26, 0.36, span - 0.5)
		b._box("hal_balk", null, mid, size)
		# lijst onder de balk
		var size2 := Vector3(span - 0.5, 0.04, 0.32) if along_z else Vector3(0.32, 0.04, span - 0.5)
		b._box("hal_balk", null, mid + Vector3.DOWN * 0.2, size2)
		for sgn: float in [-1.0, 1.0]:
			var off := (span * 0.5 - 0.3) * sgn
			var cpos := mid + (Vector3(off, -0.3, 0) if along_z else Vector3(0, -0.3, off))
			var out := Vector3(sgn, 0, 0) if along_z else Vector3(0, 0, sgn)
			b._box("zuil_zandsteen", null, cpos, Vector3(0.3, 0.3, 0.32))
			b._box("zuil_zandsteen", null, cpos + Vector3.DOWN * 0.22 + out * 0.05, Vector3(0.2, 0.16, 0.26) if along_z else Vector3(0.26, 0.16, 0.2))
			b._box("zuil_zandsteen", null, cpos + Vector3.DOWN * 0.36 + out * 0.09, Vector3(0.12, 0.12, 0.2) if along_z else Vector3(0.2, 0.12, 0.12))


## Lange houten banken op een zwart stalen frame voor de radiatoren onder de ramen.
func _benches(level: Dictionary, x0: float, z0: float, w: float, d: float, keep_free: Array, body: StaticBody3D) -> void:
	for wdef in level.get("windows", []):
		var at: Array = wdef.get("at", [0, 0])
		var axis := String(wdef.get("axis", "x"))
		var count := int(wdef.get("count", 1))
		for i in count:
			var x := float(at[0]) + (float(wdef.get("step", 2.5)) * i if axis == "x" else 0.0)
			var z := float(at[1]) + (float(wdef.get("step", 2.5)) * i if axis == "z" else 0.0)
			var inward := Vector3.ZERO
			if axis == "z" and z > z0 and z < z0 + d:
				if absf(x - x0) < 0.3:
					inward = Vector3(1, 0, 0)
				elif absf(x - x0 - w) < 0.3:
					inward = Vector3(-1, 0, 0)
			elif axis == "x" and x > x0 and x < x0 + w:
				if absf(z - z0) < 0.3:
					inward = Vector3(0, 0, 1)
				elif absf(z - z0 - d) < 0.3:
					inward = Vector3(0, 0, -1)
			if inward == Vector3.ZERO:
				continue
			var along := Vector3(absf(inward.z), 0, absf(inward.x))
			var c := Vector3(x, 0, z) + inward * (b.wall_t + 0.5)
			var blocked := false
			for k: Vector2 in keep_free:
				if Vector2(c.x, c.z).distance_to(k) < 2.4:
					blocked = true
			# geen bank waar een beeld staat
			for m in level.get("markers", []):
				if String(m.get("type", "")) == "beeld":
					var mp: Array = m.get("at")
					if Vector2(c.x, c.z).distance_to(Vector2(float(mp[0]), float(mp[1]))) < 1.3:
						blocked = true
			# niet voor een deur of doorgang
			for dr in level.get("doors", []):
				var dp: Array = dr.get("at")
				if Vector2(c.x, c.z).distance_to(Vector2(float(dp[0]), float(dp[1]))) < 1.1 + float(dr.get("width", 1.0)) * 0.5:
					blocked = true
			if blocked:
				continue
			_bench(c, along, inward, 2.0, body)


func _bench(c: Vector3, along: Vector3, inward: Vector3, length: float, body: StaticBody3D) -> void:
	var across := Vector3(absf(inward.x), 0, absf(inward.z))
	var dims := func(l: float, hh: float, dd: float) -> Vector3:
		return along * l + Vector3.UP * hh + across * dd
	b._box("bank_hout", body, c + Vector3.UP * 0.45, dims.call(length, 0.05, 0.4))
	# rugleuning: plank iets naar achteren gekanteld
	var tilt := Basis(inward.cross(Vector3.UP).normalized(), -0.18)
	b._box("bank_hout", null, c - inward * 0.21 + Vector3.UP * 0.8, dims.call(length, 0.2, 0.035), tilt)
	for e: float in [-1.0, 1.0]:
		var ft := c + along * e * (length * 0.5 - 0.15)
		b._box("spot_zwart", null, ft + Vector3.UP * 0.21, dims.call(0.04, 0.42, 0.04))
		b._box("spot_zwart", null, ft - inward * 0.19 + Vector3.UP * 0.5, dims.call(0.04, 1.0, 0.04))
		b._box("spot_zwart", null, ft + Vector3.UP * 0.06, dims.call(0.04, 0.04, 0.42))
		b._box("spot_zwart", null, ft + Vector3.UP * 0.41, dims.call(0.04, 0.04, 0.42))
	b._box("spot_zwart", null, c + Vector3.UP * 0.15, dims.call(length - 0.3, 0.03, 0.03))


## Assen van het portaal: base (midden van de deur op de muur aan de halkant), inward, side.
func _portal_frame(door: Dictionary, x0: float, z0: float, w: float, d: float) -> Array:
	var at: Array = door.get("at")
	var p := Vector3(float(at[0]), 0, float(at[1]))
	var inward := Vector3.ZERO
	if String(door.get("axis", "x")) == "z":
		inward = Vector3(1, 0, 0) if p.x < x0 + w * 0.5 else Vector3(-1, 0, 0)
	else:
		inward = Vector3(0, 0, 1) if p.z < z0 + d * 0.5 else Vector3(0, 0, -1)
	var side := Vector3(absf(inward.z), 0, absf(inward.x))
	return [p + inward * b.wall_t, inward, side]


const PORTAL_DEPTH := 1.95
const PORTAL_CHAMFER := 0.27
const PORTAL_H := 3.0
const PORTAL_DOOR_W := 1.1


## Wit houten tochtportaal om de hoofdingang: zijwanden haaks op de muur, schuine hoeken en
## een voorkant met een groene deur. Onder paneelwerk, boven glas in roeden, bovenop een kroonlijst.
## De deur in de voorkant is een echte deur (open met E); de voordeur zelf blijft de uitgang.
func _portal(door: Dictionary, level: Dictionary, lvl: Node3D, x0: float, z0: float, w: float, d: float, body: StaticBody3D) -> void:
	var fr := _portal_frame(door, x0, z0, w, d)
	var base: Vector3 = fr[0]
	var inward: Vector3 = fr[1]
	var side: Vector3 = fr[2]
	var dw := float(door.get("width", 1.4))
	var half := maxf(dw * 0.5 + 0.3, 1.15)   # halve breedte tegen de muur (op de foto staat het portaal tegen de ramen)
	var depth := PORTAL_DEPTH
	var front_half := half - PORTAL_CHAMFER
	var hh := PORTAL_H
	var pt := func(u: float, v: float) -> Vector3:
		return base + inward * u + side * v
	var door_w := PORTAL_DOOR_W
	# omtrek: muur, zijkant, schuine hoek, voorkant (met deur), schuine hoek, zijkant, muur
	var corners := [pt.call(0.0, -half), pt.call(depth - PORTAL_CHAMFER, -half), pt.call(depth, -front_half), pt.call(depth, front_half), pt.call(depth - PORTAL_CHAMFER, half), pt.call(0.0, half)]
	for i in corners.size() - 1:
		var a: Vector3 = corners[i]
		var c: Vector3 = corners[i + 1]
		if i == 2:
			# voorkant: twee smalle stukken naast de deur en een bovenlicht boven de deur
			var mid := (a + c) * 0.5
			var dir := (c - a).normalized()
			_portal_face(a, mid - dir * (door_w * 0.5 + 0.04), hh, body, false)
			_portal_face(mid + dir * (door_w * 0.5 + 0.04), c, hh, body, false)
			_portal_transom(mid - dir * (door_w * 0.5 + 0.04), mid + dir * (door_w * 0.5 + 0.04), 2.26, hh - 0.12)
		else:
			_portal_face(a, c, hh, body, true)
	# kroonlijst rondom en een plat dak
	var center: Vector3 = pt.call(depth * 0.5, 0.0)
	for i in corners.size() - 1:
		var a: Vector3 = corners[i]
		var c: Vector3 = corners[i + 1]
		var dir := c - a
		var basis := Basis(Vector3.UP, atan2(-dir.z, dir.x))
		var outn := dir.normalized().cross(Vector3.UP)
		if outn.dot((a + c) * 0.5 - center) < 0.0:
			outn = -outn
		for k in 3:
			var o := 0.02 + 0.035 * k
			b._box("tochtportaal", null, (a + c) * 0.5 + outn * o * 0.5 + Vector3.UP * (hh + 0.03 + 0.05 * k), Vector3(dir.length() + o * 0.8, 0.05, 0.07 + o), basis)
	b._box("tochtportaal", null, center + Vector3.UP * (hh + 0.12), side * half * 2.0 + inward.abs() * depth + Vector3.UP * 0.05)
	# deurmatten buiten en in het portaal, de buitenste met de naam van de school
	b._box("deurmat", null, pt.call(depth + 0.75, 0.0) + Vector3.UP * 0.008, side * 1.6 + inward.abs() * 0.9 + Vector3.UP * 0.016)
	b._box("deurmat", null, center + Vector3.UP * 0.008, side * (half * 2.0 - 0.2) + inward.abs() * (depth - 0.3) + Vector3.UP * 0.016)
	var lbl := Label3D.new()
	lbl.text = "gymnasium Haganum"
	lbl.font_size = 48
	lbl.pixel_size = 0.0035
	lbl.modulate = Color(0.72, 0.13, 0.13)
	lbl.shaded = true
	lbl.double_sided = false
	# plat op de mat, leesbaar als je vanuit de hal naar de deur loopt
	lbl.rotation = Vector3(-PI * 0.5, atan2(inward.x, inward.z), 0)
	lbl.position = pt.call(depth + 0.75, 0.0) + Vector3.UP * 0.02
	lvl.add_child(lbl)


## De tweede deur: een echte deur in de voorkant van het portaal, aan de halkant.
func _portal_door(door: Dictionary, level: Dictionary, lvl: Node3D, x0: float, z0: float, w: float, d: float) -> void:
	var fr := _portal_frame(door, x0, z0, w, d)
	var c: Vector3 = (fr[0] as Vector3) + (fr[1] as Vector3) * PORTAL_DEPTH
	var def := {
		"id": "%s_portaal" % String(door.get("id", "voordeur")), "label": "Tochtportaal",
		"at": [c.x, c.z], "axis": String(door.get("axis", "x")), "width": PORTAL_DOOR_W, "height": 2.22,
		"material": "deur_groen", "style": "voordeur", "frame_depth": 0.1,
	}
	b._build_door(def, lvl, float(level.get("elevation", 0.0)))


## Een wand van het tochtportaal van a naar c: stijlen, onder paneelwerk, boven glas met roeden.
func _portal_face(a: Vector3, c: Vector3, hh: float, body: StaticBody3D, glass: bool) -> void:
	var dir := c - a
	var len := dir.length()
	if len < 0.04:
		return
	var basis := Basis(Vector3.UP, atan2(-dir.z, dir.x))
	var u := dir / len
	var nrm := u.cross(Vector3.UP)
	var at := func(s: float, y: float, n := 0.0) -> Vector3:
		return a + u * s + Vector3.UP * y + nrm * n
	var t := 0.07
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(len, hh, 0.08)
	cs.shape = shape
	cs.transform = Transform3D(basis, at.call(len * 0.5, hh * 0.5))
	body.add_child(cs)
	var low := 0.95 if glass else hh - 0.14
	b._box("tochtportaal", null, at.call(0.04, hh * 0.5), Vector3(0.08, hh, t), basis)
	b._box("tochtportaal", null, at.call(len - 0.04, hh * 0.5), Vector3(0.08, hh, t), basis)
	b._box("plint", null, at.call(len * 0.5, 0.05), Vector3(len, 0.1, t + 0.03), basis)
	# paneelwerk: een vlak met lijsten eromheen, aan beide kanten
	b._box("tochtportaal", null, at.call(len * 0.5, (0.1 + low) * 0.5), Vector3(len - 0.1, low - 0.1, 0.035), basis)
	var rows := 1 if glass else 3
	var pw := len - 0.3
	if pw > 0.12:
		for r in rows:
			var y0 := 0.22 + (low - 0.3) * r / rows
			var y1 := 0.22 + (low - 0.3) * (r + 1) / rows - 0.1
			for sgn: float in [-1.0, 1.0]:
				for e: float in [y0, y1]:
					b._box("tochtportaal", null, at.call(len * 0.5, e, sgn * 0.025), Vector3(pw + 0.04, 0.04, 0.025), basis)
				for e: float in [0.15, len - 0.15]:
					b._box("tochtportaal", null, at.call(e, (y0 + y1) * 0.5, sgn * 0.025), Vector3(0.04, y1 - y0, 0.025), basis)
	b._box("tochtportaal", null, at.call(len * 0.5, low + 0.03), Vector3(len, 0.07, t + 0.02), basis)
	if glass:
		var g0 := low + 0.06
		var g1 := hh - 0.12
		b._box("nachtglas", null, at.call(len * 0.5, (g0 + g1) * 0.5), Vector3(len - 0.1, g1 - g0, 0.012), basis)
		var cols := maxi(1, int(round((len - 0.1) / 0.36)))
		for i in range(1, cols):
			b._box("tochtportaal", null, at.call(0.05 + (len - 0.1) * i / cols, (g0 + g1) * 0.5), Vector3(0.035, g1 - g0, 0.04), basis)
		b._box("tochtportaal", null, at.call(len * 0.5, g0 + (g1 - g0) * 0.4), Vector3(len - 0.1, 0.035, 0.04), basis)
		b._box("tochtportaal", null, at.call(len * 0.5, g1 - 0.38), Vector3(len - 0.1, 0.06, 0.05), basis)
	b._box("tochtportaal", null, at.call(len * 0.5, hh - 0.06), Vector3(len, 0.12, t + 0.01), basis)


## Bovenlicht boven de deur in de voorkant van het portaal: glas met twee roeden.
func _portal_transom(a: Vector3, c: Vector3, y0: float, y1: float) -> void:
	var dir := c - a
	var len := dir.length()
	var basis := Basis(Vector3.UP, atan2(-dir.z, dir.x))
	var mid := (a + c) * 0.5
	b._box("tochtportaal", null, mid + Vector3.UP * (y0 + 0.04), Vector3(len + 0.06, 0.08, 0.1), basis)
	b._box("nachtglas", null, mid + Vector3.UP * (y0 + y1) * 0.5, Vector3(len, y1 - y0, 0.012), basis)
	for i in range(1, 3):
		b._box("tochtportaal", null, a + dir * (i / 3.0) + Vector3.UP * (y0 + y1) * 0.5, Vector3(0.035, y1 - y0, 0.04), basis)
	b._box("tochtportaal", null, mid + Vector3.UP * (y1 + 0.06), Vector3(len + 0.06, 0.12, 0.08), basis)


## Kruisgewelven van gele baksteen in de gang achter de hoge bogen van de hal (op weg naar de
## grote trap), één vak per boog.
func _vaults_beside(hall: Dictionary, level: Dictionary, lvl: Node3D, x0: float, z0: float, w: float, d: float) -> void:
	for r in level.get("rooms", []):
		if String(r.get("type", "")) != "corridor" or r == hall:
			continue
		var rc: Array = r.get("rect")
		var rx0 := float(rc[0])
		var rz0 := float(rc[1])
		var rw := float(rc[2])
		var rd := float(rc[3])
		var rh := float(r.get("height", level.get("height", 4.4)))
		var along_x := rw >= rd
		var line := 0.0
		if along_x and absf(rz0 - (z0 + d)) < 0.05:
			line = rz0
		elif along_x and absf(rz0 + rd - z0) < 0.05:
			line = z0
		elif not along_x and absf(rx0 - (x0 + w)) < 0.05:
			line = rx0
		elif not along_x and absf(rx0 + rw - x0) < 0.05:
			line = x0
		else:
			continue
		# hoge bogen tussen hal en gang
		var arches: Array = []
		for dr in level.get("doors", []):
			if not bool(dr.get("opening", false)) or float(dr.get("height", 0.0)) < 2.8:
				continue
			if (String(dr.get("axis", "x")) == "x") != along_x:
				continue
			var at: Array = dr.get("at")
			if absf((float(at[1]) if along_x else float(at[0])) - line) > 0.3:
				continue
			arches.append(float(at[0]) if along_x else float(at[1]))
		if arches.size() < 2:
			continue
		arches.sort()
		var lo := maxf(rx0 if along_x else rz0, x0 if along_x else z0)
		var hi := minf(rx0 + rw if along_x else rz0 + rd, x0 + w if along_x else z0 + d)
		var bounds: Array = [lo + b.wall_t]
		for i in arches.size() - 1:
			bounds.append((arches[i] + arches[i + 1]) * 0.5)
		bounds.append(hi - b.wall_t)
		var node := Node3D.new()
		node.name = "%s_gewelven" % r.get("id", "gang")
		lvl.add_child(node)
		b._parts = {}
		var c0 := (rz0 if along_x else rx0) + b.wall_t
		var c1 := (rz0 + rd if along_x else rx0 + rw) - b.wall_t
		var spring := rh - 1.3
		for i in bounds.size() - 1:
			var s0: float = bounds[i]
			var s1: float = bounds[i + 1]
			if along_x:
				groin_vault(b, s0, c0, s1, c1, spring, rh - 0.02)
			else:
				groin_vault(b, c0, s0, c1, s1, spring, rh - 0.02)
			if i > 0:
				_rib(along_x, s0, c0, c1, spring, rh - 0.02)
		b._commit_parts(node, float(level.get("elevation", 0.0)))


## Kruisgewelf over de rechthoek [ax0, ax1] x [az0, az1]: de onderkant van twee tongewelven die
## elkaar kruisen (de hoogste van de twee), met stenen ribben langs de graten. Ook voor de grote trap.
static func groin_vault(bb: BuildingBuilder, ax0: float, az0: float, ax1: float, az1: float, spring: float, top: float, mat := "gewelf") -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var n := 14
	var cx := (ax0 + ax1) * 0.5
	var cz := (az0 + az1) * 0.5
	var hx := (ax1 - ax0) * 0.5
	var hz := (az1 - az0) * 0.5
	var rise := top - spring
	var pos := func(u: float, v: float) -> Vector3:
		return Vector3(cx + u * hx, spring + rise * maxf(sqrt(maxf(0.0, 1.0 - u * u)), sqrt(maxf(0.0, 1.0 - v * v))), cz + v * hz)
	for i in n:
		for j in n:
			var u0 := -1.0 + 2.0 * i / n
			var u1 := -1.0 + 2.0 * (i + 1) / n
			var v0 := -1.0 + 2.0 * j / n
			var v1 := -1.0 + 2.0 * (j + 1) / n
			var q: Array = [pos.call(u0, v0), pos.call(u1, v0), pos.call(u1, v1), pos.call(u0, v1)]
			for tri: Array in [[0, 1, 2], [0, 2, 3]]:
				var p0: Vector3 = q[tri[0]]
				var p1: Vector3 = q[tri[1]]
				var p2: Vector3 = q[tri[2]]
				var nrm := (p1 - p0).cross(p2 - p0)
				if nrm.length() < 0.000001:
					continue
				nrm = nrm.normalized()
				if nrm.y > 0.0:
					nrm = -nrm
				# zichtkant is de onderkant: met de klok mee gezien van onderen
				var order: Array = [p0, p1, p2] if (p2 - p0).cross(p1 - p0).dot(nrm) > 0.0 else [p0, p2, p1]
				for v: Vector3 in order:
					st.set_normal(nrm)
					st.set_uv(Vector2.ZERO)
					st.add_vertex(v)
	# geïndexeerd, anders laat append_from de driehoeken weg (de blokken ernaast zijn geïndexeerd)
	st.index()
	bb._mesh_part(mat, st.commit(), Transform3D.IDENTITY)
	# ribben langs de twee graten
	for sgn: float in [-1.0, 1.0]:
		var prev: Vector3 = pos.call(-1.0, -sgn)
		for k in range(1, 13):
			var t := -1.0 + 2.0 * k / 12.0
			var cur: Vector3 = pos.call(t, t * sgn)
			var dvec: Vector3 = cur - prev
			var basis := Basis.looking_at(dvec.normalized(), Vector3.UP) if absf(dvec.normalized().y) < 0.99 else Basis()
			bb._box("zuil_zandsteen", null, (prev + cur) * 0.5 + Vector3.DOWN * 0.04, Vector3(0.12, 0.1, dvec.length() + 0.02), basis)
			prev = cur


## Gordelboog dwars over de gang op lengtecoördinaat s, tussen c0 en c1 (de gangbreedte).
func _rib(along_x: bool, s: float, c0: float, c1: float, spring: float, top: float) -> void:
	b._arch_ring("zuil_zandsteen", not along_x, (c0 + c1) * 0.5, s, (c1 - c0) * 0.5, spring, top - spring, 0.16, 0.22, 16)
	for c: float in [c0, c1]:
		var p := Vector3(s, spring - 0.15, c) if along_x else Vector3(c, spring - 0.15, s)
		b._box("zuil_zandsteen", null, p, Vector3(0.26, 0.3, 0.3))
		b._box("zuil_zandsteen", null, p + Vector3.DOWN * 0.24, Vector3(0.18, 0.18, 0.22))
