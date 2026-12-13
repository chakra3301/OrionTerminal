import { useState } from "react";
import type { BoardRect, InfinityBoard } from "./model";
import { commitBoardLayout } from "./runtime";

type Field = keyof BoardRect | "name";

export function BoardField({board, field, label}: {board: InfinityBoard; field: Field; label: string}) {
  const [draft, setDraft] = useState<string | null>(null);
  const value = board[field];
  const display = typeof value === "number" ? String(+value.toFixed(2)) : value;
  const min = field === "w" ? 120 : field === "h" ? 80 : -1e7;
  const rename = field === "name";
  return <input type={rename ? "text" : "number"} aria-label={label}
    min={rename ? undefined : min} max={rename ? undefined : 1e7} step={rename ? undefined : "any"}
    maxLength={rename ? 256 : undefined} value={draft ?? display}
    onPointerDown={e => e.stopPropagation()}
    onChange={e => setDraft(e.target.value)}
    onKeyDown={e => {
      if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") e.currentTarget.value = String(value);
      e.currentTarget.blur();
    }}
    onBlur={e => {
      const next = e.target.value.trim();
      setDraft(null);
      if (draft === null || !next || next === String(value)) return;
      if (rename) commitBoardLayout(board, { name: next.slice(0,256) });
      else {
        const n = Number(next);
        if (Number.isFinite(n) && n >= min && n <= 1e7) commitBoardLayout(board, { [field]: n });
      }
    }}/>;
}
