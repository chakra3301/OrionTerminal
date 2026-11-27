import React from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { ThemeSection } from "@/features/settings/SettingsPanel";
import { useThemeStore, THEMES } from "@/store/themeStore";
import { useThemeColors } from "@/store/themeColorsStore";
import { useThemeExtras } from "@/store/themeExtrasStore";
import "@fontsource/jetbrains-mono/400.css";
import "@/styles/tokens.css";
import "@/styles/themes.css";
import "@/styles.css";
import "@/features/controlpanel/controlpanel.css";
import "@/apps/command/command.css";
import "@/apps/xdesign/editorChrome.css";
import "@/apps/xdesign/editorMenus.css";
import "@/features/controlpanel/settingsExperience.css";
import "./appearancePreview.css";

// This separate Vite development entry never opens the native database.
if (!import.meta.env.DEV) throw new Error("Appearance preview is development-only.");
const prefix = "orion.appearance-preview:";
const read = (key: string) => { const value = localStorage.getItem(prefix + key); return value ? JSON.parse(value) : null; };
mockIPC((command, args) => {
  if (command === "plugin:sql|load") return "preview-only";
  if (command === "plugin:sql|execute") {
    const values = (args as { values: string[] }).values;
    localStorage.setItem(prefix + values[0], values[1]!);
    return [1, 0];
  }
  throw new Error(`Native action unavailable in appearance preview: ${command}`);
}, { shouldMockEvents: true });
useThemeStore.getState().hydrateCustom(null);
useThemeStore.getState().hydrate(read("theme") ?? "minimal");
useThemeStore.getState().hydrateGlass(read("reduce_glass"));
useThemeExtras.getState().hydrate(read("theme_extras"));
useThemeColors.getState().hydrate(read("theme_colors"));
const controls = [
  ["Orion", "or-home-btn or-home-btn-primary", "or-home-btn or-home-btn-ghost"],
  ["Archives 47", "ar-new-btn", "ar-db-newrow"],
  ["XDesign", "xd-home-new", "ot-settings-btn"],
  ["Control Panel", "cp-btn", "cp-btn ghost"],
  ["RepoLens", "rl-btn rl-btn--primary", "rl-btn"],
  ["Hermes", "hm-btn primary", "hm-btn"],
  ["Command Centre", "cc-btn primary", "cc-btn"],
  ["Prompts", "ot-prompt-btn primary", "ot-prompt-btn"],
  ["Agent Forge", "forge-btn", "ot-settings-btn"],
  ["Plugins", "pm-install", "ot-settings-btn"],
];
function Preview() {
  const theme = useThemeStore(s => s.theme);
  const setTheme = useThemeStore(s => s.set);
  return <main className="appearance-preview">
    <header className="appearance-preview-header"><div><span className="appearance-preview-kicker">ORION STUDIO / APPEARANCE</span><h1>Sharp by design.</h1><p>EMP and Archives 47 geometry. One set of controls. Your colours.</p></div><nav aria-label="Preview theme">{THEMES.map(t => <button key={t.id} className={`ui-button${theme === t.id ? " primary" : ""}`} aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>{t.label}</button>)}</nav></header>
    <div className="appearance-preview-layout">
      <section className="cp-surface appearance-preview-settings"><div className="cp-main-body"><ThemeSection /></div></section>
      <aside className="appearance-preview-controls"><div className="appearance-preview-controls-head"><span className="appearance-preview-kicker">SHARED CONTROL SYSTEM</span><h2>Across the workspace</h2><p>Identical geometry and states in every theme.</p></div>
        {controls.map(([name, primary, secondary]) => <div className="appearance-preview-control-row" key={name}><span>{name}</span><div><button className={primary}>Primary</button><button className={secondary}>Secondary</button><button className={primary} disabled>Disabled</button></div></div>)}
        <div className="appearance-preview-control-row"><span>Destructive action</span><div><button className="ot-settings-btn danger">Remove</button><button className="ot-settings-btn danger" disabled>Disabled</button><button className="ot-prompt-btn danger">Confirm remove</button><button className="hm-btn danger">Delete task</button></div></div>
        <div className="appearance-preview-control-row"><label htmlFor="sample-input">Text input</label><input id="sample-input" className="cp-input" placeholder="Tab to inspect focus" /></div>
        <footer>Local development preview · colour choices persist here separately from your installed app.</footer>
      </aside>
    </div>
  </main>;
}
createRoot(document.getElementById("root")!).render(<React.StrictMode><Preview /></React.StrictMode>);
