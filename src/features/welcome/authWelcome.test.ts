import { beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '@/features/auth/authStore';
import { getAppState } from '@/lib/db';

const mocks = vi.hoisted(() => ({ save: vi.fn(), hydrate: vi.fn() }));
vi.mock('@/lib/db', () => ({ getAppState: vi.fn(), setAppState: vi.fn(), deleteAppState: vi.fn(), hasAnyUserData: async () => false }));
vi.mock('./profile', async () => ({ ...await vi.importActual('./profile'), saveWelcomeProfile: mocks.save }));
vi.mock('@/store/characterStore', () => ({ useCharacterStore: { getState: () => ({ custom: [], showInApps: false, hydrate: mocks.hydrate }) } }));
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  useAuth.setState({ phase: 'first-run', hasAccount: false, busy: false, displayName: null, error: null });
  mocks.save.mockResolvedValue({ version: 1, name: 'Luca', companionId: 'suki', completedAt: 1 });
  vi.mocked(getAppState).mockResolvedValue(null);
});
it('opens the real shell only after saving and applies the chosen companion', async () => {
  let release!: () => void; mocks.save.mockImplementation(() => new Promise(resolve => { release = () => resolve({ name: 'Luca', companionId: 'suki' }); }));
  const work = useAuth.getState().completeWelcome({ name: 'Luca', companionId: 'suki' });
  expect(useAuth.getState().phase).toBe('first-run'); expect(useAuth.getState().busy).toBe(true);
  release(); await work;
  expect(useAuth.getState()).toMatchObject({ phase: 'unlocked', displayName: 'Luca', hasAccount: false, busy: false });
  expect(mocks.hydrate).toHaveBeenCalledWith({ selectedId: 'suki' });
});
it('stays in welcome on save failure and permits a retry', async () => {
  mocks.save.mockRejectedValueOnce(new Error('disk full'));
  await expect(useAuth.getState().completeWelcome({ name: 'Luca', companionId: 'suki' })).rejects.toThrow('disk full');
  expect(useAuth.getState()).toMatchObject({ phase: 'first-run', busy: false });
  expect(mocks.hydrate).not.toHaveBeenCalled();
  await useAuth.getState().completeWelcome({ name: 'Luca', companionId: 'suki' });
  expect(useAuth.getState().phase).toBe('unlocked');
});
it.each(['locked', 'unlocked', 'probing'] as const)('does not bypass the %s gate', async phase => {
  useAuth.setState({ phase });
  await expect(useAuth.getState().completeWelcome({ name: 'Luca', companionId: 'suki' })).rejects.toThrow('no longer active');
  expect(mocks.save).not.toHaveBeenCalled();
});
it('restores the local display name on relaunch without creating an account', async () => {
  vi.mocked(getAppState).mockImplementation(async key => key === 'welcome.profile' ? { name: 'Luca', companionId: 'suki', version: 1 } : null);
  await useAuth.getState().probe();
  expect(useAuth.getState()).toMatchObject({ phase: 'unlocked', displayName: 'Luca', username: null, hasAccount: false });
});
