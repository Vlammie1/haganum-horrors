"""Verkleint 3D-scans van de beelden in de hal tot spelmodellen (Blender, zonder beeld).

Gebruik:
  "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b -P tools/beelden_verkleinen.py -- <map met STL> assets/models/beelden

Per beeld: STL inlezen, dubbele hoekpunten samenvoegen, verkleinen tot ongeveer DOEL driehoeken,
schalen tot de echte hoogte, de onderkant op 0 en het midden op de oorsprong, glad belicht,
en als GLB zonder materiaal wegschrijven (het spel geeft alle beelden één wit gipsmateriaal).
De bronnen staan in assets/models/beelden/BRONNEN.md.
"""
import os
import sys

import bpy

DOEL = 18000

# bestandsdeel van de scan -> (naam in het spel, hoogte in meters)
BEELDEN = {
    "KAS65": ("augustus", 2.05),
    "KAS434": ("venus_van_milo", 2.02),
    "KAS128": ("demeter_zittend", 1.45),
    "KAS350": ("sileen_met_kind", 1.95),
    "KAS1074": ("discuswerper", 1.6),
    "KAS633": ("sofokles", 2.05),
    "KAS202": ("penelope_zittend", 1.2),
    "KAS255": ("athena_giustiniani", 2.1),
}


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    src, out = args[0], args[1]
    os.makedirs(out, exist_ok=True)
    for f in sorted(os.listdir(src)):
        if not f.lower().endswith(".stl"):
            continue
        key = next((k for k in BEELDEN if f"_{k}_" in f or f.endswith(f"_{k}.stl")), None)
        if key is None:
            continue
        naam, hoogte = BEELDEN[key]
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.wm.stl_import(filepath=os.path.join(src, f))
        ob = bpy.context.selected_objects[0]
        bpy.context.view_layer.objects.active = ob
        weld = ob.modifiers.new("samenvoegen", "WELD")
        weld.merge_threshold = 0.0001 * max(ob.dimensions)
        bpy.ops.object.modifier_apply(modifier=weld.name)
        faces = len(ob.data.polygons)
        if faces > DOEL:
            dec = ob.modifiers.new("verkleinen", "DECIMATE")
            dec.ratio = DOEL / faces
            bpy.ops.object.modifier_apply(modifier=dec.name)
        # schaal naar de echte hoogte (STL is Z omhoog)
        s = hoogte / ob.dimensions.z
        ob.scale = (s, s, s)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        # onderkant op 0, midden van de voet op de oorsprong
        vs = [v.co for v in ob.data.vertices]
        zmin = min(v.z for v in vs)
        low = [v for v in vs if v.z < zmin + 0.05 * hoogte] or vs
        cx = (min(v.x for v in low) + max(v.x for v in low)) * 0.5
        cy = (min(v.y for v in low) + max(v.y for v in low)) * 0.5
        for v in ob.data.vertices:
            v.co.x -= cx
            v.co.y -= cy
            v.co.z -= zmin
        bpy.ops.object.shade_smooth()
        ob.name = naam
        bpy.ops.export_scene.gltf(filepath=os.path.join(out, naam + ".glb"), export_format="GLB",
            use_selection=False, export_materials="NONE", export_yup=True)
        print(f"BEELD {naam}: {faces} -> {len(ob.data.polygons)} vlakken, hoogte {hoogte} m")


main()
