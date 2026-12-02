import {
  HalfFloatType, PMREMGenerator, RepeatWrapping, SRGBColorSpace,
  ShaderMaterial, TextureLoader, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
export { loadLitter } from './desktopLitter.js';
export { makePond } from './desktopPond.js';
export { applyFinish, lacquerMaterial, refineTrunk, widenCedarSprays, washiShell, washiInscription } from './desktopMaterials.js';

// The M0 camera uses +2.65 stops, while the web renderer already applies 1.24.
export const duskExposure = 2 ** 2.65 / 1.24;
export const nightExposure = .30;

const decodeGLSL = `vec3 decodeRadiance(vec3 unit) {
  return unit / (8. * max(vec3(.0001), 1. - unit));
}`;
export async function loadEnvironment(renderer, root) {
  const loader = new TextureLoader();
  const results = await Promise.allSettled(['shakkei-dusk.avif', 'shakkei-sky.png','moss-field.avif','shakkei-reflection.avif']
    .map(file => loader.loadAsync(root + file)));
  const [panorama, skyMask, mossField, woodland] = results.map(result => result.value);
  let reflection;
  const dispose = () => { panorama?.dispose(); skyMask?.dispose(); mossField?.dispose(); woodland?.dispose(); reflection?.dispose(); };
  const generator = new PMREMGenerator(renderer);
  let thumbnail, quad;
  const previousTarget = renderer.getRenderTarget();
  try {
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    woodland.colorSpace = panorama.colorSpace = SRGBColorSpace;
    woodland.wrapS = panorama.wrapS = skyMask.wrapS = RepeatWrapping;
    // The PMREM and the pond share the full woodland. The primary dome
    // supplies the backdrop for the independently drawn cedar instances.
    thumbnail = new WebGLRenderTarget(1024,512,{type:HalfFloatType,depthBuffer:false});
    quad = new FullScreenQuad(new ShaderMaterial({
      uniforms:{panorama:{value:woodland}},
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
    return { panorama, skyMask, mossField, woodland, reflection, decodeGLSL, dispose };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    renderer.setRenderTarget(previousTarget);
    quad?.material.dispose(); quad?.dispose(); thumbnail?.dispose();
    generator.dispose();
  }
}
