import { categoryLabel, riskLabel } from "../services/evidence";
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
  const riskStyle = riskLabel(caseItem) === "Partial"
    ? { bg: "#fff2d5", text: "#734609", border: "#c7954d", tab: "#c7954d" }
    : RISK_STYLES[caseItem.website_risk.risk_level];
  const highlighted = isSelected || (hovered && isInteractive);

  useFrame((_, delta) => {
    const speed = Math.min(1, delta * 9);
    if (groupRef.current) {
      const targetY =
        position[1] + (isSelected ? 0.032 : hovered && isInteractive ? 0.02 : 0);
      const targetZ = position[2] + (isSelected ? 0.036 : 0);
      groupRef.current.position.y +=
        (targetY - groupRef.current.position.y) * speed;
      groupRef.current.position.z +=
        (targetZ - groupRef.current.position.z) * speed;
    }
    if (coverPivotRef.current) {
      const targetRotX = isSelected ? -0.22 : hovered && isInteractive ? -0.08 : 0;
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
      {/* Subtle warm point light highlight on hovered or selected folder */}
      {highlighted && (
        <pointLight
          position={[0, 0.28, 0.04]}
          intensity={isSelected ? 0.55 : 0.35}
          distance={0.85}
          color="#fbbf24"
        />
      )}

      {/* Subtle selection ring */}
      {highlighted && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
          <ringGeometry args={[0.37, 0.405, 42]} />
          <meshStandardMaterial
            color="#f59e0b"
            emissive="#f59e0b"
            emissiveIntensity={isSelected ? 1.1 : 0.65}
            transparent
            opacity={isSelected ? 0.7 : 0.42}
          />
        </mesh>
      )}

      {/* Folder Bottom Cover (0.60m x 0.010m x 0.40m — enlarged ~60% width, ~50% height) */}
      <mesh receiveShadow castShadow position={[0, 0.005, 0]}>
        <boxGeometry args={[0.6, 0.01, 0.4]} />
        <meshStandardMaterial
          color={highlighted ? "#e5c68d" : "#d4b073"}
          roughness={0.84}
          metalness={0.04}
        />
      </mesh>

      {/* Folder Top-Left Index Tab */}
      <mesh receiveShadow castShadow position={[-0.175, 0.0055, -0.218]}>
        <boxGeometry args={[0.21, 0.008, 0.042]} />
        <meshStandardMaterial color={riskStyle.tab} roughness={0.8} />
      </mesh>

      {/* Stacked Internal Paper Sheets peeking out slightly */}
      <mesh
        receiveShadow
        position={[0.012, 0.0115, -0.008]}
        rotation={[0, 0.02, 0]}
      >
        <boxGeometry args={[0.55, 0.0045, 0.365]} />
        <meshStandardMaterial color="#f1f5f9" roughness={0.92} />
      </mesh>
      <mesh
        receiveShadow
        position={[-0.009, 0.016, 0.006]}
        rotation={[0, -0.018, 0]}
      >
        <boxGeometry args={[0.545, 0.0045, 0.36]} />
        <meshStandardMaterial color="#fffef5" roughness={0.92} />
      </mesh>
      <mesh receiveShadow position={[0.006, 0.0205, -0.003]}>
        <boxGeometry args={[0.54, 0.0045, 0.355]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.9} />
      </mesh>

      {/* Articulated Hinged Top Manila Cover (pivots at back spine z = -0.195) */}
      <group ref={coverPivotRef} position={[0, 0.024, -0.195]}>
        <mesh receiveShadow castShadow position={[0, 0, 0.195]}>
          <boxGeometry args={[0.59, 0.0075, 0.39]} />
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
            position={[0, 0.005, 0.195]}
            scale={0.074}
            style={{ pointerEvents: "auto", userSelect: "none" }}
          >
            <div
              className={`folder-3d-label ${isSelected ? "selected" : ""}`}
              style={{ borderColor: riskStyle.border }}
              role="button"
              tabIndex={0}
              aria-label={`Open case ${caseItem.complaint_id}: ${caseItem.domain}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(caseItem, position);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
              }}
              onMouseEnter={() => {
                setHovered(true);
                document.body.style.cursor = "pointer";
              }}
              onMouseLeave={() => {
                setHovered(false);
                document.body.style.cursor = "auto";
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelect(caseItem, position);
                }
              }}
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
                  {riskLabel(caseItem)} •{" "}
                  {caseItem.website_risk.red_flag_percentage}%
                </span>
              </div>
              <div className="folder-3d-domain">{caseItem.domain}</div>
              <div className="folder-3d-fraud">
                {categoryLabel(caseItem)}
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
