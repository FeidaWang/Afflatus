"""Build a compact Cycles transport scene using the M0 rig and the actual desktop triangles."""
import json
import os
import math
from collections import defaultdict
from pathlib import Path
import sys

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lightmap_geometry import Glb, PARTS, transform
from lightmap_fittings import add_shutter_lining

desktop = Path(sys.argv[-1]).resolve()
work, native = Path(os.environ.get('HOSHIMI_M2_WORK',desktop/'m2-work')), desktop/'m1-work'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.use_simplify = True
scene.render.simplify_subdivision_render = 1
scene.render.engine = 'CYCLES'
scene.cycles.samples = 256
scene.cycles.use_adaptive_sampling = False
scene.cycles.use_denoising = True
scene.cycles.seed = 31
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 4
scene.cycles.transparent_max_bounces = 8
with bpy.data.libraries.load(str(desktop/'hoshimi_m0_blue_hour_v001.blend')) as (src,dst):
    assert len(src.worlds)==1
    dst.worlds = src.worlds[:]
    dst.collections = ['M0 | blue hour']
    dst.objects = [n for n in src.objects if n.startswith('Path ') and n.endswith((' | post',' | bracket'))]
scene.world = dst.worlds[0]
rig = dst.collections[0]
scene.collection.children.link(rig)
for obj in dst.objects:
    rig.objects.link(obj)
add_shutter_lining(scene,rig)
# Each wick and its corresponding diffuse paper emission travel together.
for obj in rig.objects:
    if obj.type=='LIGHT':
        obj['watts'] = obj.data.energy
    if obj.name.startswith(('Path ', 'Eaves ')) and obj.type=='MESH' and ' | ' not in obj.name:
        for slot in obj.material_slots:
            if 'chochin_paper' in slot.material.name:
                individual = slot.material.copy()
                slot.link = 'OBJECT'
                slot.material = individual
                slot.material['emitter'] = obj.name

prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.refresh_devices()
for device in prefs.devices:
    device.use = device.type=='METAL'
scene.cycles.device = 'GPU' if any(d.use for d in prefs.devices) else 'CPU'

materials = {}
def material(name):
    if name in materials:
        return materials[name]
    family = name.split('~')[0].removeprefix('M1_')
    mat = bpy.data.materials.new(name)
    materials[name] = mat
    mat.use_nodes = True
    nt = mat.node_tree
    p = next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED')
    p.inputs['Roughness'].default_value = 1
    p.inputs['Specular IOR Level'].default_value = 0
    color = p.inputs['Base Color']
    file = native/'maps'/({'charcoal':'lacquer'}.get(family,family)+'-color.png')
    if file.exists():
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(str(file), check_existing=True)
        coords = nt.nodes.new('ShaderNodeUVMap')
        coords.uv_map = 'Surface'
        nt.links.new(coords.outputs[0],tex.inputs[0])
        nt.links.new(tex.outputs[0],color)
        if family in ('pine','maple','cedar','sakura','shrub'):
            clip = nt.nodes.new('ShaderNodeMath')
            clip.operation = 'GREATER_THAN'
            clip.inputs[1].default_value = .38
            nt.links.new(tex.outputs['Alpha'],clip.inputs[0])
            nt.links.new(clip.outputs[0],p.inputs['Alpha'])
        if family in ('charcoal','moss'):
            mult = nt.nodes.new('ShaderNodeMixRGB')
            mult.blend_type = 'MULTIPLY'
            mult.inputs[0].default_value = 1
            nt.links.new(tex.outputs[0],mult.inputs[1])
            if family=='moss':
                vc = nt.nodes.new('ShaderNodeVertexColor')
                vc.layer_name = 'Autumn'
                nt.links.new(vc.outputs[0],mult.inputs[2])
            else:
                mult.inputs[2].default_value = (.09,.16,.18,1)
            nt.links.new(mult.outputs[0],color)
    else:
        color.default_value = (*{'window':(.67,.54,.38),'iron':(.036,.03,.026),'pale':(.8,.78,.66),
            'hemp':(.23,.15,.075),'rim':(.046,.032,.024),'thread':(.42,.05,.02)}[family],1)
    if family=='window':
        mat['emitter'] = 'Office'
        p.inputs['Emission Color'].default_value = (1,.58,.28,1)
        p.inputs['Emission Strength'].default_value = .19
    return mat


# Store vertex offsets for AO transfer before combining representatives into one Cycles bake target.
groups = defaultdict(list)
spans = []
seen = set()
docs = {part:Glb(work/(part+'.uv.glb')) for part in PARTS}
forest = json.loads((native/'forest.json').read_text())
for part, glb in docs.items():
    for node in glb.doc['nodes']:
        mesh_index = node['mesh']
        matrix = transform(node)
        if part=='cedar':
            placements = [transform(dict(translation=[x,y,z],rotation=[0,math.sin(a/2),0,math.cos(a/2)],scale=[sx,sy,sz]))@matrix
                          for x,y,z,a,sx,sy,sz in forest]
        elif part=='lantern':
            # A reusable prop gets self AO in isolation. The reference rig supplies the twelve real shells.
            placements = [transform(dict(translation=[340,2,0]))@matrix]
        else:
            placements = [matrix]
        for pi, prim in enumerate(glb.doc['meshes'][mesh_index]['primitives']):
            key = (part, mesh_index, pi)
            name = glb.doc['materials'][prim['material']]['name']
            for place in placements:
                if '~' in name:
                    group = 'Atlas '+name.split('~')[1]
                else:
                    group = 'Instances' if key in seen else 'AO'
                groups[group].append((key,name,prim,place))
                seen.add(key)

def array_mesh(name, xyz, normals, faces, mats, base_uv, second_uv, autumn):
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(xyz))
    mesh.vertices.foreach_set('co',np.ascontiguousarray(xyz,'f').ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index',np.ascontiguousarray(faces,'i').ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start',np.arange(0,faces.size,3,dtype='i'))
    for m in materials:
        mesh.materials.append(materials[m])
    mesh.polygons.foreach_set('material_index',mats)
    mesh.polygons.foreach_set('use_smooth',np.ones(len(faces),dtype=bool))
    mesh.update(calc_edges=True)
    mesh.normals_split_custom_set_from_vertices(normals.tolist())
    for uv_name, data in [('Surface',base_uv),('Lightmap',second_uv)]:
        if data is None:
            continue
        texcoords = data[faces].astype('f')
        texcoords[:,:,1] = 1-texcoords[:,:,1]
        mesh.uv_layers.new(name=uv_name).data.foreach_set('uv',texcoords.ravel())
    if autumn is not None:
        c = mesh.color_attributes.new(name='Autumn',type='FLOAT_COLOR',domain='POINT')
        c.data.foreach_set('color',autumn.ravel())
    obj = bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    return obj

for batches in groups.values():
    for _,name,_,_ in batches:
        material(name)
slots = {name:i for i,name in enumerate(materials)}
for group, batches in groups.items():
    positions, normals, faces, slots_per_face, uv0, uv1, autumn = [],[],[],[],[],[],[]
    offset = 0
    for key,name,prim,place in batches:
        glb = docs[key[0]]
        attrs = prim['attributes']
        pos = glb.array(attrs['POSITION'])@place[:3,:3].T+place[:3,3]
        normal = glb.array(attrs['NORMAL'])@np.linalg.inv(place[:3,:3])
        normal /= np.maximum(1e-10,np.linalg.norm(normal,axis=1,keepdims=True))
        positions.append(pos[:,(0,2,1)]*[1,-1,1])
        normals.append(normal[:,(0,2,1)]*[1,-1,1])
        tri = glb.array(prim['indices']).reshape(-1,3)
        faces.append(tri+np.int64(offset))
        slots_per_face.append(np.full(len(tri), slots[name],dtype='i'))
        uv0.append(glb.array(attrs['TEXCOORD_0']) if 'TEXCOORD_0' in attrs else np.zeros((len(pos),2)))
        if group.startswith('Atlas'):
            uv1.append(glb.array(attrs['TEXCOORD_1']).astype('f')/65535)
            if 'COLOR_0' in attrs:
                a = glb.array(attrs['COLOR_0'])
                autumn.append(a.astype('f')/np.iinfo(a.dtype).max if a.dtype.kind=='u' else a)
            else:
                autumn.append(np.ones((len(pos),4),dtype='f'))
        if group=='AO':
            spans.append((*key,offset,len(pos)))
        offset += len(pos)
    cat = np.concatenate
    obj = array_mesh(group, cat(positions),cat(normals),cat(faces),cat(slots_per_face),cat(uv0),
                     cat(uv1) if uv1 else None, cat(autumn) if autumn else None)
    if group=='AO':
        attr = obj.data.color_attributes.new(name='Visibility', type='FLOAT_COLOR', domain='POINT')
        obj.data.color_attributes.active_color = attr
        obj.data.color_attributes.render_color_index = list(obj.data.color_attributes).index(attr)
    print('Transport mesh',group,offset,flush=True)
(work/'ao-spans.json').write_text(json.dumps(spans))
scene['season'] = 'autumn'
scene['m0_rig'] = rig.name
bpy.context.preferences.filepaths.save_version = 0
target = Path(os.environ.get('HOSHIMI_M2_BLEND',desktop/'hoshimi_m2_lightmaps_v001.blend')).resolve()
if target.parent != desktop or not target.name.startswith('hoshimi_m2') or target.suffix != '.blend' or target.exists():
    raise ValueError('Choose a new M2 .blend filename in derived/desktop')
bpy.ops.wm.save_as_mainfile(filepath=str(target),relative_remap=True,compress=True)
