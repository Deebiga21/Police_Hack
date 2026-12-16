import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import type { Group } from "three";
import type { CaseRecord, RiskLevel } from "../types/kavalan";

interface CaseFolder3DProps {
  caseItem: CaseRecord;
  position: [number, number, number];
  rotationY?: number;
  isSelected: boolean;
  isInteractive: boolean;
  onSelect: (caseItem: CaseRecord) => void;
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
}: CaseFolder3DProps) {
  const groupRef = useRef<Group>(null);
  const [hovered, setHovered] = useState(false);

  const hasMonitorAlert = caseItem.intel_status === "Under Monitoring";
  const riskStyle = RISK_STYLES[caseItem.website_risk.risk_level];
  const highlighted = isSelected || (hovered && isInteractive);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const targetY =
      position[1] + (isSelected ? 0.08 : hovered && isInteractive ? 0.05 : 0);
    groupRef.current.position.y +=
      (targetY - groupRef.current.position.y) * Math.min(1, delta * 10);
  });

  return (
    <group
      ref={groupRef}
      position={position}
      rotation={[0, rotationY, 0]}
      onClick={(e) => {
        if (!isInteractive) return;
        e.stopPropagation();
        onSelect(caseItem);
      }}
      onPointerOver={(e) => {
        if (!isInteractive) return;
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = "auto";
      }}
    >
      {/* Warm Amber Glow Ring when selected or hovered */}
      {highlighted && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
          <ringGeometry args={[0.88, 1.0, 48]} />
          <meshStandardMaterial
            color="#f59e0b"
            emissive="#f59e0b"
            emissiveIntensity={isSelected ? 1.8 : 1.1}
            transparent
            opacity={isSelected ? 0.85 : 0.55}
          />
        </mesh>
      )}

      {/* Folder bottom flap */}
      <mesh receiveShadow castShadow position={[0, 0.012, 0]}>
        <boxGeometry args={[1.42, 0.024, 1.05]} />
        <meshStandardMaterial
          color={highlighted ? "#e5c68d" : "#d6b376"}
          roughness={0.85}
          metalness={0.05}
        />
      </mesh>

      {/* Folder top-left index tab */}
      <mesh receiveShadow castShadow position={[-0.42, 0.014, -0.56]}>
        <boxGeometry args={[0.52, 0.02, 0.11]} />
        <meshStandardMaterial
          color={riskStyle.tab}
          roughness={0.8}
          metalness={0.05}
        />
      </mesh>

      {/* Inner white evidence sheet peeking slightly */}
      <mesh receiveShadow position={[0.02, 0.026, -0.02]}>
        <boxGeometry args={[1.32, 0.008, 0.96]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.9} />
      </mesh>

      {/* Top manila cover (slightly angled open when selected) */}
      <mesh
        receiveShadow
        castShadow
        position={[0, isSelected ? 0.048 : 0.034, 0.02]}
        rotation={[isSelected ? -0.06 : 0, 0, 0]}
      >
        <boxGeometry args={[1.4, 0.014, 1.0]} />
        <meshStandardMaterial
          color={highlighted ? "#ebd09c" : "#dec089"}
          roughness={0.82}
          metalness={0.04}
        />
      </mesh>

      {/* Printed folder label on top surface */}
      {isInteractive && (
        <Html
          transform
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, isSelected ? 0.062 : 0.046, 0.02]}
          scale={0.135}
          style={{ pointerEvents: "none", userSelect: "none" }}
        >
          <div className="folder-label-card">
            <div className="folder-label-top">
              <span className="folder-complaint-id">
                {caseItem.complaint_id}
              </span>
              <div className="folder-badges">
                {hasMonitorAlert && (
                  <span
                    className="folder-alert-dot"
                    title="Monitoring Alert"
                  />
                )}
                <span
                  className="folder-risk-badge"
                  style={{
                    backgroundColor: riskStyle.bg,
                    color: riskStyle.text,
                    border: `1px solid ${riskStyle.border}`,
                  }}
                >
                  {caseItem.website_risk.risk_level}
                </span>
              </div>
            </div>

            <div className="folder-domain">{caseItem.domain}</div>

            <div className="folder-meta-row">
              <span className="folder-fraud-type">
                {caseItem.website_risk.fraud_type}
              </span>
              <span className="folder-risk-pct">
                {caseItem.website_risk.red_flag_percentage}% risk
              </span>
            </div>

            <div className="folder-footer-row">
              <span>Status: {caseItem.verification.status}</span>
              <span>
                {hasMonitorAlert ? "Monitoring Active" : caseItem.intel_status}
              </span>
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}
