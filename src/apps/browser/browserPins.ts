import { create } from "zustand";
import { getAppState, setAppState } from "@/lib/db";
import { serialQueue } from "@/lib/serialQueue";
import { savedAddress, siteIcon } from "./browserSession";
import type { BrowserShortcut } from "./browserHomeSettings";

export type BrowserPin = BrowserShortcut & { icon?: string };
export const MAX_PINS = 12;
const KEY = "browser.pins";
const saveInOrder = serialQueue();
let loading: Promise<void> | undefined;

export const useBrowserPins = create<{ pins: BrowserPin[] }>(() => ({
  pins: [{ id: "x", title: "X", url: "https://x.com/" }],
}));

export function loadBrowserPins() {
  loading ??= getAppState<{ version: 1; pins: BrowserPin[] }>(KEY, true).then(saved => {
    if (!saved) return;
    if (saved.version !== 1 || !Array.isArray(saved.pins)) throw new Error("The saved pins could not be read.");
    const seen = new Set<string>();
    const pins = saved.pins.slice(0, MAX_PINS).flatMap(pin => {
      const url = savedAddress(pin?.url);
      if (!url || typeof pin.id !== "string" || typeof pin.title !== "string" || seen.has(pin.id)) return [];
      seen.add(pin.id);
      return [{ id: pin.id, title: pin.title.slice(0, 48), url, icon: siteIcon(pin.icon) }];
    });
    useBrowserPins.setState({ pins });
  }).catch(error => { loading = undefined; throw error; });
  return loading;
}

export function saveBrowserPins(update: (pins: BrowserPin[]) => BrowserPin[]) {
  return saveInOrder(async () => {
    await loadBrowserPins();
    const pins = update(useBrowserPins.getState().pins);
    await setAppState(KEY, { version: 1, pins });
    useBrowserPins.setState({ pins });
  });
}
