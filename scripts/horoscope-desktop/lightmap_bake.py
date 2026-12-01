"""Bake linear diffuse transport and vertex ambient visibility using the saved M2 scene."""
import json
import os
from pathlib import Path
import sys

import bpy
import numpy as np
import OpenImageIO as oiio

sys.path.insert(0,str(Path(__file__).resolve().parent))
from lightmap_geometry import Glb, PARTS, SIZE
from lightmap_fittings import append_fittings

desktop = Path(bpy.data.filepath).resolve().parent
work = Path(os.environ.get('HOSHIMI_M2_WORK',desktop/'m2-work'))
scene = bpy.context.scene
assert scene['season']=='autumn' and scene.cycles.samples==256
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.refresh_devices()
for d in prefs.devices:
    d.use = d.type=='METAL'
scene.cycles.device = 'GPU' if any(d.use for d in prefs.devices) else 'CPU'

def select(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

spans = json.loads((work/'ao-spans.json').read_text())
if '--ao-only' in sys.argv or not all((work/(p+'.raw.glb')).exists() for p in PARTS):
    # Leaf card vertices lie in fully transparent texels. Sample an opaque receiver
    # at each vertex while the original alpha-tested geometry still casts the rays.
    source = scene.objects['AO']
    ao = source.copy()
    ao.data = source.data.copy()
    scene.collection.objects.link(ao)
    ao.visible_shadow = ao.visible_diffuse = False
    ao.data.materials.clear()
    ao.data.materials.append(bpy.data.materials.new('Opaque AO receiver'))
    select(ao)
    bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
    color = np.empty(len(ao.data.vertices)*4,dtype='f')
    ao.data.color_attributes['Visibility'].data.foreach_get('color',color)
    visibility = color.reshape(-1,4)[:,0].clip(0,1)
    if visibility.max()-visibility.min()<.05:
        raise RuntimeError('Missing vertex AO')
    bpy.data.objects.remove(ao,do_unlink=True)
    print('AO percentiles', np.percentile(visibility,[0,5,50,95,100]), flush=True)
    for part in PARTS:
        glb = Glb(work/(part+'.uv.glb'))
        for p,mesh,pi,start,count in spans:
            if p!=part:
                continue
            prim = glb.doc['meshes'][mesh]['primitives'][pi]
            values = np.rint(visibility[start:start+count]*255).astype('u1').reshape(-1,1)
            prim['attributes']['_M2AO'] = glb.add(values,normalized=True)
        if part=='garden':
            append_fittings(glb,scene)
        glb.save(work/(part+'.raw.glb'))
if '--ao-only' in sys.argv:
    sys.exit(0)

sky = scene.world
dark = bpy.data.worlds.new('Zero incident sky')
dark.use_nodes = True
next(n for n in dark.node_tree.nodes if n.type=='BACKGROUND').inputs['Strength'].default_value = 0
rig = bpy.data.collections[scene['m0_rig']]
lights = [o for o in rig.objects if o.type=='LIGHT']
emit = []
for mat in bpy.data.materials:
    if mat.get('emitter'):
        p = next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        s = p.inputs['Emission Strength']
        emit.append((mat['emitter'],s,s.default_value))

def channel(name):
    return 'lamp'+name.split()[1] if name.startswith('Eaves ') else 'fixed'

targets = {}
for mat in bpy.data.materials:
    if mat.name.startswith('M1_'):
        target = mat.node_tree.nodes.new('ShaderNodeTexImage')
        mat.node_tree.nodes.active = target
        targets[mat.name] = target
layers = ['sky','fixed','lamp1','lamp2','lamp3','lamp4']
pages = json.loads((work/'atlas.json').read_text())['pages']
for page in range(pages):
    select(scene.objects['Atlas '+str(page)])
    for layer in layers:
        path = work/f'{page}-{layer}.exr'
        if path.exists():
            continue
        scene.world = sky if layer=='sky' else dark
        for o in lights:
            o.data.energy = o['watts'] if channel(o.name)==layer else 0
        for name,socket,strength in emit:
            socket.default_value = strength if channel(name)==layer else 0
        image = bpy.data.images.new(f'Page {page} {layer}',width=SIZE,height=SIZE,float_buffer=True,is_data=True)
        for target in targets.values():
            target.image = image
        print('Bake',page,layer,flush=True)
        bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},uv_layer='Lightmap',
                            margin=5,margin_type='EXTEND',target='IMAGE_TEXTURES')
        # Read the float buffer directly. No display transform, exposure, gamma, or PNG quantization.
        pixels = np.empty(SIZE*SIZE*4,dtype='f')
        image.pixels.foreach_get(pixels)
        rgb = np.ascontiguousarray(pixels.reshape(SIZE,SIZE,4)[::-1,:,:3])
        if not np.isfinite(rgb).all() or (layer=='sky' and rgb.max()==0):
            raise RuntimeError(f'Invalid {path}')
        tmp = path.with_suffix('.partial.exr')
        spec = oiio.ImageSpec(SIZE,SIZE,3,oiio.HALF)
        spec.attribute('hoshimi:samples',256)
        spec.attribute('hoshimi:layer',layer)
        output = oiio.ImageOutput.create(str(tmp))
        output.open(str(tmp),spec)
        output.write_image(rgb)
        output.close()
        tmp.replace(path)
        print('Linear bake',path.name,float(rgb.max()),flush=True)
        bpy.data.images.remove(image)
