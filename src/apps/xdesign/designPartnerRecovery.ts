import { chatForUiRun } from "@/features/agents/uiActionRuns";
import { useXDesign } from "./store";
import { usePencilWorkspace } from "./pencil/runtime";
import { useXDProjects } from "./projectsStore";
import { beginXDesignActivity } from "./runtimeActivity";

export type DesignEditEvent = "start" | "unconfirmed" | { applied: number; failed: number };
const active = new Map<string, { assertTarget: () => void; onEdit?: (event: DesignEditEvent) => void }>();

export function designPartnerCanvas() {
  const project = useXDProjects.getState();
  if (project.transitioning || !project.activeId) throw new Error("Open the original XDesign project and page before continuing.");
  const page = usePencilWorkspace.getState().editor?.state.currentPageId ?? useXDesign.getState().activePageId;
  return JSON.stringify([project.activeId, page]);
}

export function bindDesignPartnerRun(chatId: string, canvas: string, onEdit?: (event: DesignEditEvent) => void) {
  const assertTarget = () => {
    if (designPartnerCanvas() !== canvas) throw new Error("The original Design Partner canvas is no longer active.");
  };
  const binding = { assertTarget, onEdit };
  active.set(chatId, binding);
  const end = beginXDesignActivity("design-partner-run", "Wait for Design Partner to finish before switching projects.");
  return () => {
    if (active.get(chatId) === binding) active.delete(chatId);
    end();
  };
}

export function designPartnerRun(runId: string | null | undefined) {
  const chat = chatForUiRun(runId);
  return chat === undefined ? undefined : active.get(chat);
}
