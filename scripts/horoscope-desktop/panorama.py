"""Render a new linear environment from the autumn M0 blue-hour copy."""
import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument("--name", default="hoshimi_m3_environment_v002")
parser.add_argument("--geometry-cedars", action="store_true",
                    help="Leave the 69 live cedar instances out of the primary camera background")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
source = Path(bpy.data.filepath).resolve()
if source.name != "hoshimi_m0_blue_hour_v001.blend" or source.parent.parts[-2:] != ("derived", "desktop"):
    raise ValueError("Open the M0 copy in derived/desktop")
if not args.name.isidentifier():
    raise ValueError("Use a new basename in derived/desktop")
blend = source.with_name(args.name + ".blend")
exr = blend.with_suffix(".exr")
if blend.exists() or exr.exists():
    raise FileExistsError("Choose a new --name for this render")

scene = bpy.context.scene
assert scene["shakkei_season"] == "autumn"
sky = next(n for n in scene.world.node_tree.nodes if n.type == "TEX_SKY")
assert math.isclose(sky.sun_elevation, math.radians(1.2), abs_tol=1e-6)
scene.render.use_simplify = True
scene.render.simplify_subdivision_render = 1
ground = scene.objects["hd_01_ground"]
hit, local, _, _ = ground.ray_cast(ground.matrix_world.inverted() @ Vector((0, -14, 4)), Vector((0, 0, -1)))
assert hit
center = ground.matrix_world @ local

# Collection instances keep their original seasonal prototypes, transforms and shading.
landscape = bpy.data.collections["Shakkei | landscape"]
trees = [o for o in landscape.objects if o.instance_collection
         and o.instance_collection.name.startswith("Shakkei prototype | ") and not o.hide_render]
ridge = landscape.objects["Shakkei | exterior ground and southern ridge"]
assert len(trees) == 121 and all("fern and thicket" not in o.name for o in trees)
for collection in scene.collection.children:
    collection.hide_render = collection != landscape
if args.geometry_cedars:
    trees = [obj for obj in trees if "sugi_" not in obj.instance_collection["shakkei_prototype"]]
    assert len(trees) == 52
keep = set(trees + [ridge])
for obj in landscape.objects:
    obj.hide_render = obj not in keep
for obj in scene.collection.objects:
    obj.hide_render = True

lens = bpy.data.cameras.new("M3 equirectangular")
lens.type = "PANO"
lens.panorama_type = "EQUIRECTANGULAR"
lens.clip_end = 1000
camera = bpy.data.objects.new("M3 garden centre", lens)
scene.collection.objects.link(camera)
camera.location = center + Vector((0, 0, 1.6))
# Three equirectUv centres +X; image right faces web +Z (Blender -Y).
camera.rotation_euler = Vector((1, 0, 0)).to_track_quat("-Z", "Y").to_euler()
scene.camera = camera
render = scene.render
render.resolution_x, render.resolution_y, render.resolution_percentage = 4096, 2048, 100
render.image_settings.file_format = "OPEN_EXR"
render.image_settings.color_depth = "16"
render.image_settings.color_mode = "RGB"
render.image_settings.exr_codec = "PIZ"
render.filepath = str(exr)
scene.cycles.samples = 64
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = .025
scene.cycles.use_denoising = True
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.refresh_devices()
for dev in prefs.devices:
    dev.use = dev.type == "METAL"
scene.cycles.device = "GPU" if any(d.use for d in prefs.devices) else "CPU"
print("M3 camera", camera.location[:], "exterior tree instances", len(trees), flush=True)
bpy.ops.wm.save_as_mainfile(filepath=str(blend), relative_remap=True)
bpy.ops.render.render(write_still=True)
