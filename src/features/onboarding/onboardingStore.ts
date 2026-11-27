import { create } from "zustand";
import { getAppState, setAppState, hasAnyUserData } from "@/lib/db";
import { log } from "@/lib/log";
import { useShell } from "@/shell/store/useShell";
import { guideSteps, type GuideId } from "./guides";
export { COACH_STEPS, type CoachStep } from "./guides";

type OnboardingState = {
  active: boolean;
  step: number;
  guide: GuideId;
  windowId: string | null;
  start: (guide?: GuideId) => void;
  next: () => void;
  prev: () => void;
  dismiss: () => void;
  /** Auto-start the tour exactly once, for a genuinely fresh install. An
   * install that already holds data is marked complete silently — existing
   * owners never get a tutorial they don't need. */
  maybeAutoStart: () => Promise<void>;
};

let autoStartTried = false;

export const useOnboarding = create<OnboardingState>((set, get) => ({
  active: false,
  step: 0,
  guide: 'studio',
  windowId: null,

  start: (guide = 'studio') => {
    const windowId = guide === 'studio' ? null : useShell.getState().openApp(guide);
    set({ active: true, step: 0, guide, windowId });
  },

  next: () => {
    const { step, guide } = get();
    if (step >= guideSteps(guide).length - 1) {
      get().dismiss();
    } else {
      set({ step: step + 1 });
    }
  },

  prev: () => set({ step: Math.max(0, get().step - 1) }),

  dismiss: () => {
    const studio = get().guide === 'studio';
    set({ active: false });
    if (!studio) return;
    void setAppState("onboarding.completed", true).catch((e) =>
      log.warn("persist onboarding.completed failed", e),
    );
  },

  maybeAutoStart: async () => {
    if (autoStartTried || get().active) return;
    autoStartTried = true;
    try {
      const done = await getAppState<boolean>("onboarding.completed");
      if (done) return;
      const hasData = await hasAnyUserData();
      if (hasData) {
        // Existing vault — don't pester; just record it as seen.
        await setAppState("onboarding.completed", true);
        return;
      }
      set({ active: true, step: 0, guide: 'studio', windowId: null });
    } catch (e) {
      log.warn("onboarding auto-start check failed", e);
    }
  },
}));
