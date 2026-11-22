class_name FurnishMaterials
extends RefCounted
## Materialen voor de inrichting naar de foto's van het gebouw (docs/referentie). Ze komen in de
## materialenbibliotheek van de bouwer als die ze nog niet kent; een materiaal met dezelfde naam
## in data/materials.json of building.json gaat dus voor. Zo kan de inrichting nieuwe kleuren
## gebruiken zonder dat de gedeelde bestanden veranderen.

const MATS := {
	# tafels en stoelen in de lokalen
	"tafel_licht": {"pattern": "paint", "base": "#dcd7cb", "roughness": 0.35, "grime": 0.06},
	"tafel_grijs": {"pattern": "paint", "base": "#bfc1c1", "roughness": 0.35, "grime": 0.06},
	"tafel_blauw": {"pattern": "paint", "base": "#b3c5d9", "roughness": 0.3, "grime": 0.05},
	"tafel_wit": {"pattern": "paint", "base": "#ecebe6", "roughness": 0.3, "grime": 0.06},
	"tafel_hout": {"pattern": "paint", "base": "#e2c697", "roughness": 0.35, "grime": 0.04, "pbr": "WoodFloor051", "pbr_scale": 0.6, "pbr_strength": 0.45},
	"tafel_rand": {"pattern": "paint", "base": "#3a3b3d", "roughness": 0.4, "grime": 0.0},
	"frame_grijs": {"pattern": "paint", "base": "#8c9195", "roughness": 0.3, "grime": 0.05, "pbr": "PaintedMetal012", "pbr_scale": 0.8, "pbr_strength": 0.2},
	"frame_rood": {"pattern": "paint", "base": "#8c2330", "roughness": 0.35, "grime": 0.05},
	"frame_donker": {"pattern": "paint", "base": "#2c2c2e", "roughness": 0.35, "grime": 0.05},
	"chroom": {"pattern": "paint", "base": "#c4c7ca", "roughness": 0.18, "grime": 0.02},
	"stoel_beuk": {"pattern": "paint", "base": "#d9ab72", "roughness": 0.4, "grime": 0.03, "pbr": "WoodFloor051", "pbr_scale": 0.4, "pbr_strength": 0.5},
	# bordwand
	"bordwand_blauw": {"pattern": "paint", "base": "#a7b3bf", "roughness": 0.6, "grime": 0.08},
	"bordwand_geel": {"pattern": "paint", "base": "#d6c25c", "roughness": 0.7, "grime": 0.08},
	"scherm_rand": {"pattern": "paint", "base": "#1b1c1f", "roughness": 0.3, "grime": 0.0},
	"kastjes_wit": {"pattern": "paint", "base": "#efeee9", "roughness": 0.35, "grime": 0.04},
	"kastjes_voeg": {"pattern": "paint", "base": "#b9b8b2", "roughness": 0.5, "grime": 0.0},
	"paneel_hout": {"pattern": "planks", "base": "#c9a06a", "grime": 0.05, "pbr": "WoodFloor051", "pbr_scale": 0.5, "pbr_mode": "full", "pbr_strength": 0.7},
	"lamel": {"pattern": "paint", "base": "#e6dfca", "roughness": 0.6, "grime": 0.05},
	"luchtkoker": {"pattern": "paint", "base": "#2e3033", "roughness": 0.5, "grime": 0.05},
	# gymzaal
	"sportvloer_blauw": {"pattern": "paint", "base": "#3d5679", "roughness": 0.35, "grime": 0.08, "pbr": "Concrete034", "pbr_scale": 2.5, "pbr_strength": 0.2},
	"lijn_geel": {"pattern": "paint", "base": "#e2c43a", "roughness": 0.3, "grime": 0.0},
	"lijn_lichtblauw": {"pattern": "paint", "base": "#64aee0", "roughness": 0.3, "grime": 0.0},
	"rek_rood": {"pattern": "paint", "base": "#9e2a2a", "roughness": 0.4, "grime": 0.05},
	"wand_zacht": {"pattern": "paint", "base": "#c6c7c5", "roughness": 0.9, "grime": 0.05},
	"wand_steen": {"pattern": "brick", "base": "#e2e0da", "grout": "#d4d2cc", "grime": 0.04},
	"wand_blokken": {"pattern": "marble", "base": "#e1e0db", "accent": "#d8d7d1", "grout": "#c9c8c2", "tile_size": 0.2, "grime": 0.04},
	"wand_glad": {"pattern": "paint", "base": "#dadad6", "roughness": 0.7, "grime": 0.05},
	"tafeltennis": {"pattern": "paint", "base": "#2d3f8c", "roughness": 0.45, "grime": 0.0},
	"lichtstraat": {"pattern": "paint", "base": "#1c2433", "roughness": 0.05, "emission": 0.25, "grime": 0.0},
	"bord_blauw": {"pattern": "paint", "base": "#2f62b8", "roughness": 0.3, "grime": 0.0},
	"mat_oranje": {"pattern": "paint", "base": "#e0702a", "roughness": 0.7, "grime": 0.05},
	# betalab
	"bot": {"pattern": "paint", "base": "#e2d5b6", "roughness": 0.65, "grime": 0.2},
	"schelp": {"pattern": "paint", "base": "#eadbc2", "roughness": 0.4, "grime": 0.05},
	"vacht_bruin": {"pattern": "paint", "base": "#5a3e28", "roughness": 0.95, "grime": 0.1},
	"vacht_grijs": {"pattern": "paint", "base": "#6b645b", "roughness": 0.95, "grime": 0.1},
	"vacht_rood": {"pattern": "paint", "base": "#9a5428", "roughness": 0.95, "grime": 0.1},
	"huid": {"pattern": "paint", "base": "#7a5a3a", "roughness": 0.95, "grime": 0.2},
	"spant": {"pattern": "paint", "base": "#ebe6d8", "roughness": 0.5, "grime": 0.12},
	"gewelf": {"pattern": "plaster", "base": "#efece4", "roughness": 0.8, "grime": 0.1, "cast_shadow": false},
	"kast_grijs": {"pattern": "paint", "base": "#55595e", "roughness": 0.4, "grime": 0.08},
	"werkblad_wit": {"pattern": "paint", "base": "#efefeb", "roughness": 0.3, "grime": 0.08},
	"labtafel_grijs": {"pattern": "paint", "base": "#b6bcc3", "roughness": 0.3, "grime": 0.08},
	# mediatheek
	"pijler_oranje": {"pattern": "paint", "base": "#df6420", "roughness": 0.5, "grime": 0.05},
	"pijler_blauw": {"pattern": "paint", "base": "#9db3cb", "roughness": 0.5, "grime": 0.05},
	"pijler_groen": {"pattern": "paint", "base": "#a8cc98", "roughness": 0.5, "grime": 0.05},
	"vloer_blauwgrijs": {"pattern": "paint", "base": "#8b95a6", "roughness": 0.4, "grime": 0.1, "pbr": "Concrete034", "pbr_scale": 2.0, "pbr_strength": 0.3},
	"vloer_hout": {"pattern": "planks", "base": "#d7b07a", "roughness": 0.35, "grime": 0.05, "pbr": "WoodFloor051", "pbr_scale": 1.0, "pbr_mode": "full", "pbr_strength": 0.7},
	"vloer_grijs": {"pattern": "paint", "base": "#8e9093", "roughness": 0.4, "grime": 0.1, "pbr": "Concrete034", "pbr_scale": 2.0, "pbr_strength": 0.3},
	"kast_blauw": {"pattern": "paint", "base": "#2e3b55", "roughness": 0.4, "grime": 0.05},
	"vloer_geelhout": {"pattern": "planks", "base": "#e4c788", "roughness": 0.35, "grime": 0.04},
	"vloer_oranjehout": {"pattern": "planks", "base": "#c98a48", "roughness": 0.3, "grime": 0.04, "pbr": "WoodFloor051", "pbr_scale": 1.0, "pbr_mode": "full", "pbr_strength": 0.5},
	"bank_roest": {"pattern": "paint", "base": "#9b4b2c", "roughness": 0.8, "grime": 0.03},
	"rolgordijn": {"pattern": "paint", "base": "#e9e7e1", "roughness": 0.9, "grime": 0.02},
	"soffiet_geel": {"pattern": "paint", "base": "#ecd890", "roughness": 0.6, "grime": 0.03},
	"bank_bordeaux": {"pattern": "paint", "base": "#6e1d27", "roughness": 0.7, "grime": 0.05},
	"boekenkast_wit": {"pattern": "paint", "base": "#efeee9", "roughness": 0.45, "grime": 0.08},
	# aula en kantine
	"automaat": {"pattern": "paint", "base": "#1b1e24", "roughness": 0.35, "grime": 0.05},
	"automaat_licht": {"pattern": "paint", "base": "#9ccaf2", "roughness": 0.2, "emission": 1.4, "grime": 0.0},
	"kunststof_grijs": {"pattern": "paint", "base": "#7b7f85", "roughness": 0.45, "grime": 0.03},
	"vloer_groengrijs": {"pattern": "paint", "base": "#93a6a2", "roughness": 0.4, "grime": 0.1, "pbr": "Concrete034", "pbr_scale": 2.0, "pbr_strength": 0.25},
	"akoestisch": {"pattern": "checker", "base": "#e2e2de", "accent": "#d3d3cf", "grout": "#c4c4c0", "tile_size": 0.04, "grime": 0.02},
	"lichtkoepel": {"pattern": "paint", "base": "#dfe7ee", "roughness": 0.2, "emission": 0.6, "grime": 0.0},
	# muziek en tekenen
	"piano_zwart": {"pattern": "paint", "base": "#121212", "roughness": 0.15, "grime": 0.0},
	"gitaar_hout": {"pattern": "paint", "base": "#b06a2a", "roughness": 0.25, "grime": 0.0},
	"gitaar_donker": {"pattern": "paint", "base": "#3a2416", "roughness": 0.3, "grime": 0.0},
	"drum_rood": {"pattern": "paint", "base": "#8c1c22", "roughness": 0.25, "grime": 0.0},
	"bekken": {"pattern": "paint", "base": "#c9a64a", "roughness": 0.25, "grime": 0.0},
	"doek_zwart": {"pattern": "paint", "base": "#141416", "roughness": 0.95, "grime": 0.0},
	"spiegel": {"pattern": "paint", "base": "#c7cfd4", "roughness": 0.03, "grime": 0.0},
	"toets_wit": {"pattern": "paint", "base": "#f2f0ea", "roughness": 0.3, "grime": 0.0},
}


static func add_to(b: BuildingBuilder) -> void:
	for k in MATS:
		if not b._library.has(k):
			b._library[k] = MATS[k]
