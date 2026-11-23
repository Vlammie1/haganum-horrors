class_name BuildingBuilder
extends RefCounted
## Bouwt de 3D-wereld uit data/building.json. Zie docs/GEBOUW_FORMAAT.md voor het formaat.
## Per ruimte worden muren, vloer en plafond samengevoegd tot één mesh per materiaal,
## met één StaticBody3D en losse boxvormen voor botsingen.

const SIDES := ["north", "south", "west", "east"]
const PATTERNS := {
	"plaster": 0, "stone": 1, "wainscot": 2, "planks": 3,
	"checker": 4, "brick": 5, "hall": 6, "paint": 7, "cross": 8, "marble": 9,
	"hal_tegel": 10, "gang_tegel": 11, "lood": 12, "muurschildering": 13,
}
const MOTIFS := {"rond": 0, "ster": 1, "delfts": 2}

## Materialen die altijd bestaan; building.json kan ze overschrijven.
const BUILTIN_MATERIALS := {
	"kozijn": {"pattern": "paint", "base": "#efede6", "roughness": 0.45, "grime": 0.15, "pbr": "PaintedPlaster017", "pbr_scale": 1.5, "pbr_strength": 0.4},
	"plint": {"pattern": "paint", "base": "#3a3632", "roughness": 0.35, "grime": 0.1},
	"lijst": {"pattern": "paint", "base": "#efece4", "roughness": 0.4, "grime": 0.1},
	"radiator": {"pattern": "paint", "base": "#e9e7e1", "roughness": 0.35, "grime": 0.2, "pbr": "PaintedMetal012", "pbr_scale": 0.8, "pbr_strength": 0.35},
	"nachtglas": {"pattern": "paint", "base": "#1c2433", "roughness": 0.05, "emission": 0.25, "grime": 0.0, "cast_shadow": false},
	"digibord": {"pattern": "paint", "base": "#101214", "roughness": 0.15, "grime": 0.0},
	"duotafel_blad": {"pattern": "paint", "base": "#e9e8e4", "roughness": 0.35, "grime": 0.08},
	"duotafel_frame": {"pattern": "paint", "base": "#5b1a22", "roughness": 0.4, "grime": 0.05},
	"stoel_hout": {"pattern": "planks", "base": "#c89a63", "grime": 0.05, "pbr": "WoodFloor007", "pbr_scale": 0.6, "pbr_mode": "full"},
	"sokkel": {"pattern": "paint", "base": "#5e8a70", "roughness": 0.5, "grime": 0.2, "pbr": "PaintedPlaster017", "pbr_scale": 1.0, "pbr_strength": 0.3},
	"sokkel_steen": {"pattern": "stone", "base": "#b9b2a6", "grout": "#a39c90", "grime": 0.3},
	"gips": {"pattern": "plaster", "base": "#e8e2d4", "roughness": 0.8, "grime": 0.35},
	"traptrede": {"pattern": "paint", "base": "#34373b", "roughness": 0.4, "grime": 0.25},
	"balustrade": {"pattern": "stone", "base": "#d9cfbd", "grout": "#c4b9a6", "grime": 0.3},
	"buiten_grond": {"pattern": "checker", "base": "#3b3936", "accent": "#34322f", "grout": "#2a2826", "tile_size": 0.3, "roughness": 0.8},
	"gras": {"pattern": "plaster", "base": "#2c3a23", "roughness": 0.95, "grime": 0.5},
	"lantaarnpaal": {"pattern": "paint", "base": "#1d2122", "roughness": 0.5, "grime": 0.2},
	"baksteen_buiten": {"pattern": "brick", "base": "#5e2f24", "grout": "#6f665d", "grime": 0.5},
	"hardsteen": {"pattern": "paint", "base": "#4a4c4f", "roughness": 0.35, "grime": 0.2, "pbr": "Concrete034", "pbr_scale": 1.0, "pbr_strength": 0.6},
	"zandsteen": {"pattern": "stone", "base": "#cfc3ad", "grout": "#bdb19b", "grime": 0.3, "pbr": "Concrete034", "pbr_scale": 1.2, "pbr_strength": 0.5},
	"hal_balk": {"pattern": "paint", "base": "#ece8df", "grime": 0.15, "pbr": "PaintedPlaster017", "pbr_scale": 2.0, "pbr_strength": 0.2},
	"tochtportaal": {"pattern": "paint", "base": "#efede6", "roughness": 0.45, "grime": 0.2, "pbr": "PaintedPlaster017", "pbr_scale": 1.5, "pbr_strength": 0.3},
	"deur_groen": {"pattern": "paint", "base": "#5f8a6f", "roughness": 0.45, "grime": 0.2, "pbr": "PaintedPlaster017", "pbr_scale": 1.5, "pbr_strength": 0.3},
	"kast": {"pattern": "paint", "base": "#4d5b52", "roughness": 0.45, "grime": 0.3, "pbr": "PaintedMetal012", "pbr_scale": 1.0, "pbr_strength": 0.3},
	# trappen
	"leuning_hout": {"pattern": "planks", "base": "#4a2f1d", "roughness": 0.35, "grime": 0.05, "pbr": "WoodFloor007", "pbr_scale": 0.4, "pbr_mode": "full"},
	"trap_muur_rond": {"pattern": "plaster", "base": "#e9e5dc", "grime": 0.3, "pbr": "PaintedPlaster017", "pbr_scale": 2.0, "pbr_strength": 0.2},
	# lokalen
	"whiteboard": {"pattern": "paint", "base": "#f2f3f0", "roughness": 0.12, "grime": 0.12},
	"krijtbord": {"pattern": "paint", "base": "#26382f", "roughness": 0.85, "grime": 0.35},
	"bord_lijst": {"pattern": "paint", "base": "#b9bdc1", "roughness": 0.3, "grime": 0.08},
	"bureau_blad": {"pattern": "planks", "base": "#b58856", "grime": 0.08, "pbr": "WoodFloor007", "pbr_scale": 0.7, "pbr_mode": "full"},
	"bureau_onder": {"pattern": "paint", "base": "#d9d5cb", "roughness": 0.5, "grime": 0.15},
	"bureaustoel": {"pattern": "paint", "base": "#26282b", "roughness": 0.7, "grime": 0.05},
	"schrift_0": {"pattern": "paint", "base": "#2c5aa0", "roughness": 0.8, "grime": 0.0},
	"schrift_1": {"pattern": "paint", "base": "#c9442f", "roughness": 0.8, "grime": 0.0},
	"schrift_2": {"pattern": "paint", "base": "#e8e4d6", "roughness": 0.8, "grime": 0.0},
	"boekenkast": {"pattern": "planks", "base": "#6e4f33", "grime": 0.1, "pbr": "WoodFloor007", "pbr_scale": 0.8, "pbr_mode": "full"},
	"tijdlijn": {"pattern": "paint", "base": "#5a3d28", "roughness": 0.6, "grime": 0.1},
	"touw": {"pattern": "paint", "base": "#d8d0bc", "roughness": 0.9, "grime": 0.0},
	"kunststof_rood": {"pattern": "paint", "base": "#b3261e", "roughness": 0.4, "grime": 0.05},
	"labtafel_blad": {"pattern": "paint", "base": "#2a2c2e", "roughness": 0.25, "grime": 0.1},
	"labtafel_kast": {"pattern": "paint", "base": "#dcd8cc", "roughness": 0.45, "grime": 0.2},
	"rvs": {"pattern": "paint", "base": "#a7abae", "roughness": 0.22, "grime": 0.05},
	"gaskraan": {"pattern": "paint", "base": "#e0b21b", "roughness": 0.35, "grime": 0.1},
	"bak_blauw": {"pattern": "paint", "base": "#2d63b3", "roughness": 0.5, "grime": 0.05},
	"bak_geel": {"pattern": "paint", "base": "#e3b52a", "roughness": 0.5, "grime": 0.05},
	"bak_rood": {"pattern": "paint", "base": "#bf3a2b", "roughness": 0.5, "grime": 0.05},
	"bak_grijs": {"pattern": "paint", "base": "#7d8287", "roughness": 0.5, "grime": 0.05},
	"nood_groen": {"pattern": "paint", "base": "#11904f", "roughness": 0.4, "grime": 0.0},
	# aula
	"aula_tafel": {"pattern": "paint", "base": "#dcdcd8", "roughness": 0.35, "grime": 0.05},
	"aluminium": {"pattern": "paint", "base": "#b4b7ba", "roughness": 0.3, "grime": 0.05},
	"kluis_oranje": {"pattern": "paint", "base": "#e0702a", "roughness": 0.35, "grime": 0.08},
	"kluis_wit": {"pattern": "paint", "base": "#e6e4dd", "roughness": 0.35, "grime": 0.1},
	"kluis_grijs": {"pattern": "paint", "base": "#4d5560", "roughness": 0.35, "grime": 0.08},
	"kolom_wit": {"pattern": "paint", "base": "#efede4", "roughness": 0.5, "grime": 0.12},
	"spot_zwart": {"pattern": "paint", "base": "#161617", "roughness": 0.5, "grime": 0.0},
	"baksteen_oud": {"pattern": "brick", "base": "#6b3326", "grout": "#857b70", "grime": 0.6},
	# gymzaal, kleedkamers, schaaklokaal
	"sportvloer": {"pattern": "planks", "base": "#c9a06a", "roughness": 0.3, "grime": 0.08, "pbr": "WoodFloor007", "pbr_scale": 1.2, "pbr_mode": "full"},
	"lijn_wit": {"pattern": "paint", "base": "#efeee8", "roughness": 0.3, "grime": 0.0},
	"lijn_rood": {"pattern": "paint", "base": "#b8322a", "roughness": 0.3, "grime": 0.0},
	"lijn_blauw": {"pattern": "paint", "base": "#2f5ea8", "roughness": 0.3, "grime": 0.0},
	"rek_hout": {"pattern": "planks", "base": "#d2a96f", "grime": 0.1, "pbr": "WoodFloor007", "pbr_scale": 0.5, "pbr_mode": "full"},
	"mat_blauw": {"pattern": "paint", "base": "#2b4f86", "roughness": 0.8, "grime": 0.1},
	"korf_oranje": {"pattern": "paint", "base": "#d9561d", "roughness": 0.4, "grime": 0.05},
	"bord_wit": {"pattern": "paint", "base": "#f1f1ee", "roughness": 0.2, "grime": 0.05},
	"bank_hout": {"pattern": "planks", "base": "#b48a58", "grime": 0.12, "pbr": "WoodFloor007", "pbr_scale": 0.5, "pbr_mode": "full"},
	"kapstok": {"pattern": "paint", "base": "#8d9296", "roughness": 0.3, "grime": 0.1},
	"kleding_1": {"pattern": "paint", "base": "#3a4d6b", "roughness": 0.9, "grime": 0.0},
	"kleding_2": {"pattern": "paint", "base": "#7b2d2d", "roughness": 0.9, "grime": 0.0},
	"kleding_3": {"pattern": "paint", "base": "#2f3a2c", "roughness": 0.9, "grime": 0.0},
	"tegel_douche": {"pattern": "checker", "base": "#dfe3e2", "accent": "#d5dad9", "grout": "#b9bfbf", "tile_size": 0.15, "roughness": 0.25},
	"laptop": {"pattern": "paint", "base": "#2b2d31", "roughness": 0.3, "grime": 0.0},
	"schaak_licht": {"pattern": "paint", "base": "#e6d3ae", "roughness": 0.5, "grime": 0.0},
	"schaak_donker": {"pattern": "paint", "base": "#6f4a2c", "roughness": 0.5, "grime": 0.0},
	"stuk_wit": {"pattern": "paint", "base": "#efe8d8", "roughness": 0.4, "grime": 0.0},
	"stuk_zwart": {"pattern": "paint", "base": "#1e1c1b", "roughness": 0.4, "grime": 0.0},
	# kantoren en lerarenkamer
	"eiken": {"pattern": "planks", "base": "#6a4526", "roughness": 0.35, "grime": 0.08, "pbr": "WoodFloor007", "pbr_scale": 0.6, "pbr_mode": "full"},
	"kleed_rood": {"pattern": "checker", "base": "#6e1f22", "accent": "#5d1a1d", "grout": "#8a6a3a", "tile_size": 0.5, "roughness": 0.95},
	"leer_bruin": {"pattern": "paint", "base": "#3b2418", "roughness": 0.45, "grime": 0.05},
	"leer_groen": {"pattern": "paint", "base": "#1f3a2b", "roughness": 0.5, "grime": 0.0},
	"kunststof_groen": {"pattern": "paint", "base": "#2f6b45", "roughness": 0.3, "grime": 0.0},
	"portret_0": {"pattern": "paint", "base": "#3a3128", "roughness": 0.8, "grime": 0.2},
	"portret_1": {"pattern": "paint", "base": "#2b2a2f", "roughness": 0.8, "grime": 0.2},
	"portret_2": {"pattern": "paint", "base": "#40332a", "roughness": 0.8, "grime": 0.2},
	"archiefkast": {"pattern": "paint", "base": "#8c9195", "roughness": 0.4, "grime": 0.15},
	"kopieer": {"pattern": "paint", "base": "#d8d6d0", "roughness": 0.4, "grime": 0.1},
	"kurk": {"pattern": "plaster", "base": "#a87b4f", "roughness": 0.95, "grime": 0.1},
	"terracotta": {"pattern": "paint", "base": "#a5552e", "roughness": 0.8, "grime": 0.1},
	"blad_groen": {"pattern": "paint", "base": "#2f5a2a", "roughness": 0.7, "grime": 0.0},
	"mok": {"pattern": "paint", "base": "#e9e4da", "roughness": 0.3, "grime": 0.0},
}

static var _tex_cache := {}

var data: Dictionary
var defaults: Dictionary
var wall_t := 0.25
var shadows := true
var doors: Array[Door] = []
var lights: Array[FlickerLight] = []
var errors: PackedStringArray = []
## Uit markeringen: docenten [{who, pos}], sleutels, verstopplekken, uitgangen.
var teacher_spawns: Array = []
var pickups: Array = []
## De hekken in de poort naar de straat (of null als er geen poort is).
var gate: CourtyardGate = null
## Plekken waar een docent zit (kamer-id -> Transform3D, kijkrichting -z), gevuld door de inrichting.
var teacher_seats := {}
## Testhulp: --probe=x0,y0,z0,x1,y1,z1 drukt elke kist af die dit gebied raakt.
var _probe := AABB()
## Testhulp: --windowcheck meldt elk raam waar buiten vlak voor iets staat.
var _window_probes: Array = []
var _window_blocked := {}
## Testhulp: --collisioncheck bewaart elk blok zonder botsvorm (main.gd zoekt dan meubels waar je doorheen loopt).
var audit_boxes: Array = []
var _audit_on := false
var _audit_pending: Array = []
var hides: Array = []
## Gaten per verdieping-id voor trappen: [x, z, w, d].
var floor_holes := {}
var ceiling_holes := {}
## Omtrek van het hele gebouw op de kaart: [minx, minz, maxx, maxz].
var bounds := [0.0, 0.0, 10.0, 10.0]

var _shader: Shader = preload("res://shaders/surface.gdshader")
var _mat_cache := {}
var _parts := {}
var _library := {}
var _glass: StandardMaterial3D
var _furnisher: Furnisher
var _cur_level: Dictionary = {}


static func load_json(path: String) -> Dictionary:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		push_error("Kan %s niet openen" % path)
		return {}
	var json := JSON.new()
	var err := json.parse(f.get_as_text())
	if err != OK:
		push_error("%s regel %d: %s" % [path, json.get_error_line(), json.get_error_message()])
		return {}
	return json.data


## Laadt een textuur uit assets/textures/<id>/ met mipmaps (zonder Godot-import, dus snel te wisselen).
static func load_tex(asset: String, kind: String) -> Texture2D:
	var key := asset + "/" + kind
	if _tex_cache.has(key):
		return _tex_cache[key]
	var dir := "res://assets/textures/%s" % asset
	var tex: Texture2D = null
	var da := DirAccess.open(dir)
	if da != null:
		for f in da.get_files():
			if f.contains("_%s." % kind):
				var img := Image.load_from_file(dir.path_join(f))
				if img != null:
					img.generate_mipmaps()
					tex = ImageTexture.create_from_image(img)
				break
	_tex_cache[key] = tex
	return tex


func build(p_data: Dictionary, parent: Node3D, p_shadows := true) -> Node3D:
	data = p_data
	shadows = p_shadows
	defaults = data.get("defaults", {})
	wall_t = float(defaults.get("wall_thickness", 0.25))
	for arg in OS.get_cmdline_user_args():
		if String(arg).begins_with("--probe="):
			var v := String(arg).trim_prefix("--probe=").split_floats(",")
			_probe = AABB(Vector3(v[0], v[1], v[2]), Vector3(v[3] - v[0], v[4] - v[1], v[5] - v[2]))
		if String(arg) == "--windowcheck":
			_make_window_probes()
		if String(arg) == "--collisioncheck":
			_audit_on = true
	_library = load_json("res://data/materials.json")
	var root := Node3D.new()
	root.name = "Building"
	parent.add_child(root)
	_compute_holes_and_bounds()
	for level in data.get("levels", []):
		_build_level(level, root)
	StairBuilder.new(self).build_all(root)
	OutsideBuilder.new(self).build(root)
	return root


func level_by_id(level_id: String) -> Dictionary:
	for level in data.get("levels", []):
		if String(level.get("id", "")) == level_id:
			return level
	return {}


## Trappen maken gaten in de vloer van de verdiepingen erboven en in de plafonds eronder.
func _compute_holes_and_bounds() -> void:
	floor_holes = {}
	ceiling_holes = {}
	var levels: Array = data.get("levels", [])
	for st in data.get("stairs", []):
		var lo := level_by_id(String(st.get("level", "")))
		var hi := level_by_id(String(st.get("to", "")))
		if lo.is_empty() or hi.is_empty():
			continue
		var e0 := float(lo.get("elevation", 0.0))
		var e1 := float(hi.get("elevation", 0.0))
		# een trap in een hoge ruimte (langs de muur van de aula) maakt geen gaten
		if not bool(st.get("holes", true)):
			continue
		for l in levels:
			var e := float(l.get("elevation", 0.0))
			var id := String(l.get("id", ""))
			if e > e0 + 0.01 and e <= e1 + 0.01:
				if not floor_holes.has(id):
					floor_holes[id] = []
				floor_holes[id].append(st.get("rect"))
			if e >= e0 - 0.01 and e < e1 - 0.01:
				if not ceiling_holes.has(id):
					ceiling_holes[id] = []
				ceiling_holes[id].append(st.get("rect"))
	var first := true
	for l in levels:
		for r in l.get("rooms", []):
			var rc: Array = r.get("rect", [0, 0, 1, 1])
			var b := [float(rc[0]), float(rc[1]), float(rc[0]) + float(rc[2]), float(rc[1]) + float(rc[3])]
			if first:
				bounds = b
				first = false
			else:
				bounds = [minf(bounds[0], b[0]), minf(bounds[1], b[1]), maxf(bounds[2], b[2]), maxf(bounds[3], b[3])]


## Rechthoek min een lijst gaten, als losse rechthoeken [x0, z0, x1, z1].
func _make_window_probes() -> void:
	for level in data.get("levels", []):
		var e := float(level.get("elevation", 0.0))
		var rooms: Array = level.get("rooms", [])
		for o in _collect_openings(level):
			if o.kind != "window":
				continue
			for sgn: float in [-1.0, 1.0]:
				var probe := Vector2(o.x, o.z + sgn * 0.4) if o.axis == "x" else Vector2(o.x + sgn * 0.4, o.z)
				var inside := false
				for r in rooms:
					var rc: Array = r.get("rect")
					if probe.x > float(rc[0]) and probe.x < float(rc[0]) + float(rc[2]) and probe.y > float(rc[1]) and probe.y < float(rc[1]) + float(rc[3]):
						inside = true
				if inside:
					continue
				var hw: float = o.width * 0.5 - 0.1
				var y0: float = e + float(o.y0) + 0.3
				var y1: float = e + float(o.y1) - 0.3
				var box: AABB
				if o.axis == "x":
					var z0: float = o.z + sgn * 0.45
					var z1: float = o.z + sgn * 1.6
					box = AABB(Vector3(o.x - hw, y0, minf(z0, z1)), Vector3(hw * 2.0, y1 - y0, absf(z1 - z0)))
				else:
					var x0: float = o.x + sgn * 0.45
					var x1: float = o.x + sgn * 1.6
					box = AABB(Vector3(minf(x0, x1), y0, o.z - hw), Vector3(absf(x1 - x0), y1 - y0, hw * 2.0))
				_window_probes.append({"name": "%s raam (%.2f, %.2f)" % [String(level.get("id", "")), o.x, o.z], "box": box})


static func subtract_rects(base: Array, holes: Array) -> Array:
	var pieces: Array = [base]
	for h in holes:
		var hx0 := float(h[0])
		var hz0 := float(h[1])
		var hx1 := hx0 + float(h[2])
		var hz1 := hz0 + float(h[3])
		var next: Array = []
		for p in pieces:
			var x0: float = p[0]
			var z0: float = p[1]
			var x1: float = p[2]
			var z1: float = p[3]
			if hx1 <= x0 or hx0 >= x1 or hz1 <= z0 or hz0 >= z1:
				next.append(p)
				continue
			if hz0 > z0:
				next.append([x0, z0, x1, hz0])
			if hz1 < z1:
				next.append([x0, hz1, x1, z1])
			var mz0 := maxf(z0, hz0)
			var mz1 := minf(z1, hz1)
			if hx0 > x0:
				next.append([x0, mz0, hx0, mz1])
			if hx1 < x1:
				next.append([hx1, mz0, x1, mz1])
		pieces = next
	return pieces


func _slab(mat: String, body: StaticBody3D, x0: float, z0: float, w: float, d: float, y: float, holes: Array) -> void:
	for p in subtract_rects([x0, z0, x0 + w, z0 + d], holes):
		var pw: float = p[2] - p[0]
		var pd: float = p[3] - p[1]
		if pw > 0.01 and pd > 0.01:
			_box(mat, body, Vector3(p[0] + pw * 0.5, y, p[1] + pd * 0.5), Vector3(pw, 0.2, pd))


## Wereldpositie voor een punt [x, z] op een verdieping (id), op vloerhoogte + y.
func level_point(level_id: String, xz: Array, y := 0.0) -> Vector3:
	for level in data.get("levels", []):
		if String(level.get("id", "")) == level_id:
			return Vector3(float(xz[0]), float(level.get("elevation", 0.0)) + y, float(xz[1]))
	errors.append("Onbekende verdieping: %s" % level_id)
	return Vector3(float(xz[0]), y, float(xz[1]))


# ---------------------------------------------------------------- verdiepingen

func _build_level(level: Dictionary, root: Node3D) -> void:
	var elev := float(level.get("elevation", 0.0))
	var lvl := Node3D.new()
	lvl.name = "Level_%s" % level.get("id", "?")
	lvl.position.y = elev
	root.add_child(lvl)
	var openings := _collect_openings(level)
	for room in level.get("rooms", []):
		_build_room(room, level, lvl, openings)
	_cur_level = level
	for d in level.get("doors", []):
		_build_door(d, lvl, elev)
	_build_windows(openings, lvl, elev, level.get("rooms", []))
	for l in level.get("lights", []):
		_build_light(l, level, lvl)
	for l in _auto_lights(level):
		_build_light(l, level, lvl)
	for room in level.get("rooms", []):
		if String(room.get("type", "")) == "hall" and bool(room.get("details", true)):
			HallBuilder.new(self).build(room, level, lvl)
	MarkerBuilder.new(self).build(level, lvl)
	if bool(level.get("emergency_lights", true)):
		furnisher().emergency_signs(level, lvl)
	furnisher().number_plates(level, lvl)


func furnisher() -> Furnisher:
	if _furnisher == null:
		_furnisher = Furnisher.new(self)
	return _furnisher


## Lampen voor ruimtes waar niemand er een tekende: gangen koepellampen, lokalen tl-balken.
## Bijna allemaal vallen ze uit bij de stroomstoring; een paar blijven flikkeren.
func _auto_lights(level: Dictionary) -> Array:
	if not bool(level.get("auto_lights", true)):
		return []
	var placed: Array = level.get("lights", [])
	var out: Array = []
	var h := float(level.get("height", 3.6))
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(String(level.get("id", "")))
	for room in level.get("rooms", []):
		var rc: Array = room.get("rect", [0, 0, 1, 1])
		var x0 := float(rc[0])
		var z0 := float(rc[1])
		var w := float(rc[2])
		var d := float(rc[3])
		var has_light := false
		for l in placed:
			var at: Array = l.get("at", [0, 0])
			if float(at[0]) > x0 and float(at[0]) < x0 + w and float(at[1]) > z0 and float(at[1]) < z0 + d:
				has_light = true
		var t := String(room.get("type", "room"))
		if has_light or t in ["outdoor", "exam_attic"]:
			continue
		# zonder plafond (open keldertrap) hangt er niets
		if String(room.get("ceiling", {}).get("type", "flat")) == "none":
			continue
		var rh := float(room.get("height", h))
		var pts: Array = []
		var fixture := "tube"
		var shadow_every := 2
		if t == "corridor" or t == "stairwell":
			fixture = "dome"
			var long_x := w >= d
			var length := w if long_x else d
			var n := maxi(1, int(round(length / 6.0)))
			# in een trappenhuis hangen de lampen van de verdiepingen niet recht onder elkaar
			var shift := (int(level.get("index", 0)) % 3 - 1) * 0.8 if t == "stairwell" else 0.0
			for i in n:
				var f := (i + 0.5) / n
				pts.append(Vector2(x0 + (f * w if long_x else w * 0.5 + shift), z0 + (d * 0.5 + shift if long_x else f * d)))
		elif t == "hall":
			fixture = "globe"
			for gx in maxi(1, int(w / 5.0)):
				for gz in maxi(1, int(d / 5.0)):
					pts.append(Vector2(x0 + (gx + 0.5) * w / maxi(1, int(w / 5.0)), z0 + (gz + 0.5) * d / maxi(1, int(d / 5.0))))
		elif w * d > 60.0:
			# grote zalen (mediatheek, aula): een raster van tl-balken
			var nx := maxi(2, int(round(w / 4.5)))
			var nz := maxi(2, int(round(d / 4.5)))
			shadow_every = 5
			for gx in nx:
				for gz in nz:
					pts.append(Vector2(x0 + (gx + 0.5) * w / nx, z0 + (gz + 0.5) * d / nz))
		elif w * d > 20.0:
			pts.append(Vector2(x0 + w * 0.5, z0 + d * 0.33))
			pts.append(Vector2(x0 + w * 0.5, z0 + d * 0.67))
		else:
			pts.append(Vector2(x0 + w * 0.5, z0 + d * 0.5))
		for i in pts.size():
			var p: Vector2 = pts[i]
			var roll := rng.randf()
			var state := "flicker" if roll < 0.05 else ("dead" if roll < 0.12 else "on")
			var def := {
				"at": [p.x, p.y, rh - (1.0 if fixture == "dome" else 0.12)], "fixture": fixture, "state": state,
				"group": "" if state == "flicker" and rng.randf() < 0.5 else "blackout",
				"hang": 0.9, "energy": 1.0, "range": 8.0, "shadow": i % shadow_every == 0,
				"rot": 0 if w >= d else 90, "color": "#f3efe6" if fixture == "tube" else "#ffe2b8",
			}
			out.append(def)
	return out


## Deuren en ramen als openingen: {axis, x, z, width, y0, y1, kind}. Ramen met count/step worden uitgevouwen.
func _collect_openings(level: Dictionary) -> Array:
	var out: Array = []
	for d in level.get("doors", []):
		var at: Array = d.get("at", [0, 0])
		var o := {
			"kind": "door", "axis": String(d.get("axis", "x")), "x": float(at[0]), "z": float(at[1]),
			"width": float(d.get("width", defaults.get("door_width", 1.0))),
			"y0": 0.0, "y1": float(d.get("height", defaults.get("door_height", 2.15))),
			"id": String(d.get("id", "")), "opening": bool(d.get("opening", false)), "exit": bool(d.get("exit", false)),
		}
		_opening_style(o, d, level)
		out.append(o)
	for wdef in level.get("windows", []):
		var at: Array = wdef.get("at", [0, 0])
		var axis := String(wdef.get("axis", "x"))
		var count := int(wdef.get("count", 1))
		var step := float(wdef.get("step", 2.5))
		for i in count:
			var x := float(at[0]) + (step * i if axis == "x" else 0.0)
			var z := float(at[1]) + (step * i if axis == "z" else 0.0)
			var o := {
				"kind": "window", "axis": axis, "x": x, "z": z,
				"width": float(wdef.get("width", 1.3)),
				"y0": float(wdef.get("sill", 1.0)), "y1": float(wdef.get("top", 3.0)),
				"frame": String(wdef.get("frame", "kozijn")), "glass": String(wdef.get("glass", "nachtglas")),
			}
			_opening_style(o, wdef, level)
			out.append(o)
	return out


## Ruimtes aan beide kanten van een opening (kan leeg zijn aan de buitenkant).
func _rooms_beside(level: Dictionary, x: float, z: float, axis: String) -> Array:
	var out: Array = []
	var nrm := Vector2(0, 1) if axis == "x" else Vector2(1, 0)
	for sgn: float in [-1.0, 1.0]:
		var p := Vector2(x, z) + nrm * sgn * 0.6
		for r in level.get("rooms", []):
			var rc: Array = r.get("rect", [0, 0, 0, 0])
			if p.x > float(rc[0]) and p.x < float(rc[0]) + float(rc[2]) and p.y > float(rc[1]) and p.y < float(rc[1]) + float(rc[3]):
				out.append(r)
				break
	return out


## Vorm van een opening, zoals op de foto's:
##   top    bovenkant van het gat in de muur (y1, of hoger met een bovenlicht)
##   rise   hoogte van de rondboog bovenin het gat (0 = recht)
##   fan    halfrond bovenlicht met roeden boven een deur in de hal
##   transom recht bovenlicht met roeden boven een deur (administratie)
##   style  "boog" (hal: veel kleine ruiten), "lood" (grote trap: glas-in-lood), "gang" (gewoon)
## Een veld "arch" in building.json gaat voor: "none" (recht), "round" (rondboog) of een getal (pijlhoogte).
func _opening_style(o: Dictionary, def: Dictionary, level: Dictionary) -> void:
	var w: float = o.width
	var y1: float = o.y1
	o["top"] = y1
	# de bouwer maakt zelf de roedeverdeling van elk raam (gevelbouwer: geen extra roeden nodig)
	o["roedes"] = true
	o["rise"] = 0.0
	o["fan"] = 0.0
	o["transom"] = 0.0
	o["style"] = "gang"
	var rooms := _rooms_beside(level, o.x, o.z, o.axis)
	var types: Array = []
	var room_h := 99.0
	var admin := false
	var big_stair := false
	for r in rooms:
		types.append(String(r.get("type", "")))
		room_h = minf(room_h, float(r.get("height", level.get("height", 3.2))))
		if String(r.get("name", "")).to_lower().contains("administratie"):
			admin = true
		var rc: Array = r.get("rect", [0, 0, 0, 0])
		if String(r.get("type", "")) == "stairwell" and float(rc[2]) * float(rc[3]) > 20.0:
			big_stair = true
	o["door_h"] = y1
	var want: Variant = def.get("arch", null)
	if want is String and String(want) == "none" or want is bool and not bool(want):
		return
	if o.kind == "window":
		if "hall" in types or big_stair or want != null:
			o["rise"] = minf(w * 0.5, (y1 - float(o.y0)) * 0.4)
			if want is float or want is int:
				o["rise"] = float(want)
			o["style"] = "lood" if big_stair and not ("hall" in types) else "boog"
			if big_stair and not def.has("glass"):
				o["glass"] = "glas_in_lood"
		return
	if bool(o.get("exit", false)):
		return
	if admin and not bool(o.get("opening", false)):
		o["transom"] = 0.55
		o["top"] = y1 + 0.55
		o["y1"] = o.top
		o["style"] = "admin"
		return
	if "hall" in types or want != null:
		if y1 + 0.12 + w * 0.5 <= room_h - 0.25:
			o["fan"] = w * 0.5
			o["transom"] = 0.12
			o["top"] = y1 + 0.12 + w * 0.5
			o["rise"] = w * 0.5
			o["style"] = "boog"
			# de bovenkant van het gat (ook voor de gevelbouwer, die dan geen muur in het bovenlicht zet)
			o["y1"] = o.top
		else:
			o["rise"] = minf(w * 0.5, 0.9)
			o["style"] = "boog"


# ---------------------------------------------------------------- ruimtes

func _build_room(room: Dictionary, level: Dictionary, lvl: Node3D, openings: Array) -> void:
	var rect: Array = room.get("rect", [0, 0, 4, 4])
	var x0 := float(rect[0])
	var z0 := float(rect[1])
	var w := float(rect[2])
	var d := float(rect[3])
	var elev := float(level.get("elevation", 0.0))
	var h := float(room.get("height", level.get("height", 3.2)))
	var ceiling: Dictionary = room.get("ceiling", {"type": "flat"})
	var ctype := String(ceiling.get("type", "flat"))
	var open_sides: Array = room.get("open_sides", [])
	var wall_mat := String(room.get("wall", "pleister"))
	var floor_mat := String(room.get("floor", "planken"))
	var ceil_mat := String(ceiling.get("material", "plafond"))

	var node := Node3D.new()
	node.name = String(room.get("id", "ruimte"))
	lvl.add_child(node)
	var body := StaticBody3D.new()
	body.name = "Collision"
	node.add_child(body)
	_parts = {}

	var level_id := String(level.get("id", ""))
	body.set_meta("surface", _surface_of(floor_mat))
	var outdoor := String(room.get("type", "")) == "outdoor"
	if outdoor:
		ctype = "none"
		h = float(room.get("height", 2.6))

	# vloer, met gaten waar een trap naar boven komt
	if bool(room.get("floor_slab", true)):
		_slab(floor_mat, body, x0, z0, w, d, -0.1, floor_holes.get(level_id, []))

	# muren
	var knee := float(ceiling.get("knee_height", h))
	var ridge := float(ceiling.get("ridge_height", h))
	var ridge_axis := String(ceiling.get("ridge_axis", "x"))
	for side in SIDES:
		if side in open_sides:
			continue
		var wall_h := h
		if ctype == "pitched":
			var along_ridge: bool = (side in ["north", "south"]) == (ridge_axis == "x")
			wall_h = knee if along_ridge else ridge
		_build_wall(side, x0, z0, w, d, wall_h, wall_mat, body, openings)

	# balustrade op een open kant (balkon boven een vide), met botsvorm zodat je er niet af valt
	for side in room.get("balustrade", []):
		_balustrade(String(side), x0, z0, w, d, body, room.get("balustrade_gaps", {}).get(String(side), []))

	# plafond
	if ctype == "flat":
		_slab(ceil_mat, body, x0, z0, w, d, h + 0.1, ceiling_holes.get(level_id, []))
	elif ctype == "pitched":
		_build_pitched_roof(ceiling, x0, z0, w, d, knee, ridge, body)

	_commit_parts(node, elev)

	var props: Array = room.get("props", [])
	if props.is_empty() and bool(room.get("furnish", true)):
		match String(room.get("type", "")):
			"classroom":
				props = [{"type": "classroom", "front": String(room.get("board", _auto_front(room, level)))}]
			"library":
				props = [{"type": "library"}]
			"aula":
				props = [{"type": "aula"}]
			"canteen":
				props = [{"type": "canteen"}]
			"lockers":
				props = [{"type": "lockers"}]
			"gym":
				props = [{"type": "gym"}]
			"changing_room":
				props = [{"type": "changing_room"}]
			"commons":
				props = [{"type": "commons"}]
			"office":
				props = [{"type": "office"}]
			"teachers_room":
				props = [{"type": "teachers_room"}]
	_cur_level = level
	for prop in props:
		_build_prop(prop, room, node, elev)


func _surface_of(mat: String) -> String:
	var p := String(_mat_def(mat).get("pattern", ""))
	if p == "planks":
		return "wood"
	if mat in ["gras"]:
		return "grass"
	return "tile"


## Bordmuur van een lokaal: een korte muur zonder deur en zonder ramen.
func _auto_front(room: Dictionary, level: Dictionary) -> String:
	var rc: Array = room.get("rect")
	var x0 := float(rc[0])
	var z0 := float(rc[1])
	var w := float(rc[2])
	var d := float(rc[3])
	var best := "west"
	var best_score := -99
	for side in SIDES:
		var score := 0
		var along_x: bool = side in ["north", "south"]
		var length := w if along_x else d
		if length <= maxf(w, d) - 0.01 or is_equal_approx(w, d):
			score += 2
		var line := {"north": z0, "south": z0 + d, "west": x0, "east": x0 + w}[side] as float
		for o in _collect_openings(level):
			if (o.axis == "x") != along_x:
				continue
			var across: float = o.z if along_x else o.x
			var along: float = o.x if along_x else o.z
			var a := x0 if along_x else z0
			if absf(across - line) < wall_t + 0.05 and along > a and along < a + length:
				score -= 3 if o.kind == "door" else 2
		if score > best_score:
			best_score = score
			best = side
	return best


func _build_wall(side: String, x0: float, z0: float, w: float, d: float, wall_h: float,
		mat: String, body: StaticBody3D, openings: Array) -> void:
	var t := wall_t
	var along_x := side == "north" or side == "south"
	var line := 0.0     # grenslijn van de ruimte
	var center := 0.0   # hart van de muur (naar binnen verschoven)
	var a := 0.0
	var b := 0.0
	match side:
		"north":
			line = z0; center = z0 + t * 0.5; a = x0; b = x0 + w
		"south":
			line = z0 + d; center = z0 + d - t * 0.5; a = x0; b = x0 + w
		"west":
			line = x0; center = x0 + t * 0.5; a = z0 + t; b = z0 + d - t
		"east":
			line = x0 + w; center = x0 + w - t * 0.5; a = z0 + t; b = z0 + d - t

	# openingen (deuren, ramen) op deze muur
	var holes: Array = []
	for o in openings:
		if (o.axis == "x") != along_x:
			continue
		var across: float = o.z if along_x else o.x
		var along: float = o.x if along_x else o.z
		if absf(across - line) > t + 0.01 or along < a or along > b:
			continue
		var top := minf(float(o.get("top", o.y1)), wall_h)
		holes.append([along - o.width * 0.5, along + o.width * 0.5, o.y0, top])
		if float(o.get("rise", 0.0)) > 0.0:
			_arch_fill(mat, along_x, center, wall_t, along - o.width * 0.5, along + o.width * 0.5, top - float(o.rise), float(o.rise), top)
	holes.sort_custom(func(p, q): return p[0] < q[0])

	var cursor := a
	var solid: Array = []   # stukken muur tot op de vloer, voor plint en lijst
	for hole in holes:
		_wall_piece(along_x, center, cursor, hole[0], 0.0, wall_h, mat, body)
		_wall_piece(along_x, center, hole[0], hole[1], 0.0, hole[2], mat, body)
		_wall_piece(along_x, center, hole[0], hole[1], hole[3], wall_h, mat, body)
		solid.append([cursor, hole[0]])
		if hole[2] > 0.3:
			solid.append([hole[0], hole[1], hole[2]])
		cursor = hole[1]
	_wall_piece(along_x, center, cursor, b, 0.0, wall_h, mat, body)
	solid.append([cursor, b])

	# plint en lambriseringslijst aan de binnenkant
	var mdef := _mat_def(mat)
	var inward := 1.0 if side in ["north", "west"] else -1.0
	var face := center + inward * wall_t * 0.5
	var has_dado := bool(mdef.get("dado", String(mdef.get("pattern", "")) == "wainscot"))
	var dado_y := float(mdef.get("wainscot_height", 0.0)) if has_dado else 0.0
	for seg in solid:
		var s0: float = seg[0]
		var s1: float = seg[1]
		if s1 - s0 < 0.05:
			continue
		var top_limit: float = seg[2] if seg.size() > 2 else 99.0
		if bool(mdef.get("plinth", true)) and top_limit >= 99.0:
			_trim(along_x, face, inward, s0, s1, 0.06, 0.12, 0.018, "plint")
		if dado_y > 0.0 and dado_y < top_limit and dado_y < wall_h:
			_trim(along_x, face, inward, s0, s1, dado_y + 0.03, 0.06, 0.03, "lijst")


func _wall_piece(along_x: bool, center: float, s: float, e: float, y0: float, y1: float,
		mat: String, body: StaticBody3D) -> void:
	if e - s < 0.01 or y1 - y0 < 0.01:
		return
	var mid := (s + e) * 0.5
	var seg_len := e - s
	var pos: Vector3
	var size: Vector3
	if along_x:
		pos = Vector3(mid, (y0 + y1) * 0.5, center)
		size = Vector3(seg_len, y1 - y0, wall_t)
	else:
		pos = Vector3(center, (y0 + y1) * 0.5, mid)
		size = Vector3(wall_t, y1 - y0, seg_len)
	_box(mat, body, pos, size)


## Voegt een eigen mesh (bijvoorbeeld een cilinder) toe aan de onderdelen van de huidige ruimte.
func _mesh_part(mat: String, mesh: Mesh, xf: Transform3D) -> void:
	if not _parts.has(mat):
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		_parts[mat] = st
	(_parts[mat] as SurfaceTool).append_from(mesh, 0, xf)


## Wandcoördinaten naar de wereld: a langs de muur, y omhoog, n dwars (de muurnormaal).
func _wpos(along_x: bool, a: float, y: float, n: float) -> Vector3:
	return Vector3(a, y, n) if along_x else Vector3(n, y, a)


## Blok in wandcoördinaten, eventueel gedraaid in het vlak van de muur (angle, tegen de klok in).
func _wbox(mat: String, body: StaticBody3D, along_x: bool, a: float, y: float, n: float, sa: float, sy: float, sn: float, angle := 0.0) -> void:
	var basis := Basis()
	if angle != 0.0:
		basis = Basis(Vector3(0, 0, 1), angle) if along_x else Basis(Vector3(1, 0, 0), -angle)
	_box(mat, body, _wpos(along_x, a, y, n), Vector3(sa, sy, sn) if along_x else Vector3(sn, sy, sa), basis)


## Muurwerk boven een boog: het stuk tussen de boog (halve ellips van s tot e, met pijlhoogte
## rise boven spring) en top, als één gladde mesh met voor- en achterkant en de boogonderkant.
func _arch_fill(mat: String, along_x: bool, center: float, thick: float, s: float, e: float, spring: float, rise: float, top: float, segs := 20) -> void:
	if e - s < 0.05 or top <= spring:
		return
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var hw := (e - s) * 0.5
	var mid := (s + e) * 0.5
	var pts: Array = []
	for k in segs + 1:
		var ang := PI * (1.0 - float(k) / segs)
		pts.append(Vector2(mid + cos(ang) * hw, minf(spring + sin(ang) * rise, top)))
	var n0 := center - thick * 0.5
	var n1 := center + thick * 0.5
	var add := func(nrm: Vector3, quad: Array) -> void:
		st.set_normal(nrm)
		for i: int in [0, 1, 2, 0, 2, 3]:
			st.set_uv(Vector2.ZERO)
			st.add_vertex(quad[i])
	var nf := Vector3(0, 0, 1) if along_x else Vector3(1, 0, 0)
	for k in segs:
		var p: Vector2 = pts[k]
		var q: Vector2 = pts[k + 1]
		# voorkant (n1) en achterkant (n0)
		add.call(nf, [_wpos(along_x, p.x, p.y, n1), _wpos(along_x, q.x, q.y, n1), _wpos(along_x, q.x, top, n1), _wpos(along_x, p.x, top, n1)])
		add.call(-nf, [_wpos(along_x, q.x, q.y, n0), _wpos(along_x, p.x, p.y, n0), _wpos(along_x, p.x, top, n0), _wpos(along_x, q.x, top, n0)])
		# onderkant van de boog (naar binnen gericht, naar het midden en omlaag)
		var t := (q - p).normalized()
		var dn := Vector2(t.y, -t.x)
		add.call(_wpos(along_x, dn.x, dn.y, 0.0).normalized(), [_wpos(along_x, p.x, p.y, n0), _wpos(along_x, q.x, q.y, n0), _wpos(along_x, q.x, q.y, n1), _wpos(along_x, p.x, p.y, n1)])
	var mesh := st.commit()
	# de winding hangt af van de as; dubbelzijdig maken is duurder, dus de driehoeken controleren
	_mesh_part(mat, _fix_winding(mesh), Transform3D.IDENTITY)


## Zet elke driehoek zo dat hij naar zijn normaal kijkt (Godot: met de klok mee van voren).
func _fix_winding(mesh: ArrayMesh) -> ArrayMesh:
	var arr := mesh.surface_get_arrays(0)
	var v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var nr: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
	for i in range(0, v.size(), 3):
		var face := (v[i + 2] - v[i]).cross(v[i + 1] - v[i])
		if face.dot(nr[i]) < 0.0:
			var t := v[i + 1]
			v[i + 1] = v[i + 2]
			v[i + 2] = t
	arr[Mesh.ARRAY_VERTEX] = v
	# geïndexeerd maken: de onderdelen van een ruimte zijn geïndexeerd (blokken), en zonder
	# indexen zou SurfaceTool.append_from deze driehoeken stilletjes weglaten
	var idx := PackedInt32Array()
	idx.resize(v.size())
	for i in v.size():
		idx[i] = i
	arr[Mesh.ARRAY_INDEX] = idx
	var out := ArrayMesh.new()
	out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return out


## Een lijst die uit de muur steekt: plint of lambriseringslijst.
func _trim(along_x: bool, face: float, inward: float, s0: float, s1: float, y: float, h: float, depth: float, mat: String) -> void:
	var mid := (s0 + s1) * 0.5
	var c := face + inward * depth * 0.5
	if along_x:
		_box(mat, null, Vector3(mid, y, c), Vector3(s1 - s0, h, depth))
	else:
		_box(mat, null, Vector3(c, y, mid), Vector3(depth, h, s1 - s0))


func _build_pitched_roof(c: Dictionary, x0: float, z0: float, w: float, d: float,
		knee: float, ridge: float, body: StaticBody3D) -> void:
	# Zadeldak met de nok langs x (of z): dakvlakken met dakramen, en spanten met
	# sporen, hanenbalk, makelaar en schoren (zoals op de examenzolder).
	var mat := String(c.get("material", "plafond"))
	var beam_mat := String(c.get("beam_material", "balk"))
	var along_x := String(c.get("ridge_axis", "x")) == "x"
	var span := d if along_x else w
	var length := w if along_x else d
	var run := span * 0.5 - wall_t
	var rise := ridge - knee
	var slope_len := sqrt(run * run + rise * rise)
	var angle := atan2(rise, run)
	var thick := 0.15
	var spacing := float(c.get("beam_spacing", 3.0))
	var count := int(floor((length - 1.0) / spacing))
	var start := (length - count * spacing) * 0.5
	var origin_corner := Vector3(x0, knee, z0)

	# dakramen: tussen spanten, in elk n-de vak
	var sky: Dictionary = c.get("skylights", {})
	var sky_size: Array = sky.get("size", [0.9, 1.3])
	var sky_every := int(sky.get("every", 2))
	var sky_at := float(sky.get("at", 0.45))
	var sky_sides: Array = sky.get("sides", [])

	for sgn: float in [-1.0, 1.0]:
		var side_name := ("north" if along_x else "west") if sgn < 0.0 else ("south" if along_x else "east")
		# U langs de nok, V langs de helling omhoog, beginpunt op de voet van het dakvlak
		var U0 := Vector3.RIGHT if along_x else Vector3.BACK
		var horiz := (Vector3.BACK if along_x else Vector3.RIGHT) * -sgn
		var V := (horiz * cos(angle) + Vector3.UP * sin(angle)).normalized()
		var foot := origin_corner + (Vector3.BACK if along_x else Vector3.RIGHT) * (wall_t if sgn < 0.0 else span - wall_t)
		var U := U0
		var N := V.cross(U)
		if N.y < 0.0:
			U = -U
			N = -N
		var basis := Basis(U, N, V)
		var holes: Array = []
		if side_name in sky_sides:
			for i in count:
				if i % sky_every != 0:
					continue
				var uc := start + spacing * (i + 0.5)
				var vc := slope_len * sky_at
				holes.append([uc - float(sky_size[0]) * 0.5, uc + float(sky_size[0]) * 0.5, vc - float(sky_size[1]) * 0.5, vc + float(sky_size[1]) * 0.5])
		var piece := func(u0: float, u1: float, v0: float, v1: float, m: String, th: float, col: bool) -> void:
			if u1 - u0 < 0.01 or v1 - v0 < 0.01:
				return
			var center := foot + U0 * ((u0 + u1) * 0.5) + V * ((v0 + v1) * 0.5) + N * (th * 0.5)
			_box(m, body if col else null, center, Vector3(u1 - u0, th, v1 - v0), basis)
		var cursor := 0.0
		for hole in holes:
			piece.call(cursor, hole[0], 0.0, slope_len + 0.2, mat, thick, true)
			piece.call(hole[0], hole[1], 0.0, hole[2], mat, thick, true)
			piece.call(hole[0], hole[1], hole[3], slope_len + 0.2, mat, thick, true)
			# glas in het gat, iets verdiept; werpt geen schaduw zodat maanlicht erdoor valt
			piece.call(hole[0], hole[1], hole[2], hole[3], String(sky.get("glass", "nachtglas")), 0.03, false)
			# kozijnrand
			var frame_m := String(sky.get("frame", "kozijn"))
			piece.call(hole[0] - 0.06, hole[0], hole[2], hole[3], frame_m, 0.2, false)
			piece.call(hole[1], hole[1] + 0.06, hole[2], hole[3], frame_m, 0.2, false)
			cursor = hole[1]
		piece.call(cursor, length, 0.0, slope_len + 0.2, mat, thick, true)

		# sporen van de spanten, net onder het dakvlak
		if bool(c.get("beams", true)):
			for i in count + 1:
				var p := start + i * spacing
				var center := foot + U0 * p + V * (slope_len * 0.5) - N * 0.1
				_box(beam_mat, null, center, Vector3(0.16, 0.2, slope_len), basis)

	if not bool(c.get("beams", true)):
		return
	var tie_y := knee + rise * float(c.get("tie_height", 0.5))
	var inset := (tie_y - knee) / rise * run
	var tie_len := span - 2.0 * wall_t - 2.0 * inset
	var brace_y := tie_y + (ridge - tie_y) * 0.55
	var brace_off := (ridge - brace_y) / rise * run
	for i in count + 1:
		var p := start + i * spacing
		var mid := Vector3(x0 + p, 0, z0 + d * 0.5) if along_x else Vector3(x0 + w * 0.5, 0, z0 + p)
		var across := Vector3.BACK if along_x else Vector3.RIGHT
		var bsize := Vector3(0.18, 0.22, tie_len) if along_x else Vector3(tie_len, 0.22, 0.18)
		_box(beam_mat, null, mid + Vector3.UP * tie_y, bsize)
		_box(beam_mat, null, mid + Vector3.UP * (tie_y + ridge) * 0.5, Vector3(0.16, ridge - tie_y, 0.16))
		# schoren van de voet van de makelaar schuin omhoog naar de sporen
		for s: float in [-1.0, 1.0]:
			var a_pt := mid + Vector3.UP * (tie_y + 0.1)
			var b_pt := mid + across * (brace_off * s) + Vector3.UP * brace_y
			var dir := (b_pt - a_pt)
			var y_axis := dir.normalized()
			var x_axis := (Vector3.RIGHT if along_x else Vector3.BACK)
			var z_axis := x_axis.cross(y_axis).normalized()
			_box(beam_mat, null, (a_pt + b_pt) * 0.5, Vector3(0.12, dir.length(), 0.12), Basis(x_axis, y_axis, z_axis))
	var ridge_size := Vector3(w, 0.22, 0.18) if along_x else Vector3(0.18, 0.22, d)
	_box(beam_mat, null, Vector3(x0 + w * 0.5, ridge - 0.12, z0 + d * 0.5), ridge_size)


# ---------------------------------------------------------------- deuren, ramen, lampen

## Ligt dit wereldpunt binnen een ruimte (niet buiten en niet in een tuin)?
func is_indoor(p: Vector3) -> bool:
	for level in data.get("levels", []):
		var e := float(level.get("elevation", 0.0))
		if absf(p.y - e) > 1.6:
			continue
		for r in level.get("rooms", []):
			if String(r.get("type", "")) == "outdoor":
				continue
			var rc: Array = r.get("rect", [0, 0, 0, 0])
			if p.x > float(rc[0]) and p.x < float(rc[0]) + float(rc[2]) and p.z > float(rc[1]) and p.z < float(rc[1]) + float(rc[3]):
				return true
	return false


func _build_door(def: Dictionary, lvl: Node3D, elev: float) -> void:
	if bool(def.get("opening", false)):
		return   # alleen een gat in de muur, zonder deurblad
	var door := Door.new()
	def = _door_look(def)
	var mat_name := String(def.get("material", defaults.get("door_material", "deur")))
	door.setup(def, defaults, wall_t, _material(mat_name, elev))
	if mat_name == "deur_groen":
		door.panel_material = _material("deur_paneel", elev)
	door.name = String(def.get("id", "deur"))
	var at: Array = def.get("at", [0, 0])
	door.position = Vector3(float(at[0]), 0, float(at[1]))
	if String(def.get("axis", "x")) == "z":
		door.rotation_degrees.y = 90.0
	lvl.add_child(door)
	doors.append(door)
	if bool(def.get("admin_label", false)):
		_admin_label(def, door, lvl)


## Uiterlijk van een deur uit wat eromheen ligt (building.json mag het zelf zetten met "style"):
## de deur naar de administratie wordt een groene dubbele deur met bovenlicht en opschrift,
## een deur tussen een gang en een lokaal krijgt een rondboognis erboven.
func _door_look(def: Dictionary) -> Dictionary:
	if _cur_level.is_empty() or def.has("style"):
		return def
	var at: Array = def.get("at", [0, 0])
	var rooms := _rooms_beside(_cur_level, float(at[0]), float(at[1]), String(def.get("axis", "x")))
	var types: Array = []
	var admin := false
	for r in rooms:
		types.append(String(r.get("type", "")))
		if String(r.get("name", "")).to_lower().contains("administratie"):
			admin = true
	var out := def.duplicate()
	if admin and not bool(def.get("exit", false)):
		out["style"] = "admin"
		out["double"] = true
		out["material"] = "deur_groen"
		out["transom"] = 0.55
		out["admin_label"] = true
	elif "corridor" in types and not ("hall" in types) and not bool(def.get("exit", false)) and not def.has("material"):
		out["arch_niche"] = true
	return out


## Opschrift boven de deur van de administratie, aan de gangkant.
func _admin_label(def: Dictionary, door: Door, lvl: Node3D) -> void:
	var at: Array = def.get("at", [0, 0])
	var axis := String(def.get("axis", "x"))
	var nrm := Vector3(0, 0, 1) if axis == "x" else Vector3(1, 0, 0)
	var side := 1.0
	for sgn: float in [-1.0, 1.0]:
		var p := Vector2(float(at[0]), float(at[1])) + Vector2(nrm.x, nrm.z) * sgn * 0.6
		for r in _cur_level.get("rooms", []):
			var rc: Array = r.get("rect", [0, 0, 0, 0])
			if p.x > float(rc[0]) and p.x < float(rc[0]) + float(rc[2]) and p.y > float(rc[1]) and p.y < float(rc[1]) + float(rc[3]) and String(r.get("type", "")) == "corridor":
				side = sgn
	var l := Label3D.new()
	l.text = "ADMINISTRATIE"
	l.font_size = 72
	l.pixel_size = 0.0032
	l.modulate = Color(0.78, 0.47, 0.16)
	l.shaded = true
	l.double_sided = false
	l.outline_size = 0
	l.position = Vector3(float(at[0]), door.height + door.transom + 0.3, float(at[1])) + nrm * side * (wall_t + 0.02)
	l.rotation.y = atan2(nrm.x * side, nrm.z * side)
	lvl.add_child(l)


## Stenen balustrade met spijlen en houten leuning langs één kant van een ruimte.
## gaps: stukken [van, tot] langs de kant zonder balustrade (waar een trap aankomt).
func _balustrade(side: String, x0: float, z0: float, w: float, d: float, body: StaticBody3D, gaps: Array = []) -> void:
	var along_x := side in ["north", "south"]
	var line := z0 if side == "north" else (z0 + d if side == "south" else (x0 if side == "west" else x0 + w))
	var a0 := x0 if along_x else z0
	var a1 := x0 + w if along_x else z0 + d
	# een stukje vrij laten aan de uiteinden waar een muur staat
	a0 += wall_t * 0.5
	a1 -= wall_t * 0.5
	if not gaps.is_empty():
		var holes: Array = []
		for gp in gaps:
			holes.append([float(gp[0]), float(gp[1])])
		for piece in OutsideBuilder._subtract([[a0, a1]], holes):
			_balustrade_piece(along_x, line, piece[0], piece[1], body)
		return
	_balustrade_piece(along_x, line, a0, a1, body)


func _balustrade_piece(along_x: bool, line: float, a0: float, a1: float, body: StaticBody3D) -> void:
	var length := a1 - a0
	if length <= 0.2:
		return
	var mid := (a0 + a1) * 0.5
	var at := func(a: float, y: float) -> Vector3:
		return Vector3(a, y, line) if along_x else Vector3(line, y, a)
	var sz := func(l: float, h: float, t: float) -> Vector3:
		return Vector3(l, h, t) if along_x else Vector3(t, h, l)
	_box("balustrade", null, at.call(mid, 0.08), sz.call(length, 0.16, 0.3))
	_box("balustrade", null, at.call(mid, 0.97), sz.call(length, 0.1, 0.26))
	_box("leuning_hout", null, at.call(mid, 1.05), sz.call(length, 0.06, 0.12))
	var n := int(length / 0.26)
	for i in n:
		var a := a0 + (i + 0.5) * length / n
		_box("balustrade", null, at.call(a, 0.54), sz.call(0.08, 0.76, 0.08))
	# één botsdoos over de hele lengte, iets hoger dan de leuning
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = sz.call(length, 1.2, 0.3)
	cs.shape = shape
	cs.position = at.call(mid, 0.6)
	body.add_child(cs)


func _inside_room(rooms: Array, p: Vector2) -> bool:
	for r in rooms:
		var rc: Array = r.get("rect", [0, 0, 0, 0])
		if p.x > float(rc[0]) and p.x < float(rc[0]) + float(rc[2]) and p.y > float(rc[1]) and p.y < float(rc[1]) + float(rc[3]):
			return true
	return false


func _build_windows(openings: Array, lvl: Node3D, elev: float, rooms: Array = []) -> void:
	var node := Node3D.new()
	node.name = "Windows"
	lvl.add_child(node)
	# glas is hard: je springt niet zomaar door een raam naar buiten
	var glass_body := StaticBody3D.new()
	glass_body.set_meta("surface", "tile")
	node.add_child(glass_body)
	_parts = {}
	for o in openings:
		if o.kind == "door":
			_door_dressing(o, rooms, glass_body)
			continue
		if o.kind != "window":
			continue
		var along_x: bool = o.axis == "x"
		var nrm := Vector3(0, 0, 1) if along_x else Vector3(1, 0, 0)
		# een raam zonder ruimte aan een van beide kanten hoort nergens bij: niet bouwen
		if not _inside_room(rooms, Vector2(o.x, o.z) + Vector2(nrm.x, nrm.z) * 0.6) and not _inside_room(rooms, Vector2(o.x, o.z) - Vector2(nrm.x, nrm.z) * 0.6):
			continue
		var a: float = o.x if along_x else o.z
		var n: float = o.z if along_x else o.x
		var wdt: float = o.width
		var y0: float = o.y0
		var y1: float = o.y1
		var hgt := y1 - y0
		var rise: float = o.get("rise", 0.0)
		var spring := y1 - rise
		var f: String = o.frame
		var style: String = o.get("style", "gang")
		# kozijn: smal en ondiep in het hart van de muur, zodat de diepe nis eromheen zichtbaar blijft
		var fd := 0.12
		var fw := 0.07
		_wbox(f, null, along_x, a - wdt * 0.5 + fw * 0.5, y0 + (spring - y0) * 0.5, n, fw, spring - y0, fd)
		_wbox(f, null, along_x, a + wdt * 0.5 - fw * 0.5, y0 + (spring - y0) * 0.5, n, fw, spring - y0, fd)
		_wbox(f, null, along_x, a, y0 + fw * 0.5, n, wdt, fw, fd + 0.04)
		if rise > 0.0:
			_arch_ring(f, along_x, a, n, wdt * 0.5, spring, rise, fw, fd)
		else:
			_wbox(f, null, along_x, a, y1 - fw * 0.5, n, wdt, fw, fd)
		var inner_w := wdt - fw * 2.0
		var bar := 0.035
		# sommige ramen aan de buitenkant staan open: het bovenlicht klapt naar binnen
		var outward := _window_outward(o, rooms, nrm)
		var open_tr := -1.0
		if style not in ["boog", "lood"] and outward != Vector3.ZERO and _window_open(o, elev):
			open_tr = y0 + hgt * 0.68
		match style:
			"boog":
				# vakken van ongeveer 30 x 40 cm, kalf op de aanzet van de boog
				var cols := maxi(2, int(round(inner_w / 0.32)))
				var rows := maxi(2, int(round((spring - y0 - fw) / 0.42)))
				for i in range(1, cols):
					var u := a - inner_w * 0.5 + inner_w * i / cols
					var dx := absf(u - a) / (wdt * 0.5 - fw * 0.5)
					var ytop := spring + rise * sqrt(maxf(0.0, 1.0 - dx * dx)) - fw * 0.5
					var thick := bar * (1.8 if cols % 2 == 0 and i == cols / 2 else 1.0)
					_wbox(f, null, along_x, u, (y0 + ytop) * 0.5, n, thick, ytop - y0, 0.06)
				for j in range(1, rows):
					var yy := y0 + fw + (spring - y0 - fw) * j / rows
					_wbox(f, null, along_x, a, yy, n, inner_w, bar, 0.06)
				_wbox(f, null, along_x, a, spring, n, inner_w, 0.07, fd)
				# in de boog nog een ring halverwege
				if rise > 0.3:
					_arch_ring(f, along_x, a, n, wdt * 0.25, spring, rise * 0.5, bar, 0.06, 8)
			"lood":
				# twee lichten met een stenen middenstijl en loden tussenroeden
				_wbox(f, null, along_x, a, (y0 + spring + rise * 0.6) * 0.5, n, 0.1, spring + rise * 0.6 - y0, fd)
				for j in range(1, 4):
					var yy := y0 + (spring - y0) * j / 4.0
					_wbox("spot_zwart", null, along_x, a, yy, n, inner_w, 0.02, 0.05)
			_:
				# gang en lokaal: twee grote ruiten onder, bovenlicht in twee delen
				var tr := y0 + hgt * 0.68
				_wbox(f, null, along_x, a, (y0 + y1) * 0.5, n, 0.06, hgt, fd)
				_wbox(f, null, along_x, a, tr, n, inner_w, 0.08, fd)
				# losse raamvleugels: een smalle rand binnen elk onderste vak
				for side: float in [-1.0, 1.0]:
					var cx := a + side * inner_w * 0.25
					var vw := inner_w * 0.5 - 0.05
					for yy: float in [y0 + fw + 0.02, tr - 0.06]:
						_wbox(f, null, along_x, cx, yy, n, vw, 0.04, 0.08)
					for ex: float in [-1.0, 1.0]:
						_wbox(f, null, along_x, cx + ex * (vw * 0.5 - 0.02), (y0 + tr) * 0.5, n, 0.04, tr - y0 - fw, 0.08)
		var gsize := Vector3(wdt, hgt, 0.02) if along_x else Vector3(0.02, hgt, wdt)
		if open_tr > 0.0:
			# alleen het glas onder; boven twee kleppen die naar binnen kantelen
			var lh := open_tr - y0
			_box(o.glass, null, Vector3(o.x, (y0 + open_tr) * 0.5, o.z), Vector3(wdt, lh, 0.02) if along_x else Vector3(0.02, lh, wdt))
			_open_transom(o, f, along_x, a, n, inner_w, open_tr, y1 - fw, -outward)
			var ow := OpenWindow.new()
			ow.outward = outward
			ow.width = inner_w
			ow.sill_drop = y1 - 0.3 - y0
			ow.position = Vector3(o.x, y1 - 0.3, o.z)
			ow.name = "OpenRaam"
			node.add_child(ow)
		else:
			_box(o.glass, null, Vector3(o.x, (y0 + y1) * 0.5, o.z), gsize)
		var gcs := CollisionShape3D.new()
		var gsh := BoxShape3D.new()
		gsh.size = Vector3(wdt, hgt, 0.2) if along_x else Vector3(0.2, hgt, wdt)
		gcs.shape = gsh
		gcs.position = Vector3(o.x, (y0 + y1) * 0.5, o.z)
		glass_body.add_child(gcs)
		# brede vensterbank over de hele diepte van de nis, en een radiator, aan de kant waar een ruimte ligt
		for sgn: float in [-1.0, 1.0]:
			var probe := Vector3(o.x, 0, o.z) + nrm * sgn * 0.6
			if not _inside_room(rooms, Vector2(probe.x, probe.z)):
				continue
			var depth := wall_t + 0.07 - fd * 0.5
			_wbox("kozijn", null, along_x, a, y0 + 0.025, n + sgn * (fd * 0.5 + depth * 0.5), wdt + 0.1, 0.05, depth)
			if y0 >= 0.75:
				var face := Vector3(o.x, 0, o.z) + nrm * sgn * wall_t
				_radiator(face + nrm * sgn * 0.09, minf(wdt, 1.4), minf(y0 - 0.3, 0.6), along_x)
	_commit_parts(node, elev)


## Wijst van binnen naar buiten als aan precies één kant van het raam een ruimte ligt; anders nul.
func _window_outward(o: Dictionary, rooms: Array, nrm: Vector3) -> Vector3:
	var plus := _inside_room(rooms, Vector2(o.x, o.z) + Vector2(nrm.x, nrm.z) * 0.6)
	var minus := _inside_room(rooms, Vector2(o.x, o.z) - Vector2(nrm.x, nrm.z) * 0.6)
	if plus == minus:
		return Vector3.ZERO
	return -nrm if plus else nrm


## Staat dit raam open? Vast per raam (niet per ronde), ongeveer een op de twaalf, zodat de
## webversie (die het gebouw uit Godot overneemt) dezelfde ramen open heeft.
func _window_open(o: Dictionary, elev: float) -> bool:
	if bool(o.get("open", false)):
		return true
	var key := "%d_%d_%d" % [int(round(o.x * 10.0)), int(round(o.z * 10.0)), int(round(elev))]
	return hash(key) % 12 == 0


## Twee kleppen in het bovenlicht, gekanteld naar binnen (de bovenkant komt naar je toe).
func _open_transom(o: Dictionary, f: String, along_x: bool, a: float, n: float, inner_w: float, y_lo: float, y_hi: float, inward: Vector3) -> void:
	var tilt := deg_to_rad(28.0)
	var axis := Vector3(1, 0, 0) if along_x else Vector3(0, 0, 1)
	var ang := tilt * (signf(inward.z) if along_x else -signf(inward.x))
	var basis := Basis(axis, ang)
	var h := y_hi - y_lo - 0.04
	var vw := inner_w * 0.5 - 0.05
	for side: float in [-1.0, 1.0]:
		var c := a + side * inner_w * 0.25
		var pivot := Vector3(c, y_lo + 0.03, n) if along_x else Vector3(n, y_lo + 0.03, c)
		var mid := pivot + basis * Vector3(0, h * 0.5, 0)
		var across := Vector3(vw, 0, 0) if along_x else Vector3(0, 0, vw)
		_box(o.glass, null, mid, Vector3(vw, h, 0.02) if along_x else Vector3(0.02, h, vw), basis)
		# rand van de klep
		for e: float in [-1.0, 1.0]:
			_box(f, null, pivot + basis * Vector3(0, h * 0.5 + e * (h * 0.5 - 0.02), 0), Vector3(vw, 0.04, 0.05) if along_x else Vector3(0.05, 0.04, vw), basis)
			var sidep := mid + across.normalized() * e * (vw * 0.5 - 0.02)
			_box(f, null, sidep, Vector3(0.04, h, 0.05) if along_x else Vector3(0.05, h, 0.04), basis)


## Boog van kozijnhout: korte blokjes langs een halve ellips (halve breedte hw, pijlhoogte rise).
func _arch_ring(mat: String, along_x: bool, a: float, n: float, hw: float, spring: float, rise: float, thick: float, depth: float, segs := 14) -> void:
	for k in segs:
		var t0 := PI * float(k) / segs
		var t1 := PI * float(k + 1) / segs
		var p0 := Vector2(a + cos(t0) * (hw - thick * 0.5), spring + sin(t0) * (rise - thick * 0.5))
		var p1 := Vector2(a + cos(t1) * (hw - thick * 0.5), spring + sin(t1) * (rise - thick * 0.5))
		var mid := (p0 + p1) * 0.5
		var d := p1 - p0
		_wbox(mat, null, along_x, mid.x, mid.y, n, d.length() + 0.01, thick, depth, atan2(d.y, d.x))


## Aankleding van een deur of doorgang in de muur: halfrond bovenlicht met roeden (hal) of
## een recht bovenlicht (administratie), en in een open doorgang uit de hal groene dubbele
## deuren die opengeslagen tegen de dagkant staan, zoals op de foto's.
func _door_dressing(o: Dictionary, rooms: Array, body: StaticBody3D) -> void:
	var fan: float = o.get("fan", 0.0)
	var transom: float = o.get("transom", 0.0)
	if fan <= 0.0 and transom <= 0.0:
		return
	var along_x: bool = o.axis == "x"
	var a: float = o.x if along_x else o.z
	var n: float = o.z if along_x else o.x
	var w: float = o.width
	var y1: float = o.get("door_h", o.y1)
	var f := "kozijn"
	var fd := 0.12
	if fan > 0.0:
		# kalf tussen deur en bovenlicht
		_wbox(f, null, along_x, a, y1 + transom * 0.5, n, w, transom, fd + 0.06)
		_arch_ring(f, along_x, a, n, w * 0.5, y1 + transom, fan, 0.08, fd, 16)
		# waaier: roeden van het midden naar de boog, en een kleine halve cirkel in het midden
		var spokes := 6
		var base := y1 + transom
		for k in range(1, spokes):
			var ang := PI * float(k) / spokes
			var r0 := w * 0.16
			var dir := Vector2(cos(ang) * (w * 0.5), sin(ang) * fan)
			var p0 := Vector2(a, base) + dir.normalized() * r0
			var p1 := Vector2(a, base) + dir * 0.96
			var mid := (p0 + p1) * 0.5
			var d := p1 - p0
			_wbox(f, null, along_x, mid.x, mid.y, n, d.length(), 0.035, 0.06, atan2(d.y, d.x))
		_arch_ring(f, along_x, a, n, w * 0.16, base, w * 0.16, 0.05, 0.06, 8)
		_box("nachtglas", null, _wpos(along_x, a, base + fan * 0.5, n), Vector3(w, fan, 0.02) if along_x else Vector3(0.02, fan, w))
	else:
		# recht bovenlicht met vier ruiten
		var gy0 := y1 + 0.1
		_wbox(f, null, along_x, a, y1 + 0.05, n, w, 0.1, fd + 0.06)
		_wbox(f, null, along_x, a, y1 + transom - 0.04, n, w, 0.08, fd)
		for i in range(1, 4):
			_wbox(f, null, along_x, a - w * 0.5 + w * i / 4.0, gy0 + (transom - 0.18) * 0.5, n, 0.035, transom - 0.18, 0.06)
		_box("nachtglas", null, _wpos(along_x, a, gy0 + (transom - 0.14) * 0.5, n), Vector3(w, transom - 0.14, 0.02) if along_x else Vector3(0.02, transom - 0.14, w))
	if not bool(o.get("opening", false)):
		return
	# open doorgang uit de hal: de deuren staan open aan de kant zonder hal
	var nrm := Vector2(0, 1) if along_x else Vector2(1, 0)
	var side := 0.0
	for sgn: float in [-1.0, 1.0]:
		var p := Vector2(o.x, o.z) + nrm * sgn * 0.6
		for r in rooms:
			var rc: Array = r.get("rect", [0, 0, 0, 0])
			if p.x > float(rc[0]) and p.x < float(rc[0]) + float(rc[2]) and p.y > float(rc[1]) and p.y < float(rc[1]) + float(rc[3]):
				if String(r.get("type", "")) != "hall":
					side = sgn
	if side == 0.0:
		return
	var leaf := w * 0.5 - 0.03
	var face := n + side * wall_t
	for e: float in [-1.0, 1.0]:
		_leaf_open(along_x, a + e * (w * 0.5 - 0.035), face + side * (leaf * 0.5 + 0.02), leaf, y1 - 0.02, body)


## Een opengeslagen groen deurblad haaks op de muur (vast, alleen aankleding), met glas in
## 2 x 3 vakken boven en twee lichtere panelen onder. Het blad ligt langs n, dik langs a.
func _leaf_open(along_x: bool, a: float, n: float, leaf: float, h: float, body: StaticBody3D) -> void:
	var t := 0.05
	var put := func(mat: String, dn: float, y: float, sn: float, sy: float, st: float, col: StaticBody3D) -> void:
		_box(mat, col, _wpos(along_x, a, y, n + dn), Vector3(st, sy, sn) if along_x else Vector3(sn, sy, st))
	var gy0 := h * 0.5
	var gy1 := h - 0.12
	# stijlen en dorpels rond het glas, glas in het midden
	put.call("deur_groen", 0.0, gy0 * 0.5, leaf, gy0, t, body)
	put.call("deur_groen", 0.0, (gy1 + h) * 0.5, leaf, h - gy1, t, null)
	put.call("deur_groen", -leaf * 0.5 + 0.05, (gy0 + gy1) * 0.5, 0.1, gy1 - gy0, t, null)
	put.call("deur_groen", leaf * 0.5 - 0.05, (gy0 + gy1) * 0.5, 0.1, gy1 - gy0, t, null)
	put.call("nachtglas", 0.0, (gy0 + gy1) * 0.5, leaf - 0.2, gy1 - gy0, 0.012, null)
	put.call("deur_groen", 0.0, gy0 + (gy1 - gy0) / 3.0, leaf - 0.2, 0.035, 0.03, null)
	put.call("deur_groen", 0.0, gy0 + (gy1 - gy0) * 2.0 / 3.0, leaf - 0.2, 0.035, 0.03, null)
	put.call("deur_groen", 0.0, (gy0 + gy1) * 0.5, 0.035, gy1 - gy0, 0.03, null)
	# panelen onder, lichter groen
	for k: float in [-1.0, 1.0]:
		put.call("deur_paneel", k * leaf * 0.22, gy0 * 0.5, leaf * 0.32, gy0 - 0.3, t + 0.014, null)


## Ledenradiator: buis bovenaan en onderaan met verticale leden ertussen.
func _radiator(base: Vector3, width: float, height: float, along_x: bool) -> void:
	var y0 := 0.12
	var count := int(width / 0.06)
	for i in count:
		var off := -width * 0.5 + (i + 0.5) * width / count
		var p := base + (Vector3(off, y0 + height * 0.5, 0) if along_x else Vector3(0, y0 + height * 0.5, off))
		var size := Vector3(0.035, height, 0.09) if along_x else Vector3(0.09, height, 0.035)
		_box("radiator", null, p, size)
	for yy: float in [y0 + 0.03, y0 + height - 0.03]:
		var p := base + Vector3.UP * yy
		var size := Vector3(width, 0.04, 0.05) if along_x else Vector3(0.05, 0.04, width)
		_box("radiator", null, p, size)
	# aanvoerbuis naar de vloer
	var pipe := base + (Vector3(width * 0.5 + 0.05, y0 * 0.5 + 0.05, 0) if along_x else Vector3(0, y0 * 0.5 + 0.05, width * 0.5 + 0.05))
	_box("radiator", null, pipe, Vector3(0.025, y0 + 0.1, 0.025))


func _build_light(def: Dictionary, level: Dictionary, lvl: Node3D) -> void:
	var at: Array = def.get("at", [0, 0, 3])
	var y := float(at[2]) if at.size() > 2 else float(level.get("height", 3.2)) - 0.4
	var fixture := String(def.get("fixture", "bulb"))
	# geen hanglamp boven een trap of trapgat (in de looplijn): daar hangen wandlampen van de
	# trap zelf (StairBuilder)
	if fixture in ["dome", "bulb", "globe", ""] and _over_stair(level, float(at[0]), float(at[1])):
		return
	# hangt de lamp in een trapgat (geen plafond erboven)? Dan loopt het snoer door tot het
	# eerste plafond dat er wel is; zonder plafond erboven komt er geen hanglamp
	if fixture in ["dome", "bulb", ""] and _in_holes(ceiling_holes.get(String(level.get("id", "")), []), float(at[0]), float(at[1])):
		var top := _ceiling_above(level, float(at[0]), float(at[1]))
		if top == INF:
			return
		def = def.duplicate()
		def["hang"] = top - float(level.get("elevation", 0.0)) - y
	var light := FlickerLight.new()
	light.setup(def, shadows)
	light.position = Vector3(float(at[0]), y, float(at[1]))
	light.rotation_degrees.y = float(def.get("rot", 0.0))
	lvl.add_child(light)
	lights.append(light)


## Ligt dit punt van een verdieping boven of in een trap (van deze verdieping, erdoorheen, of
## aankomend in het trapgat)?
func _over_stair(level: Dictionary, x: float, z: float) -> bool:
	var e := float(level.get("elevation", 0.0))
	for st in data.get("stairs", []):
		var lo := level_by_id(String(st.get("level", "")))
		var hi := level_by_id(String(st.get("to", "")))
		if lo.is_empty() or hi.is_empty():
			continue
		if e < float(lo.get("elevation", 0.0)) - 0.01 or e > float(hi.get("elevation", 0.0)) + 0.01:
			continue
		var rc: Array = st.get("rect", [0, 0, 0, 0])
		if x > float(rc[0]) - 0.3 and x < float(rc[0]) + float(rc[2]) + 0.3 and z > float(rc[1]) - 0.3 and z < float(rc[1]) + float(rc[3]) + 0.3:
			return true
	return false


func _in_holes(holes: Array, x: float, z: float) -> bool:
	for h in holes:
		if x > float(h[0]) and x < float(h[0]) + float(h[2]) and z > float(h[1]) and z < float(h[1]) + float(h[3]):
			return true
	return false


## Hoogte (wereld) van het eerste echte plafond boven dit punt, of INF.
func _ceiling_above(level: Dictionary, x: float, z: float) -> float:
	var e0 := float(level.get("elevation", 0.0))
	var levels: Array = data.get("levels", []).duplicate()
	levels.sort_custom(func(p, q): return float(p.get("elevation", 0.0)) < float(q.get("elevation", 0.0)))
	for l in levels:
		var e := float(l.get("elevation", 0.0))
		if e < e0 - 0.01:
			continue
		for r in l.get("rooms", []):
			var rc: Array = r.get("rect", [0, 0, 0, 0])
			if String(r.get("type", "")) == "outdoor" or String(r.get("ceiling", {}).get("type", "flat")) == "none":
				continue
			if x > float(rc[0]) and x < float(rc[0]) + float(rc[2]) and z > float(rc[1]) and z < float(rc[1]) + float(rc[3]):
				if not _in_holes(ceiling_holes.get(String(l.get("id", "")), []), x, z):
					return e + float(r.get("height", l.get("height", 3.2)))
	return INF



# ---------------------------------------------------------------- inrichting

func _build_prop(prop: Dictionary, room: Dictionary, node: Node3D, elev: float) -> void:
	match String(prop.get("type", "")):
		"exam_desks":
			_exam_desks(prop, room, node, elev)
		"classroom":
			var p := prop.duplicate()
			if not p.has("front"):
				p["front"] = String(room.get("board", _auto_front(room, _cur_level)))
			furnisher().classroom(p, room, _cur_level, node, elev)
		"classroom_old":
			_classroom(prop, room, node, elev)
		"library":
			furnisher().library(room, _cur_level, node, elev)
		"aula":
			furnisher().aula(room, _cur_level, node, elev)
		"canteen":
			furnisher().canteen(room, _cur_level, node, elev)
		"lockers":
			furnisher().lockers(room, _cur_level, node, elev)
		"gym":
			furnisher().gym(room, _cur_level, node, elev)
		"changing_room":
			furnisher().changing_room(room, _cur_level, node, elev)
		"commons":
			furnisher().commons(room, _cur_level, node, elev)
		"office":
			furnisher().office(room, _cur_level, node, elev)
		"teachers_room":
			furnisher().teachers_room(room, _cur_level, node, elev)
		_:
			errors.append("Onbekend prop-type: %s" % prop.get("type", ""))


func _exam_desks(prop: Dictionary, room: Dictionary, node: Node3D, elev: float) -> void:
	# Losse examentafeltjes met stoel, in rijen. Eén mesh via MultiMesh, één collider per tafel.
	var rect: Array = room.get("rect")
	var area: Array = prop.get("area", [float(rect[0]) + 1.5, float(rect[1]) + 1.5, float(rect[2]) - 3.0, float(rect[3]) - 3.0])
	var spacing: Array = prop.get("spacing", [1.5, 1.25])
	var jitter := float(prop.get("jitter", 0.06))
	var fallen := float(prop.get("fallen", 0.03))
	var facing_yaw := {"north": 0.0, "east": -PI * 0.5, "south": PI, "west": PI * 0.5}.get(String(prop.get("facing", "north")), 0.0) as float
	var rng := RandomNumberGenerator.new()
	rng.seed = int(prop.get("seed", 1907))

	var desk_mesh := _desk_mesh(elev)
	var transforms: Array[Transform3D] = []
	var body := StaticBody3D.new()
	body.name = "ExamDesks"
	node.add_child(body)
	var cols := int(floor(float(area[2]) / float(spacing[0]))) + 1
	var rows := int(floor(float(area[3]) / float(spacing[1]))) + 1
	for r in rows:
		for c in cols:
			var pos := Vector3(float(area[0]) + c * float(spacing[0]), 0, float(area[1]) + r * float(spacing[1]))
			pos.x += rng.randf_range(-jitter, jitter)
			pos.z += rng.randf_range(-jitter, jitter)
			var yaw := facing_yaw + rng.randf_range(-jitter, jitter) * 0.8
			var basis := Basis(Vector3.UP, yaw)
			var is_fallen := false
			if rng.randf() < fallen:
				# omgevallen tafeltje
				basis = Basis(Vector3.UP, rng.randf() * TAU) * Basis(Vector3.RIGHT, PI * 0.5)
				pos.y = 0.25
				is_fallen = true
			var xf := Transform3D(basis, pos)
			transforms.append(xf)
			# tafel en stoel apart, zodat je op de stoel kunt beginnen
			var cs := CollisionShape3D.new()
			var shape := BoxShape3D.new()
			shape.size = Vector3(0.8, 0.78, 0.5)
			cs.shape = shape
			cs.transform = xf * Transform3D(Basis(), Vector3(0, 0.39, 0.0))
			body.add_child(cs)
			var ch := CollisionShape3D.new()
			var chs := BoxShape3D.new()
			chs.size = Vector3(0.44, 0.9, 0.44)
			ch.shape = chs
			ch.transform = xf * Transform3D(Basis(), Vector3(0, 0.45, 0.5))
			ch.add_to_group("chair_shape")
			body.add_child(ch)
			if not is_fallen:
				var seat := Node3D.new()
				seat.add_to_group("chair_seat")
				node.add_child(seat)
				seat.transform = xf * Transform3D(Basis(), Vector3(0, 0.0, 0.52))
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = desk_mesh
	mm.instance_count = transforms.size()
	for i in transforms.size():
		mm.set_instance_transform(i, transforms[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.name = "ExamDeskMesh"
	mmi.multimesh = mm
	node.add_child(mmi)


## Standaardlokaal: digibord voorin, rijen duotafels met twee stoelen, docententafel.
## "front" is de muur waar het bord hangt (north, south, west, east). Alles staat haaks,
## dus maten worden met abs() omgezet naar een rechte doos.
func _classroom(prop: Dictionary, room: Dictionary, node: Node3D, elev: float) -> void:
	var rc: Array = room.get("rect")
	var x0 := float(rc[0]) + wall_t
	var z0 := float(rc[1]) + wall_t
	var w := float(rc[2]) - wall_t * 2.0
	var d := float(rc[3]) - wall_t * 2.0
	var cfg: Dictionary = defaults.get("classroom", {})
	var front := String(prop.get("front", "west"))
	var depth := w if front in ["west", "east"] else d
	var span := d if front in ["west", "east"] else w
	# zoveel tafels als er passen, hooguit de standaardindeling
	var rows := clampi(int(prop.get("rows", cfg.get("rows", 4))), 1, maxi(1, int(span / 1.7)))
	var per_row := clampi(int(prop.get("desks_per_row", cfg.get("desks_per_row", 4))), 1, maxi(1, int((depth - 2.6) / 1.15)))
	var yaws := {"west": PI * 0.5, "east": -PI * 0.5, "north": 0.0, "south": PI}
	var face_board := Basis(Vector3.UP, float(yaws[front]))   # -z van deze basis wijst naar het bord

	_parts = {}
	var body := StaticBody3D.new()
	body.name = "Classroom"
	node.add_child(body)
	var board := _class_point(front, x0, z0, w, d, 0.04, span * 0.5)
	_box("digibord", null, board + Vector3.UP * 1.55, (face_board * Vector3(1.9, 1.15, 0.05)).abs())
	_box("plint", null, board + Vector3.UP * 0.94 + face_board * Vector3(0, 0, 0.05), (face_board * Vector3(1.9, 0.04, 0.12)).abs())
	_duo_table(_class_point(front, x0, z0, w, d, 1.3, span * 0.78), face_board.rotated(Vector3.UP, PI), body, 1.5, false)
	var start_a := 2.6
	var row_gap := (depth - start_a - 0.5) / float(maxi(1, per_row))
	var col_gap := span / float(rows)
	for r in rows:
		for c in per_row:
			var p := _class_point(front, x0, z0, w, d, start_a + (c + 0.3) * row_gap, col_gap * (r + 0.5))
			_duo_table(p, face_board, body, 1.3, true)
	_commit_parts(node, elev)


## Punt in een lokaal: a = afstand vanaf de bordmuur, b = afstand langs die muur.
func _class_point(front: String, x0: float, z0: float, w: float, d: float, a: float, b: float) -> Vector3:
	match front:
		"west":
			return Vector3(x0 + a, 0, z0 + b)
		"east":
			return Vector3(x0 + w - a, 0, z0 + d - b)
		"north":
			return Vector3(x0 + w - b, 0, z0 + a)
		_:
			return Vector3(x0 + b, 0, z0 + d - a)


## Duotafel (wit blad, bordeauxrood frame); met chairs ook twee houten stoelen erachter.
## De basis kijkt met -z naar voren (naar het bord).
func _duo_table(p: Vector3, b: Basis, body: StaticBody3D, length := 1.3, chairs := false) -> void:
	_box("duotafel_blad", null, p + Vector3.UP * 0.74, (b * Vector3(length, 0.025, 0.5)).abs())
	for sx: float in [-1.0, 1.0]:
		_box("duotafel_frame", null, p + b * Vector3(sx * (length * 0.5 - 0.06), 0.36, 0), (b * Vector3(0.035, 0.72, 0.42)).abs())
	_box("duotafel_frame", null, p + b * Vector3(0, 0.66, -0.2), (b * Vector3(length - 0.1, 0.12, 0.02)).abs())
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = (b * Vector3(length, 0.76, 0.5)).abs()
	cs.shape = shape
	cs.position = p + Vector3.UP * 0.38
	body.add_child(cs)
	if not chairs:
		return
	for sx: float in [-0.32, 0.32]:
		var c := p + b * Vector3(sx * length / 1.3, 0, 0.48)
		_box("stoel_hout", null, c + Vector3.UP * 0.45, (b * Vector3(0.42, 0.03, 0.4)).abs())
		_box("stoel_hout", null, c + b * Vector3(0, 0.76, 0.19), (b * Vector3(0.42, 0.24, 0.025)).abs())
		for q in [Vector3(-0.18, 0, -0.16), Vector3(0.18, 0, -0.16), Vector3(-0.18, 0, 0.17), Vector3(0.18, 0, 0.17)]:
			var hgt := 0.44 if q.z < 0.0 else 0.88
			_box("duotafel_frame", null, c + b * Vector3(q.x, hgt * 0.5, q.z), (b * Vector3(0.02, hgt, 0.02)).abs())


func _desk_mesh(elev: float) -> ArrayMesh:
	# Examentafel zoals op de zolder: houten blad, witte zijwangen en voorschot met
	# stopcontacten; houten stoel met donker onderstel.
	var mesh := ArrayMesh.new()
	var wood := SurfaceTool.new()
	wood.begin(Mesh.PRIMITIVE_TRIANGLES)
	var frame := SurfaceTool.new()
	frame.begin(Mesh.PRIMITIVE_TRIANGLES)
	var metal := SurfaceTool.new()
	metal.begin(Mesh.PRIMITIVE_TRIANGLES)
	# tafelblad 80 x 50, hoogte 75
	_append_box(wood, Vector3(0, 0.74, 0), Vector3(0.8, 0.03, 0.5))
	for x in [-0.37, 0.37]:
		_append_box(frame, Vector3(x, 0.36, 0), Vector3(0.04, 0.72, 0.46))
	_append_box(frame, Vector3(0, 0.6, -0.22), Vector3(0.7, 0.22, 0.02))
	for x in [-0.08, 0.08]:
		_append_box(metal, Vector3(x, 0.6, -0.235), Vector3(0.06, 0.06, 0.01))
	# stoel achter het tafeltje (zitrichting -z)
	_append_box(wood, Vector3(0, 0.45, 0.5), Vector3(0.42, 0.025, 0.4))
	_append_box(wood, Vector3(0, 0.74, 0.69), Vector3(0.42, 0.26, 0.02), Basis(Vector3.RIGHT, -0.12))
	for p in [Vector3(-0.18, 0, 0.33), Vector3(0.18, 0, 0.33), Vector3(-0.18, 0, 0.67), Vector3(0.18, 0, 0.67)]:
		var hgt := 0.44 if p.z < 0.5 else 0.86
		_append_box(metal, Vector3(p.x, hgt * 0.5, p.z), Vector3(0.022, hgt, 0.022))
	wood.commit(mesh)
	mesh.surface_set_material(0, _material("tafelblad", elev))
	frame.commit(mesh)
	mesh.surface_set_material(1, _material("tafel_frame", elev))
	metal.commit(mesh)
	var mm := StandardMaterial3D.new()
	mm.albedo_color = Color(0.12, 0.12, 0.13)
	mm.metallic = 0.6
	mm.roughness = 0.5
	mesh.surface_set_material(2, mm)
	return mesh


# ---------------------------------------------------------------- hulpfuncties

func _append_box(st: SurfaceTool, pos: Vector3, size: Vector3, basis := Basis()) -> void:
	var bm := BoxMesh.new()
	bm.size = size
	st.append_from(bm, 0, Transform3D(basis, pos))


## Voegt een blok toe aan de mesh-onderdelen van de huidige ruimte, en (als body niet null is) een botsvorm.
func _box(mat: String, body: StaticBody3D, pos: Vector3, size: Vector3, basis := Basis()) -> void:
	if not _window_probes.is_empty():
		var bb := AABB(pos - size * 0.5, size)
		if basis == Basis():
			for wp in _window_probes:
				if bb.intersects(wp.box) and not _window_blocked.has(wp.name):
					_window_blocked[wp.name] = true
					print("RAAM DICHT: %s door %s %s (%s)" % [wp.name, mat, str(pos.snapped(Vector3.ONE * 0.01)), get_stack()[1].function])
	if _probe != AABB() and AABB(pos - size * 0.5, size).intersects(_probe):
		print("PROBE box %s pos %s size %s
%s" % [mat, str(pos), str(size), "
".join(get_stack().slice(1, 4).map(func(f): return "   %s:%d" % [f.function, f.line]))])
	if _audit_on and body == null:
		var corners := AABB()
		for i in 8:
			var c := Vector3(size.x * (0.5 if i & 1 else -0.5), size.y * (0.5 if i & 2 else -0.5), size.z * (0.5 if i & 4 else -0.5))
			var w := pos + basis * c
			corners = AABB(w, Vector3.ZERO) if i == 0 else corners.expand(w)
		_audit_pending.append({"mat": mat, "box": corners, "from": get_stack()[1].function if get_stack().size() > 1 else ""})
	if not _parts.has(mat):
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		_parts[mat] = st
	_append_box(_parts[mat], pos, size, basis)
	if body != null:
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = size
		cs.shape = shape
		cs.transform = Transform3D(basis, pos)
		body.add_child(cs)


## Zet de verzamelde onderdelen om in meshes. Materialen met "cast_shadow": false (glas)
## komen in een eigen mesh zonder schaduw, zodat maanlicht erdoor valt.
func _commit_parts(node: Node3D, elev: float) -> void:
	for a in _audit_pending:
		a["box"] = AABB(a["box"].position + Vector3(0, elev, 0), a["box"].size)
		a["elev"] = elev
		audit_boxes.append(a)
	_audit_pending = []
	var solid := ArrayMesh.new()
	var clear := ArrayMesh.new()
	for mat in _parts:
		var target := solid if bool(_mat_def(mat).get("cast_shadow", true)) else clear
		(_parts[mat] as SurfaceTool).commit(target)
		target.surface_set_material(target.get_surface_count() - 1, _material(mat, elev))
	for pair in [[solid, "Mesh", GeometryInstance3D.SHADOW_CASTING_SETTING_ON], [clear, "Glass", GeometryInstance3D.SHADOW_CASTING_SETTING_OFF]]:
		var m: ArrayMesh = pair[0]
		if m.get_surface_count() == 0:
			continue
		var mi := MeshInstance3D.new()
		mi.name = pair[1]
		mi.mesh = m
		mi.cast_shadow = pair[2]
		node.add_child(mi)
	_parts = {}


func _material(mat_name: String, elev: float) -> Material:
	if mat_name in ["nachtglas", "glas"]:
		return glass_material()
	var key := "%s@%.2f" % [mat_name, elev]
	if _mat_cache.has(key):
		return _mat_cache[key]
	var def := _mat_def(mat_name)
	if def.is_empty():
		errors.append("Onbekend materiaal: %s" % mat_name)
	var m := ShaderMaterial.new()
	m.shader = _shader
	# naam voor de webexport (scripts/tools/web_export.gd)
	m.set_meta("hh_mat", mat_name)
	m.set_shader_parameter("pattern", PATTERNS.get(String(def.get("pattern", "plaster")), 0))
	m.set_shader_parameter("base_color", Color(String(def.get("base", "#c8bc9c"))))
	m.set_shader_parameter("accent_color", Color(String(def.get("accent", "#4f6b5c"))))
	m.set_shader_parameter("grout_color", Color(String(def.get("grout", "#8d8a7c"))))
	m.set_shader_parameter("motif_color", Color(String(def.get("motif", "#a0663a"))))
	m.set_shader_parameter("motif_strength", float(def.get("motif_strength", 0.0)))
	m.set_shader_parameter("motif_kind", MOTIFS.get(String(def.get("motif_kind", "rond")), 0))
	m.set_shader_parameter("rail_color", Color(String(def.get("rail", "#e9e5da"))))
	m.set_shader_parameter("tile_size", float(def.get("tile_size", 0.15)))
	m.set_shader_parameter("wainscot_height", float(def.get("wainscot_height", 1.5)))
	m.set_shader_parameter("roughness_base", float(def.get("roughness", 0.85)))
	m.set_shader_parameter("grime", float(def.get("grime", 0.35)))
	m.set_shader_parameter("emission_strength", float(def.get("emission", 0.0)))
	m.set_shader_parameter("floor_y", elev)
	m.set_shader_parameter("bump_strength", float(def.get("bump", 1.0)))
	if def.has("pbr"):
		var alb := load_tex(String(def["pbr"]), "Color")
		if alb != null:
			m.set_shader_parameter("use_tex", true)
			m.set_shader_parameter("tex_albedo", alb)
			m.set_shader_parameter("tex_normal", load_tex(String(def["pbr"]), "NormalGL"))
			m.set_shader_parameter("tex_rough", load_tex(String(def["pbr"]), "Roughness"))
			m.set_shader_parameter("tex_scale", float(def.get("pbr_scale", 1.0)))
			m.set_shader_parameter("tex_mode", 1 if String(def.get("pbr_mode", "detail")) == "full" else 0)
			m.set_shader_parameter("tex_strength", float(def.get("pbr_strength", 1.0)))
			m.set_shader_parameter("normal_strength", float(def.get("normal_strength", 1.0)))
			if def.has("pbr2"):
				var alb2 := load_tex(String(def["pbr2"]), "Color")
				if alb2 != null:
					m.set_shader_parameter("use_tex2", true)
					m.set_shader_parameter("tex_albedo2", alb2)
	_mat_cache[key] = m
	return m


## Volgorde: data/materials.json (de bibliotheek), dan het gebouwbestand, dan de ingebouwde set.
func _mat_def(mat_name: String) -> Dictionary:
	if _library.has(mat_name) and _library[mat_name] is Dictionary:
		return _library[mat_name]
	var defs: Dictionary = data.get("materials", {})
	if defs.has(mat_name):
		return defs[mat_name]
	return BUILTIN_MATERIALS.get(mat_name, {})


## Doorzichtig glas met een lichte weerspiegeling; werpt geen schaduw.
func glass_material() -> StandardMaterial3D:
	if _glass == null:
		_glass = StandardMaterial3D.new()
		_glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		_glass.albedo_color = Color(0.55, 0.62, 0.68, 0.14)
		_glass.roughness = 0.04
		_glass.metallic = 0.3
		_glass.cull_mode = BaseMaterial3D.CULL_DISABLED
	return _glass


## Glas laat daglicht zien (dag) of de nachtlucht.
func set_daylight(day: bool) -> void:
	for key in _mat_cache:
		if String(key).begins_with("nachtglas@"):
			var m: ShaderMaterial = _mat_cache[key]
			m.set_shader_parameter("base_color", Color("#e4ecf5") if day else Color("#1c2433"))
			m.set_shader_parameter("emission_strength", 2.5 if day else 0.25)
		elif String(key).begins_with("glas_in_lood@"):
			(_mat_cache[key] as ShaderMaterial).set_shader_parameter("emission_strength", 1.1 if day else 0.06)
