"""Include the reference rail, brackets and path posts in desktop vertex AO."""
import bpy
import numpy as np


def add_shutter_lining(scene, rig):
    # At the fixed camera the 4 mm joints in the simplified office reveal a tree
    # 12 m behind the wall. Recess a dark sight stop behind the existing cladding.
    # Only camera rays see it, so the sub-texel repair preserves the measured GI.
    x0,x1,y0,y1 = -7.14,-4.06,.16,2.82
    left,right,sill,head = -6.25,-4.95,1.05,2.15
    rectangles = [(x0,left,y0,y1),(right,x1,y0,y1),(left,right,y0,sill),(left,right,head,y1)]
    vertices,faces = [],[]
    for a,b,c,d in rectangles:
        i = len(vertices)
        vertices.extend([(a,-25.247,c),(a,-25.247,d),(b,-25.247,d),(b,-25.247,c)])
        faces.append([i,i+1,i+2,i+3])
    mesh = bpy.data.meshes.new('Office joint lining')
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    mat = bpy.data.materials.new('Recessed timber')
    mat.diffuse_color = (.014,.008,.004,1)
    mesh.materials.append(mat)
    obj = bpy.data.objects.new('M2 | office joint lining',mesh)
    rig.objects.link(obj)
    obj.visible_diffuse = obj.visible_glossy = obj.visible_transmission = obj.visible_shadow = False
    return obj


def append_fittings(glb, scene):
    rig = bpy.data.collections[scene['m0_rig']]
    parts = sorted((o for o in rig.objects if o.name.startswith('hd_08_chochin_rail')
                    or o.name.endswith((' | bracket',' | post'))),key=lambda o:o.name)
    assert len(parts)==18
    parts.append(scene.objects['M2 | office joint lining'])
    xyz, normals, surface_colors = [], [], []
    swatches = {}
    for obj in parts:
        mesh = obj.data
        mesh.calc_loop_triangles()
        normal_matrix = obj.matrix_world.to_3x3().inverted().transposed()
        uv = mesh.uv_layers.active
        for tri in mesh.loop_triangles:
            material = mesh.materials[tri.material_index]
            if uv and material.name not in swatches:
                shader = next(n for n in material.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
                image = shader.inputs['Base Color'].links[0].from_node.image
                pixels = np.empty(len(image.pixels),dtype='f')
                image.pixels.foreach_get(pixels)
                swatches[material.name] = pixels.reshape(image.size[1],image.size[0],4)
            for i in tri.loops:
                if uv:
                    pixels = swatches[material.name]
                    u,v = uv.data[i].uv
                    surface_colors.append(pixels[int(v*pixels.shape[0])%pixels.shape[0],
                                                 int(u*pixels.shape[1])%pixels.shape[1]])
                else:
                    surface_colors.append(tuple(material.diffuse_color))
                xyz.append(tuple(obj.matrix_world @ mesh.vertices[mesh.loops[i].vertex_index].co))
                normals.append(tuple((normal_matrix @ mesh.corner_normals[i].vector).normalized()))

    mesh = bpy.data.meshes.new('Fixture AO samples')
    faces = np.arange(len(xyz),dtype='i').reshape(-1,3)
    mesh.from_pydata(xyz,[],faces.tolist())
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth = True
    mesh.normals_split_custom_set_from_vertices(normals)
    ao = mesh.color_attributes.new(name='Visibility',type='FLOAT_COLOR',domain='POINT')
    mesh.color_attributes.active_color = ao
    mesh.materials.append(bpy.data.materials.new('Fixture sampling surface'))
    probe = bpy.data.objects.new('Fixture AO samples',mesh)
    scene.collection.objects.link(probe)
    probe.visible_shadow = probe.visible_diffuse = False
    bpy.ops.object.select_all(action='DESELECT')
    probe.select_set(True)
    bpy.context.view_layer.objects.active = probe
    bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
    colors = np.empty(len(xyz)*4,dtype='f')
    ao.data.foreach_get('color',colors)
    vis = np.rint(colors.reshape(-1,4)[:,:1].clip(0,1)*255).astype('u1')
    xyz = np.asarray(xyz)
    normals = np.asarray(normals)
    web = lambda a: (a[:,(0,2,1)]*[1,1,-1]).astype('<f4')
    attrs = {k:glb.add(v) for k,v in [('POSITION',web(xyz)),('NORMAL',web(normals))]}
    attrs['COLOR_0'] = glb.add(np.rint(np.clip(surface_colors,0,1)*255).astype('u1'),normalized=True)
    attrs['_M2AO'] = glb.add(vis,normalized=True)
    mat = len(glb.doc['materials'])
    glb.doc['materials'].append(dict(name='M1_fittings'))
    prim = dict(attributes=attrs, indices=glb.add(faces.reshape(-1,1).astype('<u2'),34963),material=mat)
    glb.doc['scenes'][glb.doc['scene']]['nodes'].append(len(glb.doc['nodes']))
    glb.doc['nodes'].append(dict(name='M0 lantern fittings',mesh=len(glb.doc['meshes'])))
    glb.doc['meshes'].append(dict(name='M0 lantern fittings',primitives=[prim]))
    bpy.data.objects.remove(probe,do_unlink=True)
    bpy.data.meshes.remove(mesh)
