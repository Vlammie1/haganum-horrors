class_name Director
extends Node
## Regie van een spelronde: navigatienet, docenten en monster, patrouillepunten door het hele
## gebouw, intro, straffen (telefoon in beslag en ergens neergelegd), game over, ontsnappen en
## spanning (hartslag, trillend beeld, zware stappen) als het monster dichtbij komt.
## Angst (fear, 0..1) groeit al vanaf FEAR_FAR meter, voordat je het monster kunt horen: je
## hart gaat sneller en harder slaan (BodySounds). Verder laat de regie
## af en toe een lamp in de buurt aan- of uitspringen, stuurt het monster langs de kast waar je
## in zit, en bepaalt welke deuren het monster zelf mag openen (Door.monster_route).

const CHARACTERS_PATH := "res://data/characters.json"
## Ophogen als de manier van bakken verandert, zodat oude bewaarde netten niet meer gelden.
const NAV_VERSION := 1
## Vooraf berekend navigatienet voor de geëxporteerde versies.
const PREBAKED_NAV := "res://data/navigatie.res"

var main: Node
var player: Player
var builder: BuildingBuilder
var look: Look
var hud: Hud
var teachers: Array[Teacher] = []
var characters: Dictionary = {}
var over := false

var _region: NavigationRegion3D
var _body_sounds: BodySounds
## Angst door het monster in de buurt (0..1), en inspanning door rennen (0..1).
var fear := 0.0
var _exertion := 0.0
## Vanaf deze afstand (m) begint je hart te bonzen; op FEAR_NEAR is de angst vol.
const FEAR_FAR := 45.0
const FEAR_NEAR := 5.0
## Zo lang (s) moet het monster verder dan CLOSET_FAR (m) van je kast zijn voor het weer eens langskomt.
const CLOSET_AWAY := 45.0
const CLOSET_FAR := 12.0
var _blackout_done := false
var _light_t := 10.0
## Langs je kast: na hoe lang verstoppen, en niet vaker dan om de zoveel seconden.
var _hidden_t := 0.0
var _visit_t := 30.0
## Hoe lang het monster al uit de buurt is van de kast waar je in zit.
var _away_t := 0.0
var _tension := 0.0
var _music := {}
var _chase := 0.0
## Patrouillepunten (gecontroleerd op het navigatienet), leeg tot het net klaar is.
var _patrol: Array = []
## Zolang dit loopt, blijven docenten weg bij de route naar beneden (zolderdeur, grote deur, trappen).
var _route_guard := 0.0
var _late_spawned := false

## Kamersoorten waar docenten langs lopen; trappenhuizen, tuinen en de examenzolder niet.
const SKIP_TYPES := ["outdoor", "stairwell", "exam_attic", "garden"]
## Liefst hier beginnen: open ruimtes zonder tafels in de weg.
const OPEN_TYPES := ["corridor", "hall", "library", "aula"]
## Zolang de route bewaakt wordt: geen docent dichterbij dan dit (punten, paden, startplekken).
const ROUTE_KEEP := 16.0
const ROUTE_PATH_KEEP := 13.0
var _guard_tick := 0.0
## Het monster eet soms een docent op, als de speler het van een afstand kan zien.
var _eat_cooldown := 150.0
var _eat_tick := 1.0
var eating := false
## Verkennen: geen dreiging en geen einde als je naar buiten loopt.
var explore := false
## Seconden tot de poort dicht is (negatief = de klok loopt niet). Zie start_gate_clock.
var gate_left := -1.0
## Zo lang voor het einde draaien de hekken langzaam dicht.
const GATE_CLOSING := 60.0
var _gate_said := {}
var _gate_creak := 0.0


func setup(p_main: Node, p_player: Player, p_builder: BuildingBuilder, p_look: Look, p_hud: Hud) -> void:
	main = p_main
	player = p_player
	builder = p_builder
	look = p_look
	hud = p_hud
	var raw := BuildingBuilder.load_json(CHARACTERS_PATH)
	for c in raw.get("characters", []):
		characters[String(c.get("id", ""))] = c
	_body_sounds = BodySounds.new()
	add_child(_body_sounds)
	Events.blackout.connect(func(): _blackout_done = true)
	for layer in ["rust", "spanning", "jacht"]:
		var mp := AudioStreamPlayer.new()
		mp.stream = _music_stream("muziek_" + layer)
		mp.volume_db = -80.0
		add_child(mp)
		if mp.stream != null:
			mp.play()
		_music[layer] = mp
	Events.caught.connect(_on_caught)
	Events.escaped.connect(_on_escaped)
	player.phone_lost.connect(func(): Events.say("Je telefoon is in beslag genomen.", 3.0))


# ---------------------------------------------------------------- navigatie en docenten

## Navigatienet uit de botsvormen van het gebouw (deuren en spelers tellen niet mee).
func bake_navigation(building_root: Node3D) -> void:
	if _region != null:
		_region.queue_free()
	var map := building_root.get_world_3d().navigation_map
	NavigationServer3D.map_set_cell_size(map, 0.15)
	NavigationServer3D.map_set_cell_height(map, 0.1)
	# in de .exe en de website zit een vooraf berekend net (Exporteren.bat maakt het met --bakenav)
	if OS.has_feature("template") and ResourceLoader.exists(PREBAKED_NAV):
		var pre := load(PREBAKED_NAV) as NavigationMesh
		if pre != null:
			_region = NavigationRegion3D.new()
			_region.navigation_mesh = pre
			main.add_child(_region)
			return
	# het net hangt alleen van het gebouw af: bewaren en hergebruiken scheelt seconden bij elke start
	var all_nav := OS.get_cmdline_user_args().has("--allnav")
	# sleutel: het gebouwbestand plus de bouwscripts (inrichting verandert ook waar je kunt lopen)
	var stamp := 0
	for f in ["building_builder", "furnish", "stair_builder", "hall_builder", "marker_builder"]:
		stamp += FileAccess.get_modified_time("res://scripts/building/%s.gd" % f)
	var cache := "user://navigatie_%s.res" % str(JSON.stringify(builder.data).hash() + NAV_VERSION + stamp)
	if not all_nav and ResourceLoader.exists(cache):
		var cached := ResourceLoader.load(cache, "", ResourceLoader.CACHE_MODE_IGNORE) as NavigationMesh
		if cached != null:
			_region = NavigationRegion3D.new()
			_region.navigation_mesh = cached
			main.add_child(_region)
			return
	var nm := NavigationMesh.new()
	nm.cell_size = 0.15
	nm.cell_height = 0.1
	nm.agent_radius = 0.3
	nm.agent_height = 1.9
	nm.agent_max_climb = 0.3
	nm.agent_max_slope = 50.0
	nm.geometry_parsed_geometry_type = NavigationMesh.PARSED_GEOMETRY_STATIC_COLLIDERS
	nm.geometry_collision_mask = 1
	var src := NavigationMeshSourceGeometryData3D.new()
	NavigationServer3D.parse_source_geometry_data(nm, src, building_root)
	NavigationServer3D.bake_from_source_geometry_data(nm, src)
	if not all_nav:
		nm = _indoor_only(nm)
		# oude bestanden opruimen, dan het nieuwe net bewaren
		var dir := DirAccess.open("user://")
		if dir != null:
			for f in dir.get_files():
				if f.begins_with("navigatie_"):
					dir.remove(f)
		ResourceSaver.save(nm, cache)
	_region = NavigationRegion3D.new()
	_region.navigation_mesh = nm
	main.add_child(_region)


## Alleen binnen: stukken navigatienet buiten (straat, plein, tuin) gaan eruit. Deuren tellen
## niet mee bij het bakken, dus anders lopen docenten via een uitgang naar buiten.
func _indoor_only(nm: NavigationMesh) -> NavigationMesh:
	var verts := nm.get_vertices()
	var out: NavigationMesh = nm.duplicate()
	out.clear_polygons()
	var kept := 0
	for i in nm.get_polygon_count():
		# een stuk blijft als een van de hoeken binnen ligt (deuropeningen en trappen
		# vallen deels buiten de kamerrechthoeken)
		var poly := nm.get_polygon(i)
		for idx in poly:
			if _inside_building(verts[idx]):
				out.add_polygon(poly)
				kept += 1
				break
	if kept == 0:
		return nm
	return out


## Ligt dit punt in een ruimte van het gebouw (ook halverwege een trap)?
func _inside_building(p: Vector3) -> bool:
	for level in builder.data.get("levels", []):
		var e := float(level.get("elevation", 0.0))
		var h := float(level.get("height", 4.0))
		if p.y < e - 0.6 or p.y > e + h + 0.3:
			continue
		for r in level.get("rooms", []):
			if String(r.get("type", "")) in ["outdoor", "garden", "street", "courtyard"]:
				continue
			var rc: Array = r.get("rect", [0, 0, 0, 0])
			if p.x > float(rc[0]) - 0.3 and p.x < float(rc[0]) + float(rc[2]) + 0.3 and p.z > float(rc[1]) - 0.3 and p.z < float(rc[1]) + float(rc[3]) + 0.3:
				return true
	return false


## include_late: ook wie pas na de stroomstoring komt (zonder verhaal meteen).
func spawn_teachers(include_late := true) -> void:
	classify_doors()
	for t in teachers:
		if is_instance_valid(t):
			t.queue_free()
	teachers.clear()
	_patrol.clear()
	_late_spawned = include_late
	var placed := {}
	var used: Array = []
	# wie een vaste stoel heeft (de schaakdocent): daar gaan zitten
	for who in characters:
		var seat := String(characters[who].get("seat", ""))
		if seat != "" and builder.teacher_seats.has(seat):
			var xf: Transform3D = builder.teacher_seats[seat]
			var t := _spawn(characters[who], xf.origin)
			t.global_position = xf.origin
			t.rotation.y = xf.basis.get_euler().y
			placed[who] = true
	for s in builder.teacher_spawns:
		var who := String(s.get("who", "vos"))
		if characters.has(who):
			_spawn(characters[who], s.pos)
			placed[who] = true
	# wie niet op de kaart staat, krijgt een plek op zijn eigen verdieping (zie "home_level")
	for who in characters:
		if placed.has(who):
			continue
		var c: Dictionary = characters[who]
		if String(c.get("seat", "")) != "":
			continue
		var start := String(c.get("start", ""))
		if start == "achterdeur" or (start == "na_stroomuitval" and not include_late):
			continue
		var p := _spawn_spot(c, used)
		if p != Vector3.INF:
			used.append(p)
			_spawn(c, p)


## Wie pas na de stroomstoring komt (het monster): nu verschijnen, ver weg.
func spawn_late() -> void:
	if _late_spawned or over or explore:
		return
	_late_spawned = true
	var used: Array = []
	for t in teachers:
		if is_instance_valid(t):
			used.append(t.global_position)
	for who in characters:
		var c: Dictionary = characters[who]
		if String(c.get("start", "")) != "na_stroomuitval":
			continue
		var p := _spawn_spot(c, used)
		if p != Vector3.INF:
			used.append(p)
			var t := _spawn(c, p)
			if t.monster:
				# de eerste keer dat je het vindt, is het een kind bij de muur
				t._hide_cd = 0.0


## Startplek: op de eigen verdieping, ver van de speler, de route naar beneden en andere docenten.
func _spawn_spot(def: Dictionary, used: Array) -> Vector3:
	var home_level := String(def.get("home_level", ""))
	var pts := _room_points(false)
	var route := _route_points()
	var best := Vector3.INF
	var best_score := -INF
	for pt: Dictionary in pts:
		var p: Vector3 = pt.pos
		var score := 0.0
		if String(pt.level) == home_level:
			score += 40.0
		if String(pt.type) in OPEN_TYPES:
			score += 25.0
		var far := 999.0
		for r: Vector3 in route:
			far = minf(far, p.distance_to(r))
		far = minf(far, p.distance_to(player.global_position))
		score += minf(far, 30.0) * 1.5
		var crowd := 999.0
		for u: Vector3 in used:
			crowd = minf(crowd, p.distance_to(u))
		if crowd < 10.0:
			score -= 60.0
		# nooit beginnen bij de route naar beneden of bij de speler
		if far < 22.0:
			score -= 1000.0
		score += randf() * 8.0
		if score > best_score:
			best_score = score
			best = p
	if best == Vector3.INF:
		return _default_spot(home_level, String(def.get("home_room", "")))
	return best


func _spawn(def: Dictionary, pos: Vector3) -> Teacher:
	var t := Teacher.new()
	var home := pos
	if String(def.get("start", "")) == "achterdeur":
		var own := _default_spot(String(def.get("home_level", "")), String(def.get("home_room", "")))
		if own != Vector3.INF:
			home = own
	t.setup(def, player, home)
	main.add_child(t)
	t.global_position = pos + Vector3.UP * 0.1
	teachers.append(t)
	return t


func _default_spot(level_id: String, room_type: String) -> Vector3:
	var level := builder.level_by_id(level_id)
	if level.is_empty():
		return Vector3.INF
	var rooms: Array = level.get("rooms", [])
	var best: Dictionary = {}
	for r in rooms:
		if room_type == "" or String(r.get("type", "")) == room_type:
			best = r
			break
	if best.is_empty() and not rooms.is_empty():
		best = rooms[0]
	if best.is_empty():
		return Vector3.INF
	var rc: Array = best.get("rect")
	return Vector3(float(rc[0]) + float(rc[2]) * 0.5, float(level.get("elevation", 0.0)), float(rc[1]) + float(rc[3]) * 0.5)


# ---------------------------------------------------------------- patrouille

## Punten in kamers en gangen van alle verdiepingen (behalve de examenzolder en afgesloten
## kamers). Lange gangen krijgen meerdere punten. Met need_nav alleen punten op het navigatienet.
func _room_points(need_nav: bool) -> Array:
	var out: Array = []
	if builder == null:
		return out
	var map: RID
	if need_nav:
		map = player.get_world_3d().navigation_map
	for level in builder.data.get("levels", []):
		var rooms: Array = level.get("rooms", [])
		var attic := false
		for r in rooms:
			if String(r.get("type", "")) == "exam_attic":
				attic = true
		if attic:
			continue
		var e := float(level.get("elevation", 0.0))
		for r in rooms:
			var type := String(r.get("type", ""))
			if type in SKIP_TYPES or _room_locked(r, level):
				continue
			var rc: Array = r.get("rect", [0, 0, 0, 0])
			var x0 := float(rc[0])
			var z0 := float(rc[1])
			var w := float(rc[2])
			var d := float(rc[3])
			var spots: Array = []
			if w > 12.0 and w >= d:
				var n := int(w / 8.0)
				for i in n:
					spots.append(Vector2(x0 + w * (i + 0.5) / n, z0 + d * 0.5))
			elif d > 12.0:
				var n := int(d / 8.0)
				for i in n:
					spots.append(Vector2(x0 + w * 0.5, z0 + d * (i + 0.5) / n))
			else:
				spots.append(Vector2(x0 + w * 0.5, z0 + d * 0.5))
			for sp: Vector2 in spots:
				var p := Vector3(sp.x, e + 0.05, sp.y)
				if need_nav:
					p = _floor_spot(map, sp, e, x0, z0, w, d, _door_anchors(map, r, level, e))
					if p == Vector3.INF:
						continue
				out.append({"pos": p, "level": String(level.get("id", "")), "type": type, "room": r, "elev": e})
	return out


## Vrij stuk vloer zo dicht mogelijk bij sp, binnen de kamer. In ingerichte lokalen, de
## mediatheek en de aula staat het midden vol tafels of kasten; dan zoeken we in een raster
## naar een gangpad. Alleen de vloer telt: tafelbladen en kasten vormen losse eilandjes in
## het navigatienet die vanaf de vloer niet te bereiken zijn.
func _floor_spot(map: RID, sp: Vector2, e: float, x0: float, z0: float, w: float, d: float, anchors: Array = []) -> Vector3:
	var best := Vector3.INF
	var best_d := INF
	var cands: Array = [sp]
	var step := 1.0
	var gx := maxi(1, int((w - 1.0) / step))
	var gz := maxi(1, int((d - 1.0) / step))
	for i in gx + 1:
		for j in gz + 1:
			cands.append(Vector2(x0 + 0.5 + (w - 1.0) * i / gx, z0 + 0.5 + (d - 1.0) * j / gz))
	for c: Vector2 in cands:
		var cp := NavigationServer3D.map_get_closest_point(map, Vector3(c.x, e + 0.3, c.y))
		if absf(cp.y - e) > 0.3 or Vector2(cp.x - c.x, cp.z - c.y).length() > 0.5:
			continue
		if cp.x < x0 or cp.x > x0 + w or cp.z < z0 or cp.z > z0 + d:
			continue
		var dd := Vector2(cp.x, cp.z).distance_to(sp)
		if dd >= best_d:
			continue
		# ruim genoeg om te staan en te draaien: niet in een smal gangpad tussen tafeltjes
		var room_ok := 0
		for off: Vector2 in [Vector2(0.7, 0), Vector2(-0.7, 0), Vector2(0, 0.7), Vector2(0, -0.7)]:
			var q := Vector3(cp.x + off.x, e + 0.3, cp.z + off.y)
			var qp := NavigationServer3D.map_get_closest_point(map, q)
			if absf(qp.y - e) < 0.3 and Vector2(qp.x - q.x, qp.z - q.z).length() < 0.2:
				room_ok += 1
		if room_ok < 4:
			continue
		# bereikbaar vanaf een deur van de kamer, niet in een hokje tussen tafels of kasten
		if not anchors.is_empty():
			var ok := false
			for a: Vector3 in anchors:
				var path := NavigationServer3D.map_get_path(map, a, cp, true)
				if not path.is_empty() and path[path.size() - 1].distance_to(cp) < 0.6:
					ok = true
					break
			if not ok:
				continue
		best_d = dd
		best = cp
		if c == sp:
			break
	return best


## Plekken net binnen de open deuren van een kamer, op het navigatienet.
func _door_anchors(map: RID, room: Dictionary, level: Dictionary, e: float) -> Array:
	var out: Array = []
	var rc: Array = room.get("rect", [0, 0, 0, 0])
	var x0 := float(rc[0])
	var z0 := float(rc[1])
	var x1 := x0 + float(rc[2])
	var z1 := z0 + float(rc[3])
	for dd in level.get("doors", []):
		if bool(dd.get("locked", false)) and not bool(dd.get("kickable", false)):
			continue
		var at: Array = dd.get("at", [0, 0])
		var x := float(at[0])
		var z := float(at[1])
		var inside := Vector2.INF
		if String(dd.get("axis", "x")) == "x":
			if x > x0 - 0.2 and x < x1 + 0.2:
				if absf(z - z0) < 0.35:
					inside = Vector2(x, z0 + 0.9)
				elif absf(z - z1) < 0.35:
					inside = Vector2(x, z1 - 0.9)
		elif z > z0 - 0.2 and z < z1 + 0.2:
			if absf(x - x0) < 0.35:
				inside = Vector2(x0 + 0.9, z)
			elif absf(x - x1) < 0.35:
				inside = Vector2(x1 - 0.9, z)
		if inside == Vector2.INF:
			continue
		var cp := NavigationServer3D.map_get_closest_point(map, Vector3(inside.x, e + 0.3, inside.y))
		if absf(cp.y - e) < 0.3 and Vector2(cp.x, cp.z).distance_to(inside) < 1.0:
			out.append(cp)
	return out


## Een kamer die alleen afgesloten deuren heeft (zoals de berging achter de achterdeur).
func _room_locked(room: Dictionary, level: Dictionary) -> bool:
	var rc: Array = room.get("rect", [0, 0, 0, 0])
	var x0 := float(rc[0])
	var z0 := float(rc[1])
	var x1 := x0 + float(rc[2])
	var z1 := z0 + float(rc[3])
	var locked := 0
	var open := 0
	for dd in level.get("doors", []):
		var at: Array = dd.get("at", [0, 0])
		var x := float(at[0])
		var z := float(at[1])
		var on_edge := false
		if String(dd.get("axis", "x")) == "x":
			on_edge = (absf(z - z0) < 0.35 or absf(z - z1) < 0.35) and x > x0 - 0.2 and x < x1 + 0.2
		else:
			on_edge = (absf(x - x0) < 0.35 or absf(x - x1) < 0.35) and z > z0 - 0.2 and z < z1 + 0.2
		if not on_edge:
			continue
		if bool(dd.get("locked", false)) and not bool(dd.get("kickable", false)):
			locked += 1
		else:
			open += 1
	return locked > 0 and open == 0


func _patrol_points() -> Array:
	# voor de eerste synchronisatie geeft het navigatienet overal (0, 0, 0): dan nog niet onthouden
	if _patrol.is_empty() and player != null and NavigationServer3D.map_get_iteration_id(player.get_world_3d().navigation_map) > 0:
		_patrol = _room_points(true)
		_nav_probe()
	return _patrol


## Punten op de route van de zolder naar beneden: zolderdeur, grote deur, trappen, startplek.
func _route_points() -> Array:
	var out: Array = []
	if builder == null:
		return out
	var anchors: Array = []
	for d in builder.doors:
		if is_instance_valid(d) and (d.kickable or d.id.contains("grote_deur")):
			out.append(d.global_position)
			anchors.append(Vector2(d.global_position.x, d.global_position.z))
	for st in builder.data.get("stairs", []):
		var rc: Array = st.get("rect", [0, 0, 0, 0])
		var c := Vector2(float(rc[0]) + float(rc[2]) * 0.5, float(rc[1]) + float(rc[3]) * 0.5)
		# alleen de trappen van de route (wenteltrap en grote trap), niet de andere trappenhuizen
		var on_route := false
		for a: Vector2 in anchors:
			if a.distance_to(c) < 20.0:
				on_route = true
		if not on_route:
			continue
		for lv in [String(st.get("level", "")), String(st.get("to", ""))]:
			var level := builder.level_by_id(lv)
			if not level.is_empty():
				out.append(Vector3(c.x, float(level.get("elevation", 0.0)), c.y))
	return out


func _near_route(p: Vector3, route: Array, radius: float) -> bool:
	for r: Vector3 in route:
		if p.distance_to(r) < radius:
			return true
	return false


## Volgende patrouillepunt: meestal op de eigen verdieping, soms elders (dan via de trap).
## Het monster zwerft door het hele gebouw. Alleen punten die echt bereikbaar zijn, en zolang
## de route bewaakt wordt geen punt (of pad) in de buurt van de route.
func patrol_target(t: Teacher) -> Vector3:
	var pts := _patrol_points()
	if pts.is_empty():
		return Vector3.INF
	var route: Array = _route_points() if route_guarded(t) else []
	var options: Array = []
	var own: Array = []
	# net ergens gezocht: alleen punten die daar echt vandaan liggen
	var leaving := t.monster and t._leave_t > 0.0
	for pt: Dictionary in pts:
		var p: Vector3 = pt.pos
		if p.distance_to(t.global_position) < 6.0:
			continue
		if leaving and p.distance_to(t._leave_from) < Teacher.LEAVE_DIST:
			continue
		if not route.is_empty() and _near_route(p, route, ROUTE_KEEP):
			continue
		options.append(p)
		if absf(p.y - t.home.y) < 1.5:
			own.append(p)
	options.shuffle()
	own.shuffle()
	# het monster komt een dichte kamer niet in: eerst de gangen, hallen en zalen proberen, dan de
	# kamers (waarvan de deur misschien openstaat). Anders vond het vaak niets en bleef het staan.
	if t.monster:
		var halls: Array = options.filter(func(p: Vector3): return room_type_at(p) in MONSTER_ROUTE_TYPES)
		var rooms: Array = options.filter(func(p: Vector3): return not (p in halls))
		var few := 4 if randf() < 0.4 else 0
		options = rooms.slice(0, few) + halls + rooms.slice(few)
	var first: Array = own if (not t.monster and not own.is_empty() and randf() < 0.7) else options
	for list: Array in [first, options]:
		var tried := 0
		for p: Vector3 in list:
			if _reachable(t.global_position, p, route, t.monster):
				return p
			tried += 1
			if tried >= (14 if t.monster else 8):
				break
	return Vector3.INF


## Een punt ver van de speler (om weg te lopen na een straf of een opgegeven jacht).
func far_point(t: Teacher, min_dist: float) -> Vector3:
	var pts := _patrol_points()
	if pts.is_empty():
		return Vector3.INF
	var route: Array = _route_points() if route_guarded(t) else []
	var options: Array = []
	var others: Array = []
	for pt: Dictionary in pts:
		var p: Vector3 = pt.pos
		if not route.is_empty() and _near_route(p, route, ROUTE_KEEP):
			continue
		if p.distance_to(t.global_position) < 4.0:
			continue
		if p.distance_to(player.global_position) >= min_dist:
			options.append(p)
		else:
			others.append(p)
	options.shuffle()
	# als niets ver genoeg is: het verste punt dat bereikbaar is
	others.sort_custom(func(a: Vector3, b: Vector3): return a.distance_to(player.global_position) > b.distance_to(player.global_position))
	var tried := 0
	for p: Vector3 in options + others:
		if _reachable(t.global_position, p, route, t.monster):
			return p
		tried += 1
		if tried >= 14:
			break
	# geen patrouillepunt bereikbaar: een willekeurige plek op het net, of gewoon van de speler af
	var map := player.get_world_3d().navigation_map
	for i in 16:
		var p := NavigationServer3D.map_get_random_point(map, 1, false)
		if p.distance_to(player.global_position) >= min_dist * 0.6 and _reachable(t.global_position, p, route):
			return p
	var away := t.global_position - player.global_position
	away.y = 0.0
	if away.length() < 0.1:
		away = -t.global_transform.basis.z
	return NavigationServer3D.map_get_closest_point(map, t.global_position + away.normalized() * 14.0)


## Is p over het navigatienet te bereiken, en (met route) zonder langs de route te lopen?
## Voor het monster (closed_doors): niet door een dichte deur die het niet zelf opent.
func _reachable(from: Vector3, p: Vector3, route: Array, closed_doors := false) -> bool:
	var map := player.get_world_3d().navigation_map
	var path := NavigationServer3D.map_get_path(map, from, p, true)
	if path.is_empty() or path[path.size() - 1].distance_to(p) > 1.2:
		return false
	if closed_doors and path_door(path) != null:
		return false
	if not route.is_empty():
		for q: Vector3 in path:
			if _near_route(q, route, ROUTE_PATH_KEEP):
				# het eerste stukje mag: wie er al staat, moet er nog wel uit kunnen lopen
				if q.distance_to(from) > 3.0:
					return false
	return true


## Moet deze docent nu wegblijven van de route? De docent uit de achterdeur hoort bij het
## verhaal en mag de zolder wel in.
func route_guarded(t: Teacher) -> bool:
	return _route_guard > 0.0 and not t.has_meta("achterdeur")


## Een geluid op de bewaakte route telt niet voor docenten (anders lopen ze erheen).
func route_protected(t: Teacher, pos: Vector3) -> bool:
	return route_guarded(t) and _near_route(pos, _route_points(), ROUTE_KEEP)


## De route naar beneden een tijd vrijhouden: wie er in de buurt is, loopt weg.
func guard_route(seconds: float) -> void:
	_route_guard = seconds
	_enforce_route()


## Wie te dicht bij de route komt of erheen op weg is, krijgt een ander doel.
func _enforce_route() -> void:
	var route := _route_points()
	for t in teachers:
		if not is_instance_valid(t) or not route_guarded(t):
			continue
		if t.state == Teacher.State.CHASE or t.state == Teacher.State.SCRIPTED:
			continue
		var heading_in: bool = t._has_target and _near_route(t._target, route, ROUTE_KEEP)
		if heading_in or _near_route(t.global_position, route, ROUTE_KEEP):
			var p := patrol_target(t)
			if p != Vector3.INF:
				t.state = Teacher.State.PATROL
				t.go_to(p)


# ---------------------------------------------------------------- deuren voor het monster

## Ruimtes waar het monster vrij doorheen loopt: deuren daartussen opent het zelf.
const MONSTER_ROUTE_TYPES := ["corridor", "hall", "stairwell", "lockers", "commons", "aula", "canteen", "outdoor", "garden", "exam_attic", "library", ""]


## Bepaalt per deur of hij tussen twee looproutes zit (gang, hal, trappenhuis). Zo'n deur
## opent het monster zelf; een deur naar een lokaal of kamer niet (zie Teacher._monster_at_door).
func classify_doors() -> void:
	var sides: Array = []
	# per kamer: welke looproutes liggen er aan de andere kant van de deuren (niet op slot)?
	var through := {}
	for d in builder.doors:
		if not is_instance_valid(d):
			continue
		var n := d.global_transform.basis.z
		var p := d.global_position + Vector3.UP * 0.5
		var a := room_at(p + n * 0.8)
		var b := room_at(p - n * 0.8)
		sides.append([d, a, b])
		if d.locked:
			continue
		for pair: Array in [[a, b], [b, a]]:
			if pair[0].is_empty() or pair[1].is_empty() or _is_route(pair[0]) or not _is_route(pair[1]):
				continue
			var key := String(pair[0].get("id", ""))
			if not through.has(key):
				through[key] = {}
			through[key][String(pair[1].get("id", ""))] = true
	# een kamer waar je doorheen loopt van de ene looproute naar de andere telt ook als route:
	# anders zat het monster de hele ronde opgesloten in een hoek van de begane grond
	for s: Array in sides:
		var ok := true
		for r: Dictionary in [s[1], s[2]]:
			if not _is_route(r) and through.get(String(r.get("id", "")), {}).size() < 2:
				ok = false
		s[0].monster_route = ok


func _is_route(room: Dictionary) -> bool:
	return String(room.get("type", "")) in MONSTER_ROUTE_TYPES


## Soort ruimte op dit punt ("" buiten het gebouw).
func room_type_at(p: Vector3) -> String:
	return String(room_at(p).get("type", ""))


## De ruimte (uit data/building.json) op dit punt, of een lege Dictionary.
func room_at(p: Vector3) -> Dictionary:
	for level in builder.data.get("levels", []):
		var e := float(level.get("elevation", 0.0))
		var h := float(level.get("height", 4.0))
		if p.y < e - 0.3 or p.y > e + h:
			continue
		for r in level.get("rooms", []):
			var rc: Array = r.get("rect", [0, 0, 0, 0])
			if p.x > float(rc[0]) and p.x < float(rc[0]) + float(rc[2]) and p.z > float(rc[1]) and p.z < float(rc[1]) + float(rc[3]):
				return r
	return {}


## Staat iemand op from in een lokaal of kamer waar deze deur de uitgang van is? Een kamer uit mag
## het monster altijd: anders zat het opgesloten bij jou (en je kast) zodra de deur dichtviel.
## Een deur die jij op slot deed telt niet mee.
func door_out(from: Vector3, d: Door) -> bool:
	if d.locked_by_player or d.locked:
		return false
	var room := room_at(from + Vector3.UP * 0.5)
	if room.is_empty() or _is_route(room):
		return false
	var n := d.global_transform.basis.z
	var p := d.global_position + Vector3.UP * 0.5
	var id := String(room.get("id", ""))
	return String(room_at(p + n * 0.8).get("id", "-")) == id or String(room_at(p - n * 0.8).get("id", "-")) == id


## De eerste dichte deur op dit pad die het monster niet zelf opent (of null).
func path_door(path: PackedVector3Array) -> Door:
	if path.size() < 2:
		return null
	var lo := path[0]
	var hi := path[0]
	for q in path:
		lo = Vector3(minf(lo.x, q.x), minf(lo.y, q.y), minf(lo.z, q.z))
		hi = Vector3(maxf(hi.x, q.x), maxf(hi.y, q.y), maxf(hi.z, q.z))
	var box := AABB(lo, hi - lo).grow(1.0)
	for d in builder.doors:
		if not is_instance_valid(d) or d.is_open or d.broken or (d.monster_route and not d.locked):
			continue
		if not box.has_point(d.global_position + Vector3.UP * 0.3) or not Teacher.path_crosses(path, d):
			continue
		if not door_out(path[0], d):
			return d
	return null


func _monster() -> Teacher:
	for t in teachers:
		if is_instance_valid(t) and t.monster:
			return t
	return null


## Zit je lang in een kast, dan komt het monster heel soms langs: niet omdat het weet dat je er
## bent, maar omdat het rondzwerft. Het snuift even en loopt verder; houd je stil. Pas als het al
## een tijd (CLOSET_AWAY) echt uit de buurt was: vlak na een jacht ging het anders meteen weer
## terug naar je kast en leek het daar te blijven hangen.
func _closet_visits(delta: float) -> void:
	if over or explore or player.hidden_in == null:
		_hidden_t = 0.0
		_away_t = 0.0
		return
	_hidden_t += delta
	_visit_t -= delta
	var m := _monster()
	if m == null:
		return
	_away_t = _away_t + delta if m.global_position.distance_to(player.global_position) > CLOSET_FAR else 0.0
	if _visit_t > 0.0 or _away_t < CLOSET_AWAY or m.state != Teacher.State.PATROL:
		return
	_visit_t = randf_range(80.0, 140.0)
	var spot := player.hidden_in
	var map := player.get_world_3d().navigation_map
	var ang := randf() * TAU
	var p := NavigationServer3D.map_get_closest_point(map, spot.exit_position() + Vector3(cos(ang), 0, sin(ang)) * randf_range(2.0, 3.5))
	if p == Vector3.ZERO or not _reachable(m.global_position, p, [], true):
		return
	print("REGIE: het monster komt langs de kast")
	m.visit(p)


# ---------------------------------------------------------------- lampen

## Af en toe springt een lamp in de buurt aan of uit. Voor de stroomstoring valt er soms een
## even uit; daarna springt soms een dode lamp sputterend aan en valt weer uit. Hoe banger je
## bent (het monster dichtbij), hoe vaker.
func _light_events(delta: float) -> void:
	if over or explore or player.frozen:
		return
	_light_t -= delta * (1.0 + fear * 2.0)
	if _light_t > 0.0:
		return
	_light_t = randf_range(8.0, 20.0)
	var cands: Array = []
	for l in builder.lights:
		if not is_instance_valid(l):
			continue
		var d := l.global_position.distance_to(player.global_position)
		if d < 3.5 or d > 24.0 or absf(l.global_position.y - player.global_position.y) > 4.5:
			continue
		if _blackout_done:
			if l.state == "dead" and l.group_tag == "blackout" and not l.flaring():
				cands.append(l)
		elif l.is_lit() and l.state != "dead":
			cands.append(l)
	if cands.is_empty():
		return
	# liefst een lamp die je kunt zien (in dezelfde ruimte of door een deuropening)
	cands.shuffle()
	var lamp: FlickerLight = cands[0]
	var space := player.get_world_3d().direct_space_state
	for k in mini(cands.size(), 10):
		var l: FlickerLight = cands[k]
		var q := PhysicsRayQueryParameters3D.create(l.global_position + Vector3.DOWN * 0.3, player.camera.global_position, 1)
		q.exclude = [player.get_rid()]
		if space.intersect_ray(q).is_empty():
			lamp = l
			break
	if _blackout_done:
		lamp.flare(randf_range(3.0, 14.0))
	else:
		lamp.outage(randf_range(0.6, 4.0))


## Alle docenten en het monster weg (verkennen: het gebouw zonder dreiging).
func clear_teachers() -> void:
	for t in teachers:
		if is_instance_valid(t):
			t.queue_free()
	teachers.clear()
	_late_spawned = true
	_route_guard = 0.0


## Hulpmiddelen willekeurig door het gebouw: op tafels in lokalen, in de mediatheek, op de
## vloer van een gang. Elke ronde ergens anders, ver uit elkaar en niet op de examenzolder.
const TOOL_SET := ["radar", "zaklamp", "wekker", "wekker", "wekker", "drank", "drank", "drank"]


func spread_tools() -> void:
	for n in get_tree().get_nodes_in_group("tool_pickup"):
		n.queue_free()
	var pts := _room_points(false)
	pts.shuffle()
	var placed: Array = []
	var rooms_used: Array = []
	var start := player.global_position
	for kind in TOOL_SET:
		for pt: Dictionary in pts:
			var p: Vector3 = pt.pos
			if p.distance_to(start) < 15.0:
				continue
			var crowded := false
			for q: Vector3 in placed:
				if q.distance_to(p) < 14.0:
					crowded = true
			if crowded or rooms_used.has(pt.room) or not _room_reachable(pt.room, float(pt.elev)):
				continue
			var spot := _surface_in_room(pt.room, float(pt.elev))
			if spot == Vector3.INF:
				continue
			var tool := ToolPickup.new()
			tool.kind = kind
			main.add_child(tool)
			tool.global_position = spot
			placed.append(spot)
			rooms_used.append(pt.room)
			print("HULPMIDDEL: %s in %s %s" % [kind, room_label(pt.room), str(spot.round())])
			break


## Het monster hoorde iets uit een kast. Het rukt hem niet meteen open: het fluistert, legt een hand
## om de deur en duwt hem langzaam open. Zit de speler erin: einde.
func monster_open_closet(m: Teacher, spot: HideSpot) -> void:
	if over or eating or not is_instance_valid(m) or not is_instance_valid(spot):
		return
	m.state = Teacher.State.SCRIPTED
	m._has_target = false
	m.velocity = Vector3.ZERO
	var to := spot.global_position - m.global_position
	to.y = 0.0
	if to.length() > 0.05:
		m.rotation.y = atan2(-to.x, -to.z)
	var body := m._body as MonsterBody
	if body != null:
		body.agitated = 0.0
	if m._voice != null:
		m._voice.may_mimic = false
		m._voice.say("nablijver_gezien", 0.0, 24.0)
	await get_tree().create_timer(1.7).timeout
	if over or not is_instance_valid(m) or not is_instance_valid(spot):
		return
	if body != null:
		create_tween().tween_property(body, "reach", 1.0, 0.8)
		if player.hidden_in == spot:
			body.face_target = player.camera.global_position
	await spot.creep_open(2.4)
	if not is_instance_valid(m) or not is_instance_valid(spot):
		return
	if body != null:
		body.reach = 0.0
		body.face_target = Vector3.INF
	if over:
		return
	spot.rip_open()
	if body != null:
		body.agitated = 1.0
		body.open_jaw(1.2)
	if player.hidden_in == spot:
		Events.caught.emit(m.display_name, "catch")
		return
	# leeg: het grauwt en zoekt verder
	if m._voice != null:
		m._voice.growl()
	await get_tree().create_timer(1.4).timeout
	if is_instance_valid(m) and m.state == Teacher.State.SCRIPTED:
		m.release(Teacher.State.INVESTIGATE)
		m._wait = 2.0


func teacher(id: String) -> Teacher:
	for t in teachers:
		if is_instance_valid(t) and t.id == id:
			return t
	return null


# ---------------------------------------------------------------- intro

## Je zit op een stoel en wordt wakker, in kleur. Je kunt vrij rondlopen. Kort nadat je de
## zolderdeur hebt ingetrapt gaat het licht flikkeren en valt het uit. Later komt er een docent
## door de achterdeur.
func intro() -> void:
	look.bril = false
	look.bril_owned = false
	look.apply()
	# tot na het intrappen blijven docenten weg bij de route naar beneden
	_route_guard = 1e9
	_sit_at_nearest_chair()
	player.frozen = true
	player.head.position.y = 1.12
	player.look_at_yaw_pitch(rad_to_deg(player.rotation.y), -38.0)
	hud.set_fade(1.0)
	hud.fade_to(0.0)
	hud.set_eyelids(0.0)
	await get_tree().create_timer(1.2).timeout
	# knipperend wakker worden, daarna komt het hoofd langzaam omhoog
	var tw := create_tween()
	tw.tween_method(hud.set_eyelids, 0.0, 0.45, 1.4)
	tw.tween_method(hud.set_eyelids, 0.45, 0.05, 0.35)
	tw.tween_interval(0.5)
	tw.tween_method(hud.set_eyelids, 0.05, 1.0, 1.6)
	await tw.finished
	var lift := create_tween()
	lift.tween_method(func(p: float): player.look_at_yaw_pitch(rad_to_deg(player.rotation.y), p), -38.0, 0.0, 2.2).set_trans(Tween.TRANS_SINE)
	Events.say("Je bent in slaap gevallen tijdens het nablijven.", 4.0)
	await lift.finished
	Events.say("WASD om op te staan.", 3.0)
	while not (Input.is_action_pressed("move_forward") or Input.is_action_pressed("move_back") or Input.is_action_pressed("move_left") or Input.is_action_pressed("move_right")):
		await get_tree().process_frame
		if over:
			return
	player.frozen = false
	_release_chairs()
	await get_tree().create_timer(1.5).timeout
	# wat je moet doen: de vier sleutels, de poort, de tijd (je kunt intussen rondlopen)
	hud.show_briefing(int(round(float(main.settings.get("gate_closes_after", 1500.0)) / 60.0)))
	hud.set_keys_visible(true)
	await hud.briefing_closed
	if over:
		return
	Events.say("Iedereen is weg. De deur zit op slot.", 3.5)
	# wachten tot de zolderdeur eruit ligt
	var door := _attic_door()
	while door != null and is_instance_valid(door) and not door.broken:
		await get_tree().create_timer(0.3).timeout
	guard_route(float(main.settings.get("route_free_seconds", 60.0)))
	await get_tree().create_timer(3.0).timeout
	for l in builder.lights:
		if is_instance_valid(l) and l.group_tag == "blackout" and l.state != "dead":
			l.state = "flicker"
	Sfx.play_at(player, "pop", player.global_position + Vector3.UP * 3.0, -8.0, 0.5)
	await get_tree().create_timer(4.5).timeout
	Events.blackout.emit()
	player.shake(0.15)
	_monster_later(float(main.settings.get("monster_after", 50.0)))
	start_gate_clock(float(main.settings.get("gate_closes_after", 1500.0)))
	await get_tree().create_timer(2.8).timeout
	if not player.flashlight.visible:
		Events.say("F   zaklamp van je telefoon. Telefoons zijn verboden.", 4.0)
	await get_tree().create_timer(float(main.settings.get("back_door_after", 35.0))).timeout
	_back_door_teacher()


## Na de stroomstoring wordt er ergens diep in het gebouw iets wakker.
func _monster_later(seconds: float) -> void:
	await get_tree().create_timer(seconds).timeout
	if over or _late_spawned:
		return
	spawn_late()
	Events.say("Ergens diep in het gebouw beweegt iets.", 4.0)


## De docent die achter de achterdeur van de zolder zat, komt eruit en gaat zoeken.
func _back_door_teacher() -> void:
	var door: Door = null
	for d in builder.doors:
		if d.id == "achterdeur":
			door = d
	var def: Dictionary = {}
	for who in characters:
		if String(characters[who].get("start", "")) == "achterdeur":
			def = characters[who]
	if door == null or def.is_empty() or over or explore:
		return
	# de kant van de deur die niet in de examenzolder ligt
	var a := door.global_position + door.global_transform.basis.z * 1.2
	var b := door.global_position - door.global_transform.basis.z * 1.2
	var attic := _attic_door()
	var behind := a
	if attic != null and a.distance_to(attic.global_position) < b.distance_to(attic.global_position):
		behind = b
	var t := _spawn(def, behind)
	t.set_meta("achterdeur", true)
	# de achterdeur zit op slot; alleen voor deze docent gaat hij even open
	var was_locked: bool = door.locked
	door.locked = false
	door.teacher_pass(t)
	door.locked = was_locked
	Sfx.play_at(door, "creak", door.global_position + Vector3.UP, 2.0, 0.6, 40.0)
	await get_tree().create_timer(0.8).timeout
	if is_instance_valid(t):
		t.state = Teacher.State.INVESTIGATE
		t.go_to(player.global_position)


## Speler op de stoel die het dichtst bij de startplek staat, kijkend naar het tafeltje.
func _sit_at_nearest_chair() -> void:
	var best: Node3D = null
	var best_d := 99.0
	for c in get_tree().get_nodes_in_group("chair_seat"):
		var d := (c as Node3D).global_position.distance_to(player.global_position)
		if d < best_d:
			best_d = d
			best = c
	if best == null or best_d > 6.0:
		return
	player.global_position = best.global_position
	var fwd := -best.global_transform.basis.z
	player.rotation.y = atan2(-fwd.x, -fwd.z)
	for c in get_tree().get_nodes_in_group("chair_shape"):
		if (c as Node3D).global_position.distance_to(best.global_position) < 0.6:
			(c as CollisionShape3D).disabled = true


func _release_chairs() -> void:
	await get_tree().create_timer(2.0).timeout
	for c in get_tree().get_nodes_in_group("chair_shape"):
		if is_instance_valid(c) and (c as Node3D).global_position.distance_to(player.global_position) > 1.0:
			(c as CollisionShape3D).disabled = false


func _attic_door() -> Door:
	for d in builder.doors:
		if d.kickable:
			return d
	return null


func _bril_teacher() -> Teacher:
	for t in teachers:
		if is_instance_valid(t) and t.bril:
			return t
	return null


func _face(point: Vector3) -> void:
	var to := point - player.camera.global_position
	player.rotation.y = atan2(-to.x, -to.z)
	player.look_at_yaw_pitch(rad_to_deg(player.rotation.y), rad_to_deg(atan2(to.y, Vector2(to.x, to.z).length())))


# ---------------------------------------------------------------- straffen en einde

func _on_caught(teacher_name: String, punishment: String) -> void:
	if over:
		return
	# telefoonverbod: wie je met de telefoon in je hand pakt, neemt hem in beslag
	if player.phone_visible() and punishment != "kill" and punishment != "catch":
		player.lose_phone()
		_confiscate(teacher_name, "\"Telefoons zijn verboden.\" ")
		if punishment != "bril":
			return
	match punishment:
		"bril":
			look.bril_owned = true
			look.bril = true
			look.apply()
			player.shake(0.5)
			Sfx.play_at(player, "cloth", player.global_position + Vector3.UP * 1.6, -4.0)
			Events.say("%s: \"Examenregels. Bril op. Ik zie het als je hem afzet.\"" % teacher_name, 4.5)
		"phone":
			if player.has_phone:
				player.lose_phone()
				_confiscate(teacher_name, "")
			else:
				_homework(teacher_name)
		"homework":
			_homework(teacher_name)
		_:
			_game_over(teacher_name)


## De telefoon gaat niet weg: de docent legt hem ergens neer, en zegt waar. Liefst op een
## tafel in een lokaal (of in de lerarenkamer), niet te dichtbij en niet achter een slot.
func _confiscate(teacher_name: String, quote: String) -> void:
	var options: Array = []
	for pt: Dictionary in _room_points(false):
		var r: Dictionary = pt.room
		var nm := String(r.get("name", "")).to_lower()
		var good := String(pt.type) in ["classroom", "library", "office", "teachers_room"] or nm.contains("leraren") or nm.contains("administratie") or nm.contains("mediatheek")
		if not good:
			continue
		var d := (pt.pos as Vector3).distance_to(player.global_position)
		if d < 12.0:
			continue
		options.append(pt)
	var spot := Vector3.INF
	var where := ""
	options.shuffle()
	for pt: Dictionary in options:
		# alleen een kamer waar je zelf kunt komen
		if not _room_reachable(pt.room, float(pt.elev)):
			continue
		spot = _surface_in_room(pt.room, float(pt.elev))
		if spot != Vector3.INF:
			where = room_label(pt.room)
			break
	if spot == Vector3.INF:
		# geen kamer gevonden: hij laat hem hier op de grond vallen
		spot = player.global_position + Vector3.UP * 0.02
		where = "hier op de grond"
	var ph := PhonePickup.new()
	ph.place_label = where
	main.add_child(ph)
	ph.global_position = spot
	if where == "hier op de grond":
		Events.say("%s: %sJe telefoon valt op de grond." % [teacher_name, quote], 4.5)
	else:
		Events.say("%s: %sHij neemt je telefoon mee en legt hem in %s." % [teacher_name, quote, where], 5.0)


## Kan de speler deze kamer over het navigatienet bereiken? Een paar vloerpunten in de kamer
## proberen (het midden ligt vaak onder een tafel, en tafelbladen horen niet mee te tellen).
func _room_reachable(room: Dictionary, elev: float) -> bool:
	var map := player.get_world_3d().navigation_map
	if NavigationServer3D.map_get_iteration_id(map) == 0:
		return true
	var rc: Array = room.get("rect", [0, 0, 0, 0])
	var x0 := float(rc[0])
	var z0 := float(rc[1])
	var w := float(rc[2])
	var d := float(rc[3])
	for i in 4:
		for j in 4:
			var c := Vector3(x0 + 0.5 + (w - 1.0) * i / 3.0, elev + 0.1, z0 + 0.5 + (d - 1.0) * j / 3.0)
			var cp := NavigationServer3D.map_get_closest_point(map, c)
			if absf(cp.y - elev) > 0.3 or cp.x < x0 or cp.x > x0 + w or cp.z < z0 or cp.z > z0 + d:
				continue
			var path := NavigationServer3D.map_get_path(map, player.global_position, cp, true)
			if not path.is_empty() and path[path.size() - 1].distance_to(cp) < 1.0:
				return true
	return false


## Een plek om iets neer te leggen in een kamer: liefst een tafelblad, anders de vloer. Nooit
## onder of in een kast of tafel: de straal komt van vlak onder het plafond, en wat hij als eerste
## raakt, moet een tafelblad of vrije vloer zijn. Vrije vloer ligt ook op het navigatienet.
func _surface_in_room(room: Dictionary, elev: float) -> Vector3:
	var rc: Array = room.get("rect", [0, 0, 0, 0])
	var space := player.get_world_3d().direct_space_state
	var map := player.get_world_3d().navigation_map
	var nav := NavigationServer3D.map_get_iteration_id(map) > 0
	var floor_hit := Vector3.INF
	for i in 40:
		var x := float(rc[0]) + 0.7 + randf() * maxf(0.1, float(rc[2]) - 1.4)
		var z := float(rc[1]) + 0.7 + randf() * maxf(0.1, float(rc[3]) - 1.4)
		var q := PhysicsRayQueryParameters3D.create(Vector3(x, elev + 2.6, z), Vector3(x, elev - 0.3, z), 1 | 2)
		q.hit_from_inside = true
		var hit: Dictionary = space.intersect_ray(q)
		if hit.is_empty():
			continue
		var y := float(hit.position.y)
		if y > elev + 0.55 and y < elev + 1.2:
			# tafelblad: vlak genoeg, en er staat niets bovenop vlak naast de plek
			if (hit.normal as Vector3).y > 0.9:
				var t: Vector3 = hit.position + Vector3.UP * 0.005
				if _within_reach(t, elev):
					return t
			continue
		if absf(y - elev) < 0.1 and floor_hit == Vector3.INF:
			var p: Vector3 = hit.position
			if nav:
				var cp := NavigationServer3D.map_get_closest_point(map, p + Vector3.UP * 0.1)
				if Vector2(cp.x - p.x, cp.z - p.z).length() > 0.35 or absf(cp.y - p.y) > 0.3:
					continue
			if _within_reach(p + Vector3.UP * 0.005, elev):
				floor_hit = p + Vector3.UP * 0.005
	return floor_hit


## Kun je hier echt bij? Er moet een plek op het looppad vlakbij zijn (te bereiken vanaf waar je nu
## bent) vanwaar je het ziet liggen en kunt pakken. Zonder deze toets lag een op de acht dingen op
## een tafel midden in een vol lokaal, waar je alleen over de meubels heen bij kon.
func _within_reach(p: Vector3, elev: float) -> bool:
	var map := player.get_world_3d().navigation_map
	if NavigationServer3D.map_get_iteration_id(map) == 0:
		return true
	var space := player.get_world_3d().direct_space_state
	for r: float in [0.6, 0.9, 1.2]:
		for k in 8:
			var a := k * TAU / 8.0
			var q := NavigationServer3D.map_get_closest_point(map, Vector3(p.x + cos(a) * r, elev + 0.1, p.z + sin(a) * r))
			if absf(q.y - elev) > 0.3 or Vector2(q.x - p.x, q.z - p.z).length() > 1.35:
				continue
			var ray := PhysicsRayQueryParameters3D.create(Vector3(q.x, elev + 1.6, q.z), p + Vector3.UP * 0.03, 1 | 2)
			ray.exclude = [player.get_rid()]
			if not space.intersect_ray(ray).is_empty():
				continue
			var path := NavigationServer3D.map_get_path(map, player.global_position, q, true)
			if not path.is_empty() and path[path.size() - 1].distance_to(q) < 0.4:
				return true
	return false


## Sleutels voor de uitgangen: elke ronde ergens anders, één per verdieping (sleutel_<verdieping>),
## in een kamer die je kunt bereiken, op een tafel of op vrije vloer.
func spread_keys() -> void:
	var needed: Array = []
	for d in builder.doors:
		for k in d.keys_needed:
			if String(k) not in needed:
				needed.append(String(k))
	if needed.is_empty():
		return
	for p in builder.pickups.duplicate():
		if is_instance_valid(p) and p.key_id in needed:
			builder.pickups.erase(p)
			p.queue_free()
	var pts := _room_points(false)
	pts.shuffle()
	var names := {"kelder": "de kelder", "begane_grond": "de begane grond", "eerste": "de eerste verdieping", "tweede": "de tweede verdieping"}
	for k: String in needed:
		var lv := k.trim_prefix("sleutel_")
		var placed := false
		for pt: Dictionary in pts:
			if builder.level_by_id(lv).size() > 0 and String(pt.level) != lv:
				continue
			if not _room_reachable(pt.room, float(pt.elev)):
				continue
			var spot := _surface_in_room(pt.room, float(pt.elev))
			if spot == Vector3.INF:
				continue
			var key := Pickup.new()
			key.key_id = k
			key.label = "Sleutel van %s" % String(names.get(lv, "het gebouw"))
			main.add_child(key)
			key.global_position = spot
			builder.pickups.append(key)
			print("SLEUTEL: %s in %s %s" % [k, room_label(pt.room), str(spot.round())])
			placed = true
			break
		if not placed:
			push_warning("Geen plek gevonden voor %s" % k)


## "lokaal 104", "de lerarenkamer", "de mediatheek".
static func room_label(room: Dictionary) -> String:
	var num := String(room.get("number", ""))
	if num != "":
		return "lokaal %s" % num
	var nm := String(room.get("name", "")).strip_edges()
	if nm != "":
		return "de %s" % nm.to_lower()
	match String(room.get("type", "")):
		"library":
			return "de mediatheek"
		"aula":
			return "de aula"
		"classroom":
			return "een lokaal"
	return "een lege kamer"


func _homework(teacher_name: String) -> void:
	player.slow_time = 25.0
	player.shake(0.4)
	Events.say("%s: \"Strafwerk.\" Je loopt een tijd lang trager." % teacher_name, 3.5)


func _game_over(teacher_name: String) -> void:
	over = true
	player.frozen = true
	var t: Teacher = null
	for tt in teachers:
		if is_instance_valid(tt) and tt.display_name == teacher_name:
			t = tt
	if t != null and t.monster:
		await jumpscare(t)
		hud.set_fade(1.0)
		Events.say("%s heeft je gepakt." % teacher_name, 3.0)
		await get_tree().create_timer(3.0).timeout
		get_tree().reload_current_scene()
		return
	if t != null:
		_face(t.global_position + Vector3.UP * 1.95)
	Sfx.play_at(player, "giant", player.global_position, 10.0, 0.6)
	Sfx.play_at(player, "crack", player.global_position, 4.0, 0.5)
	player.shake(1.0)
	await get_tree().create_timer(0.35).timeout
	hud.set_fade(1.0)
	Events.say("%s heeft je gepakt." % teacher_name, 4.0)
	await get_tree().create_timer(4.0).timeout
	get_tree().reload_current_scene()


## Schrikmoment: de camera rukt naar het monster, de kop vult het beeld met de bek wijd open,
## een harde gil, trillend beeld en storingsflitsen. Kort en hard; daarna zwart.
func jumpscare(t: Teacher, seconds := 1.15) -> void:
	player.frozen = true
	player.flashlight.visible = false
	t.state = Teacher.State.SCRIPTED
	t._has_target = false
	t.velocity = Vector3.ZERO
	t.collision_mask = 0
	t.set_physics_process(false)
	var body := t._body as MonsterBody
	t.hiding = false
	t.unfolding = false
	if body != null:
		body.set_unfold(1.0)
		body.counting = false
		body.reach = 0.0
		body.screaming = true
		body.agitated = 1.0
	var cam := player.camera
	var to := t.global_position - player.global_position
	to.y = 0.0
	if to.length() < 0.05:
		to = -player.global_transform.basis.z
	to = to.normalized()
	player.rotation.y = atan2(-to.x, -to.z)
	player.look_at_yaw_pitch(rad_to_deg(player.rotation.y), 4.0)
	t.rotation.y = atan2(to.x, to.z)
	# koud licht vanaf de camera recht op de kop, zodat bek en tanden scherp te zien zijn
	var lamp := SpotLight3D.new()
	lamp.light_color = Color(0.8, 0.86, 1.0)
	lamp.light_energy = 1.6
	lamp.spot_range = 3.5
	lamp.spot_angle = 28.0
	lamp.shadow_enabled = true
	main.add_child(lamp)
	var snd := AudioStreamPlayer.new()
	snd.stream = MonsterVoice.load_wav("monster_schrik")
	snd.volume_db = 4.0
	main.add_child(snd)
	if snd.stream != null:
		snd.play()
	hud.glitch(seconds)
	var t_left := seconds
	while t_left > 0.0:
		var dt := get_process_delta_time()
		t_left -= dt
		if body != null:
			body.face_target = cam.global_position
			body.animate(dt, 0.0)
			# de open bek midden in beeld, net ver genoeg voor de lens om scherp te blijven
			# (niet de nek): eerst op 0,8 m, dan een korte ruk naar 0,36 m
			var fwd := -cam.global_transform.basis.z
			var dist := 0.36 if t_left < seconds - 0.16 else 0.8
			var want := cam.global_position + fwd * dist
			t.global_position += (want - body.mouth_position()) * clampf(dt * 40.0, 0.0, 1.0)
			lamp.look_at_from_position(cam.global_position + cam.global_transform.basis.y * 0.05, body.mouth_position(), Vector3.UP)
		player.shake(1.2)
		await get_tree().process_frame
	lamp.queue_free()
	hud.set_fade(1.0)


## Kijkt elke seconde of het monster een docent kan opeten terwijl de speler het ziet.
func _try_eat() -> void:
	if eating or over or _eat_cooldown > 0.0:
		return
	var m: Teacher = null
	var humans: Array[Teacher] = []
	for t in teachers:
		if not is_instance_valid(t):
			continue
		if t.monster:
			m = t
		else:
			humans.append(t)
	# er blijft altijd minstens één docent over
	if m == null or humans.size() < 2:
		return
	if m.state == Teacher.State.CHASE or m.state == Teacher.State.SCRIPTED:
		return
	var space := player.get_world_3d().direct_space_state
	for t in humans:
		if t.state == Teacher.State.CHASE or t.state == Teacher.State.SCRIPTED:
			continue
		# Mevrouw Kraai is nodig voor de examenbril
		if t.bril and not look.bril_owned:
			continue
		if absf(t.global_position.y - m.global_position.y) > 1.5 or t.global_position.distance_to(m.global_position) > 14.0:
			continue
		if not _reachable(m.global_position, t.global_position, []):
			continue
		var d := t.global_position.distance_to(player.global_position)
		if d < 8.0 or d > 25.0:
			continue
		var q := PhysicsRayQueryParameters3D.create(player.camera.global_position, t.global_position + Vector3.UP * 1.3, 1)
		q.exclude = [player.get_rid(), t.get_rid()]
		if not space.intersect_ray(q).is_empty():
			continue
		eat(m, t)
		return


## Het monster grijpt een docent, tilt hem op en scheurt hem uiteen. Daarna is hij weg.
func eat(m: Teacher, t: Teacher) -> void:
	eating = true
	_eat_cooldown = float(main.settings.get("eat_every", 180.0))
	t.state = Teacher.State.SCRIPTED
	t._has_target = false
	var female := String(t.look_def.get("outfit", "")) == "dress"
	_one_shot_3d("docent_gil_vrouw" if female else "docent_gil_man", t.global_position + Vector3.UP * 1.6, 8.0, 70.0)
	# het monster stormt erop af
	m.scripted_speed = m.chase_speed * 1.25
	m.awareness = 0.0
	var arrived := [false]
	m.scripted_walk(t.global_position, func(): arrived[0] = true)
	var body := m._body as MonsterBody
	if body != null:
		body.agitated = 1.0
	var waited := 0.0
	while is_instance_valid(t) and is_instance_valid(m) and waited < 9.0 and not arrived[0] and m.global_position.distance_to(t.global_position) > 1.4:
		# de docent deinst achteruit en kijkt naar het monster
		var away := t.global_position - m.global_position
		away.y = 0.0
		t.rotation.y = atan2(away.x, away.z)
		await get_tree().physics_frame
		waited += get_physics_process_delta_time()
		m.go_to(t.global_position)
	if not is_instance_valid(t) or not is_instance_valid(m) or waited >= 9.0:
		if is_instance_valid(t):
			t.release()
		if is_instance_valid(m):
			m.scripted_speed = 0.0
			m.release()
		eating = false
		return
	# grijpen en optillen
	m._has_target = false
	m.state = Teacher.State.SCRIPTED
	m.velocity = Vector3.ZERO
	var to := t.global_position - m.global_position
	to.y = 0.0
	if to.length() > 0.05:
		m.rotation.y = atan2(-to.x, -to.z)
	t.set_physics_process(false)
	t.collision_layer = 0
	t.collision_mask = 0
	if body != null:
		body.open_jaw(1.2)
	var lift_to := m.global_position - m.global_transform.basis.z * 0.75 + Vector3.UP * 0.9
	var tw := create_tween()
	tw.tween_property(t, "global_position", lift_to, 0.45).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.parallel().tween_property(t, "rotation:x", -0.5, 0.45)
	await tw.finished
	if not is_instance_valid(t):
		eating = false
		return
	_one_shot_3d("monster_scheur", lift_to, 6.0, 45.0)
	if m._voice != null:
		m._voice.growl()
	var shake_t := 0.0
	var base_pos := t.global_position
	while shake_t < 2.2 and is_instance_valid(t):
		var dt := get_process_delta_time()
		shake_t += dt
		t.global_position = base_pos + Vector3(randf_range(-0.12, 0.12), randf_range(-0.1, 0.08), randf_range(-0.12, 0.12))
		t.rotation = Vector3(randf_range(-0.9, 0.3), t.rotation.y + randf_range(-0.2, 0.2), randf_range(-0.6, 0.6))
		if body != null and randf() < 0.1:
			body.open_jaw(1.2)
		await get_tree().process_frame
	# wat overblijft: een donkere plas en wat stukken op de vloer
	var floor_pos := m.global_position - m.global_transform.basis.z * 0.6
	_remains(floor_pos)
	if is_instance_valid(t):
		teachers.erase(t)
		t.queue_free()
	if is_instance_valid(m):
		m.scripted_speed = 0.0
		m.release()
		m.walk_away(6.0)
	eating = false


func _one_shot_3d(file_name: String, pos: Vector3, db: float, max_d: float) -> void:
	var p := AudioStreamPlayer3D.new()
	p.stream = MonsterVoice.load_wav(file_name)
	if p.stream == null:
		p.queue_free()
		return
	p.bus = "World"
	p.volume_db = db
	p.unit_size = 8.0
	p.max_distance = max_d
	main.add_child(p)
	p.global_position = pos
	p.finished.connect(p.queue_free)
	p.play()


func _remains(pos: Vector3) -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.16, 0.01, 0.015)
	mat.roughness = 0.08
	mat.clearcoat_enabled = true
	mat.clearcoat = 1.0
	var root := Node3D.new()
	root.add_to_group("debris")
	main.add_child(root)
	root.global_position = Vector3(pos.x, pos.y + 0.012, pos.z)
	var puddle := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.7
	cyl.bottom_radius = 0.7
	cyl.height = 0.01
	cyl.radial_segments = 14
	puddle.mesh = cyl
	puddle.material_override = mat
	puddle.scale = Vector3(1.0, 1.0, 0.7)
	puddle.rotation.y = randf() * TAU
	root.add_child(puddle)
	for i in 6:
		var bit := MeshInstance3D.new()
		var sm := SphereMesh.new()
		sm.radius = randf_range(0.03, 0.08)
		sm.height = sm.radius * 1.2
		bit.mesh = sm
		bit.material_override = mat
		bit.position = Vector3(randf_range(-0.9, 0.9), 0.02, randf_range(-0.9, 0.9))
		root.add_child(bit)


## Ligt dit punt buiten het schoolterrein (op straat)? Het terrein is het gebouw plus het
## plein eromheen; de poort in de tuinmuur komt daar ook op uit.
func _off_grounds(p: Vector3) -> bool:
	var bd: Array = builder.bounds
	if bd.size() < 4 or p.y < -1.0:
		return false
	var m := 4.0
	return p.x < float(bd[0]) - m or p.x > float(bd[2]) + m or p.z < float(bd[1]) - m or p.z > float(bd[3]) + m


func _on_escaped() -> void:
	if over:
		return
	over = true
	player.frozen = true
	hud.fade_to(1.0)
	Events.say("Je bent ontsnapt.", 6.0)
	await get_tree().create_timer(7.0).timeout
	get_tree().reload_current_scene()


# ---------------------------------------------------------------- spanning

func _process(delta: float) -> void:
	if player == null:
		return
	_gate_clock(delta)
	if hud != null:
		hud.set_gate_clock(gate_left if not over and not explore else -1.0)
	# ontsnapt: van het schoolterrein af, door de poort of de straat op
	if not over and not explore and not player.frozen and _off_grounds(player.global_position):
		var args: Variant = main.get("_args")
		if not (args is Dictionary and (args.has("shot") or args.has("title"))):
			Events.escaped.emit()
	_eat_cooldown = maxf(0.0, _eat_cooldown - delta)
	_eat_tick -= delta
	if _eat_tick <= 0.0:
		_eat_tick = 1.0
		_try_eat()
	if _route_guard > 0.0:
		if _route_guard < 1e8:
			_route_guard = maxf(0.0, _route_guard - delta)
		_guard_tick -= delta
		if _guard_tick <= 0.0:
			_guard_tick = 0.5
			_enforce_route()
	var target := 0.0
	var shake := 0.0
	for t in teachers:
		if not is_instance_valid(t):
			continue
		var d := t.global_position.distance_to(player.global_position)
		if t.state == Teacher.State.CHASE:
			target = maxf(target, clampf(1.0 - d / 18.0, 0.3, 1.0))
		if t.monster and t.state == Teacher.State.CHASE:
			target = maxf(target, clampf(1.0 - d / 25.0, 0.5, 1.0))
			# vlak achter je: het beeld trilt mee met zijn stappen
			if d < 9.0:
				shake = maxf(shake, (1.0 - d / 9.0) * 0.35)
		if t.giant and d < 30.0:
			var near := 1.0 - d / 30.0
			target = maxf(target, near)
			# het beeld schudt bij elke stap (zie Teacher._footstep), niet de hele tijd
	_tension = move_toward(_tension, target, delta * 0.6)
	var chasing := false
	for t in teachers:
		if is_instance_valid(t) and t.state == Teacher.State.CHASE:
			chasing = true
	_chase = move_toward(_chase, 1.0 if chasing else 0.0, delta * (1.5 if chasing else 0.35))
	_update_fear(delta)
	_light_events(delta)
	_closet_visits(delta)
	# rust is zacht (de speeldoos ver weg net hoorbaar); de spanning sluipt erin als je hart al bonst
	_set_music("rust", lerpf(-17.0, -32.0, maxf(maxf(_tension, _chase), fear * 0.6)))
	var tense := maxf(_tension * 1.4, (fear - 0.4) * 1.3)
	_set_music("spanning", lerpf(-40.0, -13.0, clampf(tense, 0.0, 1.0) * (1.0 - _chase * 0.5)))
	_set_music("jacht", lerpf(-50.0, -8.0, _chase))
	if shake > 0.0:
		player.shake(shake)


## Angst: hoe dichter het monster (door een vloer heen telt het als verder weg), hoe banger.
## Jaagt het, dan is de angst bijna vol. Angst stijgt sneller dan hij zakt.
func _update_fear(delta: float) -> void:
	var target := 0.0
	if not over and not explore:
		for t in teachers:
			if not is_instance_valid(t) or not t.monster:
				continue
			var d := t.global_position.distance_to(player.global_position)
			if absf(t.global_position.y - player.global_position.y) > 3.0:
				d *= 1.5
			var near := clampf((FEAR_FAR - d) / (FEAR_FAR - FEAR_NEAR), 0.0, 1.0)
			var f := near * near * (3.0 - 2.0 * near)
			if t.state == Teacher.State.CHASE:
				f = maxf(f, 0.85)
			elif t.state == Teacher.State.INVESTIGATE:
				f = minf(1.0, f + 0.12 * near)
			elif t.hiding:
				# een kind dat staat te tellen: je hart slaat pas op hol als het zich openvouwt
				f *= 0.4
			elif t._voice != null and t._voice.hush > 0.0:
				f *= 0.15
			if t.unfolding:
				f = 1.0
			target = maxf(target, f)
	# zakken gaat trager dan stijgen, maar niet zo traag dat je hart nog bonst als het al weg is: in
	# een kast is je hartslag het enige waaraan je merkt dat het vertrekt
	fear = move_toward(fear, target, delta * (0.2 if target > fear else 0.09))
	var ex := 0.0
	if not explore:
		ex = 1.0 - clampf(player.stamina / maxf(1.0, player.stamina_max), 0.0, 1.0)
		if player.exhausted:
			ex = 1.0
	_exertion = move_toward(_exertion, ex, delta * (0.6 if ex > _exertion else 0.12))
	if over:
		_body_sounds.stop()
		return
	_body_sounds.update(delta, fear, _exertion, player.hidden_in != null)


func _set_music(layer: String, db: float) -> void:
	var mp: AudioStreamPlayer = _music.get(layer)
	if mp != null:
		mp.volume_db = db if db > -39.5 else -80.0


func _music_stream(file_name: String) -> AudioStream:
	return MonsterVoice.load_wav(file_name, true)


## Hele bestand als naadloze lus (loop_end telt in frames, ook bij stereo).
static func loop_whole(w: AudioStreamWAV) -> void:
	w.loop_mode = AudioStreamWAV.LOOP_FORWARD
	w.loop_begin = 0
	w.loop_end = w.data.size() / (2 * (2 if w.stereo else 1))


# ---------------------------------------------------------------- de poort

## Vanaf nu loopt de tijd: na seconds is de poort dicht. Een klok slaat en zegt hoe lang nog.
func start_gate_clock(seconds: float) -> void:
	if explore or builder.gate == null:
		return
	gate_left = seconds
	_gate_said.clear()
	_toll(3)
	Events.say("Ergens slaat een klok. Over %s gaat de poort naar de straat dicht." % _minutes_text(seconds), 5.0)


func _minutes_text(seconds: float) -> String:
	var m := int(round(seconds / 60.0))
	return "een minuut" if m <= 1 else "%d minuten" % m


func _gate_clock(delta: float) -> void:
	if gate_left < 0.0 or over or explore or builder == null or builder.gate == null:
		return
	gate_left -= delta
	for mark: float in [600.0, 300.0, 120.0]:
		if gate_left <= mark and not _gate_said.has(mark):
			_gate_said[mark] = true
			_toll(1)
			Events.say("De klok slaat. Nog %s, dan gaat de poort dicht." % _minutes_text(mark), 4.0)
	if gate_left <= GATE_CLOSING:
		if not _gate_said.has("dicht"):
			_gate_said["dicht"] = true
			_toll(2)
			Events.say("De poort gaat dicht. Nog een minuut.", 4.0)
		builder.gate.set_open(maxf(0.0, gate_left) / GATE_CLOSING)
		# het hek piept en kraakt terwijl het dichtdraait
		_gate_creak -= delta
		if _gate_creak <= 0.0:
			_gate_creak = randf_range(1.2, 2.4)
			Sfx.play_at(player, "creak", builder.gate.center(), 4.0, randf_range(0.45, 0.6), 60.0)
	if gate_left <= 0.0:
		gate_left = -1.0
		builder.gate.set_open(0.0)
		Sfx.play_at(player, "metal_heavy", builder.gate.center(), 10.0, 0.55, 80.0)
		Sfx.play_at(player, "bell", builder.gate.center(), 6.0, 0.5, 200.0)
		_gate_shut()


## Een klok in de verte: count slagen.
func _toll(count: int) -> void:
	for k in count:
		get_tree().create_timer(k * 1.6).timeout.connect(func():
			if is_instance_valid(player) and player.is_inside_tree():
				Sfx.play_at(player, "bell", player.global_position + Vector3(30, 20, -40), 0.0, 0.42, 400.0))


## De poort is dicht en je bent er niet uit: het monster komt je halen (schrikmoment).
func _gate_shut() -> void:
	if over:
		return
	over = true
	Events.say("De poort is dicht.", 2.5)
	player.shake(0.4)
	await get_tree().create_timer(2.2).timeout
	player.frozen = true
	var m: Teacher = null
	for t in teachers:
		if is_instance_valid(t) and t.monster:
			m = t
	if m == null:
		# nog geen monster in het gebouw: dan is het er nu
		for who in characters:
			if bool(characters[who].get("monster", false)):
				m = _spawn(characters[who], player.global_position - player.global_transform.basis.z * 2.0)
	if m != null:
		await jumpscare(m)
	hud.set_fade(1.0)
	Events.say("Je bent niet op tijd buiten gekomen.", 4.0)
	await get_tree().create_timer(4.0).timeout
	get_tree().reload_current_scene()


## Testhulp: --navprobe=x,y,z/x,y,z;... drukt per paar af waar het pad eindigt.
var _probed := false


func _nav_probe() -> void:
	if _probed:
		return
	_probed = true
	for a in OS.get_cmdline_user_args():
		if not String(a).begins_with("--navprobe="):
			continue
		var map := player.get_world_3d().navigation_map
		for pair in String(a).trim_prefix("--navprobe=").split(";"):
			var ab := pair.split("/")
			var pa := ab[0].split_floats(",")
			var pb := ab[1].split_floats(",")
			var va := NavigationServer3D.map_get_closest_point(map, Vector3(pa[0], pa[1], pa[2]))
			var vb := NavigationServer3D.map_get_closest_point(map, Vector3(pb[0], pb[1], pb[2]))
			var path := NavigationServer3D.map_get_path(map, va, vb, true)
			print("NAVPROBE %s -> %s: start %s doel %s eind %s" % [ab[0], ab[1], str(va.snapped(Vector3.ONE * 0.1)), str(vb.snapped(Vector3.ONE * 0.1)), "geen" if path.is_empty() else str(path[path.size() - 1].snapped(Vector3.ONE * 0.1))])
