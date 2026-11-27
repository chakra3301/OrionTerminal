import { beforeEach, describe, expect, it, vi } from "vitest";
import { archivesIntent } from "./archivesIntent";
import { parseArchivesAnswer, rankArchiveMatches, readArchivesAttachment, runArchivesResearch } from "./archivesResearch";

const mocks = vi.hoisted(() => ({
  getNoteById: vi.fn(), getAssetById: vi.fn(), getMoodBoardSource: vi.fn(),
  searchArchive: vi.fn(), searchAssetNames: vi.fn(), searchMoodBoards: vi.fn(),
  runSurfaceAnalysis: vi.fn(), enabled: vi.fn(),
}));
vi.mock("@/lib/db", () => mocks);
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: mocks.enabled } }));
vi.mock("@/store/appConfigStore", () => ({ appFirstTurnPreamble: () => "Archives preference: be concise." }));
vi.mock("@/features/agents/textCall", () => ({ runSurfaceAnalysis: mocks.runSurfaceAnalysis }));

const note = { id: "n", title: "Observatory brief", kind: "note", plaintext: "Doors open at 18:45." };
const media = { id: "m", title: "Observatory photo", kind: "image", original_name: "observatory.png", file_path: "/private/observatory.png", metadata_json: '{"description":"A moonlit dome."}' };
const board = { id: "b", title: "Observatory mood", members: [{ title: "Observatory photo", kind: "image" }] };
const signal = () => new AbortController().signal;
const research = () => runArchivesResearch("Find the Observatory sources", signal(), vi.fn());

beforeEach(() => {
  vi.resetAllMocks();
  mocks.enabled.mockReturnValue(true);
  mocks.getNoteById.mockResolvedValue(note);
  mocks.getAssetById.mockResolvedValue(media);
  mocks.getMoodBoardSource.mockResolvedValue(board);
  mocks.searchArchive.mockImplementation(async (_query, _limit, type) => type === "note" ? [
    { entityType: "note", entityId: note.id, title: note.title },
  ] : []);
  mocks.searchAssetNames.mockResolvedValue([media]);
  mocks.searchMoodBoards.mockResolvedValue([board]);
  mocks.runSurfaceAnalysis.mockResolvedValue(JSON.stringify({ findings: [
    { text: "Doors open at 18:45.", sources: [1] },
    { text: "The board includes a moonlit dome photo.", sources: [2, 3] },
  ] }));
});

describe("Archives routing and citations", () => {
  it("accepts explicit and natural research language while leaving website work alone", () => {
    expect(archivesIntent("/archives Observatory")).toBe("Observatory");
    expect(archivesIntent("Could you search Archives for Observatory?")).toBe("Observatory?");
    expect(archivesIntent("Build a website from Archives sources")).toBeNull();
    expect(archivesIntent("/archives")).toBe("");
  });

  it("ranks a named source above general matches, and deduplicates each record", () => {
    const matches = rankArchiveMatches([
      { id: "other", title: "Observatory wrap-up", kind: "note", relevance: 8 },
      { id: "n", title: "Observatory brief", kind: "note", relevance: 1 },
      { id: "n", title: "Observatory brief", kind: "note", relevance: 8 },
      { id: "n", title: "Observatory board", kind: "board", relevance: 2 },
    ], 'Find "Observatory brief"', ["observatory", "brief"]);
    expect(matches.map(({ id, kind, relevance }) => [id, kind, relevance])).toEqual([
      ["n", "note", 8], ["other", "note", 8], ["n", "board", 2],
    ]);
  });

  it("accepts a final fenced response and rejects invented or missing citations", () => {
    const allowed = new Set([1, 3]);
    const raw = ['Searching', '~~~json', '{"findings":[{"text":"Fact","sources":[3,1,3]}]}', '~~~'].join("\n").replaceAll("~~~", "```");
    expect(parseArchivesAnswer(raw, allowed)).toEqual([{ text: "Fact", sources: [1, 3] }]);
    expect(() => parseArchivesAnswer('{"findings":[{"text":"Fact","sources":[2]}]}', allowed)).toThrow("valid source");
    expect(() => parseArchivesAnswer('{"findings":[{"text":"Fact","sources":[]}]}', allowed)).toThrow("valid source");
  });
});

describe("Archives evidence handoff", () => {
  it("uses the Archives model with related notes, media and boards and shares cited sources by exact ID", async () => {
    const result = await research();
    expect(result.answer).toContain("18:45. [1]");
    expect(result.attachment?.sources.map(({ citation, id }) => [citation, id])).toEqual([[1, "n"], [2, "m"], [3, "b"]]);
    const [prompt, surface] = mocks.runSurfaceAnalysis.mock.calls[0]!;
    expect(surface).toBe("archives");
    expect(prompt).toContain("Archives preference");
    expect(prompt).not.toContain(media.file_path);
    const evidence = await readArchivesAttachment(result.attachment!, signal());
    expect(evidence.map(source => source.imageAsset)).toEqual([undefined, "m", undefined]);
    expect(evidence[2]?.excerpt).toContain("Observatory photo (image)");
  });

  it("refuses changed and deleted sources before sharing them", async () => {
    const { attachment } = await research();
    mocks.getNoteById.mockResolvedValue({ ...note, plaintext: "Updated doors time." });
    await expect(readArchivesAttachment(attachment!, signal())).rejects.toThrow("changed or was deleted");
    mocks.getNoteById.mockResolvedValue(null);
    await expect(readArchivesAttachment(attachment!, signal())).rejects.toThrow("Observatory brief");
  });

  it("does not call a model for empty, disabled, or credential-only data", async () => {
    mocks.searchAssetNames.mockResolvedValue([]);
    mocks.searchMoodBoards.mockResolvedValue([]);
    mocks.getNoteById.mockResolvedValue({ ...note, plaintext: "-----BEGIN PRIVATE KEY-----" });
    await expect(research()).resolves.toMatchObject({ answer: expect.stringContaining("possible credentials") });
    mocks.searchArchive.mockResolvedValue([]);
    await expect(research()).resolves.toMatchObject({ answer: expect.stringContaining("no matching") });
    mocks.enabled.mockReturnValue(false);
    await expect(research()).rejects.toThrow("Enable Archives");
    expect(mocks.runSurfaceAnalysis).not.toHaveBeenCalled();
  });
});
