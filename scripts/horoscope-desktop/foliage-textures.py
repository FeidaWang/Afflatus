"""Build area-preserving cutout mips, then audit the alpha from the encoded KTX2."""
from pathlib import Path
import json
import base64
import struct
import subprocess
import sys

import numpy as np
import OpenImageIO as oiio

desktop, work = map(Path, sys.argv[1:3])
work.mkdir(parents=True, exist_ok=True)
atlas = desktop.parents[1] / 'quality/hd_leaf_atlas.glb'
source = atlas.read_bytes()
length = struct.unpack_from('<I',source,12)[0]
doc = json.loads(source[20:20+length])
view = doc['bufferViews'][doc['images'][0]['bufferView']]
start = 28 + length + view.get('byteOffset',0)
(work/'litter.webp').write_bytes(source[start:start+view['byteLength']])

def down(image):
    h,w = image.shape[:2]
    # A non-square atlas reaches one texel along its shorter edge first.
    sy,sx = min(2,h),min(2,w)
    return image.reshape(h//sy,sy,w//sx,sx,-1).mean(axis=(1,3))

def dds_header(w,h,levels):
    # DDS_PIXELFORMAT with explicit RGBA8 channel masks.
    return b'DDS '+struct.pack('<31I',124,0x2100F,h,w,w*4,0,levels,*([0]*11),
        32,0x41,0,32,255,65280,16711680,4278190080,0x401008,0,0,0,0)

def read_decoded(path,levels):
    b=path.read_bytes()
    h,w=struct.unpack_from('<II',b,12)
    start=148 if b[84:88]==b'DX10' else 128
    out=[]
    for _ in range(levels):
        size=w*h*4
        rgba=np.frombuffer(b,dtype='u1',count=size,offset=start).reshape(h,w,4)
        out.append(round(float(rgba[:,:,3].mean()/255),6))
        start+=size
        w,h=max(1,w//2),max(1,h//2)
    assert start==len(b)
    return out

report={}
for family in ['maple','sakura','pine','cedar','shrub','litter']:
    # Crop the authored leaf row before filtering so petals never bleed into autumn mips.
    file=work/'litter.webp' if family=='litter' else desktop/'m1-work/maps'/(family+'-color.png')
    rgba=oiio.ImageBuf(str(file)).get_pixels(oiio.FLOAT)
    if family=='litter':
        rgba=rgba[:rgba.shape[0]//2]
        rgba=oiio.ImageBufAlgo.resize(oiio.ImageBuf(rgba.copy()),roi=oiio.ROI(0,1024,0,128,0,1,0,4)).get_pixels(oiio.FLOAT)
    rgb,alpha=rgba[:,:,:3],rgba[:,:,3:4]
    cutoff=.45 if family=='litter' else .38
    # Count subtexel area, not the number of surviving binary texels. This
    # remains representable through the 2x2 and 1x1 tails with alpha-to-coverage.
    t=np.clip((alpha-cutoff+.075)/.15,0,1)
    alpha=t*t*(3-2*t)
    rgb=np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
    p=np.concatenate((rgb*alpha,alpha),axis=2)
    h,w=p.shape[:2]
    mips=[]
    while True:
        a=p[:,:,3:4]
        linear=np.where(a>1e-5,p[:,:,:3]/np.maximum(a,1e-5),rgb)
        srgb=np.where(linear<=.0031308,linear*12.92,1.055*linear**(1/2.4)-.055)
        mips.append(np.rint(np.clip(np.concatenate((srgb,a),axis=2),0,1)*255).astype('u1'))
        if p.shape[:2]==(1,1):break
        rgb=down(linear)
        p=down(p)
    file=work/(family+'.dds')
    file.write_bytes(dds_header(w,h,len(mips))+b''.join(x.tobytes() for x in mips))
    ktx=work/(family+'.ktx2')
    with (work/(family+'.log')).open('w') as log:
        subprocess.run(['basisu','-etc1s','-q','85','-comp_level','2','-max_threads','5','-file',str(file),
            '-output_file',str(ktx)],stdout=log,stderr=subprocess.STDOUT,check=True)
        decoded=work/(family+'-decoded.dds')
        subprocess.run(['basisu','-export_dds','RGBA32',str(ktx),'-output_file',str(decoded)],stdout=log,stderr=subprocess.STDOUT,check=True)
    levels=struct.unpack_from('<I',ktx.read_bytes(),40)[0]
    assert levels==len(mips),(family,levels,len(mips))
    encoded=read_decoded(decoded,levels)
    tail=next(m[:,:,3].copy() for m in mips if m.shape[1]==(64 if family=='litter' else 32))
    (work/(family+'-tail.json')).write_text(json.dumps({'size':[tail.shape[1],tail.shape[0]],
        'data':base64.b64encode(tail.tobytes()).decode()}))
    # The shader crossfades to this lossless area tail by 32 texels. Hardware
    # box-filtered mips of the tail retain the mean without ETC1S endpoint error.
    mean=round(float(tail.mean()/255),6)
    report[family]={'tailCoverage':mean,'size':[w,h],'baseCoverage':round(float(alpha.mean()),6),'encodedCoverage':encoded,'bytes':ktx.stat().st_size}
    print(family,report[family],flush=True)
(work/'coverage.json').write_text(json.dumps(report,indent=2)+'\n')

# Native ovate and lobed leaf scans. The red channel modulates pigment and green holds relief.
tiles=[]
for folder,stem in [('GreenLeaf12','GreenLeaf12_2K_front'),('AutumnLeaf01','AutumnLeaf01_2K')]:
    directory=desktop.parents[1]/'master/textures'/folder
    def read_scan(channel):
        image=oiio.ImageBuf(str(directory/(stem+'_'+channel+'.png')))
        return oiio.ImageBufAlgo.resize(image,roi=oiio.ROI(0,256,0,256,0,1,0,image.spec().nchannels)).get_pixels(oiio.FLOAT)
    c=read_scan('BaseColor')[:,:,:3];h=read_scan('Height')[:,:,0]
    linear=np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
    value=np.clip((linear @ [.2126,.7152,.0722]-.02)/.43,0,1)
    tiles.append(np.stack([value,h,np.zeros_like(h)],axis=2))
png=work/'litter-detail.png'
image=oiio.ImageBuf(np.rint(np.concatenate(tiles)*255).astype(np.uint8))
assert image.write(str(png)),image.geterror()
subprocess.run(['basisu','-etc1s','-linear','-q','100','-mipmap','-file',str(png),'-output_file',
    str(work/'litter-detail.ktx2')],stdout=subprocess.DEVNULL,check=True)
