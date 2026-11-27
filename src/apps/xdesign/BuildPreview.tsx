import { type ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { lastAppChatPrompt, useAppChat } from "@/store/appChatStore";
import { decodeGenerationTarget } from "./designGenerationRecovery";
import "./buildPreview.css";

export function useBuildTurn() {
  const thread = useAppChat(state => state.threads.xdesign);
  if (!thread.running || !thread.pendingAssistantId) return null;
  const prompt = lastAppChatPrompt(thread.messages);
  const reply = thread.messages.at(-1);
  const target = decodeGenerationTarget(prompt?.recoveryGeneration);
  if (!prompt?.recoveryCanvas || reply?.id !== thread.pendingAssistantId) return null;
  return { canvas: prompt.recoveryCanvas, target, content: reply.content };
}

export function BuildStatus({ label, detail, setting, children }: { label: string; detail?: string | null; setting?: string | null; children?: ReactNode }) {
  return <div className="xd-build-status" role="status" aria-live="polite" aria-atomic="true">
    <Sparkles size={14} aria-hidden="true" />
    <div><strong>{label}</strong>{detail && <small>{detail}</small>}</div>
    {setting && <span className="xd-build-setting"><BuildPointer x={0} y={-4} secondary />{setting}</span>}
    {children}
  </div>;
}

export function BuildPointer({ x, y, secondary = false }: { x: number; y: number; secondary?: boolean }) {
  return <span aria-hidden="true" className="xd-build-pointer" data-secondary={secondary || undefined}
    style={{ transform: `translate3d(${x}px, ${y}px, 0)` }}>
    <svg viewBox="0 0 18 20" width="18" height="20">
      <path d="M2 1 15 12 9 12 7 18Z" />
    </svg>
  </span>;
}
