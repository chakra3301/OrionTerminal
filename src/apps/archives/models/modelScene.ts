import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { modelResourceUrl, modelSourceUrl, type ModelFormat } from './modelFormats';

export function disposeModel(object: THREE.Object3D) {
  const resources = new Set<{ dispose(): void }>();
  object.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) resources.add(mesh.geometry);
    const materials = mesh.material ? Array.isArray(mesh.material) ? mesh.material : [mesh.material] : [];
    for (const material of materials) {
      resources.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) {
        resources.add(value);
        if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) value.image.close();
      }
    }
    const skeleton = (child as THREE.SkinnedMesh).skeleton;
    if (skeleton?.boneTexture) resources.add(skeleton.boneTexture);
  });
  for (const resource of resources) resource.dispose();
}

async function loadModel(src: string, format: ModelFormat, manager: THREE.LoadingManager, signal: AbortSignal) {
  const response = await fetch(src, { signal });
  if (!response.ok) throw new Error('The model file could not be read. Reimport it from its original folder.');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 512 * 1024 * 1024) throw new Error('Models must be smaller than 512 MB.');
  const base = new URL('.', src).href;
  if (format === 'glb' || format === 'gltf') {
    const draco = new DRACOLoader().setDecoderPath('/draco/gltf/');
    // Decoder URLs are shipped with Studio, outside the model's private folder.
    const loader = new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
    try {
      const gltf = await loader.parseAsync(bytes, base);
      return { object: gltf.scene, animations: gltf.animations };
    } finally { draco.dispose(); }
  }
  if (format === 'fbx') {
    const object = new FBXLoader(manager).parse(bytes, base);
    return { object, animations: object.animations };
  }
  if (format === 'obj') {
    const text = new TextDecoder().decode(bytes), loader = new OBJLoader(manager);
    const libraries = [...text.matchAll(/^\s*mtllib\s+(.+)$/gm)].map(m => m[1]!.trim());
    if (libraries.length) {
      const creators = await Promise.all(libraries.map(async name => {
        const url = modelResourceUrl(new URL(name, base).href, src);
        const r = await fetch(url, { signal });
        if (!r.ok) throw new Error(`Missing material library: ${name}`);
        const materials = new MTLLoader(manager).parse(await r.text(), new URL('.', url).href);
        materials.preload(); return materials;
      }));
      const materialMap = Object.assign({}, ...creators.map(c => c.materials));
      loader.setMaterials({ create: (name: string) => materialMap[name] ?? new THREE.MeshStandardMaterial({ color: 0xc0c8cc, roughness: 0.65 }) } as Parameters<OBJLoader['setMaterials']>[0]);
    }
    return { object: loader.parse(text), animations: [] };
  }
  const geometry = format === 'stl' ? new STLLoader(manager).parse(bytes) : new PLYLoader(manager).parse(bytes);
  if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: 0xc0c8cc, roughness: 0.65, metalness: 0.08, vertexColors: geometry.hasAttribute('color'), side: THREE.DoubleSide });
  const object = format === 'ply' && !geometry.index
    ? new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.012, color: 0xc0c8cc, vertexColors: geometry.hasAttribute('color') }))
    : new THREE.Mesh(geometry, material);
  if (object instanceof THREE.Points) material.dispose();
  return { object, animations: [] };
}

export type ModelInfo = { meshes: number; triangles: number; clips: string[]; warning: string | null };
export type ModelControls = { reset(): void; wireframe(value: boolean): void; rotate(value: boolean): void; animation(index: number): void; playing(value: boolean): void; capture(): string; thumbnailFrame(angle: number): void; dispose(): void };

function createRenderer(canvas: HTMLCanvasElement, thumbnail: boolean) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, thumbnail ? 1 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  return renderer;
}

function createEnvironment(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04); room.dispose(); pmrem.dispose();
  return environment;
}

export function createThumbnailStage() {
  const renderer = createRenderer(document.createElement('canvas'), true);
  const environment = createEnvironment(renderer);
  return { renderer, environment, dispose() { environment.dispose(); renderer.dispose(); renderer.forceContextLoss(); } };
}

export function mountModel(canvas: HTMLCanvasElement, src: string, format: ModelFormat, options: { thumbnail?: boolean; thumbnailStage?: ReturnType<typeof createThumbnailStage>; onReady(info: ModelInfo): void; onError(message: string): void }) : ModelControls {
  src = modelSourceUrl(src);
  const shared = options.thumbnailStage;
  const renderer = shared?.renderer ?? createRenderer(canvas, !!options.thumbnail);
  const output = shared ? canvas.getContext('2d') : null;
  if (shared && !output) throw new Error('Thumbnail canvas is unavailable.');
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.autoRotateSpeed = 0.65;
  controls.enabled = !options.thumbnail; controls.minDistance = 0.3; controls.maxDistance = 18;
  const environment = shared?.environment ?? createEnvironment(renderer);
  scene.environment = environment.texture; scene.environmentIntensity = 0.7;
  scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x777069, 1.1));
  const key = new THREE.DirectionalLight(0xfff1df, 1.8); key.position.set(3, 5, 5); scene.add(key);
  const fill = new THREE.DirectionalLight(0xc5d8f0, 1); fill.position.set(-4, 2, -3); scene.add(fill);
  const pivot = new THREE.Group(), group = new THREE.Group(); pivot.add(group); scene.add(pivot);
  let disposed = false, frame = 0, visible = true, playing = false, last = 0;
  let object: THREE.Object3D | null = null, mixer: THREE.AnimationMixer | null = null, clips: THREE.AnimationClip[] = [], action: THREE.AnimationAction | null = null;
  const abort = new AbortController(), manager = new THREE.LoadingManager();
  const texturesReady = new Promise<void>(resolve => { manager.onLoad = resolve; });
  manager.itemStart("orion-model");
  let resourceWarning = false;
  manager.setURLModifier(url => modelResourceUrl(url, src));
  manager.onError = () => { resourceWarning = true; };
  const resize = () => { const {width, height} = canvas.getBoundingClientRect(); if (!width || !height) return; renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); render(); };
  const render = () => {
    if (disposed) return;
    if (shared) {
      renderer.setSize(canvas.width, canvas.height, false);
      camera.aspect = canvas.width / canvas.height; camera.updateProjectionMatrix();
    }
    renderer.render(scene, camera);
    if (output) { output.clearRect(0, 0, canvas.width, canvas.height); output.drawImage(renderer.domElement, 0, 0); }
  };
  const reset = () => { camera.position.set(2.5, 1.6, 3.6); controls.target.set(0, 0, 0); camera.lookAt(controls.target); controls.update(); controls.saveState(); render(); };
  const observer = new ResizeObserver(resize); if (!shared) observer.observe(canvas);
  const lost = (e: Event) => { e.preventDefault(); options.onError('The 3D graphics context was interrupted. Close and reopen this preview.'); };
  renderer.domElement.addEventListener('webglcontextlost', lost);
  reset(); if (!shared) resize();
  // OrbitControls emits change for input and every damping step. A static
  // model needs no animation callbacks once the last movement settles.
  const wake = () => {
    if (!disposed && !options.thumbnail && visible && !document.hidden && !frame) {
      frame = requestAnimationFrame(tick);
    }
  };
  const tick = (now: number) => {
    frame = 0;
    if (disposed || !visible || document.hidden) return;
    const delta = last ? Math.min((now-last)/1000, 0.05) : 0;
    last = now;
    if (playing) mixer?.update(delta);
    const changed = controls.update(delta);
    render();
    if (changed || playing || controls.autoRotate) wake();
    else last = 0;
  };
  const sync = () => {
    last = 0;
    if (visible && !document.hidden) wake();
    else { cancelAnimationFrame(frame); frame = 0; }
  };
  const visibility = new IntersectionObserver(entries => {
    visible = entries.some(e => e.isIntersecting);
    sync();
  });
  if (!options.thumbnail) {
    visibility.observe(canvas);
    controls.addEventListener('change', wake);
    document.addEventListener('visibilitychange', sync);
    wake();
  }
  void loadModel(src, format, manager, abort.signal).then(async loaded => {
    manager.itemEnd("orion-model");
    await texturesReady;
    if (disposed) { disposeModel(loaded.object); return; }
    object = loaded.object; clips = loaded.animations;
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object, true), size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const extent = Math.max(size.x, size.y, size.z);
    if (box.isEmpty() || !Number.isFinite(extent) || extent < 1e-10) throw new Error('This file has no visible 3D geometry. Animation-only files need their character model.');
    const scale = 2.6/extent; group.scale.setScalar(scale); group.position.copy(centre).multiplyScalar(-scale); group.add(object);
    let meshes = 0, triangles = 0;
    object.traverse(child => { const mesh = child as THREE.Mesh; if (mesh.isMesh) { meshes++; triangles += Math.floor((mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0)/3); } });
    mixer = new THREE.AnimationMixer(object);
    render();
    options.onReady({ meshes, triangles, clips: clips.map((clip, i) => clip.name || `Animation ${i+1}`), warning: resourceWarning ? 'Some textures could not be loaded. Import from the original model folder or export an embedded GLB.' : null });
  }).catch(error => {
    if (disposed || abort.signal.aborted) return;
    options.onError(error instanceof SyntaxError ? 'This model file is invalid or incomplete. Export it again as GLB, or reimport the original model.' : error instanceof Error ? error.message : 'Could not load this model.');
  });
  return {
    reset,
    wireframe(value) { object?.traverse(child => { const material = (child as THREE.Mesh).material; for (const m of material ? Array.isArray(material) ? material : [material] : []) if ('wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = value; }); render(); },
    rotate(value) { controls.autoRotate = value; wake(); },
    animation(index) { action?.stop(); const clip = clips[index]; action = clip && mixer ? mixer.clipAction(clip).reset().play() : null; mixer?.update(0); render(); },
    playing(value) { playing = value; wake(); },
    capture() { render(); return canvas.toDataURL('image/png'); },
    thumbnailFrame(angle) { pivot.rotation.y = angle; render(); },
    dispose() { if (disposed) return; disposed = true; abort.abort(); cancelAnimationFrame(frame); observer.disconnect(); visibility.disconnect();
      controls.removeEventListener('change', wake);
      document.removeEventListener('visibilitychange', sync);
      renderer.domElement.removeEventListener('webglcontextlost', lost); controls.dispose(); mixer?.stopAllAction(); if (object) { mixer?.uncacheRoot(object); disposeModel(object); } if (!shared) { environment.dispose(); renderer.dispose(); renderer.forceContextLoss(); } },
  };
}
