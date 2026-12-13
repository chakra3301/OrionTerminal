import type { PointerEvent as ReactPointerEvent } from "react";
import { expect, it, vi } from "vitest";
import { xdesignProjectChangeReason } from "../runtimeActivity";
import { QueuedPaint, type PaintPoint } from "./queuedPaint";

const point = (x: number, y: number, pressure = .8): PaintPoint => [x, y, pressure, 7, -11, 70, 100 + x];
function input() {
  const canvas = document.createElement("canvas");
  canvas.setPointerCapture = vi.fn();
  canvas.hasPointerCapture = () => true;
  canvas.releasePointerCapture = vi.fn();
  return (pointerId: number, shiftKey = false, samples: PaintPoint[] = []) => ({
    currentTarget: canvas, pointerId, pointerType: "pen", shiftKey,
    nativeEvent: { getCoalescedEvents: () => samples.map(([clientX,clientY,pressure,tiltX,tiltY,twist,timeStamp]) =>
      ({clientX,clientY,pressure,tiltX,tiltY,twist,timeStamp,pointerType:"pen"})) },
  } as unknown as ReactPointerEvent<HTMLCanvasElement>);
}

const read = () => (e: PointerEvent): PaintPoint => [e.clientX,e.clientY,e.pressure,e.tiltX,e.tiltY,e.twist,e.timeStamp];
function setup() {
  const queue = new QueuedPaint(), event = input();
  const submit = vi.fn(async (_points: PaintPoint[], _guard: () => void) => {});
  queue.start(event(1), {
    points: [point(10,20)], width: 7, zoom: 1, color: null, opacity: .7, submit, untilShown: async () => {},
  });
  return { queue, event, submit };
}

it("preserves coalesced pen samples and ignores a different pointer or repeated release", async () => {
  const {queue,event,submit} = setup();
  const samples = [point(12,24,.22),point(13,25,.41),point(17,30,.35)];
  expect(queue.move(event(2,false,samples),read)).toBe(false);
  expect(queue.finish(event(2),()=>point(30,30))).toBeNull();
  queue.cancel(2);
  expect(queue.move(event(1,false,samples),read)).toBe(true);
  expect(queue.finish(event(1),()=>point(17,30,0))).toEqual([17,30]);
  expect(queue.finish(event(1),()=>point(17,30,0))).toBeNull();
  expect(submit).toHaveBeenCalledOnce();
  expect(submit.mock.calls[0]?.[0]).toEqual([point(10,20),...samples]);
  expect(queue.committing).toBe(true);
  await Promise.resolve();
  expect(queue.committing).toBe(false);
  expect(xdesignProjectChangeReason()).toBeNull();
});

it("constrains Shift samples in image space and invalidates queued work across documents", async () => {
  const {queue,event,submit} = setup();
  queue.move(event(1,true,[point(11,21),point(25,21),point(30,31)]),read);
  expect(queue.finish(event(1,true),()=>point(35,23))).toEqual([35,20]);
  const [points,guard] = submit.mock.calls[0]!;
  expect(points).toEqual([point(10,20),point(25,20),point(30,20),point(35,20)]);
  expect(guard).not.toThrow();
  queue.reset();
  expect(guard).toThrow(/image changed/i);
  let finish!: () => void;
  queue.track(new Promise<void>(resolve => { finish = resolve; }));
  await Promise.resolve();
  expect(queue.committing).toBe(true);
  finish();
  await Promise.resolve();
  expect(queue.committing).toBe(false);
  expect(xdesignProjectChangeReason()).toBeNull();
});

it("releases activity after a failed commit", async () => {
  const {queue,event,submit} = setup();
  submit.mockRejectedValueOnce(new Error("Cannot paint this layer"));
  queue.finish(event(1),()=>point(50,60));
  await Promise.resolve();
  expect(queue.drawing || queue.committing).toBe(false);
  expect(xdesignProjectChangeReason()).toBeNull();
});
