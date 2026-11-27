import { useEffect, useRef, useState } from "react";
import { Cpu, KeyRound, Keyboard, Palette, Plug, SlidersHorizontal, X } from "lucide-react";
import { ProvidersPanel } from "@/features/controlpanel/ProvidersPanel";
import { APIKeySection, McpSection, ShortcutsSection } from "@/features/settings/SettingsPanel";
import { useSettingsStore } from "@/store/settingsStore";
import { AppearanceSettings } from "../shared/AppearanceSettings";
import { DEFAULT_APPEARANCE, useAppearance } from "./appearance";
import "../shared/settings.css";

const SECTIONS = [
  { id: "appearance", label: "Appearance", Icon: Palette },
  { id: "providers", label: "AI Providers", Icon: Cpu },
  { id: "api", label: "API Key", Icon: KeyRound },
  { id: "mcp", label: "MCP Servers", Icon: Plug },
  { id: "shortcuts", label: "Shortcuts", Icon: Keyboard },
] as const;

function Appearance() {
  const appearance = useAppearance();
  return <AppearanceSettings appearance={appearance} defaults={DEFAULT_APPEARANCE} />;
}

export function StandaloneSettings() {
  const open = useSettingsStore((state) => state.open);
  const close = useSettingsStore((state) => state.hide);
  const dialog = useRef<HTMLDialogElement>(null);
  const [section, setSection] = useState<(typeof SECTIONS)[number]>(SECTIONS[0]);
  useEffect(() => {
    const node = dialog.current;
    if (open && !node?.open) node?.showModal();
    else if (!open && node?.open) node.close();
  }, [open]);

  return (
    <dialog ref={dialog} className="cp-surface standalone-settings" aria-label="Settings" onClose={close}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <aside className="cp-rail">
        <div className="cp-rail-brand"><span><SlidersHorizontal size={17} /></span><div>Settings<small>Orion</small></div></div>
        <nav aria-label="Settings sections">
          {SECTIONS.map((item) => (
            <button key={item.id} type="button" className={`cp-rail-item${section.id === item.id ? " active" : ""}`}
              aria-current={section.id === item.id ? "page" : undefined} onClick={() => setSection(item)}>
              <item.Icon size={15} strokeWidth={1.6} />{item.label}
            </button>
          ))}
        </nav>
      </aside>
      <div className="cp-main">
        <header className="cp-main-head">
          <div className="cp-head-location"><small>Settings</small><span>{section.label}</span></div>
          <button type="button" className="cp-close" aria-label="Close settings" onClick={close}><X size={14} /></button>
        </header>
        <div className="cp-main-body" key={section.id}>
          {open && section.id === "appearance" && <Appearance />}
          {open && section.id === "providers" && <ProvidersPanel showBackgroundSettings={false} />}
          {open && section.id === "api" && <APIKeySection />}
          {open && section.id === "mcp" && <McpSection />}
          {open && section.id === "shortcuts" && <ShortcutsSection />}
        </div>
      </div>
    </dialog>
  );
}
