import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface DynamicSpotlightControllerProps {
  position: [number, number, number];
  targetPosition: [number, number, number];
  targetIntensity: number;
  angle: number;
  penumbra: number;
  distance: number;
  decay?: number;
  color: string;
  castShadow?: boolean;
  shadowMapSize?: number;
  phaseOffset?: number;
}

export function DynamicSpotlightController({
  position,
  targetPosition,
  targetIntensity,
  angle,
  penumbra,
  distance,
  decay = 1.45,
  color,
  castShadow = false,
  shadowMapSize = 1024,
  phaseOffset = 0,
}: DynamicSpotlightControllerProps) {
  const lightRef = useRef<THREE.SpotLight>(null);
  const targetObj = useMemo(() => new THREE.Object3D(), []);
  const currentIntensityRef = useRef(0);

  useEffect(() => {
    targetObj.position.set(...targetPosition);
    targetObj.updateMatrixWorld();
    if (lightRef.current) {
      lightRef.current.target = targetObj;
    }
  }, [targetObj, targetPosition]);

  useFrame(({ clock }, delta) => {
    const light = lightRef.current;
    if (!light) return;
    // Smoothly transition intensity on viewpoint change + gentle 1.2% organic drift
    const drift =
      1 + Math.sin(clock.elapsedTime * 0.75 + phaseOffset) * 0.012;
    const desired = targetIntensity * drift;
    currentIntensityRef.current +=
      (desired - currentIntensityRef.current) * Math.min(1, delta * 3.5);
    light.intensity = currentIntensityRef.current;
  });

  return (
    <>
      <primitive object={targetObj} />
      <spotLight
        ref={lightRef}
        position={position}
        intensity={0}
        angle={angle}
        penumbra={penumbra}
        distance={distance}
        decay={decay}
        color={color}
        castShadow={castShadow}
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-near={0.3}
        shadow-camera-far={distance}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
    </>
  );
}
