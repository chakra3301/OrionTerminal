import { afterEach, expect, it, vi } from 'vitest';
import { measureHighlight } from './highlightGeometry';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('clips padded highlights to scrolling panels and the viewport', () => {
  vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 600);
  const panel = document.createElement('div');
  panel.style.overflow = 'hidden';
  panel.innerHTML = '<aside class="target"></aside>';
  document.body.append(panel);
  vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 50, right: 220, bottom: 700, width: 200, height: 650 } as DOMRect);
  vi.spyOn(panel.firstElementChild!, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 50, right: 220, bottom: 900, width: 200, height: 850 } as DOMRect);
  expect(measureHighlight(document, '.target')).toEqual({ left: 20, top: 50, width: 200, height: 550 });
});

it('skips hidden or fully clipped alternatives without highlighting a whole app instead', () => {
  const panel = document.createElement('div'); panel.style.overflow = 'hidden';
  panel.innerHTML = '<div class="target"></div><div class="alternative"></div>'; document.body.append(panel);
  vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 50, right: 220, bottom: 250, width: 200, height: 200 } as DOMRect);
  vi.spyOn(panel.firstElementChild!, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 400, right: 220, bottom: 500, width: 200, height: 100 } as DOMRect);
  expect(measureHighlight(document, '.target, .alternative')).toBeNull();
  expect(measureHighlight(document)).toBeNull();
});
