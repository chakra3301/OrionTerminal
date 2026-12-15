import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { XDDoc } from "@/apps/xdesign/projectsStore";
import type { SaveGeneratedArtwork } from "@/apps/xdesign/designPlanMedia";
import type { ChatRow } from "@/lib/db";

const fixture = vi.hoisted(() => ({
  designs: new Map<string, XDDoc>(),
  sites: new Map<string, unknown>(),
  runModel: vi.fn(),
  prepareMedia: vi.fn(),
  invoke: vi.fn(),
  saveDesign: vi.fn(),
  review: vi.fn(),
}));

let sqlite: DatabaseSync;
const { DatabaseSync: Sqlite } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
let chat: ChatRow | undefined;
const bind = (values: SQLInputValue[]) => Object.fromEntries(values.map((value, i) => [`$${i + 1}`, value]));

vi.mock("@/lib/db", () => ({
  getDb: async () => ({
    execute: async (sql: string, values: SQLInputValue[]) => ({ rowsAffected: Number(sqlite.prepare(sql).run(bind(values)).changes) }),
    select: async (sql: string, values: SQLInputValue[]) => sqlite.prepare(sql).all(bind(values)),
  }),
  upsertChat: async (row: ChatRow) => {
    sqlite.prepare("INSERT INTO chats(id) VALUES (?) ON CONFLICT DO NOTHING").run(row.id);
    chat = row;
  },
  getChatById: async (id: string) => chat?.id === id ? chat : null,
  getAppState: async () => null,
  setAppState: async () => undefined,
  searchArchive: async () => [],
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: fixture.invoke, convertFileSrc: (path: string) => path }));
vi.mock("@/store/modelPrefsStore", () => ({ useModelPrefs: { getState: () => ({ modelFor: () => "unused" }) } }));
vi.mock("@/features/agents/dispatchSend", () => ({ dispatchSend: vi.fn(), dispatchCancel: vi.fn(), toRuntimeHistory: vi.fn() }));
vi.mock("@/features/agents/textCall", () => ({ runSurfaceAnalysis: fixture.runModel }));
vi.mock("./websiteVisualFindings", () => ({
  reviewWebsiteScreenshots: vi.fn().mockResolvedValue({ state: "reviewed", observations: [] }),
  visualReviewSummary: vi.fn().mockReturnValue("Screenshot review completed."),
}));
vi.mock("./websiteReview", () => ({ reviewWebsite: fixture.review }));
vi.mock("@/features/agents/taskPreflight", () => ({
  taskPreflight: async () => ({ binding: { signature: "fixture", label: "Fixture", images: false }, check: () => {} }),
}));
vi.mock("./archivesResearch", () => ({ readArchivesAttachment: async () => [{ title: "Brand brief", excerpt: "The opening is May 3." }] }));
vi.mock("@/apps/xdesign/claude", async importOriginal => ({
  ...await importOriginal<typeof import("@/apps/xdesign/claude")>(),
  COMPOSER_PROMPT: "Compose two layouts.",
}));
vi.mock("@/apps/xdesign/designPlanMedia", () => ({ prepareDesignPlanMedia: fixture.prepareMedia }));
vi.mock("@/apps/xdesign/projectsStore", () => ({
  emptyDoc: () => ({ pages: [], activePageId: "page", htmlArtifact: null }),
  useXDProjects: { getState: () => ({ saveNewDesign: fixture.saveDesign }) },
  loadDoc: async (id: string) => fixture.designs.get(id),
  withSavedDesign: async (id: string, work: () => Promise<unknown>) => {
    if (!fixture.designs.has(id)) throw new Error("Original design deleted");
    return work();
  },
  saveDoc: async (id: string, doc: XDDoc) => { fixture.designs.set(id, doc); },
}));

import { useRosie } from "./rosieStore";

const designReply = [1280, 420].map(w => [
  "```xd-design",
  JSON.stringify({
    screen: { name: "Fixture site", w, h: 800, children: [
      ...["Fixture site", "May 3", "Details"].map(text => ({ type: "text", text })),
      { type: "image", name: "Cover" },
    ] },
  }),
  "```",
].join("\n")).join("\n");
const siteReply = '<!doctype html><meta name="viewport"><style>@media (max-width: 480px) {h1 {font-size: 24px}}</style><main><h1>Fixture site</h1><div id="orion-motion"></div><img src="./art-1.png"></main>';
const lastMessage = () => useRosie.getState().messages.at(-1)!;
const step = () => (sqlite.prepare("SELECT json_extract(checkpoint_json, '$.step') AS step FROM agent_workflow_tasks").get() as { step: string }).step;
const start = () => {
  useRosie.getState().selectArchivesTarget({ destination: "website", attachment: { question: "Find the brand brief", sources: [] } });
  return useRosie.getState().send("/website Build the fixture site");
};
const reopen = async (saved: ChatRow) => {
  useRosie.getState().newConversation();
  expect(await useRosie.getState().loadThread(saved.id)).toBe(true);
};

beforeAll(async () => {
  await import("./websiteWorkflow");
}, 15_000);

beforeEach(() => {
  sqlite = new Sqlite(":memory:");
  sqlite.exec("CREATE TABLE chats(id TEXT PRIMARY KEY)");
  sqlite.exec(readFileSync("src-tauri/migrations/0049_agent_workflow_tasks.sql", "utf8"));
  chat = undefined;
  vi.stubGlobal("crypto", webcrypto);
  useRosie.getState().newConversation();
  fixture.designs.clear();
  fixture.sites.clear();
  fixture.review.mockReset().mockResolvedValue({ corrections: [] });
  fixture.saveDesign.mockReset().mockImplementation(async (_title: string, doc: XDDoc, id: string) => {
    if (!fixture.designs.has(id)) fixture.designs.set(id, JSON.parse(JSON.stringify(doc)) as XDDoc);
    return id;
  });
  fixture.prepareMedia.mockReset().mockImplementation(async (plans: Array<{ screen: { children: Array<{ type: string }> } }>) => {
    const image = { dataUrl: "data:image/png;base64,AQID", bytes: new Uint8Array([1, 2, 3]) };
    return { images: new Map(plans.map(plan => [plan.screen.children.find(node => node.type === "image"), image])), warnings: [] };
  });
  fixture.runModel.mockReset().mockImplementation(async (_prompt: string, app: string) => {
    if (app === "archives") return "The opening is May 3.";
    if (app === "xdesign") return designReply;
    expect(app).toBe("orion");
    return siteReply;
  });
  fixture.invoke.mockReset().mockImplementation(async (command: string, input: { id: string }) => {
    if (command !== "rosie_site_save") return;
    if (fixture.sites.has(input.id)) expect(input).toEqual(fixture.sites.get(input.id));
    fixture.sites.set(input.id, input);
  });
});

afterEach(() => {
  sqlite.close();
  vi.unstubAllGlobals();
});

it("recovers a paused handoff, preserving the original artboards, scene and media", async () => {
  let stopped = false;
  const detach = useRosie.subscribe(state => {
    if (!stopped && state.messages.at(-1)?.website?.designId) {
      // Stop after the database reaches the handoff, before Orion starts.
      stopped = true;
      state.cancel();
    }
  });
  try { await start(); } finally { detach(); }
  expect(lastMessage().websiteBuild?.state).toBe("paused");
  expect(step()).toBe("build-site");
  const id = lastMessage().id;
  const draft = fixture.designs.get(id)!;
  expect(draft.htmlArtifact).toBeNull();

  await reopen(chat!);
  expect(lastMessage().website?.designId).toBe(id);
  expect(useRosie.getState().toolCalls[`${id}-Orion`]?.state).toBe("error");
  await useRosie.getState().resumeWebsite(id);
  expect(lastMessage().websiteBuild?.state).toBe("done");
  expect(lastMessage().website).toMatchObject({ designId: id, siteId: id, decisions: { headline: "Fixture site", sources: ["Brand brief"] } });
  const versions = lastMessage().website?.artifacts ?? [];
  const photo = versions.find(artifact => artifact.kind === "image")!;
  expect(versions.find(artifact => artifact.kind === "site")?.inputs).toContain(`${photo.id}@${photo.revision}`);
  expect(fixture.runModel.mock.calls.map(call => call[1])).toEqual(["archives", "xdesign", "orion"]);
  expect(fixture.prepareMedia).toHaveBeenCalledTimes(1);
  expect(fixture.saveDesign).toHaveBeenCalledTimes(1);
  expect(step()).toBe("done");
  const final = fixture.designs.get(id)!;
  expect(final.infinity?.boards).toEqual(draft.infinity?.boards);
  expect(final.pencilDocument?.graph).toBe(draft.pencilDocument?.graph);
  expect(final.htmlArtifact?.html).toContain('src="data:image/png;base64,AQID"');
  expect(fixture.sites.get(id)).toMatchObject({ images: [{ name: "art-1.png", base64: "AQID" }] });
});

it("reuses a finished image after interruption and withholds requests with an uncertain outcome", async () => {
  const prepare = fixture.prepareMedia.getMockImplementation()!;
  const generate = vi.fn(async (beforeSend: () => Promise<void>) => {
    await beforeSend();
    return { bytes: new Uint8Array([1, 2, 3]), dataUrl: "data:image/png;base64,AQID" };
  });
  const second = vi.fn(async (beforeSend: () => Promise<void>) => {
    await beforeSend();
    throw new Error("Image provider disconnected.");
  });
  fixture.prepareMedia.mockImplementation(async (plans, _brief, _signal, _approved, save: SaveGeneratedArtwork) => {
    const image = await save("First image", generate);
    expect(image.bytes).toEqual(new Uint8Array([1, 2, 3]));
    await save("Second image", second);
    return prepare(plans);
  });
  await start();
  expect(step()).toBe("artwork");
  expect(lastMessage().websiteBuild?.state).toBe("failed");
  const id = lastMessage().id;
  await reopen(chat!);
  await useRosie.getState().resumeWebsite(id);
  expect(generate).toHaveBeenCalledOnce();
  expect(second).toHaveBeenCalledOnce();
  expect(JSON.stringify(lastMessage().content)).toContain("prior image request may have finished");
  expect(fixture.sites.size).toBe(0);
});

it("restores an interrupted publish and retries the exact package without another model request", async () => {
  let interruptedChat: ChatRow | undefined;
  fixture.invoke.mockImplementationOnce(async (_command: string, payload: { id: string }) => {
    fixture.sites.set(payload.id, payload);
    interruptedChat = chat;
    throw new Error("Lost the publish acknowledgement.");
  });
  await start();
  expect(lastMessage().websiteBuild?.state).toBe("failed");
  expect(step()).toBe("publish");
  const id = lastMessage().id;
  // Use the chat snapshot from before the failure was reported, as with a force quit.
  chat = interruptedChat!;
  await reopen(chat);
  expect(lastMessage().websiteBuild?.state).toBe("paused");
  await useRosie.getState().resumeWebsite(id);
  expect(lastMessage().websiteBuild?.state).toBe("done");
  expect(step()).toBe("done");
  expect(fixture.sites.size).toBe(1);
  expect(fixture.runModel.mock.calls.map(call => call[1])).toEqual(["archives", "xdesign", "orion"]);

  // Recover the final receipt if Studio closed just before saving the result to chat.
  const calls = fixture.invoke.mock.calls.length;
  chat = interruptedChat!;
  await reopen(chat);
  await useRosie.getState().resumeWebsite(id);
  expect(lastMessage().website).toMatchObject({ designId: id, siteId: id });
  expect(fixture.invoke).toHaveBeenCalledTimes(calls);
  expect(fixture.runModel).toHaveBeenCalledTimes(3);
});

it("keeps a targeted visual correction only after checking the revised render", async () => {
  const desktop = { width: 1280, overflow: 0, headingVisible: true, unreadableText: 0, brokenImages: 0, motion: "moving" };
  const phone = { ...desktop, width: 390 };
  fixture.review.mockResolvedValueOnce({
    desktop, phone: { ...phone, overflow: 80 }, reduced: "still", corrections: ["Phone overflows by 80px."],
  }).mockResolvedValueOnce({ desktop, phone, reduced: "still", corrections: [] });
  const revised = siteReply.replace("h1 {font-size: 24px}", "h1 {font-size: 20px}");
  const actual = fixture.runModel.getMockImplementation()!;
  fixture.runModel.mockImplementation((prompt, app) => String(prompt).startsWith("Fix the measured")
    ? Promise.resolve(revised) : actual(prompt, app));
  await start();
  expect(lastMessage().websiteBuild?.state).toBe("done");
  expect(lastMessage().website?.review).toMatchObject({ desktop, phone, reduced: "still", corrections: [] });
  expect(fixture.review.mock.calls[0]?.[0]).toContain('src="data:image/png;base64,AQID"');
  expect(fixture.review.mock.calls[1]?.[0]).toContain("font-size: 20px");
  expect(fixture.runModel.mock.calls.map(call => call[1])).toEqual(["archives", "xdesign", "orion", "orion"]);
});

it("keeps an FX edit made after the handoff and blocks the stale Orion request", async () => {
  const detach = useRosie.subscribe(state => {
    if (state.messages.at(-1)?.website?.designId) state.cancel();
  });
  try { await start(); } finally { detach(); }
  const id = lastMessage().id;
  fixture.designs.get(id)!.infinity!.boards.find(board => board.fx)!.fx!.scene.width = 960;
  await useRosie.getState().resumeWebsite(id);
  expect(lastMessage().websiteBuild?.state).toBe("failed");
  expect(JSON.stringify(lastMessage().content)).toContain("XDesign artboards or FX changed");
  expect(fixture.runModel.mock.calls.map(call => call[1])).toEqual(["archives", "xdesign"]);
  expect(fixture.designs.get(id)!.infinity!.boards.find(board => board.fx)!.fx!.scene.width).toBe(960);
});

it("keeps one allowance across child chats and retains an unfinished design without republishing", async () => {
  const { PartialRun } = await import("@/features/agents/workflowBudget");
  const run = fixture.runModel.getMockImplementation()!;
  fixture.runModel.mockImplementation(async (...args: unknown[]) => {
    if (args[1] === "orion") throw new PartialRun("Partial result. The shared workflow model allowance is exhausted.");
    return run(...args);
  });
  await start();
  const id = lastMessage().id;
  expect(fixture.runModel.mock.calls.map(call => call[2].beforeSend.workflow))
    .toEqual(Array(3).fill({ id, chatId: chat!.id }));
  expect(lastMessage().websiteBuild?.state).toBe("partial");
  expect(JSON.stringify(lastMessage().content)).toContain("Unfinished stage");
  expect(fixture.designs.has(id)).toBe(true);
  expect(fixture.sites.size).toBe(0);
  await reopen(chat!);
  await useRosie.getState().resumeWebsite(id);
  expect(lastMessage().websiteBuild?.state).toBe("partial");
  expect(fixture.runModel).toHaveBeenCalledTimes(3);
  expect(fixture.saveDesign).toHaveBeenCalledOnce();
});
