class_name Door
extends Node3D
## Deur uit building.json. Gewone deuren gaan open met E; een deur met "kickable"
## trap je in (meerdere trappen, kost stamina, maakt veel lawaai).
## Een deur met "key" gaat open zodra de speler die sleutel heeft. Een deur met "keys" (lijst)
## gaat pas open als de speler al die sleutels heeft (uitgangen: alle sleutels van het gebouw).
## Een uitgang ("exit") leidt naar buiten; ontsnapt ben je pas op straat of door de poort.
##
## Dubbele deuren ("double": true) hebben twee bladen. "hinge" (start of end) zet het scharnier
## aan de lage of hoge kant, "swing" (1 of -1) laat de deur altijd naar dezelfde kant draaien;
## zonder "swing" draait hij van degene af die hem opent.
##
## Op slot doen: met de sleutel van de deur (of de loper) doet de speler met L een gewone deur
## op slot. Docenten kunnen er dan niet door: ze rammelen aan de klink en lopen om.
## Het monster ramt de deur na een paar seconden uit de hengsels.
##   locked_by_player          deur is door de speler op slot gedaan
##   is_passable_for(teacher)  mag deze docent (of het monster) er nu door?
##   bash(strength)            het monster ramt de deur; strength in seconden rammen
##
## Het monster opent uit zichzelf alleen deuren tussen gangen, hallen en trappenhuizen
## ("monster_route", gezet door de regie). Een dichte deur naar een lokaal of kamer laat het
## dicht: het blijft ervoor staan luisteren. Alleen als het je achterna zit of je erachter
## hoort, ramt het hem open (monster_force). Een deur die je open laat staan, is open.
##
## Tijdens het draaien botst het blad niet (je raakte er anders klem achter of tegenaan);
## het gaat pas weer botsen als er niemand meer in de weg staat.

## Sleutel die op elke gewone deur past om hem op slot te doen (niet op uitgangen).
const MASTER_KEY := "loper"

var id := ""
var label := "Deur"
var locked := false
var kickable := false
var kicks_left := 3
var key_id := ""
var locked_message := "Op slot."
## Uitgang naar buiten (alleen voor de melding; ontsnappen regelt de regie op straat).
var exit := false
## Alle sleutels die nodig zijn; leeg = alleen key_id.
var keys_needed: Array = []
var _outside_said := false
var width := 1.0
var height := 2.15
var wall_depth := 0.5
var is_open := false
var broken := false
var material: Material
var double := false
## -1 = scharnier aan lokale -x, 1 = aan lokale +x (enkele deur).
var hinge_sign := -1.0
## 0 = van de opener af, 1 = naar lokale -z, -1 = naar lokale +z.
var swing := 0
var locked_by_player := false
## Deur tussen twee looproutes (gang, hal, trappenhuis): het monster mag hem zelf openen.
var monster_route := false
## Botsing van de bladen staat uit tot niemand er meer in staat.
var _ghost := false
var _forcing := false
## Uiterlijk, zoals op de foto's van het gebouw:
##   lokaal    crème, 2 x 2 glas boven, twee panelen onder (alle gewone lokaaldeuren)
##   voordeur  groen, 2 x 2 glas, lichtgroene panelen, messing klink, deurdranger
##   admin     groene dubbele deur met 2 x 3 glas per blad (administratie)
##   zwart     dichte zwarte deur met vier panelen (dramalokaal)
##   glas      glazen deur in een smal stalen kozijn ("style": "glas" of "glass", of "glass": true)
## "style" in building.json gaat voor; anders volgt het uit het materiaal en "exit".
var style := "lokaal"
## Hoogte van een recht bovenlicht boven de deur (het glas zelf maakt de bouwer).
var transom := 0.0
## Rondboognis boven de deur (lokaaldeuren aan een gang).
var arch_niche := false
## Materiaal van de panelen (lichter groen bij groene deuren); null = hetzelfde als het blad.
var panel_material: Material = null
static var _mats := {}
static var _mesh_cache := {}

var _leaves: Array = []   # per blad: {hinge, body, mesh, size, sign}
var _hinge: Node3D
var _panel_body: StaticBody3D
var _panel_mesh: MeshInstance3D
var _cooldown := 0.0
var _busy := false
var _panel_size := Vector3.ONE
var _thuds := 0
var _kicks_total := 4
var _damage := 0
var _rattle_cd := 0.0
var _bash := 0.0
var _bash_need := 8.0
var _bash_fx_cd := 0.0
var _basher: Node3D = null


func setup(def: Dictionary, defaults: Dictionary, wall_t: float, mat: Material) -> void:
	id = String(def.get("id", "deur"))
	label = String(def.get("label", "Deur"))
	locked = bool(def.get("locked", false))
	kickable = bool(def.get("kickable", false))
	kicks_left = int(def.get("kicks", 4))
	_kicks_total = kicks_left
	key_id = String(def.get("key", ""))
	keys_needed = def.get("keys", [])
	locked_message = String(def.get("locked_message", locked_message))
	exit = bool(def.get("exit", false))
	width = float(def.get("width", defaults.get("door_width", 1.0)))
	height = float(def.get("height", defaults.get("door_height", 2.15)))
	wall_depth = float(def.get("frame_depth", wall_t * 2.0))
	material = mat
	transom = float(def.get("transom", 0.0))
	arch_niche = bool(def.get("arch_niche", false))
	var mat_name := String(def.get("material", ""))
	if def.has("style"):
		style = String(def["style"])
	elif mat_name == "deur_groen" or exit:
		style = "voordeur"
	elif mat_name.contains("glas") or bool(def.get("glass", false)):
		style = "glas"
	if style in ["glass", "glazen"]:
		style = "glas"
	elif style in ["glas_2x2", "creme", "crème"]:
		style = "lokaal"
	elif style in ["black", "dicht_zwart"]:
		style = "zwart"
	double = bool(def.get("double", false)) and not kickable
	# lage kant: links (-x) bij axis x; bij axis z draait de deur 90 graden en is de lage kant lokaal +x
	var low := -1.0 if String(def.get("axis", "x")) != "z" else 1.0
	hinge_sign = low if String(def.get("hinge", "start")) != "end" else -low
	if def.has("swing"):
		swing = 1 if float(def.get("swing", 1)) >= 0.0 else -1
	_bash_need = randf_range(6.0, 10.0)


func _ready() -> void:
	_build_frame()
	if double:
		_add_leaf(-1.0, width * 0.5)
		_add_leaf(1.0, width * 0.5)
	else:
		_add_leaf(hinge_sign, width)
	_hinge = _leaves[0].hinge
	_panel_body = _leaves[0].body
	_panel_mesh = _leaves[0].mesh
	_panel_size = _leaves[0].size


## Een deurblad met het scharnier aan lokale x = hs * width / 2.
func _add_leaf(hs: float, leaf_w: float) -> void:
	var hinge := Node3D.new()
	hinge.position = Vector3(hs * width * 0.5, 0, 0)
	add_child(hinge)
	var body := StaticBody3D.new()
	body.position = Vector3(-hs * leaf_w * 0.5, height * 0.5, 0)
	body.set_meta("interactable", self)
	# laag 2: de speler botst ertegen, docenten en het navigatienet niet (docenten hebben de sleutels)
	body.collision_layer = 2
	hinge.add_child(body)
	var gap := 0.04 if not double else 0.03
	var size := Vector3(leaf_w - gap, height - 0.02, 0.05)
	var mi := MeshInstance3D.new()
	mi.mesh = _door_mesh(size, -hs)
	body.add_child(mi)
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	cs.shape = shape
	body.add_child(cs)
	_leaves.append({"hinge": hinge, "body": body, "mesh": mi, "size": size, "sign": hs})


## Gedeelde materialen voor glas, beslag en kozijn (één keer voor alle deuren).
static func _shared(kind: String) -> Material:
	if _mats.has(kind):
		return _mats[kind]
	var m := StandardMaterial3D.new()
	match kind:
		"glass":
			m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			m.albedo_color = Color(0.5, 0.58, 0.62, 0.22)
			m.roughness = 0.05
			m.metallic = 0.3
			m.cull_mode = BaseMaterial3D.CULL_DISABLED
		"brass":
			m.albedo_color = Color(0.72, 0.6, 0.34)
			m.metallic = 0.9
			m.roughness = 0.3
		"steel":
			m.albedo_color = Color(0.62, 0.64, 0.66)
			m.metallic = 0.8
			m.roughness = 0.35
		"dark":
			m.albedo_color = Color(0.12, 0.12, 0.12)
			m.roughness = 0.5
		_:
			m.albedo_color = Color(0.9, 0.89, 0.84)
			m.roughness = 0.55
	_mats[kind] = m
	return m


## Het deurblad volgens de stijl (zie bovenaan), als één mesh met vier oppervlakken: hout,
## panelen, glas en beslag. Dezelfde maat en stijl delen één mesh.
func _door_mesh(size: Vector3, knob_side: float) -> ArrayMesh:
	var key := "%s|%.3f|%.3f|%d|%d|%d" % [style, size.x, size.y, int(knob_side), material.get_instance_id() if material else 0, panel_material.get_instance_id() if panel_material else 0]
	if _mesh_cache.has(key):
		return _mesh_cache[key]
	var wood := SurfaceTool.new()
	var panel := SurfaceTool.new()
	var glass := SurfaceTool.new()
	var metal := SurfaceTool.new()
	for st: SurfaceTool in [wood, panel, glass, metal]:
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var used := {}
	var box := func(st: SurfaceTool, pos: Vector3, s: Vector3) -> void:
		used[st] = true
		var bm := BoxMesh.new()
		bm.size = s
		st.append_from(bm, 0, Transform3D(Basis(), pos))
	var w := size.x
	var h := size.y
	var t := size.z
	var y0 := -h * 0.5
	if style == "glas":
		# glazen deur: smal kozijn van aluminium rondom, één grote ruit, stang als greep
		var f := 0.07
		box.call(metal, Vector3(-w * 0.5 + f * 0.5, 0, 0), Vector3(f, h, t))
		box.call(metal, Vector3(w * 0.5 - f * 0.5, 0, 0), Vector3(f, h, t))
		box.call(metal, Vector3(0, h * 0.5 - f * 0.5, 0), Vector3(w - 2 * f, f, t))
		box.call(metal, Vector3(0, y0 + 0.11, 0), Vector3(w - 2 * f, 0.22, t))
		box.call(glass, Vector3(0, 0.05, 0), Vector3(w - 2 * f, h - 0.29, 0.012))
		for sgn: float in [-1.0, 1.0]:
			box.call(metal, Vector3(knob_side * (w * 0.5 - 0.14), 0.0, sgn * 0.06), Vector3(0.03, 0.9, 0.03))
	elif style == "zwart":
		# dicht blad met vier verdiepte panelen, geen glas
		box.call(wood, Vector3.ZERO, Vector3(w, h, t))
		var pw2 := (w - 0.11 * 3.0) * 0.5
		for row: float in [-1.0, 1.0]:
			var py := row * h * 0.22 + 0.02
			var ph := h * 0.36
			for k: float in [-1.0, 1.0]:
				var cx := k * (pw2 * 0.5 + 0.055)
				for sgn: float in [-1.0, 1.0]:
					box.call(panel, Vector3(cx, py, sgn * (t * 0.5 + 0.002)), Vector3(pw2 - 0.06, ph - 0.06, 0.006))
					box.call(wood, Vector3(cx, py - ph * 0.5, sgn * (t * 0.5 + 0.006)), Vector3(pw2 + 0.02, 0.03, 0.012))
					box.call(wood, Vector3(cx, py + ph * 0.5, sgn * (t * 0.5 + 0.006)), Vector3(pw2 + 0.02, 0.03, 0.012))
		var kx2 := knob_side * (w * 0.5 - 0.075)
		for sgn: float in [-1.0, 1.0]:
			box.call(metal, Vector3(kx2, y0 + 0.98, sgn * (t * 0.5 + 0.005)), Vector3(0.045, 0.2, 0.01))
			box.call(metal, Vector3(kx2 - knob_side * 0.05, y0 + 1.02, sgn * (t * 0.5 + 0.035)), Vector3(0.12, 0.022, 0.022))
	else:
		var green := style in ["voordeur", "admin"]
		var cols := 2
		var rows := 3 if style == "admin" else 2
		var stile := 0.11 if w > 0.7 else 0.08
		var top_rail := 0.11
		var mid := y0 + h * (0.46 if green else 0.5)
		var mid_rail := 0.16
		var bottom := 0.22
		# onderste deel dicht, met panelen; bovenste deel stijlen en glas in roeden
		box.call(wood, Vector3(0, (y0 + mid + mid_rail * 0.5) * 0.5, 0), Vector3(w, mid + mid_rail * 0.5 - y0, t))
		var g0 := mid + mid_rail * 0.5
		var g1 := h * 0.5 - top_rail
		box.call(wood, Vector3(-w * 0.5 + stile * 0.5, (g0 + g1) * 0.5, 0), Vector3(stile, g1 - g0, t))
		box.call(wood, Vector3(w * 0.5 - stile * 0.5, (g0 + g1) * 0.5, 0), Vector3(stile, g1 - g0, t))
		box.call(wood, Vector3(0, h * 0.5 - top_rail * 0.5, 0), Vector3(w, top_rail, t))
		var gw := w - stile * 2.0
		box.call(glass, Vector3(0, (g0 + g1) * 0.5, 0), Vector3(gw, g1 - g0, 0.01))
		for i in range(1, cols):
			box.call(wood, Vector3(-gw * 0.5 + gw * i / cols, (g0 + g1) * 0.5, 0), Vector3(0.045, g1 - g0, t * 0.8))
		for j in range(1, rows):
			box.call(wood, Vector3(0, g0 + (g1 - g0) * j / rows, 0), Vector3(gw, 0.045, t * 0.8))
		# glaslatten rond het glas (beide kanten)
		for sgn: float in [-1.0, 1.0]:
			box.call(wood, Vector3(0, g0 + 0.012, sgn * t * 0.45), Vector3(gw, 0.025, 0.012))
			box.call(wood, Vector3(0, g1 - 0.012, sgn * t * 0.45), Vector3(gw, 0.025, 0.012))
		# twee verdiepte panelen naast elkaar, met een lijst eromheen
		var p0 := y0 + bottom
		var p1 := mid - mid_rail * 0.5
		var pw := (w - stile * 3.0) * 0.5
		for k: float in [-1.0, 1.0]:
			var cx := k * (pw * 0.5 + stile * 0.5)
			for sgn: float in [-1.0, 1.0]:
				box.call(panel, Vector3(cx, (p0 + p1) * 0.5, sgn * (t * 0.5 + 0.002)), Vector3(pw - 0.06, p1 - p0 - 0.06, 0.006))
				box.call(wood, Vector3(cx, p0, sgn * (t * 0.5 + 0.006)), Vector3(pw + 0.02, 0.03, 0.012))
				box.call(wood, Vector3(cx, p1, sgn * (t * 0.5 + 0.006)), Vector3(pw + 0.02, 0.03, 0.012))
				box.call(wood, Vector3(cx - pw * 0.5, (p0 + p1) * 0.5, sgn * (t * 0.5 + 0.006)), Vector3(0.03, p1 - p0, 0.012))
				box.call(wood, Vector3(cx + pw * 0.5, (p0 + p1) * 0.5, sgn * (t * 0.5 + 0.006)), Vector3(0.03, p1 - p0, 0.012))
		# klink met schild aan beide kanten, en bij groene deuren een deurdranger bovenaan
		var kx := knob_side * (w * 0.5 - 0.075)
		var ky := y0 + 1.02
		for sgn: float in [-1.0, 1.0]:
			box.call(metal, Vector3(kx, ky - 0.04, sgn * (t * 0.5 + 0.005)), Vector3(0.045, 0.2, 0.01))
			box.call(metal, Vector3(kx - knob_side * 0.05, ky, sgn * (t * 0.5 + 0.035)), Vector3(0.12, 0.022, 0.022))
			box.call(metal, Vector3(kx, ky, sgn * (t * 0.5 + 0.02)), Vector3(0.022, 0.022, 0.035))
		if green:
			box.call(metal, Vector3(-knob_side * (w * 0.5 - 0.22), h * 0.5 - 0.07, -t * 0.5 - 0.03), Vector3(0.3, 0.06, 0.06))
	var mesh := ArrayMesh.new()
	var leaf_mat: Material = _shared("dark") if style == "zwart" else material
	var mats: Array = [leaf_mat, panel_material if panel_material else leaf_mat, _shared("glass"), _shared("steel" if style in ["glas", "zwart"] else "brass")]
	var tools := [wood, panel, glass, metal]
	for i in tools.size():
		if not used.has(tools[i]):
			continue
		# een SurfaceTool zonder geometrie geeft een lege array (of null op de plek van de
		# hoekpunten): eerst controleren, dan pas omzetten
		var arrays := (tools[i] as SurfaceTool).commit_to_arrays()
		if arrays.size() <= Mesh.ARRAY_VERTEX or arrays[Mesh.ARRAY_VERTEX] == null:
			continue
		var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		if verts.is_empty():
			continue
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		mesh.surface_set_material(mesh.get_surface_count() - 1, mats[i])
	_mesh_cache[key] = mesh
	return mesh


## Kozijn met architraaf aan beide kanten; bij een bovenlicht loopt het door tot boven het glas.
## Lokaaldeuren in een gang krijgen erboven een rondboognis, zoals op de foto's.
func _build_frame() -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var d := wall_depth + 0.04
	var top := height + transom
	var add := func(size: Vector3, pos: Vector3, basis := Basis()) -> void:
		var b := BoxMesh.new()
		b.size = size
		st.append_from(b, 0, Transform3D(basis, pos))
	add.call(Vector3(0.08, top + 0.08, d), Vector3(-width * 0.5 - 0.04, (top + 0.08) * 0.5, 0))
	add.call(Vector3(0.08, top + 0.08, d), Vector3(width * 0.5 + 0.04, (top + 0.08) * 0.5, 0))
	add.call(Vector3(width + 0.16, 0.08, d), Vector3(0, top + 0.04, 0))
	if wall_depth > 0.2:
		# architraaf: platte lijst rond de opening op beide muurvlakken
		for sgn: float in [-1.0, 1.0]:
			var z := sgn * (wall_depth * 0.5 + 0.012)
			add.call(Vector3(0.1, top + 0.14, 0.024), Vector3(-width * 0.5 - 0.11, (top + 0.14) * 0.5, z))
			add.call(Vector3(0.1, top + 0.14, 0.024), Vector3(width * 0.5 + 0.11, (top + 0.14) * 0.5, z))
			add.call(Vector3(width + 0.42, 0.12, 0.03), Vector3(0, top + 0.1, z))
			if arch_niche:
				# rondboog boven de deur: een lijst langs een halve cirkel
				var r := width * 0.5 + 0.16
				var cy := top + 0.16
				var segs := 12
				for k in segs:
					var a0 := PI * k / segs
					var a1 := PI * (k + 1) / segs
					var p0 := Vector2(cos(a0), sin(a0)) * r
					var p1 := Vector2(cos(a1), sin(a1)) * r
					var m := (p0 + p1) * 0.5
					add.call(Vector3((p1 - p0).length() + 0.01, 0.08, 0.03), Vector3(m.x, cy + m.y, z), Basis(Vector3(0, 0, 1), atan2(p1.y - p0.y, p1.x - p0.x)))
	var mi := MeshInstance3D.new()
	mi.mesh = st.commit()
	mi.material_override = _shared("frame")
	add_child(mi)


func _process(delta: float) -> void:
	if _ghost and not _busy and not _leaf_blocked():
		_set_solid(true)
	_cooldown = maxf(0.0, _cooldown - delta)
	_rattle_cd = maxf(0.0, _rattle_cd - delta)
	_bash_fx_cd = maxf(0.0, _bash_fx_cd - delta)
	# zonder nieuw rammen zakt de schade langzaam terug (de deur blijft wel beschadigd)
	_bash = maxf(0.0, _bash - delta * 0.15)


# ---------------------------------------------------------------- speler

## Past de speler een sleutel om deze deur op slot te doen?
func can_player_lock(player: Node) -> bool:
	if broken or exit or kickable or locked or not player.has_method("has_key"):
		return false
	return (key_id != "" and player.has_key(key_id)) or player.has_key(MASTER_KEY)


func get_prompt(player: Node) -> String:
	if broken:
		return ""
	if locked_by_player:
		return "Van het slot halen"
	if locked:
		if _player_can_unlock(player):
			return "Ontgrendelen"
		if not keys_needed.is_empty():
			return "Op slot   sleutels %d van %d" % [_keys_held(player), keys_needed.size()]
		if kickable:
			# voortgang: gevulde en lege bolletjes
			var done := _kicks_total - kicks_left
			return "Intrappen   " + "●".repeat(done) + "○".repeat(kicks_left)
		return "Op slot"
	var base := "Sluiten" if is_open else "Openen"
	if can_player_lock(player):
		base += "      L   op slot"
	return base


func interact(player: Node) -> void:
	if broken or _busy:
		return
	if locked_by_player:
		set_player_lock(false)
		return
	if locked:
		if _player_can_unlock(player):
			locked = false
			Sfx.play_at(self, "key", global_position + Vector3.UP, -6.0, 0.8)
			_swing(true, player)
			_outside_hint()
			return
		if not keys_needed.is_empty():
			Sfx.play_at(self, "latch", global_position + Vector3.UP, -4.0, randf_range(0.8, 1.0))
			Events.make_noise(global_position, 4.0)
			Events.say("Op slot. Je hebt alle sleutels nodig: %d van %d." % [_keys_held(player), keys_needed.size()], 2.6)
			return
		if kickable:
			kick(player)
		else:
			Sfx.play_at(self, "latch", global_position + Vector3.UP, -4.0, randf_range(0.8, 1.0))
			Events.make_noise(global_position, 4.0)
			Events.say(locked_message, 2.2)
		return
	_swing(not is_open, player)
	if is_open:
		_outside_hint()


## Kan de speler deze deur van het slot halen?
func _player_can_unlock(player: Node) -> bool:
	if not player.has_method("has_key"):
		return false
	if not keys_needed.is_empty():
		return _keys_held(player) >= keys_needed.size()
	return key_id != "" and player.has_key(key_id)


func _keys_held(player: Node) -> int:
	var n := 0
	for k in keys_needed:
		if player.has_key(String(k)):
			n += 1
	return n


func _outside_hint() -> void:
	if exit and not _outside_said:
		_outside_said = true
		Events.say("Buiten. Nu door de poort of de straat op.", 4.0)


## L: op slot of van het slot. Staat de deur open, dan gaat hij eerst dicht.
func toggle_player_lock(player: Node) -> void:
	if broken:
		return
	if locked_by_player:
		set_player_lock(false)
		return
	if not can_player_lock(player):
		if not locked and not exit and not kickable:
			Events.say("Je hebt geen sleutel van deze deur.", 2.0)
		return
	if is_open:
		if _busy:
			return
		_swing(false, player)
		await get_tree().create_timer(0.75).timeout
		if not is_instance_valid(self) or broken or is_open:
			return
	set_player_lock(true)


func set_player_lock(on: bool) -> void:
	locked_by_player = on
	# op slot: de bladen blokkeren ook docenten (laag 1); open: alleen de speler (laag 2)
	_set_solid(not _ghost)
	Sfx.play_at(self, "key", global_position + Vector3.UP, -4.0, 0.75 if on else 0.9)
	Events.make_noise(global_position, 2.5)
	Events.say("Deur op slot." if on else "Deur van het slot.", 1.6)


# ---------------------------------------------------------------- docenten en monster

## Mag deze docent er nu door? Een door de speler op slot gedane deur houdt mensen tegen;
## het monster ook, tot het de deur eruit heeft geramd.
func is_passable_for(_teacher: Node) -> bool:
	return broken or not locked_by_player


## Een docent loopt erdoor: de deur zwaait open en valt later weer dicht.
## Zit hij op slot (door de speler), dan rammelt een docent aan de klink en ramt het monster.
func teacher_pass(teacher: Node3D) -> void:
	# een deur die echt op slot zit (de uitgangen) gaat voor niemand open: anders zwaaide hij open
	# zodra het monster erlangs liep, en was je zonder sleutels buiten
	if broken or _busy or is_open or locked:
		return
	if locked_by_player:
		var is_monster: Variant = teacher.get("monster") if teacher != null else null
		if is_monster != null and bool(is_monster):
			_basher = teacher
			bash(0.25)
		else:
			_rattle()
		return
	_swing(true, teacher)
	await get_tree().create_timer(2.5).timeout
	if is_instance_valid(self) and not broken and is_open:
		_swing(false, teacher)


## Het monster wil erdoor (het zit je achterna of hoort je erachter): een paar klappen tegen
## de deur, dan vliegt hij open. Een deur die je op slot deed, ramt het eruit (bash).
func monster_force(monster: Node3D) -> void:
	if broken or is_open or _busy or _forcing or locked:
		return
	if locked_by_player:
		_basher = monster
		bash(0.25)
		return
	_forcing = true
	for k in 2:
		Sfx.play_at(self, "kick", global_position + Vector3.UP, 2.0 + k * 3.0, randf_range(0.6, 0.75), 45.0)
		Events.make_noise(global_position, 12.0)
		_jolt(4.0 + k * 3.0)
		await get_tree().create_timer(randf_range(0.45, 0.7)).timeout
		if not is_instance_valid(self) or broken or is_open:
			_forcing = false
			return
	_forcing = false
	_busy = false
	_swing(true, monster)


func _rattle() -> void:
	if _rattle_cd > 0.0:
		return
	_rattle_cd = randf_range(0.9, 1.6)
	Sfx.play_at(self, "latch", global_position + Vector3.UP, -2.0, randf_range(0.75, 0.95), 25.0)
	_jolt(1.2)


## Het monster ramt de deur. Na in totaal 6 tot 10 seconden rammen vliegt hij eruit.
func bash(strength: float) -> void:
	if broken or not locked_by_player:
		return
	_bash += strength
	if _bash_fx_cd <= 0.0:
		_bash_fx_cd = randf_range(0.55, 0.9)
		var heavy := clampf(_bash / _bash_need, 0.0, 1.0)
		Sfx.play_at(self, "kick", global_position + Vector3.UP, 4.0 + heavy * 4.0, randf_range(0.6, 0.75), 45.0)
		if heavy > 0.4:
			Sfx.play_at(self, "crack", global_position + Vector3.UP, -4.0 + heavy * 6.0, randf_range(0.8, 1.0), 35.0)
		Events.make_noise(global_position, 18.0)
		_jolt(3.0 + heavy * 5.0)
		if heavy > 0.5 and randf() < 0.5:
			_add_crack()
	if _bash >= _bash_need:
		_break_open(_basher if is_instance_valid(_basher) else null)


## Het blad schokt even in de sponning.
func _jolt(deg: float) -> void:
	for leaf in _leaves:
		var h: Node3D = leaf.hinge
		if not is_instance_valid(h):
			continue
		var base := h.rotation_degrees.y
		var tw := create_tween()
		tw.tween_property(h, "rotation_degrees:y", base + deg * float(leaf.sign), 0.05)
		tw.tween_property(h, "rotation_degrees:y", base, 0.12)


# ---------------------------------------------------------------- botsing van het blad

## Bladen wel of niet laten botsen. Uit: de interactiestraal (laag 4 doet niet mee) vindt de
## deur nog wel, want de straal van de speler kijkt ook naar laag 2 en 4; daarom blijft laag 4.
func _set_solid(on: bool) -> void:
	_ghost = not on
	var layer := ((1 | 2) if locked_by_player else 2) if on else 4
	for leaf in _leaves:
		if is_instance_valid(leaf.body):
			(leaf.body as StaticBody3D).collision_layer = layer


## Staat de speler (of een docent) in een blad? Dan nog niet laten botsen.
func _leaf_blocked() -> bool:
	if not is_inside_tree():
		return false
	var space := get_world_3d().direct_space_state
	for leaf in _leaves:
		var body := leaf.body as StaticBody3D
		if not is_instance_valid(body):
			continue
		var q := PhysicsShapeQueryParameters3D.new()
		var sh := BoxShape3D.new()
		sh.size = (leaf.size as Vector3) + Vector3(0.04, 0.0, 0.08)
		q.shape = sh
		q.transform = body.global_transform
		# speler (laag 1 als botsingslaag van CharacterBody) en docenten (laag 8)
		q.collision_mask = 1 | 8
		q.collide_with_areas = false
		q.exclude = [body.get_rid()]
		for hit in space.intersect_shape(q, 8):
			if hit.collider is CharacterBody3D:
				return true
	return false


# ---------------------------------------------------------------- draaien

func _swing(open: bool, opener: Node) -> void:
	_busy = true
	is_open = open
	_set_solid(false)
	# kant waar het blad naartoe draait: vast ("swing") of van de opener af
	var side := float(swing)
	if side == 0.0:
		side = 1.0
		if opener is Node3D:
			var to_opener := global_transform.affine_inverse() * (opener as Node3D).global_position
			side = 1.0 if to_opener.z > 0.0 else -1.0
	Sfx.play_at(self, "door_open" if open else "door_close", global_position + Vector3.UP, -6.0, randf_range(0.9, 1.08))
	if randf() < 0.5:
		Sfx.play_at(self, "creak", global_position + Vector3.UP, -12.0, randf_range(0.8, 1.0))
	Events.make_noise(global_position, 6.0)
	var tw := create_tween().set_parallel(true)
	for leaf in _leaves:
		# blad naar lokale -z: draai -scharnierkant x 95 graden (en omgekeerd)
		var target := (-float(leaf.sign) * 95.0 * side) if open else 0.0
		tw.tween_property(leaf.hinge, "rotation_degrees:y", target, 0.7).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT)
	tw.finished.connect(func(): _busy = false)


func kick(player: Node) -> void:
	if _cooldown > 0.0 or broken:
		return
	if player.has_method("use_stamina") and not player.use_stamina(18.0):
		Events.say("Even op adem komen.", 1.4)
		return
	_cooldown = 0.75
	kicks_left -= 1
	_damage += 1
	var heavy := 1.0 - float(kicks_left) / float(_kicks_total)
	Sfx.play_at(self, "kick", global_position + Vector3.UP, 2.0 + heavy * 3.0, randf_range(0.9, 1.05) - heavy * 0.15, 40.0)
	if _damage >= 2:
		Sfx.play_at(self, "crack", global_position + Vector3.UP, -6.0 + heavy * 6.0, randf_range(1.0, 1.3), 30.0)
	Events.make_noise(global_position, 25.0)
	if player.has_method("shake"):
		player.shake(0.3 + heavy * 0.3)
	_splinters(player, 6 + _damage * 6)
	if kicks_left <= 0:
		_break_open(player)
		return
	_add_crack()
	# deur geeft verder mee in de sponning en veert maar half terug
	var push := 1.0
	if player is Node3D:
		push = -1.0 if (global_transform.affine_inverse() * (player as Node3D).global_position).z > 0.0 else 1.0
	var settle := push * _damage * 2.2
	var tw := create_tween()
	tw.tween_property(_hinge, "rotation_degrees:y", settle + push * 5.0, 0.06)
	tw.tween_property(_hinge, "rotation_degrees:y", settle - push * 1.0, 0.1)
	tw.tween_property(_hinge, "rotation_degrees:y", settle, 0.15)


## Donkere barst op het deurblad, op een andere plek bij elke trap.
func _add_crack() -> void:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.04, 0.03, 0.02)
	var leaf: Dictionary = _leaves[randi() % _leaves.size()]
	var body: StaticBody3D = leaf.body
	if not is_instance_valid(body):
		return
	var size: Vector3 = leaf.size
	for i in 2:
		var c := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(randf_range(0.25, 0.55), 0.012, size.z + 0.006)
		c.mesh = bm
		c.material_override = m
		c.position = Vector3(randf_range(-0.25, 0.3) * size.x, randf_range(-0.35, 0.1) * height, 0)
		c.rotation.z = randf_range(-1.2, 1.2)
		body.add_child(c)


## Splinters die van de deur af springen.
func _splinters(toward_node: Node, amount: int) -> void:
	var p := CPUParticles3D.new()
	p.one_shot = true
	p.emitting = false
	p.amount = amount
	p.lifetime = 1.4
	p.explosiveness = 0.95
	var bm := BoxMesh.new()
	bm.size = Vector3(0.012, 0.012, 0.07)
	var wood := StandardMaterial3D.new()
	wood.albedo_color = Color(0.55, 0.42, 0.28)
	bm.material = wood
	p.mesh = bm
	p.direction = Vector3(0, 0.4, 1)
	p.spread = 55.0
	p.initial_velocity_min = 1.2
	p.initial_velocity_max = 3.2
	p.gravity = Vector3(0, -9.8, 0)
	p.angular_velocity_min = -400.0
	p.angular_velocity_max = 400.0
	get_tree().current_scene.add_child(p)
	var toward := Vector3.FORWARD
	if toward_node is Node3D:
		toward = ((toward_node as Node3D).global_position - global_position)
		toward.y = 0.0
		toward = toward.normalized()
	p.global_position = global_position + Vector3.UP * 1.0 + toward * 0.15
	p.look_at(p.global_position + toward, Vector3.UP)
	p.direction = Vector3(0, 0.4, -1)
	p.emitting = true
	get_tree().create_timer(2.0).timeout.connect(p.queue_free)


## Deur ligt eruit: bladen worden losse brokken. from = wie hem eruit trapte (mag null zijn).
func _break_open(from: Node) -> void:
	broken = true
	locked = false
	locked_by_player = false
	is_open = true
	Sfx.play_at(self, "crack", global_position + Vector3.UP, 4.0, 0.9, 45.0)
	if from == null:
		_splinters(null, 24)
	for leaf in _leaves:
		var body: StaticBody3D = leaf.body
		if not is_instance_valid(body):
			continue
		var xf := body.global_transform
		var size: Vector3 = leaf.size
		var mesh_src: MeshInstance3D = leaf.mesh
		var mesh_res := mesh_src.mesh
		body.queue_free()
		var rb := RigidBody3D.new()
		rb.add_to_group("debris")
		rb.mass = 22.0
		# valt op de vloer maar houdt niemand tegen (zoals de wekker): een blad dat schuin in de
		# deuropening blijft hangen of als drempel op de grond ligt, mag de doorgang nooit afsluiten
		rb.collision_layer = 0
		rb.collision_mask = 1
		var mesh := MeshInstance3D.new()
		mesh.mesh = mesh_res
		rb.add_child(mesh)
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = size
		cs.shape = shape
		rb.add_child(cs)
		get_tree().current_scene.add_child(rb)
		rb.global_transform = xf
		var push := -global_transform.basis.z
		if from is Node3D and (from as Node3D).is_inside_tree():
			push = (global_position - (from as Node3D).global_position)
			push.y = 0.0
			push = push.normalized()
		elif randf() < 0.5:
			push = -push
		rb.apply_impulse(push * 70.0 + Vector3.UP * 10.0, Vector3(0, 0.6, 0))
		rb.body_entered.connect(func(_b):
			_thuds += 1
			if _thuds <= 3:
				Sfx.play_at(rb, "thud", rb.global_position, 0.0, 0.8))
		rb.contact_monitor = true
		rb.max_contacts_reported = 1
