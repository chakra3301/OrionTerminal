import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Send, StopCircle, X, RotateCw, Wrench, Check, AlertCircle, Brain, ChevronDown, ChevronRight, Volume2, VolumeX, Clock, NotebookPen, BookOpen, ListTodo, GitBranch } from "lucide-react";
import {
  useRosie,
  currentActivity,
  ensureRosieChatSaved,
  type RosieMessage,
  type ToolCall,
} from "@/features/rosie/rosieStore";
import { codeTaskIntent, CODE_TASK_EXAMPLE } from "./codeTaskIntent";
import { fxTaskIntent } from "./fxTaskIntent";
import { archivesIntent } from "./archivesIntent";
import { websiteBrief } from "./websiteIntent";
import { empTaskIntent } from "./empTaskIntent";
import { EMP_APP_ID, type EmpTask } from "./empTask";
import { navigateEmpThread } from "@/plugins/localServiceSession";
import { useShell } from "@/shell/store/useShell";
import { openWebsiteDesign, openWebsitePreview, saveWebsiteDecisions } from "./websiteActions";
import type { WebsiteArtifactStatus } from "./websiteArtifactStatus";
import { toast } from "@/store/toastStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { prettyToolName, formatToolResult } from "@/lib/toolFormat";
import { useFileDropZone } from "@/lib/fileDrop";
import { useAssistantDrag, type AssistantPosition } from "@/lib/useAssistantDrag";
import { ModelCapabilities, ModelSelect } from "@/components/ModelSelect";
import { useContextMenu } from "@/components/ContextMenu";
import { ThemeBorder } from "@/components/effects/ThemeBorder";
import { useVisualActivity } from "@/components/effects/useVisualActivity";
import { RosieMark, RosieOrb } from "@/shell/dock/RosieOrb";
import { SharedMemoryPanel, useSharedMemoryPanel } from "@/features/memory/SharedMemoryPanel";
import { useAgentFollowUp } from "@/features/agents/useAgentFollowUp";
import { AgentFollowUpNotice } from "@/features/agents/AgentFollowUpNotice";
import { CodeChecks, recordCodeReview, reviewCodeOutputs } from "./CodeChecks";
import { scheduledCodeTask } from "./checkEvidence";
import { listRecentTasks, taskPresentation, taskStatus, type RecentTask } from "./taskPresentation";
import { scheduledResearchIntent } from "./scheduledResearchIntent";
import { RosieCommandGuide, RosieCommandList } from "./RosieCommands";
import { matchingRosieCommands, ROSIE_COMMANDS, rosieCommandGuide } from "./slashCommands";
import {
  listScheduledResearch, retryScheduledResearch, stopScheduledResearch, useResearchRevision, scheduledApp, type ScheduledResearch,
} from "./scheduledResearch";
import type { ArchivesAttachment } from "./archivesResearch";

function TaskConnections({ input }: { input: string }) {
  const value = input.trim();
  const code = codeTaskIntent(value);
  const fx = fxTaskIntent(value);
  const emp = empTaskIntent(value);
  const scheduled = scheduledResearchIntent(value);
  const schedule = scheduled && scheduled !== "invalid" ? scheduled : null;
  const orion = ["orion", "Orion"] as const;
  const archives = ["archives", "Archives"] as const;
  const targets = code && code !== "invalid" ? (code.research ? [archives, orion] : [orion])
    : schedule?.work?.kind === "orion" ? [orion]
    : (fx && fx !== "invalid") || schedule?.work?.kind === "fx" ? [["fx", "FX Assist"] as const]
    : websiteBrief(value) || schedule?.work?.kind === "website" ? [archives, ["xdesign", "Design Partner"] as const, orion]
    : archivesIntent(value) || schedule ? [archives] : [];
  if (emp && emp !== "invalid") return <div className="ot-rosie-task-connections" aria-label="Task connections">
    <span>EMP · {emp.agent} · {emp.project}</span>
  </div>;
  if (!targets.length) return null;
  return <div className="ot-rosie-task-connections" aria-label="Task connections">
    {targets.map(([surface, label]) => <span key={surface}>{label}<ModelCapabilities surface={surface} /></span>)}
  </div>;
}

/** Extended-thinking block — claude emits these between/during turns when
 * reasoning. Collapsed by default so they don't dominate the surface.
 * The body comes verbatim from the model; we render as plain text (no
 * markdown) since these are stream-of-consciousness internal monologue. */
function ThinkingBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const trimmed = text.trim();
  if (!trimmed) return null;
  return (
    <div className={`ot-rosie-thinking${open ? " open" : ""}`}>
      <button
        type="button"
        className="ot-rosie-thinking-toggle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
        <Brain size={10} />
        <span>Reasoning</span>
      </button>
      {open && <pre className="ot-rosie-thinking-body">{trimmed}</pre>}
    </div>
  );
}

function ToolChip({ call }: { call: ToolCall }) {
  // Auto-expand while running so the user sees what the agent's doing
  // without needing to click. Once finished, collapse to a tidy chip the
  // user can click to inspect.
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const isRunning = call.state === "running";
  const open = manualOpen ?? isRunning;
  const Icon =
    call.state === "ok" ? Check : call.state === "error" ? AlertCircle : Wrench;
  const colorVar =
    call.state === "ok"
      ? "var(--neon-green)"
      : call.state === "error"
        ? "var(--neon-magenta)"
        : "var(--neon-cyan)";
  const inputPreview = JSON.stringify(call.input);
  const resultPreview = formatToolResult(call.result);
  const hasDetail = inputPreview !== "{}" || resultPreview !== "";
  return (
    <div className={`ot-rosie-tool-wrap ${call.state}${open ? " open" : ""}`}>
      <button
        type="button"
        className={`ot-rosie-tool ${call.state}`}
        onClick={() => hasDetail && setManualOpen(!open)}
        title={hasDetail ? (open ? "Hide details" : "Show details") : undefined}
      >
        <Icon size={10} color={colorVar} />
        <span className="name">{prettyToolName(call.name)}</span>
        {call.state === "running" && <span className="status">running…</span>}
      </button>
      {open && hasDetail && (
        <div className="ot-rosie-tool-detail">
          {inputPreview !== "{}" && (
            <>
              <div className="label">input</div>
              <pre>{inputPreview}</pre>
            </>
          )}
          {resultPreview !== "" && (
            <>
              <div className="label">result</div>
              <pre>{resultPreview}</pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}


function hasVisibleContent(msg: RosieMessage, calls: Record<string, ToolCall>): boolean {
  if (msg.scheduledResearch) return true;
  if (typeof msg.content === "string") return !!msg.content.trim();
  return msg.content.some((block) => {
    if (block.type === "text") return !!(block as { text: string }).text.trim();
    if (block.type === "thinking") {
      const content = block as { thinking?: string; text?: string };
      return !!(content.thinking ?? content.text ?? "").trim();
    }
    return block.type === "tool_use" && !!calls[(block as { id: string }).id];
  });
}

function MessageBody({ msg }: { msg: RosieMessage }) {
  const toolCalls = useRosie((s) => s.toolCalls);
  if (typeof msg.content === "string") {
    if (!msg.content.trim()) return null;
    return (
      <div className="md">
        <TaskHeader message={msg} />
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeHighlight]}
        >
          {msg.content}
        </ReactMarkdown>
        {!!msg.wikiSources?.length && <WikiSources sources={msg.wikiSources} />}
      </div>
    );
  }
  // Render blocks in their original order so thinking → tool → text reads
  // naturally as it happened.
  if (msg.content.length === 0) return null;
  return (
    <div className="ot-rosie-blocks">
      <TaskHeader message={msg} />
      {msg.content.map((b, i) => {
        if (b.type === "thinking") {
          const text = (b as { thinking?: string; text?: string }).thinking
            ?? (b as { text?: string }).text
            ?? "";
          return <ThinkingBlock key={i} text={text} />;
        }
        if (b.type === "text") {
          if (!(b as { text: string }).text.trim()) return null;
          return (
            <div className="md" key={i}>
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                rehypePlugins={[rehypeHighlight]}
                disallowedElements={msg.archivesTask || msg.empTask ? ["a", "img"] : undefined}
                unwrapDisallowed={!!(msg.archivesTask || msg.empTask)}
              >
                {(b as { text: string }).text}
              </ReactMarkdown>
            </div>
          );
        }
        if (b.type === "tool_use") {
          const tu = b as { id: string };
          const call = toolCalls[tu.id];
          if (!call) return null;
          return <ToolChip key={tu.id} call={call} />;
        }
        return null;
      })}
      {msg.website && <WebsiteActions site={msg.website} before={msg.revision?.previewBefore} />}
      {msg.websiteBuild && <WebsiteBuildActions message={msg} />}
      {msg.revision && <RevisionActions message={msg} />}
      {msg.fxTask && <FxTaskActions task={msg.fxTask} revision={msg.workVersion?.revision} />}
      {msg.codeTask && <CodeTaskActions task={msg.codeTask} />}
      {msg.archivesTask && <ArchivesTaskActions task={msg.archivesTask} />}
      {msg.empTask && <EmpTaskActions task={msg.empTask} />}
      {!!msg.wikiSources?.length && <WikiSources sources={msg.wikiSources} />}
    </div>
  );
}

export function RecentTaskStatus({ task }: { task: RecentTask }) {
  return <>
    <div className="ot-shared-memory-meta">{task.app}{task.source === "emp" && task.project ? ` · ${task.project}` : ""} · {taskStatus[task.state] ?? task.state}</div>
    {task.source === "rosie" && task.codeTask !== undefined && <CodeChecks task={task.codeTask} recent />}
  </>;
}

export function TaskHeader({ message }: { message: RosieMessage }) {
  const cancel = useRosie(s => s.cancel);
  const committing = useRosie(s => s.specialistCommitting);
  const task = taskPresentation(message);
  if (!task) return null;
  const timing = message.taskTiming;
  const elapsed = timing?.finishedAt === undefined ? null : Math.max(0, Math.round((timing.finishedAt - timing.startedAt) / 1000));
  return <div className="ot-rosie-task-header">
    <div>
      <strong>{task.app}</strong>
      {task.target && <span> · {task.target}</span>}
      {task.model && <span> · {task.model}</span>}
    </div>
    <span>{taskStatus[task.state]}{elapsed !== null && ` · ${elapsed}s`}</span>
    {message.codeTask && <CodeChecks task={message.codeTask} />}
    {message.pending && !message.empTask && <button type="button" className="ui-button" disabled={committing} onClick={cancel}>Stop task</button>}
  </div>;
}

function WikiSources({ sources }: { sources: NonNullable<RosieMessage["wikiSources"]> }) {
  const open = async (source: (typeof sources)[number]) => {
    try {
      const { openWikiSource } = await import("./openWikiSource");
      await openWikiSource(source);
      if (source.kind !== "chat") useRosie.getState().closePanel();
    } catch (error) {
      toast.error("Could not open Wiki source", { body: error instanceof Error ? error.message : String(error) });
    }
  };
  return (
    <div className="ot-rosie-website-actions" role="group" aria-label="Wiki context">
      {sources.map(source => <button key={`${source.kind ?? "note"}:${source.id}`} type="button" onClick={() => void open(source)}>
        <BookOpen size={12} /> {source.title}
      </button>)}
    </div>
  );
}

function EmpTaskActions({ task }: { task: EmpTask }) {
  const running = useRosie(s => s.running);
  const act = useRosie(s => s.actOnEmpTask);
  const check = task.state === "needs-input" || task.state === "disconnected" || task.state === "idle";
  const tracking = task.state === "running" || task.state === "starting";
  const open = async () => {
    try {
      useShell.getState().openApp(EMP_APP_ID);
      if (task.threadId) await navigateEmpThread(task.threadId);
      useRosie.getState().closePanel();
    } catch (error) {
      toast.error("Could not open the EMP conversation", { body: String(error) });
    }
  };
  return (
    <div className="ot-rosie-emp-task">
      <div className="ot-rosie-emp-target">{task.request.agent} · {task.request.project}</div>
      {task.threadTitle && <div className="ot-rosie-emp-target">EMP chat · {task.threadTitle}</div>}
      {task.result && <p className="ot-rosie-emp-result">{task.result}</p>}
      <div className="ot-rosie-website-actions" role="group" aria-label="EMP task actions">
        <button type="button" onClick={() => void open()}>Open EMP</button>
        {check && <button type="button" disabled={running} onClick={() => void act(task.id, "check")}>Check progress</button>}
        {(tracking || (check && task.state !== "idle" && !task.stopAcknowledged)) &&
          <button type="button" disabled={running && !tracking} onClick={() => void act(task.id, "stop")}>Stop EMP task</button>}
        {task.state === "stopped" && task.canResume && <button type="button" disabled={running} onClick={() => void act(task.id, "resume")}>Resume in EMP</button>}
      </div>
    </div>
  );
}

function ArchivesTaskActions({ task }: { task: NonNullable<RosieMessage["archivesTask"]> }) {
  const running = useRosie(s => s.running);
  const resume = useRosie(s => s.resumeArchivesTask);
  const select = useRosie(s => s.selectArchivesTarget);
  const attachment = task.attachment;
  if (task.state === "paused" || task.state === "failed") return (
    <div className="ot-rosie-website-actions">
      <button type="button" disabled={running} onClick={() => void resume(task.id)}>Retry Archives research</button>
    </div>
  );
  if (!attachment?.sources.length) return null;
  return <>
    <ArchivesSourceActions attachment={attachment} />
    <div className="ot-rosie-website-actions" role="group" aria-label="Use Archives research">
      <button type="button" disabled={running} onClick={() => select({ attachment, destination: "website" })}>Use in website</button>
      <button type="button" disabled={running} onClick={() => select({ attachment, destination: "code" })}>Use in coding task</button>
    </div>
  </>;
}

function ArchivesSourceActions({ attachment }: { attachment: ArchivesAttachment }) {
  const [opening, setOpening] = useState(false);
  const [status, setStatus] = useState<string>();
  const open = async (source: (typeof attachment.sources)[number]) => {
    setOpening(true);
    try {
      const { openArchivesSource } = await import("./archivesResearch");
      await openArchivesSource(source);
      useRosie.getState().closePanel();
    } catch (error) {
      toast.error("Could not open Archives source", { body: error instanceof Error ? error.message : String(error) });
    } finally {
      setOpening(false);
    }
  };
  const check = async () => {
    setOpening(true);
    try {
      const { checkArchivesSource } = await import("./archivesResearch");
      const states = await Promise.all(attachment.sources.map(source => checkArchivesSource(source, attachment.question)));
      const stale = attachment.sources.flatMap((source, index) => states[index] === "current" ? [] : [`${source.title} (${states[index]})`]);
      setStatus(stale.length ? `Review dependent work. Archives sources changed or went missing: ${stale.join(", ")}.` : "All cited Archives sources match the report.");
    } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
    finally { setOpening(false); }
  };
  const labels = { note: "Note", asset: "Media", board: "Mood board" };
  return <>
    <div className="ot-rosie-website-actions" role="group" aria-label="Archives sources">
      {attachment.sources.map(source => <button key={source.citation} type="button" disabled={opening}
        onClick={() => void open(source)}>{source.citation} · {labels[source.kind]} · {source.title}</button>)}
      <button type="button" disabled={opening} onClick={() => void check()}>Check Archives sources</button>
    </div>
    {status && <p role="status">{status}</p>}
  </>;
}

export function ScheduledResearchCard({ task }: { task: ScheduledResearch }) {
  const [busy, setBusy] = useState(false);
  const act = async (operation: (task: ScheduledResearch) => Promise<void>) => {
    setBusy(true);
    try { await operation(task); }
    catch (error) { toast.error("Could not update scheduled task", { body: error instanceof Error ? error.message : String(error) }); }
    finally { setBusy(false); }
  };
  const status = task.state === "scheduled" ? "Scheduled for " + new Date(task.due_at).toLocaleString()
    : task.state === "running" ? scheduledApp[task.kind] + " is working…" : task.answer;
  let attachment: ArchivesAttachment | undefined;
  const codeTask = useMemo(() => scheduledCodeTask(task), [task.id, task.kind, task.payload_json]);
  let work: import("./scheduledTaskWork").ScheduledWork | undefined;
  try {
    if (task.payload_json && task.kind !== "orion") work = JSON.parse(task.payload_json);
    if (task.attachment_json) attachment = JSON.parse(task.attachment_json) ?? undefined;
  } catch { /* The report is still readable if its saved source links were damaged. */ }
  return <>
    <p style={{ whiteSpace: "pre-wrap" }} role="status">{status}</p>
    {task.state === "scheduled" && <p>Runs when Orion Studio is open and unlocked.</p>}
    {task.state === "done" && task.kind === "archives" && <ArchivesTaskActions task={{ id: task.id, question: task.question, state: "done", attachment }} />}
    {task.kind === "orion" && <div className="ot-rosie-task-header">
      <strong>Orion</strong><span>{taskStatus[task.state]}</span>
      <CodeChecks task={codeTask} />
    </div>}
    {(task.state === "done" || task.state === "partial") && codeTask && <CodeTaskActions task={codeTask} />}
    {task.state === "done" && work?.kind === "fx" && <FxTaskActions task={work.task} revision={work.revision} />}
    {(task.state === "done" || task.state === "partial") && work?.kind === "website" && work.result && <WebsiteActions site={work.result} />}
    <div className="ot-rosie-website-actions">
      {(task.state === "scheduled" || task.state === "running") && (
        <button type="button" disabled={busy} onClick={() => void act(stopScheduledResearch)}>
          {task.state === "scheduled" ? "Cancel schedule" : "Pause task"}
        </button>
      )}
      {(task.state === "paused" || task.state === "failed") && (
        <button type="button" disabled={busy} onClick={() => void act(retryScheduledResearch)}>Run task now</button>
      )}
    </div>
  </>;
}

function RevisionActions({ message }: { message: RosieMessage }) {
  const running = useRosie(s => s.running);
  const resume = useRosie(s => s.resumeRevision);
  if (message.revision?.state !== "paused" && message.revision?.state !== "failed") return null;
  return (
    <div className="ot-rosie-website-actions">
      <button type="button" disabled={running} onClick={() => void resume(message.id)}>Resume revision</button>
    </div>
  );
}

function WebsiteBuildActions({ message }: { message: RosieMessage }) {
  const running = useRosie(s => s.running);
  const resume = useRosie(s => s.resumeWebsite);
  if (message.websiteBuild?.state !== "paused" && message.websiteBuild?.state !== "failed") return null;
  return (
    <div className="ot-rosie-website-actions">
      <button type="button" disabled={running} onClick={() => void resume(message.id)}>Resume website build</button>
    </div>
  );
}

function CodeTaskActions({ task }: { task: NonNullable<RosieMessage["codeTask"]> }) {
  const running = useRosie(s => s.running);
  const resume = useRosie(s => s.resumeCodeTask);
  const [opening, setOpening] = useState(false);
  const [status, setStatus] = useState<string>();
  const target = task.target;
  const open = async (path?: string) => {
    if (!target) return;
    setOpening(true);
    try {
      const { openCodeFile, openCodePreview } = await import("./codeTask");
      if (path) await openCodeFile(target, path);
      else if (task.preview) await openCodePreview(target, task.preview);
      useRosie.getState().closePanel();
    } catch (error) {
      toast.error("Could not open Orion result", { body: String(error) });
    } finally { setOpening(false); }
  };
  const check = async () => {
    setOpening(true);
    try {
      const { changed, mismatch } = await reviewCodeOutputs(task);
      recordCodeReview(task, mismatch || changed.length > 0);
      setStatus(mismatch ? "The check results belong to another saved revision. Run the checks again." : changed.length ? `Review saved files. ${changed.map(file => `${file.path} (${file.state})`).join(", ")}.` : "All Orion files match this result.");
    } catch (error) { recordCodeReview(task, true); setStatus(error instanceof Error ? error.message : String(error)); }
    finally { setOpening(false); }
  };
  if (task.state === "running") return null;
  return <>
    {task.researchReport && <details><summary>Archives research</summary><p style={{ whiteSpace: "pre-wrap" }}>{task.researchReport}</p></details>}
    {task.archives && <ArchivesSourceActions attachment={task.archives} />}
    <div className="ot-rosie-website-actions">
      {!task.pendingWrite && (task.state === "paused" || task.state === "failed") && (task.targetChoices?.length
        ? task.targetChoices.map((choice, index) => <button key={choice.project} type="button" disabled={running}
          onClick={() => void resume(task.id, index)}>{choice.label}</button>)
        : <button type="button" disabled={running} onClick={() => void resume(task.id)}>Resume coding task</button>)}
      {task.preview && <button type="button" disabled={opening} onClick={() => void open()}>Open live preview</button>}
      {target && task.files.map(path => <button key={path} type="button" disabled={opening} onClick={() => void open(path)}>
        Open {path}
      </button>)}
      {target && task.pendingWrite && !task.files.includes(task.pendingWrite) && <button type="button" disabled={opening}
        onClick={() => void open(task.pendingWrite)}>Inspect {task.pendingWrite}</button>}
      {!!task.files.length && <button type="button" disabled={opening} onClick={() => void check()}>Check Orion files</button>}
    </div>
    {status && <p role="status">{status}</p>}
  </>;
}

function FxTaskActions({ task, revision }: { task: NonNullable<RosieMessage["fxTask"]>; revision?: string }) {
  const running = useRosie(s => s.running);
  const resume = useRosie(s => s.resumeFxTask);
  const [opening, setOpening] = useState(false);
  const [status, setStatus] = useState<string>();
  const open = async () => {
    if (!task.target) return;
    setOpening(true);
    try {
      const { openFxTaskResult } = await import("./fxTask");
      await openFxTaskResult(task.target);
      useRosie.getState().closePanel();
    } catch (error) {
      toast.error("Could not open FX scene", { body: String(error) });
    } finally { setOpening(false); }
  };
  const check = async () => {
    if (!task.target || !revision) return;
    setOpening(true);
    try {
      const { checkFxTaskResult } = await import("./fxTask");
      setStatus(await checkFxTaskResult(task.target, revision)
        ? "The FX scene matches this result." : "The FX scene has changed since this result.");
    } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
    finally { setOpening(false); }
  };
  if (task.state === "done" && task.target) {
    return <>
      <div className="ot-rosie-website-actions">
        <button type="button" disabled={opening} onClick={() => void open()}>Open live FX scene</button>
        {revision && <button type="button" disabled={opening} onClick={() => void check()}>Check FX scene</button>}
      </div>
      {status && <p role="status">{status}</p>}
    </>;
  }
  if (task.state === "paused" || task.state === "failed") {
    return <div className="ot-rosie-website-actions">
      {task.targetChoices?.length
        ? task.targetChoices.map((choice, index) => <button key={`${choice.project}/${choice.board ?? ""}`} type="button" disabled={running}
          onClick={() => void resume(task.id, index)}>{choice.label}</button>)
        : <button type="button" disabled={running} onClick={() => void resume(task.id)}>Resume FX task</button>}
    </div>;
  }
  return null;
}

function WebsiteActions({ site, before }: { site: NonNullable<RosieMessage["website"]>; before?: string }) {
  const [opening, setOpening] = useState(false);
  const running = useRosie(s => s.running);
  const selectTarget = useRosie(s => s.selectRevisionTarget);
  const [remembered, setRemembered] = useState(false);
  const [linkedWork, setLinkedWork] = useState<WebsiteArtifactStatus[] | null>(null);
  const open = async (action: typeof openWebsiteDesign) => {
    setOpening(true);
    try { await action(site); }
    catch (error) { toast.error("Could not open website project", { body: String(error) }); }
    finally { setOpening(false); }
  };
  const checkLinkedWork = async () => {
    setOpening(true);
    setLinkedWork(null);
    try {
      const { checkWebsiteArtifacts } = await import("./websiteArtifactStatus");
      setLinkedWork(await checkWebsiteArtifacts(site));
    } catch (error) {
      toast.error("Could not check linked work", { body: String(error) });
    } finally {
      setOpening(false);
    }
  };
  return (
    <div className="ot-rosie-website-actions">
      {site.designId && <button type="button" disabled={opening} onClick={() => void open(openWebsiteDesign)}>Open XDesign</button>}
      {site.siteId && <button type="button" disabled={opening} onClick={() => void open(openWebsitePreview)}>Preview in Orion</button>}
      {before && <button type="button" disabled={opening} onClick={() => void open(() =>
        openWebsitePreview({ siteId: before, title: `${site.title} · Before revision` })
      )}>Preview before revision</button>}
      {site.siteId && site.designId && <button type="button" disabled={opening || running} onClick={() => {
        selectTarget({ ...site, siteId: site.siteId!, designId: site.designId! });
      }}>Revise website</button>}
      {!!site.artifacts?.length && site.designId && site.siteId &&
        <button type="button" disabled={opening} onClick={() => void checkLinkedWork()}>Check linked work</button>}
      {site.siteId && site.decisions && <button type="button" disabled={opening} onClick={() => {
        const noteId = site.siteId!;
        if (remembered) {
          useSharedMemoryPanel.setState({ request: { noteId } });
          return;
        }
        setOpening(true);
        void (async () => {
          await saveWebsiteDecisions(site);
          const { addWikiNote } = await import("./archivesWiki");
          await addWikiNote(noteId);
          setRemembered(true);
          toast.success("Site decisions saved to Rosie’s Wiki");
        })().catch(error => toast.error("Could not remember site decisions", { body: String(error) }))
          .finally(() => setOpening(false));
      }}>{remembered ? "Share a site decision" : "Remember site decisions"}</button>}
      {linkedWork && <ul className="ot-rosie-artifact-status" aria-live="polite" aria-label="Saved versions of linked work">
        {linkedWork.map(item => <li key={item.id}>
          {item.label} · {{ current: "Matches this result", changed: "Changed since this result", missing: "Missing", unsaved: "Unsaved edits in Orion", unavailable: "Could not check" }[item.state]}
          {item.staleInputs && " · An input has changed or is unavailable"}
        </li>)}
      </ul>}
    </div>
  );
}

function TtsToggle() {
  const enabled = useRosie((s) => s.ttsEnabled);
  const setEnabled = useRosie((s) => s.setTtsEnabled);
  const Icon = enabled ? Volume2 : VolumeX;
  return (
    <button
      type="button"
      className={`iconbtn${enabled ? " on" : ""}`}
      onClick={() => setEnabled(!enabled)}
      title={enabled ? "Voice replies: ON (click to mute)" : "Voice replies: OFF (click to speak)"}
    >
      <Icon size={12} />
    </button>
  );
}

function RosieActivity() {
  const activity = useRosie(currentActivity);
  const working = activity !== "idle";
  const { ref, active } = useVisualActivity<HTMLDivElement>(working);
  return <div ref={ref} className={working ? "ot-rosie-activity" : "sr-only"} data-active={active}>
    {working && <RosieOrb variant="activity" reduced={!active} />}
    <span role="status">{working ? activity.charAt(0).toUpperCase() + activity.slice(1) : ""}</span>
  </div>;
}

function DiagnosticStrip() {
  const running = useRosie((s) => s.running);
  const stderrLines = useRosie((s) => s.stderrLines);
  const error = useRosie((s) => s.error);
  const [open, setOpen] = useState(false);

  if ((!running && !error) || stderrLines.length === 0) return null;

  return (
    <div className={`ot-rosie-diagnostic${open ? " open" : ""}`}>
      <button
        type="button"
        className="ot-rosie-diagnostic-toggle"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
        <span>
          {running ? "subprocess" : "subprocess output"} ({stderrLines.length})
        </span>
      </button>
      {open && (
        <pre className="ot-rosie-diagnostic-body">
          {stderrLines.slice(-30).join("\n")}
        </pre>
      )}
    </div>
  );
}

function fitToViewport(position: AssistantPosition, panel: HTMLDivElement): AssistantPosition {
  const { width, height } = panel.getBoundingClientRect();
  return {
    left: Math.max(0, Math.min(position.left, window.innerWidth - width)),
    top: Math.max(0, Math.min(position.top, window.innerHeight - height)),
  };
}

export function Rosie() {
  const open = useRosie((s) => s.open);
  const close = useRosie((s) => s.closePanel);
  const newConversation = useRosie((s) => s.newConversation);
  const forkConversation = useRosie(s => s.forkConversation);
  const replyMenu = useContextMenu();
  const steeringReady = useRosie(s => s.steeringReady);
  const queuedSteering = useRosie(s => s.queuedSteering);
  const messages = useRosie((s) => s.messages);
  const toolCalls = useRosie((s) => s.toolCalls);
  const running = useRosie((s) => s.running);
  const resumableTurnId = useRosie(s => s.resumableTurnId);
  const resumeSavedRun = useRosie(s => s.resumeSavedRun);
  const threadId = useRosie(s => s.threadId);
  const error = useRosie((s) => s.error);
  const cost = useRosie((s) => s.totalCostUsd);
  const send = useRosie((s) => s.send);
  const cancel = useRosie((s) => s.cancel);
  const specialistCommitting = useRosie(s => s.specialistCommitting);
  const revisionTarget = useRosie(s => s.revisionTarget);
  const selectRevisionTarget = useRosie(s => s.selectRevisionTarget);
  const archivesTarget = useRosie(s => s.archivesTarget);
  const selectArchivesTarget = useRosie(s => s.selectArchivesTarget);
  const memoryRequest = useSharedMemoryPanel(s => s.request);
  const routingScope = useModelPrefs(state => JSON.stringify(
    (["rosie", "archives", "orion", "xdesign", "fx"] as const).map(surface => state.modelFor(surface)),
  ));

  const [input, setInput] = useState("");
  const [inputFocused, setInputFocused] = useState(false);
  const [dismissedCommands, setDismissedCommands] = useState(false);
  const [commandIndex, setCommandIndex] = useState(0);
  const [commandGuide, setCommandGuide] = useState<ReturnType<typeof rosieCommandGuide>>(null);
  const commandListId = useId();
  const commands = inputFocused && !dismissedCommands ? matchingRosieCommands(input) : [];
  const activeCommand = commands[commandIndex] ?? commands[0];
  const exactCommand = ROSIE_COMMANDS.find(command => command.name === input.trim().toLowerCase());
  const commandExample = input.endsWith(" ") ? exactCommand?.examples?.[0] : undefined;
  const hasTaskDraft = Boolean(input.trim()) && input.trim() !== "/" && !exactCommand && !activeCommand;
  const [showTasks, setShowTasks] = useState(false);
  const [recentTasks, setRecentTasks] = useState<RecentTask[] | null>(null);
  const [taskError, setTaskError] = useState("");
  const [taskRefresh, refreshTasks] = useState(0);
  const [openingTask, setOpeningTask] = useState(false);
  const openingTaskRef = useRef(false);
  const researchRevision = useResearchRevision(s => s.revision);
  const [focusedTask, setFocusedTask] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const pendingInput = useRosie((s) => s.pendingInput);
  const clearPendingInput = useRosie((s) => s.setPendingInput);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<AssistantPosition>();
  const drag = useAssistantDrag(panelRef, setPosition, fitToViewport);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const keepVisible = () => {
      if (!panel.style.left) return;
      const { left, top } = panel.getBoundingClientRect();
      const next = fitToViewport({ left, top }, panel);
      if (left !== next.left || top !== next.top) setPosition(next);
    };
    keepVisible();
    const observer = new ResizeObserver(keepVisible);
    observer.observe(panel);
    window.addEventListener("resize", keepVisible);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", keepVisible);
    };
  }, [open]);

  useEffect(() => { setCommandGuide(null); }, [open, threadId]);

  // Finder drop → append `@<abspath>` for each file, same as the chat rails.
  // Lets you drag a screenshot or doc onto R.O.S.I.E to attach it.
  useFileDropZone(inputWrapRef, "rosie-input", (e) => {
    if (e.type === "enter") setDragOver(true);
    else if (e.type === "leave") setDragOver(false);
    else {
      setDragOver(false);
      for (const p of e.paths) {
        const ref = `@${p}`;
        setInput((cur) => (cur ? `${cur.trimEnd()} ${ref} ` : `${ref} `));
      }
    }
  });

  useEffect(() => {
    if (!open || memoryRequest) return;
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, revisionTarget, memoryRequest]);

  useEffect(() => {
    if (!archivesTarget) return;
    setInput(current => current.trim() ? current : archivesTarget.destination === "website" ? "/website " : CODE_TASK_EXAMPLE);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [archivesTarget]);

  // Adopt externally-injected text (e.g. voice transcript) into the input.
  // We append rather than replace so a user mid-typing doesn't lose work.
  useEffect(() => {
    if (pendingInput == null) return;
    setInput((cur) => {
      if (!cur.trim()) return pendingInput;
      return `${cur.trimEnd()} ${pendingInput}`;
    });
    clearPendingInput(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [pendingInput, clearPendingInput]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [open, messages, running, showTasks]);

  useEffect(() => {
    if (!open || !showTasks) return;
    let cancelled = false;
    setTaskError("");
    setRecentTasks(null);
    void listRecentTasks(threadId, useRosie.getState().messages).then(tasks => {
      if (!cancelled) setRecentTasks(tasks);
    }).catch(() => { if (!cancelled) setTaskError("Recent tasks could not be loaded."); });
    return () => { cancelled = true; };
  }, [open, showTasks, running, threadId, taskRefresh, researchRevision]);

  const actOnTask = async (task: RecentTask, stop = false) => {
    if (openingTaskRef.current) return;
    openingTaskRef.current = true;
    setOpeningTask(true);
    setTaskError("");
    try {
      if (task.source === "focused") {
        const { openFocusedTask, stopFocusedTask } = await import("./focusedTaskNavigation");
        if (stop) {
          await stopFocusedTask(task);
          refreshTasks(value => value + 1);
        } else {
          await openFocusedTask(task);
          close();
        }
      } else if (task.source === "emp") {
        useShell.getState().openApp(EMP_APP_ID);
        await navigateEmpThread(task.chatId);
        close();
      } else {
        if (threadId !== task.chatId && !await useRosie.getState().loadThread(task.chatId)) {
          throw new Error("The task conversation could not be opened.");
        }
        setFocusedTask(task.id);
        setShowTasks(false);
      }
    } catch (error) {
      setTaskError(error instanceof Error ? error.message : stop ? "The task could not be stopped." : "The task could not be opened.");
    } finally {
      openingTaskRef.current = false;
      setOpeningTask(false);
    }
  };

  useEffect(() => {
    if (!focusedTask || showTasks) return;
    const task = document.getElementById(`rosie-message-${focusedTask}`);
    task?.scrollIntoView({ block: "center" });
    task?.focus({ preventScroll: true });
    setFocusedTask(null);
  }, [focusedTask, showTasks]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || replyMenu.isOpen) return;
      if (memoryRequest) useSharedMemoryPanel.setState({ request: null });
      else if (showTasks) setShowTasks(false);
      else if (!running) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, running, close, memoryRequest, showTasks, replyMenu.isOpen]);

  const closeReplyMenu = replyMenu.close;
  useEffect(() => {
    if (!open || running) closeReplyMenu();
  }, [open, running, closeReplyMenu]);

  const visibleMessages = useMemo(
    // Hide user messages that are pure tool_result echoes — they're
    // book-keeping for the API, not user-meaningful text.
    () =>
      messages.filter((m) => {
        if (m.role !== "user") return hasVisibleContent(m, toolCalls);
        return typeof m.content === "string";
      }),
    [messages, toolCalls],
  );

  const lastReply = visibleMessages.filter(message => message.role === "assistant").at(-1);
  const hasScheduledResearch = visibleMessages.some(message => message.scheduledResearch);
  const [research, setResearch] = useState<{ chatId: string; tasks: Map<string, ScheduledResearch> }>();
  useEffect(() => {
    if (!open || !hasScheduledResearch) return;
    let disposed = false;
    void listScheduledResearch(threadId).then(tasks => {
      if (!disposed) setResearch({ chatId: threadId, tasks: new Map(tasks.map(task => [task.id, task])) });
    }).catch(error => {
      if (!disposed) toast.error("Could not load scheduled tasks", { body: String(error), dedupeKey: "rosie-research-load" });
    });
    return () => { disposed = true; };
  }, [open, hasScheduledResearch, threadId, researchRevision]);
  const researchInChat = research?.chatId === threadId ? research.tasks : undefined;
  const followUp = useAgentFollowUp({
    surface: "rosie",
    ownerId: threadId,
    scope: JSON.stringify([
      archivesTarget ? [archivesTarget.destination, archivesTarget.attachment.sources.map(({ kind, id, fingerprint }) => [kind, id, fingerprint])] : null,
      revisionTarget?.siteId ?? null,
      routingScope,
    ]),
    waiting: running,
    ready: true,
    visible: open,
    previousFailed: !!error || !!lastReply?.interrupted || [
      lastReply?.revision?.state, lastReply?.fxTask?.state, lastReply?.codeTask?.state,
      lastReply?.archivesTask?.state, lastReply?.empTask?.state, lastReply?.websiteBuild?.state,
    ].some(state => state && ["paused", "stopped", "failed", "conflict", "disconnected"].includes(state)),
    prepare: () => ensureRosieChatSaved(true),
    send: async ({ text }) => {
      const before = useRosie.getState();
      if (before.threadId !== threadId || before.running) return false;
      await send(text);
      const latest = useRosie.getState();
      if (latest.threadId !== threadId || latest.error
          || !latest.messages.slice(before.messages.length).some(message => message.role === "user")) return false;
      await ensureRosieChatSaved(false);
      return true;
    },
    restore: ({ text }) => setInput(current => current ? `${text}\n${current}` : text),
  });
  if (!open) return null;

  const chooseCommand = (name: string) => {
    const guide = rosieCommandGuide(name);
    setCommandGuide(guide);
    setInput(guide ? "" : name + " ");
    if (!guide) inputRef.current?.focus();
  };

  const closeCommandGuide = () => {
    setCommandGuide(null);
    inputRef.current?.focus();
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text) return;
    if (exactCommand) {
      chooseCommand(exactCommand.name);
      return;
    }
    if (text === "/") {
      setDismissedCommands(false);
      inputRef.current?.focus();
      return;
    }
    if (running) {
      if (await followUp.enqueue({ text })) setInput(current => current === input ? "" : current);
      return;
    }
    setInput("");
    await send(text);
    if (archivesTarget && useRosie.getState().archivesTarget === archivesTarget) setInput(current => current || text);
  };

  return (
    <div className="ot-rosie-overlay">
      <div ref={panelRef} className="ot-rosie-panel" style={position}>
        <ThemeBorder />
        <div className="ot-rosie-head">
          <div className="ot-rosie-id" role="group" aria-label="Move Rosie chat window" {...drag}>
            <RosieMark size={26} />
            <div className="ot-rosie-title">
              <div className="primary">R.O.S.I.E</div>
              <div className="secondary">recursive oracle · sentient interface entity</div>
            </div>
          </div>
          <div className="ot-rosie-actions">
            <ModelSelect surface="rosie" />
            <TtsToggle />
            <button type="button" className={`iconbtn${showTasks ? " on" : ""}`} aria-pressed={showTasks}
              title="Recent tasks" aria-label="Recent tasks" onClick={() => {
                useSharedMemoryPanel.setState({ request: null });
                setShowTasks(!showTasks);
              }}><ListTodo size={14} /></button>
            <button type="button" className={`iconbtn${memoryRequest ? " on" : ""}`} aria-pressed={!!memoryRequest}
              title="Shared Memory" aria-label="Shared Memory" onClick={() => {
                setShowTasks(false);
                useSharedMemoryPanel.setState({ request: memoryRequest ? null : {} });
              }}>
              <NotebookPen size={13} />
            </button>
            <button
              type="button"
              className="iconbtn"
              onClick={() => { useSharedMemoryPanel.setState({ request: null }); setShowTasks(false); newConversation(); }}
              title="New conversation"
              disabled={running}
            >
              <RotateCw size={12} />
            </button>
            <button
              type="button"
              className="iconbtn"
              onClick={() => { useSharedMemoryPanel.setState({ request: null }); close(); }}
              title="Close (esc)"
              disabled={running}
            >
              <X size={12} />
            </button>
          </div>
        </div>

        {memoryRequest ? <SharedMemoryPanel request={memoryRequest} onOpenSource={async (id, title) => {
          const { openArchivesSource } = await import("./archivesResearch");
          await openArchivesSource({ kind: "note", id, title });
          useSharedMemoryPanel.setState({ request: null });
          close();
        }} /> : showTasks ? <section className="ot-rosie-body ot-shared-memory" aria-label="Recent tasks">
          <div className="ot-shared-memory-head"><h2>Recent tasks</h2><button className="ui-button" type="button" disabled={openingTask} onClick={() => refreshTasks(value => value + 1)}>Refresh</button></div>
          {taskError && <p role="alert">{taskError}</p>}
          {recentTasks === null ? !taskError && <p>Loading tasks…</p> :
            recentTasks.length === 0 ? <p>App runs and scheduled tasks appear here.</p> : recentTasks.map(task =>
              <article className="ot-shared-memory-entry" key={`${task.source}:${task.chatId}:${task.id}`}>
                <h3>{task.target}</h3>
                <RecentTaskStatus task={task} />
                <div className="ot-shared-memory-actions">
                  <button className="ui-button" type="button" disabled={openingTask || (task.source === "rosie" && running && threadId !== task.chatId)} onClick={() => void actOnTask(task)}>
                    {task.source === "rosie" ? "Open task" : "Open in app"}
                  </button>
                  {task.source === "focused" && task.activeRunId && <button type="button" className="ui-button" disabled={openingTask} onClick={() => void actOnTask(task, true)}>Stop</button>}
                </div>
              </article>)}
        </section> : <>
        <div className="ot-rosie-body" ref={scrollRef}>
          {visibleMessages.length === 0 && (
            <div className="ot-rosie-empty">
              <RosieMark size={72} />
              <div className="title">Ready when you are.</div>
              <div className="subtitle">
                Choose a connected model, then ask for help with your apps,
                notes or files. Available actions depend on the connector and
                permissions.
              </div>
              <button
                type="button"
                className="ot-rosie-catchup"
                disabled={running}
                onClick={() =>
                  void send(
                    "Catch me up — using your recent-activity tool, briefly summarize what I've been working on across Orion, Archives, XDesign and Hermes, then suggest one useful next step.",
                  )
                }
              >
                <Clock size={12} /> Catch me up on my day
              </button>
            </div>
          )}
          {visibleMessages.map((m) => {
            const scheduledTask = researchInChat?.get(m.id);
            const canFork = !running && m.role === "assistant" && !m.pending && !m.interrupted && !!m.content.length;
            const actions = () => [{
              label: "Branch conversation from this reply",
              icon: <GitBranch size={12} />,
              onClick: () => void forkConversation(m.id),
            }];
            return <div key={m.id} id={`rosie-message-${m.id}`} tabIndex={canFork ? 0 : -1} className={`ot-rosie-msg ${m.role}`}
              onContextMenu={canFork ? event => {
                if (!window.getSelection()?.toString().trim()) replyMenu.openAt(event, actions());
              } : undefined}
              onKeyDown={canFork ? event => {
                if (event.target !== event.currentTarget || (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))) return;
                event.preventDefault();
                replyMenu.openUnder(event.currentTarget, actions(), { focus: true });
              } : undefined}
            >
              <div className="bubble">
                {scheduledTask && <ScheduledResearchCard task={scheduledTask} />}
                {m.scheduledResearch && !scheduledTask && !m.content && (
                  <p>{researchInChat && !running ? "This schedule was never saved. Send the request again to schedule it." : "Loading scheduled task…"}</p>
                )}
                {!scheduledTask && <MessageBody msg={m} />}
                {!running && m.id === resumableTurnId && (
                  <div className="ot-rosie-website-actions">
                    <button type="button" onClick={() => void resumeSavedRun()}>Resume saved run</button>
                  </div>
                )}
              </div>
            </div>;
          })}
          <RosieActivity />
        </div>
        {replyMenu.menu}

        <DiagnosticStrip />

        {error && (
          <div className="ot-rosie-error">
            <span className="msg">{error}</span>
            {/Anthropic API key/i.test(error) && (
              <button
                type="button"
                className="action"
                onClick={() => {
                  useRosie.getState().closePanel();
                  useSettingsStore.getState().show();
                }}
              >
                Open Settings →
              </button>
            )}
          </div>
        )}

        {archivesTarget && <div className="ot-rosie-website-actions ot-rosie-revision-target">
          <button type="button" onClick={() => selectArchivesTarget(null)} aria-label="Remove Archives attachment">
            Archives · {archivesTarget.attachment.sources.length} {archivesTarget.attachment.sources.length === 1 ? "source" : "sources"} ×
          </button>
        </div>}
        {revisionTarget && <div className="ot-rosie-website-actions ot-rosie-revision-target">
          <button type="button" onClick={() => selectRevisionTarget(null)} aria-label="Clear website revision target">
            Revising {revisionTarget.title} ×
          </button>
        </div>}
        {!running && !!input.trim() && <TaskConnections input={input} />}
        <AgentFollowUpNotice followUp={followUp} />
        {running && (queuedSteering || hasTaskDraft) && (!followUp.item || steeringReady) && <div className="ot-agent-notice ot-agent-follow-up">
          {!followUp.item && hasTaskDraft && <button type="button" className="ui-button" disabled={!followUp.canQueue} onClick={() => void handleSend()}>
            Queue follow-up
          </button>}
          {steeringReady && hasTaskDraft && !queuedSteering && <button type="button" className="ui-button" onClick={async () => {
            if (await useRosie.getState().steer(input.trim())) setInput(current => current === input ? "" : current);
          }}>Steer this run</button>}
          {queuedSteering && <span role="status">Waiting for the next step…</span>}
        </div>}
        {commandGuide && !activeCommand && <RosieCommandGuide mode={commandGuide} onClose={closeCommandGuide} />}
        {activeCommand && <RosieCommandList id={commandListId} commands={commands} active={activeCommand}
          onChoose={command => chooseCommand(command.name)} />}
        {commandExample && <div id={commandListId + "-usage"} className="ot-rosie-command-example"><code>{commandExample}</code></div>}
        <div
          ref={inputWrapRef}
          className={`ot-rosie-input${dragOver ? " drag-over" : ""}`}
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            aria-label="Message Rosie"
            aria-autocomplete="list"
            aria-controls={activeCommand ? commandListId : undefined}
            aria-activedescendant={activeCommand ? commandListId + activeCommand.name : undefined}
            aria-describedby={commandExample ? commandListId + "-usage" : undefined}
            onFocus={() => { setInputFocused(true); setDismissedCommands(false); }}
            onBlur={() => setInputFocused(false)}
            onChange={(e) => {
              setInput(e.target.value);
              setDismissedCommands(false);
              setCommandIndex(0);
            }}
            placeholder={running ? "Queue a follow-up…" : revisionTarget ? "Describe the changes to this site…" : "Message Rosie or type / for commands…"}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (activeCommand) {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setDismissedCommands(true);
                  return;
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const step = e.key === "ArrowDown" ? 1 : -1;
                  setCommandIndex((commands.indexOf(activeCommand) + step + commands.length) % commands.length);
                  return;
                }
                if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
                  e.preventDefault();
                  chooseCommand(activeCommand.name);
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
          />
          {running ? (
            <button
              type="button"
              className="send stop"
              onClick={() => { followUp.hold(); cancel(); }}
              disabled={specialistCommitting}
              title={specialistCommitting ? "Saving…" : "Stop"}
            >
              <StopCircle size={16} />
            </button>
          ) : (
            <button
              type="button"
              className="send"
              onClick={() => void handleSend()}
              disabled={!input.trim()}
              title="Send (↵)"
            >
              <Send size={14} />
            </button>
          )}
        </div>
        {cost > 0 && (
          <div className="ot-rosie-cost" title="Estimated chat cost">Est. ${cost.toFixed(4)}</div>
        )}
        </>}
      </div>
    </div>
  );
}
