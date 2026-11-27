import * as THREE from "three";
import { cloneCharacter } from "./modelInstance";
import type { CompanionId } from "./companionProfiles";

export type CompanionRoles = {
  idle: string;
  greeting: string;
  gesture: string;
  error: string;
  speaking?: string;
  fidgets: readonly string[];
  alias: Readonly<Record<string, string>>;
};

export function authoredCompanionRoles(names: readonly string[]): CompanionRoles {
  const available = new Set(names);
  const pick = (...choices: string[]) => choices.find((name) => available.has(name)) ?? "idle_neutral";
  const greeting = pick("Bashful", "reaction_acknowledge", "reaction_happy");
  return {
    idle: pick("Happy", "Dwarf Idle", "idle_neutral", "idle_weight_shift", "idle_happy"),
    greeting,
    gesture: pick("Talking", "reaction_thinking", "reaction_acknowledge", "reaction_happy"),
    error: pick("Bored", "reaction_angry", "reaction_sad"),
    speaking: available.has("Talking") ? "Talking" : undefined,
    fidgets: ["Bored", "Bashful", "bored_look_around", "bored_look_away", "bored_shrug"].filter((name) => available.has(name)),
    alias: {
      "Kneeling Pointing": pick("Talking", "reaction_thinking", "reaction_acknowledge", "reaction_happy"),
      Clapping: pick("Happy", "celebrate_small", "celebrate_clap"),
      Angry: pick("Bored", "reaction_angry", "reaction_sad"),
      Rejected: pick("Bashful", "reaction_sad"),
      Surprised: pick("Happy", "reaction_surprise"),
    },
  };
}

type Bounds = { center: THREE.Vector3; size: THREE.Vector3 };
const idleBounds = new WeakMap<THREE.Object3D, Bounds>();

export type PreparedCompanion = Bounds & {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
  roles: CompanionRoles;
};

export function prepareCompanion(gltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }, id: CompanionId): PreparedCompanion {
  const roles = authoredCompanionRoles(gltf.animations.map((clip) => clip.name));
  const idle = gltf.animations.find((clip) => clip.name === roles.idle);
  if (!idle) throw new Error(`${id}: companion idle clip is missing`);
  let bounds = idleBounds.get(gltf.scene);
  if (!bounds) {
    // Fit the authored standing pose without changing Drei's cached source.
    const probe = cloneCharacter(gltf.scene);
    const mixer = new THREE.AnimationMixer(probe);
    mixer.clipAction(idle).play();
    mixer.update(0);
    probe.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(probe, true);
    bounds = { center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()) };
    idleBounds.set(gltf.scene, bounds);
    mixer.stopAllAction();
    mixer.uncacheRoot(probe);
  }
  // Full-body retargets own the head and root as well as the limbs. Additional
  // procedural pose layers would change the original Mixamo performance.
  return { scene: cloneCharacter(gltf.scene), clips: gltf.animations, roles, center: bounds.center.clone(), size: bounds.size.clone() };
}
