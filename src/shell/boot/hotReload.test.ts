import { expect, it, vi } from 'vitest';
import { watchBootReload } from './hotReload';
import { markPlayed } from './policy';
it('ends an active boot before a hot update and removes the listener on unmount', () => {
  sessionStorage.clear(); let update!: () => void;
  const off = vi.fn(), finish = vi.fn();
  const cleanup = watchBootReload({ on: (_event, callback) => { update = callback; }, off }, finish);
  update(); expect(finish).not.toHaveBeenCalled();
  markPlayed(); update(); expect(finish).toHaveBeenCalledOnce();
  cleanup(); expect(off).toHaveBeenCalledWith('vite:beforeUpdate', update);
});
it('supports production and the partial hot client used by Vitest', () => {
  expect(() => watchBootReload(undefined, vi.fn())()).not.toThrow();
  expect(() => watchBootReload({ on: vi.fn() }, vi.fn())()).not.toThrow();
});
