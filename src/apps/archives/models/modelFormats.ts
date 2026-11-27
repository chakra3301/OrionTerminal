export const MODEL_EXTENSIONS = ['glb', 'gltf', 'fbx', 'obj', 'stl', 'ply'] as const;
export type ModelFormat = typeof MODEL_EXTENSIONS[number];
const MIME: Record<string, ModelFormat> = { 'model/gltf-binary': 'glb', 'model/gltf+json': 'gltf', 'model/obj': 'obj', 'model/stl': 'stl', 'application/sla': 'stl', 'application/vnd.ms-pki.stl': 'stl', 'application/vnd.autodesk.fbx': 'fbx', 'model/ply': 'ply' };
export function modelFormat(asset: { originalName?: string; filePath?: string; mimeType?: string }): ModelFormat | null {
  for (const name of [asset.originalName, asset.filePath]) {
    const ext = name?.split(/[?#]/)[0]?.split('.').pop()?.toLowerCase();
    if (MODEL_EXTENSIONS.includes(ext as ModelFormat)) return ext as ModelFormat;
  }
  return MIME[asset.mimeType?.toLowerCase().split(';')[0] ?? ''] ?? null;
}
export function isModelAsset(asset: Parameters<typeof modelFormat>[0]): boolean { return modelFormat(asset) !== null; }

/** Tauri encodes the whole filesystem path; loaders need real URL path segments. */
export function modelSourceUrl(source: string): string {
  const url = new URL(source);
  if ((url.protocol === 'asset:' || url.hostname === 'asset.localhost') && /%2f|%5c/i.test(url.pathname)) {
    const path = decodeURIComponent(url.pathname.slice(1));
    url.pathname = '/' + path.split(/[\\/]/).map(encodeURIComponent).join('/');
  }
  return url.href;
}

/** A model can load its bundled resources, never arbitrary URLs embedded by its author. */
export function modelResourceUrl(url: string, source: string): string {
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  source = modelSourceUrl(source);
  const base = new URL('.', source), resolved = new URL(url, source);
  const pathname = decodeURIComponent(resolved.pathname), basePath = decodeURIComponent(base.pathname);
  if (pathname.includes('\\') || pathname.split('/').includes('..') || resolved.host !== base.host || resolved.origin !== base.origin || resolved.protocol !== base.protocol || !pathname.startsWith(basePath) || resolved.search || resolved.hash) {
    throw new Error('This model references a file outside its asset folder. Export a self-contained GLB or include its local textures.');
  }
  return resolved.href;
}
