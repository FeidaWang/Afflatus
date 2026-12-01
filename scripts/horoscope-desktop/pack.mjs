import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const desktop=resolve(process.argv[2]);
const work=join(desktop,'m1-work');
const require=createRequire(join(desktop,'export-tools/package.json'));
const { NodeIO }=require('@gltf-transform/core');
const { ALL_EXTENSIONS,KHRTextureBasisu,KHRTextureTransform }=require('@gltf-transform/extensions');
const { weld,flatten,join:joinMeshes,dedup,prune,meshopt,instance }=require('@gltf-transform/functions');
const { MeshoptEncoder }=require('meshoptimizer');
await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder});
const result=[];
const parts=['garden','hall','lantern','cedar'];
const stage=join(work,'packed');
await mkdir(stage,{recursive:true});
for(const part of parts){
  const doc=await io.read(join(work,part+'.raw.glb'));
  const textures=new Map();
  const untextured={window:[.67,.54,.38],iron:[.036,.03,.026],pale:[.8,.78,.66],
    hemp:[.23,.15,.075],rim:[.046,.032,.024],thread:[.42,.05,.02]};
  const sourceMaterials=doc.getRoot().listMaterials();
  if(!sourceMaterials.length)throw Error('Missing native material assignments: '+part);
  async function texture(name){
    if(!textures.has(name)){
      const image=await readFile(join(work,'maps',name+'.ktx2'));
      const t=doc.createTexture(name).setMimeType('image/ktx2').setImage(image);
      textures.set(name,t);
    }
    return textures.get(name);
  }
  for(const m of sourceMaterials){
    const kind=m.getName().replace(/^M1_/,'');
    m.setMetallicFactor(0).setRoughnessFactor(1).setBaseColorFactor([1,1,1,1]);
    for(const ext of m.listExtensions()) m.setExtension(ext.extensionName,null);
    if(untextured[kind]){
      m.setBaseColorFactor([...untextured[kind],1]);
      if(kind==='window')m.setEmissiveFactor([.21,.13,.065]);
      continue;
    }
    const family=kind==='charcoal'?'lacquer':kind;
    m.setBaseColorTexture(await texture(family+'-color'));
    m.setNormalTexture(await texture(family+'-normal')).setNormalScale(({moss:2.7,lacquer:2.7,roof:2.7,timber:1.5,trim:1.5})[kind] ?? 4.5);
    m.setMetallicRoughnessTexture(await texture(family+'-hrm'));
    if(kind==='charcoal')m.setBaseColorFactor([.09,.16,.18,1]);
    if(['maple','sakura','pine','cedar','shrub'].includes(kind)){
      m.setAlphaMode('MASK').setAlphaCutoff(.38).setDoubleSided(true);
    } else {
      m.setExtras({heightChannel:'metallicRoughnessTexture.r'});
    }
    for(const info of [m.getBaseColorTextureInfo(),m.getNormalTextureInfo(),m.getMetallicRoughnessTextureInfo()]){
      info.setMinFilter(9987).setMagFilter(9729);
    }
  }
  if(part==='cedar')doc.getRoot().getDefaultScene().setExtras({forest:JSON.parse(await readFile(join(work,'forest.json'),'utf8'))});
  // Join compatible primitives before quantizing so each pack uses a small number of draws.
  await doc.transform(flatten(),weld(),dedup(),instance({min:2}),joinMeshes(),prune());
  // Fit tiled coordinates into a common 16-bit grid per material. Restore the
  // native physical tile scale in KHR_texture_transform on every sampled map.
  const transforms=doc.createExtension(KHRTextureTransform).setRequired(true);
  for(const m of doc.getRoot().listMaterials()){
    const uvs=new Set(doc.getRoot().listMeshes().flatMap(mesh=>mesh.listPrimitives())
      .filter(p=>p.getMaterial()===m).map(p=>p.getAttribute('TEXCOORD_0')).filter(Boolean));
    if(!uvs.size || !m.getBaseColorTexture())continue;
    const lo=[Infinity,Infinity],hi=[-Infinity,-Infinity];
    for(const uv of uvs){
      const min=uv.getMin([]),max=uv.getMax([]);
      for(let axis=0;axis<2;axis++){lo[axis]=Math.min(lo[axis],min[axis]);hi[axis]=Math.max(hi[axis],max[axis]);}
    }
    if(lo.every(v=>v>=0)&&hi.every(v=>v<=1))continue;
    const offset=lo.map(Math.floor);
    const scale=hi.map((v,i)=>Math.max(1,Math.ceil(v)-offset[i]));
    for(const uv of uvs){
      const a=uv.getArray();
      for(let i=0;i<a.length;i++)a[i]=(a[i]-offset[i%2])/scale[i%2];
    }
    for(const info of [m.getBaseColorTextureInfo(),m.getNormalTextureInfo(),m.getMetallicRoughnessTextureInfo()]){
      info.setExtension('KHR_texture_transform',transforms.createTransform().setOffset(offset).setScale(scale));
    }
  }
  await doc.transform(meshopt({encoder:MeshoptEncoder,level:'high',quantizeTexcoord:16,quantizePosition:14}));
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  const bytes=await io.writeBinary(doc);
  const name=part+'_desktop.glb';
  await writeFile(join(stage,name),bytes);
  result.push([name,bytes.length]);
}
console.table(result);
const total=result.reduce((sum,row)=>sum+row[1],0);
console.log('Four GLBs:',total);
if(total>25_000_000)throw Error('Desktop assets exceed 25 MB. Inspect staged outputs before publication.');
for(const [name] of result)await rename(join(stage,name),join(desktop,name));
