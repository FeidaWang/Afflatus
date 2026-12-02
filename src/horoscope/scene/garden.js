import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import layout from './layout.json';
import { createFoliage, leafFamily } from './vegetation.js';
import pondOutline from './pond.json';
import { inscription, makeAstrolabe, makeMarkers } from './astrolabe.js';

const ROOT = '/horoscope-scene/';
const v = (x,y,z) => new THREE.Vector3(x,y,z);
const track = points => new THREE.CatmullRomCurve3(points.map(p=>v(...p)));
const {gate, eaves, rise} = layout.shots;
const eye = track([[1.4,2.7,-11.5],gate.eye,[2.8,1.75,8],[.4,1.7,17.1],eaves.eye,[-5.56,1.83,22.4],[-5.6,3.3,21],rise.eye]);
const aim = track([[0,2.5,2],gate.aim,[.4,1.6,20],[-3.5,2.1,24],eaves.aim,[-5.6,1.98,24.38],[-5.6,6.1,26],rise.aim]);
const stops = {opening:1, form:4, sky:7};

function makeSky(texture, environment) {
  const material = new THREE.ShaderMaterial({
    side:THREE.BackSide, depthWrite:false, fog:false, dithering:Boolean(environment),
    defines:environment ? {GARDEN_PANORAMA:1} : {},
    uniforms:{galaxy:{value:texture}, night:{value:0}, panorama:{value:environment?.panorama},
      skyMask:{value:environment?.skyMask}, reflected:{value:false}, exposure:{value:1}},
    vertexShader:`varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);}`,
    fragmentShader:`uniform sampler2D galaxy;uniform float night;varying vec3 dir;
      #include <common>
      #include <dithering_pars_fragment>
      ${environment?.decodeGLSL || ''}
      uniform sampler2D panorama, skyMask; uniform bool reflected;
      uniform float exposure;
      float specks(vec2 uv){
        vec2 grid=uv*vec2(1750.,875.);
        float seed=fract(sin(dot(floor(grid),vec2(127.1,311.7)))*43758.5453);
        float dist=length(fract(grid)-.5);
        return step(.989,seed)*exp(-dist*dist*27.)*smoothstep(.989,1.,seed);
      }
      void main(){
        vec3 d=normalize(dir); float h=d.y;
        vec2 uv=equirectUv(d);
        vec3 stars=texture2D(galaxy,uv).rgb+vec3(.72,.80,1.)*specks(uv);
        #ifdef GARDEN_PANORAMA
          // Reproject the near horizon to the four exterior tree belts. At the
          // zenith the sky is effectively at infinity; the stars always are.
          vec3 probe=vec3(0.,1.49335,14.);
          vec2 limits=mix(vec2(-19.,-16.),vec2(24.,38.),step(vec2(0.),d.xz));
          vec2 heading=mix(vec2(-1.),vec2(1.),step(vec2(0.),d.xz))*max(abs(d.xz),vec2(1.e-5));
          vec2 travel=(limits-cameraPosition.xz)/heading;
          float depth=min(travel.x, travel.y);
          vec3 localDir=normalize(cameraPosition + d*depth - probe);
          vec2 panoUv=equirectUv(normalize(mix(localDir,d,smoothstep(.45,.85,h))));
          vec3 radiance=decodeRadiance(texture2D(panorama,panoUv).rgb);
          vec2 visibilityRG=texture2D(skyMask,panoUv).rg;
          float visibility=reflected ? visibilityRG.g : visibilityRG.r;
          float sky=visibility * smoothstep(0., .04, h);
          vec3 col=radiance * exposure * mix(vec3(1.),vec3(.66,.80,1.),night);

          float aerial=(1.-exp(-pow(min(depth,70.)*.014,2.))) * (1.-visibility);
          col=mix(col,mix(vec3(.085,.12,.16),vec3(.015,.025,.046),night),aerial);
          col+=sky*stars*mix(.015,.72,night);
        #else
          float band=exp(-abs(h-.045)*5.);
          vec3 dusk=mix(vec3(.018,.030,.072),vec3(.34,.206,.17),band);
          dusk+=vec3(.43,.25,.10)*exp(-distance(d,normalize(vec3(.50,.10,.85)))*4.);
          vec3 col=mix(dusk,vec3(.009,.016,.035),night);
          col+=stars*mix(.12,.72,night)*smoothstep(0.,.08,h);
          col=mix(mix(vec3(.13,.16,.19),vec3(.018,.026,.043),night),col,smoothstep(-.02,.04,h));
        #endif
        gl_FragColor=vec4(col,1.);
        #ifdef GARDEN_PANORAMA
          #include <tonemapping_fragment>
        #endif
        #include <colorspace_fragment>
        #include <dithering_fragment>
      }`
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(85,48,30),material);
  dome.renderOrder=-5;
  return dome;
}

function isPathStone(mesh) {
  return /nobedan|tobiishi/i.test(mesh.name + ' ' + mesh.parent?.name);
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
  if (navigator.deviceMemory == null && navigator.maxTouchPoints > 1) return false;
  if (navigator.deviceMemory <= 4 || navigator.hardwareConcurrency <= 4) return false;
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
  return renderer.capabilities.maxTextureSize >= 4096 && renderer.extensions.has('EXT_color_buffer_float')
    && !/swiftshader|llvmpipe|software rasterizer/i.test(gpu);
}

export async function createGarden(host,{windStrength=1}={}) {
  // Coverage AA uses fragment alpha for the sample mask. The garden is
  // opaque; never composite the poster through those partially covered samples.
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('webgl2',{alpha:false,antialias:true,powerPreference:'low-power'});
  if (!context) throw Error('WebGL 2 unavailable');
  const renderer=new THREE.WebGLRenderer({canvas,context});
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(layout.verticalFov,1,.045,105);
  let lighting, environment, desktopEnvironment, litter, shadowModule, atmosphereModule;
  const foliage=createFoliage(renderer,windStrength);
  async function loadModels(desktop) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const decoders = desktop ? await import('./desktopTextures.js') : null;
    const textures = decoders?.createTextureLoader(renderer);
    const geometry = decoders?.createGeometryLoader();
    if (desktop) loader.setKTX2Loader(textures).setDRACOLoader(geometry);
    try {
      const suffix = desktop ? '_desktop.glb' : '.glb';
      const result = await Promise.allSettled(['garden','hall','lantern','cedar']
        .map(name => loader.loadAsync(ROOT + (desktop && ['garden','cedar'].includes(name) ? 'm5/'+name+'.glb' : name+suffix))));
      const failure = result.find(item => item.status === 'rejected');
      if (failure) {
        for (const item of result) if (item.status === 'fulfilled') release(item.value.scene);
        throw failure.reason;
      }
      const models = result.map(item => item.value);
      if (desktop) {
        try {
          // GLTFLoader can complete a model with a null texture after an image error.
          for(const model of models)model.scene.traverse(n=>{
            if(n.isMesh && leafFamily(n.material.name) && (!n.material.map || !n.material.normalMap || !n.material.roughnessMap)){
              throw Error('Incomplete foliage textures on '+n.name);
            }
          });
          const { loadDesktopLighting } = await import('./desktopLighting.js');
          lighting = await loadDesktopLighting(textures, ROOT + 'lightmaps/', models);
          desktopEnvironment = await import('./desktopEnvironment.js');
          environment = await desktopEnvironment.loadEnvironment(renderer, ROOT);
          [shadowModule,atmosphereModule] = await Promise.all([
            import('./desktopShadows.js'),import('./lanternAtmosphere.js'),
          ]);
          litter = await desktopEnvironment.loadLitter(textures,ROOT+'m5/');
        } catch (error) {
          lighting?.dispose(); lighting = undefined;
          environment?.dispose(); environment = undefined;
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
    if(litter)release(litter);foliage.dispose();
    environment?.dispose(); lighting?.dispose();
    models?.forEach(model => release(model.scene));
    renderer.dispose(); renderer.forceContextLoss();
    throw error;
  }
  const [grounds,hall,paper,cedar] = models;
  let desktopShell;
  if (desktop) {
    paper.scene.traverse(node=>{
      if (node.material?.name !== 'M1_paper') return;
      const original = node.geometry;
      desktopShell = desktopEnvironment.washiShell(original);
      node.geometry = desktopShell;
      original.dispose();
      node.material.normalScale.setScalar(.16);
    });
    const anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy());
    for (const model of models) model.scene.traverse(node => {
      if (!node.isMesh) return;
      if (node.material.name === 'M1_cedar') {
        desktopEnvironment.widenCedarSprays(node.geometry, model === cedar ? 1.55 : 1.18);
      }
      if (node.material.name.startsWith('M1_lacquer~')) {
        node.material = desktopEnvironment.lacquerMaterial(node.material);
      }
      if (node.name==='desktop_hd_01_goyomatsu_LOD0' && node.material.name==='M1_bark') {
        desktopEnvironment.refineTrunk(node.geometry);
      }
      if (/koetsu|kenninji/i.test(node.name+' '+node.parent?.name) && node.material.name.startsWith('M1_trim')) {
        node.material=node.material.clone();
        node.material.userData.bambooFence=true;
      }
      if (isPathStone(node) && node.material.roughnessMap) {
        node.material = node.material.clone();
        node.material.roughness *= .56;
        node.material.normalScale.multiplyScalar(.45);
      }
      for (const texture of [node.material.map,node.material.normalMap,node.material.roughnessMap]) {
        if (texture) texture.anisotropy = anisotropy;
      }
    });
  }
  galaxy.colorSpace=THREE.SRGBColorSpace;
  const dome = makeSky(galaxy, environment);
  if (environment) scene.environment = environment.reflection.texture;
  scene.add(dome,grounds.scene,hall.scene);
  if(litter)scene.add(litter);
  scene.fog = new THREE.FogExp2(desktop ? 0x566575 : 0xa79aa2,.022);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, innerWidth<650 ? 1.25 : 1.5));
  renderer.toneMapping=desktop ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.24;
  const fill = new THREE.HemisphereLight(0xbfcce8,0x6e6758,1.38);
  const sun = new THREE.DirectionalLight(0xffca92,1.85); sun.position.set(12,16,3);
  if (desktop) {
    fill.color.set(0xb2c9ec); fill.groundColor.set(0x687478); fill.intensity = 1.13;
    sun.color.set(0xd3dff2); sun.intensity = .63;
  }
  scene.add(fill,sun);
  sun.target.position.z=15;scene.add(sun.target);
  if (!desktop) {
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
    sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
    Object.assign(sun.shadow.camera,{left:-16,right:16,top:22,bottom:-22,far:64});
    sun.shadow.camera.updateProjectionMatrix();sun.shadow.normalBias=.035;
    for (const root of [grounds.scene,hall.scene]) root.traverse(node=>{
      if(node.isMesh){node.receiveShadow=true;node.castShadow=true;}
    });
  }
  const shadows = desktop ? shadowModule.createDesktopShadows(renderer,scene,sun,foliage,layout.eavesAnchors) : null;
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
  const treeForms=desktop ? cedar.scene.userData.forestForms.map(v=>v==='B'?'B':'A') :
    forestTransforms.map((m,i)=>i%3===0?'B':'A');
  // Group nearby instances for frustum culling at the gate and under the eaves.
  const sectors = new Map();
  forestTransforms.forEach((matrix,i)=>{
    const pos=matrix.elements;
    const cell=desktop ? [Math.floor(pos[12]/9),Math.floor(pos[14]/9)].join('/') : '';
    const key=treeForms[i]+cell;
    if (!sectors.has(key)) sectors.set(key,[]);
    sectors.get(key).push(i);
  });
  const forestCounts=Object.fromEntries(['A','B'].map(f=>[f,treeForms.filter(v=>v===f).length]));
  const distantMaterials=new Map();
  cedar.scene.traverse(node=>{
    if(!node.isMesh)return;
    for(const ids of sectors.values()){
      const form=treeForms[ids[0]];
      if(desktop && (node.userData.cedarForm||'A')!==form)continue;
      let geometry=node.geometry;
      if(!desktop && form==='B'){
        // A second crown profile for the original lightweight phone mesh.
        geometry=geometry.clone();geometry.computeBoundingBox();
        const pos=geometry.attributes.position, box=geometry.boundingBox;
        for(let p=0;p<pos.count;p++){
          const h=(pos.getY(p)-box.min.y)/Math.max(.01,box.max.y-box.min.y);
          const spread=.78+.38*Math.sin(h*Math.PI)-.15*h;
          pos.setXYZ(p,pos.getX(p)*spread+.18*h*h,pos.getY(p)*(1.+.08*h),pos.getZ(p)*spread);
        }
        geometry.computeVertexNormals();geometry.computeBoundingSphere();
      }
      let material=node.material;
      if (desktop) {
        if (!distantMaterials.has(material)) {
          const exterior=material.clone();
          exterior.userData.exteriorCedar=true;
          exterior.userData.distantCrown=Boolean(leafFamily(material.name));
          distantMaterials.set(material,exterior);
        }
        material=distantMaterials.get(material);
      }
      const trees=new THREE.InstancedMesh(geometry,material,ids.length);
      trees.name='Cedar '+form+' '+node.name;
      if(material.userData.distantCrown)trees.renderOrder=-1;
      let j=0;
      ids.forEach(i=>{
        const matrix=forestTransforms[i].clone();
        // Deterministic variation shared by the wood and crown of this instance.
        const seed=(i*.61803398875+.27)%1, tone=(i*.41421356237+.13)%1;
        // Desktop placements already carry the autumn master's size and yaw.
        // Keep the needles attached to their authored branches at every tier.
        if (!desktop) matrix.multiply(new THREE.Matrix4().makeRotationY((seed-.5)*.38)
          .scale(v(.94+.12*tone,.94+.14*seed,.94+.12*tone)));
        trees.setMatrixAt(j,matrix.multiply(node.matrixWorld));
        trees.setColorAt(j++,new THREE.Color(.84+.15*tone,.90+.10*seed,.82+.16*(1-tone)));
      });
      scene.add(trees);
    }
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
          node.material.emissive.setRGB(2.05,.83,.49);
          node.material.color.multiply(new THREE.Color(.125,.125,.139));
        }
        panels.push(node.material);
      }
    });
    lanterns.push({mount,panels});
  }
  // Wayfinding lights use the same washi lantern as the four pillar lamps.
  const postMaterial = !desktop && new THREE.MeshStandardMaterial({color:0x44332d});
  const postGeometry = !desktop && new THREE.CylinderGeometry(.034,.045,1.35,8);
  const armGeometry = !desktop && new THREE.BoxGeometry(.40,.055,.055);
  let haloMaterial;
  if (!desktop) {
    const haloMap = document.createElement('canvas');haloMap.width=haloMap.height=64;
    const ctx=haloMap.getContext('2d'), glow=ctx.createRadialGradient(32,32,1,32,32,32);
    glow.addColorStop(0,'rgba(255,219,146,.7)');glow.addColorStop(.28,'rgba(255,163,70,.32)');glow.addColorStop(1,'rgba(238,134,55,0)');
    ctx.fillStyle=glow;ctx.fillRect(0,0,64,64);
    haloMaterial=new THREE.SpriteMaterial({map:new THREE.CanvasTexture(haloMap),depthWrite:false,blending:THREE.AdditiveBlending});
  }
  const trail = layout.trailPosts;
  const pathPanels = [];
  const pathLamp = paper.scene.clone(true);
  pathLamp.traverse(node=>{
    if(!node.isMesh)return;
    if(node.material.name.includes('glyph'))node.visible=false;
    if(node.material.name.includes('paper')){
      node.material=node.material.clone();node.material.emissive.set(0xffb260);node.material.emissiveIntensity=1.65;
      if (desktop) node.material.emissive.setRGB(1.42,.64,.34);
      pathPanels.push(node.material);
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
    scene.add(lamp);
    if (haloMaterial) {
      const halo=new THREE.Sprite(haloMaterial);halo.position.copy(lamp.position);halo.position.y-=.29;halo.scale.setScalar(1.1);
      scene.add(halo);
    }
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
  const pondGeometry=new THREE.ShapeGeometry(shoreline);
  let bedStone;
  if (desktop) grounds.scene.traverse(n=>{
    if (!bedStone && n.material?.name.startsWith('M1_granite~')) bedStone=n.material.map;
  });
  const water=desktop ? desktopEnvironment.makePond(pondGeometry,lighting,bedStone)
    : new THREE.Mesh(pondGeometry,new THREE.MeshPhongMaterial({color:0x486366,specular:0xa2b8bb,shininess:75}));
  water.rotation.x=-Math.PI/2;water.position.y=-.079;water.receiveShadow=true;scene.add(water);

  const atmosphere = desktop ? atmosphereModule.createLanternAtmosphere(scene,layout.eavesAnchors,trail) : null;
  const dial=makeAstrolabe();
  dial.visible=false;dial.position.copy(aim.getPoint(1));scene.add(dial);
  dial.traverse(n=>{if(n.material?.map)renderer.initTexture(n.material.map);});
  const inscriptions=lanterns.map(({mount})=>{
    const patch = desktopShell ? desktopEnvironment.washiInscription(desktopShell) : new THREE.PlaneGeometry(.16,.16);
    const map=inscription('','#352a25',67);
    const options={map,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1};
    const pigment=desktopShell ? new THREE.MeshLambertMaterial({...options,emissive:0xffffff,emissiveMap:map}) :
      new THREE.MeshBasicMaterial(options);
    const ink=new THREE.Mesh(patch,pigment);
    if (!desktopShell) { ink.rotation.y=Math.PI;ink.position.set(0,-.285,-.125); }
    ink.visible=false;mount.add(ink);return ink;
  });
  let markers, progress=0, target=0, previewLights=0, journey, frame=0, disposed=false;
  const fades = lanterns.map(() => ({from:0, to:0, start:0}));
  const weights = [0,0,0,0], liveWeights = weights.slice();
  let fixedLights = 1;
  let lampFrame = 0, groundProbe = false, materialView = null, environmentGain = 1;
  const windows = new Set(), finished = new Set(), finishProbes={};
  const branchMaterials=new Map(),fringes=[],fringeMaterials=new Map();
  scene.updateMatrixWorld(true);
  hall.scene.traverse(node => {
    if (node.isMesh && !node.material.name.startsWith('M1_window')) shadows?.addKeyCaster(node);
  });
  grounds.scene.traverse(node => {
    if (node.isMesh && /^M1_(trim~|fittings$)/.test(node.material.name)) shadows?.addKeyCaster(node);
  });
  scene.traverse(node => {
    if (!node.isMesh) return;
    let material = node.material;
    const woody=/bark|cedar-trunk/.test(material.name);
    const branch=woody && !/root_flare/.test(node.name) &&
      (/_P1_surface|branchlets/.test(node.name) || (desktop && /^Cedar B M5_hd_01_sugi_B_LOD0$/.test(node.name)));
    if(branch){
      if(!branchMaterials.has(material))branchMaterials.set(material,material.clone());
      node.material=material=branchMaterials.get(material);
    }
    const family=leafFamily(material.name);
    if (!node.isInstancedMesh && (branch || (family && family !== 'litter'))) shadows?.addSkyCaster(node,branch,family);
    if (import.meta.env.DEV && import.meta.env.MODE==='scene-capture') {
      if(family && family!=='litter')node.layers.enable(1);
      if(branch)node.layers.enable(2);
      if(woody && !branch)node.layers.enable(3);
      if(!family && node!==dome && node!==water && material.depthWrite)node.layers.enable(4);
    }
    if(desktop && foliage.samples>1 && !material.userData.distantCrown && material.userData.coverageTail && leafFamily(material.name)!=='litter'){
      let fringe=fringeMaterials.get(material);
      if(!fringe){
        fringe=material.clone();lighting.apply(fringe,node.geometry);foliage.apply(fringe,false,true);
        shadows.apply(fringe,fringe.userData.m2Atlas !== undefined);
        fringeMaterials.set(material,fringe);
      }
      const edge=node.clone(false);
      edge.material=fringe;edge.castShadow=false;edge.userData.foliageFringe=true;
      if(node.isInstancedMesh){edge.instanceMatrix=node.instanceMatrix;edge.instanceColor=node.instanceColor;}
      fringes.push([node.parent,edge]);
    }
    if (finished.has(material)) return;
    finished.add(material);
    lighting?.apply(material, node.geometry);
    if(desktop)desktopEnvironment.applyFinish(material,environment.mossField,finishProbes);
    foliage.apply(material,branch);
    shadows?.apply(material,material.userData.m2Atlas !== undefined);
    if (desktop && material.name==='M1_fittings') material.color.setRGB(.22,.12,.065);
    if (desktop && woody) material.emissive.setRGB(.0028,.0017,.0011);
    if (material.name.startsWith('M1_window')) {
      material.color.multiply(new THREE.Color(.85,.65,.49));
      material.emissive.multiply(new THREE.Color(1.20,.78,.74));
      windows.add(material);
    }
  });
  for(const [parent,edge] of fringes)parent.add(edge);
  // Reflect nearby opaque scenery and the core canopy; tiny debris and
  // distant tree instances already have silhouettes in the panorama.
  if (desktop) {
    dome.onBeforeRender=(_renderer,_scene,view)=>{
      const mirror=view===water.camera;
      dome.material.uniforms.panorama.value=mirror ? environment.woodland : environment.panorama;
      dome.material.uniforms.reflected.value=mirror;
      dome.material.uniformsNeedUpdate=true;
    };
    water.camera.layers.set(7);
    scene.traverse(obj=>{
      if (!obj.userData.foliageFringe && !obj.name.startsWith('Autumn fallen ') &&
          !obj.name.startsWith('Cedar ')) obj.layers.enable(7);
    });
  }
  function applyWeights(time, reduced) {
    for (const [i, {panels}] of lanterns.entries()) {
      const flicker = reduced ? 1 : 1+.020*Math.sin(time*(2.1+i*.37)+i*2.2)
        +.010*Math.sin(time*(5.5-i*.29)+i*1.4);
      liveWeights[i] = weights[i]*flicker;
      for (const material of panels) material.emissiveIntensity = liveWeights[i]*2.35;
    }
    lighting.lamps.value.fromArray(liveWeights);
    lighting.reflectionWeights.fromArray(weights);
    atmosphere.update(liveWeights,fixedLights);
    shadows.update(renderer,camera,liveWeights,weights);
  }
  function setFixed(value) {
    lighting.fixed.value = fixedLights = value;
    pathPanels.forEach(m => { m.emissiveIntensity = value*1.65; });
    windows.forEach(m => { m.emissiveIntensity = value*5.3; });
  }
  if (lighting) setFixed(1);
  let activeMotion, onArrival, drag, yaw=0, pitch=0;
  const reducedWaves=matchMedia('(prefers-reduced-motion: reduce)');
  const captureMode=import.meta.env.DEV && import.meta.env.MODE==='scene-capture';
  let waveTimer=0, captureWave=0, captureWind=0, captureDusk=false, lastBreezeReflection=-Infinity;
  let captureLampTime=0, captureForest=true;
  const frustum=new THREE.Frustum(), clip=new THREE.Matrix4();
  const vChecks=captureMode ? (await import('./vegetationCapture.js')).vegetationCapture(renderer,scene,camera,foliage) : null;
  const pose = () => {
    const w=host.clientWidth,h=host.clientHeight;
    if(!w || !h || disposed) return;
    if(canvas.clientWidth!==w || canvas.width!==Math.floor(w*renderer.getPixelRatio()) || canvas.height!==Math.floor(h*renderer.getPixelRatio()))renderer.setSize(w,h,false);
    const at=progress/7, ascent=captureDusk?0:THREE.MathUtils.smoothstep(progress,5.2,7);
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
    if (materialView) {
      camera.position.fromArray(materialView.eye);
      camera.lookAt(...materialView.aim);
    }
    camera.fov=materialView?.fov??layout.verticalFov;
    camera.aspect=w/h;
    const [offsetX, offsetY] = w>=650 ? layout.desktopViewOffset : [0, .18];
    camera.setViewOffset(w,h,w*offsetX,h*offsetY,w,h);
    dome.position.copy(camera.position); dome.material.uniforms.night.value=ascent;
    if (environment) {
      const exposure = desktopEnvironment.duskExposure * THREE.MathUtils.lerp(1, desktopEnvironment.nightExposure, ascent);
      // Calibrate the background in scene-linear space before desktop AgX.
      dome.material.uniforms.exposure.value = exposure * THREE.MathUtils.lerp(1.85,1.25,ascent);
      scene.environmentIntensity = exposure * environmentGain;
    }
    scene.fog.density=desktop ? .009 + ascent*.017 : .024+ascent*.025;
    if(markers){
      dial.visible=progress>5.1 && !captureDusk;
      dial.scale.setScalar((w/h<1 ? Math.min(4.05*w/h,2.85) : 3.65)*Math.max(.005,ascent));
      dial.lookAt(eye.getPoint(1));dial.rotateY(yaw);dial.rotateX(pitch);
    }
    for(const [i,{panels}] of lanterns.entries()){
      const lit = inscriptions[i].userData.inscribed ? THREE.MathUtils.smoothstep(progress,4+i*.1,4.5+i*.1) : 0;
      if (!desktop) for(const m of panels)m.emissiveIntensity=.03+lit*1.7+(i<previewLights ? .48 : 0);
      inscriptions[i].visible=lit>.15;
    }
    if (water.material.uniforms?.waveTime) {
      water.material.uniforms.waveTime.value=captureMode ? captureWave : reducedWaves.matches ? 0 : performance.now()*.001;
    }
    const windTime=captureMode?captureWind:performance.now()*.001;
    foliage.update(windTime,reducedWaves.matches);
    litter?.userData.updateDetail(camera.position);
    if (lighting) {
      applyWeights(captureMode ? captureLampTime : windTime,reducedWaves.matches);
      inscriptions.forEach((ink,i)=>{ink.material.emissiveIntensity=.6*liveWeights[i];});
    }
    if(desktop && foliage.wind.value && Math.abs(windTime-lastBreezeReflection)>.10){
      water.invalidateReflection();lastBreezeReflection=windTime;
    }
    renderer.render(scene,camera);
    clearTimeout(waveTimer);
    if (!captureMode && !reducedWaves.matches && !journey && !document.hidden) {
      frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      if (foliage.wind.value || (desktop && (weights.some(Boolean) || frustum.intersectsObject(water)))) waveTimer=setTimeout(pose,desktop?30:50);
    }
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
    if(markers){dial.remove(markers);release(markers);}
    if (lighting) preview(lanterns.map((_,i) => i < model.pillars.length));
    inscriptions.forEach((ink,i)=>{
      const name=model.pillars[i]?.name;
      ink.userData.inscribed=Boolean(name);
      if (name) renderer.initTexture(inscription(name,'#352a25',67,ink.material.map));
    });
    markers=makeMarkers(model.markers);dial.add(markers);
    markers.traverse(n=>{if(n.material?.map)renderer.initTexture(n.material.map);});
    yaw=pitch=0;pose();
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
    if(document.hidden) { cancelAnimationFrame(frame); clearTimeout(waveTimer); }
    else if(journey)frame=requestAnimationFrame(tick);
    else pose();
  },opts);
  reducedWaves.addEventListener('change',pose,opts);
  if (desktop) {
    // Entering the gate reveals new materials in both cameras. Upload their
    // maps and compile each output variant before the first interactive flight.
    const textures=new Set();
    scene.traverse(n=>{
      if(n.material)for(const value of Object.values(n.material))if(value?.isTexture)textures.add(value);
    });
    for(const texture of textures)renderer.initTexture(texture);
    lighting.prepare(renderer);
    await shadows.prepare(renderer);
    await renderer.compileAsync(scene,camera);
    renderer.setRenderTarget(water.getRenderTarget());
    try { await renderer.compileAsync(scene,water.camera); }
    finally { renderer.setRenderTarget(null); }
  }
  canvas.dataset.tier=desktop?"desktop":"phone";
  host.append(canvas);resize.observe(host);pose();canvas.classList.add('ready');
  return {travel,finish,preview,setChart,
    setWindStrength(value){foliage.setStrength(value);pose();},
    ...(import.meta.env.DEV && import.meta.env.MODE === 'scene-capture' ? {
      drawCaptureFrame(freshMirror=false) {
        if (freshMirror && desktop) water.invalidateReflection();
        pose();
      },
      captureMaterialView(name) { materialView=name==='litter' ? layout.litterView : layout.materialViews[name]; pose(); },
      captureEnvironment(gain = 1, diffuseOnly = false, pond = false) {
        environmentGain = gain; materialView = pond ? layout.materialViews.pond : null; lighting.captureDiffuse.value = diffuseOnly; pose();
      },
      captureMask(family, value) {
        water.invalidateReflection();
        if (!family) {
          scene.traverse(node => {
            if (!node.userData.probeMaterial) return;
            node.material.dispose(); node.material = node.userData.probeMaterial;
            delete node.userData.probeMaterial;
          });
        } else scene.traverse(node => {
          if (!node.isMesh) return;
          const original = node.userData.probeMaterial || node.material;
          const match = family === 'water' ? node === water : family === 'stones' ? isPathStone(node)
            : original.name.split('~')[0] === 'M1_' + family;
          if (!match) return;
          if (!node.userData.probeMaterial) {
            node.userData.probeMaterial = original;
            node.material = new THREE.MeshBasicMaterial({toneMapped:false, fog:false});
          }
          node.material.color.setScalar(value);
        });
        pose();
      },
      captureSkyPixel() {
        // Draw the live dome into one back-buffer pixel along a constant sky ray.
        // The ordinary camera moves past roofs and branches during this flight.
        const probe = new THREE.PerspectiveCamera(1,1,.045,105);
        probe.position.copy(camera.position);
        probe.lookAt(camera.position.clone().add(v(.18,1,.20)));
        const sky = new THREE.Scene();
        sky.add(dome.clone());
        const pixel = new Uint8Array(4), gl = renderer.getContext();
        const viewport = renderer.getViewport(new THREE.Vector4());
        renderer.setViewport(0,0,1,1); renderer.setScissor(0,0,1,1); renderer.setScissorTest(true);
        renderer.render(sky,probe);
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        renderer.setScissorTest(false); renderer.setViewport(viewport);
        return {progress,night:dome.material.uniforms.night.value,environment:scene.environmentIntensity,
          rgb:Array.from(pixel.slice(0,3))};
      },
      captureFinish(family,strength=1,mask=false) {
        const probe=finishProbes[family];
        probe.strength.value=strength; probe.mask.value=Number(mask);
        water.invalidateReflection(); pose();
      },
      captureWater(time, showDepth=false, mirror=1) {
        captureWave=time;
        water.material.uniforms.depthProbe.value=Number(showDepth);
        water.material.uniforms.mirrorGain.value=mirror;
        pose();
      },
      captureTemporal: vChecks?.temporal,
      captureMips:vChecks?.mipCoverage,
      captureFoliage({time=0,at,wind=1,transmit=1,area=1,fallen=true,forest=true,inspect=0,layer=0,dusk=false}={}) {
        const invalidate=foliage.inspection.value!==inspect || foliage.transmission.value!==transmit ||
          foliage.coverage.value!==area || (litter && litter.visible!==fallen) || captureDusk!==dusk;
        if(captureForest!==forest) {
          for(const node of scene.children)if(node.name.startsWith('Cedar '))node.visible=forest;
          captureForest=forest;
        }
        foliage.inspection.value=inspect;camera.layers.set(layer);
        captureLampTime=captureWind=captureWave=time;captureDusk=dusk;
        if(at!==undefined)progress=at;
        foliage.transmission.value=transmit;foliage.coverage.value=area;
        foliage.setStrength(wind);if(litter)litter.visible=fallen;
        if(desktop && invalidate)water.invalidateReflection();
        pose();
      },
      captureM6({shadow='soft',fog=true,at,view,time}={}) {
        shadows.capture(shadow);atmosphere.capture(fog);
        if(at!==undefined) progress=at;
        if(view!==undefined) materialView=view;
        if(time!==undefined) captureLampTime=captureWind=captureWave=time;
        water.invalidateReflection();pose();
      },
      captureGround(on){groundProbe=on;pose();},
      captureSunAudit(on, intensity=1.85) {
        if (!lighting) return;
        water.invalidateReflection();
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
      captureSurface(x,y) {
        const ray=new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(2*x/host.clientWidth-1,1-2*y/host.clientHeight),camera);
        const hit=ray.intersectObjects([grounds.scene,hall.scene],true)[0];
        return hit && {name:hit.object.name,material:hit.object.material.name,position:hit.point.toArray(),
          normal:hit.face.normal.clone().transformDirection(hit.object.matrixWorld).toArray()};
      },
      capturePasses() {
        const info=renderer.info;
        const measure=fresh=>{
          if(fresh)water.invalidateReflection();
          info.reset();pose();return info.render.triangles;
        };
        info.autoReset=false;
        try {
          measure(true);
          const main=measure(false);
          return {main,mirror:measure(true)-main,shadows:shadows.metrics()};
        } finally {info.autoReset=true;}
      },
      captureMetrics() {
        let sceneTriangles = 0;
        scene.traverseVisible(node => {
          if (node.isSprite) sceneTriangles += 2;
          else if (node.isMesh) {
            const g=node.geometry, n=g.index?.count??g.attributes.position.count;
            const indices=Math.min(n-g.drawRange.start,g.drawRange.count);
            sceneTriangles+=indices/3*(node.isInstancedMesh?node.count:g.isInstancedBufferGeometry?g.instanceCount:1);
          }
        });
        return { tier: desktop ? 'desktop' : 'phone', triangles: renderer.info.render.triangles, sceneTriangles,
          ...(lighting ? { lights:[...weights],liveLights:[...liveWeights],shadows:shadows.metrics() } : {}), foliage:{samples:foliage.samples,wind:foliage.wind.value,
            fallen:litter?.userData.count||0,forest:forestCounts,branches:branchMaterials.size} };
      },
    } : {}),
    dispose(){
    disposed=true;clearTimeout(waveTimer);cancelAnimationFrame(lampFrame);cancelAnimationFrame(frame);events.abort();resize.disconnect();canvas.remove();
    vChecks?.dispose();shadows?.dispose();foliage.dispose();if (desktop) water.dispose();
    environment?.dispose();lighting?.dispose();release(scene);release(paper.scene);galaxy.dispose();sun.shadow.dispose();renderer.dispose();renderer.forceContextLoss();
  }};
}
