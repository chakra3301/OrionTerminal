import { invoke } from "@tauri-apps/api/core";
import { getNoteById, insertNote } from "@/lib/db";
import { useNotesStore } from "@/store/notesStore";
import { useShell } from "@/shell/store/useShell";
import { useProjectStore } from "@/store/projectStore";
import { usePreviewStore } from "@/store/previewStore";
import { useWorkspace } from "@/components/workspace/workspaceStore";
import { useRosie } from "./rosieStore";
import type { WebsiteResult } from "./websiteWorkflow";

export async function openWebsiteDesign(site: WebsiteResult) {
  if (!site.designId) return;
  const { useXDProjects } = await import("@/apps/xdesign/projectsStore");
  await useXDProjects.getState().openProject(site.designId);
  useShell.getState().openApp("xdesign");
  useRosie.getState().closePanel();
}

export async function openWebsitePreview(site: WebsiteResult) {
  if (!site.siteId) return;
  const { path, url } = await invoke<{ path: string; url: string }>("rosie_site_preview", { id: site.siteId });
  await useProjectStore.getState().openProjectAtPath(path, site.title);
  usePreviewStore.getState().setRosieSite(site.siteId, url);
  useShell.getState().openApp("orion");
  useWorkspace.getState().openTab({ kind: "preview" }, { preferRole: "editor", label: site.title });
  useRosie.getState().closePanel();
}

export async function saveWebsiteDecisions(site: WebsiteResult): Promise<string> {
  if (!site.siteId || !site.decisions) throw new Error("No website decisions are available.");
  const title = `Website decisions · ${site.title}`;
  const { headline, palette, motion, sources } = site.decisions;
  const lines = [
    `Approved website direction for ${site.title}.`,
    `Headline — ${headline}`,
    palette.length ? `Palette — ${palette.join(", ")}` : "",
    `Live motion — ${motion}`,
    sources.length ? `Source notes — ${sources.join(", ")}` : "",
  ].filter(Boolean);
  const existing = await getNoteById(site.siteId);
  if (existing) return existing.title;
  const now = Date.now();
  try {
    await insertNote({
      id: site.siteId, title, parent_id: null, kind: "note", location: "", collection_id: null,
      created_at: now, updated_at: now, plaintext: lines.join("\n"),
      blocks_json: JSON.stringify(lines.map(text => ({
        type: "paragraph", content: [{ type: "text", text, styles: {} }],
      }))),
    });
  } catch (error) {
    const saved = await getNoteById(site.siteId);
    if (saved) return saved.title;
    throw error;
  }
  void useNotesStore.getState().load();
  return title;
}
