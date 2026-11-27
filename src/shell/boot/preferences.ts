import { create } from 'zustand';
import { getAppState, setAppState } from '@/lib/db';
import { serialQueue } from '@/lib/serialQueue';
import { log } from '@/lib/log';
import { toast } from '@/store/toastStore';
const save = serialQueue();
export const useBootSound = create<{
  enabled: boolean; loaded: boolean; revision: number;
  hydrate: () => Promise<void>; setEnabled: (enabled: boolean) => void;
}>((set, get) => ({
  enabled: true, loaded: false, revision: 0,
  hydrate: async () => {
    if (get().loaded) return;
    const revision = get().revision;
    try {
      const value = await getAppState<boolean>('boot.sound');
      if (get().revision === revision) set({ enabled: value !== false, loaded: true });
    } catch (error) { log.warn('boot.sound read failed', error); set({ loaded: true }); }
  },
  setEnabled: enabled => {
    set({ enabled, loaded: true, revision: get().revision + 1 });
    void save(() => setAppState('boot.sound', enabled)).catch(() => {
      toast.error("Startup sound preference wasn't saved", { body: 'Select it again to retry saving.' });
    });
  },
}));
