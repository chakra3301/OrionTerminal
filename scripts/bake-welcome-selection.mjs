import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadFbxMotion } from "./lib/load-fbx-motion.mjs";
import { retargetCompanionMotion } from "./lib/retarget-companion-motion.mjs";

const [preview, sources, only, manifest] = process.argv.slice(2);
assert(preview && sources, "Usage: node scripts/bake-welcome-selection.mjs PREVIEW_DIRECTORY SOURCE_DIRECTORY [COMPANION_ID] [SELECTION_MANIFEST_JSON]");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const report = only
  ? JSON.parse(await readFile(`${preview}/motions-selection/provenance.json`, "utf8"))
  : { kind: "welcome-selection-supplied-motion", animations: [] };
report.kind = "welcome-selection-supplied-motion";
const selections = (manifest ? JSON.parse(await readFile(manifest, "utf8")) : [
  ["suki", "GreatSwordSlash", "Great Sword Slash.fbx"],
  ["mxshy", "CastSpell", "Standing 2H Cast Spell 01.fbx"],
  ["ang3l", "JumpComposite", "jump_start_jump_loop_ninjajump_land_composite_mirrored_fit_anim_only.glb"],
]).filter(([id]) => !only || only === id);
assert(selections.every(([id, name, file]) => /^[a-z0-9-]+$/.test(id) && /^[A-Za-z0-9]+$/.test(name) && file === file.split(/[\\/]/).at(-1)), "Invalid selection manifest");
assert(!manifest || only, "A manifest requires a companion ID to preserve the other provenance entries");
assert(selections.length, `Unknown companion: ${only}`);
report.animations = report.animations.filter(({ id, name }) => !selections.some(([selected, clip]) => selected === id && (!manifest || clip === name)));
await mkdir(`${preview}/motions-selection`, { recursive: true });

for (const [id, name, file] of selections) {
  const modelBytes = await readFile(`${preview}/models-v2/${id}.glb`);
  const doc = await io.readBinary(modelBytes);
  const joints = new Set(doc.getRoot().listSkins().flatMap((skin) => skin.listJoints()));
  const nodes = new Map(doc.getRoot().listNodes().map((node) => {
    const object = joints.has(node) ? new THREE.Bone() : new THREE.Object3D();
    object.name = THREE.PropertyBinding.sanitizeNodeName(node.getName());
    object.position.fromArray(node.getTranslation());
    object.quaternion.fromArray(node.getRotation());
    object.scale.fromArray(node.getScale());
    return [node, object];
  }));
  for (const [node, object] of nodes) for (const child of node.listChildren()) object.add(nodes.get(child));
  const root = new THREE.Group();
  for (const node of doc.getRoot().listScenes()[0].listChildren()) root.add(nodes.get(node));
  const bytes = await readFile(`${sources}/${file}`);
  const gltf = file.endsWith(".glb")
    ? await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "")
    : null;
  const source = gltf?.scene ?? loadFbxMotion(bytes);
  const sourceClip = gltf?.animations[0] ?? source.animations[0];
  source.updateMatrixWorld(true); root.updateMatrixWorld(true);
  const sourceHip = source.getObjectByName("mixamorigHips").getWorldPosition(new THREE.Vector3());
  const targetHipName = root.getObjectByName("hips") ? "hips" : "pelvis";
  const targetHip = root.getObjectByName(targetHipName).getWorldPosition(new THREE.Vector3());
  const result = retargetCompanionMotion(root, source, sourceClip, name);
  assert(result.clip.validate());
  const serialized = THREE.AnimationClip.toJSON(result.clip);
  const parsed = THREE.AnimationClip.parse(serialized);
  const targetMixer = new THREE.AnimationMixer(root), sourceMixer = new THREE.AnimationMixer(source);
  for (const [mixer, clip] of [[targetMixer, parsed], [sourceMixer, sourceClip]]) {
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; action.play();
  }
  let maxDirectionDegrees = 0, frames = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const samples = [];
  let maxHipPositionError = 0;
  for (let frame = 0; frame <= Math.ceil(parsed.duration * 30); frame++) {
    const time = Math.min(frame / 30, parsed.duration);
    targetMixer.setTime(time); sourceMixer.setTime(time);
    root.updateMatrixWorld(true); source.updateMatrixWorld(true);
    for (const [to, from] of result.mapping) {
      a.set(0, 1, 0).transformDirection(root.getObjectByName(to).matrixWorld);
      b.set(0, 1, 0).transformDirection(source.getObjectByName(from).matrixWorld);
      maxDirectionDegrees = Math.max(maxDirectionDegrees, a.angleTo(b) * 180 / Math.PI);
    }
    a.copy(source.getObjectByName("mixamorigHips").getWorldPosition(b)).sub(sourceHip).multiplyScalar(result.heightScale).add(targetHip);
    root.getObjectByName(targetHipName).getWorldPosition(b);
    maxHipPositionError = Math.max(maxHipPositionError, a.distanceTo(b));
    if (frame % 3 === 0) samples.push({ time: +time.toFixed(3),
      right: root.getObjectByName("handR").getWorldPosition(a).toArray().map((v) => +v.toFixed(3)),
      left: root.getObjectByName("handL").getWorldPosition(b).toArray().map((v) => +v.toFixed(3)) });
    frames++;
  }
  assert(maxDirectionDegrees < .05, `${id}: retarget direction mismatch ${maxDirectionDegrees}`);
  assert(maxHipPositionError < .0001, `${id}: retarget hip position mismatch ${maxHipPositionError}`);
  const existing = manifest ? JSON.parse(await readFile(`${preview}/motions-selection/${id}.json`, "utf8")) : [];
  await writeFile(`${preview}/motions-selection/${id}.json`, JSON.stringify([...existing.filter((clip) => clip.name !== name), serialized]));
  report.animations.push({ id, name, file, sourceSha256: sha256(bytes), modelSha256: sha256(modelBytes),
    duration: parsed.duration, sourceClip: sourceClip.name, heightScale: result.heightScale,
    mappedJoints: result.mapping.length, frames, maxDirectionDegrees, maxHipPositionError, samples });
  console.log(`${id}: ${name}, ${parsed.duration.toFixed(3)}s, ${result.mapping.length} joints, ${frames} frames, max direction error ${maxDirectionDegrees.toFixed(6)}°, hip error ${maxHipPositionError.toExponential(3)}`);
}
await writeFile(`${preview}/motions-selection/provenance.json`, JSON.stringify(report, null, 2) + "\n");
