import { useMemo } from "react";
import * as THREE from "three";

function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#5a3821";
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 90; i++) {
      const y = (i / 90) * 512;
      const alpha = 0.04 + (i % 5) * 0.015;
      ctx.strokeStyle = i % 2 === 0 ? `rgba(34,18,8,${alpha})` : `rgba(120,76,42,${alpha})`;
      ctx.lineWidth = 2 + (i % 4);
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

export function DeskEnvironment() {
  const woodTexture = useMemo(() => createWoodTexture(), []);

  return (
    <group>
      {/* Foreground Wooden Desk Surface */}
      <mesh receiveShadow position={[0, -0.15, 0.8]}>
        <boxGeometry args={[12.5, 0.3, 6.8]} />
        <meshStandardMaterial
          map={woodTexture}
          roughness={0.68}
          metalness={0.08}
        />
      </mesh>

      {/* Dark Slate/Leather Desk Blotter */}
      <mesh receiveShadow position={[0, 0.004, 0.95]}>
        <boxGeometry args={[8.6, 0.008, 4.3]} />
        <meshStandardMaterial color="#1a222d" roughness={0.92} metalness={0.05} />
      </mesh>

      {/* Subtle brass edge trim on desk front */}
      <mesh position={[0, -0.02, 4.21]}>
        <boxGeometry args={[12.5, 0.04, 0.03]} />
        <meshStandardMaterial color="#8c6d3f" roughness={0.4} metalness={0.65} />
      </mesh>

      {/* Dark Green Investigation Board mounted behind the desk */}
      <group position={[0, 2.85, -2.65]}>
        {/* Dark green board surface */}
        <mesh receiveShadow>
          <boxGeometry args={[8.8, 4.6, 0.12]} />
          <meshStandardMaterial color="#133425" roughness={0.9} metalness={0.02} />
        </mesh>

        {/* Brown wood frame edges */}
        {/* Top frame */}
        <mesh castShadow receiveShadow position={[0, 2.38, 0.05]}>
          <boxGeometry args={[9.16, 0.2, 0.24]} />
          <meshStandardMaterial map={woodTexture} color="#6b4226" roughness={0.65} />
        </mesh>
        {/* Bottom frame / chalk ledge */}
        <mesh castShadow receiveShadow position={[0, -2.38, 0.08]}>
          <boxGeometry args={[9.16, 0.2, 0.32]} />
          <meshStandardMaterial map={woodTexture} color="#6b4226" roughness={0.65} />
        </mesh>
        {/* Left frame */}
        <mesh castShadow receiveShadow position={[-4.48, 0, 0.05]}>
          <boxGeometry args={[0.2, 4.6, 0.24]} />
          <meshStandardMaterial map={woodTexture} color="#6b4226" roughness={0.65} />
        </mesh>
        {/* Right frame */}
        <mesh castShadow receiveShadow position={[4.48, 0, 0.05]}>
          <boxGeometry args={[0.2, 4.6, 0.24]} />
          <meshStandardMaterial map={woodTexture} color="#6b4226" roughness={0.65} />
        </mesh>

        {/* Decorative pinned evidence cards & red string on the 3D board */}
        <mesh position={[-2.9, 1.1, 0.08]} rotation={[0, 0, 0.03]}>
          <boxGeometry args={[1.4, 1.0, 0.02]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.9} />
        </mesh>
        <mesh position={[2.8, 0.9, 0.08]} rotation={[0, 0, -0.04]}>
          <boxGeometry args={[1.5, 1.1, 0.02]} />
          <meshStandardMaterial color="#fef9c3" roughness={0.9} />
        </mesh>
        {/* Red push-pins */}
        <mesh position={[-2.9, 1.52, 0.11]}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshStandardMaterial color="#dc2626" roughness={0.3} />
        </mesh>
        <mesh position={[2.8, 1.38, 0.11]}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshStandardMaterial color="#dc2626" roughness={0.3} />
        </mesh>
      </group>

      {/* Subtle room backdrop wall */}
      <mesh position={[0, 3.2, -3.1]}>
        <planeGeometry args={[26, 14]} />
        <meshStandardMaterial color="#10151d" roughness={0.95} />
      </mesh>
    </group>
  );
}
