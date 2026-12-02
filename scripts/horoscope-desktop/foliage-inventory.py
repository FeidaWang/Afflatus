"""Audit the emitted scene-byte budget and compare M4 clip coverage with M5 area mips."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

import numpy as np

dist,work,out=map(Path,sys.argv[1:4])
scene=dist/'horoscope-scene'
m4=json.loads((out.parent/'M4/resource-audit.json').read_text())
def files(paths):
    return [{'file':str(p.relative_to(dist)), 'bytes':p.stat().st_size,
             'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(paths)]
groups={
    'desktopModels':[scene/'m5/garden.glb',scene/'m5/cedar.glb',scene/'hall_desktop.glb',scene/'lantern_desktop.glb'],
    'M2Lighting':list((scene/'lightmaps').iterdir()),
    'posterAndGalaxy':[scene/'garden-poster.avif',scene/'milky-way.webp'],
    'environmentAndField':[scene/f for f in ['shakkei-dusk.avif','shakkei-sky.png','moss-field.avif']],
    'sharedCedarAndLitter':[p for p in (scene/'m5').iterdir() if p.suffix!='.glb'],
    'decoders':[p for p in (dist/'assets').iterdir() if p.name.startswith(('basis_transcoder-','draco_decoder-','draco_wasm_wrapper-'))],
}
assert len(groups['decoders'])==4
groups={k:files(p) for k,p in groups.items()}
total=sum(r['bytes'] for rows in groups.values() for r in rows)
report={'files':groups,'groupBytes':{k:sum(r['bytes'] for r in rows) for k,rows in groups.items()},
        'M4':m4['desktopBytes']['M4'],'M5':total,'increment':total-m4['desktopBytes']['M4'],'headroom':25000000-total}
prior=m4['additionalCode']['M4']
chunks=[]
for name in ('garden','desktopLighting','desktopEnvironment'):
    candidates=[p for p in (dist/'assets').glob(name+'-*.js') if len(p.stem)==len(name)+9]
    assert len(candidates)==1,candidates
    chunks.append({'name':candidates[0].name,'bytes':candidates[0].stat().st_size})
report['additionalCode']={'scope':'Uncompressed emitted scene implementation JS, outside media/decoder subtotal.',
    'M4':prior,'M5':chunks,'increment':sum(f['bytes'] for f in chunks)-sum(f['bytes'] for f in prior)}
(out/'scatter.json').write_bytes((work/'scatter.json').read_bytes())
(out/'resource-audit.json').write_text(json.dumps(report,indent=2)+'\n')
print({k:v for k,v in report.items() if k!='files'})

previous=(Path(__file__).parent/'m2-source/garden_desktop.glb').read_bytes()
length=struct.unpack_from('<I',previous,12)[0]
doc=json.loads(previous[20:20+length])
cov=json.loads((work/'coverage.json').read_text())
with tempfile.TemporaryDirectory() as tmp:
    tmp=Path(tmp)
    for name,r in cov.items():
        if name=='litter': continue
        image=next(t for t in doc['images'] if t['name']==name+'-color')
        view=doc['bufferViews'][image['bufferView']]
        start=28+length+view.get('byteOffset',0)
        ktx=tmp/(name+'.ktx2');ktx.write_bytes(previous[start:start+view['byteLength']])
        dds=tmp/(name+'.dds')
        subprocess.run(['basisu','-export_dds','RGBA32',str(ktx),'-output_file',str(dds)],stdout=subprocess.DEVNULL,check=True)
        b=dds.read_bytes(); offset=148 if b[84:88]==b'DX10' else 128
        h,w=struct.unpack_from('<II',b,12)
        values=[]
        for _ in r['encodedCoverage']:
            a=np.frombuffer(b,np.uint8,count=w*h*4,offset=offset).reshape(h,w,4)[:,:,3]
            values.append(round(float((a>=.38*255).mean()),6))
            offset+=4*w*h;w=max(1,w//2);h=max(1,h//2)
        r['M4AboveCutoff']=values
(out/'mip-coverage.json').write_text(json.dumps(cov,indent=2)+'\n')
