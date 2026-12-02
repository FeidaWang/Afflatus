"""Keep M2 Draco geometry and atlas UVs byte-for-byte; replace only the leaf textures."""
import json
from pathlib import Path
import struct
import sys
import numpy as np

root, work = map(Path,sys.argv[1:3])
out=root/'m5'
out.mkdir(exist_ok=True)
families={'maple','sakura','pine','shrub','cedar'}
for part in ('garden','cedar'):
    src=(Path(__file__).parent/'m2-source'/(part+'_desktop.glb')).read_bytes()
    length=struct.unpack_from('<I',src,12)[0]
    doc=json.loads(src[20:20+length])
    binary=src[28+length:]
    replace={}
    for image in doc['images']:
        stem=image['name'];family,kind=stem.rsplit('-',1)
        idx=image['bufferView']
        if family=='cedar':
            buf=doc['bufferViews'][idx]; start=buf.get('byteOffset',0)
            data=(work/'cedar.ktx2').read_bytes() if kind=='color' else binary[start:start+buf['byteLength']]
            path=out/(stem+'.ktx2')
            if part=='cedar':assert path.read_bytes()==data
            else:path.write_bytes(data)
            del image['bufferView']
            image['uri']=path.name
            replace[idx]=None
        elif family in families and kind=='color':
            replace[idx]=(work/(family+'.ktx2')).read_bytes()
    for mat in doc['materials']:
        family=mat['name'].removeprefix('M1_')
        if family in families:
            mat.setdefault('extras',{})['coverageTail']=json.loads((work/(family+'-tail.json')).read_text())
    views=doc['bufferViews']
    doc['bufferViews']=[]
    new=bytearray()
    def add_view(data):
        new.extend(bytes(-len(new)%4))
        idx=len(doc['bufferViews'])
        doc['bufferViews'].append({'buffer':0,'byteOffset':len(new),'byteLength':len(data)})
        new.extend(data)
        return idx
    remap={}
    for i,v in enumerate(views):
        pos=v.get('byteOffset',0)
        data=replace.get(i,binary[pos:pos+v['byteLength']])
        if data is None:continue
        remap[i]=add_view(data)
        doc['bufferViews'][-1].update({k:v[k] for k in ('byteStride','target') if k in v})
    def relocate(obj):
        if isinstance(obj,dict):
            for k,v in obj.items():
                if k=='bufferView':obj[k]=remap[v]
                else:relocate(v)
        elif isinstance(obj,list):
            for v in obj:relocate(v)
    relocate(doc)
    if part=='cedar':
        native=json.loads((work/'cedar-b.json').read_text())
        scene=doc['scenes'][0]
        scene['extras']['forestForms']=[native['trees'][f'{x:.3f},{z:.3f}'] for x,_,z,*_ in scene['extras']['forest']]
        def accessor(arr,component,kind,normalized=False,limits=False):
            a={'bufferView':add_view(arr.tobytes()),'componentType':component,'count':len(arr),'type':kind}
            if normalized:a['normalized']=True
            if limits:a.update(min=arr.min(0).tolist(),max=arr.max(0).tolist())
            idx=len(doc['accessors']);doc['accessors'].append(a)
            return idx
        for mesh in native['meshes']:
            pos=np.asarray(mesh['vs'],dtype='<f4')
            faces=np.asarray(mesh['faces'],dtype='<u2')
            edges=np.cross(pos[faces[:,1]]-pos[faces[:,0]],pos[faces[:,2]]-pos[faces[:,0]])
            norms=np.zeros_like(pos)
            for i in range(3):np.add.at(norms,faces[:,i],edges)
            norms/=np.maximum(np.linalg.norm(norms,axis=1,keepdims=True),1e-9)
            attrs={'POSITION':accessor(pos,5126,'VEC3',limits=True),
                'NORMAL':accessor(norms.astype('<f4'),5126,'VEC3'),
                'TEXCOORD_0':accessor(np.asarray(mesh['uv'],dtype='<f4'),5126,'VEC2'),
                '_M2AO':accessor(np.rint(np.array(mesh['ao'])*255).astype('u1'),5121,'SCALAR',True)}
            prim={'attributes':attrs,'indices':accessor(faces.ravel(),5123,'SCALAR'),
                'material':next(i for i,m in enumerate(doc['materials']) if m['name']==mesh['mat'])}
            # Vertex normals are in the unchanged prototype coordinate system.
            scene['nodes'].append(len(doc['nodes']))
            doc['nodes'].append({'name':'M5_'+mesh['name'],'mesh':len(doc['meshes']),'extras':{'cedarForm':'B'}})
            doc['meshes'].append({'name':mesh['name'],'primitives':[prim]})
    doc['buffers'][0]['byteLength']=len(new)
    new.extend(bytes(-len(new)%4))
    header=json.dumps(doc,separators=(',',':')).encode()
    header+=b' '*(-len(header)%4)
    (out/(part+'.glb')).write_bytes(struct.pack('<4sII',b'glTF',2,28+len(header)+len(new))+struct.pack('<I4s',len(header),b'JSON')+
        header+struct.pack('<I4s',len(new),b'BIN\0')+new)
for name in ('litter.ktx2','litter-detail.ktx2'):
    (out/name).write_bytes((work/name).read_bytes())
