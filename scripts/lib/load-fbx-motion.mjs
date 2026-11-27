import { Loader, LoadingManager, Texture } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

// Retargeting reads transforms and skin structure, never the FBX's embedded
// image pixels. Keep this Node-only path free of DOM decoding and image URLs.
export function loadFbxMotion(bytes) {
  class MotionTextureLoader extends Loader {
    load() { return new Texture(); }
  }
  const manager = new LoadingManager().addHandler(/.*/, new MotionTextureLoader());
  const previousWindow = globalThis.window;
  globalThis.window = { URL: { createObjectURL: () => "blob:unused-motion-texture" } };
  try {
    return new FBXLoader(manager).parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}
