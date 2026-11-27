import { Cpu, Palette, SlidersHorizontal, X } from "lucide-react";
import { useControlPanelFocus } from "@/features/controlpanel/useControlPanelFocus";
import { ProvidersPanel } from "@/features/controlpanel/ProvidersPanel";
import { GeneralSection } from "./AppearanceSettings";
import "../shared/settings.css";

export type SettingsSection = "appearance" | "providers";

const sections = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "providers", label: "AI Providers", icon: Cpu },
] as const;

export function Settings({ section, close, select }: {
  section: SettingsSection | null;
  close: () => void;
  select: (section: SettingsSection) => void;
}) {
  const focus = useControlPanelFocus(section !== null, close);
  if (!section) return null;

  return (
    <div className="cp-overlay standalone-settings-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="cp-surface standalone-settings" ref={focus} role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1}>
        <aside className="cp-rail">
          <div className="cp-rail-brand"><span><SlidersHorizontal size={17} /></span><div>Settings<small>XDesign</small></div></div>
          <nav aria-label="Settings sections">
            {sections.map(({ id, label, icon: Icon }) => (
              <button type="button" key={id} className={`cp-rail-item${id === section ? " active" : ""}`}
                aria-current={id === section ? "page" : undefined} onClick={() => select(id)}>
                <Icon size={15} strokeWidth={1.6} />{label}
              </button>
            ))}
          </nav>
        </aside>
        <div className="cp-main">
          <header className="cp-main-head">
            <div className="cp-head-location"><small>Settings</small><span>{sections.find(({ id }) => id === section)?.label}</span></div>
            <button type="button" className="cp-close" onClick={close} aria-label="Close settings"><X size={14} /></button>
          </header>
          <div className="cp-main-body">
            {section === "appearance" ? <GeneralSection /> : <ProvidersPanel showBackgroundSettings={false} />}
          </div>
        </div>
      </div>
    </div>
  );
}
