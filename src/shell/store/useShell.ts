import { create } from "zustand";
import { ulid } from "ulid";
import { appRegistry, type AppId } from "@/plugins/appRegistry";
import { useStudioLayout } from "./studioLayout";

export type { AppId } from "@/plugins/appRegistry";

export type WindowState = {
  id: string;
  app: AppId;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized: boolean;
  maximized: boolean;
  fullscreen: boolean;
  preMaximize?: { x: number; y: number; w: number; h: number };
};

type ShellState = {
  windows: WindowState[];
  focusedWindowId: string | null;
  maxZ: number;
  spotlightOpen: boolean;

  openApp: (app: AppId) => string;
  closeWindow: (id: string) => void;
  minimizeWindow: (id: string) => void;
  toggleMaximize: (id: string) => void;
  toggleFullscreen: (id: string) => void;
  /** Enter fullscreen on `id`, exiting fullscreen on whatever held it. Used
   * by the fullscreen app-switcher so tabbing swaps the presented app. */
  enterFullscreen: (id: string) => void;
  exitFullscreen: () => void;
  /** Cycle the fullscreen target to the next/prev open app, staying in
   * fullscreen. No-op when nothing is fullscreen. */
  cycleFullscreen: (dir: 1 | -1) => void;
  focusWindow: (id: string) => void;
  moveWindow: (id: string, x: number, y: number) => void;
  resizeWindow: (id: string, w: number, h: number, x?: number, y?: number) => void;
  restoreWindow: (id: string) => void;

  openSpotlight: () => void;
  closeSpotlight: () => void;
  toggleSpotlight: () => void;

  /** Bulk-restore from persisted state. Clamps positions/sizes against the
   * current viewport so a window saved on a larger display doesn't end up
   * partially off-screen. Returns true if anything was restored. */
  restoreWindows: (
    windows: WindowState[],
    focusedWindowId: string | null,
  ) => boolean;
};

function visibleFocus(windows: WindowState[], id: string | null): string | null {
  let top: WindowState | null = null;
  for (const w of windows) {
    if (w.minimized) continue;
    if (w.id === id) return id;
    if (!top || w.z > top.z) top = w;
  }
  return top?.id ?? null;
}

function clampY(y: number): number {
  return Math.max(40, y);
}

const MENUBAR_H = 44;
/** Space a window must leave above the viewport bottom: the dock (14px gap + 66px
 * tall) plus an 8px breath, so title bars, composers and footers never sit under it. */
const DOCK_CLEARANCE = 104;
/** How near the dock (px) the pointer comes before its icons magnify up over the windows. */
export const DOCK_REACH = 24;

export const useShell = create<ShellState>((set, get) => ({
  windows: [],
  focusedWindowId: null,
  maxZ: 10,
  spotlightOpen: false,

  openApp: (app) => {
    const descriptor = appRegistry.get(app);
    if (!descriptor) throw new Error(`unknown or disabled app: ${app}`);
    const existing = get().windows.find((w) => w.app === app);
    if (existing) {
      if (existing.minimized) {
        get().restoreWindow(existing.id);
      } else {
        get().focusWindow(existing.id);
      }
      return existing.id;
    }
    const id = ulid();
    const offset = get().windows.length * 24;
    const size = descriptor.window.defaultSize;
    // Clamp the default to the viewport so a large app default fills a big
    // screen but never overflows a small one.
    const w = Math.min(size.w, window.innerWidth - 48);
    const h = Math.min(size.h, window.innerHeight - MENUBAR_H - DOCK_CLEARANCE);
    // The cascade offset must not push a later window past the right edge or under the dock.
    const x = Math.max(24, Math.min(Math.round((window.innerWidth - w) / 2) + offset, window.innerWidth - w - 24));
    const y = clampY(Math.min(Math.round((window.innerHeight - h) / 2) + offset, window.innerHeight - h - DOCK_CLEARANCE));
    const nextZ = get().maxZ + 1;
    const next: WindowState = {
      id,
      app,
      x,
      y,
      w,
      h,
      z: nextZ,
      minimized: false,
      maximized: false,
      fullscreen: false,
    };
    set((s) => ({
      windows: [...s.windows, next],
      focusedWindowId: id,
      maxZ: nextZ,
    }));
    return id;
  },

  closeWindow: (id) => {
    set((s) => {
      const next = s.windows.filter((w) => w.id !== id);
      return { windows: next, focusedWindowId: visibleFocus(next, s.focusedWindowId) };
    });
  },

  minimizeWindow: (id) => {
    set((s) => {
      const next = s.windows.map((w) => (w.id === id ? { ...w, minimized: true } : w));
      return { windows: next, focusedWindowId: visibleFocus(next, s.focusedWindowId) };
    });
  },

  toggleMaximize: (id) => {
    if (useStudioLayout.getState().layout === "windowx") return;
    set((s) => ({
      windows: s.windows.map((w) => {
        if (w.id !== id) return w;
        if (w.maximized && w.preMaximize) {
          return {
            ...w,
            maximized: false,
            x: w.preMaximize.x,
            y: w.preMaximize.y,
            w: w.preMaximize.w,
            h: w.preMaximize.h,
            preMaximize: undefined,
          };
        }
        return {
          ...w,
          maximized: true,
          preMaximize: { x: w.x, y: w.y, w: w.w, h: w.h },
          x: 12,
          y: MENUBAR_H,
          w: window.innerWidth - 24,
          h: window.innerHeight - MENUBAR_H - DOCK_CLEARANCE,
        };
      }),
    }));
  },

  toggleFullscreen: (id) => {
    if (useStudioLayout.getState().layout === "windowx") return;
    const w = get().windows.find((x) => x.id === id);
    if (w?.fullscreen) {
      get().exitFullscreen();
    } else {
      get().enterFullscreen(id);
    }
  },

  enterFullscreen: (id) => {
    if (useStudioLayout.getState().layout === "windowx") return;
    const cur = get();
    if (!cur.windows.some((w) => w.id === id)) return;
    const nextZ = cur.maxZ + 1;
    set({
      maxZ: nextZ,
      focusedWindowId: id,
      windows: cur.windows.map((w) =>
        w.id === id
          ? { ...w, fullscreen: true, minimized: false, z: nextZ }
          : w.fullscreen
            ? { ...w, fullscreen: false }
            : w,
      ),
    });
  },

  exitFullscreen: () => {
    set((s) => ({
      windows: s.windows.map((w) =>
        w.fullscreen ? { ...w, fullscreen: false } : w,
      ),
    }));
  },

  cycleFullscreen: (dir) => {
    const cur = get();
    const fs = cur.windows.find((w) => w.fullscreen);
    if (!fs) return;
    // Order by z so the switcher matches the visible app order.
    const open = cur.windows
      .filter((w) => !w.minimized)
      .sort((a, b) => a.z - b.z);
    if (open.length < 2) return;
    const i = open.findIndex((w) => w.id === fs.id);
    const next = open[(i + dir + open.length) % open.length];
    if (next) get().enterFullscreen(next.id);
  },

  focusWindow: (id) => {
    const cur = get();
    const w = cur.windows.find((x) => x.id === id);
    if (!w || w.minimized) return;
    if (cur.focusedWindowId === id && w.z === cur.maxZ) return;
    const nextZ = cur.maxZ + 1;
    set({
      focusedWindowId: id,
      maxZ: nextZ,
      windows: cur.windows.map((x) => (x.id === id ? { ...x, z: nextZ } : x)),
    });
  },

  moveWindow: (id, x, y) => {
    const win = get().windows.find(w => w.id === id);
    if (!win || (win.x === x && win.y === clampY(y))) return;
    set(s => ({ windows: s.windows.map(w => w.id === id ? { ...w, x, y: clampY(y) } : w) }));
  },

  resizeWindow: (id, w, h, x, y) => {
    const win = get().windows.find(item => item.id === id);
    if (!win) return;
    const left = x ?? win.x, top = y == null ? win.y : clampY(y);
    if (win.w === w && win.h === h && win.x === left && win.y === top) return;
    set(s => ({
      windows: s.windows.map(item => item.id === id ? { ...item, w, h, x: left, y: top } : item),
    }));
  },

  restoreWindow: (id) => {
    const cur = get();
    const nextZ = cur.maxZ + 1;
    set({
      maxZ: nextZ,
      focusedWindowId: id,
      windows: cur.windows.map((w) =>
        w.id === id ? { ...w, minimized: false, z: nextZ } : w,
      ),
    });
  },

  openSpotlight: () => set({ spotlightOpen: true }),
  closeSpotlight: () => set({ spotlightOpen: false }),
  toggleSpotlight: () => set((s) => ({ spotlightOpen: !s.spotlightOpen })),

  restoreWindows: (windows, focusedWindowId) => {
    if (!Array.isArray(windows) || windows.length === 0) return false;
    const available = windows.filter((windowState) => appRegistry.has(windowState.app));
    if (available.length === 0) return false;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const MIN_W = 480;
    const MIN_H = 320;
    const DOCK_GUARD = DOCK_CLEARANCE;
    let maxZ = 10;
    const clamped: WindowState[] = available.map((w) => {
      const cw = Math.max(MIN_W, Math.min(w.w, Math.max(MIN_W, vw - 48)));
      const ch = Math.max(MIN_H, Math.min(w.h, Math.max(MIN_H, vh - MENUBAR_H - DOCK_GUARD)));
      const cx = Math.max(12, Math.min(w.x, Math.max(12, vw - cw - 12)));
      const cy = Math.max(
        MENUBAR_H,
        Math.min(w.y, Math.max(MENUBAR_H, vh - ch - DOCK_GUARD)),
      );
      maxZ = Math.max(maxZ, w.z);
      return { ...w, x: cx, y: cy, w: cw, h: ch };
    });
    set({ windows: clamped, focusedWindowId: visibleFocus(clamped, focusedWindowId), maxZ });
    return true;
  },
}));

export function fullscreenWindow(s: ShellState): WindowState | null {
  return s.windows.find((w) => w.fullscreen && !w.minimized) ?? null;
}

export function focusedApp(s: ShellState): AppId | null {
  const w = s.windows.find((x) => x.id === s.focusedWindowId);
  return w ? w.app : null;
}

useStudioLayout.subscribe(({ layout }, previous) => {
  if (layout !== "os" || previous.layout !== "windowx") return;
  const shell = useShell.getState();
  // A previously fullscreen OS window must not cover a different app chosen
  // in WindowX. Keep its saved floating/maximized geometry either way.
  const fullscreen = fullscreenWindow(shell);
  if (fullscreen && fullscreen.id !== shell.focusedWindowId) shell.exitFullscreen();
});

appRegistry.subscribe(() => {
  const available = new Set(appRegistry.list().map((app) => app.id));
  const state = useShell.getState();
  const windows = state.windows.filter((windowState) => available.has(windowState.app));
  if (windows.length === state.windows.length) return;
  useShell.setState({ windows, focusedWindowId: visibleFocus(windows, state.focusedWindowId) });
});
