import { constants as zlib, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const desktop=resolve(process.argv[2]);
const work=join(desktop,'m1-work');
const lighting=process.argv.includes('--lightmaps');
const geometry=lighting ? (process.env.HOSHIMI_M2_WORK || join(desktop,'m2-work')) : work;
const require=createRequire(join(desktop,'export-tools/package.json'));
const { NodeIO }=require('@gltf-transform/core');
const { ALL_EXTENSIONS,KHRTextureBasisu,KHRTextureTransform }=require('@gltf-transform/extensions');
const { draco,weld,flatten,join:joinMeshes,dedup,prune,meshopt,instance }=require('@gltf-transform/functions');
const { MeshoptEncoder }=require('meshoptimizer');
await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder});
if (lighting) {
  const module=await require('draco3dgltf').createEncoderModule();
  // glTF Transform 4.5 exposes mesh/scene bounds. Supply the fixed receiver
  // grid through Draco's native ExpertEncoder at this one export boundary.
  class LightmapEncoder extends module.ExpertEncoder {
    SetAttributeQuantization(id,bits) {
      if (bits===19) return this.SetAttributeExplicitQuantization(id,19,3,[-256,-256,-256],524287/1024);
      return super.SetAttributeQuantization(id,bits);
    }
  }
  io.registerDependencies({'draco3d.encoder': {...module,ExpertEncoder:LightmapEncoder}});
}
const normalImages = new Map();
function repackNormal(name, image) {
  if (!normalImages.has(name)) {
    const ktx = require('ktx-parse');
    const file = ktx.read(image);
    if (file.supercompressionScheme !== 2) throw Error('Expected Zstandard UASTC');
    for (const level of file.levels) {
      const original = zstdDecompressSync(level.levelData);
      const encoded = zstdCompressSync(original,{params:{[zlib.ZSTD_c_compressionLevel]:20}});
      if (encoded.length < level.levelData.length) {
        if (!zstdDecompressSync(encoded).equals(original)) throw Error('Changed normal blocks');
        level.levelData = encoded;
      }
    }
    normalImages.set(name,ktx.write(file));
  }
  return normalImages.get(name);
}
const result=[];
const parts=['garden','hall','lantern','cedar'];
const stage=join(geometry,'packed');
await mkdir(stage,{recursive:true});
for(const part of parts){
  const doc=await io.read(join(geometry,part+'.raw.glb'));
  const textures=new Map();
  const untextured={fittings:[1,1,1],window:[.67,.54,.38],iron:[.036,.03,.026],pale:[.8,.78,.66],
    hemp:[.23,.15,.075],rim:[.046,.032,.024],thread:[.42,.05,.02]};
  const sourceMaterials=doc.getRoot().listMaterials();
  if(!sourceMaterials.length)throw Error('Missing native material assignments: '+part);
  async function texture(name){
    if(!textures.has(name)){
      let image=await readFile(join(work,'maps',name+'.ktx2'));
      if(lighting && name.endsWith('-normal'))image=repackNormal(name,image);
      const t=doc.createTexture(name).setMimeType('image/ktx2').setImage(image);
      textures.set(name,t);
    }
    return textures.get(name);
  }
  for(const m of sourceMaterials){
    const [kind,page]=m.getName().replace(/^M1_/,'').split('~');
    if(page!==undefined)m.setExtras({m2Atlas:Number(page)});
    m.setMetallicFactor(0).setRoughnessFactor(1).setBaseColorFactor([1,1,1,1]);
    for(const ext of m.listExtensions()) m.setExtension(ext.extensionName,null);
    if(untextured[kind]){
      m.setBaseColorFactor([...untextured[kind],1]);
      if(kind==='fittings')m.setRoughnessFactor(.52);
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
      m.setExtras({...m.getExtras(),heightChannel:'metallicRoughnessTexture.r'});
    }
    for(const info of [m.getBaseColorTextureInfo(),m.getNormalTextureInfo(),m.getMetallicRoughnessTextureInfo()]){
      info.setMinFilter(9987).setMagFilter(9729);
    }
  }
  if(part==='cedar')doc.getRoot().getDefaultScene().setExtras({forest:JSON.parse(await readFile(join(work,'forest.json'),'utf8'))});
  // Join compatible primitives before quantizing so each pack uses a small number of draws.
  if(lighting){
    for(const mesh of doc.getRoot().listMeshes())for(const prim of mesh.listPrimitives()){
      // M1 rendered the autumn colour in COLOR_0. Keep it independent of the new AO.
      prim.setAttribute('COLOR_1',null);
      if(prim.getMaterial().getExtras().m2Atlas===undefined)prim.setAttribute('TEXCOORD_1',null);
    }
  }
  await doc.transform(flatten(),weld(),dedup(),instance({min:2}),joinMeshes(),prune({keepAttributes:lighting}));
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
  await doc.transform(lighting
    ? draco({encodeSpeed:0,decodeSpeed:0,quantizeTexcoord:16,quantizePosition:19,quantizeNormal:10})
    : meshopt({encoder:MeshoptEncoder,level:'high',quantizeTexcoord:16,quantizePosition:14}));
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  const bytes=await io.writeBinary(doc);
  const name=part+'_desktop.glb';
  await writeFile(join(stage,name),bytes);
  result.push([name,bytes.length]);
}
console.table(result);
const total=result.reduce((sum,row)=>sum+row[1],0);
console.log('Four GLBs:',total);
if(!lighting && total>25_000_000)throw Error('Desktop assets exceed 25 MB. Inspect staged outputs before publication.');
if (!lighting) for(const [name] of result)await rename(join(stage,name),join(desktop,name));
