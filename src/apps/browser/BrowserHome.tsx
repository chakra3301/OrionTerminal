import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { ArrowRight, Check, ImagePlus, Pencil, Plus, Search } from "lucide-react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { ulid } from "ulid";
import { useModalRequest } from "@/components/useModalRequest";
import { STOCK_WALLPAPER_URL, useWallpaperStore } from "@/store/wallpaperStore";
import { BrowserMark } from "./BrowserMark";
import { pageAddress } from "./browserSession";
import {
  loadBrowserHomeSettings, MAX_SHORTCUTS, readBrowserBackground, saveBrowserHomeSettings, useBrowserHomeSettings,
  type BrowserBackground, type BrowserShortcut,
} from "./browserHomeSettings";

type HomeDialog = { kind: "background" } | { kind: "shortcut"; shortcut?: BrowserShortcut };

export function BrowserHome({ surface, navigate }: {
  surface: RefObject<HTMLDivElement | null>;
  navigate: (value: string) => void;
}) {
  const { shortcuts, background } = useBrowserHomeSettings();
  const wallpaperPath = useWallpaperStore(state => state.mode === "custom" ? state.customPath : null);
  const wallpaper = wallpaperPath ? convertFileSrc(wallpaperPath) : STOCK_WALLPAPER_URL;
  const backdrop = background.kind === "image" ? background.data : background.kind === "desktop" ? wallpaper : null;
  const nameField = useRef<HTMLInputElement>(null);
  const fileField = useRef<HTMLInputElement>(null);
  const { request, open, close, dialogRef } = useModalRequest<HomeDialog, null>(null, nameField);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = request?.opts;
  const shortcut = dialog?.kind === "shortcut" ? dialog.shortcut : undefined;

  useEffect(() => { void loadBrowserHomeSettings().catch(() => undefined); }, []);

  function edit(options: HomeDialog) {
    setError("");
    void open(options);
  }

  async function apply(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
      close(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { setBusy(false); }
  }

  function chooseBackground(next: BrowserBackground) {
    return saveBrowserHomeSettings(state => ({ ...state, background: next }));
  }

  return <div className="orion-browser-home" data-background={background.kind}>
    {backdrop && <div className="orion-browser-home-art" aria-hidden="true"><img src={backdrop} alt="" draggable={false} /></div>}
    <div className="orion-browser-home-flow">
      <div className="orion-browser-home-center">
        <BrowserMark surface={surface} />
        <form className="orion-browser-address orion-browser-home-search" role="search" aria-label="Web search" onSubmit={event => {
          event.preventDefault();
          const query = new FormData(event.currentTarget).get("query");
          if (typeof query === "string" && query.trim()) navigate(query);
        }}>
          <Search size={19} aria-hidden="true" />
          <input name="query" aria-label="Search the web or enter an address" placeholder="Search the web or enter an address"
            autoComplete="off" spellCheck={false} enterKeyHint="search" maxLength={2048} />
          <button className="orion-browser-icon" type="submit" aria-label="Search" title="Search"><ArrowRight size={18} /></button>
        </form>
        <ul className="orion-browser-shortcuts" aria-label="Shortcuts">
          {shortcuts.map(item => <li key={item.id}>
            <button className="orion-browser-shortcut" type="button" title={item.url} onClick={() => navigate(item.url)}>
              <span className="orion-browser-shortcut-icon" aria-hidden="true">{[...item.title][0]?.toUpperCase()}</span>
              <span className="orion-browser-shortcut-name">{item.title}</span>
            </button>
            <button className="orion-browser-icon orion-browser-shortcut-edit" type="button"
              aria-label={`Edit ${item.title}`} title={`Edit ${item.title}`} onClick={() => edit({ kind: "shortcut", shortcut: item })}><Pencil size={12} /></button>
          </li>)}
          {shortcuts.length < MAX_SHORTCUTS && <li>
            <button className="orion-browser-shortcut" type="button" onClick={() => edit({ kind: "shortcut" })}>
              <span className="orion-browser-shortcut-icon" aria-hidden="true"><Plus size={18} /></span>
              <span className="orion-browser-shortcut-name">Add shortcut</span>
            </button>
          </li>}
        </ul>
      </div>
      <footer className="orion-browser-home-footer">
        <button className="ui-button orion-browser-home-customize" type="button" onClick={() => edit({ kind: "background" })}>
          <Pencil size={13} aria-hidden="true" /> Customize new tab
        </button>
      </footer>
    </div>
    {dialog && <dialog ref={dialogRef} className="ot-prompt-overlay" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!busy) close(null); }}
      onClose={() => close(null)}
      onMouseDown={event => { if (!busy && event.target === event.currentTarget) close(null); }}>
      <section className="ot-prompt-card orion-browser-home-dialog" aria-busy={busy}>
        <h2 id={titleId} className="ot-prompt-title">{dialog.kind === "background" ? "New tab background" : shortcut ? "Edit shortcut" : "Add shortcut"}</h2>
        {dialog.kind === "background" ? <>
          <div className="orion-browser-background-options">
            <button className="ui-button" type="button" disabled={busy} aria-pressed={background.kind === "theme"}
              onClick={() => void apply(() => chooseBackground({ kind: "theme" }))}>
              <span>Orion theme</span>{background.kind === "theme" && <Check size={15} aria-hidden="true" />}
            </button>
            <button className="ui-button" type="button" disabled={busy} aria-pressed={background.kind === "desktop"}
              onClick={() => void apply(() => chooseBackground({ kind: "desktop" }))}>
              <span>Desktop wallpaper</span>{background.kind === "desktop" && <Check size={15} aria-hidden="true" />}
            </button>
            <button className="ui-button" type="button" disabled={busy} onClick={() => fileField.current?.click()}>
              <span>{background.kind === "image" ? "Replace image" : "Upload image"}</span><ImagePlus size={15} aria-hidden="true" />
            </button>
            <input ref={fileField} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void apply(async () => chooseBackground({ kind: "image", data: await readBrowserBackground(file) }));
            }} />
          </div>
          {error && <p className="orion-browser-home-dialog-error" role="alert">{error}</p>}
          <div className="ot-prompt-actions"><button className="ui-button" type="button" disabled={busy} onClick={() => close(null)}>Close</button></div>
        </> : <form className="orion-browser-shortcut-form" onSubmit={event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const url = pageAddress(String(values.get("url") ?? ""));
          if (!url) { setError("Enter a valid web address, such as example.com."); return; }
          const title = String(values.get("title") ?? "").trim() || new URL(url).hostname;
          const next = { id: shortcut?.id ?? ulid(), title, url };
          void apply(() => saveBrowserHomeSettings(state => {
            if (!shortcut && state.shortcuts.length >= MAX_SHORTCUTS) throw new Error("Remove a shortcut before adding another.");
            return { ...state, shortcuts: shortcut ? state.shortcuts.map(item => item.id === shortcut.id ? next : item) : [...state.shortcuts, next] };
          }));
        }}>
          <label>Name<input ref={nameField} className="ot-prompt-input" name="title" defaultValue={shortcut?.title} placeholder="Site name" maxLength={48} disabled={busy} /></label>
          <label>Web address<input className="ot-prompt-input" name="url" defaultValue={shortcut?.url} placeholder="example.com" required maxLength={2048} disabled={busy} /></label>
          {error && <p className="orion-browser-home-dialog-error" role="alert">{error}</p>}
          <div className="ot-prompt-actions">
            {shortcut && <button className="ui-button danger orion-browser-shortcut-remove" type="button" disabled={busy}
              onClick={() => void apply(() => saveBrowserHomeSettings(state => ({ ...state, shortcuts: state.shortcuts.filter(item => item.id !== shortcut.id) })))}>Remove</button>}
            <button className="ui-button" type="button" disabled={busy} onClick={() => close(null)}>Cancel</button>
            <button className="ui-button primary" type="submit" disabled={busy}>Save shortcut</button>
          </div>
        </form>}
      </section>
    </dialog>}
  </div>;
}
