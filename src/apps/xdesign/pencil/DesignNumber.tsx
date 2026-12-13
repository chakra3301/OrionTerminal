import { useLayoutEffect, useRef } from "react";

export const displayNumber = (value: number) => Math.round(value*100)/100;

type Scrub = { update: (value: number) => void; commit: () => void; cancel: () => void };

type Props = {
  label: string;
  ariaLabel?: string;
  value: number | null;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  onCommit: (value: number) => void;
  onClear?: () => void;
  preview?: () => Scrub;
};

/** A scrub, key repeat or typed edit is a single undo step. Keep the original
 * precision if the field only received focus and the display was rounded. */
export function DesignNumber({label,ariaLabel,value,min,max,step=1,integer,onCommit,onClear,preview}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const skipBlur = useRef(false);
  const suppressClick = useRef(false);
  const drag = useRef<{id:number; x:number; start:number; original:string; live?:Scrub} | null>(null);
  useLayoutEffect(() => () => drag.current?.live?.cancel(), []);
  const shown = value === null ? "" : String(displayNumber(value));
  // Previews change the model on every pointer move. Remounting the input
  // would drop keyboard focus and commit the drag on Escape in WebKit.
  useLayoutEffect(() => {
    const el = input.current;
    if (el && !drag.current && document.activeElement !== el) el.value = shown;
  }, [shown]);
  const restore = () => {
    drag.current?.live?.cancel();
    if (input.current) input.current.value = drag.current?.original ?? shown;
    drag.current = null;
  };
  const commit = (el: HTMLInputElement) => {
    if (drag.current) { restore(); return; }
    if (!el.value && !el.validity.badInput && onClear) {
      if (value !== null) onClear();
      return;
    }
    const n = el.valueAsNumber;
    if (!Number.isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max) ||
        (integer && !Number.isInteger(n)) || (shown !== "" && n === Number(shown))) {
      el.value = shown;
      return;
    }
    onCommit(n);
  };
  const increment = (e: {shiftKey:boolean; altKey:boolean}) => step * (e.shiftKey ? 10 : e.altKey && !integer && step > .01 ? .1 : 1);
  const set = (el: HTMLInputElement, next: number) => {
    el.value = String(displayNumber(Math.max(min ?? -Infinity, Math.min(max ?? Infinity,next))));
  };
  return <label className="xd-design-number">
    <span title={value === null ? undefined : integer ? "Drag to adjust. Hold Shift for larger steps." :
      "Drag to adjust. Hold Shift for larger steps or Option for finer steps."}
      data-scrub={value !== null} onClick={e=>{if(suppressClick.current)e.preventDefault();}} onPointerDown={e => {
        const el = input.current;
        if (!el || value === null || e.button !== 0 || drag.current || el.matches(":disabled")) return;
        e.preventDefault();
        suppressClick.current = false;
        el.focus({preventScroll:true});
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {id:e.pointerId,x:e.clientX,start:Number.isFinite(el.valueAsNumber)?el.valueAsNumber:value,original:el.value};
      }} onPointerMove={e => {
        const d = drag.current, el = input.current;
        if (d?.id !== e.pointerId || !el) return;
        const dx = Math.trunc((e.clientX - d.x)/2);
        if (dx) suppressClick.current = true;
        if (!dx) el.value=d.original;
        else set(el, d.start + dx*increment(e));
        if (dx && !d.live) d.live = preview?.();
        d.live?.update(dx ? el.valueAsNumber : value ?? d.start);
      }} onPointerUp={e => {
        const d = drag.current, el = input.current;
        if (d?.id !== e.pointerId || !el) return;
        drag.current = null;
        if (d.live) {
          const changed = el.value !== d.original;
          // Release only the preview transaction. The value prop may still
          // be one animation frame behind, so avoid a second blur commit.
          if (changed) d.live.commit();
          else d.live.cancel();
          skipBlur.current = true;
          el.blur();
          skipBlur.current = false;
        } else if (el.value !== d.original) el.blur();
      }} onPointerCancel={restore} onLostPointerCapture={() => { if (drag.current) restore(); }}>{label}</span>
    <input ref={input} aria-label={ariaLabel ?? label} type="number" step={integer ? 1 : "any"}
      min={min} max={max} defaultValue={shown} placeholder={value === null ? onClear ? "Auto" : "Mixed" : undefined}
      onBlur={e => { if (!skipBlur.current) commit(e.currentTarget); }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        const el = e.currentTarget;
        if (drag.current && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          e.stopPropagation();
          el.blur();
        } else if (e.key === "Escape" || e.key === "Enter") {
          e.stopPropagation();
          e.preventDefault();
          if (e.key === "Escape" && !drag.current) el.value = shown;
          el.blur();
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          const start = Number.isFinite(el.valueAsNumber) ? el.valueAsNumber : value ?? 0;
          set(el, start + (e.key === "ArrowUp" ? 1 : -1)*increment(e));
        }
      }}/>
  </label>;
}
