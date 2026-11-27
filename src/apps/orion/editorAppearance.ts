import type * as Monaco from "monaco-editor";
import { isLightTheme, useThemeStore, type ThemeName } from "@/store/themeStore";

export function readEditorPalette() {
  const light = isLightTheme(useThemeStore.getState().theme);
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const color = (name: string, fallback: string) => {
    const value = style.getPropertyValue(name).trim();
    return /^#[\da-f]{6}$/i.test(value) ? value : fallback;
  };
  return {
    background: color(root.hasAttribute("data-orion-standalone") ? "--bg-0-solid" : "--bg-2", light ? "#fffaf0" : "#1d1f1d"),
    panel: color("--bg-1", light ? "#f5f0e5" : "#171817"),
    foreground: color("--t-primary", light ? "#302d27" : "#f1faff"),
    muted: color("--t-tertiary", light ? "#736a59" : "#6c8799"),
    blue: color("--neon-cyan", light ? "#365d73" : "#9ccbe6"), green: color("--neon-green", "#366044"),
    red: color("--neon-magenta", "#963b49"), violet: color("--neon-violet", "#705187"),
    amber: color("--neon-yellow", "#80601d"),
  };
}
export const editorThemeName = (theme: ThemeName) => isLightTheme(theme) ? "orion-light" : theme.startsWith("custom:") ? "orion-custom" : "orion-neon";
export const useEditorTheme = () => useThemeStore(s => editorThemeName(s.theme));

let runtime: typeof Monaco | null = null;
export function registerEditorThemes(monaco: typeof Monaco) {
  runtime = monaco;
  const p = readEditorPalette();
  const hex = (value: string) => value.slice(1);
  const appearance: Monaco.editor.IStandaloneThemeData = {
    base: "vs", inherit: true,
    rules: [
      { token: "keyword", foreground: hex(p.violet) },
      { token: "string", foreground: hex(p.green) },
      { token: "number", foreground: hex(p.amber) },
      { token: "comment", foreground: hex(p.muted), fontStyle: "italic" },
      { token: "type", foreground: hex(p.blue) },
      { token: "tag", foreground: hex(p.violet) },
      { token: "attribute.name", foreground: hex(p.blue) },
      { token: "identifier", foreground: hex(p.foreground) },
    ],
    colors: {
      "editor.background": p.background, "editor.foreground": p.foreground,
      "editorLineNumber.foreground": p.muted, "editorLineNumber.activeForeground": p.blue,
      "editorCursor.foreground": p.blue, "editor.selectionBackground": p.blue + "30",
      "editor.inactiveSelectionBackground": p.blue + "18", "editor.lineHighlightBackground": p.blue + "08",
      "editorIndentGuide.background": p.foreground + "18", "editorWhitespace.foreground": p.foreground + "28",
      "editorGutter.background": p.background, "editorStickyScroll.background": p.panel,
      "editorWidget.background": p.panel, "editorWidget.border": p.foreground + "30",
      "editorSuggestWidget.background": p.panel, "editorSuggestWidget.foreground": p.foreground,
      "editorSuggestWidget.selectedBackground": p.blue + "22", "editorHoverWidget.background": p.panel,
      "scrollbarSlider.background": p.foreground + "25", "scrollbarSlider.hoverBackground": p.foreground + "40",
      "diffEditor.insertedLineBackground": p.green + "12", "diffEditor.insertedTextBackground": p.green + "25",
      "diffEditor.removedLineBackground": p.red + "12", "diffEditor.removedTextBackground": p.red + "25",
      "diffEditorGutter.insertedLineBackground": p.green + "22", "diffEditorGutter.removedLineBackground": p.red + "22",
      "diffEditor.diagonalFill": p.foreground + "12", "diffEditor.unchangedRegionBackground": p.panel,
      "diffEditor.unchangedRegionForeground": p.muted,
    },
  };
  monaco.editor.defineTheme("orion-neon", {
    ...appearance,
    base: "vs-dark",
    rules: [
      { token: "keyword", foreground: "ff7eb6" },
      { token: "keyword.flow", foreground: "ff7eb6" },
      { token: "keyword.json", foreground: "ff7eb6" },
      { token: "string", foreground: "e6ff3a" },
      { token: "string.invalid", foreground: "ff8a8a" },
      { token: "number", foreground: "ff3ea5" },
      { token: "comment", foreground: "5a706a", fontStyle: "italic" },
      { token: "type", foreground: "b14cff" },
      { token: "type.identifier", foreground: "b14cff" },
      { token: "tag", foreground: "b14cff" },
      { token: "tag.id", foreground: "b14cff" },
      { token: "attribute.name", foreground: "39ff88" },
      { token: "delimiter", foreground: "9ab0a8" },
      { token: "identifier", foreground: "f8e88c" },
      { token: "function", foreground: "00e0ff" },
      { token: "variable", foreground: "f8e88c" },
      { token: "variable.predefined", foreground: "00e0ff" },
    ],
  });
  monaco.editor.defineTheme("orion-light", appearance);
  monaco.editor.defineTheme("orion-custom", { ...appearance, base: "vs-dark" });
}

// Appearance updates must not recreate models, editors, terminals or sessions.
const unsubscribe = useThemeStore.subscribe((state, previous) => {
  if (!runtime || state.theme === previous.theme && state.appearanceRevision === previous.appearanceRevision) return;
  registerEditorThemes(runtime);
  runtime.editor.setTheme(editorThemeName(state.theme));
});
import.meta.hot?.dispose(unsubscribe);
