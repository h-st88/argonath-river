import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

let sharedDraco = null;

/**
 * Shared GLTFLoader pre-configured with our self-hosted Draco WASM decoder (`./draco/`)
 * so compressed .glb assets decode rapidly on GitHub Pages without external CDN requests.
 */
export function createGLTFLoader() {
  if (!sharedDraco) {
    sharedDraco = new DRACOLoader();
    sharedDraco.setDecoderPath('./draco/');
  }
  const loader = new GLTFLoader();
  loader.setDRACOLoader(sharedDraco);
  return loader;
}
