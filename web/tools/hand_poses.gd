extends SceneTree
## Schrijft de twee handhoudingen (open en dicht, Godot XR Tools: assets/vr/hands/grip_*.res) als
## JSON naar web/public/vr/hand_poses.json: per hand per bot de draaiing (x, y, z, w) aan het begin.
## Start: tools/godot/Godot_v4.7.2-stable_win64_console.exe --headless --path . --script web/tools/hand_poses.gd

func _init() -> void:
	var out := {}
	for side in ["L", "R"]:
		var sd := {}
		for pose in ["open", "closed"]:
			var anim: Animation = load("res://assets/vr/hands/grip_%s_%s.res" % [pose, side])
			var bones := {}
			for t in anim.get_track_count():
				if anim.track_get_type(t) != Animation.TYPE_ROTATION_3D or anim.track_get_key_count(t) == 0:
					continue
				var bone := String(anim.track_get_path(t)).get_slice(":", 1)
				var q: Quaternion = anim.rotation_track_interpolate(t, 0.0)
				bones[bone] = [snappedf(q.x, 0.00001), snappedf(q.y, 0.00001), snappedf(q.z, 0.00001), snappedf(q.w, 0.00001)]
			sd[pose] = bones
		out[side] = sd
	var f := FileAccess.open("res://web/public/vr/hand_poses.json", FileAccess.WRITE)
	f.store_string(JSON.stringify(out))
	f.close()
	print("handhoudingen geschreven")
	quit()
