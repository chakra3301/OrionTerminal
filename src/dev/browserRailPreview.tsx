import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, ArrowRight, Download, Globe2, History, Play, Plus, RotateCw, Search, Settings2, Users, X } from "lucide-react";
import { BrowserMark } from "@/apps/browser/BrowserMark";
import { WindowChrome, WindowRail } from "@/shell/WindowChrome";
import { WindowControlButtons } from "@/shell/WindowControls";
import { useVisualActivity } from "@/components/effects/useVisualActivity";
import { RosieOrb } from "@/shell/dock/RosieOrb";
import "@/styles/tokens.css";
import "@/styles/themes.css";
import "@/styles.css";
import "@/apps/browser/browser.css";
import "@/apps/browser/browserSidebar.css";
import "./browserRailPreview.css";

function BrowserSample({ edge }: { edge: "left" | "right" }) {
  const page = useRef<HTMLDivElement>(null);
  const settings = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const orb = useVisualActivity<HTMLSpanElement>();
  const [open, setOpen] = useState(false);
  const label = edge === "left" ? "Left edge" : "Right edge";
  const panelId = `preview-settings-${edge}`;

  useEffect(() => {
    if (open) close.current?.focus();
  }, [open]);

  function closeSettings() {
    setOpen(false);
    settings.current?.focus();
  }

  const strip = <button ref={settings} className="ot-window-accent-strip" type="button" aria-label={`${label} settings`}
    title="Settings" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
    <Settings2 size={10} aria-hidden="true" />
  </button>;

  return <section aria-labelledby={`preview-${edge}`}>
    <h2 id={`preview-${edge}`}>{label} {edge === "left" && <small>Current</small>}</h2>
    <div className="browser-rail-preview-stage">
      <div className="ot-window browser-rail-preview-window" data-window-app="browser" data-strip-edge={edge}
        onKeyDown={event => {
          if (event.key === "Escape" && open) closeSettings();
        }}>
        <WindowChrome className="orion-browser" rail={<>
          <WindowRail controls={<WindowControlButtons windowLabel="browser window" />} accent={edge === "left" ? strip : null}
            footer={<div className="orion-browser-rail-utilities" aria-hidden="true">
              {[History, Download, Users].map((Icon, index) => <span key={index} className="orion-browser-icon"><Icon size={16} /></span>)}
            </div>}>
            <div className="orion-browser-pins" aria-hidden="true">
              <span className="orion-browser-pin"><span className="orion-browser-pin-art">𝕏</span></span>
            </div>
          </WindowRail>
          {edge === "right" && strip}
        </>}>
          <div className="orion-browser-surface">
            <div className="orion-browser-tabs" aria-hidden="true">
              <div className="orion-browser-spaces"><span>Personal</span><span>Rosie</span></div>
              <div className="orion-browser-tab-list">
                <div className="orion-browser-tab" data-active="true">
                  <span className="orion-browser-tab-label"><Globe2 size={14} /><span>New tab</span></span>
                  <span className="orion-browser-icon"><X size={13} /></span>
                </div>
              </div>
              <span className="orion-browser-icon"><Plus size={17} /></span>
            </div>
            <div className="orion-browser-bar" aria-hidden="true">
              <div className="browser-rail-preview-navigation">
                <span className="orion-browser-icon"><ArrowLeft size={17} /></span>
                <span className="orion-browser-icon"><ArrowRight size={17} /></span>
                <span className="orion-browser-icon"><RotateCw size={16} /></span>
              </div>
              <div className="orion-browser-address"><Globe2 size={16} /><span>Search or enter an address</span></div>
              <span ref={orb.ref} className="orion-browser-icon orion-browser-rosie"><RosieOrb variant="activity" reduced={!orb.active} /></span>
            </div>
            <div className="orion-browser-body">
              {open && <aside className="orion-browser-utility-panel" id={panelId} aria-labelledby={`${panelId}-title`}>
                <header>
                  <h2 id={`${panelId}-title`}>Settings</h2>
                  <button ref={close} className="orion-browser-icon" type="button" aria-label={`Close ${label.toLowerCase()} settings`} onClick={closeSettings}><X size={16} /></button>
                </header>
                <div className="orion-browser-utility-content">
                  <div className="orion-browser-panel-row">Studio appearance</div>
                  <section className="orion-browser-panel-group">
                    <h3>Pinned sites</h3>
                    <div className="orion-browser-panel-row"><span className="orion-browser-pin-art">𝕏</span> X</div>
                  </section>
                </div>
              </aside>}
              <div className="orion-browser-page">
                <div className="orion-browser-viewport" ref={page}>
                  <div className="orion-browser-home" data-background="theme" aria-hidden="true">
                    <div className="orion-browser-home-flow">
                      <div className="orion-browser-home-center">
                        <BrowserMark surface={page} />
                        <div className="orion-browser-address orion-browser-home-search">
                          <Search size={19} /><span>Search the web or enter an address</span>
                          <span className="orion-browser-icon"><ArrowRight size={18} /></span>
                        </div>
                        <div className="orion-browser-shortcuts">
                          <span className="orion-browser-shortcut"><span className="orion-browser-shortcut-icon"><Plus size={18} /></span>Add shortcut</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </WindowChrome>
      </div>
    </div>
  </section>;
}

function Comparison() {
  const timer = useRef<number>(undefined);
  const [replaying, setReplaying] = useState(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function replay() {
    setReplaying(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setReplaying(false), 850);
  }

  return <main className="browser-rail-preview" data-replay={replaying}>
    <header className="browser-rail-preview-header">
      <div>
        <h1>Orion Browser</h1>
        <p>Hover either yellow strip, click it to open Settings, or play both together.</p>
      </div>
      <button type="button" className="ui-button" onClick={replay}><Play size={14} aria-hidden="true" /> Play both</button>
    </header>
    <div className="browser-rail-preview-grid">
      <BrowserSample edge="left" />
      <BrowserSample edge="right" />
    </div>
  </main>;
}

createRoot(document.getElementById("root")!).render(<Comparison />);
