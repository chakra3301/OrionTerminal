import type { ReactNode } from "react";
import "./windowChrome.css";

export function WindowChrome({ label, className, rail, children }: {
  label?: string;
  className?: string;
  rail: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`ot-window-chrome${className ? ` ${className}` : ""}`} aria-label={label}>
      <div className="ot-window-frame-material ot-dock-material" aria-hidden="true" />
      {rail}
      <div className="ot-window-surface">{children}</div>
    </section>
  );
}

export function WindowRail({ label, controls, accent = <span className="ot-window-accent-strip" aria-hidden="true" />, footer, children }: {
  label?: string;
  controls: ReactNode;
  accent?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="ot-window-rail" role={label ? "navigation" : undefined} aria-label={label} data-window-drag>
      {controls}
      {children}
      {accent}
      <span className="ot-window-rail-slit" aria-hidden="true" />
      {footer}
    </div>
  );
}
