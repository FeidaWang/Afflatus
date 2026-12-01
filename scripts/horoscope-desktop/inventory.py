"""Audit the finished GLB buffers, including each KTX2 header and mip payload."""
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

folder, report = map(Path,sys.argv[1:])
families={}
assets=[]
for part in ('garden','hall','lantern','cedar'):
    name=part+'_desktop.glb'
    data=(folder/name).read_bytes()
    assert struct.unpack_from('<4sII',data)==(b'glTF',2,len(data))
    n=struct.unpack_from('<I',data,12)[0]
    doc=json.loads(data[20:20+n])
    assert {'EXT_meshopt_compression','KHR_texture_basisu'}<=set(doc['extensionsRequired'])
    assert all('uri' not in buf for buf in doc['buffers'])
    binary=memoryview(data)[28+n:]
    triangle_count=0
    for mesh in doc['meshes']:
        for prim in mesh['primitives']:
            idx=doc['accessors'][prim['indices']]
            assert 'EXT_meshopt_compression' in doc['bufferViews'][idx['bufferView']]['extensions']
            triangle_count+=idx['count']//3
    assets.append((name,len(data),triangle_count,hashlib.sha256(data).hexdigest()))
    for image in doc['images']:
        v=doc['bufferViews'][image['bufferView']]
        ktx=binary[v['byteOffset']:v['byteOffset']+v['byteLength']]
        assert ktx[:12]==b'\xabKTX 20\xbb\r\n\x1a\n'
        w,h=struct.unpack_from('<II',ktx,20)
        levels,scheme,dfd=struct.unpack_from('<III',ktx,40)
        family,role=image['name'].rsplit('-',1)
        hero=family in ('moss','granite','lacquer','bark','timber','endgrain','roof','paper')
        assert w==h==(2048 if hero else 1024) and levels==1+int(math.log2(w))
        assert (ktx[dfd+12],scheme)==((166,2) if role=='normal' else (163,1))
        assert ktx[dfd+14]==(2 if role=='color' else 1)
        for mip in range(levels):
            offset,length,_=struct.unpack_from('<QQQ',ktx,80+mip*24)
            assert length and offset+length<=len(ktx)
        row=families.setdefault(family,{'w':w,'levels':levels,'files':set()})
        entry=(len(ktx),hashlib.sha256(ktx).hexdigest())
        assert row.get(role,entry)==entry
        row[role]=entry
        row['files'].add(part)
total=sum(row[1] for row in assets)
assert total<=25_000_000
lines=['# M1 桌面资源清单','','从最终 GLB 的二进制缓冲区读取。体积单位为字节。','','| 文件 | 字节 | 网格三角面（实例化前） | SHA-256 |','|---|---:|---:|---|']
for name,size,tri,digest in assets:
    lines.append(f'| {name} | {size:,} | {tri:,} | `{digest}` |')
lines+=['',f'四个文件共 **{total:,} 字节**。贴图均内嵌。','','| 材质 | 分辨率 | mip 层数 | 颜色 ETC1S | 法线 UASTC | 高度／粗糙度 ETC1S | 所在 GLB |','|---|---:|---:|---:|---:|---:|---|']
for f,r in sorted(families.items()):
    lines.append(f"| {f} | {r['w']}×{r['w']} | {r['levels']} | {r['color'][0]:,} | {r['normal'][0]:,} | {r['hrm'][0]:,} | {', '.join(sorted(r['files']))} |")
lines+=['','数据图的 G 通道为粗糙度，表面高度放在 R 通道。五种枝叶材质使用实拍图集的法线、粗糙度与透明蒙版，R 通道留空。颜色图使用 sRGB，法线与数据图使用线性传递。所有 mip 链均至 1×1。']
report.write_text('\n'.join(lines)+'\n')
print(f'{len(assets)} GLBs, {len(families)*3} unique KTX2 textures, {total:,} bytes')
