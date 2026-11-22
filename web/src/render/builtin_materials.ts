// Overgenomen uit BUILTIN_MATERIALS in scripts/building/building_builder.gd (Godot).
export const BUILTIN_MATERIALS: Record<string, Record<string, unknown>> = {
 "kozijn": {
  "pattern": "paint",
  "base": "#efede6",
  "roughness": 0.45,
  "grime": 0.15,
  "pbr": "PaintedPlaster017",
  "pbr_scale": 1.5,
  "pbr_strength": 0.4
 },
 "plint": {
  "pattern": "paint",
  "base": "#3a3632",
  "roughness": 0.35,
  "grime": 0.1
 },
 "lijst": {
  "pattern": "paint",
  "base": "#efece4",
  "roughness": 0.4,
  "grime": 0.1
 },
 "radiator": {
  "pattern": "paint",
  "base": "#e9e7e1",
  "roughness": 0.35,
  "grime": 0.2,
  "pbr": "PaintedMetal012",
  "pbr_scale": 0.8,
  "pbr_strength": 0.35
 },
 "nachtglas": {
  "pattern": "paint",
  "base": "#1c2433",
  "roughness": 0.05,
  "emission": 0.25,
  "grime": 0.0,
  "cast_shadow": false
 },
 "digibord": {
  "pattern": "paint",
  "base": "#101214",
  "roughness": 0.15,
  "grime": 0.0
 },
 "duotafel_blad": {
  "pattern": "paint",
  "base": "#e9e8e4",
  "roughness": 0.35,
  "grime": 0.08
 },
 "duotafel_frame": {
  "pattern": "paint",
  "base": "#5b1a22",
  "roughness": 0.4,
  "grime": 0.05
 },
 "stoel_hout": {
  "pattern": "planks",
  "base": "#c89a63",
  "grime": 0.05,
  "pbr": "WoodFloor007",
  "pbr_scale": 0.6,
  "pbr_mode": "full"
 },
 "sokkel": {
  "pattern": "paint",
  "base": "#5e8a70",
  "roughness": 0.5,
  "grime": 0.2,
  "pbr": "PaintedPlaster017",
  "pbr_scale": 1.0,
  "pbr_strength": 0.3
 },
 "sokkel_steen": {
  "pattern": "stone",
  "base": "#b9b2a6",
  "grout": "#a39c90",
  "grime": 0.3
 },
 "gips": {
  "pattern": "plaster",
  "base": "#e8e2d4",
  "roughness": 0.8,
  "grime": 0.35
 },
 "traptrede": {
  "pattern": "paint",
  "base": "#34373b",
  "roughness": 0.4,
  "grime": 0.25
 },
 "balustrade": {
  "pattern": "stone",
  "base": "#d9cfbd",
  "grout": "#c4b9a6",
  "grime": 0.3
 },
 "buiten_grond": {
  "pattern": "checker",
  "base": "#3b3936",
  "accent": "#34322f",
  "grout": "#2a2826",
  "tile_size": 0.3,
  "roughness": 0.8
 },
 "gras": {
  "pattern": "plaster",
  "base": "#2c3a23",
  "roughness": 0.95,
  "grime": 0.5
 },
 "lantaarnpaal": {
  "pattern": "paint",
  "base": "#1d2122",
  "roughness": 0.5,
  "grime": 0.2
 },
 "baksteen_buiten": {
  "pattern": "brick",
  "base": "#5e2f24",
  "grout": "#6f665d",
  "grime": 0.5
 },
 "hardsteen": {
  "pattern": "paint",
  "base": "#4a4c4f",
  "roughness": 0.35,
  "grime": 0.2,
  "pbr": "Concrete034",
  "pbr_scale": 1.0,
  "pbr_strength": 0.6
 },
 "zandsteen": {
  "pattern": "stone",
  "base": "#cfc3ad",
  "grout": "#bdb19b",
  "grime": 0.3,
  "pbr": "Concrete034",
  "pbr_scale": 1.2,
  "pbr_strength": 0.5
 },
 "hal_balk": {
  "pattern": "paint",
  "base": "#ece8df",
  "grime": 0.15,
  "pbr": "PaintedPlaster017",
  "pbr_scale": 2.0,
  "pbr_strength": 0.2
 },
 "tochtportaal": {
  "pattern": "paint",
  "base": "#efede6",
  "roughness": 0.45,
  "grime": 0.2,
  "pbr": "PaintedPlaster017",
  "pbr_scale": 1.5,
  "pbr_strength": 0.3
 },
 "deur_groen": {
  "pattern": "paint",
  "base": "#5f8a6f",
  "roughness": 0.45,
  "grime": 0.2,
  "pbr": "PaintedPlaster017",
  "pbr_scale": 1.5,
  "pbr_strength": 0.3
 },
 "kast": {
  "pattern": "paint",
  "base": "#4d5b52",
  "roughness": 0.45,
  "grime": 0.3,
  "pbr": "PaintedMetal012",
  "pbr_scale": 1.0,
  "pbr_strength": 0.3
 },
 "leuning_hout": {
  "pattern": "planks",
  "base": "#4a2f1d",
  "roughness": 0.35,
  "grime": 0.05,
  "pbr": "WoodFloor007",
  "pbr_scale": 0.4,
  "pbr_mode": "full"
 },
 "trap_muur_rond": {
  "pattern": "plaster",
  "base": "#e9e5dc",
  "grime": 0.3,
  "pbr": "PaintedPlaster017",
  "pbr_scale": 2.0,
  "pbr_strength": 0.2
 },
 "whiteboard": {
  "pattern": "paint",
  "base": "#f2f3f0",
  "roughness": 0.12,
  "grime": 0.12
 },
 "krijtbord": {
  "pattern": "paint",
  "base": "#26382f",
  "roughness": 0.85,
  "grime": 0.35
 },
 "bord_lijst": {
  "pattern": "paint",
  "base": "#b9bdc1",
  "roughness": 0.3,
  "grime": 0.08
 },
 "bureau_blad": {
  "pattern": "planks",
  "base": "#b58856",
  "grime": 0.08,
  "pbr": "WoodFloor007",
  "pbr_scale": 0.7,
  "pbr_mode": "full"
 },
 "bureau_onder": {
  "pattern": "paint",
  "base": "#d9d5cb",
  "roughness": 0.5,
  "grime": 0.15
 },
 "bureaustoel": {
  "pattern": "paint",
  "base": "#26282b",
  "roughness": 0.7,
  "grime": 0.05
 },
 "schrift_0": {
  "pattern": "paint",
  "base": "#2c5aa0",
  "roughness": 0.8,
  "grime": 0.0
 },
 "schrift_1": {
  "pattern": "paint",
  "base": "#c9442f",
  "roughness": 0.8,
  "grime": 0.0
 },
 "schrift_2": {
  "pattern": "paint",
  "base": "#e8e4d6",
  "roughness": 0.8,
  "grime": 0.0
 },
 "boekenkast": {
  "pattern": "planks",
  "base": "#6e4f33",
  "grime": 0.1,
  "pbr": "WoodFloor007",
  "pbr_scale": 0.8,
  "pbr_mode": "full"
 },
 "tijdlijn": {
  "pattern": "paint",
  "base": "#5a3d28",
  "roughness": 0.6,
  "grime": 0.1
 },
 "touw": {
  "pattern": "paint",
  "base": "#d8d0bc",
  "roughness": 0.9,
  "grime": 0.0
 },
 "kunststof_rood": {
  "pattern": "paint",
  "base": "#b3261e",
  "roughness": 0.4,
  "grime": 0.05
 },
 "labtafel_blad": {
  "pattern": "paint",
  "base": "#2a2c2e",
  "roughness": 0.25,
  "grime": 0.1
 },
 "labtafel_kast": {
  "pattern": "paint",
  "base": "#dcd8cc",
  "roughness": 0.45,
  "grime": 0.2
 },
 "rvs": {
  "pattern": "paint",
  "base": "#a7abae",
  "roughness": 0.22,
  "grime": 0.05
 },
 "gaskraan": {
  "pattern": "paint",
  "base": "#e0b21b",
  "roughness": 0.35,
  "grime": 0.1
 },
 "bak_blauw": {
  "pattern": "paint",
  "base": "#2d63b3",
  "roughness": 0.5,
  "grime": 0.05
 },
 "bak_geel": {
  "pattern": "paint",
  "base": "#e3b52a",
  "roughness": 0.5,
  "grime": 0.05
 },
 "bak_rood": {
  "pattern": "paint",
  "base": "#bf3a2b",
  "roughness": 0.5,
  "grime": 0.05
 },
 "bak_grijs": {
  "pattern": "paint",
  "base": "#7d8287",
  "roughness": 0.5,
  "grime": 0.05
 },
 "nood_groen": {
  "pattern": "paint",
  "base": "#11904f",
  "roughness": 0.4,
  "grime": 0.0
 },
 "aula_tafel": {
  "pattern": "paint",
  "base": "#dcdcd8",
  "roughness": 0.35,
  "grime": 0.05
 },
 "aluminium": {
  "pattern": "paint",
  "base": "#b4b7ba",
  "roughness": 0.3,
  "grime": 0.05
 },
 "kluis_oranje": {
  "pattern": "paint",
  "base": "#e0702a",
  "roughness": 0.35,
  "grime": 0.08
 },
 "kluis_wit": {
  "pattern": "paint",
  "base": "#e6e4dd",
  "roughness": 0.35,
  "grime": 0.1
 },
 "kluis_grijs": {
  "pattern": "paint",
  "base": "#4d5560",
  "roughness": 0.35,
  "grime": 0.08
 },
 "kolom_wit": {
  "pattern": "paint",
  "base": "#efede4",
  "roughness": 0.5,
  "grime": 0.12
 },
 "spot_zwart": {
  "pattern": "paint",
  "base": "#161617",
  "roughness": 0.5,
  "grime": 0.0
 },
 "baksteen_oud": {
  "pattern": "brick",
  "base": "#6b3326",
  "grout": "#857b70",
  "grime": 0.6
 },
 "sportvloer": {
  "pattern": "planks",
  "base": "#c9a06a",
  "roughness": 0.3,
  "grime": 0.08,
  "pbr": "WoodFloor007",
  "pbr_scale": 1.2,
  "pbr_mode": "full"
 },
 "lijn_wit": {
  "pattern": "paint",
  "base": "#efeee8",
  "roughness": 0.3,
  "grime": 0.0
 },
 "lijn_rood": {
  "pattern": "paint",
  "base": "#b8322a",
  "roughness": 0.3,
  "grime": 0.0
 },
 "lijn_blauw": {
  "pattern": "paint",
  "base": "#2f5ea8",
  "roughness": 0.3,
  "grime": 0.0
 },
 "rek_hout": {
  "pattern": "planks",
  "base": "#d2a96f",
  "grime": 0.1,
  "pbr": "WoodFloor007",
  "pbr_scale": 0.5,
  "pbr_mode": "full"
 },
 "mat_blauw": {
  "pattern": "paint",
  "base": "#2b4f86",
  "roughness": 0.8,
  "grime": 0.1
 },
 "korf_oranje": {
  "pattern": "paint",
  "base": "#d9561d",
  "roughness": 0.4,
  "grime": 0.05
 },
 "bord_wit": {
  "pattern": "paint",
  "base": "#f1f1ee",
  "roughness": 0.2,
  "grime": 0.05
 },
 "bank_hout": {
  "pattern": "planks",
  "base": "#b48a58",
  "grime": 0.12,
  "pbr": "WoodFloor007",
  "pbr_scale": 0.5,
  "pbr_mode": "full"
 },
 "kapstok": {
  "pattern": "paint",
  "base": "#8d9296",
  "roughness": 0.3,
  "grime": 0.1
 },
 "kleding_1": {
  "pattern": "paint",
  "base": "#3a4d6b",
  "roughness": 0.9,
  "grime": 0.0
 },
 "kleding_2": {
  "pattern": "paint",
  "base": "#7b2d2d",
  "roughness": 0.9,
  "grime": 0.0
 },
 "kleding_3": {
  "pattern": "paint",
  "base": "#2f3a2c",
  "roughness": 0.9,
  "grime": 0.0
 },
 "tegel_douche": {
  "pattern": "checker",
  "base": "#dfe3e2",
  "accent": "#d5dad9",
  "grout": "#b9bfbf",
  "tile_size": 0.15,
  "roughness": 0.25
 },
 "laptop": {
  "pattern": "paint",
  "base": "#2b2d31",
  "roughness": 0.3,
  "grime": 0.0
 },
 "schaak_licht": {
  "pattern": "paint",
  "base": "#e6d3ae",
  "roughness": 0.5,
  "grime": 0.0
 },
 "schaak_donker": {
  "pattern": "paint",
  "base": "#6f4a2c",
  "roughness": 0.5,
  "grime": 0.0
 },
 "stuk_wit": {
  "pattern": "paint",
  "base": "#efe8d8",
  "roughness": 0.4,
  "grime": 0.0
 },
 "stuk_zwart": {
  "pattern": "paint",
  "base": "#1e1c1b",
  "roughness": 0.4,
  "grime": 0.0
 },
 "eiken": {
  "pattern": "planks",
  "base": "#6a4526",
  "roughness": 0.35,
  "grime": 0.08,
  "pbr": "WoodFloor007",
  "pbr_scale": 0.6,
  "pbr_mode": "full"
 },
 "kleed_rood": {
  "pattern": "checker",
  "base": "#6e1f22",
  "accent": "#5d1a1d",
  "grout": "#8a6a3a",
  "tile_size": 0.5,
  "roughness": 0.95
 },
 "leer_bruin": {
  "pattern": "paint",
  "base": "#3b2418",
  "roughness": 0.45,
  "grime": 0.05
 },
 "leer_groen": {
  "pattern": "paint",
  "base": "#1f3a2b",
  "roughness": 0.5,
  "grime": 0.0
 },
 "kunststof_groen": {
  "pattern": "paint",
  "base": "#2f6b45",
  "roughness": 0.3,
  "grime": 0.0
 },
 "portret_0": {
  "pattern": "paint",
  "base": "#3a3128",
  "roughness": 0.8,
  "grime": 0.2
 },
 "portret_1": {
  "pattern": "paint",
  "base": "#2b2a2f",
  "roughness": 0.8,
  "grime": 0.2
 },
 "portret_2": {
  "pattern": "paint",
  "base": "#40332a",
  "roughness": 0.8,
  "grime": 0.2
 },
 "archiefkast": {
  "pattern": "paint",
  "base": "#8c9195",
  "roughness": 0.4,
  "grime": 0.15
 },
 "kopieer": {
  "pattern": "paint",
  "base": "#d8d6d0",
  "roughness": 0.4,
  "grime": 0.1
 },
 "kurk": {
  "pattern": "plaster",
  "base": "#a87b4f",
  "roughness": 0.95,
  "grime": 0.1
 },
 "terracotta": {
  "pattern": "paint",
  "base": "#a5552e",
  "roughness": 0.8,
  "grime": 0.1
 },
 "blad_groen": {
  "pattern": "paint",
  "base": "#2f5a2a",
  "roughness": 0.7,
  "grime": 0.0
 },
 "mok": {
  "pattern": "paint",
  "base": "#e9e4da",
  "roughness": 0.3,
  "grime": 0.0
 }
};
