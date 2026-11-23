class_name WebExport
extends RefCounted
## Schrijft de complete, door Godot opgebouwde wereld weg voor de webversie (map web/):
## dezelfde bouwcode, dus dezelfde school tot op de millimeter. Start: `--webexport` (zie main.gd).
##
## Uitvoer in web/public/world/:
##   world.bin   gzip van [magic "HHW2", u32 lengte JSON, JSON, opvulling tot 4, binaire blokken]
##   tex_N.png   textures die de inrichting zelf tekent (schilderijen, kaarten, posters)
##
## De geometrie wordt per vak van CHUNK x CHUNK_Y x CHUNK meter samengevoegd. Per hoekpunt:
## positie als int16 (per mesh een eigen oorsprong en schaal), normaal als int8, en vier int16
## (materiaal, vloerhoogte x 100, lampnummer + 1, vlaggen). Zo tekent de webversie bijna alles
## met één shader in een paar draw calls per vak.
##
## Objecten met spellogica (deuren, kasten, sleutels, labjassen, de poort, het schaakbord) gaan
## als eigen boompje mee, met hun scriptvariabelen; verwijzingen naar knopen worden nummers.
## Wat het script niet zelf beweegt (kozijn, kastwanden) gaat gewoon in de vaste geometrie.

const OUT_DIR := "res://web/public/world"
const CHUNK := 12.0
const CHUNK_Y := 4.0
## Hele boompje beweegt of verdwijnt (oppakken): niets daarvan in de vaste geometrie.
const WHOLE := ["pickup.gd", "tool_pickup.gd", "phone_pickup.gd", "furnish_labcoat.gd", "alarm_clock.gd", "chess_display.gd", "annotate_board.gd", "board_canvas.gd", "open_window.gd"]
## Objecten met spellogica; wat hun scriptvariabelen aanwijzen beweegt, de rest staat vast.
const PARTIAL := ["door.gd", "hide_spot.gd", "courtyard_gate.gd", "seat.gd"]
## Niet exporteren (speler, docenten, monster, schermen): de webversie maakt die zelf.
const SKIP := ["player.gd", "teacher.gd", "humanoid.gd", "humanoid_model.gd", "monster_body.gd", "hud.gd", "radar_view.gd", "director.gd", "look.gd", "title.gd", "pause.gd"]

var main: Node
var mats: Array = []          # materiaalbeschrijvingen (JSON)
var _mat_ids := {}            # sleutel -> nummer
var textures: Array = []      # bestandsnamen
var _tex_ids := {}            # instance id -> nummer
var chunks := {}              # Vector3i -> {sleutel batch -> Acc}
var meshes: Array = []        # JSON per mesh (vaste batches en objectmeshes)
var blob := StreamPeerBuffer.new()
var boxes := PackedFloat32Array()   # per doos: middelpunt 3, basis 9 (kolommen x halve maat), laag
var tri_colliders: Array = []
## Vloersoort per vaste doos (meta "surface" van het StaticBody3D, voor de voetstappen van de
## speler), als reeksen [eerste doos, aantal, soort]; soort "" is gewoon (tegels).
var box_surf: Array = []
var objects: Array = []
var lamps: Array = []
var _lamp_of_mat := {}        # instance id van FlickerLight._mat -> lampnummer
var labels: Array = []
var sounds: Array = []
var _mesh_ref := {}           # instance id van een Mesh (objecten) -> nummer
var stats := {"tris": 0, "verts": 0, "boxes": 0, "objects": 0}
## Knoop (instance id) -> {"obj": objectnummer, "node": knoopnummer} of {"lamp": lampnummer},
## zodat scriptvariabelen van de bouwer en de regie naar objecten en lampen kunnen wijzen.
var _global_ref := {}


class Acc:
	var pos := PackedVector3Array()
	var nrm := PackedVector3Array()
	var att := PackedInt32Array()   # 4 per hoekpunt
	var col := PackedColorArray()
	var uv := PackedVector2Array()
	var idx := PackedInt32Array()
	var has_col := false
	var has_uv := false
	var kind := "opaque"
	var mat := -1               # alleen voor tex/trans: het materiaal van de hele batch
	var shadow := true
	var double := false


static func run(p_main: Node) -> void:
	var e := WebExport.new()
	e.main = p_main
	var t0 := Time.get_ticks_msec()
	e._export()
	print("WEBEXPORT klaar in %d ms: %s" % [Time.get_ticks_msec() - t0, JSON.stringify(e.stats)])


func _export() -> void:
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(OUT_DIR))
	_lamp_pass(main)
	_walk(main, false)
	_nav()
	_write()


# ------------------------------------------------------------------ boom aflopen

func _script_name(n: Node) -> String:
	var sc = n.get_script()
	if sc == null:
		return ""
	return String(sc.resource_path).get_file()


## Lampen eerst: hun gloeiende materiaal krijgt per hoekpunt het lampnummer.
func _lamp_pass(root: Node) -> void:
	var stack: Array = [root]
	while not stack.is_empty():
		var n: Node = stack.pop_back()
		if n is FlickerLight:
			var f: FlickerLight = n
			var li := lamps.size()
			var light: OmniLight3D = f._light
			var d := {
				"pos": _v3(light.global_position if light else f.global_position),
				"root": _v3(f.global_position),
				"state": f.state, "group": f.group_tag, "fixture": f.fixture,
				"energy": f.energy, "range": f.light_range, "color": _col(f.color),
				"shadow": f.cast_shadow, "hang": f.hang,
				"attenuation": light.omni_attenuation if light else 1.4,
				"size": light.light_size if light else 0.06,
				"fog": light.light_volumetric_fog_energy if light else 0.6,
			}
			lamps.append(d)
			_global_ref[f.get_instance_id()] = {"lamp": li}
			if f._mat != null:
				_lamp_of_mat[f._mat.get_instance_id()] = li
		for c in n.get_children():
			stack.append(c)


func _walk(n: Node, _in_dyn: bool) -> void:
	var sn := _script_name(n)
	if sn in SKIP:
		return
	if n is CanvasLayer or n is Control or n is SubViewport or n is WorldEnvironment:
		return
	if sn in WHOLE or sn in PARTIAL:
		_object(n, sn)
		return
	_static_node(n, null)
	for c in n.get_children():
		_walk(c, false)


## Eén knoop van de vaste wereld: meshes, botsvormen, teksten, geluid.
func _static_node(n: Node, _unused) -> void:
	if n is Node3D and not (n as Node3D).is_visible_in_tree():
		return
	# stoelen van de examenzolder: de regie zet je er bij het begin op (zie Director._sit_at_nearest_chair)
	if n is Node3D and n.is_in_group("chair_seat"):
		_chair_seats.append(_xf((n as Node3D).global_transform))
	if n is CollisionShape3D and n.is_in_group("chair_shape") and (n as CollisionShape3D).shape is BoxShape3D:
		var cb := n.get_parent() as CollisionObject3D
		_chair_shapes.append({"xf": _xf((n as Node3D).global_transform), "half": _v3(((n as CollisionShape3D).shape as BoxShape3D).size * 0.5), "layer": cb.collision_layer if cb != null else 1})
		return
	if n is MeshInstance3D:
		_add_static_mesh(n)
	elif n is MultiMeshInstance3D:
		_add_multimesh(n)
	elif n is CollisionShape3D:
		_add_collider(n)
	elif n is Label3D:
		labels.append(_label(n, n.global_transform))
	elif n is AudioStreamPlayer3D:
		var a: AudioStreamPlayer3D = n
		if a.stream != null and not (a.get_parent() is FlickerLight):
			sounds.append({"stream": a.stream.resource_path, "pos": _v3(a.global_position), "db": a.volume_db, "unit": a.unit_size, "max": a.max_distance, "autoplay": a.autoplay})


func _add_static_mesh(mi: MeshInstance3D) -> void:
	if mi.mesh == null:
		return
	var shadow := mi.cast_shadow != GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mesh := _lod(mi.mesh)
	for s in mesh.get_surface_count():
		_add_surface(mesh, s, mi.get_active_material(s), mi.global_transform, shadow, -1)


var _lod_cache := {}


## Bollen en cilinders van Godot hebben standaard 64 segmenten, ook een lampje van 6 cm of een
## snoer van 8 mm (samen 300.000 driehoeken). Zoveel segmenten als je op die maat kunt zien.
func _lod(m: Mesh) -> Mesh:
	if not (m is PrimitiveMesh):
		return m
	if _lod_cache.has(m.get_instance_id()):
		return _lod_cache[m.get_instance_id()]
	var out: Mesh = m
	if m is SphereMesh:
		var sm: SphereMesh = m.duplicate()
		sm.radial_segments = clampi(int(sm.radius * 160.0), 10, sm.radial_segments)
		sm.rings = clampi(sm.radial_segments / 2, 5, sm.rings)
		out = sm
	elif m is CylinderMesh:
		var cm: CylinderMesh = m.duplicate()
		cm.radial_segments = clampi(int(maxf(cm.top_radius, cm.bottom_radius) * 140.0), 6, cm.radial_segments)
		cm.rings = 0
		out = cm
	elif m is CapsuleMesh:
		var km: CapsuleMesh = m.duplicate()
		km.radial_segments = clampi(int(km.radius * 160.0), 8, km.radial_segments)
		km.rings = clampi(km.radial_segments / 4, 2, km.rings)
		out = km
	elif m is TorusMesh:
		var tm: TorusMesh = m.duplicate()
		tm.rings = clampi(int(tm.outer_radius * 120.0), 12, tm.rings)
		tm.ring_segments = clampi(int((tm.outer_radius - tm.inner_radius) * 200.0), 6, tm.ring_segments)
		out = tm
	_lod_cache[m.get_instance_id()] = out
	return out


func _add_multimesh(mmi: MultiMeshInstance3D) -> void:
	var mm := mmi.multimesh
	if mm == null or mm.mesh == null:
		return
	var shadow := mmi.cast_shadow != GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mesh := _lod(mm.mesh)
	for i in mm.instance_count:
		var xf := mmi.global_transform * mm.get_instance_transform(i)
		for s in mesh.get_surface_count():
			var mat: Material = mmi.material_override
			if mat == null:
				mat = mesh.surface_get_material(s)
			_add_surface(mesh, s, mat, xf, shadow, -1)


# ------------------------------------------------------------------ materialen

func _mat_entry(mat: Material) -> Dictionary:
	# geeft {"id", "kind"}; kind: opaque (de ene shader), tex, trans
	if mat == null:
		return _plain_entry(null)
	var iid := mat.get_instance_id()
	if _mat_ids.has(iid):
		return _mat_ids[iid]
	var r: Dictionary
	if mat is ShaderMaterial:
		var nm := String(mat.get_meta("hh_mat", ""))
		if nm == "":
			nm = "onbekend"
		var key := "s:" + nm
		if _mat_ids.has(key):
			r = _mat_ids[key]
		else:
			var def: Dictionary = main.builder._mat_def(nm).duplicate(true)
			var sm: ShaderMaterial = mat
			r = {"id": mats.size(), "kind": "opaque"}
			mats.append({"type": "surface", "name": nm, "def": def,
				"pattern": int(sm.get_shader_parameter("pattern")),
				"motif_kind": int(sm.get_shader_parameter("motif_kind"))})
			_mat_ids[key] = r
	elif mat is StandardMaterial3D:
		var m: StandardMaterial3D = mat
		if m.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED:
			r = {"id": mats.size(), "kind": "trans"}
			mats.append(_std_json(m))
		elif m.albedo_texture != null:
			r = {"id": mats.size(), "kind": "tex"}
			mats.append(_std_json(m))
		else:
			r = _plain_entry(m)
	else:
		r = _plain_entry(null)
	_mat_ids[iid] = r
	return r


func _plain_entry(m: StandardMaterial3D) -> Dictionary:
	var j := _std_json(m) if m != null else {"type": "std", "color": [0.8, 0.8, 0.8, 1.0], "rough": 1.0, "metal": 0.0}
	if m != null and _lamp_of_mat.has(m.get_instance_id()):
		j = {"type": "lamp"}
	var key := "p:" + JSON.stringify(j)
	if _mat_ids.has(key):
		return _mat_ids[key]
	var r := {"id": mats.size(), "kind": "opaque"}
	mats.append(j)
	_mat_ids[key] = r
	return r


func _std_json(m: StandardMaterial3D) -> Dictionary:
	var j := {"type": "std", "color": _col4(m.albedo_color), "rough": m.roughness, "metal": m.metallic}
	if m.emission_enabled:
		j["emit"] = _col(m.emission)
		j["emit_e"] = m.emission_energy_multiplier
	if m.shading_mode == BaseMaterial3D.SHADING_MODE_UNSHADED:
		j["unshaded"] = true
	if m.cull_mode == BaseMaterial3D.CULL_DISABLED:
		j["double"] = true
	elif m.cull_mode == BaseMaterial3D.CULL_FRONT:
		j["cull_front"] = true
	if m.vertex_color_use_as_albedo:
		j["vcol"] = true
	if m.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED:
		j["alpha"] = m.transparency
	if m.albedo_texture != null:
		j["tex"] = _texture(m.albedo_texture)
		j["nearest"] = m.texture_filter in [BaseMaterial3D.TEXTURE_FILTER_NEAREST, BaseMaterial3D.TEXTURE_FILTER_NEAREST_WITH_MIPMAPS]
		j["uv_scale"] = _v3(m.uv1_scale)
		j["uv_offset"] = _v3(m.uv1_offset)
	if m.emission_texture != null:
		j["emit_tex"] = _texture(m.emission_texture)
	return j


func _texture(t: Texture2D) -> int:
	var iid := t.get_instance_id()
	if _tex_ids.has(iid):
		return _tex_ids[iid]
	var id := textures.size()
	var img: Image = null
	if not (t is ViewportTexture):
		img = t.get_image()
	var fname := "tex_%d.png" % id
	if img != null and not img.is_empty():
		img = img.duplicate()
		if img.is_compressed():
			img.decompress()
		img.clear_mipmaps()
		img.save_png(OUT_DIR.path_join(fname))
	else:
		fname = ""
	textures.append({"file": fname, "path": t.resource_path})
	_tex_ids[iid] = id
	return id


# ------------------------------------------------------------------ geometrie

func _chunk_of(p: Vector3) -> Vector3i:
	return Vector3i(floori(p.x / CHUNK), floori(p.y / CHUNK_Y), floori(p.z / CHUNK))


func _acc(ck: Vector3i, kind: String, mat_id: int, shadow: bool, double: bool) -> Acc:
	if not chunks.has(ck):
		chunks[ck] = {}
	var key := "%s|%d|%d|%d" % [kind, mat_id if kind != "opaque" else -1, int(shadow), int(double)]
	var c: Dictionary = chunks[ck]
	if not c.has(key):
		var a := Acc.new()
		a.kind = kind
		a.mat = mat_id if kind != "opaque" else -1
		a.shadow = shadow
		a.double = double
		c[key] = a
	return c[key]


## Een oppervlak van een mesh in de vaste geometrie, per vak gesplitst.
func _add_surface(mesh: Mesh, s: int, mat: Material, xf: Transform3D, shadow: bool, _unused: int) -> void:
	if mesh is ArrayMesh and (mesh as ArrayMesh).surface_get_primitive_type(s) != Mesh.PRIMITIVE_TRIANGLES:
		return
	var arr := mesh.surface_get_arrays(s)
	if arr.is_empty():
		return
	var v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	if v.is_empty():
		return
	var nr: PackedVector3Array = arr[Mesh.ARRAY_NORMAL] if arr[Mesh.ARRAY_NORMAL] != null else PackedVector3Array()
	var cl: PackedColorArray = arr[Mesh.ARRAY_COLOR] if arr[Mesh.ARRAY_COLOR] != null else PackedColorArray()
	var uv: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV] if arr[Mesh.ARRAY_TEX_UV] != null else PackedVector2Array()
	var ix: PackedInt32Array = arr[Mesh.ARRAY_INDEX] if arr[Mesh.ARRAY_INDEX] != null else PackedInt32Array()
	if ix.is_empty():
		ix.resize(v.size())
		for i in v.size():
			ix[i] = i
	var me := _mat_entry(mat)
	var mid: int = me["id"]
	var kind: String = me["kind"]
	var mj: Dictionary = mats[mid]
	var double := bool(mj.get("double", false))
	var floor_y := 0
	if mat is ShaderMaterial:
		floor_y = int(round(float((mat as ShaderMaterial).get_shader_parameter("floor_y")) * 100.0))
	var lamp := 0
	if mat != null and _lamp_of_mat.has(mat.get_instance_id()):
		lamp = int(_lamp_of_mat[mat.get_instance_id()]) + 1
	var flags := 0
	var nb := xf.basis.inverse().transposed()
	# hoekpunten naar de wereld
	var wv := PackedVector3Array()
	wv.resize(v.size())
	for i in v.size():
		wv[i] = xf * v[i]
	var aabb := AABB(wv[0], Vector3.ZERO)
	for p in wv:
		aabb = aabb.expand(p)
	var single := aabb.size.x <= CHUNK * 1.5 and aabb.size.z <= CHUNK * 1.5 and aabb.size.y <= CHUNK_Y * 2.0
	var remaps := {}
	var tri_count := ix.size() / 3
	for t in tri_count:
		var i0 := ix[t * 3]
		var i1 := ix[t * 3 + 1]
		var i2 := ix[t * 3 + 2]
		var ck: Vector3i
		if single:
			ck = _chunk_of(aabb.get_center())
		else:
			ck = _chunk_of((wv[i0] + wv[i1] + wv[i2]) / 3.0)
		var a := _acc(ck, kind, mid, shadow, double)
		var rm: Array
		if not remaps.has(a):
			rm = []
			rm.resize(v.size())
			rm.fill(-1)
			remaps[a] = rm
		rm = remaps[a]
		# Godot draait driehoeken met de klok mee (voorkant); three.js tegen de klok in
		for vi in [i0, i2, i1]:
			var o: int = rm[vi]
			if o < 0:
				o = a.pos.size()
				rm[vi] = o
				a.pos.append(wv[vi])
				a.nrm.append((nb * nr[vi]).normalized() if not nr.is_empty() else Vector3.UP)
				a.att.append_array([mid, floor_y, lamp, flags])
				if not cl.is_empty():
					if not a.has_col:
						_fill_col(a)
					a.col.append(cl[vi])
				elif a.has_col:
					a.col.append(Color.WHITE)
				if kind != "opaque" or not uv.is_empty():
					if not a.has_uv:
						_fill_uv(a)
					a.uv.append(uv[vi] if not uv.is_empty() else Vector2.ZERO)
				elif a.has_uv:
					a.uv.append(Vector2.ZERO)
			a.idx.append(o)
	stats["tris"] += tri_count


func _fill_col(a: Acc) -> void:
	a.has_col = true
	while a.col.size() < a.pos.size():
		a.col.append(Color.WHITE)


func _fill_uv(a: Acc) -> void:
	a.has_uv = true
	while a.uv.size() < a.pos.size():
		a.uv.append(Vector2.ZERO)


# ------------------------------------------------------------------ botsing

func _add_collider(cs: CollisionShape3D, rel: Transform3D = Transform3D(), into: Variant = null) -> void:
	if cs.disabled or cs.shape == null:
		return
	var body := cs.get_parent()
	var layer := 1
	if body is CollisionObject3D:
		layer = (body as CollisionObject3D).collision_layer
	var xf := cs.global_transform if into == null else rel
	var surf := String(body.get_meta("surface", "")) if body != null else ""
	if cs.shape is BoxShape3D:
		var h: Vector3 = (cs.shape as BoxShape3D).size * 0.5
		var b := xf.basis
		var rec := [xf.origin.x, xf.origin.y, xf.origin.z,
			b.x.x * h.x, b.x.y * h.x, b.x.z * h.x,
			b.y.x * h.y, b.y.y * h.y, b.y.z * h.y,
			b.z.x * h.z, b.z.y * h.z, b.z.z * h.z, float(layer)]
		if into == null:
			var bi := boxes.size() / 13
			boxes.append_array(PackedFloat32Array(rec))
			stats["boxes"] += 1
			if surf != "":
				if not box_surf.is_empty() and box_surf[-1][2] == surf and int(box_surf[-1][0]) + int(box_surf[-1][1]) == bi:
					box_surf[-1][1] = int(box_surf[-1][1]) + 1
				else:
					box_surf.append([bi, 1, surf])
		else:
			into.append({"box": rec})
	else:
		var faces := PackedVector3Array()
		if cs.shape is ConcavePolygonShape3D:
			faces = (cs.shape as ConcavePolygonShape3D).get_faces()
		else:
			var dm: ArrayMesh = cs.shape.get_debug_mesh()
			if dm != null and dm.get_surface_count() > 0:
				# de debugmesh is een draadmodel; voor bolle vormen een omhulsel van de punten
				var pts: PackedVector3Array = dm.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
				var cv := ConvexPolygonShape3D.new()
				cv.points = pts
				var hull := Geometry3D.compute_convex_mesh_points(_planes_of(pts)) if false else pts
				faces = _hull_faces(hull)
		if faces.is_empty():
			return
		var w := PackedFloat32Array()
		for p in faces:
			var q := xf * p
			w.append_array([q.x, q.y, q.z])
		if into == null:
			tri_colliders.append({"layer": layer, "tris": w, "surface": surf})
		else:
			into.append({"tris": Array(w), "layer": layer})


func _planes_of(_p: PackedVector3Array) -> Array:
	return []


## Grof omhulsel voor bolle vormen (cilinders, capsules): een doos om de punten.
func _hull_faces(pts: PackedVector3Array) -> PackedVector3Array:
	var bb := AABB(pts[0], Vector3.ZERO)
	for p in pts:
		bb = bb.expand(p)
	var bm := BoxMesh.new()
	bm.size = bb.size
	var arr := bm.surface_get_arrays(0)
	var v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var ix: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
	var out := PackedVector3Array()
	for i in ix:
		out.append(v[i] + bb.get_center())
	return out


# ------------------------------------------------------------------ objecten met spellogica

func _object(root: Node, sn: String) -> void:
	var whole := sn in WHOLE
	var nodes: Array = []
	var index := {}
	# alle knopen van het boompje, in volgorde
	var stack: Array = [[root, -1]]
	while not stack.is_empty():
		var item: Array = stack.pop_front()
		var n: Node = item[0]
		if _script_name(n) in SKIP or n is CanvasLayer or n is Control:
			continue
		index[n.get_instance_id()] = nodes.size()
		_global_ref[n.get_instance_id()] = {"obj": objects.size(), "node": nodes.size()}
		nodes.append({"node": n, "parent": item[1]})
		for c in n.get_children():
			stack.append([c, nodes.size() - 1])
	# welke knopen beweegt het script? (alles onder een knoop waar een variabele naar wijst)
	var moving := {}
	var vars := _script_vars(root, index)
	if whole:
		moving[root.get_instance_id()] = true
	else:
		_collect_refs(root, moving)
	var dyn := {}
	for i in nodes.size():
		var n: Node = nodes[i]["node"]
		var p := n
		var is_dyn := false
		while p != null:
			if moving.has(p.get_instance_id()):
				is_dyn = true
				break
			if p == root:
				break
			p = p.get_parent()
		dyn[i] = is_dyn
	var out_nodes: Array = []
	for i in nodes.size():
		var n: Node = nodes[i]["node"]
		var j := {"parent": nodes[i]["parent"], "class": n.get_class(), "name": String(n.name)}
		if n is Node3D:
			j["xf"] = _xf(n.transform if i > 0 else n.global_transform)
			j["visible"] = (n as Node3D).visible
		var sub := _script_name(n)
		if sub != "" and i > 0:
			j["script"] = sub
			j["vars"] = _script_vars(n, index)
		if n is CollisionObject3D:
			j["layer"] = (n as CollisionObject3D).collision_layer
			j["mask"] = (n as CollisionObject3D).collision_mask
			if n.has_meta("interactable"):
				j["interactable"] = true
		if n is Node3D and not (n as Node3D).is_visible_in_tree() and not dyn[i]:
			out_nodes.append(j)
			continue
		if n is CollisionShape3D:
			# botsvormen van objecten altijd bij het object: de kijkstraal moet weten van wie ze zijn
			var shapes: Array = []
			_add_collider(n, n.transform, shapes)
			if not shapes.is_empty():
				j["shape"] = shapes[0]
			out_nodes.append(j)
			continue
		if dyn[i]:
			if n is MeshInstance3D and (n as MeshInstance3D).mesh != null:
				j["mesh"] = _object_mesh(n)
			elif n is Label3D:
				j["label"] = _label(n, n.transform)
			elif n is OmniLight3D or n is SpotLight3D:
				var l: Light3D = n
				j["light"] = {"color": _col(l.light_color), "energy": l.light_energy, "range": (l as OmniLight3D).omni_range if l is OmniLight3D else (l as SpotLight3D).spot_range, "shadow": l.shadow_enabled}
			elif n is AudioStreamPlayer3D and (n as AudioStreamPlayer3D).stream != null:
				var a: AudioStreamPlayer3D = n
				j["sound"] = {"stream": a.stream.resource_path, "db": a.volume_db, "unit": a.unit_size, "max": a.max_distance}
		else:
			_static_node(n, null)
		out_nodes.append(j)
	objects.append({"script": sn, "vars": vars, "nodes": out_nodes})
	stats["objects"] += 1


## Knopen waar een scriptvariabele (ook in lijsten en woordenboeken) naar wijst.
func _collect_refs(n: Node, out: Dictionary) -> void:
	for p in n.get_property_list():
		if not (int(p["usage"]) & PROPERTY_USAGE_SCRIPT_VARIABLE):
			continue
		_refs_in(n.get(p["name"]), out, n)


func _refs_in(v: Variant, out: Dictionary, owner: Node) -> void:
	if v is Node3D and v != owner:
		out[(v as Node).get_instance_id()] = true
	elif v is Array:
		for x in v:
			_refs_in(x, out, owner)
	elif v is Dictionary:
		for k in v:
			_refs_in(v[k], out, owner)


func _script_vars_obj(o: Object) -> Dictionary:
	var out := {}
	for p in o.get_property_list():
		if not (int(p["usage"]) & PROPERTY_USAGE_SCRIPT_VARIABLE):
			continue
		var name: String = p["name"]
		if name in ["data", "_parts", "_mat_cache", "_library", "audit_boxes", "_audit_pending"]:
			continue
		var val = _ser(o.get(name), {})
		if val != null:
			out[name] = val
	return out


func _script_vars(n: Node, index: Dictionary) -> Dictionary:
	var out := {}
	for p in n.get_property_list():
		if not (int(p["usage"]) & PROPERTY_USAGE_SCRIPT_VARIABLE):
			continue
		var name: String = p["name"]
		var val = _ser(n.get(name), index)
		if val != null:
			out[name] = val
	return out


func _ser(v: Variant, index: Dictionary) -> Variant:
	match typeof(v):
		TYPE_NIL:
			return null
		TYPE_BOOL, TYPE_INT, TYPE_FLOAT, TYPE_STRING, TYPE_STRING_NAME:
			return v if typeof(v) != TYPE_STRING_NAME else String(v)
		TYPE_VECTOR2:
			return [v.x, v.y]
		TYPE_VECTOR3:
			return _v3(v)
		TYPE_COLOR:
			return _col4(v)
		TYPE_TRANSFORM3D:
			return {"xf": _xf(v)}
		TYPE_BASIS:
			return {"xf": _xf(Transform3D(v, Vector3.ZERO))}
		TYPE_AABB:
			return {"aabb": [_v3(v.position), _v3(v.size)]}
		TYPE_PACKED_STRING_ARRAY:
			return Array(v)
		TYPE_PACKED_FLOAT32_ARRAY, TYPE_PACKED_FLOAT64_ARRAY, TYPE_PACKED_INT32_ARRAY:
			return Array(v)
		TYPE_ARRAY:
			var a: Array = []
			for x in v:
				a.append(_ser(x, index))
			return a
		TYPE_DICTIONARY:
			var d := {}
			for k in v:
				d[str(k)] = _ser(v[k], index)
			return d
		TYPE_OBJECT:
			if v is Node and index.has((v as Node).get_instance_id()):
				return {"node": index[(v as Node).get_instance_id()]}
			if v is Node and _global_ref.has((v as Node).get_instance_id()):
				return _global_ref[(v as Node).get_instance_id()]
			if v is Node3D:
				return {"pos": _v3((v as Node3D).global_position), "name": String((v as Node).name)}
			if v is Material:
				return {"mat": _mat_entry(v)["id"]}
	return null


func _object_mesh(mi: MeshInstance3D) -> int:
	# zelfde mesh en materialen: één keer opslaan (deurbladen, kastdeuren)
	var key := str(mi.mesh.get_instance_id())
	for s in mi.mesh.get_surface_count():
		var m := mi.get_active_material(s)
		key += ":" + (str(m.get_instance_id()) if m else "0")
	if _mesh_ref.has(key):
		return _mesh_ref[key]
	var parts: Array = []
	for s in mi.mesh.get_surface_count():
		var a := Acc.new()
		var mat := mi.get_active_material(s)
		var me := _mat_entry(mat)
		a.kind = me["kind"]
		a.mat = me["id"] if a.kind != "opaque" else -1
		a.double = bool(mats[me["id"]].get("double", false))
		a.shadow = mi.cast_shadow != GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_surface_into(a, mi.mesh, s, mat, me)
		if not a.idx.is_empty():
			parts.append(_emit_mesh(a))
	var id := meshes.size()
	meshes.append({"parts": parts})
	_mesh_ref[key] = id
	return id


## Een oppervlak in lokale coördinaten (voor objecten).
func _surface_into(a: Acc, mesh: Mesh, s: int, mat: Material, me: Dictionary) -> void:
	if mesh is ArrayMesh and (mesh as ArrayMesh).surface_get_primitive_type(s) != Mesh.PRIMITIVE_TRIANGLES:
		return
	var arr := mesh.surface_get_arrays(s)
	if arr.is_empty():
		return
	var v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var nr: PackedVector3Array = arr[Mesh.ARRAY_NORMAL] if arr[Mesh.ARRAY_NORMAL] != null else PackedVector3Array()
	var cl: PackedColorArray = arr[Mesh.ARRAY_COLOR] if arr[Mesh.ARRAY_COLOR] != null else PackedColorArray()
	var uv: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV] if arr[Mesh.ARRAY_TEX_UV] != null else PackedVector2Array()
	var ix: PackedInt32Array = arr[Mesh.ARRAY_INDEX] if arr[Mesh.ARRAY_INDEX] != null else PackedInt32Array()
	if ix.is_empty():
		ix.resize(v.size())
		for i in v.size():
			ix[i] = i
	var floor_y := 0
	if mat is ShaderMaterial:
		floor_y = int(round(float((mat as ShaderMaterial).get_shader_parameter("floor_y")) * 100.0))
	var lamp := 0
	if mat != null and _lamp_of_mat.has(mat.get_instance_id()):
		lamp = int(_lamp_of_mat[mat.get_instance_id()]) + 1
	a.has_col = not cl.is_empty()
	a.has_uv = not uv.is_empty()
	for i in v.size():
		a.pos.append(v[i])
		a.nrm.append(nr[i] if not nr.is_empty() else Vector3.UP)
		a.att.append_array([me["id"], floor_y, lamp, 0])
		if a.has_col:
			a.col.append(cl[i])
		if a.has_uv:
			a.uv.append(uv[i])
	for t in ix.size() / 3:
		a.idx.append_array([ix[t * 3], ix[t * 3 + 2], ix[t * 3 + 1]])


func _label(l: Label3D, xf: Transform3D) -> Dictionary:
	var font := ""
	if l.font != null:
		font = l.font.resource_path
		if font == "" and l.font is SystemFont:
			font = "system:" + ",".join((l.font as SystemFont).font_names)
	return {"text": l.text, "xf": _xf(xf), "font": font, "size": l.font_size, "px": l.pixel_size,
		"color": _col4(l.modulate), "outline": l.outline_size, "outline_color": _col4(l.outline_modulate),
		"billboard": l.billboard, "shaded": l.shaded, "double": l.double_sided, "fixed": l.fixed_size,
		"halign": l.horizontal_alignment, "valign": l.vertical_alignment, "width": l.width,
		"autowrap": l.autowrap_mode, "line_spacing": l.line_spacing, "offset": [l.offset.x, l.offset.y],
		"no_depth": l.no_depth_test, "alpha_cut": l.alpha_cut, "uppercase": l.uppercase}


# ------------------------------------------------------------------ navigatie

func _nav() -> void:
	var d = main.get("director")
	if d == null or d._region == null or d._region.navigation_mesh == null:
		return
	var nm: NavigationMesh = d._region.navigation_mesh
	var verts := nm.get_vertices()
	var flat := PackedFloat32Array()
	for p in verts:
		flat.append_array([p.x, p.y, p.z])
	var polys: Array = []
	for i in nm.get_polygon_count():
		polys.append(Array(nm.get_polygon(i)))
	_nav_json = {"verts": Array(flat), "polys": polys, "cell": nm.cell_size, "agent_radius": nm.agent_radius, "agent_height": nm.agent_height}


var _nav_json := {}
## Zitplekken en botsdozen van de stoelen op de examenzolder (los, want de regie zet ze uit en aan).
var _chair_seats: Array = []
var _chair_shapes: Array = []


# ------------------------------------------------------------------ wegschrijven

func _align4() -> void:
	while blob.get_position() % 4 != 0:
		blob.put_u8(0)


## Schrijft een batch als mesh: int16-posities met oorsprong en schaal, int8-normalen, int16-attributen.
func _emit_mesh(a: Acc) -> Dictionary:
	var bb := AABB(a.pos[0], Vector3.ZERO)
	for p in a.pos:
		bb = bb.expand(p)
	var center := bb.get_center()
	var ext := maxf(maxf(bb.size.x, bb.size.y), maxf(bb.size.z, 0.001)) * 0.5
	var scale := ext / 32767.0
	var n := a.pos.size()
	var m := {"count": n, "kind": a.kind, "mat": a.mat, "shadow": a.shadow, "double": a.double,
		"origin": _v3(center), "scale": scale, "min": _v3(bb.position), "max": _v3(bb.end)}
	_align4()
	m["pos"] = blob.get_position()
	for p in a.pos:
		var q := (p - center) / scale
		blob.put_16(clampi(roundi(q.x), -32767, 32767))
		blob.put_16(clampi(roundi(q.y), -32767, 32767))
		blob.put_16(clampi(roundi(q.z), -32767, 32767))
		blob.put_16(0)
	m["nrm"] = blob.get_position()
	for v in a.nrm:
		blob.put_8(clampi(roundi(v.x * 127.0), -127, 127))
		blob.put_8(clampi(roundi(v.y * 127.0), -127, 127))
		blob.put_8(clampi(roundi(v.z * 127.0), -127, 127))
		blob.put_8(0)
	m["att"] = blob.get_position()
	for i in a.att.size():
		blob.put_16(a.att[i])
	if a.has_col:
		m["col"] = blob.get_position()
		for c in a.col:
			blob.put_u8(clampi(roundi(c.r * 255.0), 0, 255))
			blob.put_u8(clampi(roundi(c.g * 255.0), 0, 255))
			blob.put_u8(clampi(roundi(c.b * 255.0), 0, 255))
			blob.put_u8(clampi(roundi(c.a * 255.0), 0, 255))
	if a.has_uv:
		m["uv"] = blob.get_position()
		for t in a.uv:
			blob.put_float(t.x)
			blob.put_float(t.y)
	_align4()
	m["idx"] = blob.get_position()
	m["icount"] = a.idx.size()
	m["i32"] = n > 65535
	if n > 65535:
		for i in a.idx:
			blob.put_u32(i)
	else:
		for i in a.idx:
			blob.put_u16(i)
	stats["verts"] += n
	return m


func _write() -> void:
	blob.big_endian = false
	var chunk_list: Array = []
	var keys := chunks.keys()
	keys.sort()
	for ck: Vector3i in keys:
		var c: Dictionary = chunks[ck]
		var batches: Array = []
		var bb := AABB()
		var first := true
		for k in c:
			var a: Acc = c[k]
			if a.idx.is_empty():
				continue
			var m := _emit_mesh(a)
			var mb := AABB(Vector3(m["min"][0], m["min"][1], m["min"][2]), Vector3(m["max"][0], m["max"][1], m["max"][2]) - Vector3(m["min"][0], m["min"][1], m["min"][2]))
			bb = mb if first else bb.merge(mb)
			first = false
			batches.append(m)
		if batches.is_empty():
			continue
		chunk_list.append({"cell": [ck.x, ck.y, ck.z], "min": _v3(bb.position), "max": _v3(bb.end), "batches": batches})
	_align4()
	var box_off := blob.get_position()
	for f in boxes:
		blob.put_float(f)
	var tri_list: Array = []
	for t in tri_colliders:
		_align4()
		tri_list.append({"layer": t["layer"], "off": blob.get_position(), "count": (t["tris"] as PackedFloat32Array).size(), "surface": t.get("surface", "")})
		for f in t["tris"]:
			blob.put_float(f)
	# scriptvariabelen van de bouwer, de inrichting en de regie (plekken voor sleutels, kasten,
	# stoelen, routes); verwijzingen naar knopen worden objecten of lampen
	var extra := {}
	for pair in [["builder", main.builder], ["furnisher", main.builder._furnisher], ["director", main.get("director")]]:
		if pair[1] != null:
			extra[pair[0]] = _script_vars_obj(pair[1])
	extra["regie"] = {"chair_seats": _chair_seats, "chair_shapes": _chair_shapes}
	var b: Dictionary = main.building_data
	var spawn: Dictionary = b.get("spawn", {})
	var json := {
		"version": 2,
		"chunk": [CHUNK, CHUNK_Y],
		"materials": mats,
		"textures": textures,
		"chunks": chunk_list,
		"meshes": meshes,
		"colliders": {"boxes": box_off, "box_count": boxes.size() / 13, "tris": tri_list, "box_surf": box_surf},
		"objects": objects,
		"lamps": lamps,
		"labels": labels,
		"sounds": sounds,
		"nav": _nav_json,
		"spawn": {"pos": _v3(main.builder.level_point(String(spawn.get("level", "")), spawn.get("at", [0, 0]), 0.05)), "yaw": float(spawn.get("yaw", 0.0))},
		"bounds": main.builder.bounds,
		"stats": stats,
		"extra": extra,
	}
	var jb := JSON.stringify(json).to_utf8_buffer()
	var out := StreamPeerBuffer.new()
	out.big_endian = false
	out.put_data("HHW2".to_ascii_buffer())
	out.put_u32(jb.size())
	out.put_data(jb)
	while out.get_position() % 4 != 0:
		out.put_u8(0)
	var head := out.data_array
	var all := head + blob.data_array
	var gz := all.compress(FileAccess.COMPRESSION_GZIP)
	var f := FileAccess.open(OUT_DIR.path_join("world.bin"), FileAccess.WRITE)
	f.store_buffer(gz)
	f.close()
	stats["json_kb"] = jb.size() / 1024
	stats["raw_kb"] = all.size() / 1024
	stats["gz_kb"] = gz.size() / 1024
	stats["chunks"] = chunk_list.size()
	stats["materials"] = mats.size()
	stats["lamps"] = lamps.size()
	stats["labels"] = labels.size()


# ------------------------------------------------------------------ hulp

func _v3(v: Vector3) -> Array:
	return [snappedf(v.x, 0.0001), snappedf(v.y, 0.0001), snappedf(v.z, 0.0001)]


func _col(c: Color) -> Array:
	return [snappedf(c.r, 0.001), snappedf(c.g, 0.001), snappedf(c.b, 0.001)]


func _col4(c: Color) -> Array:
	return [snappedf(c.r, 0.001), snappedf(c.g, 0.001), snappedf(c.b, 0.001), snappedf(c.a, 0.001)]


func _xf(t: Transform3D) -> Array:
	var b := t.basis
	return [b.x.x, b.x.y, b.x.z, b.y.x, b.y.y, b.y.z, b.z.x, b.z.y, b.z.z, t.origin.x, t.origin.y, t.origin.z]
