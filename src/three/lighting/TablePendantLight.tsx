import * as THREE from "three";
import { DynamicSpotlightController } from "./DynamicSpotlightController";
import { LIGHTING_COLORS } from "./lightingConfig";

interface TablePendantLightProps {
  intensity: number;
  bulbEmissive: number;
}

const PENDANT_POS: [number, number, number] = [0, 2.52, 0.7];
const TABLE_TARGET: [number, number, number] = [0, 0.78, 0.7];
const CORD_TOP_Y = 3.2;

export function TablePendantLight({
  intensity,
  bulbEmissive,
}: TablePendantLightProps) {
  const cordLen = CORD_TOP_Y - PENDANT_POS[1];
  const shadeRadius = 0.24;

  return (
    <group position={PENDANT_POS}>
      {/* Hanging Braided Cable */}
      <mesh position={[0, cordLen / 2, 0]}>
        <cylinderGeometry args={[0.007, 0.007, cordLen, 8]} />
        <meshStandardMaterial color="#141518" roughness={0.85} />
      </mesh>

      {/* Dark Metallic Outer Shade (DoubleSide shows warm inner reflection) */}
      <mesh castShadow>
        <coneGeometry args={[shadeRadius, shadeRadius * 0.65, 28, 1, true]} />
        <meshStandardMaterial
          color="#202329"
          roughness={0.38}
          metalness={0.82}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Brass Socket Cap */}
      <mesh position={[0, shadeRadius * 0.34, 0]}>
        <cylinderGeometry
          args={[shadeRadius * 0.16, shadeRadius * 0.22, 0.05, 14]}
        />
        <meshStandardMaterial color="#7a643c" roughness={0.36} metalness={0.8} />
      </mesh>

      {/* Warm Glowing Tungsten Bulb */}
      <mesh position={[0, -0.04, 0]}>
        <sphereGeometry args={[shadeRadius * 0.18, 14, 14]} />
        <meshStandardMaterial
          color="#fef3c7"
          emissive="#f59e0b"
          emissiveIntensity={bulbEmissive}
          roughness={0.2}
        />
      </mesh>

      {/* Primary Warm Amber SpotLight creating natural circular pool on tabletop */}
      <DynamicSpotlightController
        position={[0, -0.05, 0]}
        targetPosition={[
          TABLE_TARGET[0] - PENDANT_POS[0],
          TABLE_TARGET[1] - PENDANT_POS[1],
          TABLE_TARGET[2] - PENDANT_POS[2],
        ]}
        targetIntensity={intensity}
        angle={0.62}
        penumbra={0.82}
        distance={6.5}
        decay={1.4}
        color={LIGHTING_COLORS.tableAmber}
        castShadow={true}
        shadowMapSize={1024}
        phaseOffset={0}
      />
    </group>
  );
}
