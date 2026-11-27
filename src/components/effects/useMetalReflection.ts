import { useEffect, type RefObject } from "react";

const reflectionX = "--ot-metal-light-x";
const reflectionY = "--ot-metal-light-y";
const percent = (position: number, size: number) => `${Math.round(Math.max(-15, Math.min(115, 100 * position / size)))}%`;

export function useMetalReflection(ref: RefObject<HTMLDivElement | null>, enabled: boolean) {
  useEffect(() => {
    const rim = ref.current;
    const surface = rim?.parentElement;
    if (!enabled || !rim || !surface) return;

    let pointer: { x: number; y: number } | undefined;
    let frame: number | undefined;
    const paint = () => {
      frame = undefined;
      const { left, top, width, height } = rim.getBoundingClientRect();
      if (!width || !height) return;

      // A fixed room light gives the finish parallax even while the pointer is dragging the window.
      const roomX = window.innerWidth * .32;
      const roomY = window.innerHeight * .23;
      const lightX = pointer ? roomX * .24 + pointer.x * .76 : roomX;
      const lightY = pointer ? roomY * .24 + pointer.y * .76 : roomY;
      const x = percent(lightX - left, width);
      const y = percent(lightY - top, height);
      if (rim.style.getPropertyValue(reflectionX) !== x) rim.style.setProperty(reflectionX, x);
      if (rim.style.getPropertyValue(reflectionY) !== y) rim.style.setProperty(reflectionY, y);
    };
    const schedule = () => { frame ??= window.requestAnimationFrame(paint); };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      pointer = { x: event.clientX, y: event.clientY };
      schedule();
    };

    const attributes = new MutationObserver(schedule);
    attributes.observe(surface, { attributes: true, attributeFilter: ["class", "style"] });
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    resize?.observe(surface, { box: "border-box" });
    window.addEventListener("pointermove", onPointerMove, { capture: true, passive: true });
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);

    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      attributes.disconnect();
      resize?.disconnect();
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      rim.style.removeProperty(reflectionX);
      rim.style.removeProperty(reflectionY);
    };
  }, [ref, enabled]);
}
