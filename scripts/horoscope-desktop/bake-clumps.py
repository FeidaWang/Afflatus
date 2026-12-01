"""Bake the master's two-scale moss clump field in an isolated 1.6 metre swatch."""
from pathlib import Path
import sys
import bpy

source = bpy.context.scene
source.render.use_simplify = True
source.render.simplify_subdivision = source.render.simplify_subdivision_render = 1
ns = {}
exec(bpy.data.texts["Shakkei_seasons.py"].as_string(), ns)
ns["set_shakkei_season"]("autumn")
ground = bpy.data.objects["hd_01_ground"].data.materials[0]
clumps = next(n.node_tree for n in ground.node_tree.nodes if n.type == 'GROUP' and n.node_tree.name == 'PILOT moss clumps')
scene = bpy.data.scenes.new('Isolated surface bake')
bpy.context.window.scene = scene
scene.render.engine = 'CYCLES'
scene.render.use_simplify = True
scene.render.simplify_subdivision_render = 1
scene.cycles.samples = 1
bpy.ops.mesh.primitive_plane_add(size=1.6)
mat = bpy.data.materials.new('Moss clump response')
mat.use_nodes = True
bpy.context.object.data.materials.append(mat)
nt = mat.node_tree
group = nt.nodes.new('ShaderNodeGroup')
group.node_tree = clumps
rgb = nt.nodes.new('ShaderNodeCombineColor')
gain = nt.nodes.new('ShaderNodeMath')
gain.operation = 'MULTIPLY'
gain.inputs[1].default_value = 40
nt.links.new(group.outputs['Height'], gain.inputs[0])
nt.links.new(gain.outputs[0], rgb.inputs[0])
nt.links.new(group.outputs['Crown'], rgb.inputs[1])
emission = nt.nodes.new('ShaderNodeEmission')
nt.links.new(rgb.outputs[0], emission.inputs[0])
nt.links.new(emission.outputs[0], next(n for n in nt.nodes if n.type=='OUTPUT_MATERIAL').inputs['Surface'])
image = bpy.data.images.new('clumps', width=2048, height=2048, float_buffer=True, is_data=True)
target = nt.nodes.new('ShaderNodeTexImage')
target.image = image
nt.nodes.active = target
bpy.ops.object.bake(type='EMIT', margin=0)
image.file_format='OPEN_EXR'
image.filepath_raw=str(Path(sys.argv[-1]).resolve())
image.save()

# Bake the actual end-grain wave from the native timber graph onto a cap swatch.
timber = next(m for m in bpy.data.materials if "P1 8K timber" in m.name and m.node_tree
              and any(n.type=='TEX_WAVE' and n.wave_type=='RINGS' for n in m.node_tree.nodes))
native = next(n for n in timber.node_tree.nodes if n.type=='TEX_WAVE' and n.wave_type=='RINGS')
wave = nt.nodes.new('ShaderNodeTexWave')
wave.wave_type, wave.rings_direction = native.wave_type, native.rings_direction
for name in ('Scale','Distortion','Detail','Detail Scale','Detail Roughness'):
    wave.inputs[name].default_value = native.inputs[name].default_value
coords = nt.nodes.new('ShaderNodeTexCoord')
mapping = nt.nodes.new('ShaderNodeMapping')
mapping.inputs['Scale'].default_value = (.5,.5,1)
mapping.inputs['Location'].default_value = (-.25,-.25,0)
nt.links.new(coords.outputs['UV'],mapping.inputs[0])
nt.links.new(mapping.outputs[0],wave.inputs['Vector'])
nt.links.new(wave.outputs['Fac'],emission.inputs[0])
bpy.ops.object.bake(type='EMIT',margin=0)
image.filepath_raw=str(Path(sys.argv[-1]).resolve().with_name('endgrain.exr'))
image.save()

# Sample the native autumn surface colour at its world position. The export
# keeps its broad variation as vertex colour under the repeating 2K moss.
for name, (xmin,ymin,width,depth), filename in [
    ('hd_01_ground',(-9,-28,18,28),'garden-macro.exr'),
    ('Shakkei | exterior ground and southern ridge',(-26,-32,52,48),'exterior-macro.exr'),
]:
    native_obj=source.objects[name]
    mesh=native_obj.data.copy()
    obj=bpy.data.objects.new('World colour sample',mesh)
    scene.collection.objects.link(obj)
    obj.matrix_world=native_obj.matrix_world
    colors=mesh.materials[0].copy()
    mesh.materials.clear()
    mesh.materials.append(colors)
    nt=colors.node_tree
    p=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED')
    emit=nt.nodes.new('ShaderNodeEmission')
    nt.links.new(p.inputs['Base Color'].links[0].from_socket,emit.inputs[0])
    output=next(n for n in nt.nodes if n.type=='OUTPUT_MATERIAL' and n.is_active_output)
    nt.links.new(emit.outputs[0],output.inputs['Surface'])
    for link in list(output.inputs['Displacement'].links):nt.links.remove(link)
    uv=mesh.uv_layers.new(name='M1WorldBake')
    for loop in mesh.loops:
        x,y,_=obj.matrix_world@mesh.vertices[loop.vertex_index].co
        uv.data[loop.index].uv=((x-xmin)/width,(y-ymin)/depth)
    img=bpy.data.images.new(filename,width=768,height=768,float_buffer=True,is_data=True)
    dest=nt.nodes.new('ShaderNodeTexImage')
    dest.image=img
    nt.nodes.active=dest
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=obj
    obj.select_set(True)
    bpy.ops.object.bake(type='EMIT',uv_layer=uv.name,margin=4)
    img.file_format='OPEN_EXR'
    img.filepath_raw=str(Path(sys.argv[-1]).resolve().with_name(filename))
    img.save()
    bpy.data.objects.remove(obj,do_unlink=True)
