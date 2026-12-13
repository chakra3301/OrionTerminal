import { createContext, useContext, useSyncExternalStore } from "react";

// Floating surfaces rendered outside the window still follow its visibility.
export const WindowOcclusionContext = createContext(false);

function subscribe(listener: () => void) {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

const documentVisible = () => !document.hidden;

export function useWindowVisible() {
  const occluded = useContext(WindowOcclusionContext);
  const visible = useSyncExternalStore(subscribe, documentVisible, () => false);
  return visible && !occluded;
}
