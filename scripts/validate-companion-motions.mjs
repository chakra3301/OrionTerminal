import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import * as THREE from "three";
import { loadModel } from "./retarget-companions.mjs";
import { loadFbxMotion } from "./lib/load-fbx-motion.mjs";

const [beforeDir, afterDir, sourcesDir] = process.argv.slice(2);
assert(beforeDir && afterDir && sourcesDir, "Usage: node scripts/validate-companion-motions.mjs BEFORE_DIR AFTER_DIR ORIGINAL_FBX_DIR");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const provenance = JSON.parse(await readFile(path.join(afterDir, "motion-provenance.json"), "utf8"));
const report = { models: [], totalClips: 0, totalFrames: 0, totalJointSamples: 0 };

function shape(doc) {
  const data = (accessor) => {
    const array = accessor.getArray();
    return [accessor.getType(), accessor.getNormalized(), hash(new Uint8Array(array.buffer, array.byteOffset, array.byteLength))];
  };
  return {
    meshes: doc.getRoot().listMeshes().map((mesh) => ({ name: mesh.getName(), primitives: mesh.listPrimitives().map((p) => ({
      attributes: p.listSemantics().sort().map((name) => [name, data(p.getAttribute(name))]), indices: data(p.getIndices()),
    })) })),
    skins: doc.getRoot().listSkins().map((skin) => ({ joints: skin.listJoints().map((n) => n.getName()), inverseBind: data(skin.getInverseBindMatrices()) })),
    nodes: doc.getRoot().listNodes().map((node) => ({ name: node.getName(), t: node.getTranslation(), r: node.getRotation(), s: node.getScale() })),
    textures: doc.getRoot().listTextures().map((texture) => hash(texture.getImage())),
  };
}

for (const entry of provenance.models) {
  const before = await io.read(path.join(beforeDir, `${entry.id}.glb`));
  const afterBytes = await readFile(path.join(afterDir, `${entry.id}.glb`));
  const after = await io.readBinary(afterBytes);
  assert.deepEqual(shape(after), shape(before), `${entry.id}: model/skin/texture data changed`);
  const [oldJSON, newJSON] = await Promise.all([io.writeJSON(before), io.writeJSON(after)]);
  assert.deepEqual(newJSON.json.materials, oldJSON.json.materials, `${entry.id}: materials changed`);
  const result = { id: entry.id, preservedModel: true, clips: [], maxDirectionDegrees: 0, maxHipError: 0 };
  for (const item of entry.sources) {
    const sourceBytes = await readFile(path.join(sourcesDir, item.file));
    assert.equal(hash(sourceBytes), item.sha256);
    const source = loadFbxMotion(sourceBytes);
    const target = await loadModel(afterBytes);
    source.updateMatrixWorld(true); target.scene.updateMatrixWorld(true);
    const pairs = entry.mapping.map(([to, from]) => [target.scene.getObjectByName(to), source.getObjectByName(from)]);
    assert(pairs.every(([to, from]) => to && from));
    const hip = pairs.find(([to]) => to.name === "hips" || to.name === "pelvis");
    const restSourceHip = hip[1].getWorldPosition(new THREE.Vector3());
    const restTargetHip = hip[0].getWorldPosition(new THREE.Vector3());
    const targetClip = target.animations.find((clip) => clip.name === item.name);
    assert.equal(targetClip.duration, source.animations[0].duration);
    const mixers = [new THREE.AnimationMixer(source), new THREE.AnimationMixer(target.scene)];
    [source.animations[0], targetClip].forEach((clip, i) => {
      const action = mixers[i].clipAction(clip).setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true; action.play();
    });
    let frames = 0, maxDirectionDegrees = 0, maxHipError = 0;
    const direction = [new THREE.Vector3(), new THREE.Vector3()];
    const expectedHip = new THREE.Vector3(), actualHip = new THREE.Vector3();
    for (let frame = 0; frame <= Math.ceil(targetClip.duration * 30); frame++) {
      const time = Math.min(frame / 30, targetClip.duration);
      mixers.forEach((mixer) => mixer.setTime(time));
      source.updateMatrixWorld(true); target.scene.updateMatrixWorld(true);
      for (const [to, from] of pairs) {
        direction[0].set(0, 1, 0).transformDirection(to.matrixWorld);
        direction[1].set(0, 1, 0).transformDirection(from.matrixWorld);
        const error = direction[0].angleTo(direction[1]) * 180 / Math.PI;
        assert(Number.isFinite(error));
        maxDirectionDegrees = Math.max(maxDirectionDegrees, error);
        report.totalJointSamples++;
      }
      hip[1].getWorldPosition(expectedHip).sub(restSourceHip).multiplyScalar(entry.heightScale).add(restTargetHip);
      hip[0].getWorldPosition(actualHip);
      maxHipError = Math.max(maxHipError, actualHip.distanceTo(expectedHip));
      frames++;
    }
    assert(maxDirectionDegrees < 0.05, `${entry.id}/${item.name}: joint direction differs by ${maxDirectionDegrees} degrees`);
    assert(maxHipError < 0.00001, `${entry.id}/${item.name}: hip motion differs by ${maxHipError}`);
    result.clips.push({ name: item.name, frames, maxDirectionDegrees, maxHipError });
    result.maxDirectionDegrees = Math.max(result.maxDirectionDegrees, maxDirectionDegrees);
    result.maxHipError = Math.max(result.maxHipError, maxHipError);
    report.totalFrames += frames; report.totalClips++;
    mixers.forEach((mixer) => mixer.stopAllAction());
  }
  report.models.push(result);
  console.log(`${entry.id}: ${result.clips.length} clips match source timing, bone directions and scaled hip motion; model/texture/skin preserved`);
}
await writeFile(path.join(afterDir, "motion-validation.json"), JSON.stringify(report, null, 2) + "\n");
console.log(`PASS: ${report.totalClips} clips, ${report.totalFrames} frames, ${report.totalJointSamples} joint samples`);
