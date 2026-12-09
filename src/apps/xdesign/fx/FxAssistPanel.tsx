/**
 * FX Assist panel — chat transcript + input over the stage. Tool calls
 * render as chips so you can watch the agent build the scene live.
 */

import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GitBranch, GripHorizontal, Sparkles, X, Trash2, Check, TriangleAlert, StopCircle } from "lucide-react";
import { AiActivity, OrionOrb } from "@/components/effects/OrionOrb";
import { useFxAssist } from "./fxAssist";
import { FX_PROMPT_LIMIT } from "./fxAssistThread";
import { ModelSelect } from "@/components/ModelSelect";
import { useAgentFollowUp } from "@/features/agents/useAgentFollowUp";
import { AgentFollowUpNotice } from "@/features/agents/AgentFollowUpNotice";
import { toast } from "@/store/toastStore";
import { useAssistantDrag, type AssistantPosition } from "@/lib/useAssistantDrag";
import { WindowOcclusionContext } from "@/shell/WindowOcclusionContext";

let lastPosition: AssistantPosition | null = null;

export function FxAssistPanel() {
  const occluded = useContext(WindowOcclusionContext);
  const open = useFxAssist((s) => s.open) && !occluded;
  const busy = useFxAssist((s) => s.busy);
  const fabricating = useFxAssist((s) => s.fabricating);
  const items = useFxAssist((s) => s.items);
  const streaming = useFxAssist((s) => s.streaming);
  const scope = useFxAssist((s) => s.scope);
  const branchId = useFxAssist((s) => s.branchId);
  const branches = useFxAssist((s) => s.branches);
  const branching = useFxAssist((s) => s.branching);
  const loading = useFxAssist((s) => s.loading);
  const error = useFxAssist((s) => s.error);
  const lastTurnFailed = useFxAssist((s) => s.lastTurnFailed);
  const canResume = useFxAssist((s) => s.canResume);
  const steeringReady = useFxAssist((s) => s.steeringReady);
  const queuedSteering = useFxAssist((s) => s.queuedSteering);
  const unsentSteering = useFxAssist((s) => s.unsentSteering);
  const unavailable = loading || !!error || !scope || branching;
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(lastPosition);
  const drag = useAssistantDrag(panelRef, next => {
    lastPosition = next;
    setPosition(next);
  });

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items, streaming, fabricating]);
  useEffect(() => setDraft(""), [scope]);
  useEffect(() => {
    if (!unsentSteering) return;
    const text = useFxAssist.getState().takeUnsentSteering();
    if (text) setDraft(current => current ? `${text}\n${current}` : text);
  }, [unsentSteering]);

  const followUp = useAgentFollowUp({
    surface: "fx",
    ownerId: scope,
    scope: scope ?? "",
    waiting: busy,
    ready: !unavailable,
    visible: open,
    previousFailed: !!error || lastTurnFailed,
    send: async ({ text }) => {
      const assist = useFxAssist.getState();
      return assist.scope === scope && assist.send(text);
    },
    restore: ({ text }) => setDraft(current => current ? `${text}\n${current}` : text),
  });

  if (!open) return null;

  const send = async () => {
    const p = draft.trim();
    if (!p || unavailable) return;
    if (busy) {
      if (await followUp.enqueue({ text: p })) setDraft(current => current === draft ? "" : current);
      return;
    }
    setDraft("");
    void useFxAssist.getState().send(p);
  };

  return createPortal(
    <div className="xd-fx-assist" ref={panelRef} style={position ? { ...position, right: "auto", bottom: "auto" } : undefined}>
      <div className="xd-fx-assist-head">
        <div className="xd-fx-assist-title xd-assistant-grip" role="group" aria-label="Move FX Assist" {...drag}>
          <GripHorizontal size={15} aria-hidden="true" />
          <OrionOrb size={22} accent="var(--ui-accent)" state="idle" /> FX Assist
        </div>
        <span className="xd-fx-assist-actions">
          {busy && <button type="button" onClick={() => { followUp.hold(); useFxAssist.getState().cancel(); }} title="Stop" aria-label="Stop response"><StopCircle size={13} /></button>}
          <button
            type="button"
            onClick={() => {
              followUp.hold();
              void followUp.discard().then(discarded => {
                if (discarded && useFxAssist.getState().scope === scope) useFxAssist.getState().clear();
              });
            }}
            title="Clear conversation"
            aria-label="Clear conversation"
            disabled={busy || loading || !items.length || error === "load" || followUp.item === undefined || followUp.working}
          >
            <Trash2 size={12} />
          </button>
          <button
            type="button"
            onClick={() => useFxAssist.getState().setOpen(false)}
            aria-label="Close"
          >
            <X size={13} />
          </button>
        </span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "8px 12px" }}><ModelSelect surface="fx" disabled={busy} /></div>
      {branches.length > 0 && (
        <label className="xd-fx-assist-conversations">
          <span>Conversation</span>
          <select value={branchId ?? ""} disabled={busy || branching || loading}
            onChange={e => useFxAssist.getState().openBranch(e.target.value || undefined)}>
            <option value="">Original conversation</option>
            {branches.map((branch, i) => <option key={branch.id} value={branch.id}>{i + 1} · {branch.title}</option>)}
          </select>
        </label>
      )}
      <div className="xd-fx-assist-list" ref={listRef}>
        {loading && <p className="xd-fx-assist-msg assistant" role="status">Loading conversation…</p>}
        {error && <div className="xd-fx-assist-empty" role="alert">
          <p>{error === "load" ? "Could not load the saved conversation." : "Could not save the conversation. Your messages are still open here."}</p>
          <button type="button" onClick={() => useFxAssist.getState().retry()}>Retry</button>
        </div>}
        {canResume && !unavailable && !busy && <div className="xd-fx-assist-empty">
          <button type="button" onClick={() => void useFxAssist.getState().resumeSaved()}>Resume saved run</button>
        </div>}
        {items.map((it, i) =>
          it.kind === "tool" ? (
            <div key={i} className={`xd-fx-assist-chip${it.ok ? "" : " err"}`}>
              {it.ok ? <Check size={10} /> : <TriangleAlert size={10} />} {it.label}
            </div>
          ) : (
            <div key={i} className={`xd-fx-assist-msg ${it.kind === "note" ? "assistant" : it.kind === "steering" ? "user" : it.kind}`}>
              {it.kind === "steering" ? `Steering · ${it.text}` : it.text}
              {it.editResult && <div className="ot-chat-edit-result">{it.editResult}</div>}
              {it.kind === "assistant" && it.text.trim() && !busy && !unavailable && (
                <div className="xd-fx-assist-actions xd-fx-assist-reply-actions">
                  <button type="button" title="Branch from this reply" aria-label="Branch from this reply"
                    onClick={() => void useFxAssist.getState().forkFrom(i).catch(error =>
                      toast.error("Could not branch the conversation", { body: String(error) }))}>
                    <GitBranch size={13} />
                  </button>
                </div>
              )}
            </div>
          ),
        )}
        {streaming && <div className="xd-fx-assist-msg assistant">{streaming}</div>}
        {busy && (
          <div className="xd-fx-assist-busy">
            <AiActivity label={fabricating ? "Fabricating…" : streaming ? "responding" : "thinking"}
              state={fabricating ? "shaping" : streaming ? "composing" : "solving"} />
          </div>
        )}
      </div>
      <AgentFollowUpNotice followUp={followUp} />
      {steeringReady && (draft.trim() || queuedSteering) && <div className="ot-agent-notice ot-agent-follow-up">
        {queuedSteering ? <span role="status">Waiting for the next step…</span>
          : <button type="button" className="ui-button" onClick={async () => {
            if (await useFxAssist.getState().steer(draft.trim()) && useFxAssist.getState().scope === scope) {
              setDraft(current => current === draft ? "" : current);
            }
          }}>Steer this run</button>}
      </div>}
      <div className="xd-fx-assist-input">
        <input
          type="text"
          aria-label="FX prompt"
          placeholder={busy ? "Queue a follow-up…" : "Describe an edit to this scene…"}
          value={draft}
          disabled={unavailable}
          maxLength={FX_PROMPT_LIMIT}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) void send();
          }}
        />
        <button type="button" disabled={unavailable || !draft.trim() || (busy && !followUp.canQueue)} onClick={() => void send()} aria-label={busy ? "Queue follow-up" : "Send"}>
          <Sparkles size={13} />
        </button>
      </div>
    </div>,
    document.body,
  );
}
