// Place the authored autumn records on the actual M4 receivers before quantization.
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import * as T from 'three';
import sharp from 'sharp';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const astra=resolve(process.argv[2]),root=resolve('public/horoscope-scene');
const require=createRequire(join(astra,'derived/desktop/export-tools/package.json'));
const {MeshoptEncoder}=await import(require.resolve('meshoptimizer'));
const {NodeIO}=require('@gltf-transform/core'),{ALL_EXTENSIONS}=require('@gltf-transform/extensions');
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder':await require('draco3dgltf').createDecoderModule()});
io.registerDependencies({'meshopt.decoder':MeshoptDecoder});
await MeshoptDecoder.ready;
const atlas=await io.read(join(astra,'quality/hd_leaf_atlas.glb'));
const atlasNode=atlas.getRoot().listNodes().find(n=>n.getMesh());
const plane=atlasNode.getMesh().listPrimitives()[0], bounds=new T.Box3();
const quad=plane.getAttribute('POSITION').getArray(),atlasMatrix=new T.Matrix4().fromArray(atlasNode.getWorldMatrix());
for(let i=0;i<quad.length;i+=3)bounds.expandByPoint(new T.Vector3().fromArray(quad,i).applyMatrix4(atlasMatrix));
if(Math.abs(bounds.max.x-bounds.min.x-1)>.001 || Math.abs(bounds.max.z-bounds.min.z-1)>.001 || bounds.max.y!==bounds.min.y) {
  throw Error('Unexpected source atlas leaf scale');
}
const uvBounds=JSON.parse(await readFile(join(astra,'quality/hd_scatter_uv_bounds.json'),'utf8')).autumn;
const cells=Buffer.alloc(6*4*4);
uvBounds.forEach(([u0,v0,u1,v1],i)=>[u0,2*(1-v1),u1,2*(1-v0)].forEach((v,j)=>cells.writeFloatLE(v,(4*i+j)*4)));
const garden=await io.read(join(import.meta.dirname,'m2-source','garden_desktop.glb'));
const {data:field,info}=await sharp(join(root,'moss-field.avif')).toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject:true});
const {clamp,lerp,smoothstep}=T.MathUtils;
const axis=(v,a,b,c,d,mid)=>.12*clamp((v-a)/(b-a),0,1)+mid*clamp((v-b)/(c-b),0,1)+(.88-mid)*clamp((v-c)/(d-c),0,1);
function tuft(x,y,z) {
  const u=axis(x,-26,-9,9,26,.76)*info.width-.5, v=axis(z,-16,-4,26,32,.78)*info.height-.5;
  const l=Math.floor(u),t=Math.floor(v);
  const sample=(i,j)=>field[(clamp(j,0,info.height-1)*info.width+clamp(i,0,info.width-1))*3+2]/255;
  const elevation=lerp(lerp(sample(l,t),sample(l+1,t),u-l),lerp(sample(l,t+1),sample(l+1,t+1),u-l),v-t)*.48-.18;
  return clamp(elevation-y,-.020,.045)*(1-smoothstep(Math.abs(y),.14,.18));
}
const bins=new Map(), cell=(x,z)=>Math.floor(x*2)+256*Math.floor(z*2);
for(const node of garden.getRoot().listNodes()) for(const prim of node.getMesh()?.listPrimitives()||[]) {
  const material=prim.getMaterial().getName();
  const moss=material.startsWith('M1_moss~');
  if(!moss && !material.startsWith('M1_granite~')) continue;
  const xyz=prim.getAttribute('POSITION').getArray(), faces=prim.getIndices().getArray();
  const mat=new T.Matrix4().fromArray(node.getWorldMatrix()), points=[];
  for(let i=0;i<xyz.length;i+=3){
    const p=new T.Vector3().fromArray(xyz,i).applyMatrix4(mat);
    if(moss)p.y+=tuft(p.x,p.y,p.z);
    points.push(p);
  }
  for(let i=0;i<faces.length;i+=3){
    const [a,b,c]=[points[faces[i]],points[faces[i+1]],points[faces[i+2]]];
    const normal=new T.Vector3().crossVectors(b.clone().sub(a),c.clone().sub(a)).normalize();
    if(normal.y<.30)continue;
    const tri={a,b,c,normal,moss};
    for(let x=Math.floor(Math.min(a.x,b.x,c.x)*2);x<=Math.floor(Math.max(a.x,b.x,c.x)*2);x++)
      for(let z=Math.floor(Math.min(a.z,b.z,c.z)*2);z<=Math.floor(Math.max(a.z,b.z,c.z)*2);z++){
        const k=x+256*z;
        if(!bins.has(k))bins.set(k,[]);
        bins.get(k).push(tri);
      }
  }
}
function contact(x,z,stone,originalY){
  let best=null,score=Infinity;
  for(const {a,b,c,normal,moss} of bins.get(cell(x,z))||[]){
    const det=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);
    const u=((b.z-c.z)*(x-c.x)+(c.x-b.x)*(z-c.z))/det,
      v=((c.z-a.z)*(x-c.x)+(a.x-c.x)*(z-c.z))/det;
    if(u<0 || v<0 || u+v>1)continue;
    const y=u*a.y+v*b.y+(1-u-v)*c.y;
    const rank=Number(moss===stone)*10+Math.abs(y-originalY);
    if(rank<score){score=rank;best={y,normal,moss};}
  }
  return best;
}
const source=JSON.parse(await readFile(join(astra,'quality/hd_leaf_scatter_autumn.json'),'utf8'));
const assigned=JSON.parse(await readFile(join(astra,'master/phase1/evidence/litter_assignments.json'),'utf8'));
const shapes=JSON.parse(await readFile(join(process.argv[3],'litter-forms.json'),'utf8')), kinds=Object.keys(shapes);
const palette=['#c8391f','#e0892a','#e8c04a','#8a5a2b'];
// The three least significant yaw bits encode the common bed silhouette.
// The maximum change to the authored rotation is 0.039 degrees.
const bedForms=['maple','sakura_ovate','zelkova_serrated','oak_lobed','pine_pair','pine_bundle','twig_straight','twig_forked'];
const records=[], counts={}, silhouettes={}, pigments={}, up=new T.Vector3(0,1,0);
let curled=0,decayed=0;
let fallback=0,relocated=0,maxRelocation=0,maxHeightRounding=0;
for(const [index,item] of source.instances.entries()){
  let [x,y,z]=item.position;
  const [rx,yaw,rz]=item.rotation, water=item.surface==='water';
  let ground=water?{y:-.079,normal:up}:contact(x,z,item.surface==='stone',y);
  if(!ground){
    for(let radius=.025;radius<=2 && !ground;radius*=2) for(let i=0;i<16 && !ground;i++){
      const sx=x+radius*Math.cos(i*Math.PI/8),sz=z+radius*Math.sin(i*Math.PI/8);
      ground=contact(sx,sz,false,y);
      if(ground){x=sx;z=sz;relocated++;maxRelocation=Math.max(maxRelocation,radius);}
    }
    if(!ground)throw Error('Missing leaf support '+[x,z]);
  }
  if(item.surface==='stone' && ground?.moss)fallback++;
  const normal=(ground?.normal||up).clone().applyEuler(new T.Euler(rx,0,rz));
  // Store the upper hemisphere normal and reconstruct its y component at load time.
  const record=Buffer.alloc(12);
  const mountedY=ground.y+(water?.002:.0025)+.0015*(item.layer||0);
  maxHeightRounding=Math.max(maxHeightRounding,Math.abs(mountedY-Math.round(mountedY*1000)/1000));
  [x,mountedY,z].forEach((v,i)=>record.writeInt16LE(Math.round(v*1000),i*2));
  record.writeUInt16LE(Math.round(((yaw/(2*Math.PI))%1+1)%1*65535),6);
  record.writeInt8(Math.round(clamp(normal.x,-1,1)*127),8);record.writeInt8(Math.round(clamp(normal.z,-1,1)*127),9);
  const ref=assigned[index];
  if(ref.index!==index || ref.source_position.some((v,i)=>v!==item.position[i]))throw Error('Scatter assignment mismatch');
  silhouettes[ref.silhouette]=(silhouettes[ref.silhouette]||0)+1;
  pigments[ref.colour_family]=(pigments[ref.colour_family]||0)+1;
  curled+=Number(ref.edge_or_curled);decayed+=Number(ref.decayed);
  const form=bedForms.indexOf(ref.silhouette.startsWith('maple_') ? 'maple' : ref.silhouette);
  if(form<0)throw Error('Unknown bed silhouette');
  record.writeUInt16LE((record.readUInt16LE(6)&~7)|form,6);
  const pigment=palette.indexOf(ref.colour_family);
  if(pigment<0)throw Error('Unknown litter pigment');
  // Low three bits remain the source atlas cell. Pigment, curl and decay fit
  // in the spare bits of the same record, including for the common ground bed.
  record.writeUInt8(Math.round(item.scale*ref.mesh_size_multiplier*1000),10);
  record[11]=item.shape | (pigment<<3) | (Number(ref.edge_or_curled)<<5) | (Number(ref.decayed)<<6);
  let hero=null;
  if(item.surface!=='ground' || item.renderGeometry){
    const kind=kinds.indexOf(ref.silhouette);
    if(kind<0 || pigment<0)throw Error('Unknown native litter');
    hero=[kind,pigment,Math.round(item.scale*ref.mesh_size_multiplier*1000),Number(ref.edge_or_curled)+2*Number(ref.decayed)];
  }
  records.push({record,x,z,hero});counts[item.surface]=(counts[item.surface]||0)+1;
}
records.sort((a,b)=>Math.floor(a.z*2)-Math.floor(b.z*2)||a.x-b.x);
await MeshoptEncoder.ready;await MeshoptDecoder.ready;
const raw=Buffer.concat(records.map(r=>r.record));
const enc=MeshoptEncoder.encodeVertexBufferLevel(raw,records.length,12,2,0);
const check=new Uint8Array(raw.length);MeshoptDecoder.decodeVertexBuffer(check,records.length,12,enc);
if(!raw.equals(check))throw Error('Scatter compression mismatch');
const header=Buffer.alloc(8);header.write('HSL5');header.writeUInt32LE(records.length,4);
const heroes=records.flatMap((r,i)=>r.hero?[[i,...r.hero]]:[]);
const tail=Buffer.from(JSON.parse(await readFile(join(process.argv[3],'litter-tail.json'),'utf8')).data,'base64');
const shapeData=Buffer.from(JSON.stringify({kinds,palette,shapes,heroes,bedForms}));
const size=Buffer.alloc(4);size.writeUInt32LE(shapeData.length);
await writeFile(join(root,'m5/litter.bin'),Buffer.concat([header,cells,tail,size,shapeData,enc]));
const summary={sourceRecords:source.instances.length,counts,silhouettes,pigments,curled,decayed,relocated,maxRelocationMeters:maxRelocation,
  stoneToGround:fallback,maxHeightQuantizationMm:maxHeightRounding*1000,atlasCells:uvBounds,
  sourceQuad:quad.length/3,nativeHeroes:heroes.length,nativePrototypes:kinds,bytes:header.length+cells.length+tail.length+size.length+shapeData.length+enc.length};
await writeFile(join(process.argv[3],'scatter.json'),JSON.stringify(summary,null,2)+'\n');
console.log(summary);
