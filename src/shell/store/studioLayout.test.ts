import { afterEach, expect, it, vi } from "vitest";
import { setAppState } from "@/lib/db";
import { useStudioLayout } from "./studioLayout";

vi.mock("@/lib/db", () => ({ setAppState: vi.fn().mockResolvedValue(undefined) }));

afterEach(() => {
  useStudioLayout.getState().hydrate(null);
  vi.clearAllMocks();
});

it("defaults to WindowX and restores a saved layout without rewriting it", () => {
  const { hydrate } = useStudioLayout.getState();
  expect(useStudioLayout.getState().layout).toBe("windowx");
  hydrate("os");
  expect(useStudioLayout.getState().layout).toBe("os");
  hydrate("windowx");
  expect(useStudioLayout.getState().layout).toBe("windowx");
  hydrate("os");
  hydrate(null);
  expect(useStudioLayout.getState().layout).toBe("windowx");
  hydrate("os");
  hydrate({ unexpected: "windowx" });
  expect(useStudioLayout.getState().layout).toBe("windowx");
  expect(setAppState).not.toHaveBeenCalled();
});

it("updates immediately and saves quick layout changes in order", async () => {
  let finishFirstSave: () => void = () => {};
  vi.mocked(setAppState).mockImplementationOnce(() => new Promise<void>(resolve => { finishFirstSave = resolve; }));
  const { select } = useStudioLayout.getState();
  select("windowx");
  expect(useStudioLayout.getState().layout).toBe("windowx");
  select("os");
  expect(useStudioLayout.getState().layout).toBe("os");
  await vi.waitFor(() => expect(setAppState).toHaveBeenCalledOnce());
  expect(setAppState).toHaveBeenNthCalledWith(1, "shell.layout", "windowx");
  finishFirstSave();
  await vi.waitFor(() => expect(setAppState).toHaveBeenNthCalledWith(2, "shell.layout", "os"));
});
