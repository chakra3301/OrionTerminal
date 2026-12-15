import { useInfinity, currentInfinityFx } from "@/apps/xdesign/infinity/runtime";
import { useXDesign } from "@/apps/xdesign/store";
import { invoke } from "@tauri-apps/api/core";
import { useShell } from "@/shell/store/useShell";
import { useProjectStore } from "@/store/projectStore";
import { useWorkspace, allTabs } from "@/components/workspace/workspaceStore";
import { useArchives } from "@/apps/archives/useArchives";
import { useNotesStore } from "@/store/notesStore";
import { log } from "@/lib/log";
import { useXDProjects, projectKind } from "@/apps/xdesign/projectsStore";
import { useFxStore } from "@/apps/xdesign/fx/fxStore";
import { appRegistry } from "@/plugins/appRegistry";
import { empContext } from "@/features/rosie/empContext";

/** What the user is looking at, snapshotted to disk for the MCP server's
 * `orion_get_context` tool. Kept small + JSON-clean so the agent reads it
 * with minimal noise. */
export function buildContextSnapshot() {
  const shell = useShell.getState();
  const project = useProjectStore.getState().active;
  const ws = useWorkspace.getState();
  const archives = useArchives.getState();
  const notes = useNotesStore.getState().notes;
  const orionEnabled = appRegistry.has("orion");
  const archivesEnabled = appRegistry.has("archives");

  const focused = shell.windows.find((w) => w.id === shell.focusedWindowId);
  const focusedPanel = ws.focusedPanelId
    ? ws.findPanel(ws.focusedPanelId)
    : null;
  const activeTab =
    focusedPanel?.tabs.find((t) => t.id === focusedPanel.activeTabId) ?? null;
  const tabSummary = orionEnabled && activeTab
    ? {
        kind: activeTab.descriptor.kind,
        label: activeTab.label,
        // Pull a few descriptor fields when present so the agent knows
        // *which* file / note is open without us echoing the whole obj.
        path:
          activeTab.descriptor.kind === "file"
            ? activeTab.descriptor.path
            : undefined,
        note_id:
          activeTab.descriptor.kind === "note"
            ? activeTab.descriptor.noteId
            : undefined,
      }
    : null;

  let openNote = null;
  if (archivesEnabled && focused?.app === "archives") {
    const id =
      archives.openNoteId ??
      archives.openProjectId ??
      archives.selectedNoteId ??
      null;
    if (id) {
      const n = notes.get(id);
      if (n) {
        openNote = {
          id: n.id,
          title: n.title || "Untitled",
          kind: n.kind,
        };
      }
    }
  }

  // Count of file tabs across all panels so the agent gets a sense of how
  // much the user has open in Orion.
  const allFileTabs = allTabs(ws.root).filter(
    (t) => t.descriptor.kind === "file",
  );

  const xd = useXDProjects.getState();
  const design = appRegistry.has("xdesign") ? xd.registry.find(p => p.id === xd.activeId) : undefined;
  const fx = useFxStore.getState();
  return {
    recent_rosie_emp_tasks: appRegistry.has("emp") ? empContext.getState().tasks : [],
    active_xdesign_project: design ? { id: design.id, name: design.name, kind: projectKind(design) } : null,
    infinity_canvas: design && projectKind(design) === "design" && useXDesign.getState().infinity ? {
      project_id:design.id, focused_board_id:useInfinity.getState().projectId===design.id?useInfinity.getState().focusId:null,
      boards:useXDesign.getState().infinity!.boards.map(b=>({id:b.id,name:b.name,kind:b.kind,photo_id:b.photoId,fx_layer_count:b.fx?.scene.layers.length})),
      note:"All boards belong to this project. FX tools target the focused or selected FX board; do not create a separate FX project.",
    } : null,
    active_fx_scene: design && (projectKind(design) === "fx" || currentInfinityFx()) ? {
      project_id: design.id, width: fx.scene.width, height: fx.scene.height, duration: fx.scene.duration,
      layer_count: fx.scene.layers.length, selected_layer_ids: fx.selectedLayerIds,
      edit_breakpoint_id: fx.editBreakpointId, active_variation_id: fx.activeVariationId,
      preview_width: fx.previewWidth,
      tools: "orion_fx_get_scene, orion_fx_list_effects, orion_fx_describe_effect, orion_fx_preview",
    } : null,
    focused_app: focused?.app ?? null,
    visible_apps: shell.windows
      .filter((w) => !w.minimized)
      .map((w) => w.app),
    active_project: orionEnabled && project
      ? { id: project.id, name: project.name, root_path: project.root_path }
      : null,
    active_archives_view:
      archivesEnabled && focused?.app === "archives" ? archives.view : null,
    open_note: openNote,
    active_tab: tabSummary,
    open_file_paths: (orionEnabled ? allFileTabs : [])
      .map((t) =>
        t.descriptor.kind === "file" ? t.descriptor.path : null,
      )
      .filter((p): p is string => !!p)
      .slice(0, 20),
  };
}

let writeTimer: ReturnType<typeof setTimeout> | null = null;
let lastJson = "";

async function writeSnapshot(): Promise<void> {
  try {
    const snap = buildContextSnapshot();
    const json = JSON.stringify(snap);
    if (json === lastJson) return; // no-op when nothing relevant changed
    await invoke("context_snapshot_write", { json: JSON.stringify({ ...snap, updated_at: Date.now() }) });
    lastJson = json;
  } catch (e) {
    log.warn("context snapshot write failed", e);
  }
}

/** Schedule a snapshot write. Debounced 300ms — UI state can churn during
 * a tab drag / window resize and we don't want to spam the disk. */
export function scheduleContextSnapshot(): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    writeTimer = null;
    void writeSnapshot();
  }, 300);
}

/** Subscribe to the relevant stores so the snapshot stays fresh. Called
 * once at app boot from App.tsx. The function returns an unsubscribe that
 * we don't actually use today (stores live forever). */
export function startContextSnapshotter(): () => void {
  const unsubs: Array<() => void> = [];
  unsubs.push(useShell.subscribe((state, previous) => {
    if (state.focusedWindowId !== previous.focusedWindowId ||
        state.windows.length !== previous.windows.length ||
        state.windows.some((w, i) => w.app !== previous.windows[i]?.app || w.minimized !== previous.windows[i]?.minimized)) {
      scheduleContextSnapshot();
    }
  }));
  unsubs.push(useProjectStore.subscribe(scheduleContextSnapshot));
  unsubs.push(useWorkspace.subscribe(scheduleContextSnapshot));
  unsubs.push(useArchives.subscribe(scheduleContextSnapshot));
  unsubs.push(useNotesStore.subscribe(scheduleContextSnapshot));
  unsubs.push(useXDProjects.subscribe(scheduleContextSnapshot));
  unsubs.push(useInfinity.subscribe(scheduleContextSnapshot));
  unsubs.push(empContext.subscribe(scheduleContextSnapshot));
  unsubs.push(appRegistry.subscribe(scheduleContextSnapshot));
  unsubs.push(useXDesign.subscribe((s,p)=>{if(s.infinity!==p.infinity)scheduleContextSnapshot();}));
  unsubs.push(useFxStore.subscribe((state, previous) => {
    if (state.scene !== previous.scene || state.selectedLayerIds !== previous.selectedLayerIds ||
        state.editBreakpointId !== previous.editBreakpointId || state.activeVariationId !== previous.activeVariationId ||
        state.previewWidth !== previous.previewWidth) scheduleContextSnapshot();
  }));
  // Write an initial snapshot right away so the first agent turn sees
  // something even if the user hasn't touched the UI yet.
  scheduleContextSnapshot();
  return () => unsubs.forEach((u) => u());
}
