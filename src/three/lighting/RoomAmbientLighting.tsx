import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { LIGHTING_COLORS } from "./lightingConfig";

interface RoomAmbientLightingProps {
  hemisphereIntensity: number;
  ambientIntensity: number;
  fillIntensity: number;
}

export function RoomAmbientLighting({
  hemisphereIntensity,
  ambientIntensity,
  fillIntensity,
}: RoomAmbientLightingProps) {
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const ambRef = useRef<THREE.AmbientLight>(null);
  const fillRef = useRef<THREE.DirectionalLight>(null);

  useFrame((_, delta) => {
    const t = Math.min(1, delta * 3.5);
    if (hemiRef.current) {
      hemiRef.current.intensity +=
        (hemisphereIntensity - hemiRef.current.intensity) * t;
    }
    if (ambRef.current) {
      ambRef.current.intensity +=
        (ambientIntensity - ambRef.current.intensity) * t;
    }
    if (fillRef.current) {
      fillRef.current.intensity +=
        (fillIntensity - fillRef.current.intensity) * t;
    }
  });

  return (
    <>
      <hemisphereLight
        ref={hemiRef}
        args={[
          LIGHTING_COLORS.roomSky,
          LIGHTING_COLORS.roomGround,
          hemisphereIntensity,
        ]}
      />
      <ambientLight ref={ambRef} intensity={ambientIntensity} />
      {/* Soft directional fill so charcoal walls & side furniture remain readable */}
      <directionalLight
        ref={fillRef}
        position={[1.8, 2.7, 3.2]}
        intensity={fillIntensity}
        color={LIGHTING_COLORS.wallFill}
      />
    </>
  );
}
