import { invoke } from "@tauri-apps/api/core";
import { sha256 } from "@/features/repoAnalysis/sourceText";
import { withSavedDesign, type XDDoc } from "@/apps/xdesign/projectsStore";
import { getAppState } from "@/lib/db";
import { isPathDirty, useTabsStore } from "@/store/tabsStore";
import { checkArchivesSource } from "./archivesResearch";
import { checkWebsiteResearchNote, type WebsiteResult } from "./websiteWorkflow";

type SiteFiles = { html: string | null; path: string | null; images: Record<string, string> };

export type WebsiteArtifactStatus = {
  id: string;
  label: string;
  state: "current" | "changed" | "missing" | "unsaved" | "unavailable";
  staleInputs?: true;
};

export async function checkWebsiteArtifacts(site: WebsiteResult): Promise<WebsiteArtifactStatus[]> {
  const { siteId, designId, artifacts } = site;
  if (!siteId || !designId || !artifacts) return [];
  const imageName = (id: string) => id.slice(siteId.length + 1);
  const images = artifacts.filter(artifact => artifact.kind === "image" && artifact.id.startsWith(siteId + "/") &&
    /^art-[1-4]\.(png|jpg|gif|webp)$/.test(imageName(artifact.id))).map(artifact => imageName(artifact.id));
  const [files, design] = await Promise.allSettled([
    invoke<SiteFiles>("rosie_site_linked_artifacts", { site: siteId, images }),
    withSavedDesign(designId, () => getAppState<XDDoc>(`xdesign.project.${designId}`, true), { flush: false }),
  ]);
  const snapshot = files.status === "fulfilled" ? files.value : null;
  const doc = design.status === "fulfilled" ? design.value : null;
  const boards = new Map(doc?.infinity?.boards.map(board => [board.id, board]));
  const unsaved = !!snapshot?.path && isPathDirty(snapshot.path, useTabsStore.getState().fileBuffers);
  const sources = await Promise.all<{ key: string; status: WebsiteArtifactStatus }>([
    ...(site.archives?.sources ?? []).map(async ref => ({
      key: `${ref.kind}:${ref.id}@${ref.fingerprint}`,
      status: {
        id: `archives:${ref.kind}:${ref.id}`, label: ref.title,
        state: await checkArchivesSource(ref, site.archives!.question).catch(() => "unavailable" as const),
      },
    })),
    ...(site.researchedNotes ?? []).map(async ref => ({
      key: `note:${ref.id}@${ref.fingerprint}`,
      status: {
        id: `archives:note:${ref.id}`, label: ref.title || "Archives note",
        state: await checkWebsiteResearchNote(ref).catch(() => "unavailable" as const),
      },
    })),
  ]);
  const changed = new Set(sources.filter(source => source.status.state !== "current").map(source => source.key));
  const tracked = artifacts.filter(artifact => ["site", "artboards", "fx"].includes(artifact.kind) ||
    artifact.kind === "image" && artifact.id.startsWith(siteId + "/") && images.includes(imageName(artifact.id)));
  const statuses = await Promise.all(tracked.map(async (artifact): Promise<WebsiteArtifactStatus> => {
    const { id, kind, revision } = artifact;
    const board = boards.get(id);
    const label = kind === "site" ? "Orion webpage" : kind === "artboards" ? "XDesign artboards" :
      kind === "image" ? `Website image ${imageName(id)}` : board?.name || "Linked FX scene";
    const value = kind === "site" ? snapshot?.html : kind === "artboards" ? doc?.pencilDocument?.graph : board?.fx?.scene;
    let state: WebsiteArtifactStatus["state"] = "missing";
    if (kind === "site" && unsaved) state = "unsaved";
    else if (kind === "image" && snapshot?.images[imageName(id)]) state = snapshot.images[imageName(id)] === revision ? "current" : "changed";
    else if (value != null) state = await sha256(JSON.stringify(value)) === revision ? "current" : "changed";
    else if ((kind === "site" || kind === "image" ? files : design).status === "rejected") state = "unavailable";
    if (state !== "current") changed.add(`${id}@${revision}`);
    return { id, label, state };
  }));
  // A saved output can still match byte for byte after one of its inputs changes.
  // Follow the recorded version links to surface those downstream differences.
  const dependent = new Set<string>();
  for (let pass = 0; pass < artifacts.length; pass++) {
    const size = dependent.size;
    for (const artifact of artifacts) {
      if (!artifact.inputs?.some(input => changed.has(input) || dependent.has(input))) continue;
      dependent.add(`${artifact.id}@${artifact.revision}`);
    }
    if (dependent.size === size) break;
  }
  return [
    ...statuses.map((status, index): WebsiteArtifactStatus =>
      dependent.has(`${status.id}@${tracked[index]!.revision}`) ? { ...status, staleInputs: true } : status),
    ...sources.map(source => source.status),
  ];
}
