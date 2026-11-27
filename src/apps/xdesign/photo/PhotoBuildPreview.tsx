import { useEffect, useState } from "react";
import { BuildPointer, BuildStatus, useBuildTurn } from "../BuildPreview";
import { useBuildPreview } from "../buildPreviewStore";
import type { PhotoDocument } from "./types";

type Target = { projectId: string | null; document: PhotoDocument };

function usePhotoBuild({ projectId, document }: Target) {
  return useBuildPreview(state => {
    const current = state.photo;
    return current?.projectId === projectId && current.photoId === document.id &&
      (current.version === document.version || current.settled) ? current : null;
  });
}

export function PhotoBuildStatus(props: Target) {
  const build = usePhotoBuild(props);
  const turn = useBuildTurn();
  const step = build?.step;
  if (step) return <BuildStatus label={step.label} detail={step.layer} setting={step.setting}>
    <span className="xd-build-count">{step.step}/{step.total}</span>
  </BuildStatus>;
  if (build) return <BuildStatus label="Preparing Photo edits…" />;
  if (!turn?.target || (turn.target.kind !== "photo" && !(turn.target.kind === "raster" && turn.target.photo))) return null;
  let binding: unknown;
  try { binding = JSON.parse(turn.canvas); } catch { return null; }
  if (!Array.isArray(binding)) return null;
  if (binding[0] !== "photo" || binding[1] !== props.projectId || binding[4] !== props.document.id ||
      binding[5] !== props.document.version) return null;
  return <BuildStatus label={turn.target.kind === "raster" ? "Generating image…" : "Planning Photo edits…"} />;
}

function PhotoDraftFrame({ png }: { png: string }) {
  const [loaded, setLoaded] = useState<string>();
  useEffect(() => {
    const image = new Image();
    image.onload = () => setLoaded(image.src);
    image.src = `data:image/png;base64,${png}`;
    return () => { image.onload = null; };
  }, [png]);
  return loaded ? <div className="xd-build-photo-frame"><img src={loaded} alt="" draggable={false} /></div> : null;
}

export function PhotoBuildPreview({ zoom, ...target }: Target & { zoom: number }) {
  const build = usePhotoBuild(target);
  const step = build?.step;
  if (!step) return null;
  const { document } = target;
  const [x, y, w, h] = step.bounds ?? [0, 0, document.width, document.height];
  const strokeEnd = step.points.at(-1);
  const cursor = strokeEnd ?? (step.bounds ? [x + w * .82, y + h * .18] : null);
  return <div className="xd-build-overlay xd-build-photo" aria-hidden="true">
    {build.png && <PhotoDraftFrame png={build.png} />}
    <svg className="xd-build-art" viewBox={`0 0 ${document.width} ${document.height}`}>
      {step.bounds && <rect key={step.step} className="xd-build-laser" x={x} y={y} width={w} height={h} pathLength="1" />}
      {step.points.length > 1 && <polyline key={`stroke-${step.step}`} className="xd-build-laser" fill="none"
        points={step.points.map(point => point.join(",")).join(" ")} pathLength="1" />}
    </svg>
    {cursor && <BuildPointer x={cursor[0]! * zoom} y={cursor[1]! * zoom} />}
  </div>;
}
