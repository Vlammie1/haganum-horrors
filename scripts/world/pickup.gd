class_name Pickup
extends Node3D
## Sleutel op de grond. In kleur (zonder bril) glanst hij goud; met de bril is hij grijs
## en valt hij weg tussen het stof. Daarom loont het soms om de bril af te zetten.
## Hij geeft zelf geen licht (een lampje scheen door muren heen en leek dan op een sleutel
## aan de andere kant): alleen een kleine schittering die je ziet als je hem echt ziet.

var key_id := "sleutel"
var label := "Sleutel"
var _glint: MeshInstance3D
var _t := randf() * 10.0


func _ready() -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.78, 0.6, 0.25)
	mat.metallic = 1.0
	mat.roughness = 0.3
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var parts := [
		[Vector3(0.0, 0.006, 0.0), Vector3(0.11, 0.012, 0.016)],
		[Vector3(-0.07, 0.006, 0.0), Vector3(0.045, 0.012, 0.045)],
		[Vector3(0.045, 0.006, 0.012), Vector3(0.012, 0.012, 0.022)],
		[Vector3(0.025, 0.006, 0.012), Vector3(0.012, 0.012, 0.018)],
	]
	for p in parts:
		var bm := BoxMesh.new()
		bm.size = p[1]
		st.append_from(bm, 0, Transform3D(Basis(), p[0]))
	var mi := MeshInstance3D.new()
	mi.mesh = st.commit()
	mi.material_override = mat
	mi.rotation.y = randf() * TAU
	add_child(mi)
	var body := StaticBody3D.new()
	body.collision_layer = 4
	body.set_meta("interactable", self)
	var cs := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = Vector3(0.4, 0.3, 0.4)
	cs.shape = sh
	cs.position.y = 0.15
	body.add_child(cs)
	add_child(body)
	_glint = sparkle(self, Color(1.0, 0.93, 0.75), 0.09)
	_glint.position.y = 0.03


func _process(delta: float) -> void:
	_t += delta
	set_sparkle(_glint, maxf(0.0, sin(_t * 2.3)) ** 8.0)


static var _sparkle_tex: Texture2D = null


## Kleine schittering als plaatje dat altijd naar je toe kijkt. Muren en meubels staan ervoor,
## dus door een muur heen zie je hem niet (anders dan een lampje).
static func sparkle(parent: Node3D, color: Color, size: float) -> MeshInstance3D:
	if _sparkle_tex == null:
		var img := Image.create(32, 32, false, Image.FORMAT_RGBA8)
		for y in 32:
			for x in 32:
				var u := (x - 15.5) / 15.5
				var v := (y - 15.5) / 15.5
				# kern met vier stralen
				var core := maxf(0.0, 1.0 - sqrt(u * u + v * v) * 2.2)
				var rays := maxf(0.0, 1.0 - absf(u) * 12.0) * maxf(0.0, 1.0 - absf(v)) + maxf(0.0, 1.0 - absf(v) * 12.0) * maxf(0.0, 1.0 - absf(u))
				var a := clampf(core * core + rays * 0.8, 0.0, 1.0)
				img.set_pixel(x, y, Color(1, 1, 1, a))
		_sparkle_tex = ImageTexture.create_from_image(img)
	var mi := MeshInstance3D.new()
	var qm := QuadMesh.new()
	qm.size = Vector2(size, size)
	mi.mesh = qm
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	m.albedo_texture = _sparkle_tex
	m.albedo_color = Color(color, 0.0)
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)
	return mi


## Sterkte van de schittering (0..1).
static func set_sparkle(mi: MeshInstance3D, amount: float) -> void:
	var m := mi.material_override as StandardMaterial3D
	m.albedo_color.a = amount
	mi.visible = amount > 0.01


func get_prompt(_player: Node) -> String:
	return "%s oppakken" % label


func interact(player: Node) -> void:
	if player.has_method("add_key"):
		player.add_key(key_id, label)
	Sfx.play_at(self, "key", global_position, -6.0)
	queue_free()
