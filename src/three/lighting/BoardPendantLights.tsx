import * as THREE from "three";
import { DynamicSpotlightController } from "./DynamicSpotlightController";
import { LIGHTING_COLORS } from "./lightingConfig";

interface BoardPendantLightsProps {
  centerIntensity: number;
  sideIntensity: number;
  bulbEmissive: number;
}

const BOARD_LAMPS: Array<{
  id: string;
  position: [number, number, number];
  target: [number, number, number];
  isCenter: boolean;
  phase: number;
}> = [
  {
    id: "board-lamp-left",
    position: [-1.15, 2.86, -2.05],
    target: [-1.05, 1.75, -2.88],
    isCenter: false,
    phase: 1.1,
  },
  {
    id: "board-lamp-center",
    position: [0, 2.86, -2.05],
    target: [0, 1.75, -2.88],
    isCenter: true,
    phase: 2.2,
  },
  {
    id: "board-lamp-right",
    position: [1.15, 2.86, -2.05],
    target: [1.05, 1.75, -2.88],
    isCenter: false,
    phase: 3.3,
  },
];

const CORD_TOP_Y = 3.2;
const SHADE_RADIUS = 0.14;

export function BoardPendantLights({
  centerIntensity,
  sideIntensity,
  bulbEmissive,
}: BoardPendantLightsProps) {
  return (
    <group>
      {BOARD_LAMPS.map((lamp) => {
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

            {/* Soft overlapping warm-neutral SpotLight; only center casts board shadows */}
            <DynamicSpotlightController
              position={[0, -0.04, 0]}
              targetPosition={[
                lamp.target[0] - lamp.position[0],
                lamp.target[1] - lamp.position[1],
                lamp.target[2] - lamp.position[2],
              ]}
              targetIntensity={intensity}
              angle={0.84}
              penumbra={0.92}
              distance={6.0}
              decay={1.4}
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
