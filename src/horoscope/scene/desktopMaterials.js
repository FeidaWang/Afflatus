import { LatheGeometry, MeshPhysicalMaterial, MeshStandardMaterial, ShaderChunk, Uint8BufferAttribute, Vector2 } from 'three';

// Preserve the GLB's texture transforms, normals, UV1 and bake-page metadata.
export function lacquerMaterial(source) {
  const lacquer = new MeshPhysicalMaterial();
  MeshStandardMaterial.prototype.copy.call(lacquer, source);
  lacquer.defines.PHYSICAL = '';
  lacquer.clearcoat = .95;
  lacquer.clearcoatRoughness = .16;
  lacquer.clearcoatNormalMap = source.normalMap;
  lacquer.clearcoatNormalScale.set(.22,.22);
  return lacquer;
}

function moss(shader, field) {
  shader.uniforms.mossField = {value:field};
  const lookup=`varying vec3 patchPosition; uniform sampler2D mossField;
    vec3 fieldAt(vec2 p) {
      vec2 low=vec2(-9.,-4.), high=vec2(9.,26.);
      vec2 uv=.12*clamp((p-vec2(-26.,-16.))/(low-vec2(-26.,-16.)),0.,1.);
      uv+=vec2(.76,.78)*clamp((p-low)/(high-low),0.,1.);
      uv+=vec2(.12,.10)*clamp((p-high)/(vec2(26.,32.)-high),0.,1.);
      return texture2D(mossField,vec2(uv.x,1.-uv.y)).rgb;
    }
  `;
  shader.vertexShader=lookup+shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    patchPosition=(modelMatrix*vec4(transformed,1.)).xyz;
    float delta=fieldAt(patchPosition.xz).b*.48-.18-patchPosition.y;
    float lowland=1.-smoothstep(.14,.18,abs(patchPosition.y));
    delta=clamp(delta,-.020,.045)*lowland;
    transformed+=inverse(mat3(modelMatrix))*vec3(0.,delta,0.);
    patchPosition.y+=delta;
  `);
  shader.fragmentShader = lookup + shader.fragmentShader
    .replace('#include <map_fragment>', `
      vec3 eye=normalize(cameraPosition-patchPosition);
      vec2 ray=eye.xz/max(.22,eye.y);
      float lowland=1.-smoothstep(.14,.18,abs(patchPosition.y));
      vec2 surface=patchPosition.xz;
      for(int i=0;i<2;i++) {
        float rise=clamp(fieldAt(surface).b*.48-.18-patchPosition.y,-.020,.045);
        surface=patchPosition.xz+ray*rise*lowland*finishStrength;
      }
      vec3 field=fieldAt(surface);
      float height=texture2D(roughnessMap,vRoughnessMapUv).r;
      vec2 shift=(surface-patchPosition.xz)/1.6+ray*(height-.32)*.007*finishStrength;
      vec2 tuftUv=vMapUv+shift;
      vec3 fibre=texture2D(map,tuftUv).rgb;
      float tuft=texture2D(roughnessMap,vRoughnessMapUv*.47+shift).r;
      vec2 rg=field.rg*.22;
      // Reconstruct blue from the native wet moss, autumn crowns and bare soil pigments.
      float blue=max(.006,dot(rg,vec2(.324,.072))-.004+.282*max(0.,rg.x-.8*rg.y));
      vec3 autumn=vec3(rg,blue)*vec3(2.04,1.52,1.83);
      // Bright, straw-coloured ground in the source field is bare soil.
      // Reserve the moss fibre lift for the greener, darker pigment.
      float paleSoil=smoothstep(.40,.70,field.g)*smoothstep(.60,.82,rg.x/max(.002,rg.y));
      autumn*=mix(vec3(1.),vec3(.35,.57,.90),paleSoil);
      float earth=smoothstep(.80,1.27,rg.x/max(.002,rg.y));
      float shelter=(1.-smoothstep(.03,.26,eye.y))*(1.-smoothstep(.14,.60,tuft));
      autumn*=1.-.19*shelter*finishStrength;
      float relief=mix(.94,1.08,smoothstep(.12,.65,tuft));
      diffuseColor.rgb*=autumn*mix(1.,relief,finishStrength*(1.-earth))*clamp(.84+1.45*dot(fibre,vec3(.21,.72,.07)),.85,1.24);
    `)
    // Broad autumn colour supersedes the coarse per-vertex sample of the same field.
    .replace('#include <color_fragment>', '')
    .replace('#include <normal_fragment_maps>', `
      vec3 tile=texture2D(normalMap,vNormalMapUv+shift).xyz*2.-1.;
      float hx=fieldAt(surface+vec2(.075,0.)).b, lx=fieldAt(surface-vec2(.075,0.)).b;
      float hz=fieldAt(surface+vec2(0.,.075)).b, lz=fieldAt(surface-vec2(0.,.075)).b;
      vec3 mound=normalize(mat3(viewMatrix)*vec3((lx-hx)*3.2,1.,(lz-hz)*3.2));
      vec3 reliefNormal=tbn*vec3(tile.xy*.70,tile.z)+lowland*(mound-nonPerturbedNormal);
      normal=normalize(mix(nonPerturbedNormal,normalize(reliefNormal),finishStrength));
      float hollow=max(0.,(hx+lx+hz+lz)*.25-field.b)*.48;
      diffuseColor.rgb*=1.-finishStrength*lowland*clamp(hollow*13.,0.,.27);
    `)
    .replace('#include <lights_physical_fragment>', `
      #include <lights_physical_fragment>
      material.roughness=.96;
      material.specularColor=vec3(.009);
      material.specularF90=.09;
    `);
}

function granite(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
    vec2 mineral=texture2D(roughnessMap,vRoughnessMapUv).rg;
    float pocket=texture2D(roughnessMap,vRoughnessMapUv*.31).r;
    float wet=finishStrength*(1.-smoothstep(.30,.63,pocket*.63+mineral.r*.37));
    float roughnessFactor=mix(clamp(mineral.g+.14,.52,.94),.14+.12*mineral.g,wet);
    diffuseColor.rgb*=mix(1.25,.82,wet);
  `).replace('#include <normal_fragment_maps>', ShaderChunk.normal_fragment_maps.replace(
    'mapN.xy *= normalScale;', 'mapN.xy *= normalScale * mix(1.,.26,wet);'));
}

function lacquer(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    #include <map_fragment>
    // Pigment beneath the worn varnish is still vermilion.
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.23,.044,.032),.43);
  `).replace('#include <lights_physical_fragment>', `
    #include <lights_physical_fragment>
    float wear=smoothstep(.19,.55,texture2D(roughnessMap,vRoughnessMapUv).r);
    material.clearcoat*=.65*finishStrength*(1.-wear);
    material.clearcoatRoughness=mix(material.clearcoatRoughness,.67,wear);
    material.roughness=mix(.42,.84,wear);
  `);
}

// Each surviving sugi quad stands in for a cluster of fine sprays. Widen
// it around its own diagonal midpoint so branch tiers keep their spacing.
// The two triangles can occur anywhere in the Draco index buffer.
export function widenCedarSprays(geometry, scale) {
  const {position, uv} = geometry.attributes;
  const expanded = position.clone();
  const indices = geometry.index;
  for (let i = 0; i < indices.count; i += 3) {
    const corners = [indices.getX(i), indices.getX(i+1), indices.getX(i+2)];
    let longest = -1, cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) {
      const a = corners[k], b = corners[(k+1)%3];
      const d = (uv.getX(a)-uv.getX(b))**2 + (uv.getY(a)-uv.getY(b))**2;
      if (d <= longest) continue;
      longest = d;
      cx = (position.getX(a)+position.getX(b))*.5;
      cy = (position.getY(a)+position.getY(b))*.5;
      cz = (position.getZ(a)+position.getZ(b))*.5;
    }
    for (const v of corners) expanded.setXYZ(v,
      cx+(position.getX(v)-cx)*scale, cy+(position.getY(v)-cy)*scale, cz+(position.getZ(v)-cz)*scale);
  }
  geometry.setAttribute('position',expanded);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

// Reduce the broad pine silhouette while keeping twig tips and UV seams
// connected. Vertices split by UV or normals get the same displacement.
export function refineTrunk(geometry) {
  const pos=geometry.getAttribute('position'),normal=geometry.getAttribute('normal');
  const index=geometry.index.array, groups=new Map(), vertices=[];
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),key=[x,y,z].join('/');
    let entry=groups.get(key);
    if(!entry){entry={x,y,z,nx:0,ny:0,nz:0,edge:Infinity};groups.set(key,entry);}
    entry.nx+=normal.getX(i);entry.ny+=normal.getY(i);entry.nz+=normal.getZ(i);
    vertices.push(entry);
  }
  for(let i=0;i<index.length;i+=3)for(let j=0;j<3;j++){
    const a=vertices[index[i+j]],b=vertices[index[i+(j+1)%3]];
    const d=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
    if(d>0){a.edge=Math.min(a.edge,d);b.edge=Math.min(b.edge,d);}
  }
  for(let i=0;i<pos.count;i++){
    const p=vertices[i],k=Math.min(.022,.16*p.edge)/Math.max(1,Math.hypot(p.nx,p.ny,p.nz));
    pos.setXYZ(i,p.x-k*p.nx,p.y-k*p.ny,p.z-k*p.nz);
  }
  pos.needsUpdate=true;geometry.computeBoundingSphere();
}

// The exported shade devotes most angular samples to the inscription panel.
// Revolve its vertical stations before cloning it for the twelve lanterns.
export function washiShell(source) {
  const stations = new Map();
  const position = source.getAttribute('position'), ao = source.getAttribute('_m2ao');
  for (let i=0; i<position.count; i++) {
    const mm = Math.round(position.getY(i)*1000);
    const row = stations.get(mm) ?? {samples:0, occlusion:0, radius:0};
    row.radius = Math.max(row.radius,Math.hypot(position.getX(i),position.getZ(i)));
    row.occlusion += ao.getX(i);
    row.samples++;
    stations.set(mm,row);
  }
  const heights = [...stations.keys()].sort((a,b)=>a-b);
  const bottom = heights[0], height = heights.at(-1)-bottom;
  const profile = heights.map(mm=>{
    // Follow the exported meridian between the collars and the fifteen M0 hoops.
    const ribDistance = Math.abs((mm+416)-18*Math.round((mm+416)/18));
    const fold = mm>=-419 && mm<=-161 ? .00035*Math.exp(-.5*(ribDistance/1.6)**2) : 0;
    return new Vector2(stations.get(mm).radius+fold,mm/1000);
  });
  const shell = new LatheGeometry(profile,44);
  const uv = shell.getAttribute('uv'), ambient = new Uint8Array(uv.count);
  for (let i=0; i<uv.count; i++) {
    const mm = heights[i%heights.length], row = stations.get(mm);
    uv.setY(i,1-(mm-bottom)/height);
    ambient[i] = Math.round(255*row.occlusion/row.samples);
  }
  shell.setAttribute('_m2ao',new Uint8BufferAttribute(ambient,1,true));
  return shell;
}

// Use the paper's actual meridian and angular vertices so the ink stays
// coincident with the folds when seen from the side during the ascent.
export function washiInscription(shell) {
  const {points,segments} = shell.parameters;
  const centerY = -.285, size = .16;
  const step = 2*Math.PI/segments;
  const belly = Math.max(...points.map(p=>p.x));
  const sectors = Math.ceil(size/(2*belly*step));
  const start = points.findIndex(p=>p.y>=centerY-size/2)-1;
  const end = points.findIndex(p=>p.y>=centerY+size/2);
  const rows = points.slice(start,end+1);
  const patch = new LatheGeometry(rows,sectors*2,Math.PI-sectors*step,2*sectors*step);
  const uv = patch.getAttribute('uv');
  for(let i=0; i<uv.count; i++) {
    const sector = Math.floor(i/rows.length)-sectors;
    uv.setXY(i,.5+sector*step*belly/size,.5+(rows[i%rows.length].y-centerY)/size);
  }
  return patch;
}

function paper(shader) {
  shader.vertexShader = 'varying vec3 wickOffset, shellNormal;\n' + shader.vertexShader
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      wickOffset=position-vec3(0.,-.29,0.);
      shellNormal=normal;`);
  shader.fragmentShader = 'varying vec3 wickOffset, shellNormal;\n' + shader.fragmentShader
    .replace('#include <map_fragment>', `
      #include <map_fragment>
      float rib=texture2D(roughnessMap,vRoughnessMapUv).r;
      // The hoop blocks the wick more strongly than light reflected off the paper.
      diffuseColor.rgb *= 1.+.20*smoothstep(.06,.88,rib);
    `)
    .replace('#include <emissivemap_fragment>', `
      vec3 sheet=texture2D(map,vMapUv).rgb;
      float incident=abs(dot(normalize(wickOffset),normalize(shellNormal)));
      float flux=.020/max(.007,dot(wickOffset,wickOffset))*(.50+.50*incident);
      float mu=abs(dot(nonPerturbedNormal,normalize(vViewPosition)));
      float transmission=exp(-.14/max(.20,mu))*(1.-.53*smoothstep(.06,.88,rib));
      totalEmissiveRadiance=emissive*mix(vec3(1.),sheet,.27)*flux*transmission;
    `);
}

function worldHeight(shader) {
  shader.vertexShader='varying float heightInGarden;\n'+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\n heightInGarden=(modelMatrix*vec4(transformed,1.)).y;');
  shader.fragmentShader='varying float heightInGarden;\n'+shader.fragmentShader;
}

function bamboo(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
    vec3 fibre=texture2D(map,vMapUv).rgb;
    diffuseColor.rgb*=vec3(.24,.135,.061)*(.75+1.5*fibre);
  `);
}

function timber(shader) {
  worldHeight(shader);
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    // MasterGrain's cross-board coordinate retains the starting grain of each member.
    vec2 grainUv=vMapUv*vec2(1.,.68);
    vec3 grain=texture2D(map,grainUv).rgb;
    diffuseColor.rgb*=mix(vec3(.050,.030,.011),grain*vec3(.86,.99,.82),.43);
  `).replace('#include <normal_fragment_maps>',ShaderChunk.normal_fragment_maps
    .replace('vNormalMapUv','vNormalMapUv*vec2(1.,.68)'))
    .replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      #ifdef USE_LIGHTMAP
        float lowerBoard=(1.-smoothstep(.80,1.55,heightInGarden))*
          (1.-smoothstep(.35,.7,abs(dot(nonPerturbedNormal,viewMatrix[1].xyz))));
        // Rough sheltered joinery sees only a small part of the environment.
        float sheltered=smoothstep(2.40,2.86,heightInGarden);
        reflectedLight.indirectDiffuse*=mix(1.,.82,smoothstep(2.73,3.05,heightInGarden));
        reflectedLight.indirectDiffuse+=.48*sheltered*material.diffuseColor*(transport-sky)*surfaceExposure;
        reflectedLight.indirectDiffuse+=lowerBoard*material.diffuseColor*(.72*(transport-sky)+1.48*sky)*surfaceExposure;
      #endif
    `);
}

function roof(shader) {
  worldHeight(shader);
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    vec2 roofUv=vMapUv*.4;
    vec2 bark=texture2D(roughnessMap,roofUv).rg;
    float course=fract(heightInGarden/.075+(bark.r-.38)*.12);
    float aa=max(fwidth(heightInGarden/.075),.015);
    float lip=(1.-smoothstep(.035,.035+aa,course))* (1.-smoothstep(.12,.40,aa));
    diffuseColor.rgb*=mix(texture2D(map,roofUv).rgb,vec3(.020,.011,.006),.38)*mix(1.10,.91,lip);
  `).replace('#include <normal_fragment_maps>', `
    vec3 ridges=texture2D(normalMap,roofUv).rgb*2.-1.;
    normal=normalize(tbn*vec3(ridges.xy*.90,ridges.z));
    vec3 roofUp=viewMatrix[1].xyz;
    vec3 pitch=roofUp-nonPerturbedNormal*dot(roofUp,nonPerturbedNormal);
    normal=normalize(normal+.23*lip*pitch);
    diffuseColor.rgb*=mix(vec3(1.),vec3(2.7,3.4,4.1),smoothstep(.25,.85,dot(roofUp,nonPerturbedNormal)));
  `);
}

const finishes = {moss, granite, lacquer, paper, timber, trim:timber, roof};

// Run after the UV1/vertex-AO hook, including on each independent cloned paper.
export function applyFinish(material, field, probes) {
  const family = material.name.split('~')[0].replace(/^M1_/,'');
  const finish = material.userData.bambooFence ? bamboo : finishes[family];
  if (!finish) return;
  const baked = material.onBeforeCompile;
  const baseKey = material.customProgramCacheKey();
  material.customProgramCacheKey = () => baseKey + '-M4-' + (material.userData.bambooFence ? 'bamboo' : family);
  material.onBeforeCompile = (shader, renderer) => {
    baked.call(material,shader,renderer);
    finish(shader,field);
    // Keep the near field clear; local lantern haze is integrated separately.
    shader.vertexShader=shader.vertexShader.replace('#include <fog_vertex>',`
      #include <fog_vertex>
      #ifdef USE_FOG
        vFogDepth=max(0.,vFogDepth-8.);
      #endif
    `);
    if (import.meta.env.DEV && import.meta.env.MODE === 'scene-capture') {
      const settings = probes[family] ??= {strength:{value:1}, mask:{value:0}};
      shader.uniforms.finishStrength=settings.strength;
      shader.uniforms.finishMask=settings.mask;
      shader.fragmentShader='uniform float finishStrength,finishMask;\n'+shader.fragmentShader;
      const diagnostic = {lacquer:'wear',granite:'wet'}[family];
      if (diagnostic) shader.fragmentShader=shader.fragmentShader.replace('#include <dithering_fragment>',
        `#include <dithering_fragment>\n if(finishMask>.5) gl_FragColor=vec4(vec3(${diagnostic}),1.);`);
    } else shader.fragmentShader='#define finishStrength 1.0\n'+shader.fragmentShader;
  };
}
