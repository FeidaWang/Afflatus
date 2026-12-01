"""Bake tileable PBR maps in texture space from the master's measured fields."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys
import numpy as np
import OpenImageIO as oiio

astra, work = map(Path, sys.argv[1:3])
tex = astra/'master/textures'
maps = work/'maps'
maps.mkdir(parents=True, exist_ok=True)
authored = tex/'phase1_closure/authored'
def read(path, size):
    src = oiio.ImageBuf(str(path))
    dst = oiio.ImageBuf(oiio.ImageSpec(size, size, src.nchannels, oiio.FLOAT))
    if not oiio.ImageBufAlgo.resize(dst, src):
        raise RuntimeError(f'{path}: {dst.geterror()}')
    return dst.get_pixels(oiio.FLOAT)

def scalar(path, n):
    return read(path,n)[:,:,0]

def save(name, pixels):
    if name.endswith('-normal'):
        # Anchor the neutral tangent to 128. Tiny physical slopes otherwise flip
        # between 127 and 128 across every fibre, consuming bits as false detail.
        array = np.uint8(np.clip(128+np.rint(127*(2*pixels-1)),0,255))
    else:
        array = np.uint8(np.clip(pixels*255+.5, 0, 255))
    out = oiio.ImageBuf(array)
    if not out.write(str(maps/(name+'.png'))):
        raise RuntimeError(out.geterror())

def unit_normal(x, y):
    v = np.stack([x,y,np.ones_like(x)],axis=-1)
    return .5+.5*v/np.linalg.norm(v,axis=-1,keepdims=True)

def slopes(height, strength):
    return ((np.roll(height,1,1)-np.roll(height,-1,1))*strength,
            (np.roll(height,-1,0)-np.roll(height,1,0))*strength)

def normalize_height(h):
    low, high = np.quantile(h,[.003,.997])
    return np.clip((h-low)/max(high-low,.00001),0,1)

def compact_normal(x,y,gain=6):
    # Encode slopes at reduced amplitude and restore at decode with normalTexture.scale.
    # This spends UASTC bits on direction, while Z stays efficiently compressible.
    def filtered(v):
        for axis in (0,1):
            # Rolling binomial prefilter matches the physical width of a fibre.
            for _ in range(6):
                v=(2*v+np.roll(v,1,axis)+np.roll(v,-1,axis))*.25
        return v/gain
    return unit_normal(filtered(x),filtered(y))

def surface(name, color, height, rough, strength, normal=None):
    h = normalize_height(height)
    x,y = slopes(h,strength)
    if normal is not None:
        tangent = 2*normal[:,:,:3]-1
        z = np.maximum(.25,tangent[:,:,2])
        x += .55*tangent[:,:,0]/z
        y += .55*tangent[:,:,1]/z
    save(name+'-color',color)
    save(name+'-normal',compact_normal(x,y,2 if name in ('timber','trim') else 6))
    save(name+'-hrm',np.stack([np.round(h*63)/63,np.round(rough*31)/31,np.zeros_like(h)],axis=-1))

def scan(folder, stem, res, n):
    prefix = tex/folder/(stem+'_')
    return (read(str(prefix)+'diff_'+res+'.jpg',n)[:,:,:3],
            scalar(str(prefix)+'disp_'+res+'.exr',n),scalar(str(prefix)+'rough_'+res+'.jpg',n))

def bake_surfaces():
    n=2048
    moss=tex/'Moss001/Moss001_4K-PNG_Color.png'
    src=read(moss,n)[:,:,:3]
    grain=scalar(str(moss).replace('Color','Displacement'),n)
    fields=read(work/'clumps.exr',n)
    # Alternate reflected copies across the tile to avoid a seam in the procedural field.
    p=np.r_[np.arange(n//2),np.arange(n//2-1,-1,-1)]
    clump=fields[p[:,None],p[None,:]]
    h=.68*clump[:,:,0]+.32*grain
    tint=.74+.30*clump[:,:,1:2]
    surface('moss',src*tint*[.88,.92,.76],h,
            scalar(str(moss).replace('Color','Roughness'),n),6,
            read(str(moss).replace('Color','NormalGL'),n))
    color,h,r=scan('rock_boulder_dry','rock_boulder_dry','4k',n)
    surface('granite',color*[.91,.93,.95],h,r,2.2)
    color,h,r=scan('rock_boulder_dry','rock_boulder_dry','4k',1024)
    surface('foundation',color*.87,h,r,.9)
    wood=tex/'fine_grained_wood'
    color=read(wood/'fine_grained_wood_col_8k.jpg',n)[:,:,:3]
    normal=read(wood/'fine_grained_wood_nor_gl_8k.jpg',n)
    rain=scalar(authored/'roof_rain_height_4k.png',n)
    # Integrate measured tangent slopes to recover the timber relief.
    gx=(normal[:,:,0]*2-1)/np.maximum(.4,normal[:,:,2]*2-1)
    gy=(1-normal[:,:,1]*2)/np.maximum(.4,normal[:,:,2]*2-1)
    fx=2j*np.pi*np.fft.rfftfreq(n)[None,:]
    fy=2j*np.pi*np.fft.fftfreq(n)[:,None]
    den=abs(fx)**2+abs(fy)**2
    den[0,0]=1
    height=np.fft.irfft2((np.conj(fx)*np.fft.rfft2(gx)+np.conj(fy)*np.fft.rfft2(gy))/den,s=(n,n))
    surface('timber',color*[1.02,1.,.97],.90*normalize_height(height)+.10*rain,
            scalar(wood/'fine_grained_wood_rough_8k.jpg',n)*.3+.48,.5,normal)
    surface('trim',read(wood/'fine_grained_wood_col_8k.jpg',1024)[:,:,:3]*[.74,.65,.55],
            scalar(authored/'roof_rain_height_4k.png',1024),scalar(wood/'fine_grained_wood_rough_8k.jpg',1024),
            .4,read(wood/'fine_grained_wood_nor_gl_8k.jpg',1024))
    rings=scalar(work/'endgrain.exr',n)
    surface('endgrain',color*[1.02,1.,.97]*(.83+.21*rings[:,:,None]),.82*rings+.18*rain,
            .63+.08*rain,.16)
    color,h,r=scan('japanese_cedar_bark','japanese_cedar_bark','8k',n)
    surface('roof',color*[.53,.50,.47],.86*normalize_height(h)+.14*rain,r,.86)
    color,h,r=scan('trident_maple_bark','trident_maple_bark','4k',n)
    surface('bark',color*.81,h,r,2.2)
    color,h,r=scan('japanese_cedar_bark','japanese_cedar_bark','8k',1024)
    surface('cedar-trunk',color*.74,h,r,1.2)
    h=scalar(authored/'lacquer_weather_height_4k.png',n)
    base=read(astra/'pack01/textures/hd_01_lacquer_baseColor.webp',n)[:,:,:3]
    surface('lacquer',base*(.85+.24*h[:,:,None]),h,.32+.2*h,.38)
    fibre=scalar(authored/'paper_fibres_height_4k.png',n)
    v=(np.arange(n,dtype='f')+.5)/n
    z=-.150-.28*v
    # The fifteen internal ribs of the pack08 chochin cast narrow bands behind the washi.
    ribs=np.exp(-.5*((z[:,None]-(-.416+.018*np.arange(15)))/.00165)**2).sum(1)[:,None]
    h=ribs+.022*fibre
    base=np.array([.96,.89,.77])*(.95+.08*fibre-.28*ribs)[:,:,None]
    surface('paper',base,h,.79+.15*fibre,2.2)

def bake_leaf(name, folder):
    n=1024
    if name=='pine':
        pre=str(tex/'pine_tree_01/pine_tree_01_twig_')
        color=read(pre+'diff_2k.png',n)[:,:,:3]
        alpha=scalar(tex/'phase1_trees/pine_native_islands_2k.png',n)
        normal=read(pre+'nor_gl_2k.png',n)[:,:,:3]
        rough=scalar(pre+'rough_2k.png',n)
    else:
        prefix=next((tex/folder).glob('*-PNG_Color.png'))
        def channel(kind):
            return read(str(prefix).replace('_Color','_'+kind),n)
        color=channel('Color')[:,:,:3]
        alpha=channel('Opacity')[:,:,0]
        normal=channel('NormalGL')[:,:,:3]
        rough=channel('Roughness')[:,:,0]
    if name in ('maple','sakura'):
        lin=np.where(color<.04045,color/12.92,((color+.055)/1.055)**2.4)
        t=np.clip((lin@np.array([.2126,.7152,.0722])-.025)/.525,0,1)[:,:,None]
        lo,hi=([.12,.012,.003],[.7,.16,.018]) if name=='maple' else ([.09,.025,.006],[.55,.23,.035])
        color=1.055*(np.array(lo)*(1-t)+np.array(hi)*t)**(1/2.4)-.055
    else:
        color=color*np.array([.52,.82,.32])**(1/2.4)
    save(name+'-color',np.dstack([color,alpha]))
    tangent=(normal*2-1)*np.clip(alpha*4,0,1)[:,:,None]
    rough=np.where(alpha>.025,rough,.65)
    z=np.maximum(.25,tangent[:,:,2])
    save(name+'-normal',compact_normal(tangent[:,:,0]/z,tangent[:,:,1]/z))
    save(name+'-hrm',np.stack([np.zeros_like(rough),rough,np.zeros_like(rough)],axis=-1))

def encode(file):
    flags=['-ktx2','-mipmap','-max_threads','5']
    if file.stem.endswith('-normal'):
        flags+=['-uastc','-uastc_level','1','-uastc_rdo_l','12','-uastc_rdo_b','1','-normal_map','-mip_renorm']
    else:
        quality='38' if file.stem.endswith('-hrm') else '85'
        flags+=['-etc1s','-q',quality,'-comp_level','1']
        if file.stem.endswith('-hrm'):
            flags+=['-linear','-max_endpoints','128','-max_selectors','192']
    cmd=['basisu',*flags,'-file',str(file),'-output_file',str(file.with_suffix('.ktx2'))]
    with file.with_suffix('.log').open('w') as log:
        subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT,check=True)
    print(file.stem,file.with_suffix('.ktx2').stat().st_size,flush=True)

if __name__=='__main__':
    bake_surfaces()
    for name,folder in [('maple','LeafSet027'),('cedar','LeafSet019'),('pine',None),
                        ('sakura','LeafSet024'),('shrub','LeafSet022')]:
        bake_leaf(name,folder)
    with ThreadPoolExecutor(max_workers=2) as pool:
        files=sorted(maps.glob('*.png'))
        if sys.argv[3:]: files=[f for f in files if f.stem in sys.argv[3:]]
        list(pool.map(encode,files))
