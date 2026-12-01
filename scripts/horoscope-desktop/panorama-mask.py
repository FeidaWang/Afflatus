"""Record actual sky visibility through the same foliage for the runtime stars."""
from pathlib import Path
import bpy

source = Path(bpy.data.filepath)
scene = bpy.context.scene
assert source.parent.parts[-2:] == ("derived", "desktop") and scene.camera.name == "M3 garden centre"
path = source.with_name(source.stem + "-alpha.exr")
if path.exists():
    raise FileExistsError(path)
scene.render.film_transparent = True
scene.render.resolution_percentage = 25
scene.cycles.samples = 16
scene.render.image_settings.color_mode = "RGBA"
scene.render.filepath = str(path)
bpy.ops.render.render(write_still=True)
