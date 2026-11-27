import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import draco3d from 'draco3d';
import { MeshoptSimplifier } from 'meshoptimizer';

const directory = path.resolve(process.argv[2] || '../Orion_Terminal-worktrees/logs/welcome-prototype');
const source = await fs.readFile(path.join(directory, 'files/sword-chakra.glb'));
const jsonLength = source.readUInt32LE(12), original = JSON.parse(source.subarray(20, 20 + jsonLength));
const primitive = original.meshes[0].primitives[0], extension = primitive.extensions.KHR_draco_mesh_compression;
const view = original.bufferViews[extension.bufferView], binaryStart = 28 + jsonLength;
const compressed = source.subarray(binaryStart + (view.byteOffset || 0), binaryStart + (view.byteOffset || 0) + view.byteLength);
const module = await draco3d.createDecoderModule({}), decoder = new module.Decoder();
const buffer = new module.DecoderBuffer(); buffer.Init(new Int8Array(compressed), compressed.length);
const mesh = new module.Mesh(), status = decoder.DecodeBufferToMesh(buffer, mesh);
if (!status.ok()) throw new Error(status.error_msg());
const readAttribute = (id) => {
  const attribute = decoder.GetAttributeByUniqueId(mesh, id), values = new module.DracoFloat32Array();
  decoder.GetAttributeFloatForAllPoints(mesh, attribute, values);
  const result = Float32Array.from({ length: values.size() }, (_, i) => values.GetValue(i));
  module.destroy(values); return result;
};
const positions = readAttribute(extension.attributes.POSITION), normals = readAttribute(extension.attributes.NORMAL);
const indices = new Uint32Array(mesh.num_faces() * 3), face = new module.DracoInt32Array();
for (let i = 0; i < mesh.num_faces(); i++) {
  decoder.GetFaceFromMesh(mesh, i, face);
  for (let j = 0; j < 3; j++) indices[i * 3 + j] = face.GetValue(j);
}
await MeshoptSimplifier.ready;
// Smaller copies need the actual silhouette, without multiplying the two-million-triangle source.
const [reduced, error] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, normals, 3, [.02, .02, .02], null, 60000, .004, ['Prune', 'Permissive']);
const [remap, count] = MeshoptSimplifier.compactMesh(reduced);
const pos = new Float32Array(count * 3), normal = new Float32Array(count * 3);
for (let i = 0; i < remap.length; i++) if (remap[i] < count) {
  pos.set(positions.subarray(i * 3, i * 3 + 3), remap[i] * 3);
  normal.set(normals.subarray(i * 3, i * 3 + 3), remap[i] * 3);
}
const arrays = [pos, normal, reduced], chunks = arrays.map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength));
const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < pos.length; i++) { min[i % 3] = Math.min(min[i % 3], pos[i]); max[i % 3] = Math.max(max[i % 3], pos[i]); }
const provenance = { source: 'sword-chakra.glb', sha256: createHash('sha256').update(source).digest('hex'),
  sourceTriangles: indices.length / 3, triangles: reduced.length / 3, vertices: count, normalizedAttributeError: error,
  algorithm: 'installed meshoptimizer simplifyWithAttributes, normal weight .02, target 20k triangles / .004 error, Prune/Permissive' };
const gltf = { asset: { version: '2.0', generator: 'Orion Studio sword rain LOD' }, scene: 0, scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: 'OrionSwordRainLOD' }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }] }],
  buffers: [{ byteLength: chunks.reduce((n, b) => n + b.length, 0) }],
  bufferViews: chunks.map((b, i) => ({ buffer: 0, byteOffset: chunks.slice(0, i).reduce((n, b) => n + b.length, 0), byteLength: b.length, target: i === 2 ? 34963 : 34962 })),
  accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3', min, max },
    { bufferView: 1, componentType: 5126, count, type: 'VEC3' }, { bufferView: 2, componentType: 5125, count: reduced.length, type: 'SCALAR' }], extras: provenance };
const json = Buffer.from(JSON.stringify(gltf)), padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32); json.copy(padded);
const bin = Buffer.concat(chunks), header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + padded.length + bin.length, 8);
header.writeUInt32LE(padded.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
binHeader.writeUInt32LE(bin.length, 0); binHeader.writeUInt32LE(0x004e4942, 4);
await fs.writeFile(path.join(directory, 'files/sword-rain-lod.glb'), Buffer.concat([header, padded, binHeader, bin]));
await fs.writeFile(path.join(directory, 'files/sword-rain-lod.json'), JSON.stringify(provenance, null, 2) + '\n');
console.log(provenance);
for (const object of [face, mesh, buffer, decoder]) module.destroy(object);
