"""Run in Blender with the v009 pilot master open. See docs/horoscope-scene/README.md."""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

repo = Path(__file__).resolve().parents[1]
layout = json.loads((repo / "src/horoscope/scene/layout.json").read_text())
parser = argparse.ArgumentParser()
parser.add_argument("--output", required=True, type=Path)
parser.add_argument("--draft", action="store_true")
parser.add_argument("--lights", nargs="+", choices=["on", "off"], default=["on", "off"])
parser.add_argument("--save-as", help="New .blend filename inside derived/desktop")
parser.add_argument("--shots", nargs="+", choices=layout["shots"], default=list(layout["shots"]))
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
master = Path(bpy.data.filepath).resolve()
if master.name != "garden_with_shakkei_v009_pilot_merged.blend":
    raise ValueError("Open the v009 pilot merged master")
astra = master.parents[2]
desktop = (astra / "derived/desktop").resolve()
if args.save_as:
    derived = (desktop / args.save_as).resolve()
    if derived.parent != desktop or derived.suffix != ".blend" or derived.exists():
        raise ValueError("Choose a new .blend filename in derived/desktop")
out = args.output.resolve()
out.mkdir(parents=True, exist_ok=True)

def web(x, y, z):
    return Vector((x, -z, y))

def node(tree, kind):
    return next(n for n in tree.nodes if n.type == kind)

scene = bpy.context.scene
render = scene.render
render.use_simplify = True
render.simplify_subdivision = render.simplify_subdivision_render = 1
season = bpy.data.texts["Shakkei_seasons.py"].as_string()
scope = {}
exec(compile(season, "Shakkei_seasons.py", "exec"), scope)
scope["set_shakkei_season"]("autumn")
assert scene["shakkei_season"] == "autumn" and scene.view_settings.view_transform == "AgX"
render.engine = "CYCLES"
render.resolution_x, render.resolution_y = 1920, 1080
render.pixel_aspect_x = render.pixel_aspect_y = 1
render.use_border = render.film_transparent = False
render.image_settings.file_format = "PNG"
render.image_settings.color_mode = "RGB"
render.image_settings.color_depth = "16"
scene.cycles.use_denoising = True
scene.cycles.use_adaptive_sampling = False
scene.cycles.seed = 31
scene.cycles.use_animated_seed = False
scene.cycles.samples = 256
# Cycles adaptive displacement dices beyond the render simplify ceiling.
# In the entrance alone the two adaptive terrain/roof meshes topped 61M tris.
# Bound those micropolygons and retain the native texture resolutions.
scene.cycles.max_subdivisions = 4
scene.cycles.dicing_rate = 2
for obj in bpy.data.objects:
    if "P1_root_flare" in obj.name:
        for modifier in obj.modifiers:
            if modifier.type == "SUBSURF":
                modifier.render_levels = 0
scene.cycles.use_auto_tile = True
scene.cycles.tile_size = 512
for layer in scene.view_layers:
    layer.samples = 0
render.resolution_percentage = 100
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.refresh_devices()
for device in prefs.devices:
    device.use = device.type == "METAL"
scene.cycles.device = "GPU" if any(d.use for d in prefs.devices) else "CPU"

# The seasonal selector has already disabled the master's daytime lamps.
# Cool the sky radiance itself so the low solar horizon doesn't light the wood orange.
tree = scene.world.node_tree
sky, bg = node(tree, "TEX_SKY"), node(tree, "BACKGROUND")
sky.sun_elevation = math.radians(1.2)
sky.sun_rotation = math.radians(215)
sky.sun_disc = False
sky.aerosol_density = 1
cool = tree.nodes.new("ShaderNodeMixRGB")
cool.blend_type = "MULTIPLY"
cool.inputs[0].default_value = 1
cool.inputs[2].default_value = (.38, .66, 1, 1)
tree.links.new(sky.outputs[0], cool.inputs[1])
tree.links.new(cool.outputs[0], bg.inputs[0])
bg.inputs[1].default_value = .045
# Broad, cool skylight fills the shaded faces of the torii and roof.
# A separate environment closure preserves the visible sky gradient.
fill = tree.nodes.new("ShaderNodeBackground")
fill.inputs[0].default_value = (.082, .105, .155, 1)
fill.inputs[1].default_value = 1
addition = tree.nodes.new("ShaderNodeAddShader")
tree.links.new(bg.outputs[0], addition.inputs[0])
tree.links.new(fill.outputs[0], addition.inputs[1])
visibility = tree.nodes.new("ShaderNodeMixShader")
rays = tree.nodes.new("ShaderNodeLightPath")
tree.links.new(rays.outputs["Is Camera Ray"], visibility.inputs[0])
tree.links.new(addition.outputs[0], visibility.inputs[1])
tree.links.new(bg.outputs[0], visibility.inputs[2])
tree.links.new(visibility.outputs[0], node(tree, "OUTPUT_WORLD").inputs["Surface"])
scene.view_settings.exposure = 2.65

# The ember and historic stone-lamp materials in the master can emit independently.
for mat in bpy.data.materials:
    if mat.node_tree:
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                n.inputs["Emission Strength"].default_value = 0

rig = bpy.data.collections.new("M0 | blue hour")
scene.collection.children.link(rig)
with bpy.data.libraries.load(str(astra / "pack08/hd_08_props.blend"), link=False) as (src, dst):
    dst.objects = ["hd_08_chochin", "hd_08_chochin_rail", "hd_08_chochin_rail_support"]
shell, rail, supports = dst.objects
for obj in (rail, supports):
    rig.objects.link(obj)
paper = next(m for m in shell.data.materials if "chochin_paper" in m.name)
tree = paper.node_tree
surface = node(tree, "BSDF_PRINCIPLED")
fiber = surface.inputs["Base Color"].links[0].from_socket
trans = tree.nodes.new("ShaderNodeBsdfTranslucent")
tree.links.new(fiber, trans.inputs["Color"])
tree.links.new(surface.inputs["Normal"].links[0].from_socket, trans.inputs["Normal"])
mix = tree.nodes.new("ShaderNodeMixShader")
mix.inputs[0].default_value = .55
tree.links.new(surface.outputs[0], mix.inputs[1])
tree.links.new(trans.outputs[0], mix.inputs[2])
tree.links.new(mix.outputs[0], node(tree, "OUTPUT_MATERIAL").inputs["Surface"])
# Keep the fiber map on the emission as well as on both scattering lobes.
tint = tree.nodes.new("ShaderNodeMixRGB")
tint.blend_type = "MULTIPLY"
tint.inputs[0].default_value = 1
tint.inputs[2].default_value = (1, .46, .15, 1)
tree.links.new(fiber, tint.inputs[1])
tree.links.new(tint.outputs[0], surface.inputs["Emission Color"])
office = node(bpy.data.materials["hd_03_jimusho_inner_lit"].node_tree, "BSDF_PRINCIPLED")
office.inputs["Emission Color"].default_value = (1, .58, .28, 1)
emissions = [(surface.inputs["Emission Strength"], .12), (office.inputs["Emission Strength"], .19)]
lamps = []

def point(name, location, watts, radius):
    data = bpy.data.lights.new(name, "POINT")
    data.color = (1, .54, .25)
    data.shadow_soft_size = radius
    obj = bpy.data.objects.new(name, data)
    rig.objects.link(obj)
    obj.location = location
    lamps.append((data, watts))

# Pack08 gives the paper its shallow external folds. Fit bamboo hoops just
# inside those same fifteen folds so the internal wick casts their shadows.
def make_hoops():
    verts, faces = [], []
    sides = 36
    for level in range(15):
        z = -.430 + .014 + level * .018
        t = (z + .430) / .28
        radius = .92 * (.06 + .06 * math.sin(math.pi * t) ** .84)
        start = len(verts)
        for dr, dz in ((-.001, -.0013), (.001, -.0013), (.001, .0013), (-.001, .0013)):
            for i in range(sides):
                angle = math.tau * i / sides
                verts.append(((radius+dr)*math.cos(angle), (radius+dr)*math.sin(angle), z+dz))
        for j in range(4):
            for i in range(sides):
                a, b = start + j*sides, start + (j+1)%4*sides
                k = (i+1)%sides
                faces.append((a+i, a+k, b+k, b+i))
    mesh = bpy.data.meshes.new("M0 | inner bamboo hoops")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(next(m for m in rail.data.materials if "bamboo" in m.name))
    return mesh

hoops = make_hoops()

def lantern(name, anchor, watts):
    body = bpy.data.objects.new(name, shell.data)
    rig.objects.link(body)
    body.location = web(*anchor)
    ribs = bpy.data.objects.new(name + " | hoops", hoops)
    rig.objects.link(ribs)
    ribs.parent = body
    point(name + " | wick", body.location + Vector((0, 0, -.29)), watts, .021)

for i, anchor in enumerate(layout["eavesAnchors"]):
    lantern(f"Eaves {i+1}", anchor, 1.05)
wood = next(m for m in supports.data.materials if "timber" in m.name)
for i, (x, z) in enumerate(layout["trailPosts"]):
    bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=.045, radius2=.034,
                                    depth=1.35, location=web(x, .64, z))
    post = bpy.context.object
    post.name = f"Path {i+1} | post"
    post.data.materials.append(wood)
    bpy.ops.mesh.primitive_cube_add(size=1, location=web(x+.14, 1.30, z))
    arm = bpy.context.object
    arm.name = f"Path {i+1} | bracket"
    arm.dimensions = (.40, .055, .055)
    arm.data.materials.append(wood)
    lantern(f"Path {i+1}", (x+.30, 1.29, z), .9)
# The office lamp shines outward through the actual open shutters.
office_light = bpy.data.lights.new("Office | interior", "AREA")
office_light.shape = "RECTANGLE"
office_light.size, office_light.size_y = .72, .38
office_light.color = (1, .54, .25)
fixture = bpy.data.objects.new(office_light.name, office_light)
rig.objects.link(fixture)
fixture.location = web(-5.6, 1.82, 25.40)
fixture.rotation_euler = (web(-5.9, 2.05, 23.7) - fixture.location).to_track_quat("-Z", "Y").to_euler()
lamps.append((office_light, 20))

def light_switch(on):
    for socket, strength in emissions:
        socket.default_value = strength if on else 0
    for data, watts in lamps:
        data.energy = watts if on else 0

cameras = {}
for name, shot in layout["shots"].items():
    lens = bpy.data.cameras.new(name)
    lens.sensor_fit = "VERTICAL"
    lens.clip_start, lens.clip_end = .045, 105
    lens.sensor_height = 24
    lens.lens = lens.sensor_height / (2 * math.tan(math.radians(layout["verticalFov"])/2))
    dx, dy = layout["desktopViewOffset"]
    lens.shift_x, lens.shift_y = dx * 1920 / 1080, -dy
    camera = bpy.data.objects.new("M0 | " + name, lens)
    rig.objects.link(camera)
    camera.location = web(*shot["eye"])
    target = web(*shot["aim"])
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    uv = world_to_camera_view(scene, camera, target)
    assert abs(uv.x - (.5-dx)) < 1e-5 and abs(uv.y - (.5+dy)) < 1e-5, (name, uv)
    cameras[name] = camera

scene.camera = cameras["gate"]
light_switch(True)
if args.save_as:
    bpy.ops.wm.save_as_mainfile(filepath=str(derived), relative_remap=True, copy=True)
if args.draft:
    render.resolution_percentage = 32
    scene.cycles.samples = 8
for name in args.shots:
    scene.camera = cameras[name]
    for state in args.lights:
        on = state == "on"
        light_switch(on)
        path = out / f"{name}-{'on' if on else 'off'}.png"
        render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        print(f"M0 saved {path}", flush=True)
