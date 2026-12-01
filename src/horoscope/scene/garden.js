import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import layout from './layout.json';
import pondOutline from './pond.json';
import { inscription, makeAstrolabe } from './astrolabe.js';

const ROOT = '/horoscope-scene/';
const v = (x,y,z) => new THREE.Vector3(x,y,z);
const track = points => new THREE.CatmullRomCurve3(points.map(p=>v(...p)));
const {gate, eaves, rise} = layout.shots;
const eye = track([[1.4,2.7,-11.5],gate.eye,[2.8,1.75,8],[.4,1.7,17.1],eaves.eye,[-5.56,1.83,22.4],[-5.6,3.3,21],rise.eye]);
const aim = track([[0,2.5,2],gate.aim,[.4,1.6,20],[-3.5,2.1,24],eaves.aim,[-5.6,1.98,24.38],[-5.6,6.1,26],rise.aim]);
const stops = {opening:1, form:4, sky:7};

// Dusk and distant mountain silhouettes surround the finite garden on every side.
function makeSky(texture) {
  const material = new THREE.ShaderMaterial({
    side:THREE.BackSide, depthWrite:false, fog:false,
    uniforms:{galaxy:{value:texture}, night:{value:0}},
    vertexShader:`varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D galaxy;uniform float night;varying vec3 dir;
      float ridge(vec2 p,float k){
        float a=atan(p.y,p.x);
        return .041*sin(a*12.+k)+.019*sin(a*21.-k)+.008*sin(a*47.+k)+.002*sin(a*142.);
      }
      float specks(vec2 uv){
        vec2 grid=uv*vec2(1750.,875.);
        float seed=fract(sin(dot(floor(grid),vec2(127.1,311.7)))*43758.5453);
        float dist=length(fract(grid)-.5);
        return step(.989,seed)*exp(-dist*dist*27.)*smoothstep(.989,1.,seed);
      }
      void main(){
        vec3 d=normalize(dir); float h=d.y;
        float band=exp(-abs(h-.045)*5.);
        vec3 dusk=mix(vec3(.018,.030,.072),vec3(.34,.206,.17),band);
        float glow=exp(-distance(d,normalize(vec3(.50,.10,.85)))*4.);
        dusk+=vec3(.43,.25,.10)*glow;
        vec2 uv=vec2(.5+atan(d.z,d.x)/6.283185,.5+asin(clamp(d.y,-1.,1.))/3.141593);
        vec3 stars=texture2D(galaxy,uv).rgb+vec3(.72,.80,1.)*specks(uv);
        vec3 col=mix(dusk+stars*.12,vec3(.009,.016,.035)+stars*.72,night);
        col=mix(col,mix(vec3(.26,.23,.24),vec3(.03,.04,.07),night),1.-smoothstep(.075+ridge(d.xz,1.),.078+ridge(d.xz,1.),h));
        col=mix(col,mix(vec3(.13,.16,.19),vec3(.018,.026,.043),night),1.-smoothstep(.037+ridge(d.xz,4.),.039+ridge(d.xz,4.),h));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(85,48,30),material);
  dome.renderOrder=-5;
  return dome;
}

function release(root) {
  const resources = new Set();
  root.traverse(obj=>{
    if(obj.geometry) resources.add(obj.geometry);
    for(const material of [obj.material].flat().filter(Boolean)){
      resources.add(material);
      for(const value of Object.values(material)) if(value?.isTexture) resources.add(value);
    }
  });
  resources.forEach(resource=>resource.dispose());
}

function useDesktopAssets(renderer) {
  if (innerWidth < 650 || navigator.connection?.saveData) return false;
  if (navigator.deviceMemory <= 4 || navigator.hardwareConcurrency <= 4) return false;
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
  return renderer.capabilities.maxTextureSize >= 4096 && !/swiftshader|llvmpipe|software rasterizer/i.test(gpu);
}

export async function createGarden(host) {
  const renderer = new THREE.WebGLRenderer({antialias:true,powerPreference:'low-power'});
  const canvas = renderer.domElement;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(layout.verticalFov,1,.045,105);
  let lighting;
  async function loadModels(desktop) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const decoders = desktop ? await import('./desktopTextures.js') : null;
    const textures = decoders?.createTextureLoader(renderer);
    const geometry = decoders?.createGeometryLoader();
    if (desktop) loader.setKTX2Loader(textures).setDRACOLoader(geometry);
    try {
      const suffix = desktop ? '_desktop.glb' : '.glb';
      const result = await Promise.allSettled(['garden','hall','lantern','cedar']
        .map(name => loader.loadAsync(ROOT + name + suffix)));
      const failure = result.find(item => item.status === 'rejected');
      if (failure) {
        for (const item of result) if (item.status === 'fulfilled') release(item.value.scene);
        throw failure.reason;
      }
      const models = result.map(item => item.value);
      if (desktop) {
        try {
          const { loadDesktopLighting } = await import('./desktopLighting.js');
          lighting = await loadDesktopLighting(textures, ROOT + 'lightmaps/', models);
        } catch (error) {
          models.forEach(model => release(model.scene));
          throw error;
        }
      }
      return models;
    } finally {
      textures?.dispose();
      geometry?.dispose();
    }
  }

  let desktop = useDesktopAssets(renderer);
  let models, galaxy;
  try {
    if (desktop) {
      try { models = await loadModels(true); }
      catch (error) {
        console.warn('Desktop garden unavailable', error);
        desktop = false;
      }
    }
    models ??= await loadModels(false);
    galaxy = await new THREE.TextureLoader().loadAsync(ROOT+'milky-way.webp');
  } catch (error) {
    lighting?.dispose();
    models?.forEach(model => release(model.scene));
    renderer.dispose(); renderer.forceContextLoss();
    throw error;
  }
  const [grounds,hall,paper,cedar] = models;
  if (desktop) {
    const anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy());
    for (const model of models) model.scene.traverse(node => {
      if (!node.isMesh) return;
      for (const texture of [node.material.map,node.material.normalMap,node.material.roughnessMap]) {
        if (texture) texture.anisotropy = anisotropy;
      }
    });
  }
  galaxy.colorSpace=THREE.SRGBColorSpace;
  const dome = makeSky(galaxy);
  scene.add(dome,grounds.scene,hall.scene);
  scene.fog = new THREE.FogExp2(0xa79aa2,.022);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, innerWidth<650 ? 1.25 : 1.5));
  renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.24;
  const fill = new THREE.HemisphereLight(0xbfcce8,0x6e6758,1.38);
  const sun = new THREE.DirectionalLight(0xffca92,1.85); sun.position.set(12,16,3);
  if (desktop) {
    fill.color.set(0xb2c9ec); fill.groundColor.set(0x687478); fill.intensity = 1.13;
    sun.color.set(0xd3dff2); sun.intensity = .63;
  }
  scene.add(fill,sun);
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.autoUpdate=false; renderer.shadowMap.needsUpdate=true;
  sun.castShadow=true; sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-16,right:16,top:22,bottom:-22,far:64});
  // The finer lacquer surface otherwise resolves the directional depth map as horizontal bands.
  if (desktop) sun.shadow.bias = -.00055;
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.normalBias=.035; sun.target.position.z=15; scene.add(sun.target);
  for(const root of [grounds.scene,hall.scene]) root.traverse(node=>{
    if(node.isMesh){node.receiveShadow=true;node.castShadow=true;}
  });
  // Instance a low-detail cedar around the garden boundary. The same crown
  // and trunk are reused for the tree line behind the gate and temple.
  const forestTransforms = [];
  const placement = new THREE.Object3D();
  if (desktop && Array.isArray(cedar.scene.userData.forest)) {
    for (const [x,y,z,yaw,sx,sy,sz] of cedar.scene.userData.forest) {
      placement.position.set(x,y,z);
      placement.rotation.y=yaw;
      placement.scale.set(sx,sy,sz);
      placement.updateMatrix();
      forestTransforms.push(placement.matrix.clone());
    }
  } else {
    for(let i=0;i<56;i++){
      const angle=i*2.399963, radius=17+7*Math.sin(i*5.31);
      placement.position.set(Math.cos(angle)*radius,-.45,12+Math.sin(angle)*(radius+8));
      if(placement.position.z<1 && Math.abs(placement.position.x)<6) continue;
      placement.rotation.y=angle;
      placement.scale.setScalar(.65+.34*(1+Math.sin(i*1.73)));
      placement.updateMatrix();forestTransforms.push(placement.matrix.clone());
    }
  }
  cedar.scene.updateMatrixWorld(true);
  cedar.scene.traverse(node=>{
    if(!node.isMesh)return;
    const trees=new THREE.InstancedMesh(node.geometry,node.material,forestTransforms.length);
    forestTransforms.forEach((m,i)=>trees.setMatrixAt(i,m.clone().multiply(node.matrixWorld)));
    scene.add(trees);
  });
  const lanterns = [];
  for(const anchor of layout.eavesAnchors){
    const mount = new THREE.Group(), lantern=paper.scene.clone(true);
    mount.position.fromArray(anchor); mount.add(lantern); scene.add(mount);
    const panels=[];
    lantern.traverse(node=>{
      if(!node.isMesh) return;
      if(node.material.name.includes('glyph')){node.visible=false;return;}
      if(node.material.name.includes('paper')){
        node.material=node.material.clone(); node.material.emissive.set(0xffa447);
        if (desktop) {
          node.material.emissiveMap = node.material.map;
          node.material.emissive.setRGB(1,.57,.30);
          node.material.color.multiplyScalar(.45);
        }
        panels.push(node.material);
      }
    });
    // The bake already includes these wicks on static receivers. The finite
    // point lights illuminate the AO-only rail, brackets and paper nearby.
    const wick = desktop ? new THREE.PointLight(0xffb376, 0, 1.65) : null;
    if (wick) { wick.position.y=-.29; mount.add(wick); }
    lanterns.push({mount,panels,wick});
  }
  // Wayfinding lights use the same washi lantern as the four pillar lamps.
  const postMaterial = !desktop && new THREE.MeshStandardMaterial({color:0x44332d});
  const postGeometry = !desktop && new THREE.CylinderGeometry(.034,.045,1.35,8);
  const armGeometry = !desktop && new THREE.BoxGeometry(.40,.055,.055);
  const haloMap = document.createElement('canvas'); haloMap.width=haloMap.height=64;
  const ctx=haloMap.getContext('2d'), glow=ctx.createRadialGradient(32,32,1,32,32,32);
  glow.addColorStop(0,'rgba(255,219,146,.7)');glow.addColorStop(.28,'rgba(255,163,70,.32)');glow.addColorStop(1,'rgba(238,134,55,0)');
  ctx.fillStyle=glow;ctx.fillRect(0,0,64,64);
  const haloMaterial = new THREE.SpriteMaterial({map:new THREE.CanvasTexture(haloMap),depthWrite:false,blending:THREE.AdditiveBlending});
  const trail = layout.trailPosts;
  const pathPanels = [];
  const pathLamp = paper.scene.clone(true);
  pathLamp.traverse(node=>{
    if(!node.isMesh)return;
    if(node.material.name.includes('glyph'))node.visible=false;
    if(node.material.name.includes('paper')){
      node.material=node.material.clone();node.material.emissive.set(0xffb260);node.material.emissiveIntensity=1.65;pathPanels.push(node.material);
    }
  });
  for(const [x,z] of trail){
    const lamp=pathLamp.clone(true);
    if (!desktop) {
      const post=new THREE.Mesh(postGeometry,postMaterial), arm=new THREE.Mesh(armGeometry,postMaterial);
      post.position.set(x,.64,z);arm.position.set(x+.14,1.3,z);
      scene.add(post,arm);
    }
    lamp.position.set(x+.30,1.29,z);
    const halo=new THREE.Sprite(haloMaterial);halo.position.copy(lamp.position);halo.position.y-=.29;halo.scale.setScalar(1.1);
    scene.add(lamp,halo);
  }
  if (!desktop) {
    const bracketGeometry = new THREE.BoxGeometry(.042,.09,.80);
    for (const x of [-6.29,-4.91]){
      const bracket = new THREE.Mesh(bracketGeometry,postMaterial);
      bracket.position.set(x,2.29,24.76);scene.add(bracket);
    }
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(.027,.027,1.95,12),new THREE.MeshStandardMaterial({color:0x6a4a37}));
    rail.rotation.z=Math.PI/2;rail.position.set(-5.6,2.29,24.389);scene.add(rail);
    const lampLight=new THREE.PointLight(0xffb566,4,4);lampLight.position.set(-5.6,1.95,23.96);scene.add(lampLight);
    let moss, stone;
    grounds.scene.traverse(node=>{
      if(node.material?.name==='hd_01_ground_blended_autumn') moss=node.material.map;
      if(node.material?.name==='hd_01_walking_stone_autumn') stone=node.material;
    });
    const groundMap=moss?.clone();
    if(groundMap){
      groundMap.wrapS=groundMap.wrapT=THREE.RepeatWrapping;
      groundMap.offset.set(0,0);groundMap.repeat.set(200,200);groundMap.needsUpdate=true;
    }
    const terrain = new THREE.PlaneGeometry(160,160,120,120);
    terrain.rotateX(-Math.PI/2);
    // Extend the moss to the gate threshold and sink the backing under the pond.
    const positions = terrain.attributes.position;
    for(let i=0;i<positions.count;i++){
      const x=positions.getX(i), z=positions.getZ(i);
      const inside=Math.min(9-Math.abs(x),z,28-z);
      positions.setY(i,-.025-.42*THREE.MathUtils.smoothstep(inside,0,1.5));
    }
    terrain.computeVertexNormals();
    const ground = new THREE.Mesh(terrain,new THREE.MeshStandardMaterial({map:groundMap,color:0x929b87}));
    ground.receiveShadow=true;scene.add(ground);
    const stepMaterial=stone.clone();stepMaterial.vertexColors=false;stepMaterial.color.set(0xb4ada0);
    const stepGeometry=new THREE.BoxGeometry(2.3,.14,.83);
    for(let i=0;i<8;i++){
      const step=new THREE.Mesh(stepGeometry,stepMaterial);
      step.position.set(Math.sin(i*1.4)*.04,-.036-i*.001,-i*.9);
      step.rotation.y=Math.sin(i*.9)*.023;step.receiveShadow=true;scene.add(step);
    }
  }
  const shoreline=new THREE.Shape(pondOutline.map(([x,z])=>new THREE.Vector2(x,-z)));
  const water=new THREE.Mesh(new THREE.ShapeGeometry(shoreline),new THREE.MeshPhongMaterial({color:0x486366,specular:0xa2b8bb,shininess:75}));
  water.rotation.x=-Math.PI/2;water.position.y=-.079;water.receiveShadow=true;scene.add(water);

  let dial, inscriptions=[], progress=0, target=0, previewLights=0, journey, frame=0, disposed=false;
  const fades = lanterns.map(() => ({from:0, to:0, start:0}));
  const weights = [0,0,0,0];
  let lampFrame = 0, groundProbe = false;
  const windows = new Set();
  if (lighting) scene.traverse(node => {
    if (!node.isMesh) return;
    const material = node.material;
    lighting.apply(material, node.geometry);
    if (material.name.startsWith('M1_window')) windows.add(material);
  });
  function applyWeights() {
    lighting.lamps.value.fromArray(weights);
    lanterns.forEach(({panels,wick}, i) => {
      wick.intensity = weights[i]*.82;
      for (const m of panels) m.emissiveIntensity = weights[i]*2.35;
    });
  }
  function setFixed(value) {
    lighting.fixed.value = value;
    haloMaterial.opacity = value;
    pathPanels.forEach(m => { m.emissiveIntensity = value*1.65; });
    windows.forEach(m => { m.emissiveIntensity = value*6.7; });
  }
  if (lighting) setFixed(1);
  let activeMotion, onArrival, drag, yaw=0, pitch=0;
  const pose = () => {
    const w=host.clientWidth,h=host.clientHeight;
    if(!w || !h || disposed) return;
    if(canvas.clientWidth!==w || canvas.width!==Math.floor(w*renderer.getPixelRatio()) || canvas.height!==Math.floor(h*renderer.getPixelRatio()))renderer.setSize(w,h,false);
    const at=progress/7, ascent=THREE.MathUtils.smoothstep(progress,5.2,7);
    camera.position.copy(eye.getPoint(at));
    camera.lookAt(aim.getPoint(at));
    const narrow = Math.max(0,1-w/h);
    const approach = 1-THREE.MathUtils.smoothstep(progress,1,2);
    const eaves = THREE.MathUtils.smoothstep(progress,2,4)*(1-THREE.MathUtils.smoothstep(progress,5,6));
    camera.translateZ(narrow*(approach*11+eaves*3.8));
    if (groundProbe) {
      camera.position.set(-5.6,1.55,23.0);
      camera.lookAt(-5.6,0,24.1);
    }
    camera.aspect=w/h;
    const [offsetX, offsetY] = w>650 ? layout.desktopViewOffset : [0, .18];
    camera.setViewOffset(w,h,w*offsetX,h*offsetY,w,h);
    dome.position.copy(camera.position); dome.material.uniforms.night.value=ascent;
    scene.fog.density=.024+ascent*.025;
    if(dial){
      dial.visible=progress>5.1;
      dial.scale.setScalar((w/h<1 ? Math.min(4.05*w/h,2.85) : 3.65)*Math.max(.005,ascent));
      dial.lookAt(eye.getPoint(1));dial.rotateY(yaw);dial.rotateX(pitch);
    }
    for(const [i,{panels}] of lanterns.entries()){
      const lit = inscriptions[i] ? THREE.MathUtils.smoothstep(progress,4+i*.1,4.5+i*.1) : 0;
      if (!desktop) for(const m of panels)m.emissiveIntensity=.03+lit*1.7+(i<previewLights ? .48 : 0);
      if(inscriptions[i]) inscriptions[i].visible=lit>.15;
    }
    if (lighting) applyWeights();
    renderer.render(scene,camera);
  };
  function finish(){
    if(!journey)return;
    cancelAnimationFrame(frame);frame=0;progress=target;journey=null;pose();activeMotion(false);onArrival();
  }
  function tick(time){
    if(!journey || disposed || document.hidden)return;
    const delta=time-journey.previous;
    journey.previous=time;
    journey.slowFrames=delta>38 ? journey.slowFrames+1 : 0;
    if(journey.slowFrames>=5 && renderer.getPixelRatio()>.8){
      renderer.setPixelRatio(Math.max(.8,renderer.getPixelRatio()-.25));journey.slowFrames=0;
    }
    const u=Math.min(1,(time-journey.start)/journey.duration);
    if(u>=1){finish();return;}
    progress=THREE.MathUtils.lerp(journey.from,target,u*u*(3-2*u));pose();
    frame=requestAnimationFrame(tick);
  }
  function travel(shot,instant,moving,arrived){
    cancelAnimationFrame(frame);target=stops[shot];activeMotion=moving;onArrival=arrived;
    const start=performance.now();
    journey={from:progress,start,previous:start,slowFrames:0,duration:Math.min(4500,Math.max(900,Math.abs(progress-target)*1100))};
    if(instant || Math.abs(progress-target)<.01){finish();return;}
    moving(true); frame=requestAnimationFrame(tick);
  }
  function fadeAt(now) {
    lampFrame = 0;
    let pending = false;
    fades.forEach(({from,to,start},i) => {
      const t = THREE.MathUtils.smoothstep(now,start,start+360);
      weights[i] = THREE.MathUtils.lerp(from,to,t);
      pending ||= weights[i] !== to;
    });
    pose();
    if (pending && !disposed) lampFrame = requestAnimationFrame(fadeAt);
  }
  function preview(pillars) {
    previewLights = pillars.filter(Boolean).length;
    if (!lighting) { pose(); return; }
    const now = performance.now();
    let delay = 0;
    pillars.forEach((lit,i) => {
      const to = Number(lit);
      if (fades[i].to === to) return;
      fades[i] = {from:weights[i], to, start:now+delay};
      delay += 85;
    });
    if (!lampFrame) fadeAt(now);
  }
  function setChart(model){
    if(dial){scene.remove(dial);release(dial);}
    inscriptions.forEach(text=>{text.removeFromParent();release(text);});
    if (lighting) preview(lanterns.map((_,i) => i < model.pillars.length));
    inscriptions=model.pillars.map(({name},i)=>{
      const ink=new THREE.Mesh(new THREE.PlaneGeometry(.16,.16),new THREE.MeshBasicMaterial({map:inscription(name,'#352a25',67),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}));
      ink.rotation.y=Math.PI;ink.position.set(0,-.285,-.125);lanterns[i].mount.add(ink);return ink;
    });
    dial=makeAstrolabe(model.markers);dial.position.copy(aim.getPoint(1));scene.add(dial);yaw=pitch=0;pose();
  }
  const resize=new ResizeObserver(pose), events=new AbortController(), opts={signal:events.signal};
  host.addEventListener('keydown',e=>{
    if(progress!==7 || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='Home')yaw=pitch=0;
    else {
      yaw=THREE.MathUtils.clamp(yaw+({ArrowRight:.1,ArrowLeft:-.1}[e.key]||0),-.9,.9);
      pitch=THREE.MathUtils.clamp(pitch+({ArrowDown:.1,ArrowUp:-.1}[e.key]||0),-.65,.65);
    }
    pose();
  },opts);
  canvas.addEventListener('pointerdown',e=>{
    if(progress!==7)return;
    drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);
  },opts);
  canvas.addEventListener('pointermove',e=>{
    if(!drag)return;
    yaw=THREE.MathUtils.clamp(yaw+(e.clientX-drag[0])*.006,-.9,.9);
    pitch=THREE.MathUtils.clamp(pitch+(e.clientY-drag[1])*.006,-.65,.65);
    drag=[e.clientX,e.clientY];pose();
  },opts);
  canvas.addEventListener('lostpointercapture',()=>{drag=null;},opts);
  canvas.addEventListener('webglcontextlost',()=>host.dispatchEvent(new Event('garden-render-lost')),opts);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) cancelAnimationFrame(frame);
    else if(journey)frame=requestAnimationFrame(tick);
  },opts);
  host.append(canvas);resize.observe(host);pose();canvas.classList.add('ready');
  return {travel,finish,preview,setChart,
    ...(import.meta.env.DEV && import.meta.env.MODE === 'scene-capture' ? {
      drawCaptureFrame:pose,
      captureGround(on){groundProbe=on;pose();},
      captureSunAudit(on, intensity=1.85) {
        if (!lighting) return;
        scene.traverse(n => {
          if (n.isSprite || (n.isMesh && n.material.userData.m2Atlas === undefined)) {
            if (on && n.userData.captureVisibility === undefined) n.userData.captureVisibility = n.visible;
            if (on) n.visible=false;
            else if (n.userData.captureVisibility !== undefined) {
              n.visible=n.userData.captureVisibility;
              delete n.userData.captureVisibility;
            }
          }
        });
        sun.intensity=on ? intensity : .63;
        pose();
      },
      captureLights(value, fixed) {
        if (!lighting) throw Error('Desktop lighting required');
        cancelAnimationFrame(lampFrame); lampFrame = 0;
        value.forEach((v,i) => { weights[i]=v; fades[i]={from:v,to:v,start:0}; });
        setFixed(fixed); pose();
      },
      captureMetrics() {
        let sceneTriangles = 0;
        scene.traverseVisible(node => {
          if (node.isSprite) sceneTriangles += 2;
          else if (node.isMesh) sceneTriangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count)
            / 3 * (node.isInstancedMesh ? node.count : 1);
        });
        return { tier: desktop ? 'desktop' : 'phone', triangles: renderer.info.render.triangles, sceneTriangles,
          ...(lighting ? { lights:[...weights] } : {}) };
      },
    } : {}),
    dispose(){
    disposed=true;cancelAnimationFrame(lampFrame);cancelAnimationFrame(frame);events.abort();resize.disconnect();canvas.remove();
    lighting?.dispose();release(scene);release(paper.scene);galaxy.dispose();sun.shadow.dispose();renderer.dispose();renderer.forceContextLoss();
  }};
}
