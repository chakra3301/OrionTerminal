import { createContext } from "react";

export type WindowXActionHosts = { accent: HTMLElement; pins: HTMLElement; utilities: HTMLElement };

/** Undefined in OS; null until the active WindowX app has its hosts. */
export const WindowXActionsContext = createContext<WindowXActionHosts | null | undefined>(undefined);
