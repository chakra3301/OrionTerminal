import { create } from "zustand";
import { ulid } from "ulid";
import type { SavedCliConnector } from "@/features/agents/agentTypes";

export type TextBlock = { type: "text"; text: string };
export type ToolUseBlock = {
  type: "tool_use";
  id: string;
  name: string;
  input: unknown;
  result?: { content: unknown; isError?: boolean };
};
export type ContentBlock = TextBlock | ToolUseBlock;

/** Receipt for an @-context attachment — what the AI actually saw. */
export type MessagePill = {
  kind: string;
  label: string;
  chars: number;
  truncated: boolean;
  preview: string;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  blocks: ContentBlock[];
  createdAt: number;
  pending?: boolean;
  planning?: boolean;
  steering?: boolean;
  checkpointTurnId?: string;
  pills?: MessagePill[];
};

export type Chat = {
  id: string;
  title: string;
  sessionId: string | null;
  projectId: string | null;
  messages: ChatMessage[];
  totalCostUsd: number;
  createdAt: number;
  updatedAt: number;
  interrupted?: { toolsFinished: number; toolInFlight: string | null; resumeTurnId?: string; resumeConnector?: SavedCliConnector };
};

type ChatState = {
  active: Chat | null;
  panelOpen: boolean;
  running: boolean;
  steeringReady: boolean;
  turnError: string | null;
  pendingAssistantId: string | null;

  togglePanel: () => void;
  setPanelOpen: (open: boolean) => void;

  newChat: (projectId: string | null) => Chat;
  setActive: (chat: Chat | null) => void;

  appendUserMessage: (text: string, pills?: MessagePill[]) => void;
  onAssistantBlocks: (blocks: ContentBlock[], roundId?: string) => void;
  appendSteering: (text: string) => void;
  onToolResult: (
    toolUseId: string,
    result: { content: unknown; isError?: boolean },
    roundId?: string,
  ) => void;
  finishTurn: (checkpointTurnId?: string, awaitingExit?: boolean) => void;
  sealPlanningTurn: () => string;
  setSessionId: (sid: string) => void;
  addCost: (usd: number) => void;
  setRunning: (running: boolean) => void;
};

function newMessage(
  role: ChatMessage["role"],
  blocks: ContentBlock[] = [],
): ChatMessage {
  return {
    id: ulid(),
    role,
    blocks,
    createdAt: Date.now(),
  };
}

export const useChatStore = create<ChatState>((set, get) => ({
  active: null,
  panelOpen: true,
  running: false,
  steeringReady: false,
  turnError: null,
  pendingAssistantId: null,

  togglePanel: () => set((s) => ({ panelOpen: !s.panelOpen })),
  setPanelOpen: (open) => set({ panelOpen: open }),

  newChat: (projectId) => {
    const now = Date.now();
    const chat: Chat = {
      id: ulid(),
      title: "New chat",
      sessionId: null,
      projectId,
      messages: [],
      totalCostUsd: 0,
      createdAt: now,
      updatedAt: now,
    };
    set({ active: chat, panelOpen: true, pendingAssistantId: null, turnError: null });
    return chat;
  },

  setActive: (chat) =>
    set({ active: chat, pendingAssistantId: null, running: false, steeringReady: false, turnError: null }),

  appendUserMessage: (text, pills) =>
    set((s) => {
      if (!s.active) return s;
      const msg = {
        ...newMessage("user", [{ type: "text", text } as ContentBlock]),
        ...(pills && pills.length > 0 ? { pills } : {}),
      };
      return {
        active: {
          ...s.active,
          interrupted: undefined,
          messages: [...s.active.messages, msg],
          updatedAt: Date.now(),
          title:
            s.active.messages.length === 0 ? text.slice(0, 60) : s.active.title,
        },
      };
    }),

  onAssistantBlocks: (blocks, roundId) =>
    set((s) => {
      if (!s.active) return s;
      const { pendingAssistantId: previous, active } = s;
      const id = roundId ?? previous ?? ulid();
      const messages = active.messages.map((m) =>
        m.id === id ? { ...m, blocks } : m.id === previous ? { ...m, pending: false } : m,
      );
      if (id !== previous && !messages.some(m => m.id === id)) {
        messages.push({ ...newMessage("assistant", blocks), id, pending: true });
      }
      return {
        pendingAssistantId: id,
        active: {
          ...active, messages,
          updatedAt: Date.now(),
        },
      };
    }),

  appendSteering: (text) =>
    set((s) => s.active ? {
      pendingAssistantId: null,
      active: {
        ...s.active,
        messages: [
          ...s.active.messages.map(m => m.id === s.pendingAssistantId ? { ...m, pending: false } : m),
          { ...newMessage("user", [{ type: "text", text }]), steering: true },
        ],
        updatedAt: Date.now(),
      },
    } : s),

  onToolResult: (toolUseId, result, roundId) =>
    set((s) => {
      if (!s.active) return s;
      return {
        active: {
          ...s.active,
          messages: s.active.messages.map((m) => roundId && m.id !== roundId ? m : ({
            ...m,
            blocks: m.blocks.map((b) =>
              b.type === "tool_use" && b.id === toolUseId
                ? { ...b, result }
                : b,
            ),
          })),
          updatedAt: Date.now(),
        },
      };
    }),

  finishTurn: (checkpointTurnId, awaitingExit = false) =>
    set((s) => {
      if (!s.active) return s;
      const id = s.pendingAssistantId;
      return {
        pendingAssistantId: null,
        running: awaitingExit && s.running,
        steeringReady: false,
        active: {
          ...s.active,
          ...(checkpointTurnId ? { interrupted: undefined } : {}),
          messages: s.active.messages.map((m) =>
            m.id === id ? { ...m, pending: false, checkpointTurnId } : m,
          ),
          updatedAt: Date.now(),
        },
      };
    }),

  sealPlanningTurn: () => {
    const s = get();
    if (!s.active) return "";
    const id = s.pendingAssistantId;
    if (!id) return "";
    const msg = s.active.messages.find((m) => m.id === id);
    const text = msg
      ? msg.blocks
          .filter((b): b is TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("")
      : "";
    set({
      pendingAssistantId: null, // running stays true — the Action pass continues
      active: {
        ...s.active,
        messages: s.active.messages.map((m) =>
          m.id === id ? { ...m, pending: false, planning: true } : m,
        ),
        updatedAt: Date.now(),
      },
    });
    return text;
  },

  setSessionId: (sid) =>
    set((s) =>
      s.active ? { active: { ...s.active, sessionId: sid } } : s,
    ),

  addCost: (usd) =>
    set((s) =>
      s.active
        ? {
            active: { ...s.active, totalCostUsd: s.active.totalCostUsd + usd },
          }
        : s,
    ),

  setRunning: (running) => set(running ? { running, turnError: null } : { running, steeringReady: false }),
}));
