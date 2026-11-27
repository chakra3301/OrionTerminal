// Run: node scripts/optimize-characters.mjs /path/to/read-only/companion-src
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, listTextureSlots, meshopt, prune, textureCompress } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = path.join(ROOT, "public/characters");
const REPORT = path.join(ROOT, "docs/alpha/companion-models-fidelity.md");
const MODELS = [
  ["rosie", "R.O.S.I.E", "Rosie_Mixamo_Animations.glb"],
  ["mxshy", "M.X.S.H.Y", "Mushroom_Mixamo_Animations.glb"],
  ["ang3l", "A.N.G.3.L", "Angel_Mixamo_Animations.glb"],
  ["suki", "S.U.K.I", "Suki_Mixamo_Animations.glb"],
  ["jester", "Jester", "Jester_Mixamo_Animations.glb"],
];
const OPTIMIZATION = "gltf-transform: dedup, prune, WebP 1024px q86, quantize, meshopt. No simplification or resampling; all triangles, materials, texture slots, joints and animation keys kept. Position 16-bit, normal 12-bit, UV 14-bit, skin weights 16-bit; Meshopt medium (lossless animation compression, no lossy filters).";
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder,
  "meshopt.decoder": MeshoptDecoder,
});
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const mb = (bytes) => (bytes / 1_000_000).toFixed(3);
const number = (value) => value === 0 ? "0" : value.toExponential(6);
const vec = (v) => `[${v.map((n) => n.toFixed(6)).join(", ")}]`;

function inventory(doc, bytes) {
  const root = doc.getRoot();
  return {
    bytes: bytes.byteLength,
    sha256: sha256(bytes),
    triangles: root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((sum, p) => {
      assert.equal(p.getMode(), 4, "Only triangle primitives are supported");
      return sum + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
    }, 0),
    extensions: root.listExtensionsUsed().map((e) => e.extensionName).sort(),
    materials: root.listMaterials().map((m) => ({
      name: m.getName(), extensions: m.listExtensions().map((e) => e.extensionName).sort(),
    })),
    textures: root.listTextures().map((t) => ({
      name: t.getName(), mime: t.getMimeType(), size: t.getSize(),
      bytes: t.getImage().byteLength, slots: listTextureSlots(t).sort(),
    })),
    joints: root.listSkins().map((s) => s.listJoints().map((n) => n.getName())),
    clips: root.listAnimations().map((a) => ({
      name: a.getName(),
      duration: Math.max(...a.listSamplers().map((s) => s.getInput().getMax([])[0])),
    })),
  };
}

// Compare normalized material JSON, resolving texture indices back to stable image names.
async function materials(doc) {
  const { json } = await io.writeJSON(doc);
  function normalize(value, key = "") {
    if (!value || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map((v) => normalize(v));
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k,
      k === "index" && key.endsWith("Texture")
        ? json.images[json.textures[v].extensions?.EXT_texture_webp?.source ?? json.textures[v].source].name
        : normalize(v, k),
    ]));
  }
  return normalize(json.materials);
}

function animationData(doc) {
  return doc.getRoot().listAnimations().map((a) => ({
    name: a.getName(), channels: a.listChannels().map((c) => {
      const s = c.getSampler();
      return {
        node: c.getTargetNode().getName(), path: c.getTargetPath(), interpolation: s.getInterpolation(),
        times: s.getInput().getArray().slice(), values: s.getOutput().getArray().slice(),
      };
    }),
  }));
}

async function load(bytes) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Node has no image decoder. Geometry and animation use the real loader; sharp checks images separately.
  loader.register(() => ({ name: "EXT_texture_webp", loadTexture: async () => new THREE.Texture() }));
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
}

function joints(scene) {
  const bones = new Map();
  scene.traverse((node) => {
    if (!node.isSkinnedMesh) return;
    for (const bone of node.skeleton.bones) {
      assert(!bones.has(bone.name) || bones.get(bone.name) === bone, `Ambiguous joint ${bone.name}`);
      bones.set(bone.name, bone);
    }
  });
  assert(bones.size > 0, "No skinned mesh joints");
  return bones;
}

function bounds(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  assert(!box.isEmpty() && [...box.min, ...box.max].every(Number.isFinite), "Invalid bounds");
  return { min: box.min.toArray(), max: box.max.toArray(), height: box.max.y - box.min.y };
}

async function fidelity(sourceBytes, outputBytes) {
  const source = await load(sourceBytes);
  const output = await load(outputBytes);
  const beforeBounds = bounds(source.scene);
  const afterBounds = bounds(output.scene);
  assert(beforeBounds.height > 0);
  const sourceBones = joints(source.scene);
  const outputBones = joints(output.scene);
  assert.deepEqual([...outputBones.keys()].sort(), [...sourceBones.keys()].sort());
  const pairs = [...sourceBones].map(([name, bone]) => [bone, outputBones.get(name)]);
  const mixers = [source, output].map((gltf) => new THREE.AnimationMixer(gltf.scene));
  const clips = [];
  for (const clip of source.animations) {
    const other = output.animations.find((a) => a.name === clip.name);
    assert(other, `Missing clip ${clip.name}`);
    assert.equal(other.duration, clip.duration);
    mixers.forEach((m) => m.stopAllAction());
    [clip, other].forEach((c, i) => {
      const action = mixers[i].clipAction(c);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
    });
    const stats = { name: clip.name, duration: clip.duration, frames: 0, samples: 0,
      positionMax: 0, positionSum: 0, rotationMax: 0, rotationSum: 0, scaleMax: 0, scaleSum: 0 };
    let firstPose;
    let moved = false;
    // Include t=0 and the exact final key even when duration is not an integer multiple of 1/30.
    for (let frame = 0; frame <= Math.ceil(clip.duration * 30); frame++) {
      const t = Math.min(frame / 30, clip.duration);
      mixers.forEach((m) => m.setTime(t));
      stats.frames++;
      if (!firstPose) firstPose = pairs.map(([a]) => ({
        position: a.position.clone(), quaternion: a.quaternion.clone(), scale: a.scale.clone(),
      }));
      for (const [index, [a, b]] of pairs.entries()) {
        const rest = firstPose[index];
        moved ||= a.position.distanceTo(rest.position) > 1e-7 ||
          1 - Math.abs(a.quaternion.dot(rest.quaternion) /
            Math.sqrt(a.quaternion.lengthSq() * rest.quaternion.lengthSq())) > 1e-10 ||
          a.scale.distanceTo(rest.scale) > 1e-7;
        const p = a.position.distanceTo(b.position);
        // Normalize before dot/acos: glTF's float32 quaternions can be slightly non-unit.
        const dot = Math.abs(a.quaternion.dot(b.quaternion) /
          Math.sqrt(a.quaternion.lengthSq() * b.quaternion.lengthSq()));
        const r = 2 * Math.acos(THREE.MathUtils.clamp(dot, -1, 1)) * 180 / Math.PI;
        const s = a.scale.distanceTo(b.scale);
        assert([p, r, s].every(Number.isFinite), `Non-finite joint sample: ${clip.name}`);
        stats.positionMax = Math.max(stats.positionMax, p); stats.positionSum += p;
        stats.rotationMax = Math.max(stats.rotationMax, r); stats.rotationSum += r;
        stats.scaleMax = Math.max(stats.scaleMax, s); stats.scaleSum += s;
        stats.samples++;
      }
    }
    assert(moved, `${clip.name}: sampling did not observe any joint motion`);
    const result = {
      name: stats.name, duration: stats.duration, frames: stats.frames, samples: stats.samples,
      positionMax: stats.positionMax, positionMean: stats.positionSum / stats.samples,
      positionMaxHeight: stats.positionMax / beforeBounds.height,
      positionMeanHeight: stats.positionSum / stats.samples / beforeBounds.height,
      rotationMax: stats.rotationMax, rotationMean: stats.rotationSum / stats.samples,
      scaleMax: stats.scaleMax, scaleMean: stats.scaleSum / stats.samples,
    };
    assert(result.rotationMax <= 0.5, `${clip.name}: rotation exceeds 0.5 degrees`);
    assert(result.positionMaxHeight <= 0.002, `${clip.name}: position exceeds 0.2% of height`);
    assert(result.scaleMax <= 1e-6, `${clip.name}: scale changed`);
    clips.push(result);
  }
  mixers.forEach((m, i) => { m.stopAllAction(); m.uncacheRoot([source, output][i].scene); });
  return { beforeBounds, afterBounds, joints: pairs.length, clips };
}

async function optimize(src, id, name, originalFile) {
  const sourceBytes = await readFile(path.join(src, `${id}.glb`));
  const doc = await io.readBinary(sourceBytes);
  const rawJSON = JSON.parse(sourceBytes.subarray(20, 20 + sourceBytes.readUInt32LE(12)).toString());
  assert.deepEqual((rawJSON.extensionsUsed ?? []).sort(), doc.getRoot().listExtensionsUsed().map((e) => e.extensionName).sort(), "Unsupported source extension");
  const before = inventory(doc, sourceBytes);
  const sourceMaterials = await materials(doc);
  const sourceAnimations = animationData(doc);
  await doc.transform(
    dedup({ keepUniqueNames: true }),
    prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true, keepExtras: true }),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024], quality: 86 }),
    // Medium avoids the high preset's lossy animation filters; original keyframes stay bit-exact.
    meshopt({ encoder: MeshoptEncoder, level: "medium", quantizePosition: 16, quantizeNormal: 12,
      quantizeTexcoord: 14, quantizeWeight: 16 }),
  );
  const bytes = await io.writeBinary(doc);
  const reloaded = await io.readBinary(bytes);
  const after = inventory(reloaded, bytes);
  assert.equal(after.triangles, before.triangles, `${id}: triangle count changed`);
  assert.deepEqual(after.clips, before.clips, `${id}: clip names or durations changed`);
  assert.deepEqual(after.joints, before.joints, `${id}: skin joints changed`);
  assert.deepEqual(await materials(reloaded), sourceMaterials, `${id}: materials or texture slots changed`);
  assert.deepEqual(animationData(reloaded), sourceAnimations, `${id}: animation keyframes changed`);
  for (const extension of before.extensions) assert(after.extensions.includes(extension), `${id}: lost ${extension}`);
  assert.equal(after.textures.length, before.textures.length, `${id}: texture count changed`);
  for (const texture of reloaded.getRoot().listTextures()) {
    const metadata = await sharp(texture.getImage()).metadata();
    assert.equal(metadata.format, "webp");
    assert(metadata.width <= 1024 && metadata.height <= 1024);
  }
  const comparison = await fidelity(sourceBytes, bytes);
  await writeFile(path.join(OUT, `${id}.glb`), bytes);
  console.log(`${id}: ${before.bytes} -> ${after.bytes} bytes; triangles ${before.triangles} -> ${after.triangles}; ${after.clips.length} clips; fidelity PASS`);
  return { id, name, originalFile, before, after, comparison };
}

function report(models, src) {
  const totalClips = models.reduce((sum, m) => sum + m.after.clips.length, 0);
  const lines = ["# Companion models v2 report", "",
    "Generated preservation report for the shipped companion assets. Inputs are read-only. Runtime integration and visual acceptance are tracked in companion-models-integration.md.", "",
    `Input directory: \`${src}\`. The owner's original filenames are recorded below and in the manifest.`, "",
    "## Pipeline and preservation", "", OPTIMIZATION, "",
    "All glTF-Transform extensions are registered. Unknown source extensions fail the run. Solid textures, vertex attributes and leaf nodes are retained. Material JSON (including all extension parameters and texture-slot assignments), skin joint lists, clip names/durations, and every animation input/output array are compared before and after serialization. No keyframe cleanup or resampling is needed. Meshopt reorders vertices/triangles for compression without removing triangles.", "",
    "M.X.S.H.Y has UV coordinates outside [0,1]; glTF-Transform leaves that UV accessor at its original floating-point precision instead of quantizing it. The other UV accessors use 14 bits. No UVs are clamped or discarded.", "",
    "WebP conversion and 2K → 1K resizing follow the supplied pipeline and are lossy. Numeric checks do not establish pixel-identical texture appearance; visual acceptance is recorded separately in companion-models-integration.md. Normal/ORM/base-color slots are retained; none of the supplied files contains an emissive texture slot.", "",
    "## Size and geometry", "", "MB below is decimal (1,000,000 bytes).", "",
    "| Model | Input bytes (MB) | Output bytes (MB) | Reduction | Triangles before → after | Joints | Clips |",
    "|---|---:|---:|---:|---:|---:|---:|",
  ];
  for (const m of models) lines.push(`| ${m.name} | ${m.before.bytes} (${mb(m.before.bytes)}) | ${m.after.bytes} (${mb(m.after.bytes)}) | ${(100 * (1 - m.after.bytes / m.before.bytes)).toFixed(1)}% | ${m.before.triangles} → ${m.after.triangles} | ${m.comparison.joints} | ${m.after.clips.length} |`);
  for (const m of models) {
    lines.push("", `## ${m.name} (${m.id})`, "", `Owner's filename: \`${m.originalFile}\`; read-only copy: \`${m.id}.glb\`.`, "",
      `Source SHA-256: \`${m.before.sha256}\`.`, "", `Output SHA-256: \`${m.after.sha256}\`.`, "",
      "### Textures", "", "| Texture name | Slots | Input format / dimensions / bytes | Output format / dimensions / bytes |", "|---|---|---|---|");
    for (const t of m.before.textures) {
      const u = m.after.textures.find((u) => u.name === t.name);
      assert(u, `Lost named texture ${t.name}`);
      assert.deepEqual(u.slots, t.slots);
      lines.push(`| ${t.name} | ${t.slots.join(", ")} | ${t.mime} / ${t.size.join("×")} / ${t.bytes} | ${u.mime} / ${u.size.join("×")} / ${u.bytes} |`);
    }
    lines.push("", "### Materials and extensions", "");
    for (const mat of m.before.materials) lines.push(`- ${mat.name}: ${mat.extensions.join(", ") || "no material extension"}; retained with identical parameters and slots.`);
    lines.push("", `Source extensions: ${m.before.extensions.join(", ")}. Output extensions: ${m.after.extensions.join(", ")}.`, "",
      "### Bounding boxes", "", "World-space, all vertices after skinning in the supplied default pose; no animation action active. Model height for position normalization uses the original box's Y extent.", "",
      "| | Minimum | Maximum | Height |", "|---|---|---|---:|",
      `| Original | ${vec(m.comparison.beforeBounds.min)} | ${vec(m.comparison.beforeBounds.max)} | ${m.comparison.beforeBounds.height.toFixed(9)} |`,
      `| Optimized | ${vec(m.comparison.afterBounds.min)} | ${vec(m.comparison.afterBounds.max)} | ${m.comparison.afterBounds.height.toFixed(9)} |`, "",
      "### Clips and fidelity", "", "| Clip | Duration (s) | Frames | Position max (units) | Position mean (units) | Position max (% height) | Position mean (% height) | Rotation max (°) | Rotation mean (°) | Scale max | Scale mean | Pass |",
      "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|");
    for (const c of m.comparison.clips) lines.push(`| ${c.name} | ${c.duration.toFixed(9)} | ${c.frames} | ${number(c.positionMax)} | ${number(c.positionMean)} | ${number(100 * c.positionMaxHeight)} | ${number(100 * c.positionMeanHeight)} | ${number(c.rotationMax)} | ${number(c.rotationMean)} | ${number(c.scaleMax)} | ${number(c.scaleMean)} | PASS |`);
  }
  lines.push("", "## Fidelity method and result", "",
    `Three.js GLTFLoader with MeshoptDecoder loads both versions. All ${totalClips} clips are played independently with AnimationMixer (LoopOnce, clamped at the end), sampling t=0, each 1/30-second tick and the exact final time. Every clip must produce observable joint motion, preventing a static-pose comparison from passing. Every skin joint is paired by unique name. Local positions, normalized quaternion angular distance (q and −q equivalent) and local scales are compared. Position and scale errors are Euclidean vector distances. Means cover all joints at all sampled times in each clip. Rotation values near zero can include floating-point acos roundoff even though all animation keyframe arrays are bit-identical.`, "",
    "PASS thresholds: maximum rotation ≤ 0.5° and maximum position ≤ 0.2% of original model height. Scale is also checked (maximum ≤ 0.000001). All clips pass. Position quantization uses 16 bits, normals 12 bits, UVs 14 bits, weights 16 bits from the first run; no fidelity-driven bit escalation or resampling tolerance was needed. Meshopt medium deliberately preserves full-precision animation data.", "",
    "## Gates", "", "```text",
    `node scripts/optimize-characters.mjs ${src}`,
    `PASS: 5 models; ${totalClips} clips; all preservation and 30 fps fidelity checks passed.`,
    "Runtime checks and visual acceptance: see companion-models-integration.md.", "```", "",
    "## Remaining work / limitations", "",
    ...models.filter((m) => m.after.bytes > 4_000_000).map((m) => `- ${m.name} is ${mb(m.after.bytes)} MB, above the approximate 4 MB target; preservation takes priority.`),
    "- WebP resizing is lossy; runtime checks and visual acceptance are recorded separately in companion-models-integration.md.", "",
  );
  return lines.join("\n");
}

async function main() {
  assert(process.argv.length === 3, "Usage: node scripts/optimize-characters.mjs <input-directory>");
  const src = path.resolve(process.argv[2]);
  assert.notEqual(src, OUT, "Input and output directories must differ");
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  await mkdir(OUT, { recursive: true });
  const models = [];
  for (const [id, name, originalFile] of MODELS) models.push(await optimize(src, id, name, originalFile));
  const manifest = { schemaVersion: 2, defaultCharacter: "rosie", characters: models.map((m) => ({
    id: m.id, name: m.name, model: `/characters/${m.id}.glb`, sha256: m.after.sha256, bytes: m.after.bytes,
    source: { file: m.originalFile, sha256: m.before.sha256 }, optimization: OPTIMIZATION, clips: m.after.clips,
  })) };
  const markdown = report(models, src);
  await writeFile(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  await mkdir(path.dirname(REPORT), { recursive: true });
  await writeFile(REPORT, markdown);
  console.log(`PASS: 5 models; ${models.reduce((n, m) => n + m.after.clips.length, 0)} clips; all preservation and 30 fps fidelity checks passed.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
