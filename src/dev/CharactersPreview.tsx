import React from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { CharacterPicker } from "@/features/characters/CharacterPicker";
import { CompanionScene } from "@/features/rosie/avatar/CompanionScene";
import { useCompanionDebug } from "@/features/rosie/avatar/companionDebugStore";
import { useCharacterStore } from "@/store/characterStore";
import { useRosie } from "@/features/rosie/rosieStore";
import { useThemeStore } from "@/store/themeStore";
import "@fontsource/jetbrains-mono/400.css";
import "@/styles/tokens.css";
import "@/styles/themes.css";
import "@/styles.css";
import "@/features/controlpanel/controlpanel.css";
import "@/features/controlpanel/settingsExperience.css";

if (!import.meta.env.DEV) throw new Error("Character preview is development-only.");
mockIPC((command) => {
  if (command === "plugin:sql|load") return "preview-only";
  if (command === "plugin:sql|execute") return [1, 0];
  throw new Error(`Native action unavailable in character preview: ${command}`);
}, { shouldMockEvents: true });
useThemeStore.getState().hydrate("minimal");
useRosie.setState({ companionVisible: true });

function Preview() {
  const selected = useCharacterStore(s => s.selectedId);
  const names = useCompanionDebug(s => s.names);
  const testMode = useCompanionDebug(s => s.testMode);
  const index = useCompanionDebug(s => s.index);
  return <main style={{ maxWidth: 1300, padding: 32, margin: "auto", color: "var(--t-primary)" }}>
    <h1>Orion Studio · Companions</h1>
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 980px) 280px", gap: 24 }}>
      <div className="cp-main-body"><CharacterPicker /></div>
      <aside><h2>Desktop companion</h2><div style={{ position: "relative", width: 280, height: 400, overflow: "hidden", pointerEvents: "none" }}><CompanionScene frameloop="demand" /></div>
        <p data-testid="clip-state">{selected} · {names.length} clips · {testMode ? names[index] : "Happy · looping idle"}</p>
        <button onClick={() => useCompanionDebug.getState().toggle()}>{testMode ? "Return to idle" : "Test animations"}</button>
        {testMode && <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 12 }}>{names.map((name, i) => <button key={name} aria-pressed={i === index} onClick={() => useCompanionDebug.setState({ index: i })}>{name}</button>)}</div>}
      </aside>
    </div>
  </main>;
}
createRoot(document.getElementById("root")!).render(<React.StrictMode><Preview /></React.StrictMode>);
