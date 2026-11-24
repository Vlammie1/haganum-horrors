class_name UiKit
extends RefCounted
## Gedeelde vormgeving van titelscherm en pauzemenu.
## Concept: de school bij nacht, met als enige kleur het groen van de nooduitgang.
## Titels in Gloock (OFL, hoog contrast, zoals gebeiteld in een gevelsteen), menu in de
## typemachineletter van het spel (SpecialElite, zoals strafwerk).
## Instellingen van de speler staan in user://instellingen.json.

const INK := Color(0.93, 0.9, 0.84)
const INK_DIM := Color(0.93, 0.9, 0.84, 0.5)
const INK_FAINT := Color(0.93, 0.9, 0.84, 0.32)
const EXIT_GREEN := Color(0.2, 0.89, 0.48)
const NIGHT := Color(0.012, 0.014, 0.02)
const PREFS_PATH := "user://instellingen.json"

static var _title_font: Font
static var _type_font: Font


static func title_font() -> Font:
	if _title_font == null:
		_title_font = load("res://assets/fonts/Gloock-Regular.ttf")
	return _title_font


static func type_font() -> Font:
	if _type_font == null:
		_type_font = load("res://assets/fonts/SpecialElite-Regular.ttf")
	return _type_font


static func label(text: String, font: Font, size: int, color: Color) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_override("font", font)
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


## Toetsen en wat ze doen, voor het scherm Besturing.
static func controls() -> Array:
	if VR.active:
		return VR.controls(load_prefs())
	return [
		["W A S D", "Lopen"],
		["Muis", "Kijken"],
		["Shift", "Rennen"],
		["Ctrl of C", "Bukken (vasthouden)"],
		["Z of X", "Liggen of weer opstaan"],
		["Spatie", "Springen"],
		["E", "Deur, sleutel, kast, labjas, bord, stoel"],
		["L", "Deur op slot (met sleutel of loper)"],
		["F", "Zaklamp (telefoon of gevonden zaklamp)"],
		["1  2  3", "Radar, wekker gooien, energiedrank"],
		["G", "Examenbril op of af"],
		["Esc", "Pauze"],
	]


## Wat je moet doen, voor het opdrachtscherm bij de start (Hud.show_briefing).
static func briefing_lines(minutes: int) -> String:
	return ("Vind de vier sleutels. Op elke verdieping ligt er één:\n" +
		"de tweede, de eerste, de begane grond en de kelder bij de aula.\n" +
		("Ontsnap daarmee binnen %d minuten uit het Haganum,\n" % minutes) +
		"door de poort naar de straat. Daarna gaat hij dicht.")


## Hulpmiddelen die je onderweg vindt: soort, toets en wat het doet.
static func briefing_tools() -> Array:
	return [
		["radar", "1", "Radar: piept sneller als het monster dichtbij is"],
		["wekker", "2", "Wekker: gooi hem weg, het monster gaat erop af"],
		["drank", "3", "Energiedrank: even rennen zonder moe te worden"],
		["zaklamp", "F", "Zaklamp: je telefoon, of een echte als je die vindt"],
	]


## Toets in het groen, uitleg ernaast; twee paren naast elkaar zodat het laag blijft.
static func controls_grid() -> GridContainer:
	var g := GridContainer.new()
	g.columns = 4
	g.add_theme_constant_override("h_separation", 22)
	g.add_theme_constant_override("v_separation", 8)
	for row in controls():
		var k := label(String(row[0]), type_font(), 18, EXIT_GREEN)
		var v := label(String(row[1]), type_font(), 18, INK_DIM)
		v.custom_minimum_size.x = 330
		g.add_child(k)
		g.add_child(v)
	return g


static func load_prefs() -> Dictionary:
	if not FileAccess.file_exists(PREFS_PATH):
		return {}
	var f := FileAccess.open(PREFS_PATH, FileAccess.READ)
	if f == null:
		return {}
	var d: Variant = JSON.parse_string(f.get_as_text())
	return d if d is Dictionary else {}


static func save_prefs(prefs: Dictionary) -> void:
	var f := FileAccess.open(PREFS_PATH, FileAccess.WRITE)
	if f != null:
		f.store_string(JSON.stringify(prefs, "  "))


## Volume 0 tot 1 op de hoofdbus.
static func apply_volume(v: float) -> void:
	var bus := AudioServer.get_bus_index("Master")
	AudioServer.set_bus_volume_db(bus, linear_to_db(maxf(v, 0.0001)))
	AudioServer.set_bus_mute(bus, v <= 0.001)
