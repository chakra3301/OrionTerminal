import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useOnboarding } from "./onboardingStore";
import { GUIDE_NAMES, guideSteps } from "./guides";
import { measureHighlight, type Rect } from "./highlightGeometry";
import "./walkthrough.css";

const CARD_W = 312;

export function Walkthrough() {
  const active = useOnboarding((s) => s.active);
  const step = useOnboarding((s) => s.step);
  const guide = useOnboarding((s) => s.guide);
  const windowId = useOnboarding((s) => s.windowId);
  const next = useOnboarding((s) => s.next);
  const prev = useOnboarding((s) => s.prev);
  const dismiss = useOnboarding((s) => s.dismiss);
  const [rect, setRect] = useState<Rect | null>(null);
  const [home, setHome] = useState(false);
  const [cardHeight, setCardHeight] = useState(240);
  const [viewport, setViewport] = useState({ width: innerWidth, height: innerHeight });
  const card = useRef<HTMLDivElement>(null);

  const steps = guideSteps(guide, home);
  const current = steps[step];

  // ResizeObserver misses transforms during the window's opening animation.
  useLayoutEffect(() => {
    if (!active || !current) return;
    let raf = 0;
    const update = () => {
      const root = windowId ? document.querySelector(`[data-window-id="${windowId}"]`) : document;
      setHome(!!root?.querySelector('.or-home, .xd-home'));
      const measured = measureHighlight(root, current.selector);
      setRect(previous => JSON.stringify(previous) === JSON.stringify(measured) ? previous : measured);
      setViewport(previous => previous.width === innerWidth && previous.height === innerHeight ? previous : { width: innerWidth, height: innerHeight });
      if (card.current) setCardHeight(card.current.offsetHeight || 240);
      raf = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(raf);
  }, [active, current?.selector, step, windowId]);

  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement;
    card.current?.querySelector<HTMLButtonElement>('.ot-coach-next')?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, [active, guide]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        const buttons = [...card.current?.querySelectorAll<HTMLButtonElement>('button') ?? []];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault(); e.stopImmediatePropagation();
        buttons[index < 0 ? (e.shiftKey ? buttons.length - 1 : 0) : (index + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
        return;
      }
      if (!['Escape', 'ArrowRight', 'ArrowLeft', 'Enter'].includes(e.key)) return;
      if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.key === 'Escape') dismiss();
      else if (e.key === 'ArrowLeft') prev();
      else next();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, dismiss, next, prev]);

  if (!active || !current) return null;

  const isLast = step === steps.length - 1;

  const { width: vw, height: vh } = viewport;
  const width = Math.min(CARD_W, vw - 32);
  const targetCenterX = rect ? rect.left + rect.width / 2 : vw / 2;
  let cardLeft = Math.max(
    16,
    Math.min(targetCenterX - width / 2, vw - width - 16),
  );
  let desiredTop = (vh - cardHeight) / 2;
  if (rect) {
    if (rect.top + rect.height + 16 + cardHeight <= vh - 16) desiredTop = rect.top + rect.height + 16;
    else if (rect.top - cardHeight - 16 >= 16) desiredTop = rect.top - cardHeight - 16;
    else if (rect.left + rect.width + 16 + width <= vw - 16) {
      cardLeft = rect.left + rect.width + 16;
      desiredTop = rect.top + (rect.height - cardHeight) / 2;
    } else if (rect.left - width - 16 >= 16) {
      cardLeft = rect.left - width - 16;
      desiredTop = rect.top + (rect.height - cardHeight) / 2;
    }
  }
  const cardTop = Math.max(16, Math.min(desiredTop, vh - cardHeight - 16));

  return (
    <div className="ot-coach" role="dialog" aria-modal="true" aria-label={GUIDE_NAMES[guide]} onMouseDown={(e) => e.stopPropagation()}>
      {/* Dim everything except a cutout over the target. */}
      {rect ? (
        <div
          className="ot-coach-cutout"
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          }}
        />
      ) : (
        <div className="ot-coach-dim" />
      )}

      <div
        className="ot-coach-card"
        ref={card}
        style={{ left: cardLeft, top: cardTop, width }}
      >
        <div className="ot-coach-step">
          {GUIDE_NAMES[guide]} · {step + 1} / {steps.length}
        </div>
        <div aria-live="polite" aria-atomic="true">
          <h2 className="ot-coach-title">{current.title}</h2>
          <p className="ot-coach-body">{current.body}</p>
        </div>

        <div className="ot-coach-dots">
          {steps.map((_, i) => (
            <span key={i} className={`dot${i === step ? " on" : ""}`} />
          ))}
        </div>

        <div className="ot-coach-actions">
          <button type="button" className="ot-coach-skip" onClick={dismiss}>
            Skip tour
          </button>
          <div className="ot-coach-nav">
            {step > 0 && (
              <button type="button" className="ot-coach-back" onClick={prev}>
                Back
              </button>
            )}
            <button type="button" className="ot-coach-next" onClick={next}>
              {isLast ? "Done" : !current.selector ? "Start guide" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
