import { AppearanceSettings } from "../shared/AppearanceSettings";
import { DEFAULT_APPEARANCE, useAppearance } from "./appearance";

export function GeneralSection() {
  const appearance = useAppearance();
  return <AppearanceSettings appearance={appearance} defaults={DEFAULT_APPEARANCE} backgroundDescription="Sets the canvas background and tints the surrounding panels." />;
}
