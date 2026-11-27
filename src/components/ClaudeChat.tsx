import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import {
  Sparkles,
  Send,
  StopCircle,
  MoreHorizontal,
  Plus,
  FileText,
  Folder,
  AlertTriangle,
  SquareTerminal,
  GitBranch,
  StickyNote,
  Braces,
  X,
  ArrowUp,
  Square,
  AtSign,
} from "lucide-react";
import { ASSET_DRAG_MIME } from "@/lib/dragMimes";
import { useFileDropZone } from "@/lib/fileDrop";
import { ModelSelect } from "@/components/ModelSelect";
import { AiActivity, OrionOrb } from "@/components/effects/OrionOrb";
import { useAgentFollowUp } from "@/features/agents/useAgentFollowUp";
import { AgentFollowUpNotice } from "@/features/agents/AgentFollowUpNotice";
// Type-only — keeps ClaudeChat decoupled from any provider implementation.
import type {
  ContextChip,
  ContextSuggestion,
} from "@/features/context/contextProviders";

function hasChatContent(content: ReactNode): boolean {
  return typeof content === "string" ? content.trim().length > 0 : content != null && typeof content !== "boolean";
}

/** Display twin of chatStore's MessagePill — structural, no store import. */
export type ClaudeChatPill = {
  kind: string;
  label: string;
  chars: number;
  truncated: boolean;
  preview: string;
};

export type ClaudeChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: ReactNode | string;
  editResult?: string;
  pending?: boolean;
  planning?: boolean;
  pills?: ClaudeChatPill[];
};

export type ClaudeChatProps = {
  appId: "archives" | "orion" | "xdesign";
  name: string;
  subtitle: string;
  accentColor: string;
  systemPrompt: string;
  openingLine?: string;
  suggestionChips?: string[];
  placeholder?: string;
  disabledReason?: string | null;
  messages: ClaudeChatMessage[];
  running?: boolean;
  fabricating?: boolean;
  cost?: number;
  onSend: (text: string, chips?: ContextChip[]) => void | boolean | Promise<void | boolean>;
  onCancel?: () => void;
  onNewChat?: () => void;
  sessionScope?: string;
  sessionOwnerId?: string;
  persistFollowUpChat?: (createOnly: boolean) => Promise<void>;
  turnError?: string | null;
  onSteer?: (text: string) => Promise<void>;
  queuedSteering?: string;
  unsentSteering?: string;
  clearUnsentSteering?: () => void;
  onFork?: (messageId: string) => Promise<void>;
  /** When provided, typing `@` in the input opens the context picker. */
  contextSearch?: (query: string) => Promise<ContextSuggestion[]>;
  composerAccessory?: (disabled: boolean) => ReactNode;
  /**
   * "rail" (default): the handoff's assistant rail. "agent": Cursor's agent
   * pane — chat title header, composer box with the model picker inside, the
   * composer at the top until the chat has messages.
   */
  variant?: "rail" | "agent";
  /** The surrounding window already identifies the assistant. */
  compactRail?: boolean;
  /** Agent variant: the conversation title shown in the header. */
  title?: string;
  /** Agent variant: extra header buttons (history, more…). */
  headerActions?: ReactNode;
  /** Agent variant: shown under the composer while the chat is empty (past chats). */
  emptyState?: ReactNode;
};

const KIND_ICON: Record<string, typeof FileText> = {
  file: FileText,
  folder: Folder,
  problems: AlertTriangle,
  terminal: SquareTerminal,
  "git-diff": GitBranch,
  note: StickyNote,
  code: Braces,
};

function PillIcon({ kind, size = 11 }: { kind: string; size?: number }) {
  const Icon = KIND_ICON[kind] ?? FileText;
  return <Icon size={size} />;
}

/** Receipts under a sent message — click to see exactly what was attached. */
function MessagePills({ pills }: { pills: ClaudeChatPill[] }) {
  const [expanded, setExpanded] = useState<number | null>(null);
  return (
    <div className="ot-pills">
      <div className="ot-pills-row">
        {pills.map((p, i) => (
          <button
            key={`${p.kind}-${i}`}
            type="button"
            className={`ot-pill${expanded === i ? " open" : ""}`}
            title={`${p.chars.toLocaleString()} chars attached${p.truncated ? " (truncated)" : ""}`}
            onClick={() => setExpanded(expanded === i ? null : i)}
          >
            <PillIcon kind={p.kind} />
            <span className="ot-pill-label">{p.label}</span>
            <span className="ot-pill-chars">
              {p.chars >= 1000 ? `${Math.round(p.chars / 1000)}k` : p.chars}
            </span>
          </button>
        ))}
      </div>
      {expanded !== null && pills[expanded] && (
        <pre className="ot-pill-preview">
          {pills[expanded].preview}
          {pills[expanded].chars > pills[expanded].preview.length ? "\n…" : ""}
        </pre>
      )}
    </div>
  );
}

/** The `@token` under the caret, if any. Exported for tests. */
export function detectAtToken(value: string, caret: number): { at: number; query: string } | null {
  const upto = value.slice(0, caret);
  const at = upto.lastIndexOf("@");
  if (at === -1) return null;
  if (at > 0 && !/[\s([{'"`]/.test(upto[at - 1]!)) return null;
  const query = upto.slice(at + 1);
  if (/\s/.test(query)) return null;
  return { at, query };
}

const MessageBody = memo(function MessageBody({
  content,
}: {
  content: ReactNode | string;
}) {
  if (typeof content !== "string") return <>{content}</>;
  return <ChatMarkdown text={content} />;
});

/** Brain-pass plan, rendered as a labeled collapsible block in the agent
 *  accent. Sits above the execution stream in a two-pass agent turn. */
function PlanningBlock({
  content,
  accent,
}: {
  content: ReactNode | string;
  accent: string;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="ot-plan-block" style={{ borderColor: `${accent}40` }}>
      <button
        type="button"
        className="ot-plan-head"
        style={{ color: accent }}
        onClick={() => setOpen((v) => !v)}
      >
        <Sparkles size={12} />
        <span>Planning</span>
        <span className="ot-plan-caret">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="ot-plan-body">
          <MessageBody content={content} />
        </div>
      )}
    </div>
  );
}

export function ClaudeChat(props: ClaudeChatProps) {
  const compactRail = props.compactRail === true;
  const {
    name,
    subtitle,
    accentColor,
    openingLine,
    suggestionChips,
    placeholder,
    disabledReason,
    messages,
    running,
    cost,
    onSend,
    onCancel,
    onNewChat,
  } = props;

  const [input, setInput] = useState("");
  const { unsentSteering, clearUnsentSteering } = props;
  const restoredSteering = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (unsentSteering && restoredSteering.current !== unsentSteering) {
      setInput(current => current ? `${unsentSteering}\n${current}` : unsentSteering);
    }
    restoredSteering.current = unsentSteering;
    if (unsentSteering) clearUnsentSteering?.();
  }, [unsentSteering, clearUnsentSteering]);
  const [sendError, setSendError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitInFlight = useRef(false);
  const lifetime = useRef(0);
  useEffect(() => () => { lifetime.current++; }, []);
  const [dragOver, setDragOver] = useState(false);
  const [chips, setChips] = useState<ContextChip[]>([]);
  const [picker, setPicker] = useState<{
    query: string;
    results: ContextSuggestion[];
    hi: number;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const inputElRef = useRef<HTMLTextAreaElement>(null);
  const searchSeq = useRef(0);

  const closePicker = () => { searchSeq.current++; setPicker(null); };

  const refreshPicker = (value: string, caret: number) => {
    if (!props.contextSearch) return;
    const tok = detectAtToken(value, caret);
    if (!tok) {
      closePicker();
      return;
    }
    const seq = ++searchSeq.current;
    setPicker((cur) => ({ query: tok.query, results: cur?.results ?? [], hi: 0 }));
    void props.contextSearch(tok.query).then((results) => {
      if (searchSeq.current !== seq) return;
      setPicker((cur) =>
        cur ? { query: tok.query, results, hi: Math.min(cur.hi, Math.max(0, results.length - 1)) } : cur,
      );
    }).catch(() => {
      if (searchSeq.current === seq) setPicker(null);
    });
  };

  const pickSuggestion = (s: ContextSuggestion) => {
    setChips((cur) =>
      cur.some((c) => c.kind === s.chip.kind && c.detail === s.chip.detail && c.label === s.chip.label)
        ? cur
        : [...cur, s.chip],
    );
    setInput((cur) => {
      const caret = inputElRef.current?.selectionStart ?? cur.length;
      const tok = detectAtToken(cur, caret);
      if (!tok) return cur;
      return cur.slice(0, tok.at) + cur.slice(caret);
    });
    closePicker();
    setTimeout(() => inputElRef.current?.focus(), 0);
  };

  // Append a `@<path>` reference to the input so the CLI streams the file
  // along with the next turn. Path-only — quoting handled by the user.
  const attachAssetPath = (path: string) => {
    const ref = `@${path}`;
    setInput((cur) => (cur ? `${cur.trimEnd()} ${ref} ` : `${ref} `));
  };

  // Finder/native drops are intercepted by Tauri before DOM `onDrop` fires —
  // they come through the orchestrator. Drop a file from Finder onto the
  // chat input and it gets attached as `@<abspath>` for the next turn, same
  // as the internal asset-drag-and-drop above.
  useFileDropZone(inputWrapRef, `claude-chat-input-${props.appId}`, (e) => {
    if (e.type === "enter") setDragOver(true);
    else if (e.type === "leave") setDragOver(false);
    else {
      setDragOver(false);
      for (const p of e.paths) attachAssetPath(p);
    }
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (!messages.length) followOutput.current = true;
    if (followOutput.current) el.scrollTop = el.scrollHeight;
  }, [messages, running]);

  const send = async (text?: string, savedChips?: ContextChip[]) => {
    const value = (text ?? input).trim();
    if (!value || running || disabledReason || submitInFlight.current) return false;
    const attached = savedChips ?? chips;
    const generation = lifetime.current;
    submitInFlight.current = true;
    setSubmitting(true);
    setSendError(null);
    followOutput.current = true;
    if (savedChips === undefined) {
      setInput("");
      setChips([]);
    }
    closePicker();
    try {
      return await onSend(value, attached.length > 0 ? attached : undefined) !== false;
    } catch (error) {
      if (generation === lifetime.current) {
        setSendError(error instanceof Error ? error.message : String(error));
        if (savedChips === undefined) {
          setInput((current) => current || value);
          setChips((current) => [...attached, ...current.filter(chip => !attached.some(item => item.id === chip.id))]);
        }
      }
      return false;
    } finally {
      submitInFlight.current = false;
      if (generation === lifetime.current) setSubmitting(false);
    }
  };
  const followUp = useAgentFollowUp({
    surface: props.appId,
    ownerId: props.sessionOwnerId,
    scope: props.sessionScope ?? "",
    waiting: !!running,
    ready: !submitting && !disabledReason,
    previousFailed: !running && !!(sendError || props.turnError),
    prepare: async () => props.persistFollowUpChat?.(true),
    send: async ({ text, attached }) => {
      if (!await send(text, attached ?? [])) return false;
      await props.persistFollowUpChat?.(false);
      return true;
    },
    restore: ({ text, attached = [] }, sameScope) => {
      setInput(current => current ? `${text}\n${current}` : text);
      if (sameScope) {
        setChips(current => [...attached, ...current.filter(chip => !attached.some(item => item.id === chip.id))]);
      }
    },
  });
  const queueDraft = async () => {
    if (!input.trim() || !await followUp.enqueue({ text: input.trim(), attached: chips })) return;
    setInput(current => current === input ? "" : current);
    setChips(current => current === chips ? [] : current);
    closePicker();
  };
  const steer = async () => {
    const text = input.trim();
    if (!text || chips.length || !props.onSteer) return;
    setInput("");
    setSendError(null);
    const generation = lifetime.current;
    try { await props.onSteer(text); }
    catch (error) {
      if (generation !== lifetime.current) return;
      setInput(current => current ? `${text}\n${current}` : text);
      setSendError(error instanceof Error ? error.message : String(error));
    }
  };
  const stop = () => {
    followUp.hold();
    onCancel?.();
  };

  const streaming = running && messages.some(m => m.role === "assistant" && m.pending && hasChatContent(m.content) && m.content !== "…");
  const activity = running && <div className="ot-ai-progress">
    <AiActivity state={props.fabricating ? "shaping" : streaming ? "composing" : "solving"}
      label={props.fabricating ? "Fabricating…" : streaming ? "responding" : "thinking"} />
  </div>;

  const agent = props.variant === "agent";
  const showOpening = messages.length === 0 && openingLine;
  const showSuggest = !!suggestionChips?.length && messages.length < 2;

  useLayoutEffect(() => {
    const el = inputElRef.current;
    if ((!agent && !compactRail) || !el) return;
    el.style.height = "auto";
    const border = el.offsetHeight - el.clientHeight;
    el.style.height = `${agent ? Math.min(el.scrollHeight, 220) : Math.min(el.scrollHeight + border, 110)}px`;
  }, [agent, compactRail, input]);

  const addAt = () => {
    const next = input && !/\s$/.test(input) ? `${input} @` : `${input}@`;
    setInput(next);
    refreshPicker(next, next.length);
    setTimeout(() => {
      const el = inputElRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
    }, 0);
  };

  function renderComposer() {
    return (
        <div
          ref={inputWrapRef}
          className={`ot-claude-input${agent ? " ot-agent-composer" : ""}${dragOver ? " drag-over" : ""}`}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(ASSET_DRAG_MIME)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            if (!dragOver) setDragOver(true);
          }}
          onDragLeave={(e) => {
            // Ignore inner-element transitions (e.g. enter the textarea).
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setDragOver(false);
          }}
          onDrop={(e) => {
            if (!e.dataTransfer.types.includes(ASSET_DRAG_MIME)) return;
            e.preventDefault();
            const path = e.dataTransfer.getData(ASSET_DRAG_MIME);
            if (path) attachAssetPath(path);
            setDragOver(false);
          }}
        >
          {picker && (
            <div className="ot-ctxpick">
              {picker.results.length === 0 ? (
                <div className="ot-ctxpick-empty">
                  {picker.query
                    ? "no matches"
                    : "type to search files, folders & notes"}
                </div>
              ) : (
                picker.results.map((s, i) => (
                  <button
                    key={`${s.kind}-${s.label}-${i}`}
                    type="button"
                    className={`ot-ctxpick-row${i === picker.hi ? " hi" : ""}`}
                    onMouseEnter={() =>
                      setPicker((cur) => (cur ? { ...cur, hi: i } : cur))
                    }
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickSuggestion(s);
                    }}
                  >
                    <PillIcon kind={s.kind} size={12} />
                    <span className="ot-ctxpick-label">{s.label}</span>
                    {s.detail && (
                      <span className="ot-ctxpick-detail">{s.detail}</span>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
          {chips.length > 0 && (
            <div className="ot-ctxchips">
              {chips.map((c) => (
                <span key={c.id} className="ot-ctxchip">
                  <PillIcon kind={c.kind} />
                  <span className="ot-ctxchip-label">{c.label}</span>
                  <button
                    type="button"
                    className="ot-ctxchip-x"
                    aria-label={`Remove ${c.label}`}
                    onClick={() =>
                      setChips((cur) => cur.filter((x) => x.id !== c.id))
                    }
                  >
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            ref={inputElRef}
            aria-label="Message"
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              refreshPicker(e.target.value, e.target.selectionStart ?? e.target.value.length);
            }}
            placeholder={
              disabledReason ??
              placeholder ??
              (props.contextSearch ? "Ask your AI… (@ to attach context)" : "Ask your AI…")
            }
            disabled={!!disabledReason || (running ? !props.sessionScope : submitting)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
              if (picker) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const dir = e.key === "ArrowDown" ? 1 : -1;
                  setPicker((cur) => {
                    if (!cur || cur.results.length === 0) return cur;
                    const n = cur.results.length;
                    return { ...cur, hi: (cur.hi + dir + n) % n };
                  });
                  return;
                }
                if ((e.key === "Enter" || e.key === "Tab") && picker.results[picker.hi]) {
                  e.preventDefault();
                  pickSuggestion(picker.results[picker.hi]!);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  closePicker();
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (!running) void send();
                else if (props.onSteer && !chips.length && !e.altKey) void steer();
                else void queueDraft();
              }
            }}
          />
          {agent ? (
            <div className="ot-agent-composer-foot">
              {props.contextSearch && (
                <button type="button" className="ot-agent-at" title="Add context (@)" aria-label="Add context" onClick={addAt} disabled={!!disabledReason || running || submitting}>
                  <AtSign size={13} />
                </button>
              )}
              <ModelSelect surface={props.appId} disabled={running || submitting} />
              <span className="ot-agent-composer-fill" />
              {running ? (
                <button type="button" className="send stop" onClick={stop} title="Stop (⌘.)" aria-label="Stop response">
                  <Square size={10} fill="currentColor" />
                </button>
              ) : (
                <button type="button" className="send" onClick={() => void send()} disabled={!input.trim() || !!disabledReason || submitting} title="Send (↵)" aria-label="Send message">
                  <ArrowUp size={14} />
                </button>
              )}
            </div>
          ) : (
            <>
          {running ? (
            <button
              type="button"
              className={compactRail ? "send stop" : "send"}
              style={compactRail ? undefined : {
                background: "rgba(var(--neon-magenta-rgb), 0.12)",
                color: "var(--neon-magenta)",
              }}
              onClick={stop}
              title="Cancel (⌘.)"
              aria-label="Stop response"
            >
              <StopCircle size={16} />
            </button>
          ) : (
            <button
              type="button"
              className="send"
              onClick={() => void send()}
              disabled={!input.trim() || !!disabledReason || submitting}
              title="Send (↵)"
              aria-label="Send message"
            >
              <Send size={14} />
            </button>
          )}
            </>
          )}
        </div>
    );
  }

  function renderNotices() {
    return (
      <>
        {running && props.queuedSteering && (
          <div className="ot-agent-notice ot-agent-follow-up" role="status">Instruction queued for the next step.</div>
        )}
        {running && props.sessionScope && input.trim() && (!followUp.item || props.onSteer && !chips.length) && (
          <div className="ot-agent-notice ot-agent-follow-up" role="status">
            {!followUp.item && (
              <button type="button" className="ui-button" disabled={!followUp.canQueue} onClick={() => void queueDraft()}>Queue follow-up</button>
            )}
            {props.onSteer && !chips.length && (
              <button type="button" className="ui-button" onClick={() => void steer()}>Steer next step</button>
            )}
          </div>
        )}
        <AgentFollowUpNotice followUp={followUp} />
        {sendError && (
          <div role="alert" className="ot-agent-notice error">
            Couldn’t send: {sendError}
          </div>
        )}
        {submitting && !running && <div role="status" className="ot-agent-notice">Preparing message…</div>}
      </>
    );
  }

  function renderSuggestions() {
    if (!showSuggest) return null;
    return (
      <div className="ot-claude-suggest">
        {suggestionChips!.map((s) => (
          <button type="button" key={s} className="chip" onClick={() => send(s)}>
            {s}
          </button>
        ))}
      </div>
    );
  }

  function renderMessages() {
    return messages.map((m) => {
      if (m.role === "assistant" && (!hasChatContent(m.content) || (m.pending && m.content === "…")) && !m.pills?.length && !m.editResult) return null;
      return (
        <div key={m.id} className={`ot-msg ${m.role}`}>
          {m.planning ? (
            <PlanningBlock content={m.content} accent={accentColor} />
          ) : (
            <MessageBody content={m.content} />
          )}
          {m.pills && m.pills.length > 0 && <MessagePills pills={m.pills} />}
          {m.editResult && <div className="ot-chat-edit-result">{m.editResult}</div>}
          {props.onFork && m.role === "assistant" && !m.pending && !running && !submitting && (
            <button type="button" className="ot-agent-icon" title="Start a branch from this reply"
              aria-label="Start a branch from this reply" onClick={() => {
                setSendError(null);
                void props.onFork?.(m.id).catch(error => setSendError(String(error)));
              }}>
              <GitBranch size={13} />
            </button>
          )}
        </div>
      );
    });
  }

  function renderAgent() {
    const empty = messages.length === 0;
    return (
      <aside className="ot-claude-rail agent" data-empty={empty || undefined}>
        <div className="ot-agent-head">
          <span className="ot-agent-title" title={props.title || "New Chat"}>{props.title || "New Chat"}</span>
          <div className="ot-agent-actions">
            {onNewChat && (
              <button
                type="button"
                className="ot-agent-icon"
                onClick={() => { setSendError(null); onNewChat(); }}
                disabled={running || submitting}
                title="New chat"
                aria-label="New chat"
              >
                <Plus size={15} />
              </button>
            )}
            {props.headerActions}
          </div>
        </div>
        {empty ? (
          <div className="ot-agent-start scroll">
            {renderComposer()}
            {renderNotices()}
            {props.composerAccessory?.(!!running || submitting)}
            <div className="ot-agent-intro">{openingLine ?? "Ready when you are."}</div>
            {renderSuggestions()}
            {props.emptyState}
          </div>
        ) : (
          <>
            <div ref={scrollRef} className="ot-claude-messages scroll" onScroll={(e) => {
              const el = e.currentTarget;
              followOutput.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            }}>
              {renderMessages()}
              {activity}
            </div>
            {renderSuggestions()}
            {props.composerAccessory?.(!!running || submitting)}
            {renderNotices()}
            <div className="ot-agent-dock">{renderComposer()}</div>
          </>
        )}
        {typeof cost === "number" && cost > 0 ? (
          <div className="ot-claude-cost" title="Estimated chat cost">Est. ${cost.toFixed(4)}</div>
        ) : null}
      </aside>
    );
  }

  if (agent) return renderAgent();

  const railSuggestions = showSuggest && (
    <div className="ot-claude-suggest">
      {suggestionChips!.map((s) => (
        <button
          type="button"
          key={s}
          className="chip"
          style={compactRail ? undefined : {
            background: `${accentColor}10`,
            borderColor: `${accentColor}40`,
            color: accentColor,
          }}
          onClick={() => send(s)}
        >
          {s}
        </button>
      ))}
    </div>
  );

  return (
    <aside className="ot-claude-rail">
      <div className={compactRail ? "ot-claude-header ot-claude-model-row" : "ot-claude-header"}>
        {compactRail ? <span className="ot-claude-model-label">AI model</span> : <>
          <OrionOrb size={24} accent={accentColor} state={streaming ? "composing" : running ? "solving" : submitting ? "connecting" : "idle"} />
          <div className="ot-claude-identity">
            <div className="ot-claude-name">{name}</div>
            <div className="ot-claude-sub">{subtitle}</div>
          </div>
        </>}
        <ModelSelect surface={props.appId} disabled={running || submitting} />
        {onNewChat ? (
          <button
            type="button"
            onClick={() => { setSendError(null); onNewChat?.(); }}
            disabled={running || submitting}
            title="New chat"
            aria-label="New chat"
            className="ot-claude-action"
            style={compactRail ? undefined : {
              background: "none",
              border: 0,
              color: "var(--t-tertiary)",
              cursor: "pointer",
              padding: 4,
            }}
          >
            <Plus size={14} />
          </button>
        ) : (
          <MoreHorizontal className="ot-claude-action" size={14} color="var(--t-tertiary)" />
        )}
      </div>

      <div ref={scrollRef} className="ot-claude-messages scroll" onScroll={(e) => {
        const el = e.currentTarget;
        followOutput.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
      }}>
        {!compactRail && messages.length === 0 && !openingLine && (
          <div className="ot-claude-empty">
            <div className="sparkle">
              <OrionOrb size={42} accent={accentColor} />
            </div>
            <div>Ready when you are.</div>
          </div>
        )}
        {showOpening && (compactRail
          ? <p className="ot-claude-intro">{openingLine}</p>
          : <div className="ot-msg assistant">{openingLine}</div>)}
        {messages.map((m) => {
          if (m.role === "assistant" && (!hasChatContent(m.content) || (m.pending && m.content === "…")) && !m.pills?.length && !m.editResult) return null;
          const userStyle =
            !compactRail && m.role === "user"
              ? {
                  background: `${accentColor}1a`,
                  border: `1px solid ${accentColor}40`,
                }
              : undefined;
          return (
            <div
              key={m.id}
              className={`ot-msg ${m.role}`}
              style={userStyle}
            >
              {m.planning ? (
                <PlanningBlock content={m.content} accent={accentColor} />
              ) : (
                <MessageBody content={m.content} />
              )}
              {m.pills && m.pills.length > 0 && <MessagePills pills={m.pills} />}
              {m.editResult && <div className="ot-chat-edit-result">{m.editResult}</div>}
            </div>
          );
        })}
        {activity}
        {compactRail && railSuggestions}
      </div>

      {!compactRail && railSuggestions}

      {props.composerAccessory?.(!!running || submitting)}
      {renderNotices()}
      {renderComposer()}
      {typeof cost === "number" && cost > 0 ? (
        <div className="ot-claude-cost" title="Estimated chat cost">Est. ${cost.toFixed(4)}</div>
      ) : null}
    </aside>
  );
}
