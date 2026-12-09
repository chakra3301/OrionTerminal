import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Check, Download, FolderOpen, History, Pencil, Plus, Settings2, Trash2, Users, X } from "lucide-react";
import { ulid } from "ulid";
import { WindowRail } from "@/shell/WindowChrome";
import type { WindowXActionHosts } from "@/shell/WindowXActionsContext";
import { useControlPanel } from "@/store/controlPanelStore";
import { BrowserWindowControls } from "./BrowserWindowControls";
import { loadBrowserPins, MAX_PINS, saveBrowserPins, useBrowserPins, type BrowserPin } from "./browserPins";
import { browserAdBlocker, browserRequest, MAX_PROFILES, nameBrowserProfile, pageAddress, savedAddress, siteIcon, useBrowser, type AdBlockerState, type PageState } from "./browserSession";
import "./browserSidebar.css";

export type BrowserPanel = "settings" | "history" | "downloads" | "profiles";
const panels = {
  settings: { label: "Settings", icon: Settings2 },
  history: { label: "History", icon: History },
  downloads: { label: "Downloads", icon: Download },
  profiles: { label: "Profiles", icon: Users },
};
const utilities = ["history", "downloads", "profiles"] as const;
const downloadRequestId = ulid();
const visitTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function PinIcon({ pin }: { pin: BrowserPin }) {
  const src = siteIcon(pin.icon);
  const [failed, setFailed] = useState<string>();
  const [loaded, setLoaded] = useState<string>();
  return <span className="orion-browser-pin-art" aria-hidden="true">
    {src && failed !== src && <img src={src} alt="" referrerPolicy="no-referrer" draggable={false}
      onError={() => setFailed(src)} onLoad={() => setLoaded(src)} hidden={loaded !== src} />}
    {(!src || failed === src || loaded !== src) && (pin.id === "x" && new URL(pin.url).hostname === "x.com" ? "𝕏" : [...pin.title][0]?.toUpperCase())}
  </span>;
}

type BrowserToolsProps = {
  panel: BrowserPanel | null; address: string; toggle: (panel: BrowserPanel) => void; openPage: (url: string) => void;
  loading: boolean;
};

function BrowserPinButtons({ address, openPage }: Pick<BrowserToolsProps, "address" | "openPage">) {
  const pins = useBrowserPins(state => state.pins);
  const current = savedAddress(address);
  return pins.map(pin => <button className="orion-browser-pin" type="button" key={pin.id}
    title={pin.title} aria-label={`Open ${pin.title}`} data-current={current === pin.url}
    onClick={() => openPage(pin.url)}><PinIcon pin={pin} /></button>);
}

function BrowserPanelButton({ name, panel, toggle, accent = false, children }: Pick<BrowserToolsProps, "panel" | "toggle"> & {
  name: BrowserPanel; accent?: boolean; children?: ReactNode;
}) {
  const { icon: Icon, label } = panels[name];
  return <button id={`orion-browser-${name}-trigger`}
    className={accent ? "ot-window-accent-strip" : "orion-browser-icon"}
    type="button" title={label} aria-label={label} aria-expanded={panel === name} aria-controls={panel === name ? "orion-browser-utility" : undefined}
    onClick={() => toggle(name)}><Icon size={accent ? 10 : 16} aria-hidden="true" />{children}</button>;
}

export function BrowserSidebar({ panel, address, toggle, openPage, loading }: BrowserToolsProps) {
  return <WindowRail label="Browser sidebar" controls={<BrowserWindowControls />}
    accent={loading ? undefined : <BrowserPanelButton name="settings" panel={panel} toggle={toggle} accent />}
    footer={!loading && <div className="orion-browser-rail-utilities">
      {utilities.map(name => <BrowserPanelButton key={name} name={name} panel={panel} toggle={toggle} />)}
    </div>}>
    {!loading && <div className="orion-browser-pins" aria-label="Pinned sites" data-window-drag>
      <BrowserPinButtons address={address} openPage={openPage} />
    </div>}
  </WindowRail>;
}

export function BrowserWindowXActions({ panel, address, toggle, openPage, loading, hosts }: BrowserToolsProps & {
  hosts: WindowXActionHosts;
}) {
  if (loading) return null;
  return <>
    {createPortal(<BrowserPanelButton name="settings" panel={panel} toggle={toggle} accent>
      <span className="ot-windowx-accent-hits" aria-hidden="true">
        <span className="ot-windowx-accent-elbow" />
      </span>
    </BrowserPanelButton>, hosts.accent)}
    {createPortal(<nav className="orion-browser-windowx-pins" aria-label="Pinned sites">
      <BrowserPinButtons address={address} openPage={openPage} />
    </nav>, hosts.pins)}
    {createPortal(<nav className="orion-browser-windowx-actions" aria-label="Browser tools">
      {utilities.map(name => <BrowserPanelButton key={name} name={name} panel={panel} toggle={toggle} />)}
    </nav>, hosts.utilities)}
  </>;
}

function BrowserAdBlocker() {
  const [blocker, setBlocker] = useState<AdBlockerState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const status = blocker?.status;
  useEffect(() => {
    if (busy || (status && status !== "starting")) return;
    let live = true;
    let timer: number | undefined;
    async function refresh() {
      try {
        const next = await browserAdBlocker();
        if (!live) return;
        setBlocker(next);
        if (next.status === "starting") timer = window.setTimeout(refresh, 500);
      } catch {
        if (live) setError("Ad blocker status is unavailable.");
      }
    }
    void refresh();
    return () => { live = false; window.clearTimeout(timer); };
  }, [busy, status]);

  async function toggle(enabled: boolean) {
    setBusy(true);
    setError("");
    try { setBlocker(await browserAdBlocker(enabled)); }
    catch { setError("Could not change ad blocking. Try again."); }
    finally { setBusy(false); }
  }

  const description = status === "active" ? "On. Blocks requests to common third-party ad networks." :
    status === "off" ? "Off. Sites can load ads." : status === "unavailable" ? "Rules couldn’t load. Turn off and on to retry." :
    "Preparing the built-in ad rules…";
  return <section className="orion-browser-panel-group" aria-labelledby="orion-browser-ad-blocker-title">
    <div className="orion-browser-blocker-heading">
      <h3 id="orion-browser-ad-blocker-title">Ad blocker</h3>
      <input type="checkbox" role="switch" aria-labelledby="orion-browser-ad-blocker-title" aria-describedby="orion-browser-ad-blocker-status"
        checked={blocker?.enabled ?? false} disabled={!blocker || busy} onChange={event => void toggle(event.target.checked)} />
    </div>
    <p id="orion-browser-ad-blocker-status" className="orion-browser-blocker-note" role="status">
      {error || description}{!error && (status === "active" || status === "off") && " Reload an open page to see the change."}
    </p>
  </section>;
}

function BrowserSettings({ page, address }: { page?: PageState; address: string }) {
  const pins = useBrowserPins(state => state.pins);
  const [draft, setDraft] = useState<BrowserPin | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  const current = savedAddress(address);
  const canPin = !!current && !pins.some(pin => pin.url === current) && pins.length < MAX_PINS;
  useEffect(() => { void loadBrowserPins().catch(error => setError(String(error.message ?? error))); }, []);
  useEffect(() => { if (draft) name.current?.focus(); }, [draft?.id]);

  async function change(update: (items: BrowserPin[]) => BrowserPin[], closeDraft = false) {
    setBusy(true);
    setError("");
    try {
      await saveBrowserPins(update);
      if (closeDraft) setDraft(null);
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }

  function storePin(pin: BrowserPin) {
    return change(items => {
      if (items.some(item => item.id !== pin.id && item.url === pin.url)) throw new Error("That site is already pinned.");
      if (items.some(item => item.id === pin.id)) return items.map(item => item.id === pin.id ? pin : item);
      if (items.length >= MAX_PINS) throw new Error("Remove a pin before adding another.");
      return [...items, pin];
    }, true);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const inputs = new FormData(event.currentTarget);
    const address = savedAddress(pageAddress(String(inputs.get("url") ?? "")));
    if (!address) { setError("Enter a valid web address."); return; }
    const origin = new URL(address).origin;
    const oldAddress = savedAddress(draft.url);
    const currentIcon = page?.url && new URL(page.url).origin === origin ? siteIcon(page.icon) : undefined;
    const savedIcon = oldAddress && new URL(oldAddress).origin === origin ? siteIcon(draft.icon) : undefined;
    void storePin({ id: draft.id, url: address, title: String(inputs.get("name") ?? "").trim() || new URL(address).hostname,
      icon: currentIcon ?? savedIcon });
  }

  function move(id: string, offset: number) {
    void change(items => {
      const index = items.findIndex(item => item.id === id);
      const target = index + offset;
      const pin = items[index];
      const neighbor = items[target];
      if (!pin || !neighbor) return items;
      const next = [...items];
      next[index] = neighbor;
      next[target] = pin;
      return next;
    });
  }

  return <>
    <button className="ui-button orion-browser-panel-option" type="button" onClick={() => useControlPanel.getState().show("theme")}>Studio appearance</button>
    <BrowserAdBlocker />
    <section className="orion-browser-panel-group" aria-label="Pinned sites">
      <h3>Pinned sites</h3>
      <ul className="orion-browser-panel-list">
        {pins.map((pin, index) => <li className="orion-browser-panel-row" key={pin.id}>
          <PinIcon pin={pin} /><span className="orion-browser-row-name" title={pin.url}>{pin.title}</span>
          <button className="orion-browser-icon" type="button" disabled={busy || index === 0} aria-label={`Move ${pin.title} up`} title="Move up" onClick={() => move(pin.id, -1)}><ArrowUp size={13} /></button>
          <button className="orion-browser-icon" type="button" disabled={busy || index === pins.length - 1} aria-label={`Move ${pin.title} down`} title="Move down" onClick={() => move(pin.id, 1)}><ArrowDown size={13} /></button>
          <button className="orion-browser-icon" type="button" disabled={busy} aria-label={`Edit pin ${pin.title}`} title="Edit pin" onClick={() => { setError(""); setDraft(pin); }}><Pencil size={13} /></button>
        </li>)}
      </ul>
      {draft ? <form className="orion-browser-panel-form" key={draft.id} onSubmit={submit}>
        <label>Name<input ref={name} name="name" defaultValue={draft.title} placeholder="Site name" maxLength={48} disabled={busy} /></label>
        <label>Web address<input name="url" defaultValue={draft.url} placeholder="example.com" required maxLength={2048} disabled={busy} /></label>
        <div className="orion-browser-panel-actions">
          {pins.some(pin => pin.id === draft.id) && <button className="ui-button danger" type="button" disabled={busy} title="Remove pin" aria-label={`Remove pin ${draft.title}`}
            onClick={() => void change(items => items.filter(pin => pin.id !== draft.id), true)}><Trash2 size={14} /></button>}
          <button className="ui-button" type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
          <button className="ui-button primary" type="submit" disabled={busy}>Save pin</button>
        </div>
      </form> : <div className="orion-browser-panel-actions">
        <button className="ui-button" type="button" disabled={busy || pins.length >= MAX_PINS}
          onClick={() => { setError(""); setDraft({ id: ulid(), title: "", url: "" }); }}><Plus size={14} /> Add site</button>
        {canPin && <button className="ui-button" type="button" disabled={busy} onClick={() => void storePin({ id: ulid(), url: current,
          title: page?.title.trim().slice(0, 48) || new URL(current).hostname, icon: page && savedAddress(page.url) === current ? siteIcon(page.icon) : undefined })}>Pin current tab</button>}
      </div>}
      {error && <p className="orion-browser-panel-error" role="alert">{error}</p>}
    </section>
  </>;
}

function BrowserHistory({ openPage }: { openPage: (url: string) => void }) {
  const history = useBrowser(state => state.history);
  if (!history.length) return <p className="orion-browser-panel-empty">Sites you visit in this profile appear here.</p>;
  return <ul className="orion-browser-panel-list">{history.map(entry => <li key={entry.url}>
    <button className="orion-browser-panel-entry" type="button" title={entry.url} onClick={() => openPage(entry.url)}>
      <span className="orion-browser-row-name">{entry.title || new URL(entry.url).hostname}</span>
      <small>{new URL(entry.url).hostname} · {visitTime.format(entry.visited)}</small>
    </button>
  </li>)}</ul>;
}

type BrowserDownload = { id: string; name: string; status: "saving" | "complete" | "failed" | "interrupted" };
const downloadStatus = { saving: "Downloading…", complete: "Saved", failed: "Download failed", interrupted: "Interrupted" };

function BrowserDownloads() {
  const [items, setItems] = useState<BrowserDownload[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [revealError, setRevealError] = useState("");
  useEffect(() => {
    let mounted = true;
    let timer: number;
    async function refresh() {
      try {
        const result = await browserRequest<{ items: BrowserDownload[] }>("downloads", downloadRequestId);
        if (mounted) {
          setItems(result.items);
          setLoadFailed(false);
        }
      } catch {
        if (mounted) setLoadFailed(true);
      }
      if (mounted) timer = window.setTimeout(refresh, 1250);
    }
    void refresh();
    return () => { mounted = false; clearTimeout(timer); };
  }, []);
  return <>
    {items?.length ? <ul className="orion-browser-panel-list">{items.map(item => <li className="orion-browser-panel-row" key={item.id}>
      <div className="orion-browser-download-name"><span className="orion-browser-row-name" title={item.name}>{item.name}</span><small>{downloadStatus[item.status]}</small></div>
      {item.status === "complete" && <button className="orion-browser-icon" type="button" title="Show in Finder" aria-label={`Show ${item.name} in Finder`}
        onClick={() => { setRevealError(""); void browserRequest("reveal_download", downloadRequestId, { id: item.id }).catch(error => setRevealError(String(error))); }}><FolderOpen size={16} /></button>}
    </li>)}</ul> : !loadFailed && <p className="orion-browser-panel-empty">{items ? "Files you download in Orion Browser appear here." : "Loading downloads…"}</p>}
    {loadFailed && <p className="orion-browser-panel-error" role="alert">Downloads could not be loaded.</p>}
    {revealError && <p className="orion-browser-panel-error" role="alert">{revealError}</p>}
  </>;
}

function BrowserProfiles({ switchTo }: { switchTo: (id: string) => Promise<void> }) {
  const { profile, profiles } = useBrowser();
  const [draft, setDraft] = useState<{ id?: string; name: string } | null>(null);
  const [error, setError] = useState("");
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => { if (draft) name.current?.focus(); }, [draft]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    try {
      const id = nameBrowserProfile(String(new FormData(event.currentTarget).get("name") ?? ""), draft.id);
      setDraft(null);
      setError("");
      if (!draft.id) void open(id);
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
  }

  async function open(id: string) {
    setError("");
    try { await switchTo(id); }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); }
  }

  return <>
    <ul className="orion-browser-panel-list">{profiles.map(item => <li className="orion-browser-panel-row" key={item.id}>
      <button className="orion-browser-panel-entry" data-current={item.id === profile} type="button" aria-current={item.id === profile ? "true" : undefined}
        onClick={() => void open(item.id)}><span className="orion-browser-row-name">{item.name}</span>{item.id === profile && <Check size={15} />}</button>
      <button className="orion-browser-icon" type="button" aria-label={`Rename ${item.name}`} title="Rename profile" onClick={() => setDraft(item)}><Pencil size={13} /></button>
    </li>)}</ul>
    {draft ? <form className="orion-browser-panel-form" key={draft.id ?? "new"} onSubmit={submit}>
      <label>Profile name<input ref={name} name="name" defaultValue={draft.name} maxLength={48} placeholder="Work, research…" required /></label>
      <div className="orion-browser-panel-actions">
        <button className="ui-button" type="button" onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
        <button className="ui-button primary" type="submit">{draft.id ? "Save name" : "Create profile"}</button>
      </div>
    </form> : <div className="orion-browser-panel-actions">
      <button className="ui-button" type="button" disabled={profiles.length >= MAX_PROFILES} onClick={() => setDraft({ name: "" })}><Plus size={14} /> New profile</button>
    </div>}
    {error && <p className="orion-browser-panel-error" role="alert">{error}</p>}
  </>;
}

export function BrowserUtilityPanel({ panel, page, address, close, switchTo, openPage }: {
  panel: BrowserPanel; page?: PageState; address: string; close: () => void;
  switchTo: (id: string) => Promise<void>; openPage: (url: string) => void;
}) {
  const title = panels[panel].label;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [panel]);
  return <aside className="orion-browser-utility-panel" id="orion-browser-utility" aria-label={title} onKeyDown={event => {
    if (event.key === "Escape") { event.stopPropagation(); close(); }
  }}>
    <header><h2 ref={heading} tabIndex={-1}>{title}</h2>
      <button className="orion-browser-icon" type="button" aria-label={`Close ${title}`} title="Close panel" onClick={close}><X size={16} /></button>
    </header>
    <div className="orion-browser-utility-content">
      {panel === "settings" && <BrowserSettings page={page} address={address} />}
      {panel === "history" && <BrowserHistory openPage={openPage} />}
      {panel === "downloads" && <BrowserDownloads />}
      {panel === "profiles" && <BrowserProfiles switchTo={switchTo} />}
    </div>
  </aside>;
}
