import { invoke, isTauri } from "@tauri-apps/api/core";
import { ulid } from "ulid";
import { create } from "zustand";
import { getAppState, setAppState } from "@/lib/db";
import { log } from "@/lib/log";
import { serialQueue } from "@/lib/serialQueue";
import { appRegistry } from "@/plugins/appRegistry";
import { useShell } from "@/shell/store/useShell";

export type Space = "personal" | "rosie";
export type PageState = { url: string; title: string; loading: boolean; back: boolean; forward: boolean; failure: string; icon?: string };
type SavedPage = Pick<PageState, "url" | "title">;
export type HistoryEntry = SavedPage & { visited: number };
export type AdBlockerState = { enabled: boolean; status: "active" | "off" | "starting" | "unavailable" };
export type Tab = { id: string; space: Space; page: PageState; lastPage?: SavedPage; restore?: boolean };
export type Snapshot = {
  title: string; url: string; generation: string; text: string;
  links: { reference: number; name: string }[];
  searches: { reference: number; name: string }[];
  canScrollDown: boolean; screenshotAllowed: boolean;
};
export type Source = { title: string; url: string };
export type BrowserTask = {
  tab: string; lease: string; brief: string; phase: "running" | "done" | "stopped" | "error";
  activity: string; steps: string[]; answer?: string; sources: Source[];
};

const blank: PageState = { url: "", title: "", loading: false, back: false, forward: false, failure: "" };
const makeTab = (space: Space): Tab => ({ id: ulid(), space, page: blank });
const initialTab = makeTab("personal");
const MAX_TABS = 24;
const MAX_HISTORY = 120;
export const MAX_PROFILES = 12;
const DEFAULT_PROFILE = "default";
const SESSION_KEY = "browser.session";
let sessionReady: Promise<void> | undefined;
const restoringTabs = new Map<string, Promise<void>>();

export const useBrowser = create<{
  tabs: Tab[]; space: Space; active: Record<Space, string | undefined>; assist: boolean; task: BrowserTask | null; restoring: boolean;
  profile: string; profiles: BrowserProfile[]; history: HistoryEntry[]; switchingProfile: boolean;
}>(() => ({
  tabs: [initialTab], space: "personal", active: { personal: initialTab.id, rosie: undefined }, assist: false, task: null,
  restoring: true, profile: DEFAULT_PROFILE, profiles: [{ id: DEFAULT_PROFILE, name: "Default" }], history: [], switchingProfile: false,
}));

type SavedTab = { id: string; space: Space; lastPage?: SavedPage };
type SavedSession = { version: 1; space: Space; active?: Partial<Record<Space, string>>; tabs: SavedTab[]; history?: HistoryEntry[] };
type BrowserProfile = { id: string; name: string; session?: SavedSession };
type SavedBrowser = SavedSession & { profile?: string; profiles?: BrowserProfile[] };
const isSpace = (value: unknown): value is Space => value === "personal" || value === "rosie";
const validProfileId = (id: unknown) => typeof id === "string" &&
  (id === DEFAULT_PROFILE || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id));

function readSession(saved: SavedSession) {
  if (saved.version !== 1 || !Array.isArray(saved.tabs) || !isSpace(saved.space)) {
    throw new Error("Orion Browser could not restore the saved session.");
  }
  const seen = new Set<string>();
  const tabs: Tab[] = [];
  for (const row of saved.tabs.slice(0, MAX_TABS)) {
    if (!row || typeof row.id !== "string" || !/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(row.id) || seen.has(row.id) || !isSpace(row.space)) continue;
    seen.add(row.id);
    const url = savedAddress(row.lastPage?.url);
    const title = typeof row.lastPage?.title === "string" ? row.lastPage.title.slice(0, 240) : "";
    tabs.push({ id: row.id, space: row.space, page: blank, ...(url ? { lastPage: { url, title }, restore: true } : {}) });
  }
  const selected = (space: Space) => tabs.find(tab => tab.space === space && tab.id === saved.active?.[space])?.id
    ?? tabs.find(tab => tab.space === space)?.id;
  const active = { personal: selected("personal"), rosie: selected("rosie") };
  if (!active[saved.space]) {
    const tab = makeTab(saved.space);
    if (tabs.length < MAX_TABS) { tabs.push(tab); active[saved.space] = tab.id; }
  }
  const history = (Array.isArray(saved.history) ? saved.history.slice(0, MAX_HISTORY) : []).flatMap(entry => {
    const url = savedAddress(entry?.url);
    return url && typeof entry.title === "string" && typeof entry.visited === "number"
      && entry.visited >= 0 && entry.visited <= 8.64e15
      ? [{ url, title: entry.title.slice(0, 240), visited: entry.visited }] : [];
  });
  return { tabs, space: active[saved.space] ? saved.space : "personal" as const, active, history };
}

export function savedAddress(value: unknown): string | null {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return null;
  const address = pageAddress(value);
  if (!address) return null;
  const url = new URL(address);
  const credential = /^(?:code|state|session|key|auth|password|credential|assertion)$|(?:token|secret|saml|signature)/i;
  for (const name of new Set(url.searchParams.keys())) if (credential.test(name)) url.searchParams.delete(name);
  const fragment = url.hash.slice(1);
  const fragmentParams = new URLSearchParams(fragment.slice(fragment.indexOf("?") + 1));
  if (fragment.includes("=") && [...fragmentParams.keys()].some(name => credential.test(name))) url.hash = "";
  return url.href;
}

function sessionData(state: ReturnType<typeof useBrowser.getState>): SavedSession {
  const { tabs, space, active, history } = state;
  return { version: 1, space, active, tabs: tabs.map(({ id, space, lastPage }) => ({ id, space, lastPage })),
    ...(history.length ? { history } : {}) };
}

function browserData(state: ReturnType<typeof useBrowser.getState>): SavedBrowser {
  const session = sessionData(state);
  const { profile, profiles } = state;
  const [only] = profiles;
  return profiles.length === 1 && only?.id === DEFAULT_PROFILE && only.name === "Default"
    ? session : { ...session, profile, profiles };
}

export function initializeBrowserSession() {
  if (!sessionReady) sessionReady = (async () => {
    try {
      if (!isTauri()) return;
      const saved = await getAppState<SavedBrowser>(SESSION_KEY, true);
      if (saved) {
        const profiles = (Array.isArray(saved.profiles) ? saved.profiles.slice(0, MAX_PROFILES) : []).filter(item =>
          item && validProfileId(item.id) && typeof item.name === "string" && item.name.trim());
        if (!profiles.some(item => item.id === DEFAULT_PROFILE)) profiles.unshift({ id: DEFAULT_PROFILE, name: "Default" });
        const profile = profiles.find(item => item.id === saved.profile)?.id ?? DEFAULT_PROFILE;
        useBrowser.setState({ ...readSession(saved), profile, profiles });
      }
      const save = serialQueue();
      let fingerprint = JSON.stringify(browserData(useBrowser.getState()));
      useBrowser.subscribe((state, previous) => {
        if (state.tabs === previous.tabs && state.active === previous.active && state.space === previous.space &&
            state.history === previous.history && state.profiles === previous.profiles) return;
        const session = browserData(state);
        const next = JSON.stringify(session);
        if (next === fingerprint) return;
        fingerprint = next;
        void save(() => setAppState(SESSION_KEY, session)).catch(error => {
          if (fingerprint === next) fingerprint = "";
          log.warn("Could not save Orion Browser session", error);
        });
      });
    } finally {
      useBrowser.setState({ restoring: false });
    }
  })();
  return sessionReady;
}

export function browserRequest<T>(kind: string, tab: string, arguments_: Record<string, unknown> = {}) {
  const { profile, tabs, switchingProfile } = useBrowser.getState();
  if (kind === "navigate") {
    if (switchingProfile) return Promise.reject(new Error("Wait for the browser profile to open."));
    if (!tabs.some(item => item.id === tab)) return Promise.reject(new Error("This browser tab is closed."));
  }
  const storage = kind === "navigate" && profile !== DEFAULT_PROFILE ? { profile } : {};
  return invoke<T>("orion_browser", { request: { kind, tab, ...arguments_, ...storage } });
}

export function browserAdBlocker(enabled?: boolean) {
  return invoke<AdBlockerState>("orion_browser", { request: enabled === undefined
    ? { kind: "ad_blocker_status" } : { kind: "set_ad_blocker", enabled } });
}

export function siteIcon(value: unknown) {
  return typeof value === "string" && value.length <= 8192 &&
    /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : undefined;
}

export function nameBrowserProfile(name: string, id?: string) {
  const title = name.trim().slice(0, 48);
  if (!title) throw new Error("Enter a profile name.");
  const { profiles, switchingProfile } = useBrowser.getState();
  if (switchingProfile) throw new Error("Wait for the browser profile to open.");
  if (profiles.some(item => item.id !== id && item.name.toLowerCase() === title.toLowerCase())) throw new Error("A profile already uses that name.");
  if (id) {
    useBrowser.setState({ profiles: profiles.map(item => item.id === id ? { ...item, name: title } : item) });
  } else {
    if (profiles.length >= MAX_PROFILES) throw new Error("The browser has reached its profile limit.");
    id = crypto.randomUUID();
    useBrowser.setState({ profiles: [...profiles, { id, name: title }] });
  }
  return id;
}

export async function switchBrowserProfile(id: string, releaseTask: () => Promise<void>) {
  const state = useBrowser.getState();
  const target = state.profiles.find(item => item.id === id);
  if (state.switchingProfile || !target || id === state.profile) return;
  const next = readSession(target.session ?? { version: 1, space: "personal", tabs: [] });
  useBrowser.setState({ switchingProfile: true });
  try {
    await releaseTask();
    await Promise.all(state.tabs.map(tab => restoringTabs.get(tab.id)?.catch(() => undefined)));
    const session = sessionData(useBrowser.getState());
    const closed = await Promise.allSettled(state.tabs.map(tab => browserRequest("close", tab.id)));
    if (closed.some(result => result.status === "rejected")) {
      useBrowser.setState(readSession(session));
      throw new Error("The current profile could not close. Try again.");
    }
    useBrowser.setState({ ...next, profile: id, task: null, assist: false, profiles: state.profiles.map(item =>
      item.id === state.profile ? { ...item, session } : item.id === id ? { id, name: item.name } : item) });
  } finally { useBrowser.setState({ switchingProfile: false }); }
}

export function updateTask(lease: string, patch: Partial<BrowserTask>) {
  useBrowser.setState(({ task }) => task?.lease === lease ? { task: { ...task, ...patch } } : {});
}

export function pageAddress(value: string): string | null {
  const text = value.trim();
  if (!text || text.length > 8192 || /\s/.test(text)) return null;
  try {
    const url = new URL(/^(?:[a-z][\w+.-]*:\/\/|https?:)/i.test(text) ? text : `https://${text}`);
    if (!["https:", "http:"].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

export function addressOrSearch(value: string): string | null {
  const text = value.trim();
  if (!text || text.length > 2048) return null;
  const hasScheme = /^(?:[a-z][\w+.-]*:\/\/|https?:|file:|data:|javascript:|about:)/i.test(text);
  const looksLikeHost = !/\s/.test(text) && /^(?:[^/]+\.[^/]+|localhost(?:[:/]|$)|\[::1\])/i.test(text);
  if (hasScheme || looksLikeHost) return pageAddress(text);
  return `https://duckduckgo.com/?${new URLSearchParams({ q: text, km: "m", kw: "w" })}`;
}

export function openBrowser(tab?: Tab) {
  if (!isTauri() || !appRegistry.has("browser")) throw new Error("Open Orion Browser in the macOS Studio app.");
  if (tab) selectTab(tab);
  useShell.getState().openApp("browser");
}

export function selectTab(tab: Tab) {
  useBrowser.setState(({ active, tabs, switchingProfile }) => switchingProfile || !tabs.some(item => item.id === tab.id) ? {} :
    ({ space: tab.space, active: { ...active, [tab.space]: tab.id } }));
}

export function selectSpace(space: Space) {
  const { active, tabs, switchingProfile } = useBrowser.getState();
  if (switchingProfile) return;
  if (active[space] || tabs.length >= MAX_TABS) useBrowser.setState({ space });
  else addTab(space);
}

export function addTab(space: Space) {
  const { tabs, active, switchingProfile } = useBrowser.getState();
  if (switchingProfile) throw new Error("Wait for the browser profile to open.");
  if (tabs.length >= MAX_TABS) throw new Error("Close a tab before opening another.");
  const tab = makeTab(space);
  useBrowser.setState({ tabs: [...tabs, tab], space, active: { ...active, [space]: tab.id } });
  return tab;
}

export function updatePage(id: string, page: PageState) {
  useBrowser.setState(state => {
    const { tabs, history } = state;
    const tab = tabs.find(item => item.id === id);
    if (!tab || tab.restore || (Object.keys(page) as (keyof PageState)[]).every(key => page[key] === tab.page[key])) return state;
    const url = !page.loading && !page.failure ? savedAddress(page.url) : null;
    const lastPage = url ? { url, title: page.title.slice(0, 240) } : tab.lastPage;
    const newest = history[0];
    const nextHistory = url && lastPage && url !== tab.lastPage?.url
      ? [{ ...lastPage, visited: Date.now() }, ...history.filter(item => item.url !== url)].slice(0, MAX_HISTORY)
      : lastPage && newest?.url === lastPage.url && newest.title !== lastPage.title
        ? [{ ...newest, title: lastPage.title }, ...history.slice(1)] : history;
    return { tabs: tabs.map(item => item.id === id ? { ...item, page, lastPage } : item), history: nextHistory };
  });
}

export async function restoreBrowserTab(id: string) {
  const pending = restoringTabs.get(id);
  if (pending) return pending;
  const tab = useBrowser.getState().tabs.find(item => item.id === id);
  if (!tab?.restore || !tab.lastPage) return;
  const restore = (async () => {
    try {
      const page = await browserRequest<PageState>("navigate", id, { url: tab.lastPage!.url });
      useBrowser.setState(({ tabs }) => ({ tabs: tabs.map(item => item.id === id ? { ...item, restore: false } : item) }));
      updatePage(id, page);
    } finally {
      restoringTabs.delete(id);
    }
  })();
  restoringTabs.set(id, restore);
  return restore;
}

export function activeBrowserTab() {
  const { tabs, space, active } = useBrowser.getState();
  return tabs.find(tab => tab.id === active[space]);
}

export async function closeTab(tab: Tab) {
  if (useBrowser.getState().switchingProfile) return;
  await restoringTabs.get(tab.id)?.catch(() => undefined);
  await browserRequest("close", tab.id);
  const { tabs, active } = useBrowser.getState();
  if (!tabs.some(item => item.id === tab.id)) return;
  const index = tabs.filter(item => item.space === tab.space).findIndex(item => item.id === tab.id);
  const remaining = tabs.filter(item => item.id !== tab.id);
  const neighbors = remaining.filter(item => item.space === tab.space);
  const replacement = neighbors[index] ?? neighbors.at(-1);
  useBrowser.setState({
    tabs: remaining,
    active: active[tab.space] === tab.id ? { ...active, [tab.space]: replacement?.id } : active,
  });
}
