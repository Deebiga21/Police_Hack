import { useMemo } from "react";
import * as THREE from "three";

function createWoodTexture(baseHex = "#442817"): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 110; i++) {
      const y = (i / 110) * 512;
      const alpha = 0.04 + (i % 5) * 0.018;
      ctx.strokeStyle =
        i % 2 === 0 ? `rgba(20,10,4,${alpha})` : `rgba(110,68,36,${alpha})`;
      ctx.lineWidth = 1.5 + (i % 4);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(
        170,
        y + Math.sin(i) * 8,
        340,
        y - Math.cos(i) * 8,
        512,
        y + (i % 3) * 2
      );
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  return texture;
}

function FolderStack({
  position,
  rotationY = 0,
  count = 4,
}: {
  position: [number, number, number];
  rotationY?: number;
  count?: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {Array.from({ length: count }).map((_, idx) => (
        <group
          key={idx}
          position={[
            ((idx % 2) - 0.5) * 0.04,
            0.016 + idx * 0.032,
            ((idx % 3) - 1) * 0.02,
          ]}
          rotation={[0, ((idx % 3) - 1) * 0.07, 0]}
        >
          <mesh castShadow receiveShadow>
            <boxGeometry args={[1.28, 0.026, 0.92]} />
            <meshStandardMaterial
              color={idx % 2 === 0 ? "#caa56a" : "#d8b67d"}
              roughness={0.86}
            />
          </mesh>
          <mesh position={[-0.36, 0.004, -0.49]}>
            <boxGeometry args={[0.42, 0.018, 0.08]} />
            <meshStandardMaterial color="#dfc18c" roughness={0.84} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function DeskPen({
  position,
  rotationY,
  color,
}: {
  position: [number, number, number];
  rotationY: number;
  color: string;
}) {
  return (
    <group position={position} rotation={[0, rotationY, Math.PI / 2]}>
      <mesh castShadow>
        <cylinderGeometry args={[0.022, 0.022, 0.68, 12]} />
        <meshStandardMaterial color={color} roughness={0.35} metalness={0.35} />
      </mesh>
      <mesh position={[0, 0.37, 0]}>
        <coneGeometry args={[0.022, 0.09, 12]} />
        <meshStandardMaterial color="#d4af37" roughness={0.25} metalness={0.8} />
      </mesh>
    </group>
  );
}

export function DeskEnvironment() {
  const deskWood = useMemo(() => createWoodTexture("#3e2414"), []);
  const frameWood = useMemo(() => createWoodTexture("#4c2f1b"), []);

  return (
    <group>
      {/* Overhead Industrial Pendant Lamp */}
      <group position={[0, 5.45, -0.35]}>
        {/* Cord */}
        <mesh position={[0, 1.35, 0]}>
          <cylinderGeometry args={[0.02, 0.02, 2.7, 10]} />
          <meshStandardMaterial color="#18181b" roughness={0.8} />
        </mesh>
        {/* Industrial metal shade */}
        <mesh castShadow position={[0, 0, 0]}>
          <coneGeometry args={[0.62, 0.42, 28, 1, true]} />
          <meshStandardMaterial
            color="#27272a"
            roughness={0.45}
            metalness={0.75}
            side={THREE.DoubleSide}
          />
        </mesh>
        {/* Top cap */}
        <mesh position={[0, 0.22, 0]}>
          <cylinderGeometry args={[0.1, 0.14, 0.12, 16]} />
          <meshStandardMaterial color="#3f3f46" roughness={0.4} metalness={0.8} />
        </mesh>
        {/* Warm tungsten bulb */}
        <mesh position={[0, -0.1, 0]}>
          <sphereGeometry args={[0.11, 16, 16]} />
          <meshStandardMaterial
            color="#fef3c7"
            emissive="#f59e0b"
            emissiveIntensity={2.4}
            roughness={0.2}
          />
        </mesh>
        {/* Focused pool of warm light onto board + desk center */}
        <spotLight
          castShadow
          position={[0, -0.12, 0]}
          angle={0.72}
          penumbra={0.65}
          intensity={38}
          distance={16}
          color="#ffdfb0"
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
        />
      </group>

      {/* Rustic Dark-Wood Investigator's Desk */}
      <mesh receiveShadow position={[0, -0.16, 0.85]}>
        <boxGeometry args={[13.0, 0.32, 7.0]} />
        <meshStandardMaterial map={deskWood} roughness={0.72} metalness={0.08} />
      </mesh>

      {/* Dark Leather Desk Blotter */}
      <mesh receiveShadow position={[0, 0.004, 0.95]}>
        <boxGeometry args={[8.4, 0.008, 4.1]} />
        <meshStandardMaterial color="#161d26" roughness={0.92} metalness={0.04} />
      </mesh>

      {/* Brass front trim */}
      <mesh position={[0, -0.02, 4.36]}>
        <boxGeometry args={[13.0, 0.04, 0.04]} />
        <meshStandardMaterial color="#8c6d3f" roughness={0.38} metalness={0.7} />
      </mesh>

      {/* Stacks of Manila CASE FILE Folders on Desk Edges */}
      <FolderStack position={[-4.8, 0, 1.4]} rotationY={0.18} count={5} />
      <FolderStack position={[-4.55, 0, -0.4]} rotationY={-0.12} count={3} />
      <FolderStack position={[4.75, 0, 1.1]} rotationY={-0.22} count={4} />

      {/* Loose Lined Papers & Pens on Desk */}
      <group position={[-3.3, 0.009, 2.2]} rotation={[0, 0.14, 0]}>
        <mesh receiveShadow>
          <boxGeometry args={[0.92, 0.006, 1.2]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.92} />
        </mesh>
        <mesh receiveShadow position={[0.12, 0.006, -0.05]} rotation={[0, -0.18, 0]}>
          <boxGeometry args={[0.92, 0.006, 1.2]} />
          <meshStandardMaterial color="#f1f5f9" roughness={0.92} />
        </mesh>
      </group>

      <group position={[3.4, 0.009, 2.15]} rotation={[0, -0.11, 0]}>
        <mesh receiveShadow>
          <boxGeometry args={[0.95, 0.006, 1.22]} />
          <meshStandardMaterial color="#fffef5" roughness={0.92} />
        </mesh>
      </group>

      <DeskPen position={[-2.65, 0.024, 2.35]} rotationY={0.42} color="#1e3a8a" />
      <DeskPen position={[2.85, 0.024, 2.05]} rotationY={-0.55} color="#7f1d1d" />
      <DeskPen position={[3.05, 0.024, 2.28]} rotationY={-0.32} color="#18181b" />

      {/* Dark Green Chalkboard / Pinboard Framed in Weathered Wood */}
      <group position={[0, 2.85, -2.65]}>
        <mesh receiveShadow>
          <boxGeometry args={[8.9, 4.65, 0.12]} />
          <meshStandardMaterial color="#112b20" roughness={0.92} metalness={0.02} />
        </mesh>

        {/* Weathered brown wood frame */}
        <mesh castShadow receiveShadow position={[0, 2.41, 0.06]}>
          <boxGeometry args={[9.28, 0.22, 0.24]} />
          <meshStandardMaterial map={frameWood} roughness={0.78} />
        </mesh>
        <mesh castShadow receiveShadow position={[0, -2.41, 0.1]}>
          <boxGeometry args={[9.28, 0.22, 0.34]} />
          <meshStandardMaterial map={frameWood} roughness={0.78} />
        </mesh>
        <mesh castShadow receiveShadow position={[-4.54, 0, 0.06]}>
          <boxGeometry args={[0.22, 4.65, 0.24]} />
          <meshStandardMaterial map={frameWood} roughness={0.78} />
        </mesh>
        <mesh castShadow receiveShadow position={[4.54, 0, 0.06]}>
          <boxGeometry args={[0.22, 4.65, 0.24]} />
          <meshStandardMaterial map={frameWood} roughness={0.78} />
        </mesh>
      </group>

      {/* Dark Moody Interrogation Room Backdrop */}
      <mesh position={[0, 3.5, -3.1]}>
        <planeGeometry args={[28, 16]} />
        <meshStandardMaterial color="#090d13" roughness={0.96} />
      </mesh>
    </group>
  );
}
