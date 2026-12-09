import { useRef, type RefObject } from "react";

export type AssistantPosition = { left: number; top: number };

export function useAssistantDrag(
  panel: RefObject<HTMLDivElement | null>,
  onMove: (position: AssistantPosition) => void,
  constrain?: (position: AssistantPosition, panel: HTMLDivElement) => AssistantPosition,
) {
  const origin = useRef<{ id: number; x: number; y: number } | null>(null);

  return {
    tabIndex: 0,
    title: "Drag or use the arrow keys to move",
    onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || !event.isPrimary || !panel.current) return;
      const { left, top } = panel.current.getBoundingClientRect();
      origin.current = { id: event.pointerId, x: event.clientX - left, y: event.clientY - top };
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
      const start = origin.current;
      if (start?.id !== event.pointerId || !panel.current) return;
      const { style } = panel.current;
      const next = { left: event.clientX - start.x, top: event.clientY - start.y };
      const { left, top } = constrain?.(next, panel.current) ?? next;
      style.left = `${left}px`;
      style.top = `${top}px`;
      style.right = style.bottom = "auto";
    },
    onLostPointerCapture(event: React.PointerEvent<HTMLDivElement>) {
      if (origin.current?.id !== event.pointerId) return;
      origin.current = null;
      if (!panel.current?.style.left) return;
      const { left, top } = panel.current.getBoundingClientRect();
      onMove({ left, top });
    },
    onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
      const step = 12;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      if ((!dx && !dy) || !panel.current || event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      const { left, top } = panel.current.getBoundingClientRect();
      const next = { left: left + dx, top: top + dy };
      onMove(constrain?.(next, panel.current) ?? next);
    },
  };
}
