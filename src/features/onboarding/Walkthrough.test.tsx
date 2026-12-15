import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Walkthrough } from './Walkthrough';
import { useOnboarding } from './onboardingStore';

vi.mock('@/shell/store/useShell', () => ({ useShell: { getState: () => ({ openApp: () => 'guide-window' }) } }));
vi.mock('@/lib/db', () => ({ getAppState: vi.fn(), hasAnyUserData: vi.fn(), setAppState: vi.fn(async () => {}) }));
let root: Root, host: HTMLDivElement, app: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useOnboarding.setState({ active: false, step: 0, guide: 'studio', windowId: null });
  host = document.createElement('div'); app = document.createElement('div');
  app.dataset.windowId = 'guide-window'; app.innerHTML = '<div class="ot-window-body"><div class="or-home"><header class="or-home-header"></header></div></div>';
  document.body.append(app, host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); app.remove(); vi.unstubAllGlobals(); });

it.each(['ot-windowx-dock', 'ot-dock'])('highlights the Studio dock in %s', async (dockClass) => {
  const dock = app.appendChild(document.createElement('nav'));
  dock.className = dockClass;
  vi.spyOn(dock, 'getBoundingClientRect').mockReturnValue(new DOMRect(30, 50, 40, 200));
  await act(async () => { root.render(<Walkthrough />); useOnboarding.getState().start(); });
  expect(host.querySelector<HTMLElement>('.ot-coach-cutout')?.style.left).toBe('26px');
});

it('adapts to the app home, traps keyboard focus and keeps navigation inside the tour', async () => {
  await act(async () => { root.render(<Walkthrough />); useOnboarding.getState().start('orion'); });
  expect(host.textContent).toContain('Your coding workspace for building and running software.');
  expect(host.querySelector('.ot-coach-cutout')).toBeNull();
  expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Orion guide');
  expect(document.activeElement?.textContent).toBe('Start guide');
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true })));
  expect(document.activeElement?.textContent).toBe('Skip tour');
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true })));
  expect(document.activeElement?.textContent).toBe('Start guide');
  const lowerHandler = vi.fn(); window.addEventListener('keydown', lowerHandler);
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true })));
  expect(host.textContent).toContain('Your coding workspace');
  expect(host.textContent).toContain('2 / 5');
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true })));
  expect(host.textContent).toContain('Open or create a project');
  expect(lowerHandler).not.toHaveBeenCalled();
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  window.removeEventListener('keydown', lowerHandler);
});

it('leaves absent panels unhighlighted and bounds the card in a short viewport', async () => {
  vi.stubGlobal('innerHeight', 320);
  await act(async () => { root.render(<Walkthrough />); useOnboarding.getState().start('archives'); });
  const card = host.querySelector<HTMLElement>('.ot-coach-card')!;
  expect(Number.parseFloat(card.style.top)).toBeGreaterThanOrEqual(16);
  expect(Number.parseFloat(card.style.top)).toBeLessThan(320);
  const next = host.querySelector<HTMLButtonElement>('.ot-coach-next')!;
  await act(async () => next.click());
  expect(host.textContent).toContain('Your library');
  expect(host.querySelector('.ot-coach-cutout')).toBeNull();
  await act(async () => next.click());
  expect(host.textContent).toContain('Capture something');
});

it('follows a target moving during a window animation and places the card beside a tall panel', async () => {
  vi.stubGlobal('innerWidth', 1200); vi.stubGlobal('innerHeight', 800);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { frames.push(callback); return frames.length; }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  app.innerHTML = '<aside class="ar-sidebar"></aside>';
  const target = app.firstElementChild!;
  let left = 120;
  vi.spyOn(target, 'getBoundingClientRect').mockImplementation(() => ({ left, top: 90, right: left + 200, bottom: 750, width: 200, height: 660 }) as DOMRect);
  await act(async () => { root.render(<Walkthrough />); useOnboarding.setState({ active: true, guide: 'archives', windowId: 'guide-window', step: 1 }); });
  expect(host.querySelector<HTMLElement>('.ot-coach-cutout')!.style.left).toBe('116px');
  left = 100;
  await act(async () => { frames.shift()!(16); });
  const highlight = host.querySelector<HTMLElement>('.ot-coach-cutout')!;
  const card = host.querySelector<HTMLElement>('.ot-coach-card')!;
  expect(highlight.style.left).toBe('96px');
  expect(Number.parseFloat(card.style.left)).toBeGreaterThan(Number.parseFloat(highlight.style.left) + Number.parseFloat(highlight.style.width));
});
