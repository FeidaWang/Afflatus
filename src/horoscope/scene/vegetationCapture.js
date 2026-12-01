// Local capture mode only. Compare two rasterizers of the same animated silhouette,
// so camera travel and actual vertex motion are present in both images.
import {Color,ShaderMaterial,WebGLRenderTarget} from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {leafFamily} from './vegetation.js';

export function vegetationCapture(renderer,scene,camera,foliage) {
  const targets=new Map();
  let previous;
  const canopy=[],fringes=[],reference=new Map(),occluders=new Set();
  scene.traverse(node=>{
    if(node.isMesh && node.layers.isEnabled(4))occluders.add(node.material);
    if(!node.isMesh || !node.layers.isEnabled(1))return;
    if(node.userData.foliageFringe){fringes.push(node);return;}
    const m=node.material;
    if(!reference.has(m)){
      const ref=m.clone();
      ref.onBeforeCompile=m.onBeforeCompile;ref.customProgramCacheKey=m.customProgramCacheKey;
      ref.alphaToCoverage=false;ref.transparent=true;ref.depthWrite=false;ref.forceSinglePass=true;
      reference.set(m,ref);
    }
    canopy.push([node,m]);
  });
  function renderMask(scale,hard,layer=1) {
    const width=renderer.domElement.width*scale,height=renderer.domElement.height*scale;
    const key=width+'x'+height;
    if(!targets.has(key))targets.set(key,new WebGLRenderTarget(width,height,{samples:Math.min(4,renderer.capabilities.maxSamples)}));
    const target=targets.get(key), original=renderer.getRenderTarget(),layers=camera.layers.mask;
    const clear=renderer.getClearColor(new Color()),alpha=renderer.getClearAlpha();
    const before=[foliage.inspection.value,foliage.coverage.value],autoClear=renderer.autoClear;
    const data=new Uint8Array(width*height*4);
    try {
      renderer.setRenderTarget(target);renderer.setClearColor(0,1);
      // Write real opaque garden depth before measuring foliage on the screen.
      renderer.autoClear=false;renderer.clear();camera.layers.set(4);
      for(const m of occluders)m.colorWrite=false;
      renderer.render(scene,camera);
      for(const m of occluders)m.colorWrite=true;
      camera.layers.set(layer);foliage.inspection.value=scale===2?5:1;
      if(scale===2){for(const [node,m] of canopy)node.material=reference.get(m);for(const n of fringes)n.visible=false;}
      foliage.coverage.value=hard?0:1;
      renderer.render(scene,camera);
      renderer.readRenderTargetPixels(target,0,0,width,height,data);
    } finally {
      if(scale===2){for(const [node,m] of canopy)node.material=m;for(const n of fringes)n.visible=true;}
      for(const m of occluders)m.colorWrite=true;
      renderer.autoClear=autoClear;camera.layers.mask=layers;renderer.setRenderTarget(original);renderer.setClearColor(clear,alpha);
      [foliage.inspection.value,foliage.coverage.value]=before;
    }
    return data;
  }
  function mipCoverage() {
    const textures=new Map(),before=renderer.getRenderTarget();
    scene.traverse(n=>{
      const family=leafFamily(n.material?.name||'');
      if(family && n.material.userData.coverageTail)textures.set(family,n.material.map);
    });
    const shader=new ShaderMaterial({
      uniforms:{source:{value:null},tail:{value:null},level:{value:0}},
      vertexShader:'varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:`varying vec2 at;uniform sampler2D source,tail;uniform float level;
        void main(){float raw=textureLod(source,at,level).a;
          float small=smoothstep(.4,1.,exp2(level)*float(textureSize(tail,0).x)/float(textureSize(source,0).x));
          float mean=mix(raw,textureLod(tail,at,max(0.,level-log2(float(textureSize(source,0).x)/float(textureSize(tail,0).x)))).r,small);
          gl_FragColor=vec4(mean,raw,0.,1.);}`,
      depthTest:false,depthWrite:false,toneMapped:false,
    });
    const quad=new FullScreenQuad(shader),target=new WebGLRenderTarget(1,1,{depthBuffer:false}),report={};
    try {
      for(const [name,map] of textures){
        shader.uniforms.source.value=map;shader.uniforms.tail.value=foliage.tailFor(map);
        const levels=[];
        for(let l=0;l<map.mipmaps.length;l++){
          const {width:w,height:h}=map.mipmaps[l];target.setSize(w,h);
          renderer.setRenderTarget(target);shader.uniforms.level.value=l;quad.render(renderer);
          const data=new Uint8Array(w*h*4);renderer.readRenderTargetPixels(target,0,0,w,h,data);
          let sum=0;for(let i=0;i<data.length;i+=4)sum+=data[i];
          levels.push(+(sum/(255*w*h)).toFixed(6));
        }
        report[name]=levels;
      }
      return report;
    } finally {renderer.setRenderTarget(before);target.dispose();quad.dispose();shader.dispose();}
  }
  function temporal(reset=false) {
    if(reset)previous=null;
    const w=renderer.domElement.width,h=renderer.domElement.height;
    const hi=renderMask(2,false),aa=renderMask(1,false),hard=renderMask(1,true);
    const ref=new Uint8Array(w*h),ea=new Int16Array(w*h),eh=new Int16Array(w*h);
    const tileW=128,tileH=90,cols=Math.ceil(w/tileW),nt=cols*Math.ceil(h/tileH);
    const sums=new Float64Array(nt),counts=new Uint32Array(nt);
    let edges=0,sumA=0,sumH=0,sqA=0,sqH=0,spikesA=0,spikesH=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x,j=4*(4*y*w+2*x);
      const v=ref[i]=Math.round((hi[j]+hi[j+4]+hi[j+8*w]+hi[j+8*w+4])*.25);
      ea[i]=aa[i*4]-v;eh[i]=hard[i*4]-v;
      if(!previous || !(v>0 && v<255 || previous.ref[i]>0 && previous.ref[i]<255))continue;
      const a=Math.abs(ea[i]-previous.ea[i]),b=Math.abs(eh[i]-previous.eh[i]);
      const tile=Math.floor(y/tileH)*cols+Math.floor(x/tileW);sums[tile]+=a;counts[tile]++;
      edges++;sumA+=a;sumH+=b;sqA+=a*a;sqH+=b*b;
      if(a>=32)spikesA++;if(b>=32)spikesH++;
    }
    previous={ref,ea,eh};
    let tile=0,peak=0;
    for(let i=0;i<nt;i++)if(counts[i]>200 && sums[i]/counts[i]>peak){tile=i;peak=sums[i]/counts[i];}
    const tileX=tile%cols*tileW,tileY=Math.floor(tile/cols)*tileH;
    const hotspot=[tileX,Math.max(0,h-tileY-tileH),Math.min(tileW,w-tileX),Math.min(tileH,h-tileY)];
    return {edges,hotspot,aa:[sumA,sqA,spikesA],hard:[sumH,sqH,spikesH]};
  }
  return {temporal,mipCoverage,dispose(){for(const t of targets.values())t.dispose();for(const m of reference.values())m.dispose();}};
}
