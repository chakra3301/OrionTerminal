import { useEffect, useMemo, useRef } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { versionedCharacterUrl } from "./catalog";
import { cloneCharacter, fitCharacter } from "./modelInstance";
import { prepareCompanion } from "./companionRig";
import { CompanionAnimator } from "./companionAnimator";
import { CompanionSecondaryMotion } from "./companionSecondaryMotion";
import type { CompanionId } from "./companionProfiles";

export function CharacterModel({
  url, companion, selectSignal = 0, turntable = true, fitHeight = 1.7,
  active = true, reducedMotion = false, onReady,
}: {
  url: string;
  companion?: CompanionId;
  selectSignal?: number;
  turntable?: boolean;
  fitHeight?: number;
  active?: boolean;
  reducedMotion?: boolean;
  onReady?: () => void;
}) {
  const gltf = useGLTF(versionedCharacterUrl(url));
  const group = useRef<THREE.Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const animator = useRef<CompanionAnimator | null>(null);
  const rig = useMemo(() => {
    if (companion) return prepareCompanion(gltf, companion);
    const scene = cloneCharacter(gltf.scene);
    const { scale, center } = fitCharacter(scene, 1);
    return { scene, clips: gltf.animations, roles: undefined, center, size: new THREE.Vector3(1, 1 / scale, 1) };
  }, [gltf, companion]);
  const fit = useMemo(() => {
    const scale = fitHeight / (rig.size.y || 1);
    return { scale, x: -rig.center.x * scale, y: -rig.center.y * scale, z: -rig.center.z * scale };
  }, [rig, fitHeight]);
  const secondary = useMemo(() => companion ? new CompanionSecondaryMotion(rig.scene) : null, [rig, companion]);

  useEffect(() => {
    const controller = new CompanionAnimator(rig.scene, rig.clips, Math.random, rig.roles);
    animator.current = controller;
    invalidate();
    onReady?.();
    return () => { controller.dispose(); animator.current = null; };
  }, [rig, invalidate, onReady]);

  useEffect(() => {
    animator.current?.setReducedMotion(reducedMotion);
    if (reducedMotion && group.current) group.current.rotation.y = 0;
    invalidate();
  }, [rig, reducedMotion, invalidate]);

  useEffect(() => { secondary?.reset(); }, [secondary, active, reducedMotion]);

  const previousSignal = useRef(0);
  useEffect(() => {
    if (!active || previousSignal.current === selectSignal) return;
    previousSignal.current = selectSignal;
    animator.current?.queue(animator.current.greeting);
  }, [selectSignal, active, rig]);

  useFrame((_, delta) => {
    if (!active || reducedMotion) return;
    const dt = Math.min(delta, 0.05);
    animator.current?.update(dt, true);
    secondary?.update(delta);
    if (turntable && group.current) group.current.rotation.y += dt * 0.35;
  });

  return <group ref={group}><primitive object={rig.scene} scale={fit.scale} position={[fit.x, fit.y, fit.z]} /></group>;
}
