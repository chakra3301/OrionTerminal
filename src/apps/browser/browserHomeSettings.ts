import { create } from "zustand";
import { getAppState, setAppState } from "@/lib/db";
import { serialQueue } from "@/lib/serialQueue";
import { pageAddress } from "./browserSession";

export const MAX_SHORTCUTS = 12;
const MAX_IMAGE_LENGTH = 4 * 1024 * 1024;

export type BrowserShortcut = { id: string; title: string; url: string };
export type BrowserBackground = { kind: "theme" | "desktop" } | { kind: "image"; data: string };
type HomeSettings = { version: 1; shortcuts: BrowserShortcut[]; background: BrowserBackground };

const defaults: HomeSettings = { version: 1, shortcuts: [], background: { kind: "theme" } };
const saveInOrder = serialQueue();
let loading: Promise<void> | undefined;

export const useBrowserHomeSettings = create<HomeSettings>(() => defaults);

function validSettings(value: HomeSettings) {
  return value.version === 1 && Array.isArray(value.shortcuts) && value.shortcuts.length <= MAX_SHORTCUTS &&
    value.shortcuts.every(item => item && typeof item.id === "string" && typeof item.title === "string" &&
      typeof item.url === "string" && /^https?:\/\//.test(item.url) && !!pageAddress(item.url)) &&
    (value.background?.kind === "theme" || value.background?.kind === "desktop" ||
      (value.background?.kind === "image" && typeof value.background.data === "string" &&
        value.background.data.length <= MAX_IMAGE_LENGTH && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value.background.data)));
}

export function loadBrowserHomeSettings() {
  loading ??= getAppState<HomeSettings>("browser.home", true).then(value => {
    if (!value) return;
    if (!validSettings(value)) throw new Error("The saved new-tab settings could not be read.");
    useBrowserHomeSettings.setState(value);
  }).catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export function saveBrowserHomeSettings(update: (settings: HomeSettings) => HomeSettings) {
  return saveInOrder(async () => {
    await loadBrowserHomeSettings();
    const next = update(useBrowserHomeSettings.getState());
    await setAppState("browser.home", next);
    useBrowserHomeSettings.setState(next);
  });
}

export async function readBrowserBackground(file: File): Promise<string> {
  if (!/^image\/(?:jpeg|png|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
    throw new Error("Choose a JPG, PNG or WebP image under 20 MB.");
  }
  const image = await createImageBitmap(file).catch(() => { throw new Error("This image could not be opened."); });
  try {
    const scale = Math.min(1, 2560 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("This image could not be prepared.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.85);
    if (data.length > MAX_IMAGE_LENGTH || !data.startsWith("data:image/jpeg;base64,")) {
      throw new Error("This image could not be saved. Try a smaller image.");
    }
    return data;
  } finally {
    image.close();
  }
}
