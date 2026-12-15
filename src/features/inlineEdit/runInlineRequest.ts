import { autoCodebaseContext } from "@/features/context/contextProviders";
import { trackContextProject } from "@/features/context/contextProject";
import { ipc } from "@/lib/ipc";
import type { SelectionContext } from "@/store/focusStore";
import { useInlineEditStore } from "@/store/inlineEditStore";

export async function runInlineRequest(
  id: string,
  ctx: SelectionContext,
  instruction: string,
  selectionText: string,
  ask: boolean,
) {
  const lookup = trackContextProject();
  const { project } = lookup;
  let extraContext: string | undefined;
  try {
    const path = ctx.path.replaceAll("\\", "/");
    if (!ask && project && path.startsWith(project.root_path.replaceAll("\\", "/").replace(/\/+$/, "") + "/")) {
      const hits = await autoCodebaseContext(
        `${instruction}\n${selectionText.slice(0, 400)}`, project.id, project.root_path, 3,
        () => !lookup.changed() && useInlineEditStore.getState().streamId === id,
      );
      extraContext = hits.filter(hit => hit.detail?.replaceAll("\\", "/") !== path).slice(0, 2)
        .map(hit => `// ${hit.label}\n${hit.content}`).join("\n\n") || undefined;
    }
  } catch {
    // An unavailable index must not prevent editing the selection.
  } finally {
    lookup.dispose();
  }
  const state = useInlineEditStore.getState();
  if (state.streamId !== id || state.ctx !== ctx) return;
  if (lookup.changed()) {
    state.setError("The project changed before sending. Select the code again.");
    return;
  }
  await ipc.inlineEditRun(id, instruction, {
    path: ctx.path, language: ctx.language, selectionText,
    contextBefore: ctx.contextBefore, contextAfter: ctx.contextAfter, extraContext,
  }, ask ? "ask" : "edit");
}
