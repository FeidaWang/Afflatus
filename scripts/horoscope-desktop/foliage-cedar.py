"""Extract a second, native sugi crown and woody skeleton from the M0 autumn copy."""
import json
import sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

scene=bpy.context.scene
assert scene["shakkei_season"]=="autumn"
out=Path(sys.argv[-1])
tree='hd_01_sugi_B_LOD0'
trees={}
for obj in scene.objects:
    collection=obj.instance_collection
    if collection and 'sugi_' in collection.get('shakkei_prototype','') and not obj.hide_render:
        x,y,_=obj.matrix_world.translation
        trees[f'{x:.3f},{-y:.3f}']=collection['shakkei_prototype'].split('sugi_')[1][0]
base=bpy.data.objects[tree].matrix_world.translation.copy()
source=[(bpy.data.objects[tree+s],Matrix.Translation(-base) @ bpy.data.objects[tree+s].matrix_world)
        for s in ('','_P1_root_flare','_P1_foliage')]
isolated=bpy.data.scenes.new('M5 cedar')
isolated.render.use_simplify=True
isolated.render.simplify_subdivision_render=1
bpy.context.window.scene=isolated
meshes=[]
for (obj,matrix),limit in zip(source,[900,1050,2600]):
    mat='M1_cedar' if 'foliage' in obj.name else 'M1_cedar-trunk'
    if mat=='M1_cedar':
        original=obj.data
        n=len(original.vertices)
        coords=np.zeros(n*3,dtype='f'); original.vertices.foreach_get('co',coords)
        uv=np.zeros(len(original.loops)*2,dtype='f'); original.uv_layers.active.data.foreach_get('uv',uv)
        ids=np.zeros(len(original.loops),dtype='i');original.loops.foreach_get('vertex_index',ids)
        uv0=np.zeros((n,2),dtype='f'); uv0[ids]=uv.reshape(-1,2)
        assert n%12==0
        chosen=np.linspace(0,n//12-1,min(limit//2,n//12),dtype=int)
        corners=(12*chosen[:,None]+[0,2,11,9]).ravel()
        vs=[matrix @ Vector(p) for p in coords.reshape(-1,3)[corners]]
        uvs=uv0[corners].tolist()
        faces=[[i,i+1,i+2] for i in range(0,len(vs),4)]+[[i,i+2,i+3] for i in range(0,len(vs),4)]
    else:
        clone=bpy.data.objects.new('Woody prototype',obj.data.copy()); isolated.collection.objects.link(clone)
        mod=clone.modifiers.new('Desktop woody silhouette','DECIMATE')
        mod.ratio=min(1,limit/sum(len(f.vertices)-2 for f in obj.data.polygons))
        ev=clone.evaluated_get(bpy.context.evaluated_depsgraph_get());mesh=ev.to_mesh()
        mesh.calc_loop_triangles()
        vs=[matrix @ v.co for v in mesh.vertices]
        faces=[list(f.vertices) for f in mesh.loop_triangles]
        uvs=[[p.x*1.4,p.z] for p in vs]
        ev.to_mesh_clear()
    meshes.append(dict(name=obj.name,mat=mat,vs=vs,faces=faces,uv=uvs))
allv=[];allf=[]
for mesh in meshes:
    off=len(allv);allv.extend(mesh['vs']);allf.extend([[off+i for i in f] for f in mesh['faces']])
bvh=BVHTree.FromPolygons(allv,allf,all_triangles=True)
rays=[Vector((np.cos(i*2.39996)*np.sqrt(1-y*y),np.sin(i*2.39996)*np.sqrt(1-y*y),y)) for i in range(8) for y in [(i+.5)/8]]
for mesh in meshes:
    vs=mesh['vs']
    ao=[sum(bvh.ray_cast(p+d*.025,d,1.2)[0] is None for d in rays)/len(rays) for p in vs]
    mesh.update(vs=[[p.x,p.z,-p.y] for p in vs],ao=ao)
    mesh['uv']=[[u,1-v] for u,v in mesh['uv']]
(out/'cedar-b.json').write_text(json.dumps({'meshes':meshes,'trees':trees}))

# The master labels nine hero silhouettes against the same autumn scatter records.
# Keep these shapes for stone, water and the original curled ground instances.
import base64
library=Path(bpy.data.filepath).parents[2]/'master/phase1/litter_library_v001.blend'
with bpy.data.libraries.load(str(library),link=False) as (src,dst):
    dst.objects=[name for name in src.objects if name.startswith('LITTER | ')]
forms={}
for obj in dst.objects:
    name=obj.name.split(' | ')[1];mesh=obj.data
    mesh.calc_loop_triangles()
    vertices=[];indices=[];unique={}
    for face in mesh.loop_triangles:
        tri=[]
        for i in reversed(face.vertices):
            x,z,y=mesh.vertices[i].co
            point=tuple(round(v*100000) for v in (x,y,z))
            if point not in unique:
                unique[point]=len(vertices);vertices.append(point)
            tri.append(unique[point])
        if len(set(tri))==3:indices.extend(tri)
    forms[name]=[base64.b64encode(np.asarray(vertices,dtype='<i2').tobytes()).decode(),
                 base64.b64encode(np.asarray(indices,dtype='<u2').tobytes()).decode()]
(out/'litter-forms.json').write_text(json.dumps(forms))
