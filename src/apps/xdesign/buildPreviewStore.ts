import { create } from "zustand";
import type { DesignPlan, PlanImages } from "./designPlan";

export type PhotoBuildStep = {
  step: number;
  total: number;
  label: string;
  layer: string | null;
  bounds: [number, number, number, number] | null;
  points: [number, number][];
  setting: string | null;
  png: string | null;
};

type PhotoBuild = {
  projectId: string;
  photoId: string;
  version: string;
  owner: object;
  step?: PhotoBuildStep;
  png?: string;
  settled?: boolean;
};

type DesignBuild = {
  owner: object;
  canvas: string;
  plans: DesignPlan[];
  images?: PlanImages;
  label?: string;
  placement?: { image: string; name: string; x: number; y: number; width: number; height: number };
};

type DesignToolBuild = { canvas: string; label: string; ids: string[]; setting?: string };

export const useBuildPreview = create<{ photo: PhotoBuild | null; design: DesignBuild | null; designTool: DesignToolBuild | null }>(() => ({
  photo: null,
  design: null,
  designTool: null,
}));

function showDesignTool(canvas: string, label: string, ids: string[] = [], setting?: string) {
  const build = { canvas, label, ids, setting };
  useBuildPreview.setState({ designTool: build });
  const clear = () => {
    if (useBuildPreview.getState().designTool === build) useBuildPreview.setState({ designTool: null });
  };
  if (ids.length) setTimeout(clear, 720);
  return { build, clear };
}

export async function watchDesignEdits<T extends { results: { ok: boolean; id?: string | null }[] }>(
  canvas: string, commands: unknown[], apply: () => T | Promise<T>,
): Promise<T> {
  const { build, clear } = showDesignTool(canvas, "Applying canvas edits…");
  try {
    const result = await apply();
    const ids = new Set<string>();
    let setting: string | undefined;
    result.results.forEach((receipt, index) => {
      if (!receipt.ok) return;
      const command = commands[index] as Record<string, unknown> | undefined;
      const input = command?.input && typeof command.input === "object" ? command.input as Record<string, unknown> : command;
      const targets = [receipt.id, input?.id, input?.node_id, ...(Array.isArray(input?.ids) ? input.ids.slice(0, 8) : [])];
      for (const id of targets) if (typeof id === "string" && ids.size < 8) ids.add(id);
      for (const [key, label] of [["opacity", "Opacity"], ["rotation", "Rotation"], ["fontSize", "Font size"],
        ["itemSpacing", "Spacing"], ["radius", "Radius"], ["fill", "Fill"]] as const) {
        const value = input?.[key];
        if (typeof value === "number" || (typeof value === "string" && /^#[\da-f]{3,8}$/i.test(value))) {
          setting = `${label} ${value}`;
          break;
        }
      }
    });
    if (ids.size && useBuildPreview.getState().designTool === build) showDesignTool(canvas, "Canvas updated", [...ids], setting);
    return result;
  } finally {
    clear();
  }
}

export function beginPhotoBuild(projectId: string, photoId: string, version: string) {
  const owner = {};
  const update = (next: (current: PhotoBuild) => PhotoBuild | null) => {
    const current = useBuildPreview.getState().photo;
    if (current?.owner === owner) useBuildPreview.setState({ photo: next(current) });
  };
  useBuildPreview.setState({ photo: { owner, projectId, photoId, version } });
  return {
    progress: (step: PhotoBuildStep) => update(current => ({
      ...current,
      step: step.step >= (current.step?.step ?? 0) ? step : current.step,
      png: step.png ?? current.png,
    })),
    finish: (applied: boolean) => {
      if (!applied) {
        update(() => null);
        return;
      }
      update(current => ({ ...current, settled: true, png: undefined }));
      // The confirmation can arrive in the same paint as the last tool message.
      setTimeout(() => update(() => null), 280);
    },
  };
}
