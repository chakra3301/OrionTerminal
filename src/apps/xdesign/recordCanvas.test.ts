import { Blob } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isCanvasRecording, notifyCanvasFrame, pickVideoMime, recordCanvasToFile } from "./recordCanvas";

describe("pickVideoMime", () => {
  it("prefers mp4 when supported", () => {
    const r = pickVideoMime((m) => m.startsWith("video/mp4"));
    expect(r).toEqual({ mime: "video/mp4;codecs=h264", ext: "mp4" });
  });

  it("falls back to webm when only webm is supported", () => {
    const r = pickVideoMime((m) => m.startsWith("video/webm"));
    expect(r?.ext).toBe("webm");
  });

  it("returns null when nothing is supported", () => {
    expect(pickVideoMime(() => false)).toBeNull();
  });

  it("tolerates a thrower", () => {
    expect(pickVideoMime(() => { throw new Error("x"); })).toBeNull();
  });
});

describe("live canvas recording", () => {
  let canvas: HTMLCanvasElement;
  let hidden: boolean;
  const stopTrack = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    stopTrack.mockClear();
    hidden = false;
    vi.stubGlobal("Blob", Blob);
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    canvas = document.createElement("canvas");
    canvas.captureStream = vi.fn().mockReturnValue({ getTracks: () => [{ stop: stopTrack }] });
    vi.stubGlobal("MediaRecorder", class {
      static isTypeSupported = () => true;
      state = "inactive";
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;

      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        setTimeout(() => {
          this.ondataavailable?.({ data: new Blob(["test video"]) });
          this.onstop?.();
        }, 1);
      }
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("rejects a frozen preview instead of saving one frame", async () => {
    const pending = recordCanvasToFile(canvas, 6000);
    const rejected = expect(pending).rejects.toThrow("Recording was interrupted");
    notifyCanvasFrame(canvas);
    await vi.advanceTimersByTimeAsync(1250);
    await rejected;
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(isCanvasRecording(canvas)).toBe(false);
  });

  it("cancels as soon as the native window becomes hidden", async () => {
    const pending = recordCanvasToFile(canvas, 6000);
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await expect(pending).rejects.toThrow("Keep the FX preview visible");
    expect(stopTrack).toHaveBeenCalledOnce();
  });

  it("waits for the encoder's final chunk while frames keep drawing", async () => {
    const pending = recordCanvasToFile(canvas, 1200);
    await expect(recordCanvasToFile(canvas, 1200)).rejects.toThrow("already recording");
    notifyCanvasFrame(canvas);
    await vi.advanceTimersByTimeAsync(600);
    notifyCanvasFrame(canvas);
    await vi.advanceTimersByTimeAsync(601);
    const { bytes, ext } = await pending;
    expect(ext).toBe("mp4");
    expect(new TextDecoder().decode(bytes)).toBe("test video");
    expect(stopTrack).toHaveBeenCalledOnce();
  });
});
