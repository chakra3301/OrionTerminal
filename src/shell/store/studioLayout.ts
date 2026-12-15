import { create } from "zustand";
import { setAppState } from "@/lib/db";
import { serialQueue } from "@/lib/serialQueue";
import { toast } from "@/store/toastStore";

export type StudioLayout = "os" | "windowx";
const DEFAULT_LAYOUT: StudioLayout = "windowx";
const saveInOrder = serialQueue();

export const useStudioLayout = create<{
  layout: StudioLayout;
  hydrate: (saved: unknown) => void;
  select: (layout: StudioLayout) => void;
}>((set) => ({
  layout: DEFAULT_LAYOUT,
  hydrate: (saved) => set({ layout: saved === "os" || saved === "windowx" ? saved : DEFAULT_LAYOUT }),
  select: (layout) => {
    set({ layout });
    void saveInOrder(() => setAppState("shell.layout", layout)).catch(() => {
      toast.error("Studio layout wasn’t saved", { body: "The layout is active. Select it again to retry." });
    });
  },
}));
