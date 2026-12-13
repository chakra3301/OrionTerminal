import { createRef, type PointerEvent } from "react";
import { beginXDesignActivity } from "../runtimeActivity";
import { constrain, type Axis, type XY } from "./strokeConstraint";

// Only tools whose command is fully specified at pointer-down can be queued.
// Mixer loads, clone sources, history sources and scratch erasers have their own validation.
export const independentBrushes = new Set([
  "paint.stroke", "paint.pencil", "erase", "paint.spotHealing", "paint.dodge", "paint.burn",
  "paint.sponge", "paint.blur", "paint.sharpen", "paint.smudge", "paint.patternStamp",
]);

export type PaintPoint = [number, number, number, number, number, number, number];
type CanvasEvent = PointerEvent<HTMLCanvasElement>;
type Press = {
  points: PaintPoint[];
  width: number;
  opacity: number;
  color: string | null;
  zoom: number;
  submit: (points: PaintPoint[], assertCurrent: () => void) => Promise<unknown>;
  untilShown: (work: Promise<unknown>) => Promise<void>;
};
type Capture = Press & {
  pointerId: number;
  canvas: HTMLCanvasElement;
  release: () => void;
  axis: { current: Axis | null };
  trail?: SVGPolylineElement;
  length: number;
};

/** A new stroke can start before the engine has a version to preview it against.
 * Keep its own image-space path, independent of any subsequent hover or press.
 * The existing Photo command queue owns ordering and native undo boundaries. */
export class QueuedPaint {
  readonly surface = createRef<SVGSVGElement>();
  private capture: Capture | null = null;
  private pending = 0;
  private generation = 0;

  get committing() { return this.pending > 0; }
  get drawing() { return !!this.capture; }

  track(work: Promise<unknown>) {
    const generation = this.generation;
    this.pending++;
    const done = () => { if (generation === this.generation) this.pending--; };
    void work.then(done, done);
  }

  start(event: CanvasEvent, press: Press) {
    if (this.capture) return;
    const canvas = event.currentTarget;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    const stroke: Capture = {
      ...press, canvas, pointerId: event.pointerId, axis: { current: null }, length: 0,
      release: beginXDesignActivity("photo-operation", "Finish the brush stroke before switching projects."),
    };
    this.capture = stroke;
    const svg = this.surface.current;
    if (svg && press.color && typeof svg.createSVGPoint === "function") {
      const line = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "polyline");
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", press.color);
      line.setAttribute("stroke-width", String(press.width));
      line.setAttribute("stroke-linecap", "round");
      line.setAttribute("stroke-linejoin", "round");
      line.setAttribute("opacity", String(press.opacity));
      svg.append(line);
      stroke.trail = line;
      this.draw(stroke);
    }
  }

  private draw(stroke: Capture) {
    const svg = this.surface.current, line = stroke.trail;
    if (!svg || !line) return;
    while (stroke.length < stroke.points.length) {
      const [x,y] = stroke.points[stroke.length++]!;
      const sample = svg.createSVGPoint();
      sample.x = x; sample.y = y;
      line.points.appendItem(sample);
      // A zero-length line with round caps shows a single tap.
      if (stroke.length === 1) line.points.appendItem(sample);
    }
  }

  private append(stroke: Capture, point: PaintPoint, shift: boolean, ending = false) {
    const last = stroke.points.at(-1)!;
    const [x,y] = constrain(stroke.axis, [last[0],last[1]], [point[0],point[1]], shift, stroke.zoom);
    if ((ending || shift) && x === last[0] && y === last[1]) return;
    point[0] = x; point[1] = y;
    stroke.points.push(point);
  }

  move(event: CanvasEvent, read: (canvas: HTMLCanvasElement) => (event: globalThis.PointerEvent, pointerType: string) => PaintPoint) {
    const stroke = this.capture;
    if (!stroke || event.pointerId !== stroke.pointerId) return false;
    const project = read(stroke.canvas);
    const samples = event.nativeEvent.getCoalescedEvents?.();
    for (const sample of samples?.length ? samples : [event.nativeEvent]) {
      this.append(stroke, project(sample, sample.pointerType ?? event.pointerType), event.shiftKey);
    }
    this.draw(stroke);
    return true;
  }

  private detach(stroke: Capture) {
    this.capture = null;
    if (stroke.canvas.hasPointerCapture(stroke.pointerId)) stroke.canvas.releasePointerCapture(stroke.pointerId);
  }

  finish(event: CanvasEvent, read: (e: CanvasEvent) => PaintPoint): XY | null {
    const stroke = this.capture;
    if (!stroke || event.pointerId !== stroke.pointerId) return null;
    this.append(stroke, read(event), event.shiftKey, true);
    this.draw(stroke);
    this.detach(stroke);
    const generation = this.generation;
    const work = stroke.submit(stroke.points, () => {
      if (generation !== this.generation) throw new Error("The image changed before the stroke was applied.");
    });
    this.track(work);
    void work.then(stroke.release, stroke.release);
    if (stroke.trail) {
      const remove = () => stroke.trail?.remove();
      void stroke.untilShown(work).then(remove, remove);
      void work.catch(remove);
    }
    const last = stroke.points.at(-1)!;
    return [last[0], last[1]];
  }

  cancel(pointerId = this.capture?.pointerId) {
    const stroke = this.capture;
    if (!stroke || pointerId !== stroke.pointerId) return;
    this.detach(stroke);
    stroke.trail?.remove();
    stroke.release();
  }

  reset() {
    this.generation++;
    this.pending = 0;
    this.cancel();
    this.surface.current?.replaceChildren();
  }
}
