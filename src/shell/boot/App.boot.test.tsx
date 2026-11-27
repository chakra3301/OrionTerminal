import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { BOOT_REVEAL_TIMEOUT_MS, RUN_KEY } from './policy';
import { useAuth } from '@/features/auth/authStore';
const mocks = vi.hoisted(() => ({
  boot: null as null | { ready: boolean; onReveal: () => void; onDone: () => void },
  probe: vi.fn<() => Promise<void>>(), db: vi.fn<() => Promise<never>>(), toast: vi.fn(), onboarding: vi.fn(async () => {}),
  state: { disabledIds: [] as string[], hydrated: false },
}));
vi.mock('@/shell/boot/BootScreen', () => ({ BootScreen: (props: NonNullable<typeof mocks.boot>) => { mocks.boot = props; return <div data-screen="boot" />; } }));
vi.mock('@/features/auth/authStore', async () => {
  const { create } = await import('zustand');
  return { useAuth: create(() => ({ phase: 'unlocked', warm: false, probe: mocks.probe })) };
});
vi.mock('@/lib/db', () => ({ getDb: mocks.db, getAppState: vi.fn(), setAppState: vi.fn() }));
vi.mock('@/store/toastStore', () => ({ toast: { error: mocks.toast } }));
vi.mock('@/features/onboarding/onboardingStore', async () => {
  const { create } = await import('zustand');
  return { useOnboarding: create(() => ({ active: false, maybeAutoStart: mocks.onboarding })) };
});
vi.mock('@/features/rosie/rosieStore', () => ({ useRosie: { getState: () => ({ restoreActiveThread: vi.fn(), openPanel: vi.fn() }) } }));
vi.mock('@/features/rosie/scheduledResearch', () => ({ startRosieResearchRuntime: () => () => {} }));
vi.mock('@/lib/log', () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/app/ErrorBoundary', () => ({ ErrorBoundary: ({ children }: { children: import('react').ReactNode }) => children }));
vi.mock('@/shell/Shell', () => ({ Shell: () => <div data-screen="desktop" /> }));
vi.mock('@/features/auth/LockScreen', () => ({ LockScreen: () => <div data-screen="locked" /> }));
vi.mock('@/features/welcome/WelcomeFlow', () => ({ WelcomeFlow: () => <div data-screen="first-run" /> }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ onResized: async () => () => {}, onFocusChanged: async () => () => {} }), LogicalSize: vi.fn(() => null) }));
vi.mock('@/app/EventBridge', () => ({ EventBridge: vi.fn(() => null) }));
vi.mock('@/features/recovery/useQuitGuard', () => ({ useQuitGuard: vi.fn(() => null) }));
vi.mock('@/features/recovery/useStartupBackupWarning', () => ({ useStartupBackupWarning: vi.fn(() => null) }));
vi.mock('@/features/recovery/useDraftRecovery', () => ({ useDraftRecovery: vi.fn(() => null) }));
vi.mock('@/features/settings/SettingsPanel', () => ({ SettingsPanel: vi.fn(() => null) }));
vi.mock('@/features/controlpanel/ControlPanel', () => ({ ControlPanel: vi.fn(() => null) }));
vi.mock('@/features/keybindings/KeybindingsOverlay', () => ({ KeybindingsOverlay: vi.fn(() => null) }));
vi.mock('@/commands/builtins', () => ({ installBuiltinCommands: vi.fn() }));
vi.mock('@/shell/commands/shellCommands', () => ({ installShellCommands: vi.fn() }));
vi.mock('@/shell/commands/spotifyCommands', () => ({ installSpotifyCommands: vi.fn() }));
vi.mock('@/plugins/builtinApps', () => ({ BUILTIN_APP_PLUGIN_IDS: { archives: 'archives' } }));
vi.mock('@/plugins/appRegistry', () => ({ appRegistry: vi.fn() }));
vi.mock('@/store/pluginManagerStore', () => ({ usePluginManager: Object.assign((select: (state: typeof mocks.state) => unknown) => select(mocks.state), { getState: () => ({}), subscribe: () => () => {} }) }));
vi.mock('@/store/communityPluginStore', () => ({ useCommunityPlugins: vi.fn(() => null) }));
vi.mock('@/lib/hotkeys', () => ({ HotkeyHost: vi.fn(() => null) }));
vi.mock('@/lib/firstLaunchDefaults', () => ({ initializeFirstLaunchDefaults: vi.fn() }));
vi.mock('@/store/hermesStore', () => ({ useHermes: vi.fn(() => null) }));
vi.mock('@/store/commandStore', () => ({ useCommand: vi.fn(() => null) }));
vi.mock('@/store/providersStore', () => ({ useProvidersStore: vi.fn(() => null) }));
vi.mock('@/store/skillsStore', () => ({ useSkillsStore: vi.fn(() => null) }));
vi.mock('@/store/agentsStore', () => ({ useAgentsStore: vi.fn(() => null) }));
vi.mock('@/features/help/HelpWindow', () => ({ HelpWindow: vi.fn(() => null) }));
vi.mock('@/features/onboarding/Walkthrough', () => ({ Walkthrough: vi.fn(() => null) }));
vi.mock('@/lib/fileDrop', () => ({ startFileDropOrchestrator: async () => () => {} }));
vi.mock('@/store/themeStore', () => ({ useThemeStore: vi.fn(() => null) }));
vi.mock('@/store/themeExtrasStore', () => ({ useThemeExtras: vi.fn(() => null) }));
vi.mock('@/store/modelPrefsStore', () => ({ useModelPrefs: vi.fn(() => null) }));
vi.mock('@/store/appConfigStore', () => ({ useAppConfig: vi.fn(() => null) }));
vi.mock('@/store/wallpaperStore', () => ({ useWallpaperStore: vi.fn(() => null) }));
vi.mock('@/store/characterStore', () => ({ useCharacterStore: vi.fn(() => null) }));
vi.mock('@/lib/contextSnapshot', () => ({ startContextSnapshotter: vi.fn() }));
vi.mock('@/apps/archives/pluginContributions', () => ({ loadArchivesPluginData: vi.fn(), refreshArchivesPluginData: vi.fn() }));
vi.mock('@/apps/xdesign/pluginContributions', () => ({ loadXDesignPluginData: vi.fn() }));
vi.mock('@/shell/store/useShell', () => ({ useShell: Object.assign(() => ({}), { getState: () => ({}), subscribe: () => () => {} }) }));
vi.mock('@/apps/orion/pluginContributions', () => ({ loadOrionPluginData: vi.fn() }));
vi.mock('@/shell/Splash/SplashPreview', () => ({ SplashPreview: () => null }));
let host: HTMLDivElement, root: Root, resolveProbe: () => void, rejectHydrate: (error: Error) => void;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks(); sessionStorage.clear(); mocks.boot = null;
  mocks.probe.mockImplementation(() => new Promise(resolve => { resolveProbe = resolve; }));
  mocks.db.mockImplementation(() => new Promise((_resolve, reject) => { rejectHydrate = reject; }));
  useAuth.setState({ phase: 'unlocked', warm: false });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function mount(phase = 'unlocked', warm = false) {
  useAuth.setState({ phase: phase as 'unlocked', warm });
  await act(async () => root.render(<App />));
}
async function finishHydrate() { await act(async () => { rejectHydrate(Error('hydrate failed')); }); }
it('keeps BootBlank until the auth probe resolves', async () => {
  await mount(); expect(mocks.boot).toBeNull();
  await act(async () => resolveProbe()); expect(host.querySelector('[data-screen="boot"]')).not.toBeNull();
});
it.each([{ phase: 'locked', warm: false, screen: 'locked' }, { phase: 'first-run', warm: false, screen: 'first-run' }, { phase: 'unlocked', warm: true, screen: 'desktop' }])('reveals $screen under the boot and preserves the warm/cold gate', async ({ phase, warm, screen }) => {
  await mount(phase, warm); await act(async () => resolveProbe());
  expect(host.querySelector(`[data-screen="${screen}"]`)).toBeNull();
  expect(mocks.boot!.ready).toBe(false);
  await finishHydrate(); expect(mocks.boot!.ready).toBe(true);
  expect(mocks.toast).toHaveBeenCalledWith('Startup hydrate failed', expect.anything());
  await act(async () => mocks.boot!.onReveal());
  expect(host.querySelector(`[data-screen="${screen}"]`) !== null).toBe(screen !== 'first-run');
  expect(host.querySelector('[data-screen="boot"]')).not.toBeNull();
  expect(mocks.onboarding).not.toHaveBeenCalled();
  await act(async () => mocks.boot!.onDone());
  expect(host.querySelector('[data-screen="boot"]')).toBeNull();
  expect(host.querySelector(`[data-screen="${screen}"]`)).not.toBeNull();
  if (screen === 'desktop') expect(mocks.onboarding).toHaveBeenCalledOnce();
});
it('does not replay after a same-run page reload', async () => {
  sessionStorage.setItem(RUN_KEY, '1'); await mount('unlocked', true);
  await act(async () => resolveProbe()); await finishHydrate();
  expect(mocks.boot).toBeNull(); expect(host.querySelector('[data-screen="desktop"]')).not.toBeNull();
});
it('opens the ready screen if the animation cannot finish', async () => {
  vi.useFakeTimers();
  try {
    await mount('locked');
    await act(async () => resolveProbe());
    await act(async () => vi.advanceTimersByTimeAsync(BOOT_REVEAL_TIMEOUT_MS));
    expect(host.querySelector('[data-screen="boot"]')).not.toBeNull();
    await finishHydrate();
    await act(async () => vi.advanceTimersByTimeAsync(BOOT_REVEAL_TIMEOUT_MS));
    expect(host.querySelector('[data-screen="boot"]')).toBeNull();
    expect(host.querySelector('[data-screen="locked"]')).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
