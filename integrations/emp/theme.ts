type Appearance = {
  mode: string;
  colors: Record<string, string>;
  radii: { small: number; medium: number; large: number };
  material?: "solid" | "glass";
  reduceTransparency?: boolean;
  surfaces?: Record<"navigation" | "reading" | "raised" | "transient" | "control", string>;
};
export function empTheme(appearance: Appearance): Record<string, string> {
  if (appearance.mode === "original") return {};
  const c = appearance.colors;
  const mapping = {
    background: "background", panel: "panel", raised: "raised", overlay: "panel",
    text: "text", strong: "text", secondary: "secondary", muted: "muted", faint: "muted",
    line: "line", "line-strong": "line", "composer-line": "line", hover: "hover", selected: "hover",
    accent: "accent", "accent-hover": "accent", "accent-soft": "hover", "on-accent": "onAccent",
    send: "accent", "on-send": "onAccent", error: "error", failed: "error", running: "accent",
  };
  const variables: Record<string, string> = {};
  for (const [target, source] of Object.entries(mapping)) variables[`--emp-color-${target}`] = c[source]!;
  const surfaces = appearance.surfaces;
  if (surfaces && !appearance.reduceTransparency) {
    variables["--emp-color-background"] = surfaces.reading;
    variables["--emp-color-panel"] = surfaces.navigation;
    variables["--emp-color-raised"] = surfaces.raised;
    variables["--emp-color-overlay"] = surfaces.transient;
  }
  variables["--emp-orion-control"] = surfaces && !appearance.reduceTransparency ? surfaces.control : c.raised!;
  variables["--emp-color-accent-hover"] = `color-mix(in srgb, ${c.accent} 88%, ${c.onAccent})`;
  variables["--emp-color-accent-soft"] = `color-mix(in srgb, ${c.accent} 10%, transparent)`;
  variables["--emp-radius-small"] = `${appearance.radii.small}px`;
  variables["--emp-radius-medium"] = `${appearance.radii.medium}px`;
  variables["--emp-radius-large"] = `${appearance.radii.large}px`;
  variables["--emp-type-family"] = "var(--orion-font-ui)";
  variables["--emp-type-family-mono"] = '"Orion JetBrains Mono", monospace';
  return variables;
}
