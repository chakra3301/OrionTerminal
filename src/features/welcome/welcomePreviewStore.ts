import { create } from 'zustand';

export const useWelcomePreview = create<{ open: boolean; show: () => void; hide: () => void }>(set => ({
  open: import.meta.env.DEV && new URLSearchParams(location.search).has('welcomePreview'),
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));
