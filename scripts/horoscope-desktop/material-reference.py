"""Supplement the three M0 cameras with matching close views of the moss and pond."""
import argparse
import json
import sys
from pathlib import Path
import bpy
from mathutils import Vector

scene = bpy.context.scene
assert Path(bpy.data.filepath).name == "hoshimi_m0_blue_hour_v001.blend"
assert scene["shakkei_season"] == "autumn"
layout = json.loads((Path(__file__).resolve().parents[2] / "src/horoscope/scene/layout.json").read_text())
views = {**layout["materialViews"], "litter":layout["litterView"]}
parser = argparse.ArgumentParser()
parser.add_argument("out", type=Path)
parser.add_argument("--shots", nargs="+", choices=views, default=list(layout["materialViews"]))
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
scene.render.use_simplify = True
scene.render.simplify_subdivision_render = 1
scene.cycles.samples = 64
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = .03
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.refresh_devices()
for dev in prefs.devices:
    dev.use = dev.type == "METAL"
scene.cycles.device = "GPU" if any(d.use for d in prefs.devices) else "CPU"
# Keep M0's gate lens, shift, exposure and lit rig. Web (x,y,z) -> Blender (x,-z,y).
camera = scene.camera
def web(x, y, z):
    return Vector((x, -z, y))

for name in args.shots:
    camera.location = web(*views[name]["eye"])
    target = web(*views[name]["aim"])
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z","Y").to_euler()
    scene.render.filepath = str(out / (name + "-cycles.png"))
    bpy.ops.render.render(write_still=True)
