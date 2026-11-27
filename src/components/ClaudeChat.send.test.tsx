import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClaudeChat } from "./ClaudeChat";
import type { FollowUpOwner, SavedFollowUp } from "@/features/agents/agentFollowUpStorage";

const { rows, save, claim, ownerKey } = vi.hoisted(() => ({
  rows: new Map<string, SavedFollowUp>(),
  save: vi.fn(),
  claim: vi.fn(),
  ownerKey: (owner: FollowUpOwner) => JSON.stringify([owner.surface, owner.ownerId]),
}));
vi.mock("@/features/agents/agentFollowUpStorage", () => ({
  readFollowUp: async (owner: FollowUpOwner) => rows.get(ownerKey(owner)) ?? null,
  saveFollowUp: save,
  changeFollowUpState: claim,
  deleteFollowUp: async (item: SavedFollowUp) => {
    const existing = rows.get(ownerKey(item));
    return existing?.id === item.id && existing.state === item.state && rows.delete(ownerKey(item));
  },
}));

vi.mock("@/lib/fileDrop", () => ({ useFileDropZone: vi.fn() }));
vi.mock("@/components/ModelSelect", () => ({
  ModelSelect: ({ disabled }: { disabled?: boolean }) => <button data-testid="model" disabled={disabled}>Model</button>,
}));
vi.mock("@/components/effects/OrionOrb", () => ({
  OrionOrb: () => null,
  AiActivity: () => null,
}));

let host: HTMLDivElement;
let root: Root;
const onNewChat = vi.fn();
function render(onSend: (text: string) => Promise<void | boolean>, options?: Partial<Parameters<typeof ClaudeChat>[0]>) {
  root.render(<ClaudeChat appId="orion" name="Assistant" subtitle="Test" accentColor="#00e0ff"
    systemPrompt="" messages={[]} suggestionChips={["Test prompt"]} onSend={onSend} onNewChat={onNewChat} {...options} />);
}
function suggestion() { return host.querySelector<HTMLButtonElement>(".chip")!; }
function setDraft(value: string) {
  const input = host.querySelector("textarea")!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
function findButton(label: string) {
  return [...host.querySelectorAll("button")].find(button => button.textContent?.trim() === label);
}
function clickButton(label: string) { findButton(label)!.click(); }
const thread = { sessionScope: "chat-one", sessionOwnerId: "saved-chat" };
const rowKey = ownerKey({ surface: "orion", ownerId: thread.sessionOwnerId });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  onNewChat.mockReset();
  rows.clear();
  save.mockReset().mockImplementation(async (item: SavedFollowUp) => {
    const key = ownerKey(item);
    if (rows.has(key)) return false;
    rows.set(key, item);
    return true;
  });
  claim.mockReset().mockImplementation(async (item: SavedFollowUp, state: SavedFollowUp["state"]) => {
    const key = ownerKey(item);
    const existing = rows.get(key);
    if (existing?.id !== item.id || existing.state !== item.state) return false;
    rows.set(key, { ...item, state });
    return true;
  });
});

describe("active agent controls", () => {
  it("sends a queued follow-up once the current turn ends", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    await act(async () => render(send, { ...thread, running: true }));
    await act(async () => setDraft("Compare before applying"));
    await act(async () => clickButton("Queue follow-up"));
    expect(host.textContent).toContain("Queued · Compare before applying");
    expect(rows.get(rowKey)?.message.text).toBe("Compare before applying");
    expect(host.querySelector("textarea")?.value).toBe("");
    expect(send).not.toHaveBeenCalled();
    await act(async () => render(send, { ...thread, running: false }));
    expect(send).toHaveBeenCalledExactlyOnceWith("Compare before applying", undefined);
    expect(rows.has(rowKey)).toBe(false);
  });

  it("holds the follow-up for the original workspace or after the current run fails", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    await act(async () => render(send, { ...thread, running: true }));
    await act(async () => setDraft("Check the selected file"));
    await act(async () => clickButton("Queue follow-up"));
    await act(async () => render(send, { ...thread, sessionScope: "chat-two" }));
    expect(host.textContent).toContain("Workspace changed · Check the selected file");
    expect(findButton("Send follow-up")).toBeUndefined();
    await act(async () => render(send, { ...thread, turnError: "Offline" }));
    expect(send).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Saved follow-up · Check the selected file");
    await act(async () => clickButton("Edit follow-up"));
    expect(host.querySelector("textarea")?.value).toBe("Check the selected file");
    expect(rows.has(rowKey)).toBe(false);
  });

  it("holds a failed turn's queued follow-up even without a workspace change", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    await act(async () => render(send, { ...thread, running: true }));
    await act(async () => setDraft("Follow up"));
    await act(async () => clickButton("Queue follow-up"));
    await act(async () => render(send, { ...thread, running: false, turnError: "Offline" }));
    expect(host.textContent).toContain("Saved follow-up · Follow up");
    expect(send).not.toHaveBeenCalled();
  });

  it.each(["queued", "sending"] as const)("recovers a %s follow-up after reopening the conversation", async state => {
    const send = vi.fn().mockResolvedValue(undefined);
    await act(async () => render(send, { ...thread, running: true }));
    await act(async () => setDraft("Revisit this"));
    await act(async () => clickButton("Queue follow-up"));
    await act(async () => root.unmount());
    const saved = rows.get(rowKey)!;
    rows.set(rowKey, { ...saved, state });
    root = createRoot(host);

    await act(async () => render(send, { ...thread, sessionOwnerId: "different-chat" }));
    expect(host.textContent).not.toContain("Revisit this");
    await act(async () => render(send, thread));
    expect(send).not.toHaveBeenCalled();
    if (state === "sending") {
      expect(host.textContent).toContain("Delivery uncertain · Revisit this");
      expect(findButton("Send follow-up")).toBeUndefined();
      await act(async () => clickButton("Review follow-up"));
      expect(host.querySelector("textarea")?.value).toBe("Revisit this");
      expect(send).not.toHaveBeenCalled();
    } else {
      expect(host.textContent).toContain("Saved follow-up · Revisit this");
      await act(async () => clickButton("Send follow-up"));
      expect(send).toHaveBeenCalledExactlyOnceWith("Revisit this", undefined);
    }
    expect(rows.has(rowKey)).toBe(false);
  });

  it("keeps the draft in the composer on a database failure", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    save.mockRejectedValueOnce(new Error("disk full"));
    await act(async () => render(send, { ...thread, running: true }));
    await act(async () => setDraft("Hold onto this"));
    await act(async () => clickButton("Queue follow-up"));
    expect(host.querySelector("textarea")?.value).toBe("Hold onto this");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Couldn’t save the follow-up");
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps an uncertain delivery when the accepted request cannot be saved", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const persist = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("disk full"));
    await act(async () => render(send, { ...thread, running: true, persistFollowUpChat: persist }));
    await act(async () => setDraft("Save this sent request"));
    await act(async () => clickButton("Queue follow-up"));
    await act(async () => render(send, { ...thread, persistFollowUpChat: persist }));
    expect(send).toHaveBeenCalledOnce();
    expect(persist.mock.calls).toEqual([[true], [false]]);
    expect(rows.get(rowKey)?.state).toBe("sending");
    await act(async () => clickButton("Retry"));
    expect(host.textContent).toContain("Delivery uncertain");
    expect(findButton("Send follow-up")).toBeUndefined();
  });

  it("releases a queued claim if the workspace changes during the database write", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const claimNow = claim.getMockImplementation()!;
    claim.mockImplementationOnce(async (item, state) => {
      const accepted = await claimNow(item, state);
      await wait;
      return accepted;
    });
    await act(async () => render(send, { ...thread, running: true }));
    await act(async () => setDraft("Only here"));
    await act(async () => clickButton("Queue follow-up"));
    await act(async () => render(send, thread));
    expect(rows.get(rowKey)?.state).toBe("sending");
    await act(async () => render(send, { ...thread, sessionScope: "another-workspace" }));
    await act(async () => release());
    expect(send).not.toHaveBeenCalled();
    expect(rows.get(rowKey)?.state).toBe("queued");
  });

  it("passes live steering to the current run instead of starting a second turn", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const steer = vi.fn().mockResolvedValue(undefined);
    await act(async () => render(send, { ...thread, variant: "agent", running: true, onSteer: steer }));
    await act(async () => setDraft("Follow up"));
    await act(async () => clickButton("Queue follow-up"));
    await act(async () => setDraft("Read only"));
    await act(async () => clickButton("Steer next step"));
    expect(steer).toHaveBeenCalledExactlyOnceWith("Read only");
    expect(send).not.toHaveBeenCalled();
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("chat send failures", () => {
  it("shows rejection, restores the draft, and clears the error on successful retry", async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error("Subscription login required")).mockResolvedValue(undefined);
    await act(async () => render(send));
    await act(async () => suggestion().click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Subscription login required");
    expect(host.querySelector("textarea")?.value).toBe("Test prompt");
    expect(host.querySelector("textarea")?.disabled).toBe(false);
    await act(async () => host.querySelector<HTMLButtonElement>('.send')!.click());
    expect(send).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector("textarea")?.value).toBe("");
  });

  it("prevents duplicate submissions and model/new-chat changes during preparation", async () => {
    let reject!: (error: Error) => void;
    const send = vi.fn(() => new Promise<void>((_, no) => { reject = no; }));
    await act(async () => render(send));
    await act(async () => { suggestion().click(); suggestion().click(); });
    expect(send).toHaveBeenCalledTimes(1);
    expect(host.querySelector<HTMLButtonElement>('[data-testid="model"]')?.disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>('[title="New chat"]')?.disabled).toBe(true);
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Preparing message…");
    await act(async () => reject(new Error("Offline")));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Offline");
    expect(host.querySelector<HTMLButtonElement>('[data-testid="model"]')?.disabled).toBe(false);
    await act(async () => host.querySelector<HTMLButtonElement>('[title="New chat"]')!.click());
    expect(onNewChat).toHaveBeenCalledOnce();
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
