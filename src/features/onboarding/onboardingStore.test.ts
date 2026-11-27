import { beforeEach, expect, it, vi } from 'vitest';
import { useOnboarding } from './onboardingStore';

const mocks = vi.hoisted(() => ({ openApp: vi.fn(() => 'guide-window'), save: vi.fn(async () => {}) }));
vi.mock('@/shell/store/useShell', () => ({ useShell: { getState: () => ({ openApp: mocks.openApp }) } }));
vi.mock('@/lib/db', () => ({ getAppState: vi.fn(), hasAnyUserData: vi.fn(), setAppState: mocks.save }));

beforeEach(() => {
  vi.clearAllMocks();
  useOnboarding.setState({ active: false, step: 0, guide: 'studio', windowId: null });
});

it.each(['archives', 'orion', 'xdesign'] as const)('opens %s and completes its own guide without changing Studio completion', guide => {
  useOnboarding.getState().start(guide);
  expect(mocks.openApp).toHaveBeenCalledWith(guide);
  expect(useOnboarding.getState()).toMatchObject({ active: true, step: 0, guide, windowId: 'guide-window' });
  for (let i = 0; i < 4; i++) useOnboarding.getState().next();
  expect(useOnboarding.getState()).toMatchObject({ active: true, step: 4 });
  useOnboarding.getState().next();
  expect(useOnboarding.getState().active).toBe(false);
  expect(mocks.save).not.toHaveBeenCalled();
});

it('keeps the five-step quick tour and completion marker separate', () => {
  useOnboarding.getState().start('archives');
  useOnboarding.getState().start();
  expect(useOnboarding.getState()).toMatchObject({ guide: 'studio', windowId: null, step: 0 });
  for (let i = 0; i < 4; i++) useOnboarding.getState().next();
  expect(useOnboarding.getState().active).toBe(true);
  useOnboarding.getState().next();
  expect(mocks.save).toHaveBeenCalledWith('onboarding.completed', true);
});

it('does not leave a broken guide active if an app cannot open', () => {
  mocks.openApp.mockImplementationOnce(() => { throw new Error('disabled'); });
  expect(() => useOnboarding.getState().start('orion')).toThrow('disabled');
  expect(useOnboarding.getState().active).toBe(false);
});
