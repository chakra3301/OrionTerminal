// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Bone, Group, Vector3 } from "three";
import { CompanionSecondaryMotion } from "./companionSecondaryMotion";

function fixture(scale = 1) {
  const scene = new Group(); scene.scale.setScalar(scale); scene.rotation.y = 0.5;
  const head = new Bone(); head.name = "head"; scene.add(head);
  const tip = new Bone(); tip.name = "hat_tipL"; tip.position.set(0.17, 0.1, 0); head.add(tip);
  return { scene, head, tip, rest: tip.position.clone(), spring: new CompanionSecondaryMotion(scene) };
}

describe("companion follow-through", () => {
  it.each([30, 60, 120])("stays bounded at %s fps, settles, and never changes the animated head", (fps) => {
    const { head, tip, rest, spring } = fixture();
    let max = 0;
    for (let frame = 0; frame < fps * 4; frame++) {
      head.rotation.z = Math.sin(frame / fps * Math.PI * 2) * 0.35;
      const authored = head.quaternion.clone();
      spring.update(1 / fps);
      expect(head.quaternion.equals(authored)).toBe(true);
      const distance = tip.position.distanceTo(rest);
      expect(Number.isFinite(distance)).toBe(true);
      expect(distance).toBeLessThanOrEqual(0.0220001);
      max = Math.max(max, distance);
    }
    expect(max).toBeGreaterThan(0.001);
    for (let frame = 0; frame < fps * 15; frame++) spring.update(1 / fps);
    expect(tip.position.distanceTo(rest)).toBeLessThan(0.00001);
    spring.reset();
    expect(tip.position.equals(rest)).toBe(true);
  });

  it("has the same deformation at different display scales and resets after a suspension", () => {
    const a = fixture(0.5), b = fixture(3);
    for (let frame = 0; frame < 120; frame++) {
      a.head.rotation.z = b.head.rotation.z = Math.sin(frame / 15) * 0.2;
      a.spring.update(1 / 60); b.spring.update(1 / 60);
      expect(a.tip.position.distanceTo(b.tip.position)).toBeLessThan(0.000001);
    }
    b.spring.update(10);
    expect(b.tip.position.equals(b.rest)).toBe(true);
    b.spring.update(1 / 60);
    expect(b.tip.position.distanceTo(b.rest)).toBeLessThan(0.000001);
  });

  it("leaves unsupported rigs untouched", () => {
    const scene = new Group(); const head = new Bone(); scene.add(head);
    const spring = new CompanionSecondaryMotion(scene);
    head.position.copy(new Vector3(1, 2, 3)); spring.update(1 / 60); spring.reset();
    expect(head.position.toArray()).toEqual([1, 2, 3]);
  });
});
