// Record a <canvas> animation to a video file via MediaRecorder on the canvas's
// captureStream — the same primitive voice capture uses, so it works in this
// webview. Used by the motion-artifact "Export video" action.

import { trackXDesignActivity } from "@/apps/xdesign/runtimeActivity";

const recordingFrames = new WeakMap<HTMLCanvasElement, () => void>();

/** Call after presenting a frame, while the canvas is still available to capture. */
export function notifyCanvasFrame(canvas: HTMLCanvasElement): void {
  recordingFrames.get(canvas)?.();
}

export function isCanvasRecording(canvas: HTMLCanvasElement): boolean {
  return recordingFrames.has(canvas);
}

/** Pick the best supported recording mime + file extension, given a tester
 * (defaults to MediaRecorder.isTypeSupported). Pure for testing. */
export function pickVideoMime(
  isSupported: (m: string) => boolean = (m) =>
    typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m),
): { mime: string; ext: string } | null {
  const candidates: { mime: string; ext: string }[] = [
    { mime: "video/mp4;codecs=h264", ext: "mp4" },
    { mime: "video/mp4", ext: "mp4" },
    { mime: "video/webm;codecs=vp9", ext: "webm" },
    { mime: "video/webm;codecs=vp8", ext: "webm" },
    { mime: "video/webm", ext: "webm" },
  ];
  for (const c of candidates) {
    try {
      if (isSupported(c.mime)) return c;
    } catch {
      /* ignore */
    }
  }
  return null;
}

/** Record a live preview for `durationMs`. The renderer must call
 * notifyCanvasFrame after each presented frame. */
export async function recordCanvasToFile(
  canvas: HTMLCanvasElement,
  durationMs = 6000,
): Promise<{ bytes: Uint8Array; ext: string }> {
  return trackXDesignActivity(
    "canvas-recording",
    "Wait for XDesign video recording to finish before disabling the plugin.",
    () => recordLiveCanvas(canvas, durationMs),
  );
}

async function recordLiveCanvas(canvas: HTMLCanvasElement, durationMs: number) {
  const doc = canvas.ownerDocument;
  const interrupted = "Recording was interrupted. Keep the FX preview visible until export finishes.";
  if (doc.hidden) throw new Error(interrupted);
  if (isCanvasRecording(canvas)) throw new Error("This FX preview is already recording.");
  if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
    throw new Error("Video recording isn't supported in this webview. Export the HTML instead.");
  }
  const picked = pickVideoMime();
  if (!picked) throw new Error("No supported video codec in this webview. Export the HTML instead.");

  const stream = canvas.captureStream(30);
  let recorder: MediaRecorder | undefined;
  let visibilityChanged: (() => void) | undefined;
  let checkFrames: ReturnType<typeof setInterval> | undefined;
  let finish: ReturnType<typeof setTimeout> | undefined;
  let finalize: ReturnType<typeof setTimeout> | undefined;
  try {
    const media = new MediaRecorder(stream, { mimeType: picked.mime, videoBitsPerSecond: 8_000_000 });
    recorder = media;
    const chunks: Blob[] = [];
    let frames = 0;
    let lastFrame = performance.now();
    let stopping = false;

    const blob = await new Promise<Blob>((resolve, reject) => {
      const fail = () => reject(new Error(interrupted));
      visibilityChanged = () => { if (doc.hidden) fail(); };
      doc.addEventListener("visibilitychange", visibilityChanged);
      recordingFrames.set(canvas, () => { frames++; lastFrame = performance.now(); });
      const stalled = () => performance.now() - lastFrame >= 1000;

      media.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      media.onerror = () => reject(new Error("Video recording failed."));
      media.onstop = () => {
        if (!stopping || doc.hidden) fail();
        else if (!chunks.length) reject(new Error("The video encoder returned no data."));
        else resolve(new Blob(chunks, { type: picked.mime }));
      };
      media.start(100);
      canvas.dispatchEvent(new Event("xd-recording-start"));
      checkFrames = setInterval(() => { if (doc.hidden || stalled()) fail(); }, 250);
      finish = setTimeout(() => {
        if (doc.hidden || frames < 2 || stalled() || media.state !== "recording") {
          fail();
          return;
        }
        stopping = true;
        clearInterval(checkFrames);
        try {
          media.stop();
          finalize = setTimeout(() => reject(new Error("The video encoder did not finish.")), 5000);
        } catch (error) {
          reject(error);
        }
      }, durationMs);
    });
    return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: picked.ext };
  } finally {
    clearInterval(checkFrames);
    clearTimeout(finish);
    clearTimeout(finalize);
    if (visibilityChanged) doc.removeEventListener("visibilitychange", visibilityChanged);
    recordingFrames.delete(canvas);
    try {
      if (recorder) {
        recorder.ondataavailable = recorder.onerror = recorder.onstop = null;
        if (recorder.state !== "inactive") recorder.stop();
      }
    } finally {
      for (const track of stream.getTracks()) track.stop();
    }
  }
}
