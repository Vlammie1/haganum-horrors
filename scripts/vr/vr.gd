class_name VR
extends RefCounted
## VR-modus: het spel in een VR-bril (Meta Quest 3 via Quest Link, Air Link, Steam Link of
## Virtual Desktop, of elke andere OpenXR-bril op de pc). Het spel zelf blijft hetzelfde;
## alleen kijken, bewegen, de besturing en waar de teksten verschijnen veranderen.
##
## Aan met:
##   - de export "Windows VR" (custom feature "vr": OpenXR staat dan aan, zie project.godot)
##   - --vr op de commandoregel (met Godot ook --xr-mode on, zie Start-VR.bat)
##   - --vrsim: dezelfde VR-code met een gewone camera, zonder bril (om te testen)
##
## Instellingen van de speler staan met de andere instellingen in user://instellingen.json
## (sleutels vr_*), zie DEFAULTS.

## VR staat aan (echt of gesimuleerd).
static var active := false
## Gesimuleerd: geen bril, een gewone camera die de muis volgt.
static var sim := false
static var xr: XRInterface
## Waarom VR niet startte (voor de melding in beeld).
static var failure := ""

const DEFAULTS := {
	"vr_turn": 0,       # 0 stap 30 graden, 1 stap 45 graden, 2 vloeiend
	"vr_vignette": 1,   # comfortrand bij bewegen: 0 uit, 1 licht, 2 sterk
	"vr_posture": 0,    # 0 staand, 1 zittend
	"vr_move": 0,       # lopen naar 0 de kijkrichting, 1 de richting van je hand
	"vr_hand": 0,       # hoofdhand: 0 rechts, 1 links
	"vr_quality": 2,    # 0 laag, 1 middel, 2 hoog, 3 ultra
	"vr_style": 1,      # 0 eng, 1 realistisch (eigen keuze, los van de stijl op het scherm)
	"vr_rate": 1,       # 0 72 Hz, 1 90 Hz, 2 120 Hz
}
const RATES := [72.0, 90.0, 120.0]

## Grafische kwaliteit per stand. scale: resolutie t.o.v. wat de bril aanraadt.
## VR heeft twee beelden van elk ruim 2000 x 2000 pixels op 90 Hz nodig, dus minder
## schermeffecten dan op een monitor. Schermruimte-effecten die per oog verschillen
## (SSR) en TAA (vegen bij elke hoofdbeweging) staan in VR altijd uit.
const QUALITY := [
	{"name": "Laag", "scale": 0.75, "msaa": Viewport.MSAA_2X, "gi": false, "fog": false, "ssao": false, "ssil": false, "shadows": 2, "vrs": true},
	{"name": "Middel", "scale": 0.9, "msaa": Viewport.MSAA_2X, "gi": false, "fog": true, "ssao": true, "ssil": false, "shadows": 4, "vrs": true},
	{"name": "Hoog", "scale": 1.0, "msaa": Viewport.MSAA_4X, "gi": true, "fog": true, "ssao": true, "ssil": false, "shadows": 4, "vrs": true},
	{"name": "Ultra", "scale": 1.0, "msaa": Viewport.MSAA_4X, "gi": true, "fog": true, "ssao": true, "ssil": true, "shadows": 6, "vrs": false},
]


## Wil deze start VR?
static func wanted(args: Dictionary) -> bool:
	return args.has("vr") or args.has("vrsim") or OS.has_feature("vr")


## Start OpenXR (of de simulatie). Geeft false als er geen bril of OpenXR-runtime is;
## het spel loopt dan gewoon op het scherm verder.
static func start(args: Dictionary, root: Viewport) -> bool:
	if args.has("vrsim"):
		active = true
		sim = true
		return true
	xr = XRServer.find_interface("OpenXR")
	if xr == null or not xr.is_initialized():
		failure = "Geen VR-bril gevonden. Zet de bril aan en verbind hem (Quest Link, Air Link of Steam Link), en start opnieuw."
		push_warning("VR: OpenXR is niet gestart. " + failure)
		xr = null
		return false
	root.use_xr = true
	# de bril bepaalt het tempo, niet het scherm van de pc
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	active = true
	return true


static func pref(prefs: Dictionary, key: String) -> int:
	return int(prefs.get(key, DEFAULTS[key]))


## Beeldfrequentie kiezen (als de bril die kent) en de natuurkunde even vaak laten rekenen,
## zodat lopen niet hapert tussen twee beelden.
static func apply_rate(prefs: Dictionary) -> void:
	var want: float = RATES[clampi(pref(prefs, "vr_rate"), 0, RATES.size() - 1)]
	var rate := want
	if xr != null:
		var avail: Array = xr.get_available_display_refresh_rates()
		if not avail.is_empty():
			# de dichtstbijzijnde die de bril aankan
			var best: float = avail[0]
			for r in avail:
				if absf(float(r) - want) < absf(best - want):
					best = float(r)
			xr.display_refresh_rate = best
		var cur := float(xr.display_refresh_rate)
		if cur > 1.0:
			rate = cur
	Engine.physics_ticks_per_second = int(clampf(roundf(rate), 60.0, 144.0))
	Engine.max_physics_steps_per_frame = 12


## Beeldinstellingen voor VR, na Look.apply.
static func apply_look(look: Look, prefs: Dictionary) -> void:
	var q: Dictionary = QUALITY[clampi(pref(prefs, "vr_quality"), 0, QUALITY.size() - 1)]
	var vp := look.get_viewport()
	var env := look.env
	vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
	vp.scaling_3d_scale = float(q.scale)
	vp.use_taa = false
	vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED
	vp.msaa_3d = q.msaa
	# vaste foveatie: de randen van het beeld met minder rekenwerk (videokaarten met VRS)
	vp.vrs_mode = Viewport.VRS_XR if bool(q.vrs) and not sim else Viewport.VRS_DISABLED
	env.ssr_enabled = false
	env.ssil_enabled = env.ssil_enabled and bool(q.ssil)
	env.ssao_enabled = env.ssao_enabled and bool(q.ssao)
	env.sdfgi_enabled = env.sdfgi_enabled and bool(q.gi)
	env.volumetric_fog_enabled = env.volumetric_fog_enabled and bool(q.fog)
	# automatische belichting laat menu en teksten meekleuren en voelt in een bril als zweven
	look.cam_attr.auto_exposure_enabled = false
	# de examenbril (zwart-wit) zit op een scherm in de nabewerking; in VR doet de omgeving het
	env.adjustment_saturation = 0.0 if look.bril else 1.0


## De beeldstijl in VR. Eng is in de bril zonder wiebelende hoekpunten en zonder grove
## schermpixels (zie Look.apply); de pixelige textures, mist, korrel en kleuren blijven.
static func style_name(prefs: Dictionary) -> String:
	return "eng" if pref(prefs, "vr_style") == 0 else "realistisch"


static func shadow_lights(prefs: Dictionary) -> int:
	return int(QUALITY[clampi(pref(prefs, "vr_quality"), 0, QUALITY.size() - 1)].shadows)


# ---------------------------------------------------------------- knoppen en teksten

## Namen van de knoppen voor de gekozen hoofdhand.
static func buttons(prefs: Dictionary) -> Dictionary:
	var lefty := pref(prefs, "vr_hand") == 1
	var main := "linker" if lefty else "rechter"
	var off := "rechter" if lefty else "linker"
	return {
		"interact": "%s trekker" % main,
		"lock": "%s grip" % main,
		"flash": "%s trekker" % off,
		"crouch": "%s grip" % off,
		"move": "%s stick" % off,
		"turn": "%s stick" % main,
		"prone": "Y" if lefty else "X",
		"radar": "X" if lefty else "Y",
		"jump": "A" if not lefty else "B",
		"wekker": "B" if not lefty else "A",
		"drank": "%s stick indrukken" % main,
	}


## Besturing voor het scherm Besturing.
static func controls(prefs: Dictionary) -> Array:
	var b := buttons(prefs)
	return [
		[cap(b.move), "Lopen (indrukken: rennen)"],
		[cap(b.turn), "Draaien"],
		[cap(b.interact), "Deur, sleutel, kast, labjas"],
		[cap(b.lock), "Deur op slot"],
		["Grip bij je ogen", "Examenbril op of af"],
		[cap(b.flash), "Zaklamp"],
		[cap(b.crouch), "Bukken (of bukt echt)"],
		[b.prone, "Liggen of weer opstaan"],
		[b.jump, "Springen"],
		["%s  %s" % [b.radar, b.wekker], "Radar, wekker gooien"],
		[cap(b.drank), "Energiedrank"],
		["Menuknop", "Pauze"],
	]


static func cap(s: String) -> String:
	return s.substr(0, 1).to_upper() + s.substr(1)


## Teksten in beeld die een toets noemen, omgezet naar de knoppen van de controllers.
static func hint(text: String, prefs: Dictionary) -> String:
	var b := buttons(prefs)
	var pairs := [
		["WASD om op te staan.", "Duw de %s naar voren om op te staan." % b.move],
		["F   zaklamp van je telefoon.", "%s   zaklamp van je telefoon." % cap(b.flash)],
		["F voor de zaklamp.", "%s voor de zaklamp." % cap(b.flash)],
		["Met L doe je een deur op slot.", "Met de %s doe je een deur op slot." % b.lock],
		["Radar.   1   aan of uit.", "Radar.   %s   aan of uit." % b.radar],
		["Wekker.   2   gooien.", "Wekker.   %s   gooien, waar je hand heen wijst." % b.wekker],
		["Energiedrank.   3   drinken", "Energiedrank.   %s   drinken" % b.drank],
		["Zaklamp. F gebruikt nu deze lamp", "Zaklamp. De %s gebruikt nu deze lamp" % b.flash],
		[" F3 vliegen.", ""],
		["      L   op slot", "      grip   op slot"],
	]
	for p in pairs:
		text = text.replace(String(p[0]), String(p[1]))
	return text


## Toetsnamen in het lijstje hulpmiddelen (bij de radar om je pols).
static func tool_keys(prefs: Dictionary) -> Dictionary:
	var b := buttons(prefs)
	return {"radar": b.radar, "wekker": b.wekker, "drank": "stick", "zaklamp": "trekker"}
