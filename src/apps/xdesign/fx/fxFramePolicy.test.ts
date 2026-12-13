import { expect, it } from "vitest";
import { fxFramePolicy, pointerSettled } from "./fxFramePolicy";
import { emptyScene, type FxLayer } from "./fxModel";

const policy = (effectId: string, patch: Partial<FxLayer> = {}) => fxFramePolicy({
  ...emptyScene(), layers: [{ id: "a", name: effectId, effectId, opacity: 1, params: {}, ...patch }],
});

it("allows static scenes to rest and keeps visible time and pointer inputs live", () => {
  expect(policy("adjust")).toMatchObject({ continuous: false, clock: false });
  expect(policy("starfield").clock).toBe(true);
  expect(policy("adjust", {keyframes: { mix: [{ t: 0, v: 1 }] }}).clock).toBe(true);
  expect(policy("depthParallax").pointer).toBe(true);
  expect(policy("particleEmission", {hidden: true})).toEqual({ continuous: false, clock: false, pointer: false });
});

it.each(["particleEmission", "custom", "fluidSimulation", "feedback", "unknown"])(
  "keeps %s running even with a stopped clock", id => expect(policy(id).continuous).toBe(true),
);

it("lets the pointer settle before suspending the preview", () => {
  expect(pointerSettled([.4, .5], [.4, .5], .01)).toBe(false);
  expect(pointerSettled([.4, .5], [.4, .51], 0)).toBe(false);
  expect(pointerSettled([.400001, .5], [.4, .5], 0)).toBe(true);
});
