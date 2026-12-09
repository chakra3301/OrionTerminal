import { useLayoutEffect, type RefObject } from "react";

export function useWindowXRosieCurve(inRail: boolean, railRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!inRail) return;
    const dock = railRef.current;
    const chrome = dock?.closest<HTMLElement>(".ot-windowx-chrome");
    const orb = dock?.querySelector<HTMLElement>(".ot-dock-orb-slot");
    if (!dock || !chrome || !orb) return;

    const align = () => {
      const { left, top, width, height } = orb.getBoundingClientRect();
      const center = top + height / 2;
      const scrollport = dock.getBoundingClientRect();
      const half = parseFloat(getComputedStyle(chrome).getPropertyValue("--rosie-curve-height")) / 2;
      // Hide the cutout before it would spill outside the scrollport.
      const visible = height > 0 && center - half >= scrollport.top && center + half <= scrollport.bottom;
      if (visible) {
        const frame = chrome.getBoundingClientRect();
        chrome.style.setProperty("--rosie-curve-x", `${left + width / 2 - frame.left}px`);
        chrome.style.setProperty("--rosie-curve-y", `${center - frame.top}px`);
      }
      chrome.toggleAttribute("data-rosie-curve", visible);
    };
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(align);
    observer?.observe(dock);
    observer?.observe(orb);
    if (dock.firstElementChild) observer?.observe(dock.firstElementChild);
    dock.addEventListener("scroll", align, { passive: true });
    align();
    return () => {
      observer?.disconnect();
      dock.removeEventListener("scroll", align);
      chrome.removeAttribute("data-rosie-curve");
      chrome.style.removeProperty("--rosie-curve-x");
      chrome.style.removeProperty("--rosie-curve-y");
    };
  }, [inRail, railRef]);
}
