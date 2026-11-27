// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import manifest from "../../../public/characters/manifest.json";
import { BUILTIN_CHARACTERS, DEFAULT_CHARACTER_ID } from "./catalog";
import type { CompanionId } from "./companionProfiles";
import { prepareCompanion } from "./companionRig";
import { CompanionAnimator } from "./companionAnimator";
import selection from "../../../scripts/companion-motion-selection.json";
import provenance from "../../../public/characters/motion-provenance.json";

const IDS: CompanionId[] = ["rosie", "mxshy", "ang3l", "suki", "jester"];
const gltfs = new Map<CompanionId, GLTF>();

beforeAll(async () => {
  for (const id of IDS) {
    const bytes = readFileSync(resolve("public/characters", `${id}.glb`));
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    // Actual image decoding and material appearance are checked in WebGL.
    loader.register(() => ({ name: "EXT_texture_webp", loadTexture: async () => new THREE.Texture() }));
    gltfs.set(id, await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ""));
  }
}, 60_000);

function meshes(scene: THREE.Object3D) {
  const result: THREE.SkinnedMesh[] = [];
  scene.traverse((node) => { if ((node as THREE.SkinnedMesh).isSkinnedMesh) result.push(node as THREE.SkinnedMesh); });
  return result;
}
function bones(scene: THREE.Object3D) {
  const result: THREE.Bone[] = [];
  scene.traverse((node) => { if ((node as THREE.Bone).isBone) result.push(node as THREE.Bone); });
  return result;
}

describe("the supplied companion lineup", () => {
  it("ships the five owner-selected motions on every character, keeping Rosie as default", () => {
    expect(BUILTIN_CHARACTERS.map((c) => c.id)).toEqual(IDS);
    expect(DEFAULT_CHARACTER_ID).toBe("rosie");
    expect(manifest.defaultCharacter).toBe("rosie");
    expect(manifest.characters.map((c) => c.id)).toEqual(IDS);
    expect(manifest.characters.reduce((n, c) => n + c.clips.length, 0)).toBe(25);
    for (const entry of manifest.characters) {
      expect(entry.clips.map((clip) => clip.name)).toEqual(selection.clips.map((clip) => clip.slug));
      const sources = provenance.models.find((model) => model.id === entry.id)!.sources;
      expect(sources.map(({ name, file, sha256 }) => ({ slug: name, file, sha256 }))).toEqual(selection.clips);
      expect(provenance.models.find((model) => model.id === entry.id)!.mapping.every(([, from]) => typeof from === "string" && from.startsWith("mixamorig"))).toBe(true);
      const bytes = readFileSync(resolve("public", entry.model.slice(1)));
      expect(bytes.byteLength).toBe(entry.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry.sha256);
      expect(bytes.byteLength).toBeLessThan(5_000_000);
      expect(entry.source.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
    for (const c of BUILTIN_CHARACTERS) {
      expect(c.card).toBeDefined();
      for (const file of [c.card!.art, c.card!.clean, c.card!.spec]) {
        if (file) expect(readFileSync(resolve("public", file.slice(1))).byteLength).toBeGreaterThan(1000);
      }
    }
  });

  it.each(IDS)("%s: retains the skin, clip names and full-body manifest durations", (id) => {
    const gltf = gltfs.get(id)!;
    const entry = manifest.characters.find((c) => c.id === id)!;
    expect(gltf.animations.map((clip) => clip.name)).toEqual(entry.clips.map((clip) => clip.name));
    expect(meshes(gltf.scene)[0]!.skeleton.bones.length).toBe({ rosie: 58, mxshy: 55, ang3l: 48, suki: 63, jester: 61 }[id]);
    expect(gltf.parser.json.images.length).toBe(id === "ang3l" ? 2 : 3);
    expect(gltf.parser.json.extensionsRequired).toContain("EXT_meshopt_compression");
    expect(entry.motion.type).toBe("full-body-mixamo-retarget");
    for (const [i, clip] of gltf.animations.entries()) {
      expect(clip.duration).toBeCloseTo(entry.clips[i]!.duration, 7);
      expect(clip.validate()).toBe(true);
    }
  });

  it.each(IDS)("%s: keeps full-body idle motion instead of planting the lower body", (id) => {
    const clip = gltfs.get(id)!.animations.find((c) => c.name === "Dwarf Idle")!;
    const thigh = clip.tracks.find((track) => track.name === "thighL.quaternion")!;
    const first = new THREE.Quaternion().fromArray(thigh.values);
    let swing = 0;
    for (let i = 0; i < thigh.values.length; i += 4) {
      swing = Math.max(swing, first.angleTo(new THREE.Quaternion().fromArray(thigh.values, i)));
    }
    expect(swing).toBeGreaterThan(0.05);
    const hip = clip.tracks.find((track) => /^(hips|pelvis)\.position$/.test(track.name))!;
    const height = Array.from(hip.values).filter((_, i) => i % 3 === 1);
    expect(Math.max(...height) - Math.min(...height)).toBeGreaterThan(0.01);
  });

  it.each(IDS)("%s: plays every authored clip on independent skeletons without stripping secondary tracks", (id) => {
    const gltf = gltfs.get(id)!;
    const sourcePose = bones(gltf.scene).map((b) => b.matrix.toArray());
    const a = prepareCompanion(gltf, id);
    const b = prepareCompanion(gltf, id);
    expect(a.clips).toBe(gltf.animations);
    expect(a.roles.idle).toBe("Happy");
    expect(a.size.toArray().every((n) => Number.isFinite(n) && n > 0)).toBe(true);
    expect(bones(a.scene)[0]).not.toBe(bones(b.scene)[0]);
    const animator = new CompanionAnimator(a.scene, a.clips, () => 0, a.roles);
    for (const clip of a.clips) {
      animator.update(0, true, clip.name);
      animator.mixer.setTime(clip.duration * 0.45);
      a.scene.updateMatrixWorld(true);
      for (const mesh of meshes(a.scene)) {
        mesh.skeleton.update();
        const count = mesh.geometry.attributes.position!.count;
        for (let i = 0; i < 128; i++) {
          const p = mesh.getVertexPosition(Math.floor(i * count / 128), new THREE.Vector3());
          expect(p.toArray().every(Number.isFinite), clip.name).toBe(true);
        }
      }
    }
    expect(bones(gltf.scene).map((bone) => bone.matrix.toArray())).toEqual(sourcePose);
    animator.dispose();
  }, 30_000);

  it.each(IDS)("%s: loops Happy and returns to it after reactions and preview", (id) => {
    const rig = prepareCompanion(gltfs.get(id)!, id);
    const animator = new CompanionAnimator(rig.scene, rig.clips, () => 0, rig.roles);
    expect(animator.idleName).toBe("Happy");
    const idle = animator.mixer.clipAction(rig.clips.find((c) => c.name === "Happy")!);
    animator.update(idle.getClip().duration * 2 + 0.25, false);
    expect(idle.isRunning()).toBe(true);
    expect(idle.loop).toBe(THREE.LoopRepeat);
    expect(idle.repetitions).toBe(Infinity);
    expect(idle.time).toBeCloseTo(0.25);
    for (const name of [rig.roles.greeting, rig.roles.gesture, rig.roles.error, ...rig.roles.fidgets, ...Object.values(rig.roles.alias)]) expect(animator.names).toContain(name);
    for (const name of ["Kneeling Pointing", "Clapping", "Angry", "Rejected", "Surprised"]) {
      const target = rig.roles.alias[name]!;
      animator.queue(name);
      animator.update(0.05, false);
      const action = animator.mixer.clipAction(rig.clips.find((c) => c.name === target)!);
      expect(action.isRunning(), name).toBe(true);
      for (let t = 0; t < action.getClip().duration + 0.6; t += 0.05) animator.update(0.05, false);
      expect(idle.getEffectiveWeight()).toBeCloseTo(1);
    }
    animator.update(200, true, "Happy");
    expect(animator.previewFinished).toBe(true);
    animator.update(0.5, false);
    expect(idle.isRunning()).toBe(true);
    expect(idle.loop).toBe(THREE.LoopRepeat);
    animator.setReducedMotion(true);
    const pose = bones(rig.scene).map((bone) => bone.quaternion.toArray());
    animator.queue(animator.greeting);
    animator.update(200, true, "Happy");
    expect(bones(rig.scene).map((bone) => bone.quaternion.toArray())).toEqual(pose);
    animator.setReducedMotion(false);
    animator.update(0.05, true);
    expect(idle.isRunning()).toBe(true);
    animator.dispose();
  });
});
