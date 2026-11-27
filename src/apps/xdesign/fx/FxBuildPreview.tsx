import { BuildPointer, BuildStatus } from "../BuildPreview";
import { useInfinity } from "../infinity/runtime";
import { useXDProjects } from "../projectsStore";
import { useFxAssist } from "./fxAssist";
import { fxSceneThread } from "./fxAssistThread";
import { fxRuntime } from "./fxRuntime";
import { layerCorners } from "./fxSelection";
import { useFxStore } from "./fxStore";

function useActiveBuild() {
  const project = useXDProjects(state => state.transitioning ? null : state.activeId);
  const board = useInfinity(state => state.projectId === project ? state.fxBoardId : null);
  const scope = project && fxSceneThread(project, board ?? undefined);
  return useFxAssist(state => state.build?.scene === scope ? state.build : null);
}

export function FxBuildStatus() {
  const build = useActiveBuild();
  return build ? <BuildStatus label={build.label} setting={build.setting} /> : null;
}

export function FxBuildPreview({ width, height }: { width: number; height: number }) {
  const build = useActiveBuild();
  const authored = useFxStore(state => state.scene);
  const previewWidth = useFxStore(state => state.previewWidth);
  const variation = useFxStore(state => state.activeVariationId);
  if (!build || (!build.draft && !build.layerIds.length)) return null;
  const scene = fxRuntime.resolve(authored, previewWidth ?? authored.width, variation ?? undefined);
  const targets = scene.layers.filter(layer => build.layerIds.includes(layer.id)).slice(0, 4);
  const corners = targets.map(layer => ({ id: layer.id, points: layerCorners(scene, layer) }));
  return <div className="xd-build-overlay" aria-hidden="true">
    {build.draft && <img className="xd-build-fx-draft" src={build.draft} alt="" draggable={false} />}
    <svg className="xd-build-art" viewBox={`0 0 ${width} ${height}`}>
      {corners.map(({ id, points }) => <polygon key={`${build.stamp}:${id}`} className="xd-build-laser" pathLength="1"
        points={points.map(([x, y]) => `${x * width},${y * height}`).join(" ")} />)}
    </svg>
    {corners.slice(0, 2).map(({ points }, index) => <BuildPointer key={index}
      x={points[1]![0] * width - 16} y={points[1]![1] * height + 6} secondary={index > 0} />)}
  </div>;
}
