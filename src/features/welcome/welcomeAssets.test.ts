// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import provenance from '../../../public/welcome/provenance.json';

const ids = ['rosie', 'mxshy', 'ang3l', 'suki', 'jester'] as const;
const gltfs = new Map<string, GLTF>();
beforeAll(async () => {
  for (const id of ids) {
    const data = readFileSync(`public/characters/${id}.glb`);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }));
    gltfs.set(id, await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), ''));
  }
}, 60_000);

it.each(ids)('%s: plays the approved entrance clips on the accepted app rig without missing tracks or invalid transforms', id => {
  const data = readFileSync(`public/characters/${id}.glb`);
  expect(createHash('sha256').update(data).digest('hex')).toBe(provenance.rigs[id].acceptedModelSha256);
  const pack = readFileSync(`public/welcome/motions/${id}.json`);
  expect(createHash('sha256').update(pack).digest('hex')).toBe(provenance.clips[id].sha256);
  const clips = (JSON.parse(pack.toString()) as Parameters<typeof THREE.AnimationClip.parse>[0][]).map(j => THREE.AnimationClip.parse(j));
  expect(clips.map(c => c.name).sort()).toEqual([...provenance.clips[id].names].sort());
  const { scene, animations } = gltfs.get(id)!;
  const happy = animations.find(c => c.name === 'Happy')!;
  expect(happy).toBeDefined();
  const mixer = new THREE.AnimationMixer(scene);
  for (const clip of [...clips, happy]) {
    expect(clip.validate()).toBe(true);
    for (const track of clip.tracks) {
      const target = THREE.PropertyBinding.parseTrackName(track.name).nodeName;
      expect(scene.getObjectByName(target), `${id}/${clip.name}: ${track.name}`).toBeDefined();
    }
    mixer.stopAllAction();
    const action = mixer.clipAction(clip).setLoop(THREE.LoopRepeat, Infinity).play();
    for (const progress of [0, .1, .4, .7, .99, 1.1, 2.2]) {
      mixer.setTime(clip.duration * progress); scene.updateMatrixWorld(true);
      scene.traverse(node => { if ((node as THREE.Bone).isBone) expect(node.matrixWorld.elements.every(Number.isFinite)).toBe(true); });
    }
    expect(action.isRunning()).toBe(true);
  }
  mixer.stopAllAction(); mixer.uncacheRoot(scene);
});
