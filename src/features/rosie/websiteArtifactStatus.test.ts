import { beforeEach, expect, it, vi } from "vitest";
import { sha256 } from "@/features/repoAnalysis/sourceText";
import { checkWebsiteArtifacts } from "./websiteArtifactStatus";
import type { WebsiteResult } from "./websiteWorkflow";

const fixture = vi.hoisted(() => ({ invoke: vi.fn(), dirty: vi.fn(), withSavedDesign: vi.fn(), getDoc: vi.fn(), source: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: fixture.invoke }));
vi.mock("@/apps/xdesign/projectsStore", () => ({ withSavedDesign: fixture.withSavedDesign }));
vi.mock("@/lib/db", () => ({ getAppState: fixture.getDoc }));
vi.mock("./websiteWorkflow", () => ({ checkWebsiteResearchNote: fixture.source }));
vi.mock("./archivesResearch", () => ({ checkArchivesSource: fixture.source }));
vi.mock("@/store/tabsStore", () => ({ isPathDirty: fixture.dirty, useTabsStore: { getState: () => ({ fileBuffers: {} }) } }));

const scene = { background: "#101010" };
const graph = { nodes: [] };
const html = "<!doctype html><main><h1>Original</h1></main>";
const target = async (): Promise<WebsiteResult> => ({
  title: "Original", siteId: "site", designId: "design",
  artifacts: [
    { kind: "site", id: "site", author: "orion", revision: await sha256(JSON.stringify(html)) },
    { kind: "artboards", id: "design/artboards", author: "xdesign", revision: await sha256(JSON.stringify(graph)) },
    { kind: "fx", id: "scene", author: "xdesign", revision: await sha256(JSON.stringify(scene)) },
  ],
});

beforeEach(() => {
  vi.resetAllMocks();
  fixture.withSavedDesign.mockImplementation((_id, read) => read());
});

it("compares the saved files and surfaces FX edits independently of the published page", async () => {
  const doc = { pencilDocument: { graph }, infinity: { boards: [{ id: "scene", name: "Aurora", fx: { scene: { background: "#ffffff" } } }] } };
  fixture.invoke.mockResolvedValue({ html, images: {}, path: "/site/index.html" });
  fixture.getDoc.mockResolvedValue(doc);
  expect(await checkWebsiteArtifacts(await target())).toEqual([
    { id: "site", label: "Orion webpage", state: "current" },
    { id: "design/artboards", label: "XDesign artboards", state: "current" },
    { id: "scene", label: "Aurora", state: "changed" },
  ]);
  expect(fixture.withSavedDesign).toHaveBeenCalledWith("design", expect.any(Function), { flush: false });
  expect(fixture.invoke).toHaveBeenCalledWith("rosie_site_linked_artifacts", { site: "site", images: [] });
});

it("distinguishes unsaved editor buffers and removed scenes from saved matches", async () => {
  fixture.invoke.mockResolvedValue({ html, images: {}, path: "/site/index.html" });
  fixture.getDoc.mockResolvedValue({ pencilDocument: { graph } });
  fixture.dirty.mockReturnValue(true);
  const status = await checkWebsiteArtifacts(await target());
  expect(status.map(item => item.state)).toEqual(["unsaved", "current", "missing"]);
});


it("reports source and image changes independently and follows the saved dependencies", async () => {
  const website = await target();
  website.researchedNotes = [{ id: "note", title: "Original brief", fingerprint: "source-version" }];
  const page = website.artifacts![0]!;
  const artboards = website.artifacts![1]!;
  const image = { kind: "image" as const, id: "site/art-1.png", author: "xdesign" as const, revision: "image-version" };
  website.artifacts!.push({ kind: "research", id: "site/research", author: "archives", revision: "research-version", inputs: ["note:note@source-version"] }, image);
  page.inputs = ["design/artboards@" + artboards.revision, "site/art-1.png@image-version"];
  artboards.inputs = ["site/research@research-version"];
  fixture.invoke.mockResolvedValue({ html, images: { "art-1.png": "updated-version" }, path: "/site/index.html" });
  fixture.getDoc.mockRejectedValue(new Error("Missing design"));
  fixture.source.mockResolvedValue("missing");
  expect(await checkWebsiteArtifacts(website)).toEqual(expect.arrayContaining([
    { id: "site", label: "Orion webpage", state: "current", staleInputs: true },
    { id: "design/artboards", label: "XDesign artboards", state: "unavailable", staleInputs: true },
    { id: "site/art-1.png", label: "Website image art-1.png", state: "changed" },
    { id: "archives:note:note", label: "Original brief", state: "missing" },
  ]));
});
