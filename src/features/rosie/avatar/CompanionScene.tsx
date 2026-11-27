import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { CharacterModelBoundary } from "@/features/characters/CharacterModelBoundary";
import { Canvas, events, useFrame, useThree, type CanvasProps } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { convertFileSrc } from "@tauri-apps/api/core";
import * as THREE from "three";
import { cloneCharacter, characterBones, HorizontalRootAnchor, AuthoredBonePose } from "@/features/characters/modelInstance";
import { prepareCompanion, type CompanionRoles } from "@/features/characters/companionRig";
import { useReducedMotion, useVisualActivity } from "@/components/effects/useVisualActivity";
import { CompanionAnimator } from "@/features/characters/companionAnimator";
import { CompanionSecondaryMotion } from "@/features/characters/companionSecondaryMotion";
import { CharacterLighting } from "@/features/characters/CharacterLighting";
import { CompanionRequestReactions } from "@/features/characters/companionRequests";
import { useVoice } from "@/store/voiceStore";
import { useRosie } from "@/features/rosie/rosieStore";
import { useCompanionMode, type CompanionMode } from "./companionMode";
import { useCompanionDebug } from "./companionDebugStore";
import { useCompanionProactive } from "./companionProactiveStore";
import { dragState } from "./dragState";
import { useCharacterStore } from "@/store/characterStore";
import {
  BUILTIN_CHARACTERS,
  type BuiltinCharacter,
  type Character,
  versionedCharacterUrl,
} from "@/features/characters/catalog";

const FIT_HEIGHT = 1.7;
const MODEL_FACING = 0;
const OVERSCAN = 1.5;

// Procedural attention stays separate from the authored motion clips.
const LOOK_AROUND_MODES = new Set<CompanionMode>([
  "thinking",
  "working",
  "listening",
]);

const MODE_COLOR: Record<CompanionMode, string> = {
  idle: "#00e0ff",
  listening: "#39ff88",
  thinking: "#b14cff",
  working: "#ffffff",
  speaking: "#00e0ff",
};
const MODE_ENERGY: Record<CompanionMode, number> = {
  idle: 0.15,
  listening: 0.4,
  thinking: 0.5,
  working: 0.85,
  speaking: 0.6,
};

/** Live mic amplitude (0..1), only meaningful while she's listening. */
function listenAmplitude(): number {
  return useVoice.getState().amplitude;
}

// ── Holographic placeholder (fallback if the model fails to load) ──────────
function Placeholder({ mode, reducedMotion }: { mode: CompanionMode; reducedMotion: boolean }) {
  const group = useRef<THREE.Group>(null);
  const core = useRef<THREE.Mesh>(null);
  const shell = useRef<THREE.Mesh>(null);
  const energy = useRef(0.15);

  useFrame((state, dt) => {
    if (reducedMotion) return;
    const t = state.clock.elapsedTime;
    const target =
      MODE_ENERGY[mode] + (mode === "listening" ? listenAmplitude() * 1.1 : 0);
    energy.current += (Math.min(1, target) - energy.current) * Math.min(1, dt * 6);
    const e = energy.current;
    if (group.current) {
      group.current.position.y = Math.sin(t * 1.2) * 0.06;
      group.current.rotation.y = t * (0.25 + e * 0.9);
    }
    if (shell.current) {
      shell.current.rotation.x = t * 0.4;
      shell.current.rotation.z = -t * 0.25;
      shell.current.scale.setScalar(1.28 + e * 0.22 + Math.sin(t * 3) * 0.03 * e);
    }
    if (core.current) {
      const mat = core.current.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = 0.6 + e * 2.4 + Math.sin(t * 6) * 0.18 * e;
      core.current.scale.setScalar(1 + e * 0.12);
    }
  });

  const color = MODE_COLOR[mode];
  return (
    <group ref={group}>
      <mesh ref={core}>
        <icosahedronGeometry args={[0.7, 1]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={1}
          roughness={0.3}
          metalness={0.4}
        />
      </mesh>
      <mesh ref={shell}>
        <icosahedronGeometry args={[1, 1]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={0.22} />
      </mesh>
      <pointLight position={[0, 0, 2]} color={color} intensity={2.2} distance={7} />
    </group>
  );
}

type Rig = {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
  roles?: CompanionRoles;
  center: THREE.Vector3;
  size: THREE.Vector3;
  head?: THREE.Bone;
  neck?: THREE.Bone;
  hips?: THREE.Bone;
};

function useRig(url: string, builtin: BuiltinCharacter | undefined): Rig {
  const gltf = useGLTF(versionedCharacterUrl(url));
  return useMemo(() => {
    if (builtin) {
      const prepared = prepareCompanion(gltf, builtin.id);
      return {
        scene: prepared.scene, clips: prepared.clips, roles: prepared.roles, center: prepared.center, size: prepared.size,
        // Full-body clips own the head and root; keep procedural overlays off.
      };
    }
    const scene = cloneCharacter(gltf.scene);
    const bones = characterBones(scene);
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltf.scene, true);
    return { scene, clips: gltf.animations, center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()), head: bones.head, neck: bones.neck, hips: bones.hips };
  }, [gltf, builtin]);
}

function CharacterCompanion({ url, builtin, mode, reducedMotion }: { url: string; builtin?: BuiltinCharacter; mode: CompanionMode; reducedMotion: boolean }) {
  const rig = useRig(url, builtin);
  const { scene } = rig;
  const frameWidth = useThree((s) => s.viewport.width);
  const fit = useMemo(() => {
    const scale = Math.min(FIT_HEIGHT / (rig.size.y || 1), (frameWidth * 0.8 / OVERSCAN) / (rig.size.x || 1));
    return { scale, center: rig.center };
  }, [rig, frameWidth]);
  const animator = useRef<CompanionAnimator | null>(null);
  const anchor = useRef<HorizontalRootAnchor | null>(null);
  const pose = useMemo(() => new AuthoredBonePose(scene), [scene]);
  const secondary = useMemo(() => builtin ? new CompanionSecondaryMotion(scene) : null, [scene, builtin]);
  const visible = useRosie((s) => s.companionVisible);
  const motion = useRef({
    time: 0, lookW: 0, lastVisible: true, lastGesture: 0, preview: "",
  });
  const lookEuler = useMemo(() => new THREE.Euler(), []);
  const lookQuat = useMemo(() => new THREE.Quaternion(), []);

  useEffect(() => {
    const controller = new CompanionAnimator(scene, rig.clips, Math.random, rig.roles);
    animator.current = controller;
    anchor.current = rig.hips ? new HorizontalRootAnchor(scene, rig.hips) : null;
    useCompanionDebug.getState().setNames(controller.names, Object.fromEntries(rig.clips.map((clip) => [clip.name, clip.duration])));
    motion.current.lastVisible = useRosie.getState().companionVisible;
    const requests = new CompanionRequestReactions(useRosie.getState());
    const unsubscribe = useRosie.subscribe((state) => {
      const reactions = requests.observe(state);
      if (state.companionVisible && !useCompanionDebug.getState().testMode) {
        for (const name of reactions) controller.queue(name);
      }
    });
    motion.current.lastGesture = useCompanionProactive.getState().gestureNonce;
    return () => {
      unsubscribe();
      controller.dispose();
      animator.current = null;
      anchor.current = null;
    };
  }, [scene, rig]);

  useEffect(() => { animator.current?.setReducedMotion(reducedMotion); secondary?.reset(); }, [rig, reducedMotion, secondary]);

  useEffect(() => {
    // Hidden canvases do not tick, so remember dismissal outside the frame loop.
    if (!visible) { motion.current.lastVisible = false; secondary?.reset(); }
  }, [visible, secondary]);

  useFrame((_, rawDt) => {
    const controller = animator.current;
    if (!controller || reducedMotion) return;
    const dt = Math.min(rawDt, 0.05);
    const r = motion.current;
    r.time += dt;
    const t = r.time;
    const dbg = useCompanionDebug.getState();
    const rosie = useRosie.getState();
    const gesture = useCompanionProactive.getState().gestureNonce;
    if (!dbg.testMode) {
      if (rosie.companionVisible && !r.lastVisible) controller.queue(controller.greeting);
      if (gesture !== r.lastGesture) controller.queue(controller.gesture);
    }
    r.lastVisible = rosie.companionVisible;
    r.lastGesture = gesture;
    const preview = dbg.testMode ? `${dbg.index}:${dbg.replayNonce}` : "";
    if (r.preview !== preview) { secondary?.reset(); r.preview = preview; }
    if (!builtin) pose.restore();
    controller.update(dt, mode === "idle", dbg.testMode ? dbg.names[dbg.index] ?? null : null, dbg.replayNonce, mode === "speaking");
    if (dbg.testMode && dbg.finished !== controller.previewFinished) dbg.setFinished(controller.previewFinished);
    anchor.current?.update();
    if (!builtin) pose.capture();
    secondary?.update(rawDt);

    const lookTarget = !dbg.testMode && !dragState.dragging && LOOK_AROUND_MODES.has(mode) ? 1 : 0;
    r.lookW += (lookTarget - r.lookW) * Math.min(1, dt * 2.5);
    if (r.lookW > 0.01 && rig.head) {
      const yaw = (Math.sin(t * 0.5) * 0.32 + Math.sin(t * 0.21) * 0.13) * r.lookW;
      const pitch = Math.sin(t * 0.37) * 0.08 * r.lookW;
      lookEuler.set(pitch, yaw, 0);
      lookQuat.setFromEuler(lookEuler);
      rig.head.quaternion.multiply(lookQuat);
      if (rig.neck) {
        lookEuler.set(pitch * 0.4, yaw * 0.4, 0);
        lookQuat.setFromEuler(lookEuler);
        rig.neck.quaternion.multiply(lookQuat);
      }
    }

  });

  return (
    <group name="companion-body" position={[0, 0, 0]} rotation={[0, 0, 0]}>
      <group rotation={[0, MODEL_FACING, 0]} scale={fit.scale}>
        <group position={[-fit.center.x, -fit.center.y, -fit.center.z]}>
          <primitive object={scene} />
        </group>
      </group>
    </group>
  );
}

/** Companion states have their own accent light and energy. */
function ModeLight({ mode, reducedMotion }: { mode: CompanionMode; reducedMotion: boolean }) {
  const ref = useRef<THREE.PointLight>(null);
  const energy = useRef(0.2);
  useFrame((_, dt) => {
    if (reducedMotion) return;
    const target =
      MODE_ENERGY[mode] + (mode === "listening" ? listenAmplitude() * 1.1 : 0);
    energy.current += (Math.min(1, target) - energy.current) * Math.min(1, dt * 6);
    if (ref.current) ref.current.intensity = 1.6 + energy.current * 4.5;
  });
  return (
    <pointLight
      ref={ref}
      position={[1.6, 1.4, 2.2]}
      color={MODE_COLOR[mode]}
      distance={12}
    />
  );
}

function Avatar({ reducedMotion }: { reducedMotion: boolean }) {
  const mode = useCompanionMode();
  const selectedId = useCharacterStore((s) => s.selectedId);
  const custom = useCharacterStore((s) => s.custom);
  const selected = useMemo<Character | null>(
    () =>
      [...BUILTIN_CHARACTERS, ...custom].find((c) => c.id === selectedId) ?? BUILTIN_CHARACTERS[0] ?? null,
    [selectedId, custom],
  );
  const placeholder = <Placeholder mode={mode} reducedMotion={reducedMotion} />;

  const inner = selected ? (
    <CharacterCompanion
      url={selected.custom ? convertFileSrc(selected.filePath) : selected.url}
      builtin={selected.custom ? undefined : selected}
      mode={mode}
      reducedMotion={reducedMotion}
    />
  ) : placeholder;

  const body = (
    <CharacterModelBoundary key={selectedId} fallback={placeholder}>
      <Suspense fallback={placeholder}>{inner}</Suspense>
    </CharacterModelBoundary>
  );
  return (
    <>
      <ModeLight mode={mode} reducedMotion={reducedMotion} />
      {body}
    </>
  );
}

const companionEvents: CanvasProps["events"] = (state) => ({
  ...events(state),
  compute(event, state) {
    const rect = state.gl.domElement.getBoundingClientRect();
    state.pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
      -(event.clientY - rect.top) / rect.height * 2 + 1);
    state.raycaster.setFromCamera(state.pointer, state.camera);
  },
});

export function CompanionScene({
  frameloop = "always",
  eventSource,
}: {
  // "never" parks the render loop (dismissed / window hidden) so the one
  // long-lived WebGL context costs ~nothing when she isn't on screen.
  frameloop?: "always" | "demand" | "never";
  eventSource?: CanvasProps["eventSource"];
}) {
  const reducedMotion = useReducedMotion();
  const { ref, active } = useVisualActivity<HTMLDivElement>();
  // Visible skeletal motion needs display-synchronized frames. Timer-driven
  // invalidation was dropping the desktop companion to about 28 fps.
  const loop = frameloop === "never" ? "never" : active ? "always" : "demand";
  return (
    <div ref={ref} style={{ position: "absolute", left: `${(1 - OVERSCAN) * 50}%`, top: `${(1 - OVERSCAN) * 50}%`, width: `${OVERSCAN * 100}%`, height: `${OVERSCAN * 100}%`, pointerEvents: eventSource ? "none" : "auto" }}>
      <Canvas
        frameloop={loop}
        eventSource={eventSource}
        events={companionEvents}
        camera={{ position: [0, 0.15 * OVERSCAN, 3.2 * OVERSCAN], fov: 42 }}
        dpr={1}
        gl={{ alpha: true, antialias: true }}
        style={{ background: "transparent" }}
      >
        <CharacterLighting />
        <Avatar reducedMotion={reducedMotion} />
      </Canvas>
    </div>
  );
}

const defaultCharacter = BUILTIN_CHARACTERS[0];
if (defaultCharacter) useGLTF.preload(versionedCharacterUrl(defaultCharacter.url));
