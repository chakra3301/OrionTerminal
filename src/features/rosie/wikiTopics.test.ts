import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NoteKind, WikiNoteRevision } from "@/lib/db";

type Note = WikiNoteRevision & { kind: NoteKind; plaintext: string };
const fixture = vi.hoisted(() => ({
  state: new Map<string, unknown>(),
  notes: new Map<string, Note>(),
  chats: new Map<string, string>(),
  analyze: vi.fn(),
  readText: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  getAppState: async (key: string) => structuredClone(fixture.state.get(key) ?? null),
  setAppState: async (key: string, value: unknown) => { fixture.state.set(key, structuredClone(value)); },
  readWikiNotes: async () => [],
  listWikiNoteRevisions: async (included: string[]) => [...fixture.notes.values()].filter(
    note => note.plaintext.trim() && (note.kind === "note" || included.includes(note.id)),
  ),
  readWikiNoteText: fixture.readText,
  listWikiChatSources: async (ids: string[]) => ids.filter(id => fixture.chats.has(id)).map(id => ({ id, title: fixture.chats.get(id) })),
}));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: () => true } }));
vi.mock("@/features/agents/textCall", () => ({ runSurfaceAnalysis: fixture.analyze }));

import { useBackgroundAi } from "@/store/backgroundAiStore";
import { useProvidersStore } from "@/store/providersStore";
import {
  buildWikiBatch, compiledWikiContext, listWikiTopics, recordWikiChat, setWikiSourceExcluded, startWikiRuntime,
} from "./wikiTopics";
import { wikiSourcesChanged } from "./wikiEvents";

const note = (id: string, title: string, plaintext: string, kind: NoteKind = "note") =>
  fixture.notes.set(id, { id, title, plaintext, kind, created_at: 1, updated_at: 1 });
const topic = (title: string, text: string, sources = ["s1"], replaces: string[] = []) =>
  ({ title, findings: [{ text, sources, replaces }] });
const result = (...topics: ReturnType<typeof topic>[]) => JSON.stringify({ topics });

beforeEach(() => {
  fixture.state.clear();
  fixture.notes.clear();
  fixture.chats.clear();
  fixture.analyze.mockReset().mockResolvedValue(result());
  fixture.readText.mockReset().mockImplementation(async (ids: string[]) =>
    ids.flatMap(id => fixture.notes.has(id) ? [fixture.notes.get(id)!] : []));
  useBackgroundAi.setState({ loaded: true, permissions: { notes: false, assets: false, companion: false, wiki: false, wikiCapture: true } });
});
afterEach(() => vi.useRealTimers());

it("starts with one opt-in, compiles bounded incremental batches, and keeps journal outside automatic intake", async () => {
  for (let i = 1; i <= 5; i++) note(`n${i}`, `Launch note ${i}`, `Launch note ${i} contains studio design decisions.`);
  note("journal", "Diary", "Private journal text", "journal");
  note("unsafe", "Build keys", `sk-${"x".repeat(40)}`);
  expect(await buildWikiBatch()).toBe(false);
  expect(fixture.analyze).not.toHaveBeenCalled();
  await useBackgroundAi.getState().setConsent("wiki", true);
  fixture.analyze.mockResolvedValueOnce(result(
    topic("Launch decisions", "Launch day is the second Wednesday.", ["s1", "s2"]),
    topic("Launch schedule", "Launch day is the second Wednesday.", ["s1"]),
    topic("Invented", "An invented source.", ["made-up"]),
  ));
  expect(await buildWikiBatch()).toBe(true);
  expect(fixture.readText).toHaveBeenNthCalledWith(1, ["n1", "n2", "n3", "n4"]);
  expect((await listWikiTopics())[0]).toMatchObject({
    links: ["launch schedule"],
    sources: [{ id: "n1", kind: "note" }, { id: "n2", kind: "note" }],
  });
  expect(await buildWikiBatch()).toBe(false);
  expect(fixture.analyze).toHaveBeenCalledTimes(2);
  expect(fixture.analyze.mock.calls[0]?.[1]).toBe("archives");
  expect(JSON.stringify(fixture.analyze.mock.calls)).not.toContain("Private journal text");
  expect(JSON.stringify(fixture.analyze.mock.calls)).not.toContain("sk-");
  expect(await buildWikiBatch()).toBe(false);
  expect(fixture.analyze).toHaveBeenCalledTimes(2);
});

it("resumes queued ordinary chat turns, skips chatter, and recalls the finding with a conversation link", async () => {
  await useBackgroundAi.getState().setConsent("wiki", true);
  fixture.chats.set("thread", "Spring launch planning");
  const turn = { threadId: "thread", turnId: "a1", user: "Our release name is Skylark.", assistant: "I’ll use Skylark for the release." };
  await recordWikiChat({ ...turn, turnId: "small", user: "Okay, perfect, thanks, go ahead." });
  await Promise.all([recordWikiChat(turn), recordWikiChat(turn)]);
  expect(fixture.analyze).not.toHaveBeenCalled();
  fixture.analyze.mockResolvedValueOnce(result(topic("Skylark release", "The new release is named Skylark.")));
  await buildWikiBatch();
  const prompt = fixture.analyze.mock.calls[0]?.[0] as string;
  expect(prompt.match(/Our release name is Skylark/g)).toHaveLength(1);
  expect(prompt).not.toContain("go ahead");
  const recall = await compiledWikiContext("What is the Skylark release called?");
  expect(recall.prompt).toContain("The new release is named Skylark.");
  expect(new TextEncoder().encode(recall.prompt).length).toBeLessThanOrEqual(2400);
  expect(recall.sources).toEqual([{ id: "thread", title: "Spring launch planning", kind: "chat" }]);
  expect(JSON.stringify(fixture.state.get("archives.wikiTopics"))).not.toContain("I’ll use Skylark");
  fixture.chats.delete("thread");
  expect(await compiledWikiContext("Skylark release")).toEqual({ prompt: "", sources: [] });
});

it("updates existing pages from a correction and respects source exclusion", async () => {
  await useBackgroundAi.getState().setConsent("wiki", true);
  fixture.chats.set("first", "Old release plan");
  fixture.chats.set("second", "Release correction");
  await recordWikiChat({ threadId: "first", turnId: "a1", user: "The Skylark release is Monday.", assistant: "Monday confirmed." });
  fixture.analyze.mockResolvedValueOnce(result(topic("Skylark release", "Skylark releases on Monday.")));
  await buildWikiBatch();
  await recordWikiChat({ threadId: "second", turnId: "a2", user: "Correction, Skylark moves from Monday to Friday.", assistant: "Friday replaces Monday." });
  fixture.analyze.mockResolvedValueOnce(result(topic("Skylark release", "Skylark releases on Friday.", ["s1"], ["f1"])));
  await buildWikiBatch();
  expect((await listWikiTopics())[0]).toMatchObject({ passages: ["Skylark releases on Friday."], sources: [{ id: "second" }] });
  await setWikiSourceExcluded({ kind: "chat", id: "second", title: "Release correction" }, true);
  expect(await listWikiTopics()).toEqual([]);
  await recordWikiChat({ threadId: "second", turnId: "a3", user: "Skylark is now releasing on Wednesday.", assistant: "Wednesday confirmed." });
  await buildWikiBatch();
  expect(fixture.analyze).toHaveBeenCalledTimes(2);
});

it("recalls new user facts locally without calling the provider or scanning existing notes", async () => {
  useBackgroundAi.setState({ loaded: false });
  note("old", "Old project", "The old project deadline is Monday.");
  fixture.chats.set("thread", "Skylark");
  const turn = { threadId: "thread", turnId: "a1", user: "The Skylark release is Monday.", assistant: "Wednesday may work too." };
  await recordWikiChat(turn);
  await recordWikiChat({ ...turn, turnId: "a2", user: "Correction, the Skylark release is Friday." });
  expect(await listWikiTopics()).toMatchObject([{ passages: ["the Skylark release is Friday."], sources: [{ id: "thread" }] }]);
  expect((await compiledWikiContext("When is the Skylark release?")).prompt).toContain("Friday");
  expect(fixture.analyze).not.toHaveBeenCalled();
  expect(fixture.readText).not.toHaveBeenCalled();
  await useBackgroundAi.getState().setConsent("wikiCapture", false);
  await recordWikiChat({ ...turn, turnId: "a3", user: "The Skylark release is Tuesday." });
  expect((await compiledWikiContext("When is the Skylark release?")).prompt).not.toContain("Tuesday");
  await setWikiSourceExcluded({ id: "thread", kind: "chat", title: "Skylark" }, true);
  expect(await listWikiTopics()).toEqual([]);
});

it("suppresses stale facts immediately, reuses unchanged text, and never publishes a superseded revision", async () => {
  await useBackgroundAi.getState().setConsent("wiki", true);
  note("n1", "Observatory", "The observatory theme uses ivory.");
  fixture.analyze.mockResolvedValueOnce(result(topic("Observatory theme", "The theme uses ivory.")));
  await buildWikiBatch();
  fixture.notes.get("n1")!.updated_at += 1;
  expect(await listWikiTopics()).toEqual([]);
  await buildWikiBatch();
  expect(fixture.analyze).toHaveBeenCalledTimes(1);
  expect(await listWikiTopics()).toHaveLength(1);

  fixture.notes.get("n1")!.plaintext = "The observatory theme uses teal.";
  fixture.notes.get("n1")!.updated_at += 1;
  fixture.analyze.mockImplementationOnce(async () => {
    fixture.notes.get("n1")!.plaintext = "The observatory theme uses coral.";
    fixture.notes.get("n1")!.updated_at += 1;
    return result(topic("Observatory theme", "The theme uses teal."));
  });
  await buildWikiBatch();
  expect(await listWikiTopics()).toEqual([]);
  fixture.analyze.mockResolvedValueOnce(result(topic("Observatory theme", "The theme uses coral.")));
  await buildWikiBatch();
  expect((await listWikiTopics())[0]?.passages).toEqual(["The theme uses coral."]);
});

it("updates on source changes after a brief delay and cancels the pending update when paused", async () => {
  vi.useFakeTimers();
  useProvidersStore.setState({ loaded: true });
  const dispose = startWikiRuntime();
  try {
    await useBackgroundAi.getState().setConsent("wiki", true);
    await vi.advanceTimersByTimeAsync(1);
    note("n1", "Test", "An update that can be analyzed.");
    wikiSourcesChanged();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(fixture.analyze).not.toHaveBeenCalled();
    await useBackgroundAi.getState().setConsent("wiki", false);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fixture.analyze).not.toHaveBeenCalled();
    await useBackgroundAi.getState().setConsent("wiki", true);
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(fixture.analyze).toHaveBeenCalledOnce());
  } finally {
    dispose();
    useProvidersStore.setState({ loaded: false });
  }
});
