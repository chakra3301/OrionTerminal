import * as THREE from 'three';

const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const ENTRY = .32, JOIN = .65, BLEND = .18, FLIP_IN = .20;
const FLIP_START = ENTRY + JOIN;
const sourceTime = (t) => FLIP_IN + Math.max(0, t - FLIP_START);
export const FLIGHT = Object.freeze({ launch: ENTRY + .51, crest: FLIP_START + .4,
  spinStart: FLIP_START + .12, spinEnd: FLIP_START + .84,
  dive: FLIP_START + .66, impact: FLIP_START + 1.10, end: FLIP_START + 1.94 });
export function flightLift(t) {
  return 1.8 * smooth(FLIGHT.launch, FLIGHT.crest, t) * (1 - smooth(FLIGHT.dive, FLIGHT.impact, t));
}

export function makeAngelFlightMotion(actor) {
  const bones = [];
  actor.model.traverse((bone) => { if (bone.isBone) bones.push(bone); });
  const original = bones.map((bone) => ({ position: bone.position.clone(), quaternion: bone.quaternion.clone() }));
  const hip = actor.model.getObjectByName('pelvis');
  const index = bones.indexOf(hip), point = new THREE.Vector3();
  const makePose = () => bones.map(() => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() }));
  const jump = makePose(), flip = makePose();
  const clips = Object.fromEntries(['MixamoJumpingUp', 'MixamoStylishFlip'].map((name) => {
    const clip = actor.actions[name].getClip();
    return [name, { duration: clip.duration, tracks: clip.tracks.map((track) => {
      const binding = THREE.PropertyBinding.parseTrackName(track.name);
      return { bone: actor.model.getObjectByName(binding.nodeName), property: binding.propertyName, interpolant: track.createInterpolant() };
    }) }];
  }));
  function restore() {
    bones.forEach((bone, i) => { bone.position.copy(original[i].position); bone.quaternion.copy(original[i].quaternion); });
  }
  function sample(name, time, pose) {
    restore();
    const clip = clips[name];
    for (const track of clip.tracks) track.bone[track.property].fromArray(track.interpolant.evaluate(Math.min(time, clip.duration)));
    bones.forEach((bone, i) => { pose[i].position.copy(bone.position); pose[i].quaternion.copy(bone.quaternion); });
  }
  function floorOffset(name, time, pose) {
    sample(name, time, pose); actor.model.updateWorldMatrix(true, true);
    const y = Math.min(...['toeL', 'toeR'].map((name) => actor.model.getObjectByName(name).getWorldPosition(point).y));
    return (.095 - y) / actor.model.scale.y;
  }
  const jumpFloor = floorOffset('MixamoJumpingUp', 0, jump);
  const flipFloor = floorOffset('MixamoStylishFlip', 1.3, flip);
  sample('MixamoJumpingUp', JOIN, jump); sample('MixamoStylishFlip', FLIP_IN, flip);
  const align = jump[index].position.clone().sub(flip[index].position); align.y = flipFloor;
  const boost = flip[index].position.y + flipFloor - jump[index].position.y - jumpFloor;
  restore();
  const baseline = hip.getWorldPosition(point).y;

  function apply(t) {
    const jt = Math.min(Math.max(0, t - ENTRY), JOIN + BLEND);
    sample('MixamoJumpingUp', jt, jump);
    jump[index].position.y += jumpFloor + boost * smooth(.50, JOIN, jt);
    sample('MixamoStylishFlip', sourceTime(t), flip);
    flip[index].position.add(align);
    const join = smooth(FLIP_START, FLIP_START + BLEND, t), enter = smooth(0, ENTRY, t);
    bones.forEach((bone, i) => {
      bone.position.lerpVectors(jump[i].position, flip[i].position, join);
      bone.quaternion.slerpQuaternions(jump[i].quaternion, flip[i].quaternion, join);
      if (t < ENTRY) {
        bone.position.lerpVectors(original[i].position, bone.position, enter);
        bone.quaternion.slerpQuaternions(original[i].quaternion, bone.quaternion, enter);
      }
    });
    actor.model.updateWorldMatrix(true, true);
    return { lift: Math.max(0, hip.getWorldPosition(point).y - baseline), yaw: 0, bank: 0,
      phase: t < FLIGHT.launch ? 'warning / Mixamo takeoff' : t < FLIP_START ? 'Mixamo ascent'
        : t < FLIP_START + BLEND ? 'takeoff / flip crossfade' : t < FLIGHT.dive ? 'Mixamo aerial flip'
          : t < FLIGHT.impact ? 'Mixamo descent' : 'source landing / Studio reveal',
      source: t < FLIP_START ? 'Jumping Up' : 'Stylish Flip', sourceTime: t < FLIP_START ? jt : sourceTime(t), blend: join };
  }
  return { apply, restore, inspect: () => ({ clips: Object.keys(clips), joints: bones.length,
    playbackRate: 1, blendSeconds: BLEND, flipIn: FLIP_IN, jumpFloor, flipFloor, boost }) };
}
