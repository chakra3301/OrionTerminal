import { beforeEach, expect, it, vi } from 'vitest';
import { getAppState, setAppState } from '@/lib/db';
import { useBootSound } from './preferences';
vi.mock('@/lib/db', () => ({ getAppState: vi.fn(), setAppState: vi.fn(async () => {}) }));
beforeEach(() => { vi.clearAllMocks(); useBootSound.setState({ enabled: true, loaded: false, revision: 0 }); });
it('defaults on, hydrates off without writing, and persists explicit changes', async () => {
  vi.mocked(getAppState).mockResolvedValueOnce(false);
  await useBootSound.getState().hydrate();
  expect(useBootSound.getState().enabled).toBe(false); expect(setAppState).not.toHaveBeenCalled();
  useBootSound.getState().setEnabled(true);
  await vi.waitFor(() => expect(setAppState).toHaveBeenCalledWith('boot.sound', true));
});
it('does not overwrite a newer explicit choice with an older read', async () => {
  let finish!: (value: boolean) => void;
  vi.mocked(getAppState).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const loading = useBootSound.getState().hydrate(); useBootSound.getState().setEnabled(false); finish(true);
  await loading; expect(useBootSound.getState().enabled).toBe(false);
});
it('keeps the default on if storage fails', async () => {
  vi.mocked(getAppState).mockRejectedValueOnce(Error('db'));
  await useBootSound.getState().hydrate(); expect(useBootSound.getState().enabled).toBe(true);
});
