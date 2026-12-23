import { useMemo } from "react";
import * as THREE from "three";
import { DynamicSpotlightController } from "./DynamicSpotlightController";
import { LIGHTING_COLORS } from "./lightingConfig";

interface BoardPendantLightsProps {
  boardWidth?: number;
  centerIntensity: number;
  sideIntensity: number;
  bulbEmissive: number;
}

const CORD_TOP_Y = 3.2;
const SHADE_RADIUS = 0.14;

export function BoardPendantLights({
  boardWidth = 3.6,
  centerIntensity,
  sideIntensity,
  bulbEmissive,
}: BoardPendantLightsProps) {
  // Dynamically distribute soft overhead lamps evenly across the ENTIRE board width
  // so both far-left and far-right edges receive balanced forensic illumination.
  const lamps = useMemo(() => {
    const safeW = Math.max(3.6, boardWidth);
    const count = Math.max(5, Math.min(9, Math.ceil(safeW / 1.15)));
    const halfSpan = safeW / 2 - 0.35;

    return Array.from({ length: count }).map((_, idx) => {
      const t = count === 1 ? 0.5 : idx / (count - 1);
      const x = -halfSpan + t * (halfSpan * 2);
      const isCenter = Math.abs(idx - (count - 1) / 2) < 0.6;
      return {
        id: `board-lamp-${idx}`,
        position: [x, 2.86, -1.85] as [number, number, number],
        target: [x, 1.75, -2.88] as [number, number, number],
        isCenter,
        phase: idx * 0.9,
      };
    });
  }, [boardWidth]);

  return (
    <group>
      {lamps.map((lamp) => {
        const cordLen = CORD_TOP_Y - lamp.position[1];
        const intensity = lamp.isCenter ? centerIntensity : sideIntensity;

        return (
          <group key={lamp.id} position={lamp.position}>
            {/* Hanging Cable */}
            <mesh position={[0, cordLen / 2, 0]}>
              <cylinderGeometry args={[0.006, 0.006, cordLen, 8]} />
              <meshStandardMaterial color="#141518" roughness={0.85} />
            </mesh>

            {/* Dark Metallic Shade */}
            <mesh castShadow>
              <coneGeometry
                args={[SHADE_RADIUS, SHADE_RADIUS * 0.65, 22, 1, true]}
              />
              <meshStandardMaterial
                color="#202329"
                roughness={0.4}
                metalness={0.8}
                side={THREE.DoubleSide}
              />
            </mesh>

            {/* Brass Socket Cap */}
            <mesh position={[0, SHADE_RADIUS * 0.34, 0]}>
              <cylinderGeometry
                args={[SHADE_RADIUS * 0.16, SHADE_RADIUS * 0.22, 0.04, 12]}
              />
              <meshStandardMaterial
                color="#7a643c"
                roughness={0.36}
                metalness={0.8}
              />
            </mesh>

            {/* Warm Glowing Bulb */}
            <mesh position={[0, -0.035, 0]}>
              <sphereGeometry args={[SHADE_RADIUS * 0.18, 12, 12]} />
              <meshStandardMaterial
                color="#fef3c7"
                emissive="#fbbf24"
                emissiveIntensity={bulbEmissive}
                roughness={0.2}
              />
            </mesh>

            {/* Wide soft overlapping warm-neutral SpotLight illuminating full height & edges */}
            <DynamicSpotlightController
              position={[0, -0.04, 0]}
              targetPosition={[
                lamp.target[0] - lamp.position[0],
                lamp.target[1] - lamp.position[1],
                lamp.target[2] - lamp.position[2],
              ]}
              targetIntensity={intensity}
              angle={1.04}
              penumbra={0.96}
              distance={8.5}
              decay={1.05}
              color={LIGHTING_COLORS.boardWarmNeutral}
              castShadow={lamp.isCenter}
              shadowMapSize={1024}
              phaseOffset={lamp.phase}
            />
          </group>
        );
      })}
    </group>
  );
}
