class_name HallBuilder
extends RefCounted
## De hal zoals op de foto's: een zuilengang met Toscaanse zuilen op hoge stenen sokkels en
## ronde bogen, de beelden tussen de zuilen, een balkenplafond met consoles, en een wit
## houten tochtportaal met glas rond de hoofdingang.

var b: BuildingBuilder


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

	_arcade(room, level, x0, z0, w, d, h, body)
	_beams(x0, z0, w, d, h)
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
			_portal(door, x0, z0, w, d, body)
	b._commit_parts(node, elev)


## Zuilen langs de lijn van de beelden (of 2 m van de langste muur met ramen), bogen ertussen.
func _arcade(room: Dictionary, level: Dictionary, x0: float, z0: float, w: float, d: float, h: float, body: StaticBody3D) -> void:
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
		var acc := 0.0
		for p: Vector2 in statues:
			acc += p.x if along_z else p.y
		line = acc / statues.size()
	# zuilposities: midden tussen de beelden, anders om de 2,4 m
	var pos: Array = []
	var a0 := (z0 if along_z else x0) + 0.6
	var a1 := (z0 + d if along_z else x0 + w) - 0.6
	var along: Array = []
	for p: Vector2 in statues:
		if absf((p.x if along_z else p.y) - line) < 0.6:
			along.append(p.y if along_z else p.x)
	along.sort()
	if along.size() >= 2:
		pos.append(a0)
		for i in along.size() - 1:
			pos.append((along[i] + along[i + 1]) * 0.5)
		pos.append(a1)
	else:
		var n := maxi(2, int((a1 - a0) / 2.4) + 1)
		for i in n:
			pos.append(lerpf(a0, a1, float(i) / (n - 1)))
	var plinth_h := 1.15
	var shaft_h := 1.75
	var cap_y := plinth_h + shaft_h
	for c: float in pos:
		var p := Vector3(line, 0, c) if along_z else Vector3(c, 0, line)
		b._box("sokkel_steen", body, p + Vector3.UP * plinth_h * 0.5, Vector3(0.62, plinth_h, 0.62))
		b._box("hardsteen", null, p + Vector3.UP * (plinth_h + 0.04), Vector3(0.66, 0.08, 0.66))
		_column(p + Vector3.UP * (plinth_h + 0.08), shaft_h - 0.08, 0.19)
		b._box("zandsteen", null, p + Vector3.UP * (cap_y + 0.06), Vector3(0.5, 0.12, 0.5))
		b._box("zandsteen", null, p + Vector3.UP * (cap_y + 0.17), Vector3(0.6, 0.1, 0.6))
	# bogen met muurwerk erboven tot aan het plafond
	var spring := cap_y + 0.22
	for i in pos.size() - 1:
		var c0: float = pos[i]
		var c1: float = pos[i + 1]
		var span := c1 - c0
		var r := span * 0.5 - 0.22
		var top := minf(spring + r, h - 0.35)
		var strips := 32
		for k in strips:
			var u0 := c0 + 0.22 + (span - 0.44) * k / strips
			var u1 := c0 + 0.22 + (span - 0.44) * (k + 1) / strips
			var um := (u0 + u1) * 0.5 - (c0 + c1) * 0.5
			var arch_y := spring + sqrt(maxf(0.0, r * r - um * um)) * (top - spring) / maxf(r, 0.01)
			var y0 := arch_y
			var y1 := h
			var mid := (u0 + u1) * 0.5
			var p := Vector3(line, (y0 + y1) * 0.5, mid) if along_z else Vector3(mid, (y0 + y1) * 0.5, line)
			var size := Vector3(0.42, y1 - y0, u1 - u0 + 0.01) if along_z else Vector3(u1 - u0 + 0.01, y1 - y0, 0.42)
			b._box("hal_muur", null, p, size)
		# boven de zuil zelf
		var pc := Vector3(line, (spring + h) * 0.5, c0) if along_z else Vector3(c0, (spring + h) * 0.5, line)
		var sc := Vector3(0.44, h - spring, 0.46) if along_z else Vector3(0.46, h - spring, 0.44)
		b._box("hal_muur", null, pc, sc)
	if pos.size() > 0:
		var last: float = pos[pos.size() - 1]
		var pl := Vector3(line, (spring + h) * 0.5, last) if along_z else Vector3(last, (spring + h) * 0.5, line)
		b._box("hal_muur", null, pl, Vector3(0.44, h - spring, 0.46) if along_z else Vector3(0.46, h - spring, 0.44))


## Zuilschacht als achthoek van smalle blokken, licht taps.
func _column(base: Vector3, height: float, radius: float) -> void:
	for i in 8:
		var a := TAU * i / 8.0
		var p := base + Vector3(cos(a) * radius * 0.78, height * 0.5, sin(a) * radius * 0.78)
		b._box("zandsteen", null, p, Vector3(radius * 0.8, height, radius * 0.5), Basis(Vector3.UP, -a))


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
		for sgn: float in [-1.0, 1.0]:
			var off := (span * 0.5 - 0.3) * sgn
			var cpos := mid + (Vector3(off, -0.3, 0) if along_z else Vector3(0, -0.3, off))
			b._box("zandsteen", null, cpos, Vector3(0.3, 0.28, 0.3))
			b._box("zandsteen", null, cpos + Vector3.DOWN * 0.2 + (Vector3(sgn * 0.05, 0, 0) if along_z else Vector3(0, 0, sgn * 0.05)), Vector3(0.2, 0.14, 0.22))


## Wit houten tochtportaal met glas rond de hoofdingang, aan de binnenkant.
func _portal(door: Dictionary, x0: float, z0: float, w: float, d: float, body: StaticBody3D) -> void:
	var at: Array = door.get("at")
	var p := Vector3(float(at[0]), 0, float(at[1]))
	var axis := String(door.get("axis", "x"))
	var inward := Vector3.ZERO
	if axis == "z":
		inward = Vector3(1, 0, 0) if p.x < x0 + w * 0.5 else Vector3(-1, 0, 0)
	else:
		inward = Vector3(0, 0, 1) if p.z < z0 + d * 0.5 else Vector3(0, 0, -1)
	var side := Vector3(inward.z, 0, inward.x)
	var dw := float(door.get("width", 1.4))
	var depth := 1.5
	var half := dw * 0.5 + 0.55
	var hh := 2.9
	var base := p + inward * 0.25
	for s: float in [-1.0, 1.0]:
		var c := base + side * half * s + inward * depth * 0.5
		var size := Vector3(absf(side.x) * 0.08 + absf(inward.x) * depth, hh, absf(side.z) * 0.08 + absf(inward.z) * depth)
		b._box("tochtportaal", body, c + Vector3.UP * hh * 0.5, size)
	# voorkant met een opening in het midden en een bovenlicht
	var front := base + inward * depth
	for s: float in [-1.0, 1.0]:
		var c := front + side * (half - 0.25) * s
		var size := Vector3(absf(side.x) * 0.5 + absf(inward.x) * 0.08, hh, absf(side.z) * 0.5 + absf(inward.z) * 0.08)
		b._box("tochtportaal", body, c + Vector3.UP * hh * 0.5, size)
	var lintel := Vector3(absf(side.x) * half * 2.0 + absf(inward.x) * 0.08, 0.5, absf(side.z) * half * 2.0 + absf(inward.z) * 0.08)
	b._box("tochtportaal", null, front + Vector3.UP * (hh - 0.25), lintel)
	var roof := Vector3(absf(side.x) * half * 2.0 + absf(inward.x) * depth, 0.08, absf(side.z) * half * 2.0 + absf(inward.z) * depth)
	b._box("tochtportaal", null, base + inward * depth * 0.5 + Vector3.UP * (hh + 0.04), roof)
