import * as T from 'three';
import { leafFamily, windVertex } from './vegetation.js';

const skySize = 768, skyExtent = 9;
const keySize = 512, keyAngle = T.MathUtils.degToRad(72);
const smooth = T.MathUtils.smoothstep;

function shadowPass(size, camera) {
  // A comparison depth texture gives bilinear PCF with a single sample.
  const depthTexture = new T.DepthTexture(size, size, T.UnsignedIntType);
  depthTexture.compareFunction = T.LessEqualCompare;
  depthTexture.minFilter = depthTexture.magFilter = T.LinearFilter;
  const target = new T.WebGLRenderTarget(size, size, {depthTexture, colorSpace:T.NoColorSpace});
  const matrix = {value:new T.Matrix4()};
  const scene = new T.Scene(), materials = new Set();
  let updates = 0, triangles = 0;
  return {
    camera, matrix, depth:{value:depthTexture},
    init: renderer => renderer.initRenderTarget(target),
    add(source, material) {
      const proxy = new T.Mesh(source.geometry, material);
      proxy.matrixAutoUpdate = false;
      proxy.matrix.copy(source.matrixWorld);
      scene.add(proxy);
      materials.add(material);
    },
    render(renderer) {
      camera.updateMatrixWorld();
      matrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(previous);
      updates++;
      triangles = renderer.info.render.triangles;
    },
    async prepare(renderer) {
      const previous=renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      try {
        await renderer.compileAsync(scene,camera);
        // The frustum moves. Bind every caster variant once so the first
        // newly visible branch doesn't query GL program state mid-flight.
        for (const proxy of scene.children) proxy.frustumCulled=false;
        renderer.render(scene,camera);
      } finally {
        for (const proxy of scene.children) proxy.frustumCulled=true;
        renderer.setRenderTarget(previous);
      }
    },
    stats:() => ({updates,triangles,position:camera.position.toArray()}),
    dispose() { target.dispose(); materials.forEach(material => material.dispose()); },
  };
}

const shadowsGLSL = `
  varying vec3 m6Position;
  uniform highp sampler2DShadow m6SkyMap, m6KeyMap;
  uniform mat4 m6SkyMatrix, m6KeyMatrix;
  uniform vec3 m6SkyCenter, m6KeyPosition;
  uniform float m6SkyGain, m6KeyGain, m6KeyEnergy, m6Softness;
  float m6Filter(highp sampler2DShadow map, vec3 uvz, float width) {
    if (m6Softness == 0.) return texture(map, uvz);
    vec2 a = vec2(.94,.342) * width * m6Softness, b = vec2(-a.y,a.x);
    return .20 * (texture(map, uvz) + texture(map, uvz+vec3(a,0.)) +
      texture(map, uvz-vec3(a,0.)) + texture(map, uvz+vec3(b,0.)) + texture(map, uvz-vec3(b,0.)));
  }
  float m6SkyShade() {
    if (m6SkyGain <= 0.) return 1.;
    float range = 1.-smoothstep(4.2,8.,distance(m6Position,m6SkyCenter));
    if (range <= 0.) return 1.;
    vec3 q = (m6SkyMatrix * vec4(m6Position,1.)).xyz*.5+.5;
    if (q.z <= 0. || q.z >= 1.) return 1.;
    q.z -= .0018;
    return mix(1.,m6Filter(m6SkyMap,q,3.2/${skySize}.),range*m6SkyGain);
  }
  float m6KeyShade() {
    if (m6KeyGain <= 0. || any(greaterThan(abs(m6Position-m6KeyPosition),vec3(5.7)))) return 1.;
    vec4 p = m6KeyMatrix * vec4(m6Position,1.);
    if (p.w <= 0.) return 1.;
    vec3 q = p.xyz/p.w*.5+.5;
    float edge = max(abs(q.x-.5), abs(q.y-.5));
    float envelope = (1.-smoothstep(.41,.49,edge)) * (1.-smoothstep(3.4,5.7,p.w));
    if (envelope <= 0. || q.z <= 0. || q.z >= 1.) return 1.;
    q.z -= .0012;
    return mix(1.,m6Filter(m6KeyMap,q,2.8/${keySize}.),envelope*m6KeyGain);
  }
`;

export function createDesktopShadows(renderer, scene, sun, foliage, eaves) {
  const sky = shadowPass(skySize,new T.OrthographicCamera(-skyExtent,skyExtent,skyExtent,-skyExtent,.12,34));
  const key = shadowPass(keySize,new T.PerspectiveCamera(144,1,.10,6.5));
  sky.init(renderer);key.init(renderer);
  const source = new T.Vector3(-5.6,1.99,23.94);
  const target = new T.Vector3(-5.6,1.49,25.05);
  const spot = new T.SpotLight(0xffb376,0,5.7,keyAngle,.35,2);
  scene.add(spot,spot.target);
  const skyDirection = sun.position.clone().sub(sun.target.position).normalize();
  const right = new T.Vector3().crossVectors(T.Object3D.DEFAULT_UP,skyDirection).normalize();
  const up = new T.Vector3().crossVectors(skyDirection,right);
  const center = new T.Vector3(), forward = new T.Vector3(), snapped = new T.Vector3();
  const skyCenter = {value:center}, skyGain = {value:1}, keyGain = {value:0}, softness = {value:1};
  const keyEnergy = {value:0};
  const uniforms = {m6SkyMap:sky.depth,m6KeyMap:key.depth,m6SkyMatrix:sky.matrix,m6KeyMatrix:key.matrix,
    m6SkyCenter:skyCenter,m6SkyGain:skyGain,m6KeyGain:keyGain,m6Softness:softness,
    m6KeyPosition:{value:spot.position},m6KeyEnergy:keyEnergy};
  const skyMaterials = new Map();
  const solid = new T.MeshDepthMaterial({side:T.DoubleSide,colorWrite:false});
  let priorWind = NaN, priorStrength = NaN, priorX = NaN, mode = 'soft';
  const lastSky = new T.Vector3(Infinity,Infinity,Infinity);
  function addSkyCaster(node, branch, family) {
    const original = node.material;
    if (!skyMaterials.has(original)) {
      const material = new T.MeshDepthMaterial({side:T.DoubleSide,colorWrite:false,
        map:family ? original.map : null,alphaTest:family ? .38 : 0});
      material.customProgramCacheKey = () => 'hoshimi-moving-depth-'+branch+'-'+family;
      material.onBeforeCompile = shader => {
        shader.uniforms.windTime = foliage.clock;
        shader.uniforms.windStrength = foliage.wind;
        shader.vertexShader = windVertex(shader.vertexShader,branch,Boolean(family));
      };
      skyMaterials.set(original,material);
    }
    sky.add(node,skyMaterials.get(original));
  }
  function apply(material, baked) {
    if (!material.isMeshStandardMaterial) return;
    const canopy = Boolean(leafFamily(material.name) || /bark|cedar-trunk|Native fallen leaves/.test(material.name));
    const before = material.onBeforeCompile, cache = material.customProgramCacheKey;
    material.customProgramCacheKey = () => cache.call(material)+'-hoshimi-shadows-'+canopy+'-'+Boolean(material.userData.exteriorCedar);
    material.onBeforeCompile = (shader,renderer) => {
      before.call(material,shader,renderer);
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader = 'varying vec3 m6Position;\n' + shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        vec4 m6Point = vec4(transformed,1.);
        #ifdef USE_INSTANCING
          m6Point = instanceMatrix*m6Point;
        #endif
        m6Position = (modelMatrix*m6Point).xyz;
      `);
      if(material.userData.exteriorCedar) {
        shader.vertexShader=shader.vertexShader.replace('#include <fog_vertex>',`
          #include <fog_vertex>
          #ifdef USE_FOG
            vFogDepth *= mix(1.,1.85,smoothstep(9.,32.,vFogDepth));
          #endif
        `);
      }
      shader.fragmentShader = shadowsGLSL + shader.fragmentShader;
      if (!baked) {
        shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>',
          T.ShaderChunk.lights_fragment_begin
            .replace('getSpotLightInfo( spotLight, geometryPosition, directLight );',
              'getSpotLightInfo( spotLight, geometryPosition, directLight ); if(directLight.visible) directLight.color *= m6KeyShade();')
            .replace('getDirectionalLightInfo( directionalLight, directLight );',
              'getDirectionalLightInfo( directionalLight, directLight );'+(canopy?' directLight.color *= m6SkyShade();':'')));
      }
    };
  }
  function update(renderer, camera, weights, steadyWeights) {
    let sum = 0, centerX = 0;
    for (const [i,value] of steadyWeights.entries()) {
      sum += value;
      centerX += value * (eaves[i][0] - source.x);
    }
    const current = weights.reduce((a,b) => a+b,0);
    const offset = .42*centerX/(sum+.7);
    spot.position.copy(source);
    spot.position.x += offset;
    spot.target.position.copy(target);
    spot.target.position.x += offset;
    spot.intensity = keyEnergy.value = current*.44;
    keyGain.value = mode === 'off' || mode === 'sky' ? 0 : smooth(current,0,.30);
    skyGain.value = mode === 'off' || mode.startsWith('key') ? 0 : .78;

    if (keyGain.value && priorX !== offset) {
      key.camera.position.copy(spot.position);
      key.camera.lookAt(spot.target.position);
      key.render(renderer);
      priorX = offset;
    }
    if (!skyGain.value) return;
    camera.getWorldDirection(forward);
    center.copy(camera.position).addScaledVector(forward,3.6);
    const unit = 2*skyExtent/skySize;
    const x = Math.round(center.dot(right)/unit)*unit;
    const y = Math.round(center.dot(up)/unit)*unit;
    const z = Math.round(center.dot(skyDirection)/unit)*unit;
    snapped.set(0,0,0).addScaledVector(right,x).addScaledVector(up,y).addScaledVector(skyDirection,z);
    const strength = foliage.wind.value, time = strength ? foliage.clock.value : 0;
    if (!snapped.equals(lastSky) || time !== priorWind || strength !== priorStrength) {
      sky.camera.position.copy(snapped).addScaledVector(skyDirection,17);
      sky.camera.lookAt(snapped);
      sky.render(renderer);
      lastSky.copy(snapped);
      priorWind = time; priorStrength = strength;
    }
  }
  return {apply,update,addSkyCaster, async prepare(renderer){await sky.prepare(renderer);await key.prepare(renderer);}, addKeyCaster:node => key.add(node,solid),
    capture(value) { mode=value; softness.value = Number(!value.endsWith('hard')); },
    metrics:() => ({sky:sky.stats(),key:key.stats(),center:center.toArray()}),
    dispose() { sky.dispose(); key.dispose(); solid.dispose(); }};
}
