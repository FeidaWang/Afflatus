import { LoadingManager } from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import dracoJS from 'three/addons/libs/draco/gltf/draco_wasm_wrapper.js?url';
import dracoWasm from 'three/addons/libs/draco/gltf/draco_decoder.wasm?url';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import transcoderJS from 'three/addons/libs/basis/basis_transcoder.js?url';
import transcoderWasm from 'three/addons/libs/basis/basis_transcoder.wasm?url';

// Resolve both Basis files from the installed three version in dev and in hashed builds.
export function createTextureLoader(renderer) {
  const files = { 'basis_transcoder.js': transcoderJS, 'basis_transcoder.wasm': transcoderWasm };
  const manager = new LoadingManager().setURLModifier(url => files[url] || url);
  return new KTX2Loader(manager).setWorkerLimit(3).detectSupport(renderer);
}

export function createGeometryLoader() {
  const files = { 'draco_wasm_wrapper.js': dracoJS, 'draco_decoder.wasm': dracoWasm };
  return new DRACOLoader(new LoadingManager().setURLModifier(url => files[url] || url)).setWorkerLimit(3);
}
