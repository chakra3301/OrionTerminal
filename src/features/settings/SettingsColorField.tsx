import { useEffect, useId, useRef, useState } from "react";
import { isHexColor } from "./themeColors";
import "./settingsControls.css";

export function SettingsColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string, final: boolean) => void }) {
  const id = useId(), picker = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); if (picker.current) picker.current.value = value; }, [value]);
  useEffect(() => {
    const input = picker.current;
    const commit = () => { if (input) onChange(input.value, true); };
    input?.addEventListener("change", commit);
    return () => input?.removeEventListener("change", commit);
  }, [onChange]);
  const commitHex = () => {
    if (isHexColor(draft)) onChange(draft.toLowerCase(), true);
    else setDraft(value);
  };
  return <div className="ot-color-field">
    <label htmlFor={id}>{label}</label>
    <div className="ot-color-inputs">
      <input ref={picker} type="color" defaultValue={value} aria-label={`Pick ${label.toLowerCase()}`} onInput={e => onChange(e.currentTarget.value, false)} />
      <input id={id} className="cp-input" type="text" value={draft} maxLength={7} spellCheck={false} autoComplete="off" aria-label={`${label} hex`} onChange={e => setDraft(e.target.value)} onBlur={commitHex}
        onKeyDown={e => { if (e.key === "Enter") commitHex(); if (e.key === "Escape") { setDraft(value); } }} />
    </div>
  </div>;
}
