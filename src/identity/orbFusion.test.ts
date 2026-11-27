import { expect, it } from "vitest";
import { attachmentLayout, FUSION_DURATION, reconcileFusion, sampleFusion, type OrbFusion } from "./orbFusion";

const empty = (): OrbFusion => ({ nodes: [], started: 0, settled: true });
const skills = (n: number) => Array.from({ length: n }, (_, i) => ({ identity: `skill:${i}`, accent: "#00e0ff" }));

it("distributes every attached skill evenly and keeps dense layouts inside the canvas", () => {
  for (const count of [0, 1, 2, 3, 6, 10, 24]) {
    const layout = attachmentLayout(count);
    expect(layout).toHaveLength(count);
    for (const pose of layout) {
      expect(Math.hypot(pose.x, pose.y)).toBeCloseTo(.35);
      expect(Math.abs(pose.x) + pose.diameter / 2).toBeLessThan(.5);
      expect(Math.abs(pose.y) + pose.diameter / 2).toBeLessThan(.5);
    }
    if (count > 1) {
      const gaps = layout.map((p, i) => Math.hypot(p.x - layout[(i + 1) % count]!.x, p.y - layout[(i + 1) % count]!.y));
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1e-8);
      expect(layout[0]!.diameter).toBeLessThan(Math.min(...gaps));
    }
  }
});

it("morphs from the current pose on interruption and preserves each skill's particle state", () => {
  const fusion = empty();
  reconcileFusion(fusion, skills(3), 0, true);
  const surface = fusion.nodes[1]!.surface;
  reconcileFusion(fusion, skills(5), 10, false);
  sampleFusion(fusion, 90);
  const pose = { ...fusion.nodes[1]!.pose };
  reconcileFusion(fusion, skills(2), 90, false);
  expect(fusion.nodes[1]!.pose).toEqual(pose);
  expect(fusion.nodes[1]!.surface).toBe(surface);
  sampleFusion(fusion, 90 + FUSION_DURATION);
  expect(fusion.nodes).toHaveLength(2);
  expect(fusion.nodes.map((n) => n.pose)).toEqual(attachmentLayout(2));
  expect(fusion.settled).toBe(true);
});

it("can reverse an unequip before its particle branch disappears", () => {
  const fusion = empty();
  reconcileFusion(fusion, skills(1), 0, true);
  const surface = fusion.nodes[0]!.surface;
  reconcileFusion(fusion, [], 10, false);
  sampleFusion(fusion, 70);
  const amount = fusion.nodes[0]!.pose.amount;
  expect(amount).toBeGreaterThan(0); expect(amount).toBeLessThan(1);
  reconcileFusion(fusion, skills(1), 70, false);
  expect(fusion.nodes[0]!.pose.amount).toBe(amount);
  expect(fusion.nodes[0]!.surface).toBe(surface);
  sampleFusion(fusion, 70 + FUSION_DURATION);
  expect(fusion.nodes[0]!.pose.amount).toBe(1);
});

it("snaps the complete layout and removals for reduced motion", () => {
  const fusion = empty();
  reconcileFusion(fusion, skills(8), 0, true);
  expect(fusion.nodes.map((n) => n.pose)).toEqual(attachmentLayout(8));
  reconcileFusion(fusion, [], 10, true);
  expect(fusion.nodes).toHaveLength(0);
  expect(fusion.settled).toBe(true);
});
