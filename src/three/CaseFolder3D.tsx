import { useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import type { Group } from "three";
import type { CaseRecord, RiskLevel } from "../types/kavalan";

interface CaseFolder3DProps {
  caseItem: CaseRecord;
  position: [number, number, number];
  rotationY?: number;
  isSelected: boolean;
  isInteractive: boolean;
  onSelect: (caseItem: CaseRecord, pos: [number, number, number]) => void;
  onMove?: (caseId: string, newPos: [number, number, number]) => void;
  onDraggingChange?: (dragging: boolean) => void;
}

const RISK_STYLES: Record<
  RiskLevel,
  { bg: string; text: string; border: string; tab: string }
> = {
  Critical: {
    bg: "#fef2f2",
    text: "#b91c1c",
    border: "#ef4444",
    tab: "#fca5a5",
  },
  High: {
    bg: "#fff7ed",
    text: "#c2410c",
    border: "#f97316",
    tab: "#fdba74",
  },
  Medium: {
    bg: "#fefce8",
    text: "#a16207",
    border: "#eab308",
    tab: "#fde047",
  },
  Low: {
    bg: "#f0fdf4",
    text: "#15803d",
    border: "#22c55e",
    tab: "#86efac",
  },
};

export function CaseFolder3D({
  caseItem,
  position,
  rotationY = 0,
  isSelected,
  isInteractive,
  onSelect,
  onMove,
  onDraggingChange,
}: CaseFolder3DProps) {
  const groupRef = useRef<Group>(null);
  const coverPivotRef = useRef<Group>(null);
  const [hovered, setHovered] = useState(false);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0 });

  const hasMonitorAlert = caseItem.intel_status === "Under Monitoring";
  const riskStyle = RISK_STYLES[caseItem.website_risk.risk_level];
  const highlighted = isSelected || (hovered && isInteractive);

  useFrame((_, delta) => {
    const speed = Math.min(1, delta * 9);
    if (groupRef.current) {
      const targetY =
        position[1] + (isSelected ? 0.022 : hovered && isInteractive ? 0.014 : 0);
      const targetZ = position[2] + (isSelected ? 0.032 : 0);
      groupRef.current.position.y +=
        (targetY - groupRef.current.position.y) * speed;
      groupRef.current.position.z +=
        (targetZ - groupRef.current.position.z) * speed;
    }
    if (coverPivotRef.current) {
      const targetRotX = isSelected ? -0.2 : hovered && isInteractive ? -0.05 : 0;
      coverPivotRef.current.rotation.x +=
        (targetRotX - coverPivotRef.current.rotation.x) * speed;
    }
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (!isInteractive) return;
    e.stopPropagation();
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
    };
    onDraggingChange?.(true);
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!dragRef.current.active || !isInteractive || !onMove) return;
    const dist = Math.hypot(
      e.clientX - dragRef.current.startX,
      e.clientY - dragRef.current.startY
    );
    if (dist > 5) {
      dragRef.current.moved = true;
    }
    if (dragRef.current.moved) {
      e.stopPropagation();
      const nx = Math.max(-1.02, Math.min(1.02, e.point.x));
      const nz = Math.max(0.28, Math.min(1.12, e.point.z));
      onMove(caseItem.id, [nx, position[1], nz]);
    }
  };

  const handlePointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (!dragRef.current.active) return;
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    onDraggingChange?.(false);
    if (!wasMoved && isInteractive) {
      e.stopPropagation();
      onSelect(caseItem, position);
    }
  };

  return (
    <group
      ref={groupRef}
      position={position}
      rotation={[0, rotationY, 0]}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerOver={(e) => {
        if (!isInteractive) return;
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        setHovered(false);
        dragRef.current.active = false;
        onDraggingChange?.(false);
        document.body.style.cursor = "auto";
      }}
    >
      {/* Subtle warm point light highlight on selected folder */}
      {isSelected && (
        <pointLight
          position={[0, 0.22, 0.04]}
          intensity={0.45}
          distance={0.65}
          color="#fbbf24"
        />
      )}

      {/* Subtle selection ring */}
      {highlighted && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
          <ringGeometry args={[0.24, 0.265, 36]} />
          <meshStandardMaterial
            color="#f59e0b"
            emissive="#f59e0b"
            emissiveIntensity={isSelected ? 1.1 : 0.6}
            transparent
            opacity={isSelected ? 0.65 : 0.38}
          />
        </mesh>
      )}

      {/* Folder Bottom Cover (0.38m x 0.006m x 0.27m) */}
      <mesh receiveShadow castShadow position={[0, 0.003, 0]}>
        <boxGeometry args={[0.38, 0.006, 0.27]} />
        <meshStandardMaterial
          color={highlighted ? "#e5c68d" : "#d4b073"}
          roughness={0.84}
          metalness={0.04}
        />
      </mesh>

      {/* Folder Top-Left Index Tab */}
      <mesh receiveShadow castShadow position={[-0.105, 0.0035, -0.146]}>
        <boxGeometry args={[0.14, 0.005, 0.028]} />
        <meshStandardMaterial color={riskStyle.tab} roughness={0.8} />
      </mesh>

      {/* Stacked Internal Paper Sheets peeking out slightly */}
      <mesh
        receiveShadow
        position={[0.008, 0.007, -0.006]}
        rotation={[0, 0.02, 0]}
      >
        <boxGeometry args={[0.345, 0.0025, 0.248]} />
        <meshStandardMaterial color="#f1f5f9" roughness={0.92} />
      </mesh>
      <mesh
        receiveShadow
        position={[-0.006, 0.0095, 0.004]}
        rotation={[0, -0.018, 0]}
      >
        <boxGeometry args={[0.342, 0.0025, 0.244]} />
        <meshStandardMaterial color="#fffef5" roughness={0.92} />
      </mesh>
      <mesh receiveShadow position={[0.004, 0.012, -0.002]}>
        <boxGeometry args={[0.338, 0.0025, 0.24]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.9} />
      </mesh>

      {/* Articulated Hinged Top Manila Cover (pivots at back spine z = -0.135) */}
      <group ref={coverPivotRef} position={[0, 0.014, -0.135]}>
        <mesh receiveShadow castShadow position={[0, 0, 0.135]}>
          <boxGeometry args={[0.375, 0.0045, 0.265]} />
          <meshStandardMaterial
            color={highlighted ? "#ebd09c" : "#dec089"}
            roughness={0.82}
            metalness={0.04}
          />
        </mesh>

        {/* Crisp Printed Folder Label on Top Cover */}
        {isInteractive && (
          <Html
            transform
            zIndexRange={[5, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0.0035, 0.135]}
            scale={0.048}
            style={{ pointerEvents: "none", userSelect: "none" }}
          >
            <div
              className={`folder-3d-label ${isSelected ? "selected" : ""}`}
              style={{ borderColor: riskStyle.border }}
            >
              <div className="folder-3d-top">
                <span className="folder-3d-id">{caseItem.complaint_id}</span>
                <span
                  className="folder-3d-risk"
                  style={{
                    backgroundColor: riskStyle.bg,
                    color: riskStyle.text,
                    borderColor: riskStyle.border,
                  }}
                >
                  {caseItem.website_risk.risk_level} •{" "}
                  {caseItem.website_risk.red_flag_percentage}%
                </span>
              </div>
              <div className="folder-3d-domain">{caseItem.domain}</div>
              <div className="folder-3d-fraud">
                {caseItem.website_risk.fraud_type}
              </div>
              <div className="folder-3d-bottom">
                <span>{caseItem.verification.status}</span>
                {hasMonitorAlert && (
                  <span className="folder-3d-alert">MONITOR</span>
                )}
              </div>
            </div>
          </Html>
        )}
      </group>

      {/* Hover Case Summary Tooltip */}
      {hovered && isInteractive && (
        <Html
          position={[0, 0.16, 0]}
          center
          style={{ pointerEvents: "none" }}
        >
          <div className="board-floating-tooltip">
            {caseItem.complaint_id} • {caseItem.raw_url} ({caseItem.capture.status})
          </div>
        </Html>
      )}
    </group>
  );
}
