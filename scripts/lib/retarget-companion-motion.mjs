import assert from "node:assert/strict";
import * as THREE from "three";

export function mixamoBoneName(name) {
  const body = {
    hips: "Hips", pelvis: "Hips", spine: "Spine", spine1: "Spine1", chest: "Spine2",
    neck: "Neck", head: "Head", clavicle: "Shoulder", upper_arm: "Arm", forearm: "ForeArm",
    hand: "Hand", thigh: "UpLeg", shin: "Leg", foot: "Foot", toe: "ToeBase",
  };
  const side = /([LR])$/.exec(name)?.[1];
  const stem = side ? name.slice(0, -1) : name;
  const finger = /^(thumb|index|middle|ring|pinky)_0?([123])$/.exec(stem);
  const joint = finger ? `Hand${finger[1][0].toUpperCase()}${finger[1].slice(1)}${finger[2]}` : body[stem];
  return joint ? `mixamorig${side === "L" ? "Left" : side === "R" ? "Right" : ""}${joint}` : undefined;
}

export function retargetCompanionMotion(target, source, sourceClip, name) {
  target.updateMatrixWorld(true);
  source.updateMatrixWorld(true);
  const bones = [];
  target.traverse((bone) => {
    if (!bone.isBone) return;
    const fromName = mixamoBoneName(bone.name);
    if (!fromName) return;
    const from = source.getObjectByName(fromName);
    if (from) {
      const rest = from.getWorldQuaternion(new THREE.Quaternion()).invert()
        .multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
      // Both rigs use +Y along the bone. Preserve its roll only: carrying the
      // target's A-pose swing into the motion would leave raised arms lowered.
      const roll = new THREE.Quaternion(0, rest.y, 0, rest.w).normalize();
      bones.push({ bone, from, offset: roll, rotations: [], positions: [] });
    }
  });
  const hip = bones.find(({ bone }) => bone.name === "hips" || bone.name === "pelvis");
  assert(hip && bones.length >= 35, "Incomplete humanoid bone mapping");
  const targetHip = hip.bone.getWorldPosition(new THREE.Vector3());
  const sourceHip = hip.from.getWorldPosition(new THREE.Vector3());
  const heightScale = targetHip.y / sourceHip.y;
  assert(heightScale > 0 && Number.isFinite(heightScale));
  const times = [...new Set(sourceClip.tracks.flatMap((track) => Array.from(track.times)))].sort((a, b) => a - b);
  const mixer = new THREE.AnimationMixer(source);
  const action = mixer.clipAction(sourceClip).setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const rotation = new THREE.Quaternion();
  const parentRotation = new THREE.Quaternion();
  const position = new THREE.Vector3();
  for (const time of times) {
    mixer.setTime(time);
    source.updateMatrixWorld(true);
    for (const pair of bones) {
      const { bone, from, offset } = pair;
      from.getWorldQuaternion(rotation).multiply(offset);
      if (bone.parent) {
        bone.parent.getWorldQuaternion(parentRotation);
        rotation.premultiply(parentRotation.invert());
      }
      bone.quaternion.copy(rotation).normalize();
      if (pair === hip) {
        from.getWorldPosition(position).sub(sourceHip).multiplyScalar(heightScale).add(targetHip);
        bone.position.copy(bone.parent ? bone.parent.worldToLocal(position) : position);
        pair.positions.push(...bone.position);
      }
      bone.updateMatrixWorld(true);
      pair.rotations.push(...bone.quaternion);
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(source);
  const tracks = bones.flatMap(({ bone, rotations, positions }) => [
    new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, rotations),
    ...(positions.length ? [new THREE.VectorKeyframeTrack(`${bone.name}.position`, times, positions)] : []),
  ]);
  return {
    clip: new THREE.AnimationClip(name, sourceClip.duration, tracks),
    mapping: bones.map(({ bone, from }) => [bone.name, from.name]),
    heightScale,
  };
}
