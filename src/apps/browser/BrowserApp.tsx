import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { ArrowLeft, ArrowRight, ArrowUpRight, Globe2, Plus, RotateCw, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { BrandMark } from "@/components/BrandMark";
import { WindowChrome } from "@/shell/WindowChrome";
import { WindowOcclusionContext, useWindowVisible } from "@/shell/WindowOcclusionContext";
import { WindowXActionsContext } from "@/shell/WindowXActionsContext";
import { RosieMark } from "@/shell/dock/RosieOrb";
import { useShell } from "@/shell/store/useShell";
import { toast } from "@/store/toastStore";
import { appRegistry } from "@/plugins/appRegistry";
import { insertNote } from "@/lib/db";
import { ulid } from "ulid";
import { stopBrowserTask } from "./browserAgent";
import { BrowserHome } from "./BrowserHome";
import { BrowserSidebar, BrowserUtilityPanel, BrowserWindowXActions, type BrowserPanel } from "./BrowserSidebar";
import { loadBrowserPins } from "./browserPins";
import { useRosie } from "@/features/rosie/rosieStore";
import {
  addTab, addressOrSearch, browserRequest, closeTab, initializeBrowserSession, restoreBrowserTab, savedAddress, selectSpace, selectTab,
  siteIcon, switchBrowserProfile, updatePage, useBrowser,
  type BrowserTask, type PageState, type Tab,
} from "./browserSession";
import "./browser.css";

function BrowserTabIcon({ icon }: { icon?: string }) {
  const src = siteIcon(icon);
  const [failed, setFailed] = useState<string>();
  return src && src !== failed
    ? <img className="orion-browser-tab-favicon" src={src} alt="" draggable={false} onError={() => setFailed(src)} />
    : <Globe2 size={14} aria-hidden="true" />;
}

function report(error: unknown) {
  toast.error("Orion Browser", { body: error instanceof Error ? error.message : String(error) });
}

type BrowserRect = [left: number, top: number, width: number, height: number];

let presentation: Promise<unknown> = Promise.resolve();
let presentationVersion = 0;
function present(tab: string, frame: BrowserRect | null, cutout: BrowserRect | null = null) {
  const version = ++presentationVersion;
  // Drop stale geometry, but always hide the outgoing native view. A queued
  // hide for tab A must still run if a later request only refers to tab B.
  presentation = presentation.catch(() => undefined).then(() => frame === null || version === presentationVersion
    ? browserRequest("present", tab, { frame, cutout }) : undefined);
  return presentation;
}

function useNativePage(tab: Tab | undefined, pageView: React.RefObject<HTMLDivElement | null>) {
  const visible = useWindowVisible();
  const id = tab?.id;
  const hasPage = !!tab?.page.url;
  // WebKit allocates a tab on navigation. A fresh new-tab screen is entirely
  // local. Let pending loads finish updating history even after switching apps.
  const pollPage = !!tab?.page.loading || (visible && (hasPage || !!tab?.lastPage || !!tab?.page.failure));
  const [backdrop, setBackdrop] = useState<{ tab: string; url: string; src: string; frame: BrowserRect }>();
  useEffect(() => {
    if (!isTauri() || !id || !pollPage || document.hidden) return;
    let live = true;
    let pending = false;
    const poll = () => {
      if (!live || pending || document.hidden) return;
      pending = true;
      void browserRequest<PageState>("state", id)
        .then(page => { if (live) updatePage(id, page); }, () => undefined)
        .finally(() => { pending = false; });
    };
    poll();
    const interval = window.setInterval(poll, 350);
    return () => { live = false; window.clearInterval(interval); };
  }, [id, pollPage, visible]);

  useEffect(() => {
    if (!isTauri() || !hasPage || !id || !visible) return;
    let raf = 0;
    let previous = "";
    let observedRosie: Element | null = null;
    let backdropFrame: BrowserRect | null = null;
    let live = true;
    let capturing = false;
    let nextCapture = 0;
    const measure = () => {
      const node = pageView.current;
      if (!node) return;
      const rosiePanel = document.querySelector(".ot-rosie-panel");
      if (observedRosie !== rosiePanel) {
        if (observedRosie) elements.unobserve(observedRosie);
        rosieMoves.disconnect();
        observedRosie = rosiePanel;
        if (rosiePanel) {
          elements.observe(rosiePanel);
          rosieMoves.observe(rosiePanel, { attributes: true, attributeFilter: ["style"] });
        }
      }
      const shell = useShell.getState();
      const focused = shell.windows.some(window => window.app === "browser" && window.id === shell.focusedWindowId);
      let frame: BrowserRect | null = null;
      let cutout: BrowserRect | null = null;
      if (focused && !shell.spotlightOpen && !document.hidden &&
          !document.querySelector("dialog[open], [role='dialog'][aria-modal='true'], .ot-prompt-overlay")) {
        const rect = node.getBoundingClientRect();
        const x = Math.round(Math.max(0, rect.left)), y = Math.round(Math.max(0, rect.top));
        const right = Math.round(Math.min(innerWidth, rect.right)), bottom = Math.round(Math.min(innerHeight, rect.bottom));
        const points: [number, number][] = [[x + 3, y + 3], [right - 3, y + 3], [x + 3, bottom - 3], [right - 3, bottom - 3],
          [(x + right) / 2, (y + bottom) / 2]];
        const rosie = rosiePanel?.getBoundingClientRect();
        if (rosie) {
          const left = Math.max(x, Math.floor(rosie.left)), top = Math.max(y, Math.floor(rosie.top));
          const end = Math.min(right, Math.ceil(rosie.right)), base = Math.min(bottom, Math.ceil(rosie.bottom));
          if (left < end && top < base) cutout = [left - x, top - y, end - left, base - top];
        }
        if (right - x > 10 && bottom - y > 10 && points.every(([left, top]) => {
          const topElement = document.elementFromPoint(left, top);
          const visible = cutout && rosiePanel?.contains(topElement)
            ? document.elementsFromPoint(left, top).find(element => !rosiePanel.contains(element))
            : topElement;
          return !!visible && node.contains(visible);
        })) {
          frame = [x, y, right - x, bottom - y];
        } else {
          cutout = null;
        }
      }
      const key = JSON.stringify([frame, cutout]);
      if (key !== previous) {
        previous = key;
        void present(id, frame, cutout).catch(() => undefined);
      }

      const panelStyle = cutout && rosiePanel ? getComputedStyle(rosiePanel) : null;
      const blur = panelStyle?.getPropertyValue("backdrop-filter") || panelStyle?.getPropertyValue("-webkit-backdrop-filter");
      if (!frame || !blur || blur === "none") {
        if (backdropFrame) setBackdrop(undefined);
        backdropFrame = null;
        return;
      }
      // Native WebKit is composited above Studio. Provide a small local sample
      // to Rosie’s CSS blur only while her panel covers the page.
      backdropFrame = frame;
      if (capturing || performance.now() < nextCapture) return;
      capturing = true;
      nextCapture = performance.now() + 240;
      void presentation.then(() => live && backdropFrame
        ? browserRequest<{ jpeg?: string; url?: string }>("backdrop", id)
        : undefined).then(result => {
        if (live && backdropFrame && result?.jpeg && result.url) {
          const rect = node.getBoundingClientRect();
          const [x, y, width, height] = backdropFrame;
          setBackdrop({ tab: id, url: result.url, src: `data:image/jpeg;base64,${result.jpeg}`,
            frame: [x - rect.left, y - rect.top, width, height] });
        }
      }).catch(() => undefined).finally(() => { capturing = false; });
    };
    const schedule = () => {
      if (live && !raf) raf = requestAnimationFrame(() => { raf = 0; measure(); });
    };
    const elements = new ResizeObserver(schedule);
    if (pageView.current) elements.observe(pageView.current);
    const rosieMoves = new MutationObserver(schedule);
    const overlays = new MutationObserver(schedule);
    overlays.observe(document.body, { childList: true, subtree: true });
    const unsubscribe = useShell.subscribe(schedule);
    const interval = window.setInterval(schedule, 180);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      live = false;
      if (backdropFrame) setBackdrop(undefined);
      cancelAnimationFrame(raf);
      window.clearInterval(interval);
      elements.disconnect();
      rosieMoves.disconnect();
      overlays.disconnect();
      unsubscribe();
      window.removeEventListener("resize", schedule);
      void present(id, null).catch(() => undefined);
    };
  }, [id, hasPage, pageView, visible]);
  return backdrop && backdrop.tab === id && backdrop.url === tab?.page.url ? backdrop : undefined;
}

function BrowserTaskPanel({ tab, task }: { tab?: Tab; task: BrowserTask | null }) {
  const occluded = useContext(WindowOcclusionContext);
  const [brief, setBrief] = useState("");
  const [visual, setVisual] = useState(false);
  const [saved, setSaved] = useState("");
  const saving = useRef(false);
  const running = task?.phase === "running";
  const rosieBusy = useRosie(state => state.running);
  const send = useRosie(state => state.send);
  const current = tab && task?.tab === tab.id ? task : null;

  async function saveFindings() {
    if (!current?.answer || saving.current || saved === current.lease) return;
    saving.current = true;
    const now = Date.now();
    const title = current.sources[0]?.title ?? "Browser findings";
    const lines = [current.answer, ...current.sources.map(source => source.url)];
    try {
      if (!appRegistry.has("archives")) throw new Error("Enable Archives before saving browser findings.");
      await insertNote({
        id: ulid(), title, plaintext: lines.join("\n\n"), parent_id: null, kind: "note", location: "",
        collection_id: null, created_at: now, updated_at: now,
        blocks_json: JSON.stringify(lines.map(text => ({ type: "paragraph", content: [{ type: "text", text, styles: {} }] }))),
      });
      setSaved(current.lease);
      toast.success("Saved to Archives", { body: title });
    } catch (error) { report(error); }
    finally { saving.current = false; }
  }

  return <aside className="orion-browser-assist" aria-label="Rosie browser task">
    <header><RosieMark size={24} animate={!occluded} /><strong>Rosie</strong>
      {running && <button type="button" className="ui-button" onClick={() => void stopBrowserTask().catch(report)}>Take over</button>}
    </header>
    <div className="orion-browser-task-content">
      {current ? <>
        <p className="orion-browser-task-prompt">{current.brief}</p>
        <p className="orion-browser-activity" role="status" data-phase={current.phase}>{current.activity}</p>
        {current.steps.length > 0 && <ol>{current.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>}
        {current.answer && <p className="orion-browser-answer">{current.answer}</p>}
        {current.sources.length > 0 && <ul aria-label="Visited pages">{current.sources.map(source =>
          <li key={source.url}><a href={source.url} onClick={event => { event.preventDefault(); void openUrl(source.url).catch(report); }}>{source.title}<ArrowUpRight size={12} /></a></li>
        )}</ul>}
        {current.answer && <button className="ui-button" type="button" disabled={saved === current.lease} onClick={() => void saveFindings()}>
          {saved === current.lease ? "Saved to Archives" : "Save to Archives"}
        </button>}
      </> : <p>Rosie can read this tab, follow links, and use the site’s search.</p>}
    </div>
    <form onSubmit={event => {
      event.preventDefault();
      if (!tab?.page.url || !brief.trim() || rosieBusy || running) return;
      const prompt = brief.trim();
      setBrief("");
      setVisual(false);
      void send(`/browse ${visual ? "--visual " : ""}${prompt}`, tab).catch(report);
    }}>
      <label htmlFor="orion-browser-task">Ask Rosie to browse this tab</label>
      <textarea id="orion-browser-task" maxLength={4000} value={brief} onChange={event => setBrief(event.target.value)} placeholder="What should Rosie look for?" />
      <label className="orion-browser-capture"><input type="checkbox" checked={visual} onChange={event => setVisual(event.target.checked)} /> Include screenshots</label>
      <small>{visual ? "Visible page pixels and text go to your selected Rosie model." : "Page text goes to your selected Rosie model."}</small>
      <button className="ui-button primary" type="submit" disabled={!tab?.page.url || !brief.trim() || running || rosieBusy}>
        Share tab and run
      </button>
    </form>
  </aside>;
}

function BrowserRosieButton({ expanded, toggle }: { expanded: boolean; toggle: () => void }) {
  const occluded = useContext(WindowOcclusionContext);
  return <button className="orion-browser-icon orion-browser-rosie" type="button" title="Rosie"
    aria-label="Rosie browser assistant" aria-expanded={expanded}
    onClick={toggle}>
    <RosieMark size={34} animate={!occluded} />
  </button>;
}

export function BrowserApp() {
  const actionHosts = useContext(WindowXActionsContext);
  const { tabs, active, space, assist, task, restoring, switchingProfile } = useBrowser();
  const tab = tabs.find(item => item.id === active[space]);
  const selectedTabId = tab?.id;
  const pageView = useRef<HTMLDivElement>(null);
  const addressField = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);
  const [panel, setPanel] = useState<BrowserPanel | null>(null);
  const liveUrl = tab?.page.url ?? "";
  const addressUrl = liveUrl || tab?.lastPage?.url || "";
  const backdrop = useNativePage(switchingProfile ? undefined : tab, pageView);

  useEffect(() => { void initializeBrowserSession().catch(report); }, []);
  useEffect(() => { if (isTauri()) void loadBrowserPins().catch(report); }, []);
  useEffect(() => {
    if (selectedTabId && !restoring && !switchingProfile) void restoreBrowserTab(selectedTabId).catch(report);
  }, [selectedTabId, restoring, switchingProfile]);

  useEffect(() => {
    setEditing(false);
    setAddress("");
  }, [tab?.id]);

  const createTab = useCallback(() => {
    try { addTab(space); requestAnimationFrame(() => addressField.current?.focus()); }
    catch (error) { report(error); }
  }, [space]);

  const remove = useCallback(async (item: Tab) => {
    try {
      await stopBrowserTask(item.id);
      await closeTab(item);
    } catch (error) { report(error); }
  }, []);

  const navigate = useCallback(async (kind: "navigate" | "back" | "forward" | "reload" | "stop", url?: string, chosen?: Tab) => {
    try {
      if (useBrowser.getState().switchingProfile) return;
      const target = chosen ?? tab ?? addTab(space);
      await stopBrowserTask(target.id);
      await restoreBrowserTab(target.id);
      const retry = kind === "reload" && !target.page.url ? target.lastPage?.url : undefined;
      updatePage(target.id, await browserRequest<PageState>(retry ? "navigate" : kind, target.id, retry || url ? { url: retry ?? url } : undefined));
      setEditing(false);
      addressField.current?.blur();
    } catch (error) { report(error); }
  }, [space, tab]);

  const go = (value: string) => {
    const url = addressOrSearch(value);
    if (!url) { report("Enter a web address or search terms."); return; }
    void navigate("navigate", url);
  };

  function openPage(url: string) {
    const existing = tabs.find(item => item.space === space && savedAddress(item.page.url || item.lastPage?.url) === url);
    try {
      if (existing) selectTab(existing);
      else void navigate("navigate", url, addressUrl ? addTab(space) : tab);
      setPanel(null);
    } catch (error) { report(error); }
  }

  function closePanel() {
    setPanel(null);
    if (panel) document.getElementById(`orion-browser-${panel}-trigger`)?.focus();
  }

  useEffect(() => {
    function process(key: string) {
      if (key === "l") { addressField.current?.focus(); addressField.current?.select(); }
      else if (key === "r" && addressUrl) void navigate("reload");
      else if (key === "t") createTab();
      else if (key === "w" && tab) void remove(tab);
      else if (key === "k") useShell.getState().openSpotlight();
    }
    const fromNative = (event: Event) => process((event as CustomEvent<string>).detail);
    const fromChrome = (event: KeyboardEvent) => {
      const shell = useShell.getState();
      if (!shell.windows.some(window => window.id === shell.focusedWindowId && window.app === "browser") ||
          shell.spotlightOpen || document.querySelector("dialog[open], .ot-prompt-overlay, .ot-rosie-overlay") ||
          !event.metaKey || event.shiftKey || event.altKey || !["l", "r", "t", "w"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      process(event.key);
    };
    window.addEventListener("orion-browser-key", fromNative);
    window.addEventListener("keydown", fromChrome, true);
    return () => {
      window.removeEventListener("orion-browser-key", fromNative);
      window.removeEventListener("keydown", fromChrome, true);
    };
  }, [tab, createTab, remove, navigate, addressUrl]);

  const loading = restoring || switchingProfile;
  const inWindowX = actionHosts !== undefined;
  const tools = { loading, panel, address: addressUrl, openPage, toggle: (next: BrowserPanel) => {
    setPanel(panel === next ? null : next);
    useBrowser.setState({ assist: false });
  } };

  return <WindowChrome className={`orion-browser${inWindowX ? " orion-browser-windowx" : ""}`} label="Orion Browser" rail={
    !inWindowX && <BrowserSidebar {...tools} />
  }>
    {actionHosts && <BrowserWindowXActions {...tools} hosts={actionHosts} />}
    {loading ? <div className="orion-browser-startup" data-window-drag>
      <p role="status">{restoring ? "Restoring tabs…" : "Opening profile…"}</p>
    </div> : <div className="orion-browser-surface">
      <div className="orion-browser-tabs" data-window-drag>
        <div className="orion-browser-spaces" aria-label="Browser spaces">
          <button type="button" aria-pressed={space === "personal"} onClick={() => { try { selectSpace("personal"); } catch (error) { report(error); } }}>Personal</button>
          <button type="button" aria-pressed={space === "rosie"} onClick={() => { try { selectSpace("rosie"); } catch (error) { report(error); } }}>Rosie{task?.phase === "running" && <span className="orion-browser-running" aria-label="Working" />}</button>
        </div>
        <div className="orion-browser-tab-list" aria-label="Open tabs">
          {tabs.filter(item => item.space === space).map(item => <div className="orion-browser-tab" data-active={item.id === tab?.id} key={item.id}>
            <button className="orion-browser-tab-label" type="button" aria-pressed={item.id === tab?.id} onClick={() => selectTab(item)}>
              <BrowserTabIcon icon={item.page.icon} /><span>{item.page.title || item.lastPage?.title || (item.page.loading ? "Loading…" : "New tab")}</span>
            </button>
            <button className="orion-browser-icon" type="button" title="Close tab" aria-label={`Close ${item.page.title || "new tab"}`} onClick={() => void remove(item)}><X size={13} /></button>
          </div>)}
        </div>
        <button className="orion-browser-icon" type="button" aria-label="New tab" title="New tab (⌘T)" onClick={createTab}><Plus size={17} /></button>
      </div>
      <div className="orion-browser-bar">
        <button className="orion-browser-icon" type="button" title="Back" aria-label="Back" disabled={!tab?.page.back} onClick={() => void navigate("back")}><ArrowLeft size={17} /></button>
        <button className="orion-browser-icon" type="button" title="Forward" aria-label="Forward" disabled={!tab?.page.forward} onClick={() => void navigate("forward")}><ArrowRight size={17} /></button>
        <button className="orion-browser-icon" type="button" title={tab?.page.loading ? "Stop loading" : "Reload"} aria-label={tab?.page.loading ? "Stop loading" : "Reload"} disabled={!addressUrl && !tab?.page.loading} onClick={() => void navigate(tab?.page.loading ? "stop" : "reload")}>{tab?.page.loading ? <X size={17} /> : <RotateCw size={16} />}</button>
        <form className="orion-browser-address" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setEditing(false);
        }} onSubmit={event => {
          event.preventDefault();
          go(editing ? address : addressUrl);
        }}>
          <BrandMark className="orion-browser-address-mark" decorative />
          <input ref={addressField} aria-label="Search or enter an address" placeholder="Search or enter an address" autoComplete="off" spellCheck={false} enterKeyHint="go"
            value={editing ? address : addressUrl} onChange={event => { setEditing(true); setAddress(event.target.value); }}
            onFocus={event => { setAddress(addressUrl); setEditing(true); event.target.select(); }}
          />
          <button className="orion-browser-icon" type="submit" aria-label="Go" title="Go" onMouseDown={event => event.preventDefault()}><ArrowRight size={15} /></button>
        </form>
        <BrowserRosieButton expanded={assist && !panel} toggle={() => {
          setPanel(null);
          useBrowser.setState({ assist: !!panel || !assist });
        }} />
      </div>
      <div className="orion-browser-body">
        {panel && <BrowserUtilityPanel panel={panel} page={tab?.page} address={addressUrl} close={closePanel} openPage={openPage}
          switchTo={async id => {
            try { await switchBrowserProfile(id, stopBrowserTask); }
            catch (error) { report(error); }
          }} />}
        <div className="orion-browser-page" data-live={!!liveUrl}>
          <div ref={pageView} className="orion-browser-viewport" aria-label="Webpage">
            {!isTauri() ? <div className="orion-browser-empty"><Globe2 size={44} /><p>Open Orion Browser in the macOS Studio app.</p></div> :
              !liveUrl && (addressUrl || tab?.page.loading) ? <div className="orion-browser-empty"><Globe2 size={36} />{!tab?.page.failure && <p role="status">Opening page…</p>}</div> :
              !liveUrl ? <BrowserHome key={selectedTabId ?? space} surface={pageView} navigate={go} /> :
                backdrop ? <img className="orion-browser-backdrop" src={backdrop.src} alt="" aria-hidden="true"
                  style={{ left: backdrop.frame[0], top: backdrop.frame[1], width: backdrop.frame[2], height: backdrop.frame[3] }} /> :
                <div className="orion-browser-empty" aria-hidden="true"><Globe2 size={36} /></div>}
          </div>
        </div>
        {assist && !panel && <BrowserTaskPanel tab={tab} task={task} />}
      </div>
      {tab?.page.failure && <div className="orion-browser-error" role="alert">{tab.page.failure}</div>}
    </div>}
  </WindowChrome>;
}
