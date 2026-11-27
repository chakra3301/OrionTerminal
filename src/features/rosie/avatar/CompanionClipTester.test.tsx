// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { CompanionClipTester } from "./CompanionClipTester";
import { useCompanionDebug } from "./companionDebugStore";

const roots: ReturnType<typeof createRoot>[] = [];
afterEach(() => {
  act(() => { for (const root of roots.splice(0)) root.unmount(); });
  document.body.replaceChildren(); vi.useRealTimers();
  useCompanionDebug.setState({ testMode: false, names: [], index: 0, finished: false, replayNonce: 0, durations: {} });
});

it("Auto waits for actual playback completion, including clips longer than 3.5 seconds", () => {
  vi.useFakeTimers();
  useCompanionDebug.setState({ testMode: true, names: ["Long", "Short"], durations: { Long: 16.6, Short: 2 }, index: 0, finished: false });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host); roots.push(root);
  act(() => root.render(<CompanionClipTester />));
  const auto = host.querySelector<HTMLButtonElement>('button[title="Auto-advance through clips"]')!;
  act(() => auto.click());
  act(() => vi.advanceTimersByTime(20_000));
  expect(useCompanionDebug.getState().index).toBe(0);
  act(() => useCompanionDebug.getState().setFinished(true));
  act(() => vi.advanceTimersByTime(600));
  expect(useCompanionDebug.getState().index).toBe(1);
  expect(useCompanionDebug.getState().finished).toBe(false);
});

it("Replay restarts the same clip and clears its completed status", () => {
  useCompanionDebug.setState({ testMode: true, names: ["Wave"], index: 0, finished: true, replayNonce: 0 });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host); roots.push(root);
  act(() => root.render(<CompanionClipTester />));
  act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Replay clip"]')!.click());
  expect(useCompanionDebug.getState()).toMatchObject({ index: 0, finished: false, replayNonce: 1 });
});
