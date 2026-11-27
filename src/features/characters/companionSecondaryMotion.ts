import { Bone, Matrix4, Object3D, Vector3 } from "three";

// Jester's response matches the live EMP reference. The other delivered rigs
// share these secondary groups; only existing, non-humanoid bones are touched.
const SPECS = [
  { names: ["hat_tipL", "hat_tipR"], hz: 1.6, damping: 0.16, max: 0.022 },
  { names: ["hairL", "hairR", "hairback", "secondary_hairL", "secondary_hairR"], hz: 2.2, damping: 0.2, max: 0.012 },
  { names: ["breastL", "breastR"], hz: 2.4, damping: 0.24, max: 0.005 },
  { names: ["hip_softL", "hip_softR"], hz: 2.8, damping: 0.3, max: 0.004 },
  { names: ["secondary_sleeveL", "secondary_sleeveR", "secondary_jacket", "secondary_trouserL", "secondary_trouserR"], hz: 3.5, damping: 0.7, max: 0.003 },
];

export class CompanionSecondaryMotion {
  private readonly bodies: {
    bone: Bone; rest: Vector3; anchor: Vector3; previous: Vector3;
    previousVelocity: Vector3; offset: Vector3; velocity: Vector3;
    hz: number; damping: number; max: number;
  }[] = [];
  private primed = false;
  private velocityPrimed = false;
  private readonly velocity = new Vector3();
  private readonly acceleration = new Vector3();
  private readonly force = new Vector3();
  private readonly point = new Vector3();
  private readonly inverseParent = new Matrix4();
  private readonly inverseScene = new Matrix4();

  constructor(private readonly scene: Object3D) {
    for (const spec of SPECS) for (const name of spec.names) {
      const bone = scene.getObjectByName(name) as Bone | undefined;
      if (!bone?.isBone || !bone.parent) continue;
      this.bodies.push({ ...spec, bone, rest: bone.position.clone(), anchor: new Vector3(), previous: new Vector3(),
        previousVelocity: new Vector3(), offset: new Vector3(), velocity: new Vector3() });
    }
  }

  reset() {
    this.primed = this.velocityPrimed = false;
    for (const body of this.bodies) {
      body.bone.position.copy(body.rest);
      body.offset.set(0, 0, 0);
      body.velocity.set(0, 0, 0);
      body.previousVelocity.set(0, 0, 0);
    }
  }

  update(dt: number) {
    if (!this.bodies.length) return;
    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.1) { this.reset(); return; }
    // Start from immutable local rest positions; the spring must never feed
    // yesterday's displacement back into today's animated attachment point.
    for (const body of this.bodies) body.bone.position.copy(body.rest);
    this.scene.updateWorldMatrix(true, true);
    this.inverseScene.copy(this.scene.matrixWorld).invert();
    for (const body of this.bodies) {
      body.anchor.copy(body.rest).applyMatrix4(body.bone.parent!.matrixWorld).applyMatrix4(this.inverseScene);
      if (this.primed && body.anchor.distanceTo(body.previous) > 0.3) { this.reset(); return; }
    }
    if (!this.primed) {
      for (const body of this.bodies) body.previous.copy(body.anchor);
      this.primed = true;
      return;
    }
    const steps = Math.ceil(dt * 240), step = dt / steps;
    for (const body of this.bodies) {
      this.velocity.copy(body.anchor).sub(body.previous).divideScalar(dt);
      this.acceleration.copy(this.velocity).sub(body.previousVelocity).divideScalar(dt).clampLength(0, 30);
      if (!this.velocityPrimed) this.acceleration.set(0, 0, 0);
      const omega = 2 * Math.PI * body.hz;
      for (let i = 0; i < steps; i++) {
        this.force.copy(body.offset).multiplyScalar(-omega * omega)
          .addScaledVector(body.velocity, -2 * body.damping * omega).sub(this.acceleration);
        body.velocity.addScaledVector(this.force, step).clampLength(0, body.max * 40);
        body.offset.addScaledVector(body.velocity, step).clampLength(0, body.max);
      }
      this.inverseParent.copy(body.bone.parent!.matrixWorld).invert();
      body.bone.position.copy(this.point.copy(body.anchor).add(body.offset).applyMatrix4(this.scene.matrixWorld).applyMatrix4(this.inverseParent));
      body.previous.copy(body.anchor);
      body.previousVelocity.copy(this.velocity);
    }
    this.velocityPrimed = true;
    this.scene.updateWorldMatrix(true, true);
  }
}
