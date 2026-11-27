// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { CompanionAnimator } from "./companionAnimator";
import { characterBones, HorizontalRootAnchor, fitCharacter } from "./modelInstance";
import { useCompanionDebug } from "@/features/rosie/avatar/companionDebugStore";
import { authoredCompanionRoles } from "./companionRig";

function fixture() {
  const scene = new THREE.Group();
  const bone = new THREE.Bone();
  bone.name = "Hips";
  scene.add(bone);
  const clips = ["Texting While Standing", "Standing Greeting", "Angry", "Happy", "Talking", "Sad Idle", "Silly Dancing", "Joyful Jump", "Female Dynamic Pose"].map((name, i) =>
    new THREE.AnimationClip(name, 2, [new THREE.NumberKeyframeTrack("Hips.position[y]", [0, 2], [i + 1, i + 1])]),
  );
  return { bone, clips, animator: new CompanionAnimator(scene, clips, () => 0) };
}

function advance(animator: CompanionAnimator, seconds: number, idle = true, test: string | null = null) {
  for (let t = 0; t < seconds; t += 0.05) animator.update(0.05, idle, test);
}

describe("companion playback", () => {
  it("starts in Texting, completes an error while working, then revives the cached idle action", () => {
    const { animator, bone, clips } = fixture();
    animator.update(0.1, true);
    expect(bone.position.y).toBeCloseTo(1);
    expect(animator.idleName).toBe("Texting While Standing");
    expect(animator.gesture).toBe("Talking");
    animator.queue(animator.error);
    advance(animator, 1, false);
    expect(bone.position.y).toBeCloseTo(3);
    advance(animator, 2, false);
    expect(bone.position.y).toBeCloseTo(1);
    const idle = animator.mixer.clipAction(clips[0]!);
    expect(idle.enabled).toBe(true);
    expect(idle.isRunning()).toBe(true);
    expect(idle.getEffectiveWeight()).toBeCloseTo(1);
    animator.dispose();
  });

  it("switches every test clip and exits testing back to idle without a stuck pose", () => {
    const { animator, bone, clips } = fixture();
    for (const [index, clip] of clips.entries()) {
      advance(animator, 0.5, true, clip.name);
      expect(bone.position.y).toBeCloseTo(index + 1);
    }
    advance(animator, 0.5);
    expect(bone.position.y).toBeCloseTo(1);
    animator.queue(animator.greeting);
    advance(animator, 0.5);
    expect(bone.position.y).toBeCloseTo(2);
    advance(animator, 3);
    expect(bone.position.y).toBeCloseTo(1);
    animator.dispose();
  });

  it("previews the full clip once, holds its endpoint and replays on request", () => {
    const scene = new THREE.Group();
    const bone = new THREE.Bone(); bone.name = "Hips"; scene.add(bone);
    const clip = new THREE.AnimationClip("Long Gesture", 10, [new THREE.NumberKeyframeTrack("Hips.position[y]", [0, 10], [0, 10])]);
    const animator = new CompanionAnimator(scene, [clip]);
    animator.update(3.5, true, clip.name);
    expect(animator.previewFinished).toBe(false);
    expect(bone.position.y).toBeCloseTo(3.5);
    animator.update(6.5, true, clip.name);
    expect(animator.previewFinished).toBe(true);
    animator.update(2, true, clip.name);
    expect(bone.position.y).toBeCloseTo(10);
    animator.update(0.5, true, clip.name, 1);
    expect(animator.previewFinished).toBe(false);
    expect(bone.position.y).toBeCloseTo(0.5);
    animator.dispose();
  });

  it("loops Happy by default, switches to Talking for speech, and returns after reactions", () => {
    const scene = new THREE.Group();
    const bone = new THREE.Bone(); bone.name = "Hips"; scene.add(bone);
    const names = ["Dwarf Idle", "Bored", "Bashful", "Happy", "Talking"];
    const clips = names.map((name, index) => new THREE.AnimationClip(name, 2, [
      new THREE.NumberKeyframeTrack("Hips.position[y]", [0, 2], [index + 1, index + 1]),
    ]));
    const animator = new CompanionAnimator(scene, clips, () => 0, authoredCompanionRoles(names));
    const speak = (seconds: number) => {
      for (let t = 0; t < seconds; t += 0.05) animator.update(0.05, false, null, 0, true);
    };
    expect(bone.position.y).toBeCloseTo(4);
    animator.update(5, false);
    const happy = animator.mixer.clipAction(clips[3]!);
    expect(happy.isRunning()).toBe(true);
    expect(happy.time).toBeCloseTo(1);
    speak(5);
    expect(bone.position.y).toBeCloseTo(5);
    animator.queue("Rejected");
    speak(1);
    expect(bone.position.y).toBeCloseTo(3);
    speak(2);
    expect(bone.position.y).toBeCloseTo(5);
    advance(animator, 0.5);
    expect(bone.position.y).toBeCloseTo(4);
    animator.queue("Talking");
    advance(animator, 0.5);
    speak(3);
    expect(bone.position.y).toBeCloseTo(5);
    animator.setReducedMotion(true);
    speak(5);
    expect(bone.position.y).toBeCloseTo(4);
    animator.dispose();
  });

  it("lets a priority reaction interrupt an idle fidget and tolerates static uploads", () => {
    const { animator, bone } = fixture();
    advance(animator, 75.5);
    expect(bone.position.y).toBeCloseTo(4);
    animator.queue(animator.error);
    advance(animator, 1);
    expect(bone.position.y).toBeCloseTo(3);
    animator.dispose();
    const staticModel = new CompanionAnimator(new THREE.Group(), []);
    expect(() => staticModel.update(1, true)).not.toThrow();
    staticModel.dispose();
  });

  it("keeps existing fidgets and includes the new random motions without double-playing Texting", () => {
    for (const [choice, expected] of ["Happy", "Sad Idle", "Silly Dancing", "Joyful Jump", "Female Dynamic Pose"].entries()) {
      const { clips, bone, animator: original } = fixture();
      original.dispose();
      const animator = new CompanionAnimator(bone.parent!, clips, () => (choice + 0.1) / 5);
      advance(animator, 75.5);
      expect(bone.position.y).toBeCloseTo(clips.findIndex((clip) => clip.name === expected) + 1);
      animator.dispose();
    }
  });

  it("completes queued priority reactions in sequence so an added reaction does not erase Angry", () => {
    const { animator, bone } = fixture();
    animator.queue("Angry");
    animator.queue("Talking");
    advance(animator, 1, false);
    expect(bone.position.y).toBeCloseTo(3);
    advance(animator, 2, false);
    expect(bone.position.y).toBeCloseTo(5);
    advance(animator, 3, false);
    expect(bone.position.y).toBeCloseTo(1);
    animator.dispose();
  });
});

it("anchors horizontal motion in model space on rotated FBX rigs while preserving jump height", () => {
  const scene = new THREE.Group();
  const root = new THREE.Bone();
  root.name = "Root";
  root.rotation.x = -Math.PI / 2;
  const hips = new THREE.Bone();
  hips.name = "mixamorig:Hips";
  hips.position.z = 1;
  scene.add(root);
  root.add(hips);
  expect(characterBones(scene).hips).toBe(hips);
  const anchor = new HorizontalRootAnchor(scene, hips);
  hips.position.set(3, 4, 2);
  anchor.update();
  scene.updateMatrixWorld(true);
  const point = scene.worldToLocal(hips.getWorldPosition(new THREE.Vector3()));
  expect(point.x).toBeCloseTo(0);
  expect(point.z).toBeCloseTo(0);
  expect(point.y).toBeCloseTo(2);
});

it("fits wide wings and resets the tester when switching to a shorter clip list", () => {
  const scene = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 1));
  const fit = fitCharacter(scene, 1.7);
  expect(fit.scale * 4).toBeCloseTo(1.7);
  useCompanionDebug.setState({ names: Array(20).fill("clip"), index: 19 });
  useCompanionDebug.getState().setNames(["Idle"]);
  expect(useCompanionDebug.getState().index).toBe(0);
  scene.geometry.dispose();
});
