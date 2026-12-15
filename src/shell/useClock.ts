import { useSyncExternalStore } from "react";

let now = new Date();
const listeners = new Set<() => void>();
let interval: ReturnType<typeof setInterval> | null = null;

function tick() {
  now = new Date();
  for (const listener of listeners) listener();
}

function syncClock() {
  if (interval !== null) clearInterval(interval);
  interval = null;
  if (document.hidden || !listeners.size) return;
  tick();
  interval = setInterval(tick, 1000);
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  if (listeners.size === 1) {
    document.addEventListener("visibilitychange", syncClock);
    syncClock();
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      document.removeEventListener("visibilitychange", syncClock);
      syncClock();
    }
  };
}

function getSnapshot(): Date {
  return now;
}

export function useClock(): Date {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
