import { useEffect, useState, type MouseEvent } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { log } from "@/lib/log";
import { serialQueue } from "@/lib/serialQueue";
import { toast } from "@/store/toastStore";

const applyChrome = serialQueue();
const dragIsland = "button, a, input, textarea, select, [role='button'], [role='tab'], [contenteditable], [data-no-drag]";

function perform(action: () => Promise<void>) {
  void action().catch((error) => {
    log.warn("Studio window action failed", error);
    toast.error("Couldn’t control the Studio window");
  });
}

export function useStudioWindowChrome(windowX: boolean) {
  const [custom, setCustom] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!isTauri() || !/Mac/.test(navigator.platform)) return;
    const request = (enabled: boolean) => applyChrome(() => invoke<boolean>("set_studio_window_chrome", { windowX: enabled }));
    const restore = () => void request(false).catch((error) => log.warn("Studio title bar could not be restored", error));
    if (!windowX) {
      setCustom(false);
      // Capture OS's actual AppKit title-bar state before a user can switch
      // while in a native fullscreen Space. This is a no-op visually.
      restore();
      return;
    }
    let cancelled = false;
    // Serialize native changes so rapid switching cannot leave the native
    // title bar in the opposite state from the selected layout.
    void request(true).then((applied) => {
      if (!cancelled) setCustom(applied);
    }).catch((error) => {
      if (cancelled) return;
      log.warn("Studio window chrome could not change", error);
      const missingCommand = String(error).includes("Command set_studio_window_chrome not found");
      toast.error(missingCommand ? "WindowX needs an updated Studio build" : "Couldn’t change the macOS title bar", {
        body: missingCommand ? "Quit and reopen Orion Studio from the updated app. Reloading the page won’t update the native window." : undefined,
        dedupeKey: "studio-window-chrome",
      });
    });
    return () => {
      cancelled = true;
      // Also restore when the shell unmounts for a lock or welcome screen;
      // those screens do not provide the WindowX rail.
      restore();
    };
  }, [windowX]);

  useEffect(() => {
    if (!custom) return;
    const win = getCurrentWindow();
    let cancelled = false;
    let revision = 0;
    const refresh = () => {
      const id = ++revision;
      void win.isMaximized().then((maximized) => {
        if (!cancelled && id === revision) setExpanded(maximized);
      }).catch((error) => log.warn("Studio window zoom state unavailable", error));
    };
    const listener = win.onResized(refresh);
    void listener.then(refresh).catch((error) => log.warn("Studio window resize listener failed", error));
    return () => {
      cancelled = true;
      void listener.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [custom]);

  if (!windowX || !custom) return null;
  return {
    actions: {
      expanded,
      minimize: () => perform(() => getCurrentWindow().minimize()),
      toggleSize: () => perform(() => getCurrentWindow().toggleMaximize()),
      // Close (not destroy) triggers Studio's native unsaved-work guard.
      close: () => perform(() => getCurrentWindow().close()),
    },
    drag: (event: MouseEvent<HTMLElement>) => {
      if (event.button !== 0 || event.ctrlKey) return;
      const target = event.target;
      if (!(target instanceof Element) || !target.closest("[data-window-drag]") || target.closest(dragIsland)) return;
      event.preventDefault();
      const win = getCurrentWindow();
      perform(() => event.detail === 2 ? win.toggleMaximize() : win.startDragging());
    },
  };
}
