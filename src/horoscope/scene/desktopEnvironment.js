import {
  HalfFloatType, MeshPhysicalMaterial, PMREMGenerator, RepeatWrapping, SRGBColorSpace,
  ShaderMaterial, TextureLoader, Vector3, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import layout from './layout.json';

// The M0 camera uses +2.65 stops, while the web renderer already applies 1.24.
export const duskExposure = 2 ** 2.65 / 1.24;
export const nightExposure = .30;

const decodeGLSL = `vec3 decodeRadiance(vec3 unit) {
  return unit / (8. * max(vec3(.0001), 1. - unit));
}`;
export async function loadEnvironment(renderer, root) {
  const loader = new TextureLoader();
  const results = await Promise.allSettled(['shakkei-dusk.avif', 'shakkei-sky.png']
    .map(file => loader.loadAsync(root + file)));
  const [panorama, skyMask] = results.map(result => result.value);
  let reflection;
  const dispose = () => { panorama?.dispose(); skyMask?.dispose(); reflection?.dispose(); };
  const generator = new PMREMGenerator(renderer);
  let thumbnail, quad;
  const previousTarget = renderer.getRenderTarget();
  try {
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    panorama.colorSpace = SRGBColorSpace;
    panorama.wrapS = skyMask.wrapS = RepeatWrapping;
    // Use the sharp 4K panorama on the dome. The reflection convolutions only
    // need 256px cube faces and can share the already decoded source image.
    thumbnail = new WebGLRenderTarget(1024,512,{type:HalfFloatType,depthBuffer:false});
    quad = new FullScreenQuad(new ShaderMaterial({
      uniforms:{panorama:{value:panorama}},
      vertexShader:`varying vec2 sampleUv;
        void main() { sampleUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader:`varying vec2 sampleUv; uniform sampler2D panorama;
        ${decodeGLSL}
        void main() { gl_FragColor = vec4(decodeRadiance(texture2D(panorama, sampleUv).rgb), 1.); }`,
    }));
    renderer.setRenderTarget(thumbnail);
    quad.render(renderer);
    renderer.setRenderTarget(previousTarget);
    reflection = generator.fromEquirectangular(thumbnail.texture);
    return { panorama, skyMask, reflection, decodeGLSL, dispose };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    renderer.setRenderTarget(previousTarget);
    quad?.material.dispose(); quad?.dispose(); thumbnail?.dispose();
    generator.dispose();
  }
}

export function makePondMaterial(lighting) {
  const material = new MeshPhysicalMaterial({color:0x182d30, roughness:.095, ior:1.333});
  // Local emitters are absent from the outdoor probe. Intersect the reflected
  // view ray with their finite paper bodies, using their live light weights.
  const emitters = [
    ...layout.eavesAnchors.map(([x,y,z]) => new Vector3(x,y-.29,z)),
    ...layout.trailPosts.map(([x,z]) => new Vector3(x+.30,1,z)),
  ];
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      lampPositions:{value:emitters}, eavesLevels:lighting.lamps, pathLevel:lighting.fixed,
    });
    shader.vertexShader = 'varying vec3 pondPosition;\n' + shader.vertexShader
      .replace('#include <project_vertex>', '#include <project_vertex>\n pondPosition = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = `
      varying vec3 pondPosition;
      uniform vec3 lampPositions[${emitters.length}];
      uniform vec4 eavesLevels;
      uniform float pathLevel;
    ` + shader.fragmentShader
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec2 p = pondPosition.xz;
        vec3 waterNormal = normalize(vec3(.017 * cos(p.x*7. + p.y*5.),
          1., .023 * cos(p.y*11. - p.x*3.)));
        normal = mat3(viewMatrix) * waterNormal;
      `)
      .replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        vec3 viewRay = normalize(cameraPosition - pondPosition);
        vec3 mirrorRay = reflect(-viewRay, waterNormal);
        float fresnel = .0204 + .9796 * pow(1. - max(dot(viewRay, waterNormal), 0.), 5.);
        for (int i = 0; i < ${emitters.length}; ++i) {
          vec3 toLamp = lampPositions[i] - pondPosition;
          float along = dot(mirrorRay, toLamp);
          vec3 miss = toLamp - mirrorRay * along;
          // Project the tall paper lantern as an ellipsoid, broadened by roughness.
          vec3 radius = vec3(.13, .22, .13) + max(along, 0.) * .012;
          vec3 offset = miss / radius;
          float shape = exp(-2. * dot(offset, offset)) * step(0., along);
          float level = i < 4 ? eavesLevels[min(i, 3)] : pathLevel;
          reflectedLight.directSpecular += vec3(5., 2.15, .68) * fresnel * shape * level;
        }
      `);
  };
  return material;
}
