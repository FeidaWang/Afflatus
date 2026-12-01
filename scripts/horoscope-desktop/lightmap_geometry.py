"""Build lightmap charts on the exact M1 triangles, keeping their original surface attributes."""
import json
import os
import struct
from collections import defaultdict
from pathlib import Path

import numpy as np

SIZE = 2048
BORDER = 5
POSITION_GRID = 1024
ROUTE = np.array([[0,-7.5],[0,-2],[1,3],[2.8,8],[1.6,13],[.4,17],[-2.5,20],[-5.6,24.4]])
PARTS = ('garden', 'hall', 'cedar', 'lantern')
DTYPES = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
TYPES = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}


class Glb:
    """M1's unpacked exporter emits contiguous accessors and one binary buffer."""
    def __init__(self, path):
        data = path.read_bytes()
        n = struct.unpack_from('<I', data, 12)[0]
        self.doc = json.loads(data[20:20+n])
        self.binary = data[28+n:]
        self.new = bytearray()

    def array(self, index):
        acc = self.doc['accessors'][index]
        view = self.doc['bufferViews'][acc['bufferView']]
        cols = next(k for k, v in TYPES.items() if v == acc['type'])
        offset = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
        dtype = np.dtype(DTYPES[acc['componentType']])
        stride = view.get('byteStride', cols*dtype.itemsize)
        return np.ndarray((acc['count'],cols),dtype,buffer=self.binary,offset=offset,strides=(stride,dtype.itemsize))

    def add(self, array, target=34962, normalized=False):
        array = np.ascontiguousarray(array)
        self.new.extend(bytes((-len(self.new)) % 4))
        view = dict(buffer=0, byteOffset=len(self.binary)+len(self.new), byteLength=array.nbytes, target=target)
        self.new.extend(array.tobytes())
        doc = self.doc
        acc = dict(bufferView=len(doc['bufferViews']), count=len(array), type=TYPES[array.shape[1]],
                   componentType=next(k for k,v in DTYPES.items() if np.dtype(v)==array.dtype),
                   min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
        if normalized:
            acc['normalized'] = True
        doc['bufferViews'].append(view)
        doc['accessors'].append(acc)
        return len(doc['accessors'])-1

    def save(self, path):
        binary = self.binary + self.new
        binary += bytes(-len(binary) % 4)
        self.doc['buffers'][0]['byteLength'] = len(binary)
        header = json.dumps(self.doc, separators=(',', ':')).encode()
        header += b' ' * (-len(header) % 4)
        path.write_bytes(struct.pack('<4sIII4s', b'glTF', 2, 28+len(binary)+len(header), len(header), b'JSON')
                         + header + struct.pack('<I4s', len(binary), b'BIN\0') + binary)


def transform(node):
    if 'matrix' in node:
        return np.array(node['matrix']).reshape(4,4).T
    x,y,z,w = node.get('rotation', (0,0,0,1))
    matrix = np.eye(4)
    matrix[:3,:3] = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                               [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                               [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])*node.get('scale',(1,1,1))
    matrix[:3,3] = node.get('translation',(0,0,0))
    return matrix


def is_receiver(part, name):
    if part not in ('garden', 'hall'):
        return False
    props = ('sugi_', 'sakura', 'kuromatsu', 'momiji', 'goyomatsu', 'SHRUBS', 'fallen_branch',
             'shide', 'shimenawa', 'shishi_tube', 'shishi_supply', 'toro_paper', 'koro_embers', 'stardial_face')
    return not any(word in name for word in props)


def projected_overlaps(tris):
    """Strict positive-area overlap. Shared edges and corners do not constitute overlap."""
    low, high = tris.min(axis=1), tris.max(axis=1)
    order = np.argsort(low[:, 0], kind='stable')
    low, high, tris = low[order], high[order], tris[order]
    split = set()
    for i, triangle in enumerate(tris):
        end = np.searchsorted(low[:, 0], high[i, 0]-1e-8)
        if end <= i+1:
            continue
        others = np.nonzero((high[i+1:end, 1] > low[i, 1]+1e-8)
                            & (low[i+1:end, 1] < high[i, 1]-1e-8))[0] + i+1
        if not len(others):
            continue
        b = tris[others]
        a = np.broadcast_to(triangle, b.shape)
        edges = np.concatenate((a-np.roll(a, 1, axis=1), b-np.roll(b, 1, axis=1)), axis=1)
        axes = edges[:, :, ::-1].copy()
        axes[:, :, 0] *= -1
        pa = np.einsum('nvi,nki->nvk', a, axes)
        pb = np.einsum('nvi,nki->nvk', b, axes)
        overlap = np.minimum(pa.max(1), pb.max(1)) - np.maximum(pa.min(1), pb.min(1))
        split.update(order[others[(overlap > 1e-10).all(1)]].tolist())
    return split


def make_charts(pos, faces, exterior):
    triangles = pos[faces]
    centre = triangles.mean(axis=1)
    cross = np.cross(triangles[:,1]-triangles[:,0], triangles[:,2]-triangles[:,0])
    norm = np.linalg.norm(cross, axis=1)
    axis = abs(cross).argmax(axis=1)
    facing = np.take_along_axis(cross, axis[:,None], axis=1)[:,0]
    cosine = abs(facing)/np.maximum(norm, 1e-20)
    # Camera route, in horizontal web metres. Include entrance verges and the office fascia.
    dist = np.linalg.norm(centre[:,None,(0,2)] - ROUTE, axis=2).min(axis=1)
    density = np.select([dist<5, dist<10, dist<23], [68,32,16], default=3)
    # The exterior ridge extends 296 m. Bound the scale of its distant coarse facets.
    if exterior:
        span = np.ptp(triangles, axis=1).max(1)
        density = np.where(span>18, np.minimum(density, 6), density)
    grid = np.floor(centre[:,(0,2)] / np.where(density[:,None]>=32, 8, 24)).astype(int)
    keys = np.column_stack((axis, facing<0, density, grid))
    _, groups = np.unique(keys, axis=0, return_inverse=True)
    parent = list(range(len(faces)))
    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    edges = {}
    _, welded = np.unique(pos.round(6), axis=0, return_inverse=True)
    for i, (v0,v1,v2) in enumerate(welded[faces].tolist()):
        for a,b in ((v0,v1),(v1,v2),(v2,v0)):
            key = (min(a,b),max(a,b),groups[i])
            if key in edges:
                parent[root(i)] = root(edges[key])
            else:
                edges[key] = i
    islands = defaultdict(list)
    for i in range(len(faces)):
        islands[root(i)].append(i)
    for ids in islands.values():
        a = axis[ids[0]]
        plane = np.delete(triangles[ids], a, axis=2)
        split = projected_overlaps(plane) if len(ids)>1 else set()
        subsets = [[i for i in range(len(ids)) if i not in split], *([i] for i in sorted(split))]
        for subset in subsets:
            if not subset:
                continue
            group = np.asarray(ids)[subset]
            # Compensate for projection so even the most foreshortened tangent meets density.
            scale = density[group[0]]/max(.577, cosine[group].min())
            uv = plane[subset] * scale
            # Long rails and roof boards often run diagonally across a projection.
            pts = uv.reshape(-1,2)
            _, axes = np.linalg.eigh(np.cov(pts.T))
            rotated = uv @ axes
            if np.prod(np.ptp(rotated,axis=(0,1))+2*BORDER) < np.prod(np.ptp(uv,axis=(0,1))+2*BORDER):
                uv = rotated
            uv -= uv.min(axis=(0,1))
            box = np.ceil(uv.max(axis=(0,1))).astype(int) + 2*BORDER+1
            yield group, uv, box


def texel_stretch(tri, uv):
    edges = tri[:,1:]-tri[:,0,None]
    width = np.linalg.norm(edges[:,0],axis=1)
    area = np.linalg.norm(np.cross(edges[:,0],edges[:,1]),axis=1)
    along = (edges[:,1]*edges[:,0]).sum(1)/width
    t = uv[:,1:]-uv[:,0,None]
    jac = np.stack((t[:,0]/width[:,None],
                    (t[:,1]-t[:,0]*(along/width)[:,None])/(area/width)[:,None]),axis=1)
    return np.linalg.svd(jac,compute_uv=False)[:,1]


def atlas(desktop):
    raw, out = desktop/'m1-work', Path(os.environ.get('HOSHIMI_M2_WORK',desktop/'m2-work'))
    out.mkdir(exist_ok=True)
    docs = {p:Glb(raw/(p+'.raw.glb')) for p in PARTS}
    charts, jobs = [], []
    for part, glb in docs.items():
        for node in glb.doc['nodes']:
            if not is_receiver(part, node['name']):
                continue
            matrix = transform(node)
            for key in ('translation','scale','rotation','matrix'):
                node.pop(key,None)
            mesh = glb.doc['meshes'][node['mesh']]
            old = mesh['primitives']
            mesh['primitives'] = []
            for prim in old:
                attrs = prim['attributes']
                pos = glb.array(attrs['POSITION']) @ matrix[:3,:3].T + matrix[:3,3]
                # This is also the Draco position grid. Calculate UVs on the final
                # millimetre-scale receiver, including the thinnest bevels.
                pos = np.rint(pos*POSITION_GRID)/POSITION_GRID
                normal = glb.array(attrs['NORMAL']) @ np.linalg.inv(matrix[:3,:3])
                normal /= np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1e-12)
                faces = glb.array(prim['indices']).reshape(-1,3)
                edges = pos[faces[:,1:]] - pos[faces[:,0,None]]
                faces = faces[(np.cross(edges[:,0],edges[:,1])!=0).any(1)]
                if not len(faces):
                    continue
                job = (glb, prim, faces, mesh['primitives'], pos, normal, defaultdict(list))
                jobs.append(job)
                for group, uv, box in make_charts(pos, faces, 'exterior ground' in node['name']):
                    charts.append((box, len(jobs)-1, group, uv))
    # Skyline packing with integral gutters and a deterministic ordering.
    pages = []
    def place(box, uv):
        w,h = box
        if w<h:
            w,h = h,w
            uv = uv[:,:,::-1]
        if w>SIZE:
            raise ValueError(f'Chart too large: {w} x {h}')
        best = None
        for page, skyline in enumerate(pages):
            for x in np.r_[0, np.flatnonzero(np.diff(skyline))+1]:
                if x+w>SIZE:
                    continue
                y = int(skyline[x:x+w].max())
                if y+h<=SIZE and (best is None or y<best[0]):
                    best = (y,page,x)
                    if y==0:
                        break
            if best and best[0]==0:
                break
        if best is None:
            best = (0,len(pages),0)
            pages.append(np.zeros(SIZE, dtype='i4'))
        y,page,x = best
        pages[page][x:x+w] = y+h
        # Draco stores this normalized integer attribute losslessly.
        return page, np.rint((uv+[x+BORDER+.5,y+BORDER+.5]) * (65535/SIZE)).astype('<u2')

    repairs = 0
    minimum = float('inf')
    for box, job, group, uv in sorted(charts, key=lambda c:(-min(c[0]),-max(c[0]))):
        page, packed = place(box,uv)
        _,_,faces,_,pos,_,batches = jobs[job]
        tri = pos[faces[group]]
        near = np.linalg.norm(tri.mean(1)[:,None,(0,2)]-ROUTE,axis=2).min(1)<5
        pixels = packed.astype('d')*(SIZE/65535)
        stretch = texel_stretch(tri,pixels)
        bad = set(np.flatnonzero((near & (stretch<65)) | (stretch<1e-8)).tolist())
        if len(group)>1:
            bad.update(projected_overlaps(packed.astype('d')))
        keep = np.array([i not in bad for i in range(len(group))])
        if keep.any():
            batches[page].append((group[keep],packed[keep]))
            if (near & keep).any():
                minimum = min(minimum,float(stretch[near & keep].min()))
        # Quantization can collapse the UV width of a long, subpixel bevel. Give
        # that triangle a separate padded chart with a rasterizable altitude.
        for i in sorted(bad):
            repairs += 1
            points = tri[i]
            sides = np.roll(points,-1,axis=0)-points
            j = np.linalg.norm(sides,axis=1).argmax()
            a,b,c = np.roll(points,-j,axis=0)
            length = np.linalg.norm(b-a)
            e = (b-a)/length
            along = (c-a)@e
            height = np.linalg.norm(np.cross(e,c-a))
            scale = 72 if near[i] else 12
            local = np.array([[0.,0.],[max(2.,scale*length),0.],
                              [max(2.,scale*length)*along/length,max(2.,height*scale)]])
            local = np.roll(local,j,axis=0)[None]
            limit = np.ceil(np.ptp(local,axis=(0,1))).astype(int)+2*BORDER+1
            dest, corrected = place(limit,local-local.min(axis=(0,1)))
            achieved = texel_stretch(points[None],corrected.astype('d')*(SIZE/65535))[0]
            if near[i]:
                assert achieved >=64, achieved
                minimum = min(minimum,achieved)
            batches[dest].append((group[i:i+1],corrected))
    materials = {}
    for glb,prim,faces,result,pos,normals,by_page in jobs:
        for page, batches in by_page.items():
            indices = faces[np.concatenate([g for g,_ in batches])].ravel()
            uv = np.concatenate([u for _,u in batches]).reshape(-1,2)
            # Keep the original seam splits and split vertices again only at new UV seams.
            key = np.column_stack((indices.astype('u4'), uv.astype('u4')))
            _, keep, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
            attrs = {}
            for semantic, a in prim['attributes'].items():
                if semantic.startswith('TEXCOORD_') and semantic != 'TEXCOORD_0':
                    continue
                source = pos.astype('f') if semantic=='POSITION' else normals.astype('f') if semantic=='NORMAL' else glb.array(a)
                attrs[semantic] = glb.add(source[indices[keep]], normalized=glb.doc['accessors'][a].get('normalized',False))
            attrs['TEXCOORD_1'] = glb.add(uv[keep],normalized=True)
            original = prim['material']
            key = (id(glb), original, page)
            if key not in materials:
                m = dict(glb.doc['materials'][original])
                m['name'] += f'~{page}'
                materials[key] = len(glb.doc['materials'])
                glb.doc['materials'].append(m)
            index = glb.add(inv.reshape(-1,1).astype('<u4'), 34963)
            result.append(dict(attributes=attrs, indices=index, material=materials[key]))
    for part, glb in docs.items():
        glb.save(out/(part+'.uv.glb'))
    stats = dict(size=SIZE, pages=len(pages), charts=len(charts), receiverPrimitives=len(jobs), gutter=BORDER, repairedFaces=repairs, minimumNearTexelsPerMetre=minimum)
    (out/'atlas.json').write_text(json.dumps(stats,indent=2))
    print(stats, flush=True)


if __name__ == '__main__':
    import sys
    atlas(Path(sys.argv[1]).resolve())
