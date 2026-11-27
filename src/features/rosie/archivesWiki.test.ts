import { beforeEach, expect, it, vi } from "vitest";
import type { WikiNoteRevision, WikiNoteSnapshot } from "@/lib/db";

const fixture = vi.hoisted(() => ({
  index: null as unknown,
  notes: new Map<string, Omit<WikiNoteSnapshot, "changed">>(),
  writes: 0,
  enabled: true,
  failRead: false,
}));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: () => fixture.enabled } }));
vi.mock("@/lib/db", () => ({
  getAppState: async () => structuredClone(fixture.index),
  setAppState: async (_key: string, index: unknown) => { fixture.index = structuredClone(index); fixture.writes++; },
  readWikiNotes: async (sources: { id: string; revision?: WikiNoteRevision }[]) => {
    if (fixture.failRead) throw new Error("SQLite unavailable");
    return sources.flatMap<WikiNoteSnapshot>(({ id, revision }) => {
      const note = fixture.notes.get(id);
      if (!note) return [];
      if (revision?.updated_at === note.updated_at && revision.title === note.title &&
        revision.created_at === note.created_at) return [{ ...note, plaintext: null, blocks_json: null, changed: 0 }];
      return [{ ...note, changed: 1 }];
    });
  },
}));

import { addWikiNote, listWikiPages, removeWikiNote, wikiContext } from "./archivesWiki";
import { rosieConversationContext } from "./recentContext";

const note = (id: string, title: string, plaintext: string, blocks_json: string | null = null) =>
  fixture.notes.set(id, { id, title, plaintext, blocks_json, created_at: 1, updated_at: 1 });

beforeEach(() => {
  fixture.index = null;
  fixture.notes.clear();
  fixture.writes = 0;
  fixture.enabled = true;
  fixture.failRead = false;
});

it("compiles explicitly selected sources and reuses their saved digests and links", async () => {
  note("a", "Observatory Design", "Motion uses static ivory fades.\nPersonal scratch line.", JSON.stringify([
    { content: [{ type: "link", href: "orion://note/b" }] },
  ]));
  note("b", "Observatory Budget", "The cost is 500 dollars.");
  await addWikiNote("a");
  expect((await listWikiPages())[0]).toMatchObject({ id: "a", links: ["b"] });
  const match = await wikiContext("What motion did we choose for Observatory?");
  expect(match.sources).toEqual([{ id: "a", title: "Observatory Design" }]);
  expect(match.prompt).toContain("static ivory fades");
  expect(match.prompt).not.toContain("Personal scratch line");
  expect(match.prompt).not.toContain("500 dollars");
  expect((await wikiContext("What about its motion?", "What did we choose for Observatory?")).sources).toEqual(match.sources);
  expect(await wikiContext("Fix the login migration")).toEqual({ prompt: "", sources: [] });
  expect(fixture.writes).toBe(1);
});

it("keeps updated facts and titles current, prunes deleted notes, and honors removal", async () => {
  note("a", "Observatory", "Motion is ivory.");
  note("b", "Seafoam", "A cyan headlight.");
  await Promise.all([addWikiNote("a"), addWikiNote("b")]);
  fixture.notes.set("a", { ...fixture.notes.get("a")!, updated_at: 2, title: "Atlas", plaintext: "Motion is mint." });
  expect(await wikiContext("Observatory")).toEqual({ prompt: "", sources: [] });
  expect(await wikiContext("Atlas")).toMatchObject({ sources: [{ title: "Atlas" }], prompt: expect.stringContaining("mint") });
  expect(await removeWikiNote("a")).toBeUndefined();
  expect(fixture.notes.has("a")).toBe(true);
  expect(await wikiContext("Atlas")).toEqual({ prompt: "", sources: [] });
  fixture.notes.delete("b");
  expect(await listWikiPages()).toHaveLength(0);
});

it("caps packets, withholds recognizable credentials and skips Wiki access when Archives is disabled", async () => {
  for (let index = 0; index < 7; index++) {
    note(String(index), `Observatory ${index}`, `Motion ${"界".repeat(220)}.\nThe motion token is ghp_${"x".repeat(30)}.`);
    await addWikiNote(String(index));
  }
  const match = await wikiContext("Observatory motion");
  expect(match.sources.length).toBeGreaterThan(0);
  expect(match.sources.length).toBeLessThanOrEqual(3);
  expect(new TextEncoder().encode(match.prompt).length).toBeLessThanOrEqual(2400);
  expect(match.prompt).not.toContain("ghp_");
  fixture.failRead = true;
  await expect(wikiContext("Observatory")).rejects.toThrow("SQLite unavailable");
  fixture.enabled = false;
  expect(await wikiContext("Observatory")).toEqual({ prompt: "", sources: [] });
});

it("keeps the current request intact and sends only complete recent exchanges within budget", () => {
  const feeds = Array.from({ length: 8 }, (_, turn) => [
    { role: "user" as const, content: `Question ${turn}` },
    { role: "assistant" as const, content: `Reply ${turn} ${"🪐".repeat(2200)}` },
  ]).flat();
  const request = "Current request ".repeat(1300);
  const { history: recent } = rosieConversationContext(feeds, request);
  expect(recent[0]?.role).toBe("user");
  expect(recent.at(-1)).toEqual({ role: "user", content: request });
  expect(recent.at(-2)?.content).toMatch(/^Reply 7 🪐.*…$/u);
  const past = recent.slice(0, -1).map(turn => turn.content).join("\n");
  expect(past).not.toContain("Reply 0");
  expect(past).not.toContain("�");
  expect(new TextEncoder().encode(past).length).toBeLessThan(12_000);
  expect(feeds).toHaveLength(16);
});

it("recalls an older exchange by topic without sending the intervening transcript", () => {
  const earlier = [
    { role: "user" as const, content: "Pick a color for Tern Observatory." },
    { role: "assistant" as const, content: "Use smoke silver for Tern Observatory." },
    ...Array.from({ length: 48 }, (_, turn) => [
      { role: "user" as const, content: `Unrelated calendar entry ${turn}` },
      { role: "assistant" as const, content: `Archived marker ${turn}` },
    ]).flat(),
  ];
  const { history, recall } = rosieConversationContext(earlier, "What did we pick for Tern Observatory?");
  expect(recall).toContain("Use smoke silver");
  expect(recall).not.toContain("Unrelated calendar entry");
  expect(history).toHaveLength(9);
  expect(history[0]?.content).toBe("Unrelated calendar entry 44");
  const followUp = rosieConversationContext([...earlier, { role: "user", content: "Tern Observatory" }], "Can you continue?");
  expect(followUp.recall).toContain("Use smoke silver");
});
