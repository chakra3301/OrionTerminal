import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import logoUrl from "@/assets/boot/boot-logo.glb?url";

const restX = 0.34;
const restY = -0.4;

function chromeStudio(renderer: THREE.WebGLRenderer) {
  // Match the landing page's chrome reflections and dark horizon.
  const studio = document.createElement("canvas");
  studio.width = 1024;
  studio.height = 512;
  const brush = studio.getContext("2d");
  if (!brush) throw new Error("Unable to create the chrome environment.");
  const horizon = brush.createLinearGradient(0, 0, 0, studio.height);
  horizon.addColorStop(0, "#5c6069");
  horizon.addColorStop(0.30, "#9ea3ad");
  horizon.addColorStop(0.47, "#f2f4f8");
  horizon.addColorStop(0.505, "#ffffff");
  horizon.addColorStop(0.53, "#2a2c31");
  horizon.addColorStop(0.62, "#0d0e10");
  horizon.addColorStop(1, "#020203");
  brush.fillStyle = horizon;
  brush.fillRect(0, 0, studio.width, studio.height);
  const strips = [
    [60, 60, 380, 26, 1],
    [620, 120, 160, 18, 0.9],
    [300, 330, 500, 10, 0.55],
    [860, 40, 24, 200, 0.7],
  ] as const;
  for (const [x, y, width, height, opacity] of strips) {
    brush.fillStyle = `rgba(255,255,255,${opacity})`;
    brush.fillRect(x, y, width, height);
  }
  const texture = new THREE.CanvasTexture(studio);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  try { return pmrem.fromEquirectangular(texture); }
  finally { pmrem.dispose(); texture.dispose(); }
}

export async function mountBrowserMark(canvas: HTMLCanvasElement, signal: AbortSignal) {
  const { scene: model } = await new GLTFLoader().loadAsync(logoUrl);
  const meshes: THREE.Mesh[] = [];
  model.traverse(node => { if (node instanceof THREE.Mesh) meshes.push(node); });
  let frame = 0;
  let renderer: THREE.WebGLRenderer | undefined;
  let studio: THREE.WebGLRenderTarget | undefined;
  let resize: ResizeObserver | undefined;
  let contextLost = false;
  const sourceMaterials = new Set(meshes.flatMap(mesh => mesh.material));
  const chrome = new THREE.MeshStandardMaterial({ color: 0xe6e8ec, metalness: 1, roughness: 0.06, envMapIntensity: 1.6 });
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const showFallback = () => {
    contextLost = true;
    stop();
    delete canvas.dataset.ready;
  };
  const dispose = () => {
    showFallback();
    resize?.disconnect();
    canvas.removeEventListener("webglcontextlost", showFallback);
    for (const geometry of new Set(meshes.map(mesh => mesh.geometry))) geometry.dispose();
    for (const material of sourceMaterials) material.dispose();
    chrome.dispose();
    studio?.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
  };
  if (signal.aborted) { dispose(); return; }

  try {
    const gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
    renderer = gl;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.1;
    const scene = new THREE.Scene();
    studio = chromeStudio(gl);
    scene.environment = studio.texture;
    for (const mesh of meshes) mesh.material = chrome;
    const group = new THREE.Group();
    model.rotation.x = Math.PI / 2;
    group.add(model);
    scene.add(group);
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());
    model.position.sub(box.getCenter(new THREE.Vector3()));
    group.rotation.set(restX, restY, 0);
    const camera = new THREE.PerspectiveCamera(22, 1, 0.1, 50);

    function fit() {
      const { clientWidth: width, clientHeight: height } = canvas;
      if (!width || !height || contextLost) return;
      gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      gl.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      // Leave room for the corner blocks as the tilted mark comes toward the camera.
      camera.position.z = Math.max(size.y, size.x / camera.aspect) * 0.77 / halfFov;
      gl.render(scene, camera);
      canvas.dataset.ready = "";
    }
    fit();
    resize = new ResizeObserver(fit);
    resize.observe(canvas);
    canvas.addEventListener("webglcontextlost", showFallback);
    signal.addEventListener("abort", dispose, { once: true });

    let targetX = restX;
    let targetY = restY;
    function draw() {
      frame = 0;
      const settling = Math.abs(targetX - group.rotation.x) + Math.abs(targetY - group.rotation.y) > 0.001;
      group.rotation.x = settling ? THREE.MathUtils.lerp(group.rotation.x, targetX, 0.08) : targetX;
      group.rotation.y = settling ? THREE.MathUtils.lerp(group.rotation.y, targetY, 0.08) : targetY;
      gl.render(scene, camera);
      if (settling) frame = requestAnimationFrame(draw);
    }
    return {
      aim(x: number, y: number) {
        if (canvas.dataset.ready === undefined) return;
        targetX = restX + THREE.MathUtils.clamp(y, -0.5, 0.5) * 0.3;
        targetY = restY + THREE.MathUtils.clamp(x, -0.5, 0.5) * 0.6;
        if (!frame) frame = requestAnimationFrame(draw);
      },
      reset() {
        stop();
        targetX = restX;
        targetY = restY;
        group.rotation.set(restX, restY, 0);
        fit();
      },
    };
  } catch {
    dispose();
  }
}
