import { useEffect, useMemo, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { CameraControls } from "@react-three/drei";
import type { CaseRecord } from "../types/kavalan";
import { DeskEnvironment } from "./DeskEnvironment";
import { CaseFolder3D } from "./CaseFolder3D";

export type ViewMode = "table" | "board";

interface InvestigationSceneProps {
  cases: CaseRecord[];
  activeCaseId: string | null;
  viewMode: ViewMode;
  onSelectCase: (caseItem: CaseRecord) => void;
}

function CameraRig({ viewMode }: { viewMode: ViewMode }) {
  const controlsRef = useRef<CameraControls>(null);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (viewMode === "table") {
      // Top-down view looking straight down at the paper case folders on the wooden table
      void controls.setLookAt(0, 6.2, 2.25, 0, 0, 0.85, true);
    } else {
      // Smoothly transition to face the dark green investigation board
      void controls.setLookAt(0, 2.85, 2.05, 0, 2.85, -2.65, true);
    }
  }, [viewMode]);

  return (
    <CameraControls
      ref={controlsRef}
      makeDefault
      smoothTime={0.65}
      minDistance={2.2}
      maxDistance={9.5}
      maxPolarAngle={Math.PI / 2.05}
      minPolarAngle={0.05}
    />
  );
}

export function InvestigationScene({
  cases,
  activeCaseId,
  viewMode,
  onSelectCase,
}: InvestigationSceneProps) {
  const folderLayout = useMemo(() => {
    const cols = 4;
    const xSpacing = 1.85;
    const zSpacing = 1.42;
    return cases.map((c, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const countInRow = Math.min(cols, cases.length - row * cols);
      const xOffset = ((countInRow - 1) * xSpacing) / 2;
      const x = col * xSpacing - xOffset;
      const z = 0.05 + row * zSpacing;
      const slightAngle = ((idx % 3) - 1) * 0.04;
      return {
        caseItem: c,
        position: [x, 0.008, z] as [number, number, number],
        rotationY: slightAngle,
      };
    });
  }, [cases]);

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 6.2, 2.25], fov: 44, near: 0.1, far: 60 }}
      className="h-full w-full"
    >
      <color attach="background" args={["#0b0f16"]} />
      <fog attach="fog" args={["#0b0f16", 12, 26]} />

      <ambientLight intensity={0.65} />
      <directionalLight
        castShadow
        position={[3.5, 8.5, 4.5]}
        intensity={1.35}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={22}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
      />
      <pointLight position={[-3.5, 4.5, 1.5]} intensity={0.55} color="#fde68a" />
      <pointLight position={[0, 4.8, -1.0]} intensity={0.45} color="#bbf7d0" />

      <CameraRig viewMode={viewMode} />
      <DeskEnvironment />

      {folderLayout.map(({ caseItem, position, rotationY }) => (
        <CaseFolder3D
          key={caseItem.id}
          caseItem={caseItem}
          position={position}
          rotationY={rotationY}
          isSelected={caseItem.id === activeCaseId}
          isInteractive={viewMode === "table"}
          onSelect={onSelectCase}
        />
      ))}
    </Canvas>
  );
}
