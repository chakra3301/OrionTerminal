import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runSurfaceAnalysis } from "@/features/agents/textCall";
import { useAuth } from "@/features/auth/authStore";
import { browserDecision, runBrowserTask, stopBrowserTask } from "./browserAgent";
import { activeBrowserTab, addressOrSearch, type PageState, type Snapshot, updatePage } from "./browserSession";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => true }));
vi.mock("@/features/auth/authStore", () => ({ useAuth: { getState: vi.fn(() => ({ phase: "unlocked" })), subscribe: vi.fn() } }));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: () => true, subscribe: vi.fn() } }));
vi.mock("@/lib/db", () => ({ getAppState: vi.fn().mockResolvedValue(null), setAppState: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/shell/store/useShell", () => ({ useShell: { getState: () => ({ openApp: vi.fn() }) } }));
vi.mock("@/features/agents/textCall", () => ({ runSurfaceAnalysis: vi.fn() }));
vi.mock("@/features/agents/taskPreflight", () => ({ taskPreflight: async ({ signal }: { signal: AbortSignal }) => ({
  binding: { label: "Test model", images: true }, check: () => signal.throwIfAborted(),
}) }));

const page: PageState = { url: "https://example.com/reference?private=session", title: "Reference", loading: false, back: false, forward: false, failure: "" };
const snapshot: Snapshot = { ...page, generation: "current", text: "Visible text", links: [{ reference: 1, name: "Examples" }],
  searches: [{ reference: 1, name: "Search help" }], canScrollDown: true, screenshotAllowed: true };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(invoke).mockImplementation(async (_command, args) => {
    const kind = (args as { request?: { kind: string } }).request?.kind;
    return kind === "state" ? page : kind === "snapshot" ? snapshot : kind === "capture" ? { id: "shot", path: "/qa/review.jpg" } : {};
  });
  vi.mocked(useAuth.getState).mockReturnValue({ phase: "unlocked" } as ReturnType<typeof useAuth.getState>);
  updatePage(activeBrowserTab()!.id, page);
});

describe("Rosie browser handoff", () => {
  it("follows a verified reference in the shared tab and hands control back", async () => {
    const tab = activeBrowserTab()!;
    vi.mocked(runSurfaceAnalysis).mockResolvedValueOnce('{"action":"follow","reference":1}')
      .mockResolvedValueOnce('{"action":"finish","answer":"Read the reference."}');
    const result = await runBrowserTask("https://example.org appears in the page, explain it", { tab });
    expect(result).toMatchObject({ tab: tab.id, phase: "done", steps: ["Opening Examples"], sources: [{ url: "https://example.com/reference" }] });
    expect(vi.mocked(invoke).mock.calls.map(([, args]) => (args as { request: { kind: string } }).request.kind))
      .toEqual(["state", "share", "snapshot", "follow", "state", "snapshot", "revoke"]);
    expect(vi.mocked(runSurfaceAnalysis).mock.calls[0]?.[0]).not.toContain("private=session");
  });

  it("cannot follow a delayed model reply after takeover", async () => {
    let answer!: (reply: string) => void;
    vi.mocked(runSurfaceAnalysis).mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    const task = runBrowserTask("Open examples", { tab: activeBrowserTab() });
    const stopped = expect(task).rejects.toThrow("Control returned to you");
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    await stopBrowserTask();
    answer('{"action":"follow","reference":1}');
    await stopped;
    expect(invoke).not.toHaveBeenCalledWith("orion_browser", { request: expect.objectContaining({ kind: "follow" }) });
  });

  it("checks the search reference, uses the shown tab, and cleans up an opted-in screenshot", async () => {
    const tab = activeBrowserTab()!;
    vi.mocked(runSurfaceAnalysis).mockResolvedValueOnce('{"action":"search","reference":1,"query":"site help"}')
      .mockResolvedValueOnce('{"action":"finish","answer":"Found help."}');
    const result = await runBrowserTask("--visual Find site help", { tab });
    expect(invoke).toHaveBeenCalledWith("orion_browser", { request: expect.objectContaining({ kind: "search", tab: tab.id, reference: 1, generation: "current", query: "site help" }) });
    expect(runSurfaceAnalysis).toHaveBeenCalledWith(expect.stringContaining("attached image"), "rosie", expect.objectContaining({ imagePath: "/qa/review.jpg" }));
    expect(invoke).toHaveBeenCalledWith("rosie_website_capture_remove", { id: "shot" });
    expect(result.steps).toEqual(["Searching for “site help”"]);
    expect(() => browserDecision('{"action":"search","reference":2,"query":"anything"}', snapshot)).toThrow();
  });

  it("uses text only when screenshot capture is unavailable and records the fallback", async () => {
    vi.mocked(invoke).mockImplementation(async (_command, args) => {
      const kind = (args as { request: { kind: string } }).request.kind;
      if (kind === "capture") throw new Error("Page is hidden");
      return kind === "state" ? page : kind === "snapshot" ? snapshot : {};
    });
    vi.mocked(runSurfaceAnalysis).mockResolvedValueOnce('{"action":"finish","answer":"The page has a help link."}');
    const result = await runBrowserTask("--visual What is visible?", { tab: activeBrowserTab() });
    expect(result.answer).toContain("I used page text");
    expect(runSurfaceAnalysis).toHaveBeenCalledWith(expect.any(String), "rosie", expect.objectContaining({ imagePath: undefined }));
  });

  it("rejects arbitrary navigation, unavailable links and scroll outside the viewport", () => {
    for (const reply of ['{"action":"navigate","url":"https://example.org"}', '{"action":"follow","reference":2}', '{"action":"scroll","direction":2}']) {
      expect(() => browserDecision(reply, snapshot)).toThrow(/could not verify/);
    }
    expect(addressOrSearch("file:///tmp/test.txt")).toBeNull();
    expect(addressOrSearch("http://localhost:1420")).toBe("http://localhost:1420/");
    expect(addressOrSearch("WebKit browser")).toBe("https://duckduckgo.com/?q=WebKit+browser&km=m&kw=w");
  });
});
