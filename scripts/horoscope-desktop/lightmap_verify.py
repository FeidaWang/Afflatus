"""Audit normalized UV1 and vertex AO on the decoded delivery meshes."""
from collections import defaultdict
from pathlib import Path
import hashlib
import json
import os
import struct
import sys

import numpy as np
import OpenImageIO as oiio
from lightmap_geometry import Glb, PARTS, ROUTE, SIZE, projected_overlaps, texel_stretch, transform

desktop = Path(sys.argv[1]).resolve()
work = Path(os.environ.get('HOSHIMI_M2_WORK',desktop/'m2-work'))
pages = defaultdict(list)
stats = {'files':{},'AO':{},'samples':256,'denoiser':'Open Image Denoise RT'}
stretches, areas = [], []
for part in PARTS:
    glb = Glb(work/'decoded'/(part+'.glb'))
    by_family = defaultdict(list)
    for node in glb.doc['nodes']:
        if 'mesh' not in node:
            continue
        matrix = transform(node)
        for prim in glb.doc['meshes'][node['mesh']]['primitives']:
            mat = glb.doc['materials'][prim['material']]
            at = prim['attributes']
            page = mat.get('extras',{}).get('m2Atlas')
            if page is None:
                assert '_M2AO' in at, mat['name']
                by_family[mat['name']].append(glb.array(at['_M2AO']).ravel())
                continue
            assert 'TEXCOORD_0' in at and 'TEXCOORD_1' in at
            if mat['name'].startswith('M1_moss'):
                assert 'COLOR_0' in at
            uv = glb.array(at['TEXCOORD_1'])
            assert glb.doc['accessors'][at['TEXCOORD_1']]['normalized'] and uv.dtype==np.uint16
            faces = glb.array(prim['indices']).reshape(-1,3)
            coord = uv[faces]
            pages[page].append(coord)
            pos = glb.array(at['POSITION']).astype('d') @ matrix[:3,:3].T + matrix[:3,3]
            tri = pos[faces]
            near = np.linalg.norm(tri.mean(1)[:,None,(0,2)]-ROUTE,axis=2).min(1)<5
            if near.any():
                t = tri[near]
                metric = texel_stretch(t,coord[near].astype('d')*(SIZE/65535))
                assert np.isfinite(metric).all() and metric.min()>=64, (part,mat['name'],metric.min())
                stretches.append(metric)
                areas.append(np.linalg.norm(np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]),axis=1)/2)
    for family,items in by_family.items():
        v = np.concatenate(items)
        assert v.min()<v.max(),(part,family)
        stats['AO'][part+'/'+family] = [int(v.min()),int(np.median(v)),int(v.max())]
    f = work/'packed'/(part+'_desktop.glb')
    if '--live' in sys.argv:
        root = Path('public/horoscope-scene')
        f = root/'m5'/(part+'.glb') if part in ('garden','cedar') else root/f.name
    stats['files'][str(f.relative_to(root)) if '--live' in sys.argv else f.name] = {'bytes':f.stat().st_size,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()}

for page,rows in sorted(pages.items()):
    tri = np.concatenate(rows).astype('d')
    # Partition the search spatially. Triangles spanning several bins are tested
    # in every bin they touch. SAT uses integer UV coordinates, including for shared edges.
    bins = defaultdict(list)
    lo,hi = (tri.min(1)//4096).astype(int),(tri.max(1)//4096).astype(int)
    for i,((x0,y0),(x1,y1)) in enumerate(zip(lo,hi)):
        for x in range(x0,x1+1):
            for y in range(y0,y1+1):
                bins[x,y].append(i)
    for cell,ids in bins.items():
        assert not projected_overlaps(tri[ids]), (page,cell)
    print('Disjoint UVs',page,len(tri),flush=True)

density = np.concatenate(stretches)
stats.update(nearFaces=len(density),nearAreaM2=float(np.concatenate(areas).sum()),
             minimumNearTexelsPerMetre=float(density.min()),medianNearTexelsPerMetre=float(np.median(density)),
             overlappingFacePairs=0,atlasPages=len(pages))
if '--geometry-only' not in sys.argv:
    lightmaps = work/'lightmaps'
    recipe = json.loads((lightmaps/'lighting.json').read_text())
    assert len(recipe['pages'])==len(pages)
    residual = np.zeros((4,2))
    for page,record in enumerate(recipe['pages']):
        for i in range(4):
            exr = work/f'{page}-lamp{i+1}-denoised.exr'
            rgb = oiio.ImageBuf(str(exr)).get_pixels(oiio.FLOAT)
            assert rgb.shape==(SIZE,SIZE,3),exr
            approximate = rgb[:,:,:1]*np.asarray(recipe['eavesColor'],dtype='f')
            residual[i] += [np.abs(approximate-rgb).sum(dtype='d'),rgb.sum(dtype='d')]
        for layer,d in record.items():
            f = lightmaps/f'{page}-{layer}.ktx2'
            b = f.read_bytes()
            assert len(b)==d['bytes'] and struct.unpack_from('<II',b,20)==(SIZE,SIZE)
            assert struct.unpack_from('<I',b,40)[0]==3
    stats['eavesChromaRelativeL1'] = (residual[:,0]/residual[:,1]).tolist()
    stats['lightmapBytes'] = sum(f.stat().st_size for f in lightmaps.iterdir() if f.is_file())
    stats['desktopGlbBytes'] = sum(d['bytes'] for d in stats['files'].values())
    assert stats['lightmapBytes']<=8_000_000
    assert stats['desktopGlbBytes']+stats['lightmapBytes']<=25_000_000
    (work/'lighting-audit.json').write_text(json.dumps(stats,indent=2)+'\n')
if '--geometry-only' in sys.argv:
    stats.pop('samples')
    stats.pop('denoiser')
    (work/'geometry-audit.json').write_text(json.dumps(stats,indent=2)+'\n')
print('Near-area m² and minimum texels/m:',stats['nearAreaM2'],stats['minimumNearTexelsPerMetre'])
