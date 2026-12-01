"""Derive camera-scale meshes from the autumn master, one object at a time."""
import json
import math
from pathlib import Path
import sys

import bpy
import bmesh
import numpy as np
import OpenImageIO as oiio
from mathutils import Matrix

work = Path(sys.argv[-1])
master = Path(bpy.data.filepath).resolve()
astra = master.parents[2]
scene = bpy.context.scene
scene.render.use_simplify = True
scene.render.simplify_subdivision = scene.render.simplify_subdivision_render = 1
ns = {}
exec(bpy.data.texts['Shakkei_seasons.py'].as_string(),ns)
ns['set_shakkei_season']('autumn')
assert scene['shakkei_season']=='autumn'
sources = [o for o in scene.objects if o.type=='MESH' and not o.hide_render]
worlds = {o.name:o.matrix_world.copy() for o in sources}
fields = astra/'master/phase1_shakkei/pilot_mounds'
mounds = {False:np.load(fields/'pilot_mound_height.npy'),True:np.load(fields/'pilot_mound_height_exterior.npy')}
materials = {}
def material(name):
    if name not in materials:
        mat=bpy.data.materials.new('M1_'+name)
        materials[name]=mat
    return materials[name]

def surface(mat):
    n=(mat.name if mat else '').lower()
    if 'moss001 cushions' in n or 'forest floor' in n:return 'moss'
    if 'maple autumn' in n:return 'maple'
    if 'cedar autumn' in n:return 'cedar'
    if 'pine autumn' in n:return 'pine'
    if 'sakura autumn' in n:return 'sakura'
    if 'leafset' in n:return 'shrub'
    if 'root' in n or 'branchlet' in n or 'continuous branch' in n:return 'bark'
    if 'chochin_paper' in n:return 'paper'
    if n=='hd_08_lacquer':return 'rim'
    if n=='hd_08_vermilion':return 'thread'
    if 'inner_lit' in n:return 'window'
    if any(s in n for s in ('roof','hiwada')):return 'roof'
    if any(s in n for s in ('stone','granite','earth','suhama','ash','lichen')):return 'granite'
    if 'torii_black' in n or 'yakisugi' in n or 'charcoal' in n:return 'charcoal'
    if 'lacquer' in n or 'vermilion' in n:return 'lacquer'
    if 'washi' in n or 'paper' in n:return 'pale'
    if 'bronze' in n or 'iron' in n or 'shadow' in n:return 'iron'
    if 'rope' in n or 'hemp' in n:return 'hemp'
    return 'timber'

def selection(o):
    n=o.name
    if n.startswith('Borrowed') or 'pilot_replaces' in o:return None
    if n=='hd_01_ground' or n=='Shakkei | exterior ground and southern ridge':return 'garden',50000
    if n.startswith('hd_01_tobiishi_'):return 'garden',750
    if n.startswith('hd_02_shore_'):return 'garden',320
    if n.startswith(('hd_01_nobedan','hd_01_sanzon','hd_02_hashi','hd_02_toro_LOD0')):return 'garden',3500
    if n.startswith('hd_03_honden'):return 'hall',30000
    if n in ('hd_03_jimusho_inner_lit','hd_03_shelf_board'):return 'hall',600
    if n.endswith('CLOSURE_detail') or n.endswith('P1_stone_detail'):
        part='hall' if n.startswith('hd_03_') else 'garden'
        return part,10500 if 'jimusho_body' in n or 'torii_LOD0' in n else 1600
    if n.endswith('_SHRUBS_leaves'):return 'garden',650
    tree=any(s in n for s in ('sugi_','kuromatsu_','goyomatsu','sakura_','momiji'))
    if tree and n.startswith(('hd_01_','hd_03_')):
        if n.endswith('_P1_foliage'):return 'garden',12000 if 'momiji' in n else 6000
        if n.endswith('_P1_branchlets') and 'hd_03_momiji' in n:return 'garden',1400
        if n.endswith('_P1_root_flare'):return 'garden',1150
        if n.endswith('_LOD0'):return 'garden',3800
    return None

def read(rows,field,width,dtype=np.float32):
    a=np.empty(len(rows)*width,dtype)
    rows.foreach_get(field,a)
    return a.reshape((-1,width))

def ground_height(x,y,exterior):
    grid=mounds[exterior]
    u,v=((x+26)/52,(y+32)/48) if exterior else ((x+9)/18,(y+28)/28)
    ix=np.clip(u*(grid.shape[1]-1),0,grid.shape[1]-1)
    iy=np.clip(v*(grid.shape[0]-1),0,grid.shape[0]-1)
    l,b=ix.astype(int),iy.astype(int)
    r,t=np.minimum(l+1,grid.shape[1]-1),np.minimum(b+1,grid.shape[0]-1)
    return ((1-ix+l)*((1-iy+b)*grid[b,l]+(iy-b)*grid[t,l])
            +(ix-l)*((1-iy+b)*grid[b,r]+(iy-b)*grid[t,r]))

def uv_surface(mesh, matrix, families):
    points=read(mesh.vertices,'co',3)
    indices=read(mesh.loops,'vertex_index',1,np.int32).ravel()
    pos=points@np.asarray(matrix.to_3x3()).T+np.asarray(matrix.translation)
    uv0=mesh.uv_layers.get('UVMap') or mesh.uv_layers.active
    if not uv0:uv0=mesh.uv_layers.new(name='UVMap')
    uv=read(uv0.data,'uv',2)
    original=uv.copy()
    physical=next((mesh.uv_layers.get(k) for k in ('ClosurePhysical','MasterGrain') if mesh.uv_layers.get(k)),None)
    if physical:
        uv=read(physical.data,'uv',2)
    # Meshes authored for procedural box/branch-space shading have no tile coordinates.
    loop_mats=np.repeat(read(mesh.polygons,'material_index',1,np.int32).ravel(),
                        read(mesh.polygons,'loop_total',1,np.int32).ravel())
    normals=np.repeat(read(mesh.polygons,'normal',3),read(mesh.polygons,'loop_total',1,np.int32).ravel(),axis=0)
    for i,f in enumerate(families):
        mask=loop_mats==i
        if not mask.any():continue
        xyz=pos[indices[mask]]
        if f=='moss':
            uv[mask]=xyz[:,:2]/1.6
        elif f in ('granite','foundation','bark','cedar-trunk'):
            axes=np.abs(normals[mask]).argmax(axis=1)
            u=np.where(axes==0,xyz[:,1],xyz[:,0])
            v=np.where(axes==2,xyz[:,1],xyz[:,2])
            uv[mask]=np.column_stack((u,v))*(1.4 if f=='granite' else 1.0)
        elif f=='endgrain':
            uv[mask]=read(mesh.uv_layers['MasterEndGrain'].data,'uv',2)[mask]*2+.5
        elif f in ('maple','cedar','pine','sakura','shrub','paper','window'):
            uv[mask]=original[mask]
    uv0.data.foreach_set('uv',np.ascontiguousarray(uv,np.float32).ravel())
    for layer in list(mesh.uv_layers):
        if layer.name!=uv0.name and layer.name not in ('WinterBake','AOMap'):
            mesh.uv_layers.remove(layer)
    mesh.uv_layers.active=uv0
    uv0.active_render=True

def derive(src, group, limit, matrix):
    # Evaluate copies in the small export scene. Full master evaluation exceeds 48 GB.
    obj=src.copy()
    obj.parent=None
    obj.animation_data_clear()
    group.collection.objects.link(obj)
    obj.matrix_world=matrix
    obj.hide_viewport=obj.hide_render=False
    obj.hide_set(False)
    terrain=src.name in ('hd_01_ground','Shakkei | exterior ground and southern ridge')
    for m in list(obj.modifiers):
        if m.type=='SUBSURF':
            m.use_adaptive_subdivision=False
            m.levels=1 if terrain or 'CLOSURE_detail' in src.name else 0
            m.render_levels=m.levels
        elif m.type not in ('BEVEL','DISPLACE','SOLIDIFY','WEIGHTED_NORMAL'):
            obj.modifiers.remove(m)
    def evaluate():
        graph=bpy.context.evaluated_depsgraph_get()
        return bpy.data.meshes.new_from_object(obj.evaluated_get(graph),preserve_all_data_layers=True,depsgraph=graph)
    mesh=evaluate()
    obj.modifiers.clear()
    obj.data=mesh
    if terrain:
        if src.name.startswith('Shakkei'):
            # The mother dices this broad mesh at render time. Add control points
            # only on the close entrance verge before sampling its measured relief.
            bm=bmesh.new()
            bm.from_mesh(mesh)
            for _ in range(3):
                edges=[]
                for edge in bm.edges:
                    centre=(edge.verts[0].co+edge.verts[1].co)*.5
                    if abs(centre.x)<9 and -1<centre.y<11 and edge.calc_length()>.17:
                        edges.append(edge)
                if not edges:break
                bmesh.ops.subdivide_edges(bm,edges=edges,cuts=1,use_grid_fill=True)
            bm.to_mesh(mesh)
            bm.free()
        coords=read(mesh.vertices,'co',3)
        coords[:,2]+=ground_height(coords[:,0],coords[:,1],src.name.startswith('Shakkei'))
        mesh.vertices.foreach_set('co',coords.ravel())
        mesh.update()
    triangles=sum(len(p.vertices)-2 for p in mesh.polygons)
    if src.name.endswith('_P1_foliage'):
        # Native leaves are curved 2 x 3 grids. Simplify each whole leaf to its
        # four measured corners, retaining the UV island and a distributed canopy.
        old=mesh
        xyz=read(old.vertices,'co',3)
        uv=read(old.uv_layers.active.data,'uv',2)
        per_vertex=np.zeros((len(xyz),2),dtype=np.float32)
        per_vertex[read(old.loops,'vertex_index',1,np.int32).ravel()]=uv
        cards=len(xyz)//12
        assert cards*12==len(xyz) and cards*6==len(old.polygons),src.name
        chosen=np.linspace(0,cards-1,min(cards,max(1,limit//2)),dtype=int)
        corners=12*chosen[:,None]+np.array([0,2,11,9])
        mesh=bpy.data.meshes.new(src.name+' cards')
        mesh.from_pydata(xyz[corners.ravel()].tolist(),[],np.arange(corners.size).reshape(-1,4).tolist())
        mesh.materials.append(old.materials[0])
        mesh.uv_layers.new(name='UVMap').data.foreach_set('uv',per_vertex[corners.ravel()].ravel())
        mesh.update()
        obj.data=mesh
        bpy.data.meshes.remove(old)
    elif triangles>limit:
        mod=obj.modifiers.new('Desktop silhouette','DECIMATE')
        mod.ratio=limit/triangles
        mod.use_collapse_triangulate=True
        reduced=evaluate()
        obj.modifiers.clear()
        obj.data=reduced
        bpy.data.meshes.remove(mesh)
        mesh=reduced
    families=[surface(m) for m in mesh.materials]
    if group.name=='garden':
        families=['trim' if f=='timber' else f for f in families]
    if group.name=='hall':
        families=['foundation' if f=='granite' else f for f in families]
    if group.name=='cedar':
        families=['cedar-trunk' if f=='bark' else f for f in families]
    cap = mesh.attributes.get('P1EndGrain')
    cap_uv = mesh.uv_layers.get('MasterEndGrain')
    if cap and cap_uv:
        weights=read(cap.data,'value',1).ravel()
        cap_index=len(families)
        families.append('endgrain')
        mesh.materials.append(material('endgrain'))
        for face in mesh.polygons:
            if weights[face.loop_start]>.5:
                face.material_index=cap_index
    uv_surface(mesh,matrix,families)
    for i,f in enumerate(families):
        mesh.materials[i]=material(f)
    # Bake broad autumn colour into the ground vertices; retain fine fibres in
    # the repeating 2K tile. Average the world field over a small physical patch.
    macro=None
    if terrain:
        exterior=src.name.startswith('Shakkei')
        path=work/('exterior-macro.exr' if exterior else 'garden-macro.exr')
        field=oiio.ImageBuf(str(path)).get_pixels(oiio.FLOAT)
        coords=read(mesh.vertices,'co',3)
        x,y=coords[:,0],coords[:,1]
        u,v=((x+26)/52,(y+32)/48) if exterior else ((x+9)/18,(y+28)/28)
        ix=np.clip(np.int32(u*field.shape[1]),0,field.shape[1]-1)
        iy=np.clip(np.int32((1-v)*field.shape[0]),0,field.shape[0]-1)
        samples=[field[np.clip(iy+dy,0,field.shape[0]-1),np.clip(ix+dx,0,field.shape[1]-1),:3]
                 for dx in (-2,0,2) for dy in (-2,0,2)]
        native=np.mean(samples,axis=0)
        native[native.max(axis=1)<.002]=[.048,.09,.018]
        macro=np.clip(native/[.105,.125,.050],.12,1)
    # Remove unused authoring attributes and the source's export metadata.
    for attr in list(mesh.color_attributes):mesh.color_attributes.remove(attr)
    if macro is not None:
        color=mesh.color_attributes.new(name='Autumn moss',type='BYTE_COLOR',domain='POINT')
        rgba=np.column_stack([macro,np.ones(len(macro))])
        color.data.foreach_set('color',np.ascontiguousarray(rgba,np.float32).ravel())
        mesh.color_attributes.active_color=color
    for key in list(obj.keys()):del obj[key]
    obj.name='desktop_'+src.name
    print('DERIVED',group.name,src.name,len(mesh.polygons),flush=True)
    return obj

def export(group):
    bpy.ops.export_scene.gltf(filepath=str(work/(group.name+'.raw.glb')),export_format='GLB',
        use_active_scene=True,export_cameras=False,export_lights=False,export_animations=False,
        export_morph=False,export_skins=False,export_materials='EXPORT',export_yup=True)

forest=[]
woodland={}
for obj in scene.objects:
    collection=obj.instance_collection
    if collection and 'sugi_' in collection.get('shakkei_prototype','') and not obj.hide_render:
        x,y,z=obj.matrix_world.translation
        forest.append([x,z,-y,obj.rotation_euler.z,*[obj.scale[i] for i in (0,2,1)]])
    elif collection and collection.get('shakkei_prototype','').endswith('_LOD0') and not obj.hide_render:
        owner=collection['shakkei_prototype']
        if any(k in owner for k in ('sakura','goyomatsu','kuromatsu','momiji')):
            near='kuromatsu' in owner and math.hypot(obj.location.x-.25,obj.location.y-7.5)<8
            woodland.setdefault((owner,near),[]).append(obj.matrix_world.copy())
(work/'forest.json').write_text(json.dumps(forest))
for name in ('garden','hall','cedar','lantern'):
    group=bpy.data.scenes.new(name)
    bpy.context.window.scene=group
    if name=='lantern':
        with bpy.data.libraries.load(str(astra/'pack08/hd_08_props.blend')) as (_, data):
            data.objects=['hd_08_chochin']
        derive(data.objects[0],group,10000,Matrix.Identity(4))
    elif name=='cedar':
        tree='hd_01_sugi_A_LOD0'
        pivot=Matrix.Translation(-worlds[tree].translation)
        for suffix,budget in [('',900),('_P1_root_flare',1050),('_P1_foliage',2600)]:
            src=scene.objects[tree+suffix]
            derive(src,group,budget,pivot@worlds[src.name])
    else:
        for src in sources:
            choice=selection(src)
            if choice and choice[0]==name:
                derive(src,group,choice[1],worlds[src.name])
        if name=='garden':
            for (owner,near), placements in woodland.items():
                pivot=Matrix.Translation(-worlds[owner].translation)
                budgets=[('',480),('_P1_root_flare',680),('_P1_foliage',1200)]
                if near:
                    budgets=[('',1400),('_P1_root_flare',1600),('_P1_foliage',9500),
                             ('_P1_branchlets',4000),('_P1_needle_fascicles',1600)]
                for suffix,target in budgets:
                    src=scene.objects[owner+suffix]
                    local=pivot@worlds[src.name]
                    prototype=derive(src,group,target,local)
                    for i,placement in enumerate(placements):
                        obj=prototype if i==0 else bpy.data.objects.new(owner+suffix,prototype.data)
                        if i:group.collection.objects.link(obj)
                        obj.matrix_world=placement@local
    export(group)
    # Release derived geometry before the next pack.
    for obj in list(group.objects):
        mesh=obj.data
        bpy.data.objects.remove(obj,do_unlink=True)
        if mesh.users==0:bpy.data.meshes.remove(mesh)
