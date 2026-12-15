import { expect, it, vi } from "vitest";
import { beginUiRun, currentUiRun } from "@/features/agents/uiActionRuns";
import { checkDetail, scheduledCodeTask } from "./checkEvidence";
import { codeWorkVersion } from "./workVersion";
import { codeTaskForRun } from "./codeTaskRuns";
import { runScheduledWork, type ScheduledWork } from "./scheduledTaskWork";
import { taskPresentation, taskStatus } from "./taskPresentation";

const mocks = vi.hoisted(() => ({ run: vi.fn(), invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@/features/agents/agentTurn", () => ({ runAgentTurn: mocks.run }));
vi.mock("@/features/agents/taskPreflight", () => ({ taskPreflight: async () => ({check: () => {}}) }));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: () => true } }));
vi.mock("@/store/appConfigStore", () => ({ appFirstTurnPreamble: () => "", appAllowedTools: () => null }));
vi.mock("@/store/modelPrefsStore", () => ({}));
vi.mock("@/store/fileTreeRefreshStore", () => ({ useFileTreeRefresh: { getState: () => ({bump() {}}) } }));
vi.mock("@/store/tabsStore", () => ({ useTabsStore: { getState: () => ({fileBuffers:{}}) } }));
vi.mock("./archivesResearch", () => ({}));
vi.mock("./focusedTasks", () => ({}));
vi.mock("./scheduledResearch", () => ({}));
vi.mock("./empTask", () => ({}));
vi.mock("@/lib/ipc", () => ({}));
vi.mock("@/lib/db", () => ({}));

it.each(["passed", "failed", "absent", "mixed", "rerun", "invalidated", "corrected"])("compares task status with a %s check", async result => {
  let checked = 0;
  mocks.invoke.mockImplementation(async (command: string, args: {kind?:string; args?: { script?: string }}) => {
    if (command === "rosie_code_begin") return "/work";
    if (command === "rosie_code_end") return;
    if (args.kind === "code_write_file" || args.kind === "code_apply_edit") return {path: "test.ts", absolutePath:"/work/test.ts", revision: "a".repeat(64)};
    if (args.kind === "code_preview") return {status: 200};
    if (args.kind === "code_check") {
      const passed = args.args?.script === "build" || result === "passed" || result === "invalidated" || checked++ > 0;
      return {script:args.args?.script, passed, exitCode:passed ? 0 : 1, stdout: "private output"};
    }
    throw new Error("Unexpected native call");
  });
  mocks.run.mockImplementation(async ({chatId}: {chatId:string}) => {
    const end = beginUiRun(chatId);
    try {
      const tool = codeTaskForRun(currentUiRun(chatId))!;
      await tool("code_write_file",{path:"test.ts", content:"example"},()=>{});
      if (result !== "absent") await tool("code_check",{script:"test"},()=>{});
      if (result === "mixed") await tool("code_check",{script:"build"},()=>{});
      if (result === "invalidated" || result === "corrected") await tool("code_apply_edit",{path:"test.ts"},()=>{});
      if (result === "corrected" || result === "rerun") await tool("code_check",{script:"test"},()=>{});
      await tool("code_preview",{script:"dev"},()=>{});
      return "Everything passed!";
    } finally {end();}
  });
  const work: ScheduledWork = {kind:"orion",task:{
    id:"task",request:{project:"Sample",brief:"Update the file"},model:"test",state:"running",
    target:{projectId:"p",projectName:"Sample",rootPath:"/work"},files:[],checks:[],
  }};
  const saves: ScheduledWork[] = [];
  const answer = await runScheduledWork("task", "chat", work, new AbortController().signal,
    () => {}, async next => { saves.push(structuredClone(next)); }, () => {});
  const saved = saves.at(-1)!;
  if (saved.kind !== "orion") throw new Error("Missing code task");
  const entry = taskPresentation({id:"item",role:"assistant",codeTask:saved.task,content:answer})!;
  const expected = {
    passed: "1 check passed", failed: "1 check failed · test exited 1", absent: "No checks run",
    mixed: "1 of 2 checks failed · test exited 1", rerun: "1 check passed", invalidated: "Needs review", corrected: "1 check passed",
  }[result];
  expect(saved.task.state).toBe("done");
  expect(taskStatus[entry.state]).toBe("Completed");
  expect(checkDetail(saved.task)).toBe(expected);
  const reloaded = scheduledCodeTask({kind:"orion",id:"task",payload_json: JSON.stringify(saved)});
  expect(checkDetail(reloaded)).toBe(expected);
  expect(JSON.stringify(saves)).not.toContain("private output");
  if (saved.task.checks.length) expect(saved.task.checkedRevision).toBe((await codeWorkVersion(saved.task))?.revision);
  expect(saves.some(entry => entry.kind === "orion" && entry.task.pendingWrite === "test.ts")).toBe(true);
});

it("uses the newest script result and rejects contradictory or missing data", () => {
  const ok = { script: "build", passed: true, exitCode: 0 };
  expect(checkDetail({ checks: [{ ...ok, passed: false, exitCode: 1 }, ok, { ...ok, script: "test" }] })).toBe("2 checks passed");
  expect(checkDetail({ checks: [{ ...ok, exitCode: 1 }] })).toBe("Checks unavailable");
  expect(checkDetail({ checks: [ok], pendingWrite: "save.ts" })).toBe("Needs review");
  expect(checkDetail({ checks: [ok] }, true)).toBe("Needs review");
  for (const payload_json of [null, "{", "[]", '{"kind":"orion","task":{"id":"other","checks":[]}}']) {
    expect(checkDetail(scheduledCodeTask({id:"task",kind:"orion",payload_json}))).toBe("Checks unavailable");
  }
});
