import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { cloneCharacter } from "@/features/characters/modelInstance";
import { CharacterLighting } from "@/features/characters/CharacterLighting";
import { CompanionSecondaryMotion } from "@/features/characters/companionSecondaryMotion";
import manifest from "../../public/characters/manifest.json";
import referenceUrl from "./mixamo-reference.glb?url";
import "@fontsource/jetbrains-mono/400.css";
import "@/styles/tokens.css";
import "./motionReview.css";

if (!import.meta.env.DEV) throw new Error("Motion review is development-only.");

type Playback = { time: number; duration: number; playing: boolean; speed: number };
function Motion({ url, clip, playback, reference = false, ready }: {
  url: string; clip: string; playback: React.RefObject<Playback>; reference?: boolean; ready: () => void;
}) {
  const gltf = useGLTF(url);
  const scene = useMemo(() => cloneCharacter(gltf.scene), [gltf]);
  const mixer = useMemo(() => new THREE.AnimationMixer(scene), [scene]);
  const action = useRef<THREE.AnimationAction | null>(null);
  const secondary = useMemo(() => reference ? null : new CompanionSecondaryMotion(scene), [reference, scene]);
  const helper = useMemo(() => {
    if (!reference) return null;
    scene.traverse((node) => { if (node.name.startsWith("mixamorig")) Object.defineProperty(node, "isBone", { value: true }); });
    const skeleton = new THREE.SkeletonHelper(scene);
    skeleton.matrix = new THREE.Matrix4();
    (skeleton.material as THREE.LineBasicMaterial).color.set("#8de4dc");
    return skeleton;
  }, [scene, reference]);
  const fit = useMemo(() => {
    const hip = scene.getObjectByName(reference ? "mixamorigHips" : "hips") ?? scene.getObjectByName("pelvis");
    scene.updateMatrixWorld(true);
    const height = hip?.getWorldPosition(new THREE.Vector3()).y ?? 0.5;
    return 1 / height;
  }, [scene, reference]);
  useEffect(() => {
    secondary?.reset();
    mixer.stopAllAction();
    const animation = gltf.animations.find((c) => c.name === clip);
    action.current = animation ? mixer.clipAction(animation).setLoop(THREE.LoopOnce, 1).play() : null;
    if (action.current) action.current.clampWhenFinished = true;
    ready();
    return () => { mixer.stopAllAction(); };
  }, [gltf, mixer, clip, ready, secondary]);
  useEffect(() => () => { mixer.uncacheRoot(scene); helper?.dispose(); }, [mixer, scene, helper]);
  useFrame((_, delta) => {
    if (action.current) action.current.paused = false;
    mixer.setTime(playback.current.time);
    if (playback.current.playing) secondary?.update(delta); else secondary?.reset();
    scene.updateMatrixWorld(true);
  });
  return <group scale={fit}>
    <primitive object={scene} />
    {helper && <primitive object={helper} />}
  </group>;
}

function Review() {
  const [id, setId] = useState("jester");
  const [clip, setClip] = useState("Happy");
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [time, setTime] = useState(0);
  const [loadedId, setLoadedId] = useState("");
  const [sourceReady, setSourceReady] = useState(false);
  const entry = manifest.characters.find((c) => c.id === id)!;
  const selected = entry.clips.find((c) => c.name === clip) ?? entry.clips[0]!;
  const playback = useRef<Playback>({ time: 0, duration: selected.duration, playing, speed });
  const ready = useMemo(() => () => setLoadedId(id), [id]);
  const referenceReady = useMemo(() => () => setSourceReady(true), []);
  useEffect(() => { playback.current = { time: 0, duration: selected.duration, playing, speed }; setTime(0); }, [id, selected.name, selected.duration]);
  useEffect(() => { playback.current.playing = playing; playback.current.speed = speed; }, [playing, speed]);
  useEffect(() => {
    let frame = 0, previous = performance.now();
    const tick = (now: number) => {
      const p = playback.current;
      if (p.playing) p.time = (p.time + Math.max(0, Math.min((now - previous) / 1000, 0.1)) * p.speed) % p.duration;
      previous = now;
      setTime(p.time);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <main className="motion-review" data-ready={loadedId === id && sourceReady}>
    <header><span className="motion-kicker">ORION STUDIO / ANIMATION REVIEW</span><h1>Original Mixamo motion.</h1><p>Both views share the same clock. Compare the full-body source with the character, then pause or scrub any frame.</p></header>
    <div className="motion-toolbar">
      <label>Character<select aria-label="Character" value={id} onChange={(e) => setId(e.target.value)}>
        {manifest.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <label>Animation<select aria-label="Animation" value={selected.name} onChange={(e) => setClip(e.target.value)}>
        {entry.clips.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
      </select></label>
      <button onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play"}</button>
      <label>Speed<select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}><option value={0.5}>0.5×</option><option value={1}>1×</option></select></label>
    </div>
    <div className="motion-stages">
      {[true, false].map((reference) => <section key={String(reference)}><div className="motion-stage-heading"><h2>{reference ? "Original Mixamo FBX" : entry.name}</h2><span>{reference ? "Source skeleton" : "Full body · restored"}</span></div>
        <div className="motion-stage"><Canvas camera={{ position: [1.8, 1.4, 3.5], fov: 39 }} dpr={[1, 1.5]}>
          <CharacterLighting /><Suspense fallback={null}><Motion url={reference ? referenceUrl : `/characters/${id}.glb?v=${entry.sha256.slice(0, 12)}`} clip={selected.name} playback={playback} reference={reference} ready={reference ? referenceReady : ready} /></Suspense>
          <gridHelper args={[5, 20, "#3e5555", "#202b2b"]} /><OrbitControls target={[0, 1.05, 0]} enablePan={false} minDistance={2} maxDistance={7} />
        </Canvas></div>
      </section>)}
    </div>
    <div className="motion-scrub"><input aria-label="Animation position" type="range" min={0} max={selected.duration} step={0.001} value={time} onChange={(e) => { setPlaying(false); playback.current.time = Number(e.target.value); setTime(Number(e.target.value)); }} /><output>{time.toFixed(2)} / {selected.duration.toFixed(2)} s</output></div>
    <p className="motion-note">Drag either view to orbit. Original timing and hip/leg movement are preserved; different body proportions require retargeting. The character adds gentle hat, hair and clothing follow-through while playing.</p>
  </main>;
}

createRoot(document.getElementById("root")!).render(<Review />);
