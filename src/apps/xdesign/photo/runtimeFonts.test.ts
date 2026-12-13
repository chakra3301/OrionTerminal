import { afterEach, expect, it, vi } from "vitest";
import { runPhotoCommand, usePhotoWorkspace } from "./runtime";

const invoke = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<unknown>>());
vi.mock("@tauri-apps/api/core", () => ({
  invoke, isTauri: () => true, convertFileSrc: (path: string) => path,
}));

afterEach(() => {
  invoke.mockReset();
  usePhotoWorkspace.setState(usePhotoWorkspace.getInitialState(), true);
});

it("shares a slow family lookup without locking the document or publishing a stale reply", async () => {
  let finish!: (result: unknown) => void;
  invoke.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const changes = vi.fn();
  const unsubscribe = usePhotoWorkspace.subscribe(changes);
  try {
    const requests = [1, 2].map(() => runPhotoCommand("type.fonts", { family: "Inter" }));
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("xdesign_photo_font_faces", { family: "Inter" });
    expect(usePhotoWorkspace.getState().busy).toBe(false);
    expect(changes).not.toHaveBeenCalled();
    usePhotoWorkspace.setState({ busy: true, stateVersion: "a later edit" });
    const faces = { faces: [{ weight: 400, italic: false }] };
    finish(faces);
    expect(await Promise.all(requests)).toEqual([faces, faces]);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(usePhotoWorkspace.getState()).toMatchObject({ busy: true, stateVersion: "a later edit" });
  } finally { unsubscribe(); }
});

it("can ask again after a failed lookup without setting a document error", async () => {
  invoke.mockRejectedValueOnce(new Error("font unavailable")).mockResolvedValueOnce({ faces: [] });
  await expect(runPhotoCommand("type.fonts", { family: "Missing" })).rejects.toThrow("font unavailable");
  expect(usePhotoWorkspace.getState().error).toBeNull();
  await expect(runPhotoCommand("type.fonts", { family: "Missing" })).resolves.toEqual({ faces: [] });
});
