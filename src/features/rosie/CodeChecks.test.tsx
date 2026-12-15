// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sha256 } from "@/features/repoAnalysis/sourceText";
import { useTabsStore } from "@/store/tabsStore";
import type { CodeTask } from "./codeTask";
import type { ScheduledResearch } from "./scheduledResearch";
import { listRecentTasks } from "./taskPresentation";
import { TaskHeader, ScheduledResearchCard, RecentTaskStatus } from "./Rosie";

const m = vi.hoisted(() => ({ outputs: vi.fn(), schedules: vi.fn(), chats: vi.fn() }));
vi.mock("./codeTask", () => ({ checkCodeOutputs: m.outputs }));
vi.mock("./focusedTasks", () => ({ listFocusedTasks: async () => [], taskTime: () => 1 }));
vi.mock("./scheduledResearch", () => ({ listScheduledResearch: m.schedules, scheduledApp: { orion: "Orion" } }));
vi.mock("@/lib/db", async original => ({ ...await original<typeof import("@/lib/db")>(), listAllChats: m.chats }));
vi.mock("./rosieStore", () => ({ useRosie: (select: (s: object) => unknown) => select({ running: false }) }));

const ok = { script: "build", passed: true, exitCode: 0 };
let host: HTMLDivElement, root: Root;
let task: CodeTask, schedule: ScheduledResearch;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("crypto", webcrypto);
  vi.resetAllMocks();
  useTabsStore.setState({fileBuffers:{}});
  host = document.createElement("div");
  host.style.width = "220px";
  document.body.append(host);
  root = createRoot(host);
  task = {
    id: "code", state: "done", model:"fixture", request: {project: "Sample", brief:"edit"},
    target:{projectId:"p", projectName:"Sample", rootPath:"/work"}, files:["test.ts"],
    fileVersions:{"test.ts":await sha256("fixture")}, checks:[ok,{script:"test",passed:false,exitCode:1}],
  };
  schedule = {id:"scheduled", kind:"orion", question:"edit", due_at:0, state:"done", answer:"All fine!",
    attachment_json:null, payload_json:JSON.stringify({kind:"orion",task:{...task,id:"scheduled",checks:[ok]}})};
  m.schedules.mockResolvedValue([schedule]);
  m.outputs.mockResolvedValue([{path:"test.ts",state:"current"}]);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("renders independent run and saved check labels in both cards, then in Recent after reloading saved messages", async () => {
  const message = {id:"code",role:"assistant" as const,content:"Everything passed.",codeTask:task};
  await act(async () => root.render(<><TaskHeader message={message} /><ScheduledResearchCard task={schedule} /></>));
  expect(host.textContent?.match(/Completed/g)).toHaveLength(2);
  const details = () => [...host.querySelectorAll('.ot-rosie-checks[role="status"]')].map(row => row.textContent);
  const expected = ["1 of 2 checks failed · test exited 1 · Saved revision", "1 check passed · Saved revision"];
  expect(details()).toEqual(expected);
  await act(async () => root.render(null));
  m.outputs.mockClear();
  m.chats.mockResolvedValue([{id:"previous", title:"test", updated_at:1, messages_json:JSON.stringify([
    message, {id:"scheduled",role:"assistant",scheduledResearch:true,content:""}])}]);
  const recent = await listRecentTasks("another", []);
  await act(async () => root.render(<>{recent.map(row => <RecentTaskStatus key={row.id} task={row} />)}</>));
  expect(details()).toEqual(expected);
  expect(m.outputs).not.toHaveBeenCalled();
  await act(async () => { useTabsStore.getState().markLoaded("/work/test.ts","fixture"); useTabsStore.getState().updateBuffer("/work/test.ts","draft"); });
  expect(details()).toEqual(["Needs review","Needs review"]);
});

it.each(["changed","missing","unsaved"])("propagates %s output from the open result to Recent", async state => {
  task = {...task, id:state,checks:[ok]};
  const message = {id:task.id,role:"assistant" as const,content:"",codeTask:task};
  m.outputs.mockResolvedValue([{path:"test.ts",state}]);
  m.chats.mockResolvedValue([]);
  const [recent] = await listRecentTasks("chat", [message]);
  await act(async () => {
    root.render(<><TaskHeader message={message} /><RecentTaskStatus task={recent!} /></>);
  });
  // The file check and the revision digest finish independently. Flush React
  // between polls so both the open task and Recent observe the completed review.
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(host.textContent?.match(/Needs review/g)).toHaveLength(2);
  });
  expect(m.outputs).toHaveBeenCalledOnce();
  expect(host.textContent).not.toContain("passed");
});

it("keeps broken legacy evidence unavailable without hiding the answer or changing an unrelated task", async () => {
  await act(async () => root.render(<>
    <ScheduledResearchCard task={{...schedule,payload_json:"{"}} />
    <TaskHeader message={{id:"a",role:"assistant",content:"",archivesTask:{id:"a",state:"done",question:"read"}}} />
  </>));
  expect(host.textContent).toContain("All fine!");
  expect(host.textContent).toContain("Checks unavailable");
  expect(host.querySelectorAll(".ot-rosie-checks")).toHaveLength(1);
});

it("retains a mismatched revision after the user checks the files again", async () => {
  schedule = { ...schedule, payload_json: JSON.stringify({
    kind: "orion", task: { ...task, id: schedule.id, checks: [ok], checkedRevision: "f".repeat(64) },
  }) };
  await act(async () => root.render(<ScheduledResearchCard task={schedule} />));
  const verify = [...host.querySelectorAll("button")].find(button => button.textContent === "Check Orion files")!;
  await act(async () => { verify.click(); });
  await vi.waitFor(() => expect(host.textContent).toContain("another saved revision"));
  expect(host.querySelector(".ot-rosie-checks")?.textContent).toBe("Needs review");
  expect(host.textContent).not.toContain("1 check passed");
});

it.each([{ archives: { question: "q", sources: [null] } }, { targetChoices: [{ project: {} }] }])(
  "keeps malformed scheduled actions out of the UI", async malformed => {
    schedule = { ...schedule, payload_json: JSON.stringify({
      kind: "orion", task: { ...task, id: schedule.id, checks: [ok], ...malformed },
    }) };
    await act(async () => root.render(<ScheduledResearchCard task={schedule} />));
    expect(host.textContent).toContain("Checks unavailable");
    expect(host.textContent).toContain(schedule.answer);
  },
);
