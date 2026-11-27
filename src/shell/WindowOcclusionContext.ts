import { createContext } from "react";

// Floating surfaces rendered outside the window still follow its visibility.
export const WindowOcclusionContext = createContext(false);
