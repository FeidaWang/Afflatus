import * as T from 'three';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

// The close stone and water leaves use the master's full meshes. For the
// ground bed, keep the folded blade and a small number of silhouette points.
function bedGeometry(form) {
  const coords=[],uv=[],indices=[],far=[];
  function vertex(x,y,z) {
    coords.push(x,y,z);
    uv.push(.5+x,(form==='sakura_ovate'?0:.5)+.5*(.5-z));
    return coords.length/3-1;
  }
  if(form.startsWith('pine_') || form.startsWith('twig_')) {
    const twig=form.startsWith('twig_');
    const strips=twig ? (form==='twig_forked'?2:1) : (form==='pine_pair'?2:5);
    for(let i=0;i<strips;i++) {
      const x=twig ? (i===0?-.06:.30) : .65*Math.sin((i-(strips-1)/2)*.14);
      const start=twig && i===1 ? 0 : -.45;
      const w=twig ? .018 : .006;
      const a=vertex(-w,0,start),b=vertex(w,0,start);
      const c=vertex(x+w*.45,.035,.46),d=vertex(x-w*.45,.035,.46);
      indices.push(a,d,b,b,d,c);
    }
  } else {
    const tip=vertex(0,.035,-.5),mid=vertex(0,.045,0),end=vertex(0,.08,.5);
    for(const side of [-1,1]) {
      const oak=form==='oak_lobed', halfWidth=form==='sakura_ovate'?.275:oak?.34:.31;
      const edge=(z,w)=>vertex(side*halfWidth*w,.018+Math.abs(z)*.045,z);
      const lower=edge(-.25,oak?.92:.72),waist=edge(0,oak?.68:1),upper=edge(.23,oak?1:.77);
      const faces=[tip,lower,mid,lower,waist,mid,waist,upper,mid,upper,end,mid];
      const distant=[tip,waist,mid,waist,end,mid];
      indices.push(...(side<0 ? faces : faces.reverse()));
      far.push(...(side<0 ? distant : distant.reverse()));
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(coords,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(coords.length).fill(1),3));
  const near=indices.length;
  // Four triangles preserve the midrib and the outer tips at a distance.
  geo.setIndex(indices);geo.computeVertexNormals();
  if(far.length){geo.setIndex([...indices,...far]);geo.userData.nearIndices=near;}
  geo.setDrawRange(0,near);
  return geo;
}

export async function loadLitter(loader,root) {
  const files=await Promise.allSettled([loader.loadAsync(root+'litter.ktx2'),
    new T.FileLoader().setResponseType('arraybuffer').loadAsync(root+'litter.bin'),loader.loadAsync(root+'litter-detail.ktx2')]);
  const map=files[0].value, detailMap=files[2].value;
  try {
    const failure=files.find(f=>f.status==='rejected');
    if(failure)throw failure.reason;
    const b=new Uint8Array(files[1].value),count=new DataView(b.buffer).getUint32(4,true);
    if(String.fromCharCode(...b.slice(0,4))!=='HSL5' || count>100000)throw Error('Invalid leaf scatter');
    await MeshoptDecoder.ready;
    const bytes=new Uint8Array(count*12);
    const cellsOffset=8,tailOffset=cellsOffset+6*4*4;
    const lengthOffset=tailOffset+64*8, metadataOffset=lengthOffset+4;
    const metadataSize=new DataView(b.buffer).getUint32(lengthOffset,true);
    if(metadataSize>100000 || metadataOffset+metadataSize>=b.length)throw Error('Invalid leaf prototypes');
    const native=JSON.parse(new TextDecoder().decode(b.subarray(metadataOffset,metadataOffset+metadataSize)));
    MeshoptDecoder.decodeVertexBuffer(bytes,count,12,b.subarray(metadataOffset+metadataSize));
    const hero=new Map(native.heroes.map(([i,...settings])=>[i,settings]));
    const rows=new DataView(bytes.buffer);
    const material=new T.MeshStandardMaterial({name:'M5_litter',map,color:0xffefd8,roughness:.88,side:T.DoubleSide,alphaTest:.45});
    if (native.bedForms) {
      // The scan supplies veins and shading. Colour comes from the source
      // instance's pigment, just as it does on the native litter material.
      material.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
          vec4 scan=texture2D(map,vMapUv);
          float detail=dot(scan.rgb,vec3(.2126,.7152,.0722));
          diffuseColor*=vec4(vec3(mix(.40,1.35,smoothstep(.02,.45,detail))),scan.a);
        `);
      };
    }
    material.userData.coverageTail={data:b.slice(tailOffset,lengthOffset),size:[64,8]};
    const header=new DataView(b.buffer);
    material.userData.atlasCells=Array.from({length:6},(_,i)=>new T.Vector4(
      ...Array.from({length:4},(_,j)=>header.getFloat32(cellsOffset+16*i+4*j,true))));
    // The source quad is folded along its midrib. Curl the tips above the
    // contact point; triangles, occlusion and parallax remain in world space.
    const coords=[],uv=[],indices=[];
    for(let z=0;z<2;z++)for(let x=0;x<3;x++){
      coords.push((x-1)*.5,Math.abs(x-1)*.085+(z===0 ? .045 : 0), z-.5);
      uv.push(x/2,z);
      if(x<2 && z<1){const i=z*3+x;indices.push(i,i+3,i+1,i+1,i+3,i+4);}
    }
    const base=new T.BufferGeometry();
    base.setAttribute('position',new T.Float32BufferAttribute(coords,3));base.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    base.setIndex(indices);base.computeVertexNormals();
    base.setIndex([...indices,0,3,2,2,3,5]);base.setDrawRange(0,indices.length);base.userData.nearIndices=indices.length;
    const sectors=new Map(), group=new T.Group(),up=new T.Vector3(0,1,0);
    const organic=new T.MeshStandardMaterial({name:'Native fallen leaves',color:0xffffff,roughness:.84,
      vertexColors:true,side:T.DoubleSide,map:detailMap,bumpMap:detailMap,bumpScale:.00035});
    organic.onBeforeCompile=s=>{
      s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',
        `diffuseColor.rgb*=mix(${native.bedForms?'.28,1.35':'.68,1.6'},texture2D(map,vMapUv).r);`)
        .replace('#include <bumpmap_pars_fragment>',T.ShaderChunk.bumpmap_pars_fragment.replaceAll('.x;', '.g;'));
    };
    const bedForm=i=>native.bedForms?.[rows.getUint16(i*12+6,true)&7] || 'maple';
    for(let i=0;i<count;i++) {
      const p=i*12,x=rows.getInt16(p,true)*.001,z=rows.getInt16(p+4,true)*.001;
      const kind=hero.has(i)?'hero'+hero.get(i)[0]:bedForm(i);
      const cell=kind==='maple'?6:10;
      const k=kind+'/'+Math.floor(x/cell)+'/'+Math.floor(z/cell);
      if(!sectors.has(k))sectors.set(k,[]);
      sectors.get(k).push(i);
    }
    const o=new T.Object3D(),n=new T.Vector3(),yaw=new T.Quaternion(),tint=new T.Color();
    for(const ids of sectors.values()){
      const settings=hero.get(ids[0]);
      const kind=settings && native.kinds[settings[0]],form=bedForm(ids[0]);
      const cutout=kind ? kind.startsWith('maple_') : form==='maple';
      let geo=kind || cutout ? base.clone() : bedGeometry(form);
      if(kind){
        const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;
        const [positions,faces]=native.shapes[kind];
        const xyz=Float32Array.from(new Int16Array(decode(positions)),v=>v/(100000*.12*(kind==='maple_palmate_small' ? .72 : 1)));
        geo.dispose();geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(xyz,3));
        geo.setIndex(new T.BufferAttribute(new Uint16Array(decode(faces)),1));geo.computeVertexNormals();geo.computeBoundingBox();
        const uv=[],color=[],box=geo.boundingBox;
        for(let v=0;v<xyz.length;v+=3){
          const u=(xyz[v]-box.min.x)/Math.max(.001,box.max.x-box.min.x);
          const z=(xyz[v+2]-box.min.z)/Math.max(.001,box.max.z-box.min.z);
          if(cutout)uv.push(u,z);
          else uv.push(.5+xyz[v],(kind==='sakura_ovate'?0:.5)+.5*(.5-xyz[v+2]));
          const rib=.88+.12*Math.exp(-Math.abs(u-.5)*19);
          color.push(rib,rib,rib);
        }
        geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
        geo.setAttribute('color',new T.Float32BufferAttribute(color,3));
      }
      const cells=new Float32Array(ids.length),mesh=new T.InstancedMesh(geo,cutout?material:organic,ids.length);
      for(const [j,i] of ids.entries()){
        const p=i*12, detail=hero.get(i);
        o.position.set(rows.getInt16(p,true)*.001,rows.getInt16(p+2,true)*.001,rows.getInt16(p+4,true)*.001);
        n.x=rows.getInt8(p+8)/127;n.z=rows.getInt8(p+9)/127;n.y=Math.sqrt(Math.max(0,1-n.x*n.x-n.z*n.z));
        const heading=rows.getUint16(p+6,true);
        const angle=(native.bedForms ? (heading&~7)+3.5 : heading)*2*Math.PI/65535;
        o.quaternion.setFromUnitVectors(up,n.normalize()).multiply(yaw.setFromAxisAngle(up,angle));
        const bank = 1-T.MathUtils.smoothstep(Math.abs(Math.hypot((o.position.x+1.8)/4.7,
          (o.position.z-10.1)/3)-1),.08,.38);
        o.scale.setScalar((detail?detail[2]:bytes[p+10])*.001*(1+.36*bank));
        const flags=detail ? detail[3] : native.bedForms ? bytes[p+11]>>5 : 0;
        if(flags&1){o.rotateX(.42);o.position.y+=o.scale.x*.21;o.scale.y*=2.2;}
        o.updateMatrix();mesh.setMatrixAt(j,o.matrix);
        cells[j]=bytes[p+11]&7;
        if(native.bedForms || !cutout){
          const pigment=detail ? detail[1] : (bytes[p+11]>>3)&3;
          tint.set(native.palette[pigment]).multiplyScalar((flags&2) ? .78 : 1);
        } else tint.setRGB(1.14,.79+.12*(i*.61803398875%1),.68);
        mesh.setColorAt(j,tint);
      }
      if(cutout)geo.setAttribute('leafCell',new T.InstancedBufferAttribute(cells,1));
      mesh.name='Autumn fallen '+(kind||(cutout?'leaf bed':form+' bed'));mesh.receiveShadow=true;mesh.computeBoundingSphere();group.add(mesh);
    }
    const beds=group.children.filter(mesh=>mesh.geometry.userData.nearIndices);
    group.userData.updateDetail=eye=>{
      for (const mesh of beds) {
        const near=mesh.boundingSphere.center.distanceToSquared(eye)<100;
        const first=mesh.geometry.userData.nearIndices;
        mesh.geometry.setDrawRange(near?0:first,near?first:mesh.geometry.index.count-first);
      }
    };
    base.dispose();group.userData.count=count;
    return group;
  } catch(error){map?.dispose();detailMap?.dispose();throw error;}
}
