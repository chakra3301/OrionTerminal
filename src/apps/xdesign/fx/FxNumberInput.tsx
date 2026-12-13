import { useRef, useState } from "react";

type FxNumberProps = {
  value: number;
  onChange: (value: number) => void;
  label: string;
  min: number;
  max: number;
  step?: number;
  className?: string;
  title?: string;
  /** Changing canvas size reallocates textures. Apply the final size once. */
  commitOnBlur?: boolean;
};

/** Keep incomplete decimals and signs while editing. Live sliders still update
 * the preview as soon as the draft is valid. */
export function FxNumberInput({
  value, onChange, label, min, max, step = 1, className, title, commitOnBlur,
}: FxNumberProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const initial = useRef(value);
  const cancelled = useRef(false);
  return (
    <input
      type="number" aria-label={label} className={className} title={title}
      min={min} max={max} step={step} value={draft ?? value}
      onFocus={() => {
        initial.current = value;
        cancelled.current = false;
      }}
      onChange={event => {
        const text = event.currentTarget.value;
        setDraft(text);
        const n = Number(text);
        if (!commitOnBlur && text !== "" && Number.isFinite(n) && n >= min && n <= max && n !== value) onChange(n);
      }}
      onBlur={event => {
        const text = event.currentTarget.value;
        setDraft(null);
        if (cancelled.current || draft === null || text === "" || !Number.isFinite(Number(text))) return;
        const n = Math.max(min, Math.min(max, Number(text)));
        if (n !== value) onChange(n);
      }}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.stopPropagation();
          cancelled.current = true;
          if (!commitOnBlur && initial.current !== value) onChange(initial.current);
          event.currentTarget.blur();
        } else if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
