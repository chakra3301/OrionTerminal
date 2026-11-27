import { createStandaloneAppearance, DEFAULT_TINT, type Appearance } from "../shared/appearance";

export const DEFAULT_APPEARANCE: Appearance = {
  accent: "#ff3ea5",
  background: "#0a1015",
  frosted: true,
  tint: DEFAULT_TINT,
};

export const { useAppearance, loadAppearance } = createStandaloneAppearance("xdesign", DEFAULT_APPEARANCE);
