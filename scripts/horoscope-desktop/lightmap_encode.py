"""Denoise linear EXRs, then encode the six independent lighting contributions for WebGL."""
import ctypes as c
import json
import os
from pathlib import Path
import subprocess
import sys
import time

import numpy as np
import OpenImageIO as oiio

desktop = Path(sys.argv[1]).resolve()
work = Path(os.environ.get('HOSHIMI_M2_WORK',desktop/'m2-work'))
out = work/'lightmaps'
out.mkdir(exist_ok=True)
layers = ['sky','fixed','lamp1','lamp2','lamp3','lamp4']
# Bounded RGB log encoding, with a linear toe for small irradiances in the eaves.
GAIN = 120
CHROMA = np.array([1,.49,.18],dtype='f')
lib = c.CDLL('/Applications/Blender.app/Contents/Resources/lib/libOpenImageDenoise.dylib')

def api(name, result, *args):
    f = getattr(lib,'oidn'+name)
    f.restype, f.argtypes = result, args
    return f

ptr, string, size = c.c_void_p, c.c_char_p, c.c_size_t
device = api('NewDevice',ptr,c.c_int)(1)  # CPU
api('SetDeviceInt',None,ptr,string,c.c_int)(device,b'numThreads',5)
api('CommitDevice',None,ptr)(device)
attach = api('SetSharedFilterImage',None,ptr,string,ptr,c.c_int,size,size,size,size,size)
error = api('GetDeviceError',c.c_int,ptr,c.POINTER(string))

def denoise(source):
    h,w,_ = source.shape
    filt = api('NewFilter',ptr,ptr,string)(device,b'RT')
    result = np.empty_like(source)
    for name,data in ((b'color',source),(b'output',result)):
        attach(filt,name,data.ctypes.data,3,w,h,0,0,0)
    api('SetFilterBool',None,ptr,string,c.c_bool)(filt,b'hdr',True)
    api('CommitFilter',None,ptr)(filt)
    api('ExecuteFilter',None,ptr)(filt)
    msg = string()
    if error(device,c.byref(msg)):
        raise RuntimeError(msg.value)
    api('ReleaseFilter',None,ptr)(filt)
    # Bound the network's estimate to the local radiance envelope. Five-pixel
    # chart padding keeps this 3x3 neighbourhood on the receiver at UV seams.
    lo, hi = source.copy(), source.copy()
    for dy,dx in [(0,1),(1,0),(1,1),(1,-1)]:
        for sign in (-1,1):
            other = np.roll(source,(sign*dy,sign*dx),axis=(0,1))
            np.minimum(lo,other,out=lo)
            np.maximum(hi,other,out=hi)
    return result.clip(lo,hi)

def write_image(path, data, kind, fmt=None):
    spec = oiio.ImageSpec(data.shape[1],data.shape[0],data.shape[2],kind)
    if fmt:
        spec.attribute('hoshimi:samples',256)
        spec.attribute('hoshimi:denoiser',fmt)
    # RGBA contains four independent lamp weights, never premultiply them.
    spec.attribute('oiio:UnassociatedAlpha',1)
    stream = oiio.ImageOutput.create(str(path))
    if not stream.open(str(path),spec) or not stream.write_image(np.ascontiguousarray(data)):
        raise RuntimeError(stream.geterror())
    stream.close()

def encode(page, name, source):
    peak = float(source.max())
    scale = float(np.log2(1+GAIN*max(.01,peak)))
    coded = np.rint(np.log2(1+GAIN*source)*255/scale).clip(0,255).astype('u1')
    file = work/f'{page}-{name}.png'
    write_image(file,coded,oiio.UINT8)
    dst = out/f'{page}-{name}.ktx2'
    endpoints, selectors = ('512','640') if name=='eaves' else ('128','128')
    flags = ['-etc1s','-linear','-mipmap','-mip_smallest','512','-mip_filter','box',
             '-comp_level','2','-max_endpoints',endpoints,'-max_selectors',selectors,'-max_threads','4']
    if source.shape[2]==4:
        flags += ['-force_alpha']
    with file.with_suffix('.encode.log').open('w') as log:
        subprocess.run(['basisu',*flags,'-file',str(file),'-output_file',str(dst)],stdout=log,stderr=log,check=True)
    return dict(scale=scale,bytes=dst.stat().st_size)

stats = []
for page in range(json.loads((work/'atlas.json').read_text())['pages']):
    cache = work/f'{page}-encoded.json'
    if cache.exists() and '--resume' in sys.argv:
        stats.append(json.loads(cache.read_text()))
        continue
    record = {}
    lamps = []
    for layer in layers:
        path = work/f'{page}-{layer}.exr'
        if '--wait' in sys.argv:
            while not path.exists():
                time.sleep(3)
        source = oiio.ImageBuf(str(path)).get_pixels(oiio.FLOAT)
        if source.size==0:
            raise RuntimeError(f'Missing bake {path}')
        data = denoise(source)
        write_image(work/f'{page}-{layer}-denoised.exr',data,oiio.HALF,'Open Image Denoise RT')
        if layer in ('sky','fixed'):
            record[layer] = encode(page,layer,data)
        else:
            # Red is the reference channel of all four identical M0 wick spectra.
            lamps.append(data[:,:,0].copy())
    record['eaves'] = encode(page,'eaves',np.stack(lamps,axis=2))
    stats.append(record)
    cache.write_text(json.dumps(record))
    print(page,record,flush=True)
api('ReleaseDevice',None,ptr)(device)
manifest = dict(gain=GAIN, eavesColor=CHROMA.tolist(), pages=stats)
(out/'lighting.json').write_text(json.dumps(manifest,separators=(',',':'))+'\n')
total = sum(p.stat().st_size for p in out.iterdir())
print('Web lightmap bytes', total, flush=True)
if total>8_000_000:
    raise ValueError('Web lightmaps exceed 8 MB')
