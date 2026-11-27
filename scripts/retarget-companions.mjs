// Run against a copy of the packaged models. Original deliveries are read-only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, prune } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";
import { retargetCompanionMotion } from "./lib/retarget-companion-motion.mjs";
import { loadFbxMotion } from "./lib/load-fbx-motion.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const arrayBuffer = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder,
});

export async function loadModel(bytes) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: "EXT_texture_webp", loadTexture: async () => new THREE.Texture() }));
  return loader.parseAsync(arrayBuffer(bytes), "");
}

export function appendMotion(doc, clip) {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const nodes = new Map(doc.getRoot().listNodes().map((node) => [THREE.PropertyBinding.sanitizeNodeName(node.getName()), node]));
  const animation = doc.createAnimation(clip.name);
  for (const track of clip.tracks) {
    const split = track.name.lastIndexOf(".");
    const node = nodes.get(track.name.slice(0, split));
    assert(node, `Missing animation target ${track.name}`);
    const property = track.name.slice(split + 1);
    const input = doc.createAccessor().setType("SCALAR").setArray(track.times).setBuffer(buffer);
    const output = doc.createAccessor().setType(property === "quaternion" ? "VEC4" : "VEC3")
      .setArray(track.values).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation("LINEAR");
    animation.addSampler(sampler);
    animation.addChannel(doc.createAnimationChannel().setTargetNode(node)
      .setTargetPath(property === "quaternion" ? "rotation" : "translation").setSampler(sampler));
  }
}

async function writeSourceReference(sourcesDir, outDir, names, registry) {
  const doc = new Document();
  const scene = doc.createScene("Mixamo source skeleton");
  for (const name of names) {
    const item = registry.clips.find((clip) => clip.slug === name);
    const bytes = await readFile(path.join(sourcesDir, item.file ?? `${name}.fbx`));
    const source = loadFbxMotion(bytes);
    if (!doc.getRoot().listNodes().length) {
      const visit = (object, parent) => {
        const node = doc.createNode(object.name).setTranslation(object.position.toArray())
          .setRotation(object.quaternion.toArray()).setScale(object.scale.toArray());
        parent.addChild(node);
        for (const child of object.children) visit(child, node);
      };
      visit(source, scene);
    }
    const clip = source.animations[0].clone();
    clip.name = name;
    appendMotion(doc, clip);
  }
  await doc.transform(dedup({ propertyTypes: ["Accessor"] }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await writeFile(path.join(outDir, "mixamo-reference.glb"), await io.writeBinary(doc));
}

async function main() {
  const [modelsDir, sourcesDir, outDir, ...options] = process.argv.slice(2);
  const selectionAt = options.indexOf("--selection");
  const selectionPath = selectionAt >= 0 ? options.splice(selectionAt, 2)[1] : undefined;
  assert(selectionAt < 0 || selectionPath, "--selection requires a registry JSON file");
  const ids = options;
  assert(modelsDir && sourcesDir && outDir, "Usage: node scripts/retarget-companions.mjs MODELS_DIR ORIGINAL_FBX_DIR OUTPUT_DIR [ids...]");
  await mkdir(outDir, { recursive: true });
  const registry = JSON.parse(await readFile(selectionPath ?? path.join(sourcesDir, "source-provenance.json"), "utf8"));
  const manifest = JSON.parse(await readFile(path.join(modelsDir, "manifest.json"), "utf8"));
  const report = { kind: "full-body-mixamo-retarget", sourceSelection: registry.source ?? "Original_Mixamo_Sources", models: [] };
  for (const entry of manifest.characters.filter((entry) => !ids.length || ids.includes(entry.id))) {
    const input = await readFile(path.join(modelsDir, `${entry.id}.glb`));
    const doc = await io.readBinary(input);
    const names = registry.selection === "replace" ? registry.clips.map((clip) => clip.slug) : entry.clips.map((clip) => clip.name);
    for (const animation of doc.getRoot().listAnimations()) animation.dispose();
    const modelReport = { id: entry.id, inputSha256: hash(input), sources: [], mapping: [], heightScale: 0 };
    for (const name of names) {
      const recorded = registry.clips.find((clip) => clip.slug === name);
      assert(recorded, `Unregistered Mixamo source ${name}`);
      const file = recorded.file ?? `${name}.fbx`;
      const bytes = await readFile(path.join(sourcesDir, file));
      assert.equal(hash(bytes), recorded.sha256, `Mixamo source hash mismatch: ${name}`);
      const source = loadFbxMotion(bytes);
      assert.equal(source.animations.length, 1);
      const target = await loadModel(input);
      const result = retargetCompanionMotion(target.scene, source, source.animations[0], name);
      appendMotion(doc, result.clip);
      modelReport.mapping = result.mapping;
      modelReport.heightScale = result.heightScale;
      modelReport.sources.push({ name, file, sha256: hash(bytes), duration: result.clip.duration });
    }
    await doc.transform(dedup({ propertyTypes: ["Accessor"] }),
      prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true, keepExtras: true }));
    const output = await io.writeBinary(doc);
    const reloaded = await loadModel(output);
    assert.deepEqual(reloaded.animations.map((clip) => clip.name), names);
    for (const clip of reloaded.animations) assert(clip.validate(), `${entry.id}: ${clip.name}`);
    await writeFile(path.join(outDir, `${entry.id}.glb`), output);
    entry.sha256 = hash(output);
    entry.bytes = output.byteLength;
    entry.clips = reloaded.animations.map(({ name, duration }) => ({ name, duration }));
    entry.motion = { type: "full-body-mixamo-retarget", source: registry.source ?? "Original_Mixamo_Sources", fps: 30,
      note: "Original full-body timing and bone directions, retargeted in world space with bone-roll conversion and hip-height scaling. No planted-leg adaptation, shoulder fitting or baked secondary-motion overlay." };
    entry.optimization = "Retains the previously optimized geometry, skin, materials and WebP textures. Plays the selected full-body Mixamo retargets; see motion-provenance.json. Lossless animation serialization; no motion damping or endpoint reshaping.";
    modelReport.outputSha256 = entry.sha256;
    report.models.push(modelReport);
    console.log(`${entry.id}: ${names.length} full-body clips; ${modelReport.mapping.length} mapped joints; ${output.byteLength} bytes`);
  }
  await writeFile(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(path.join(outDir, "motion-provenance.json"), JSON.stringify(report, null, 2) + "\n");
  await writeSourceReference(sourcesDir, outDir, [...new Set(report.models.flatMap((model) => model.sources.map((clip) => clip.name)))], registry);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
