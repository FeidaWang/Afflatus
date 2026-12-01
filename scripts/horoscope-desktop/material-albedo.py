"""Read the evaluated autumn ground albedo in world coordinates, including the threshold strip."""
import sys
from pathlib import Path
import bpy

path = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
source = Path(bpy.data.filepath)
if path.parent != source.parent or path.exists() or path.suffix != ".exr":
    raise ValueError("Choose a new EXR alongside the derived M0 blend")
assert source.name == "hoshimi_m0_blue_hour_v001.blend"
s = bpy.context.scene
assert s["shakkei_season"] == "autumn"
r = s.render
r.use_simplify = True
r.simplify_subdivision_render = 1
ground = {"hd_01_ground", "Shakkei | exterior ground and southern ridge", "PILOTG | ground seam strip"}
assert ground.issubset(s.objects.keys())
for obj in s.objects:
    obj.hide_render = obj.name not in ground
lens = bpy.data.cameras.new("M4 autumn ground albedo")
lens.type = "ORTHO"
lens.ortho_scale = 52
camera = bpy.data.objects.new("M4 top down",lens)
s.collection.objects.link(camera)
camera.location = (0,-8,40)
camera.rotation_euler = (0,0,0)
s.camera = camera
r.resolution_x, r.resolution_y, r.resolution_percentage = 1664,1536,100
r.film_transparent = True
r.image_settings.media_type = "MULTI_LAYER_IMAGE"
r.image_settings.file_format = "OPEN_EXR_MULTILAYER"
r.image_settings.color_depth = "16"
s.view_layers[0].use_pass_diffuse_color = True
s.view_layers[0].use_pass_position = True
s.cycles.samples = 8
s.cycles.use_denoising = False
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.refresh_devices()
for dev in prefs.devices:
    dev.use = dev.type == "METAL"
s.cycles.device = "GPU" if any(d.use for d in prefs.devices) else "CPU"
r.filepath = str(path)
bpy.ops.render.render(write_still=True)
