import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";
import { ulid } from "ulid";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beginUiRun } from "@/features/agents/uiActionRuns";
import { fxTaskScope, listFocusedTasks } from "./focusedTasks";

const sqlite: typeof import("node:sqlite") = createRequire(import.meta.url)("node:sqlite");
const getDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/db")>(), getDb }));

describe("focused app activity", () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = new sqlite.DatabaseSync(":memory:");
    for (const migration of [
      "0001_init", "0002_chats_extend", "0012_chat_origin", "0040_agent_run_checkpoints", "0042_agent_resume_state",
      "0044_fx_agent_resume", "0046_codex_recovery", "0047_cli_recovery", "0051_fx_cli_recovery",
    ]) {
      db.exec(readFileSync(`src-tauri/migrations/${migration}.sql`, "utf8"));
    }
    getDb.mockResolvedValue({ select: async (sql: string) => db.prepare(sql).all() });
  });

  afterEach(() => db.close());

  function chat(id: string, origin: string, turns: unknown, updatedAt = 100) {
    db.prepare("INSERT INTO chats (id, origin, title, messages_json, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?)")
      .run(id, origin, `Title for ${id}`, JSON.stringify(turns), updatedAt);
  }

  function receipt(chatId: string, turnId: string, state: string, inflight: string | null = null, resume: string | null = null, cli: string | null = null) {
    db.prepare(`INSERT INTO orion_agent_run_checkpoints (chat_id, turn_id, state, tool_in_flight, resume_json, cli_resume_json)
      VALUES (?, ?, ?, ?, ?, ?)`).run(chatId, turnId, state, inflight, resume, cli);
  }

  it("presents a terminal partial receipt without offering to replay it", async () => {
    chat("code", "orion", [{ id: "code-turn", role: "user" }]);
    receipt("code", "code-turn", "completed", null, '{"partial":true}');
    expect((await listFocusedTasks())[0]).toMatchObject({ state: "partial", id: "code-turn" });
  });

  it("tracks the latest original prompt and distinguishes resumable, live, uncertain, and finished work", async () => {
    chat("code", "orion", ["invalid row", { id: "code-turn", role: "user" }, { id: "steered", role: "user", steering: true }]);
    receipt("code", "code-turn", "running", null, null, '{"connector":"codex_cli"}');
    chat("notes", "archives", [{ id: "notes-turn", role: "user" }]);
    receipt("notes", "notes-turn", "running", "create note", "{}");
    chat("design", "xdesign", [{ id: "design-turn", role: "user" }]);
    receipt("design", "design-turn", "completed");
    chat("stale", "archives", [{ id: "old", role: "user" }, { id: "new", role: "user" }]);
    receipt("stale", "old", "completed");
    chat("saved", "archives", [{ id: "uncheckpointed", role: "user" }, { id: "reply", role: "assistant", content: "Report" }]);
    chat("rosie", "rosie", [{ id: "rosie-turn", role: "user" }]);
    receipt("rosie", "rosie-turn", "completed");

    expect(await listFocusedTasks()).toEqual(expect.arrayContaining([
      expect.objectContaining({ app: "Orion", id: "code-turn", state: "resumable" }),
      expect.objectContaining({ app: "Archives", chatId: "notes", state: "conflict" }),
      expect.objectContaining({ app: "Design Partner", chatId: "design", target: "Title for design", state: "done" }),
      expect.objectContaining({ app: "Archives", id: "uncheckpointed", state: "saved", savedConversation: true }),
    ]));
    expect((await listFocusedTasks()).map(task => task.chatId).sort()).toEqual(["code", "design", "notes", "saved"]);
    const end = beginUiRun("notes");
    try { expect((await listFocusedTasks()).find(task => task.chatId === "notes")?.state).toBe("running"); }
    finally { end(); }
  });

  it("keeps standalone and Infinity FX conversations separate and ignores stale receipts", async () => {
    const prompt = { kind: "user", text: "Make the light trail follow the cursor" };
    const scene = "xdesign.fxThread.project.scene", board = "xdesign.fxThread.project.board.scene-b";
    const newer = "xdesign.fxThread.project.board.scene-c", malformed = "xdesign.fxThread.project.board.invalid.key";
    const turnId = ulid(500);
    for (const [key, value, state] of [
      [scene, { version: 1, items: [prompt], inProgress: false }, "completed"],
      [board, { version: 1, items: [12, prompt], inProgress: true, runId: turnId, toolInFlight: "change layers" }, "running"],
      [newer, { version: 1, items: [prompt], inProgress: true, runId: ulid(600) }, "completed"],
      [malformed, { version: 1, items: [prompt], inProgress: false }, "completed"],
    ] as const) {
      db.prepare("INSERT INTO app_state (key, value) VALUES (?, ?)").run(key, JSON.stringify(value));
      db.prepare("INSERT INTO fx_agent_run_checkpoints (chat_id, turn_id, state, resume_json) VALUES (?, ?, ?, '{}')")
        .run(key, turnId, state);
    }
    expect(fxTaskScope(scene)).toEqual({ projectId: "project", boardId: undefined });
    expect(fxTaskScope(board)).toEqual({ projectId: "project", boardId: "scene-b" });
    const tasks = await listFocusedTasks();
    expect(tasks.map(task => task.chatId).sort()).toEqual([board, scene]);
    expect(tasks.find(task => task.chatId === scene)).toMatchObject({ state: "done", updatedAt: 500, target: prompt.text });
    expect(tasks.find(task => task.chatId === board)).toMatchObject({ state: "conflict", updatedAt: 500 });
  });

  it("advertises exact Design Partner recovery only for a bound canvas conversation", async () => {
    const codex = '{"connector":"codex_cli"}';
    chat("canvas", "xdesign", [{ id: "canvas-turn", role: "user", recoveryCanvas: "project:page" }]);
    receipt("canvas", "canvas-turn", "running", null, null, codex);
    chat("generation", "xdesign", [{ id: "image-turn", role: "user", recoveryCanvas: "project:page", recoveryGeneration: "image" }]);
    receipt("generation", "image-turn", "running", null, null, codex);
    chat("unbound", "xdesign", [{ id: "chat-turn", role: "user" }]);
    receipt("unbound", "chat-turn", "running", null, null, codex);
    chat("legacy", "archives", [{ id: "archives-turn", role: "user" }]);
    receipt("legacy", "archives-turn", "running", null, null, '{"session":"legacy"}');

    expect(Object.fromEntries((await listFocusedTasks()).map(task => [task.chatId, task.state]))).toEqual({
      canvas: "resumable", generation: "conflict", unbound: "conflict", legacy: "resumable",
    });
  });

  it("offers the saved Codex FX run only while its scene receipt is safe and current", async () => {
    const turnId = ulid(800);
    const scene = "xdesign.fxThread.project.board.first";
    const save = db.prepare("INSERT INTO app_state (key, value) VALUES (?, ?)");
    save.run(scene, JSON.stringify({ version: 1, items: [{ kind: "user", id: turnId, text: "Refine the trail" }, { kind: "tool", text: "Trail saved" }], inProgress: true, runId: turnId }));
    db.prepare("INSERT INTO fx_agent_run_checkpoints (chat_id, turn_id, state, cli_resume_json, tools_finished) VALUES (?, ?, 'running', ?, 1)")
      .run(scene, turnId, '{"connector":"codex_cli"}');

    expect(await listFocusedTasks()).toEqual([expect.objectContaining({ chatId: scene, state: "resumable" })]);
    db.prepare("UPDATE fx_agent_run_checkpoints SET tools_finished = 0 WHERE chat_id = ?").run(scene);
    expect(await listFocusedTasks()).toEqual([expect.objectContaining({ chatId: scene, state: "conflict" })]);
    db.prepare("UPDATE fx_agent_run_checkpoints SET tools_finished = 1 WHERE chat_id = ?").run(scene);
    db.prepare("UPDATE fx_agent_run_checkpoints SET tool_in_flight = 'edit scene' WHERE chat_id = ?").run(scene);
    expect(await listFocusedTasks()).toEqual([expect.objectContaining({ chatId: scene, state: "conflict" })]);
  });
});
