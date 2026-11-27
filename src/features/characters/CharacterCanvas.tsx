import { Component, Suspense, useCallback, useState, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { CharacterModel } from "./CharacterModel";
import { CharacterLighting } from "./CharacterLighting";
import type { CompanionId } from "./companionProfiles";
import { useReducedMotion, useVisualActivity } from "@/components/effects/useVisualActivity";

class GLBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed
      ? (this.props.fallback ?? null)
      : this.props.children;
  }
}

export function CharacterCanvas({
  url,
  companion,
  selectSignal = 0,
  turntable = true,
  still = false,
  className,
}: {
  url: string;
  companion?: CompanionId;
  /** The character's accent; kept for callers, no longer drawn (the orbs are gone). */
  color?: string;
  selectSignal?: number;
  turntable?: boolean;
  still?: boolean;
  className?: string;
}) {
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const reducedMotion = useReducedMotion();
  const { ref, active } = useVisualActivity<HTMLDivElement>(!still);
  return (
    <div ref={ref} className={className ?? "ot-char-canvas"}>
      {!ready && <div className="ot-char-loading" aria-hidden />}
      <GLBoundary
        fallback={<div className="ot-char-canvas-err">model unavailable</div>}
      >
        <Canvas
          frameloop={active ? "always" : "demand"}
          camera={{ position: [0, 0.1, 3.9], fov: 40 }}
          dpr={[1, 1.75]}
          gl={{ alpha: true, antialias: true, powerPreference: "default" }}
          style={{ background: "transparent" }}
        >
          <CharacterLighting />
          <Suspense fallback={null}>
            <CharacterModel
              url={url}
              companion={companion}
              selectSignal={selectSignal}
              turntable={turntable}
              active={active}
              reducedMotion={reducedMotion || still}
              fitHeight={1.5}
              onReady={onReady}
            />
          </Suspense>
        </Canvas>
      </GLBoundary>
    </div>
  );
}
