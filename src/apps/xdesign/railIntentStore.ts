import { create } from "zustand";

// Project starters provide context for a bare brief. They never lock the composer.
export type RailIntentMode = "open" | "webpage" | "deck" | "motion" | "image";

type RailIntentState = {
  seq: number;
  mode: RailIntentMode | null;
  request: (mode: RailIntentMode) => void;
  consume: () => void;
};

export const useRailIntent = create<RailIntentState>((set) => ({
  seq: 0,
  mode: null,
  request: (mode) => set((s) => ({ seq: s.seq + 1, mode })),
  consume: () => set({ mode: null }),
}));
