import React from "react";

type Props = {
  children: React.ReactNode;
  /** Human label for the surface this boundary protects (e.g. "XDesign",
   * "R.O.S.I.E"). Shown in the fallback. Omit for the root boundary. */
  label?: string;
  /** Compact inline fallback (for per-surface use) vs. the full-bleed root
   * fallback. */
  compact?: boolean;
};

type State = {
  error: Error | null;
  reload: "idle" | "checking" | "unavailable";
};

const moduleLoadError = /^(?:Importing a module script failed\.?$|Failed to fetch dynamically imported module:|Error loading dynamically imported module:|Unable to preload CSS for )/i;

/** Catches render/lifecycle errors. Used at the root (whole-app fallback)
 * AND per-surface (each app window + R.O.S.I.E) so one app crashing is
 * contained to that surface instead of white-screening the shell. */
export class ErrorBoundary extends React.Component<Props, State> {
  override state: State = { error: null, reload: "idle" };

  static getDerivedStateFromError(error: Error): State {
    return { error, reload: "idle" };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error(
      `[orion] crash${this.props.label ? ` in ${this.props.label}` : ""}`,
      error,
      info,
    );
  }

  private reset = () => this.setState({ error: null });

  private reloadStudio = async () => {
    // React.lazy retains rejected imports for the lifetime of the page.
    if (import.meta.env.DEV) {
      this.setState({ reload: "checking" });
      try {
        const response = await fetch(window.location.href, {
          method: "HEAD",
          cache: "no-store",
          signal: AbortSignal.timeout(4000),
        });
        if (!response.ok) {
          this.setState({ reload: "unavailable" });
          return;
        }
      } catch {
        this.setState({ reload: "unavailable" });
        return;
      }
    }
    window.location.reload();
  };

  override render() {
    const { error, reload } = this.state;
    if (!error) return this.props.children;

    const where = this.props.label ?? "Orion Studio";
    const needsReload = moduleLoadError.test(error.message);
    return (
      <div className={`ot-crash${this.props.compact ? " compact" : ""}`}>
        <div className="ot-crash-inner">
          <div className="ot-crash-title">{where} hit an error.</div>
          <pre className="ot-crash-trace">{error.stack || error.message}</pre>
          <button
            type="button"
            className="ot-crash-retry ui-button"
            onClick={needsReload ? this.reloadStudio : this.reset}
            disabled={reload === "checking"}
          >
            {needsReload ? "Reload Orion Studio" : `Retry ${where}`}
          </button>
          {reload !== "idle" && (
            <p className="ot-crash-status" role="status">
              {reload === "checking"
                ? "Checking the local development server…"
                : "The local development server is unavailable. Try again when it’s running."}
            </p>
          )}
        </div>
      </div>
    );
  }
}
