import * as T from 'three';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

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
    base.setIndex([...indices,0,3,2,2,3,5]);base.setDrawRange(0,indices.length);
    const sectors=new Map(), group=new T.Group(),up=new T.Vector3(0,1,0);
    const organic=new T.MeshStandardMaterial({name:'Native fallen leaves',color:0xffffff,roughness:.84,
      vertexColors:true,side:T.DoubleSide,map:detailMap,bumpMap:detailMap,bumpScale:.00035});
    organic.onBeforeCompile=s=>{
      s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',
        'diffuseColor.rgb*=mix(.68,1.6,texture2D(map,vMapUv).r);')
        .replace('#include <bumpmap_pars_fragment>',T.ShaderChunk.bumpmap_pars_fragment.replaceAll('.x;', '.g;'));
    };
    for(let i=0;i<count;i++) {
      const p=i*12,x=rows.getInt16(p,true)*.001,z=rows.getInt16(p+4,true)*.001;
      const k=(hero.has(i)?'hero'+hero.get(i)[0]:'bed')+'/'+Math.floor(x/6)+'/'+Math.floor(z/6);
      if(!sectors.has(k))sectors.set(k,[]);
      sectors.get(k).push(i);
    }
    const o=new T.Object3D(),n=new T.Vector3(),yaw=new T.Quaternion(),tint=new T.Color();
    for(const ids of sectors.values()){
      const settings=hero.get(ids[0]);
      const kind=settings && native.kinds[settings[0]],cutout=!kind || kind.startsWith('maple_');
      let geo=base.clone();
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
        o.quaternion.setFromUnitVectors(up,n.normalize()).multiply(yaw.setFromAxisAngle(up,rows.getUint16(p+6,true)*2*Math.PI/65535));
        const bank = 1-T.MathUtils.smoothstep(Math.abs(Math.hypot((o.position.x+1.8)/4.7,
          (o.position.z-10.1)/3)-1),.08,.38);
        o.scale.setScalar((detail?detail[2]:bytes[p+10])*.001*(1+.36*bank));
        if(detail && (detail[3]&1)){o.rotateX(.24);o.position.y+=o.scale.x*.12;o.scale.y*=2.2;}
        o.updateMatrix();mesh.setMatrixAt(j,o.matrix);
        cells[j]=bytes[p+11]&7;
        if(cutout)tint.setRGB(1.14,.79+.12*(i*.61803398875%1),.68);
        else tint.set(native.palette[detail[1]]).multiplyScalar((detail[3]&2) ? .63 : .98);
        mesh.setColorAt(j,tint);
      }
      if(cutout)geo.setAttribute('leafCell',new T.InstancedBufferAttribute(cells,1));
      mesh.name='Autumn fallen '+(kind||'leaf bed');mesh.receiveShadow=true;mesh.computeBoundingSphere();group.add(mesh);
    }
    const beds=group.children.filter(mesh=>mesh.name==='Autumn fallen leaf bed');
    group.userData.updateDetail=eye=>{
      for (const mesh of beds) {
        const near=mesh.boundingSphere.center.distanceToSquared(eye)<100;
        mesh.geometry.setDrawRange(near?0:indices.length,near?indices.length:6);
      }
    };
    base.dispose();group.userData.count=count;
    return group;
  } catch(error){map?.dispose();detailMap?.dispose();throw error;}
}
