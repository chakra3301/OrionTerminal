import { create } from "zustand";

/**
 * Clip-test mode: steps the companion through every animation clip (by name) so
 * the user can eyeball each one and decide the event mapping. Toggled via the
 * `companion.clipTest` command; the current character registers its clips on load.
 */
type CompanionDebugState = {
  testMode: boolean;
  index: number;
  names: string[];
  durations: Record<string, number>;
  replayNonce: number;
  finished: boolean;
  setFinished: (finished: boolean) => void;
  setNames: (names: string[], durations?: Record<string, number>) => void;
  replay: () => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
};

export const useCompanionDebug = create<CompanionDebugState>((set) => ({
  testMode: false,
  index: 0,
  names: [],
  durations: {},
  replayNonce: 0,
  finished: false,
  setFinished: (finished) => set({ finished }),
  setNames: (names, durations = {}) => set({ names, durations, index: 0, finished: false }),
  replay: () => set((s) => ({ replayNonce: s.replayNonce + 1, finished: false })),
  toggle: () => set((s) => ({ testMode: !s.testMode, replayNonce: s.replayNonce + 1, finished: false })),
  next: () =>
    set((s) => ({
      index: s.names.length ? (s.index + 1) % s.names.length : 0,
      finished: false,
    })),
  prev: () =>
    set((s) => ({
      index: s.names.length ? (s.index - 1 + s.names.length) % s.names.length : 0,
      finished: false,
    })),
}));
