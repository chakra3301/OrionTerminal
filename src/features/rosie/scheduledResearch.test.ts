import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scheduledResearchIntent } from "./scheduledResearchIntent";
import { listScheduledResearch, retryScheduledResearch, scheduleResearch, startRosieResearchRuntime, stopScheduledResearch } from "./scheduledResearch";

const sqlite: typeof import("node:sqlite") = createRequire(import.meta.url)("node:sqlite");

const fixture = vi.hoisted(() => ({
  getDb: vi.fn(),
  modelFor: vi.fn(),
  research: vi.fn(),
  prepareWork: vi.fn(),
  runWork: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ getDb: fixture.getDb }));
vi.mock("@/lib/log", () => ({ log: { warn: vi.fn() } }));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: () => true } }));
vi.mock("@/store/providersStore", () => ({ useProvidersStore: { getState: () => ({ providers: ["local"] }) } }));
vi.mock("@/store/modelPrefsStore", () => ({ useModelPrefs: { getState: () => ({ modelFor: fixture.modelFor }) } }));
vi.mock("@/features/agents/modelSelection", () => ({ owningProvider: () => "local" }));
vi.mock("@/features/agents/resolveSend", () => ({ resolveSendFromStores: (model: string) => ({ model }) }));
vi.mock("@/features/agents/dispatchSend", () => ({ providerSessionIdentity: () => "local" }));
vi.mock("./archivesResearch", () => ({ runArchivesResearch: fixture.research }));
vi.mock("./scheduledTaskWork", () => ({ prepareScheduledWork: fixture.prepareWork, runScheduledWork: fixture.runWork }));

describe("scheduled Archives research", () => {
  let db: DatabaseSync;
  let cleanup: Array<() => void>;
  const initialTime = 1_750_000_000_000;
  const result = { answer: "The launch starts Monday. [1]", attachment: { question: "launch notes", sources: [
    { kind: "note", id: "source", title: "Launch", citation: 1, fingerprint: "fingerprint" },
  ] } };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", new EventTarget());
    vi.setSystemTime(initialTime);
    db = new sqlite.DatabaseSync(":memory:");
    db.exec(`CREATE TABLE chats (id TEXT PRIMARY KEY, origin TEXT);
      INSERT INTO chats VALUES ('rosie', 'rosie'), ('other', 'rosie'), ('code', 'orion');`);
    for (const migration of ["0043_rosie_scheduled_research", "0050_rosie_shared_schedule"]) {
      db.exec(readFileSync(resolve("src-tauri/migrations/" + migration + ".sql"), "utf8"));
    }
    const params = (values: SQLInputValue[]) => Object.fromEntries(values.map((value, i) => ["$" + (i + 1), value]));
    fixture.getDb.mockResolvedValue({
      execute: async (sql: string, values: SQLInputValue[] = []) => ({
        rowsAffected: Number(db.prepare(sql).run(params(values)).changes),
      }),
      select: async (sql: string, values: SQLInputValue[] = []) => db.prepare(sql).all(params(values)),
    });
    fixture.modelFor.mockReturnValue("model");
    fixture.research.mockReset().mockResolvedValue(result);
    fixture.prepareWork.mockReset();
    fixture.runWork.mockReset();
    cleanup = [];
  });
  afterEach(async () => {
    cleanup.forEach(stop => stop());
    await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    db.close();
  });
  const read = async () => (await listScheduledResearch("rosie"))[0]!;
  const start = (available = () => true) => {
    const stop = startRosieResearchRuntime(available);
    cleanup.push(stop);
    return stop;
  };

  it("recognizes an explicit delay and leaves unrelated requests alone", () => {
    expect(scheduledResearchIntent("In 15 minutes, search Archives for launch notes", initialTime))
      .toEqual({ question: "launch notes", dueAt: initialTime + 900_000 });
    expect(scheduledResearchIntent("/schedule 1h /archives launch notes", initialTime))
      .toEqual({ question: "launch notes", dueAt: initialTime + 3_600_000 });
    expect(scheduledResearchIntent("/schedule 0m /archives launch notes", initialTime)).toBe("invalid");
    expect(scheduledResearchIntent("In 15 minutes, think about dinner", initialTime)).toBeNull();
  });

  it("keeps an overdue task across worker restarts and saves one source-linked reply in its own chat", async () => {
    const stop = start();
    await scheduleResearch("first", "rosie", "launch notes", initialTime + 60_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await read()).state).toBe("scheduled");
    stop();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(fixture.research).not.toHaveBeenCalled();
    const stopLocked = start(() => false);
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.research).not.toHaveBeenCalled();
    stopLocked();
    start();
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.research).toHaveBeenCalledTimes(1);
    expect(await read()).toMatchObject({ state: "done", answer: result.answer, attachment_json: JSON.stringify(result.attachment) });
    expect(await listScheduledResearch("other")).toEqual([]);
  });

  it("retains an exhausted scheduled workflow as partial after restart without another launch", async () => {
    const { PartialRun } = await import("@/features/agents/workflowBudget");
    const code = { kind: "orion", task: { id: "code", target: { projectId: "project" } } };
    fixture.prepareWork.mockResolvedValueOnce(code);
    await scheduleResearch("code", "rosie", "Edit project", initialTime, { kind: "orion", request: { project: "Project", brief: "Edit project" } });
    fixture.runWork.mockImplementationOnce(async (_id, _chatId, _work, _signal, _check, save) => {
      await save({ ...code, task: { ...code.task, state: "partial" }, report: "Review saved files" });
      throw new PartialRun("Review saved files");
    });
    const stop = start();
    await vi.advanceTimersByTimeAsync(0);
    stop();
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(await read()).toMatchObject({ state: "partial", answer: "Review saved files" });
    expect(fixture.runWork).toHaveBeenCalledOnce();
  });

  it("runs independent apps concurrently but serializes edits to the same project", async () => {
    const code = { kind: "orion", task: { target: { projectId: "code-project" } } };
    const fx = { kind: "fx", task: { target: { projectId: "fx-project" } } };
    const website = { kind: "website", brief: "A landing page", bindings: [] };
    fixture.prepareWork.mockResolvedValueOnce(code).mockResolvedValueOnce(code).mockResolvedValueOnce(fx).mockResolvedValueOnce(website);
    await scheduleResearch("a-code", "rosie", "Edit project", initialTime, { kind: "orion", request: { project: "Project", brief: "Edit project" } });
    await scheduleResearch("b-code", "rosie", "Another edit", initialTime, { kind: "orion", request: { project: "Project", brief: "Another edit" } });
    await scheduleResearch("c-fx", "rosie", "Change glow", initialTime, { kind: "fx", request: { project: "Scene", brief: "Change glow" } });
    await scheduleResearch("d-website", "rosie", "A landing page", initialTime, { kind: "website", brief: "A landing page" });
    let release!: () => void;
    let releaseFx!: () => void;
    fixture.runWork.mockImplementation(async (id, chatId, work, _signal, check, save) => {
      expect(chatId).toBe("rosie");
      check();
      if (id === "a-code") await new Promise<void>(resolve => { release = resolve; });
      if (id === "c-fx") await new Promise<void>(resolve => { releaseFx = resolve; });
      await save({ ...work, checkpoint: id });
      return `${work.kind} output`;
    });
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.runWork.mock.calls.map(([id]) => id)).toEqual(["a-code", "c-fx"]);
    releaseFx();
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.runWork.mock.calls.map(([id]) => id)).toEqual(["a-code", "c-fx", "d-website"]);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.runWork.mock.calls.map(([id]) => id)).toEqual(["a-code", "c-fx", "d-website", "b-code"]);
    const tasks = await listScheduledResearch("rosie");
    expect(tasks).toHaveLength(4);
    for (const task of tasks) {
      expect(task).toMatchObject({ state: "done", answer: `${task.kind} output` });
      expect(JSON.parse(task.payload_json!)).toMatchObject({ checkpoint: task.id });
    }
  });

  it("does not use a newly selected model until the user runs the research again", async () => {
    await scheduleResearch("first", "rosie", "launch notes", initialTime);
    fixture.modelFor.mockReturnValue("new");
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.research).not.toHaveBeenCalled();
    const failed = await read();
    expect(failed).toMatchObject({ state: "failed", answer: expect.stringContaining("model changed") });
    await retryScheduledResearch(failed);
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.research).toHaveBeenCalledTimes(1);
    expect((await read()).state).toBe("done");
  });

  it("pauses running research and discards a late answer from the abandoned attempt", async () => {
    let resolveReport!: (value: typeof result) => void;
    fixture.research.mockImplementationOnce(() => new Promise(resolve => { resolveReport = resolve; }));
    await scheduleResearch("first", "rosie", "launch notes", initialTime);
    start();
    await vi.advanceTimersByTimeAsync(0);
    const running = await read();
    expect(running.state).toBe("running");
    await stopScheduledResearch(running);
    const signal: AbortSignal = fixture.research.mock.calls[0]![1];
    expect(signal.aborted).toBe(true);
    resolveReport(result);
    await vi.advanceTimersByTimeAsync(0);
    expect(await read()).toMatchObject({ state: "paused", attachment_json: null });
  });

  it("holds an expired claim for review and removes all tasks with a deleted chat", async () => {
    await expect(scheduleResearch("wrong-app", "code", "launch notes", initialTime)).rejects.toThrow();
    await scheduleResearch("first", "rosie", "launch notes", initialTime);
    db.exec("UPDATE rosie_scheduled_research SET state = 'running', attempt = 'old', lease_until = 0 WHERE id = 'first'");
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect((await read()).state).toBe("paused");
    expect(fixture.research).not.toHaveBeenCalled();
    db.exec("DELETE FROM chats WHERE id = 'rosie'");
    expect(await listScheduledResearch("rosie")).toEqual([]);
  });
});
