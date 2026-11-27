import { act, lazy, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

describe("ErrorBoundary recovery", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(console, "error").mockImplementation(() => {});
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("reports an unavailable server and lets the user retry a failed lazy import", async () => {
    const fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError("Load failed"))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    const loadEditor = vi.fn(async () => {
      throw new TypeError("Importing a module script failed.");
    });
    const Editor = lazy(loadEditor);

    await act(async () => {
      root.render(
        <ErrorBoundary label="XDesign" compact>
          <Suspense fallback={null}><Editor /></Suspense>
        </ErrorBoundary>,
      );
    });

    const button = container.querySelector("button")!;
    expect(button.textContent).toBe("Reload Orion Studio");

    await act(async () => button.click());
    expect(fetch).toHaveBeenCalledWith(window.location.href, expect.objectContaining({ method: "HEAD", cache: "no-store" }));
    expect(container.querySelector('[role="status"]')?.textContent).toContain("server is unavailable");
    expect(button.disabled).toBe(false);

    await act(async () => button.click());
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(loadEditor).toHaveBeenCalledOnce();
    expect(button.disabled).toBe(false);
  });

  it("remounts just the affected surface after an ordinary render error", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    let broken = true;
    function Editor() {
      if (broken) throw new Error("Editor could not render");
      return <div>Editor ready</div>;
    }

    await act(async () => root.render(<ErrorBoundary label="XDesign" compact><Editor /></ErrorBoundary>));

    const button = container.querySelector("button")!;
    expect(button.textContent).toBe("Retry XDesign");
    broken = false;
    await act(async () => button.click());
    expect(container.textContent).toBe("Editor ready");
    expect(fetch).not.toHaveBeenCalled();
  });
});
