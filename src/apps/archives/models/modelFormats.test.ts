import { expect, it } from 'vitest';
import { isModelAsset, modelFormat, modelResourceUrl, modelSourceUrl } from './modelFormats';
it('recognizes new and legacy imports without relying on a renamed title', () => {
  expect(modelFormat({ originalName: 'Rosie.GLB', filePath: '/assets/id', mimeType: 'application/octet-stream' })).toBe('glb');
  for (const ext of ['glb','gltf','fbx','obj','stl','ply']) expect(isModelAsset({filePath:`/assets/owned/file.${ext}`})).toBe(true);
  expect(modelFormat({mimeType:'model/gltf+json'})).toBe('gltf');
  expect(modelFormat({originalName:'reference.png',mimeType:'image/png'})).toBeNull();
});
it('resolves only bundled local resources, including native asset URLs', () => {
  const src='http://asset.localhost/owned/model/scene.gltf';
  expect(modelResourceUrl('textures/stone%20albedo.png',src)).toBe('http://asset.localhost/owned/model/textures/stone%20albedo.png');
  expect(modelResourceUrl('data:image/png;base64,AA==',src)).toBe('data:image/png;base64,AA==');
  for(const ref of ['https://example.com/private','../private.bin','%2e%2e/private.bin','textures/%2e%2e%2f%2e%2e/private.bin','asset://other/owned/model/data.bin','file:///private/data.bin']) expect(()=>modelResourceUrl(ref,src)).toThrow();
  expect(()=>modelResourceUrl('asset://other/owned/model/data.bin','asset://localhost/owned/model/scene.gltf')).toThrow();
});

it('resolves native encoded filesystem paths before loader-relative resources', () => {
  const mac = 'asset://localhost/%2FUsers%2Fluca%2FApplication%20Support%2Fassets%2Fowned%2Fscene.gltf';
  expect(modelSourceUrl(mac)).toBe('asset://localhost//Users/luca/Application%20Support/assets/owned/scene.gltf');
  expect(modelResourceUrl('mesh.bin', mac)).toBe('asset://localhost//Users/luca/Application%20Support/assets/owned/mesh.bin');
  const windows = 'http://asset.localhost/C%3A%5CUsers%5Cluca%5Cassets%5Cowned%5Cscene.gltf';
  expect(modelResourceUrl('mesh.bin', windows)).toBe('http://asset.localhost/C%3A/Users/luca/assets/owned/mesh.bin');
  expect(() => modelResourceUrl('../private.bin', mac)).toThrow();
});
