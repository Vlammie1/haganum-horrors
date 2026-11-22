class_name SeatSet
extends StaticBody3D
## Stoelen om op te gaan zitten: per ruimte één body met een doos per stoel, alleen op laag 4
## (de kijkstraal van de speler, niet de botsing). Kijk naar een stoel en druk E; Player.sit en
## Player.stand_up doen de rest. Los van hoe de stoel eruitziet: de inrichting geeft alleen de
## plek op de vloer onder de zitting en de kijkrichting door.

## Afstand van het midden van een lokaaltafeltje tot het midden van de stoel erachter.
const DESK_CHAIR := 0.46
const BOX := Vector3(0.5, 0.95, 0.48)

## Per stoel: Transform3D in ouder-coördinaten, oorsprong op de vloer onder de zitting, -z vooruit.
var seats: Array[Transform3D] = []


func _init() -> void:
	collision_layer = 4
	collision_mask = 0
	set_meta("interactable", self)
	add_to_group("zitplekken")


## Een stoel op pos (ouder-coördinaten, vloer) die naar forward kijkt.
static func add_at(parent: Node3D, pos: Vector3, forward: Vector3) -> void:
	var ss := parent.get_node_or_null("Zitplekken") as SeatSet
	if ss == null:
		ss = SeatSet.new()
		ss.name = "Zitplekken"
		parent.add_child(ss)
	ss._add(pos, forward)


## Stoelen achter de lokaaltafeltjes (Furnisher.classroom): seat_pos is [a, s] per tafeltje in
## lokaal-coördinaten, a loopt van het bord de klas in.
static func add_desks(parent: Node3D, room_xf: Transform3D, seat_pos: Array) -> void:
	for sp in seat_pos:
		add_at(parent, room_xf * Vector3(float(sp[0]) + DESK_CHAIR, 0.0, float(sp[1])), -room_xf.basis.x)


func _add(pos: Vector3, forward: Vector3) -> void:
	var f := Vector3(forward.x, 0.0, forward.z).normalized()
	if f.length() < 0.5:
		f = Vector3.FORWARD
	var xf := Transform3D(Basis.looking_at(f, Vector3.UP), pos)
	var cs := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = BOX
	cs.shape = box
	cs.transform = xf.translated_local(Vector3(0, BOX.y * 0.5, 0))
	cs.set_meta("seat", seats.size())
	add_child(cs)
	seats.append(xf)


## Plek van stoel i in de wereld.
func seat_global(i: int) -> Transform3D:
	return global_transform * seats[i]


## De stoel waar de speler naar kijkt: de doos die de kijkstraal raakt, anders de dichtstbijzijnde.
func _aimed(player: Node) -> int:
	var ray := player.get("_ray") as RayCast3D
	if ray != null and ray.is_colliding() and ray.get_collider() == self:
		var owner_id := shape_find_owner(ray.get_collider_shape())
		var node := shape_owner_get_owner(owner_id) as Node
		if node != null and node.has_meta("seat"):
			return int(node.get_meta("seat"))
	return nearest((player as Node3D).global_position)


func nearest(p: Vector3) -> int:
	var best := -1
	var best_d := INF
	for i in seats.size():
		var d := seat_global(i).origin.distance_squared_to(p)
		if d < best_d:
			best_d = d
			best = i
	return best


func get_prompt(player: Node) -> String:
	return "Opstaan" if bool(player.get("seated")) else "Gaan zitten"


func interact(player: Node) -> void:
	if bool(player.get("seated")):
		player.call("stand_up")
		return
	var i := _aimed(player)
	if i >= 0:
		player.call("sit", seat_global(i))


## Dichtstbijzijnde stoel in het hele gebouw (voor tests en screenshots); leeg als er geen is.
static func nearest_seat(tree: SceneTree, p: Vector3) -> Array:
	var best: Array = []
	var best_d := INF
	for n in tree.get_nodes_in_group("zitplekken"):
		var ss := n as SeatSet
		var i := ss.nearest(p)
		if i < 0:
			continue
		var d := ss.seat_global(i).origin.distance_to(p)
		if d < best_d:
			best_d = d
			best = [ss, i]
	return best
