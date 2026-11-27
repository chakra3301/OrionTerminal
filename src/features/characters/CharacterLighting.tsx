import { useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
import { PMREMGenerator } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export function CharacterLighting() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    // Metallic surfaces need broad reflections, not just brighter direct lights.
    const room = new RoomEnvironment();
    const generator = new PMREMGenerator(gl);
    const environment = generator.fromScene(room, 0.04);
    room.dispose();
    generator.dispose();
    const previous = scene.environment;
    const previousIntensity = scene.environmentIntensity;
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.51;
    invalidate();
    return () => {
      scene.environment = previous;
      scene.environmentIntensity = previousIntensity;
      environment.dispose();
    };
  }, [gl, scene, invalidate]);

  return <>
    <ambientLight intensity={0.2125} />
    <hemisphereLight args={["#ffffff", "#aeaeae", 0.2975]} />
    <directionalLight position={[3, 4, 5]} intensity={0.9775} />
    <directionalLight position={[-3, 1, 4]} intensity={0.51} />
    <directionalLight position={[1, 3, -4]} intensity={0.68} />
  </>;
}
