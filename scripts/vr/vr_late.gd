extends Node
## Draait na de speler (process_priority 10): zet in VR de zaklamp in je hand, de HUD, de
## overlay en de handen, nadat Player._process zijn eigen camera-dingen heeft gedaan.

var rig: VrRig


func _process(delta: float) -> void:
	if rig != null:
		rig.late_process(delta)


func _physics_process(delta: float) -> void:
	if rig != null:
		rig.late_physics(delta)
