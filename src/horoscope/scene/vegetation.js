import * as T from 'three';

const nativeNames={maple:/momiji_leaf/,sakura:/sakura_foliage/,pine:/pine_needles/,
  cedar:/cedar_needles/,shrub:/understory|azalea_shell|take_leaves/};
export function leafFamily(name) {
  if (/^M1_(maple|sakura|pine|cedar|shrub)$/.test(name)) return name.slice(3);
  if (name==='M5_litter') return 'litter';
  return Object.keys(nativeNames).find(f=>nativeNames[f].test(name));
}

export function windVertex(source, branch, family) {
  return 'uniform float windTime,windStrength;\n'+source.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    mat4 treeToWorld=modelMatrix;
    #ifdef USE_INSTANCING
      treeToWorld=modelMatrix*instanceMatrix;
    #endif
    vec3 p=(treeToWorld*vec4(position,1.)).xyz;
    float high=smoothstep(.7,5.,p.y);
    float breeze=sin(.87*windTime+dot(p.xz,vec2(.44,.18)))+.34*sin(1.47*windTime+p.z*.64);
    float flex=${branch?'smoothstep(.40,1.65,length(position.xz))':'1.'};
    vec3 shift=vec3(.032,.003,.012)*breeze*high*flex;
    ${family?`float tip=smoothstep(.06,.84,fract(uv.y));
    float tremor=sin(4.8*windTime+dot(p,vec3(2.3,3.4,1.2)));
    shift+=vec3(.003,.006,.004)*tip*tremor;`:''}
    transformed+=inverse(mat3(treeToWorld))*shift*windStrength;
  `);
}

function tailTexture(data,width,height) {
  const tex=new T.DataTexture(data,width,height,T.RedFormat);
  tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  let values=Float32Array.from(data),w=width,h=height;
  while(true){
    tex.mipmaps.push({data:Uint8Array.from(values,Math.round),width:w,height:h});
    if(w===1 && h===1)break;
    const sx=Math.min(w,2),sy=Math.min(h,2),next=new Float32Array(w*h/(sx*sy));
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)next[Math.floor(y/sy)*(w/sx)+Math.floor(x/sx)]+=values[y*w+x]/(sx*sy);
    values=next;w/=sx;h/=sy;
  }
  tex.generateMipmaps=false;tex.needsUpdate=true;
  return tex;
}
export function createFoliage(renderer,strength) {
  const clock={value:0}, wind={value:0}, transmission={value:1}, coverage={value:1};
  const gl=renderer.getContext(), samples=gl.getParameter(gl.SAMPLES);
  const tails=new Map(),inspection={value:0};
  function apply(material,branch=false,fringe=false) {
    const family=leafFamily(material.name);
    if(!family && !branch)return;
    const litter=family==='litter';
    let tail;
    if(material.userData.coverageTail) {
      const {data,size}=material.userData.coverageTail;
      const bytes=typeof data==='string'?Uint8Array.from(atob(data),c=>c.charCodeAt(0)):data;
      if(!tails.has(material.map))tails.set(material.map,tailTexture(bytes,...size));
      tail=tails.get(material.map);
    }
    const distant=Boolean(material.userData.distantCrown);
    const split=Boolean(tail && !distant && !litter && samples>1);
    if(family) {
      material.side=T.DoubleSide;
      material.alphaToCoverage=samples>1 && !fringe && !distant;
      material.alphaTest=material.alphaTest||.38;
      // Full covered samples write real depth. A separate fringe draw blends
      // the residual on samples that weren't claimed by the core at this depth.
      material.transparent=distant || (split ? fringe : samples>1);
      if(distant)material.depthWrite=false;
      if(fringe){material.depthWrite=false;material.depthFunc=T.LessDepth;}
      material.forceSinglePass=true;
      if(material.normalScale)material.normalScale.setScalar(.63);
    }
    const before=material.onBeforeCompile,key=material.customProgramCacheKey();
    material.customProgramCacheKey=()=>key+'-M5-'+(family||'limb')+'-'+Boolean(tail)+'-'+split+'-'+fringe+'-'+distant;
    material.onBeforeCompile=(s,renderer)=>{
      before.call(material,s,renderer);
      Object.assign(s.uniforms,{windTime:clock,windStrength:wind,leafTransmission:transmission,leafCoverage:coverage});
      if(!litter) {
        s.vertexShader=windVertex(s.vertexShader,branch,Boolean(family));
      } else {
        s.uniforms.atlasCells={value:material.userData.atlasCells};
        s.vertexShader='attribute float leafCell; uniform vec4 atlasCells[6];\n'+s.vertexShader.replace('#include <uv_vertex>',`
          #include <uv_vertex>
          // Cells in the top row of the original atlas. The KTX2 contains only this row.
          vec4 cell=atlasCells[int(leafCell)];
          vMapUv=mix(cell.xy,cell.zw,vMapUv);
        `);
      }
      if(import.meta.env.DEV && import.meta.env.MODE==='scene-capture'){
        s.uniforms.foliageInspection=inspection;
        s.fragmentShader='uniform float foliageInspection;\n'+s.fragmentShader.replace('#include <dithering_fragment>',`
          #include <dithering_fragment>
          if(foliageInspection==1. || foliageInspection==5.)gl_FragColor.rgb=vec3(1.);
          ${family==='maple'?`if(foliageInspection==2.)gl_FragColor.rgb=vec3(1.);
          if(foliageInspection==3.)gl_FragColor.rgb=vec3(0.);
          if(foliageInspection==4.)gl_FragColor.rgb=vec3(gl_FrontFacing?1.:0.);`:''}
        `);
      }
      if(!family)return;
      const needles=family==='cedar'||family==='pine';
      if(needles)s.fragmentShader=s.fragmentShader.replace('#include <lights_physical_fragment>',`
        #include <lights_physical_fragment>
        material.diffuseColor*=${family==='cedar'?'vec3(.26,.26,.295)':'vec3(.49,.50,.53)'};
        material.specularColor*=.24;
        material.roughness=max(.78,material.roughness);
      `);
      const legacyCut=material.alphaTest.toFixed(3);
      s.fragmentShader='uniform float leafTransmission,leafCoverage;\n'+s.fragmentShader;
      if(tail) {
        s.uniforms.coverageTail={value:tail};
        s.fragmentShader='uniform sampler2D coverageTail;\n'+s.fragmentShader;
      }
      s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
        vec2 dx=dFdx(vMapUv),dy=dFdy(vMapUv);
        vec2 a=.25*(dx+dy),b=.25*(dx-dy);
        float area=diffuseColor.a;
        if(area>.005 && area<.995)area=.25*(textureGrad(map,vMapUv+a,dx,dy).a+textureGrad(map,vMapUv-a,dx,dy).a+
          textureGrad(map,vMapUv+b,dx,dy).a+textureGrad(map,vMapUv-b,dx,dy).a);
        ${tail?`vec2 footprint=fwidth(vMapUv)*vec2(textureSize(coverageTail,0));
          float small=smoothstep(.4,1.,max(footprint.x,footprint.y));
          if(small>0.)area=mix(area,texture2D(coverageTail,vMapUv).r,small);`:
          `area=smoothstep(${legacyCut}-.12,${legacyCut}+.12,area);`}
        ${family==='cedar' && distant?`
          // The exterior LOD keeps one card for several overlapping sprays.
          // Combine their transmittance before compositing the filtered area.
          area=1.-(1.-area)*(1.-area);`:''}
        if(leafCoverage<.5)area=step(${legacyCut},diffuseColor.a);
        ${import.meta.env.DEV && import.meta.env.MODE==='scene-capture'?`
        if(foliageInspection==5.){diffuseColor.a=area;if(area<=.001)discard;}else`:''}
        {
        ${distant?`
          // Matching MSAA masks on overlapping distant sprays leave a regular
          // pinhole pattern. Composite the filtered area through the tree depth.
          diffuseColor.a=area;
          if(area<=.001)discard;
        `:split?`
          float core=floor(area*${samples.toFixed(1)}+.00001)/${samples.toFixed(1)};
          diffuseColor.a=${fringe?'(area-core)/max(1.-core,.00001)':'core'};
          if(diffuseColor.a<=.001)discard;
        `:`
          #ifdef ALPHA_TO_COVERAGE
            diffuseColor.a=sqrt(area);
            if(area<.001)discard;
          #else
            if(area<.38)discard; diffuseColor.a=1.;
          #endif
        `}
        }
      `);
      if(litter)return;
      s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_maps>',`
        // Construct the tangent frame on the authored side; flip the entire
        // perturbed sheet normal exactly once for a back-facing fragment.
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 sheet=normalize(vNormal);
          #ifdef USE_TANGENT
            mat3 leafFrame=mat3(normalize(vTangent),normalize(vBitangent),sheet);
          #else
            mat3 leafFrame=getTangentFrame(-vViewPosition,sheet,vNormalMapUv);
          #endif
          vec3 relief=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;
          normal=normalize(leafFrame*vec3(relief.xy*normalScale,relief.z))*faceDirection;
        #endif
      `).replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        vec3 through=vec3(0.);
        #if NUM_HEMI_LIGHTS > 0
          ${needles?`reflectedLight.indirectDiffuse += hemisphereLights[0].skyColor *
            ${family==='cedar' && tail?'.26*max(material.diffuseColor,vec3(.049,.051,.052))':'.205*max(material.diffuseColor,vec3(.024))'};`:''}
          float openSky=.26+.74*(.5+.5*dot(-normal,hemisphereLights[0].direction));
          through+=hemisphereLights[0].skyColor*openSky*.36;
        #endif
        #if NUM_DIR_LIGHTS > 0
          vec3 toLight=directionalLights[0].direction;
          float back=max(0.,dot(-normal,toLight));
          float forward=pow(max(0.,dot(-toLight,normalize(vViewPosition))),2.);
          through+=directionalLights[0].color*back*(.35+.85*forward);
        #endif
        reflectedLight.indirectDiffuse+=leafTransmission*through*material.diffuseColor*
          ${family==='maple'?'vec3(1.10,.67,.13)':needles?'vec3(.13,.16,.12)':'vec3(.85,1.15,.70)'};
      `);
    };
  }
  return {apply,clock,wind,coverage,transmission,inspection,samples,tailFor:map=>tails.get(map),setStrength(v){strength=Number.isFinite(v)?Math.max(0,v):1;},
    update(time,reduced){clock.value=time;wind.value=reduced?0:strength;},
    dispose(){for(const t of tails.values())t.dispose();}};
}
