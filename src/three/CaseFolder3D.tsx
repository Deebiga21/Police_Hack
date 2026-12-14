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
      {/* Folder bottom flap */}
      <mesh receiveShadow castShadow position={[0, 0.012, 0]}>
        <boxGeometry args={[1.42, 0.024, 1.05]} />
        <meshStandardMaterial
          color={hovered || isSelected ? "#e5c68d" : "#d6b376"}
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

      {/* Top manila cover */}
      <mesh receiveShadow castShadow position={[0, 0.034, 0.02]}>
        <boxGeometry args={[1.4, 0.014, 1.0]} />
        <meshStandardMaterial
          color={hovered || isSelected ? "#ebd09c" : "#dec089"}
          roughness={0.82}
          metalness={0.04}
        />
      </mesh>

      {/* Printed folder label on top surface */}
      {isInteractive && (
        <Html
          transform
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.046, 0.02]}
          scale={0.135}
          style={{ pointerEvents: "none", userSelect: "none" }}
        >
          <div
            className="w-[340px] rounded-md border border-amber-900/20 bg-[#fffdf7]/95 p-3 shadow-sm"
            style={{ fontFamily: "Inter, system-ui, sans-serif" }}
          >
            <div className="flex items-center justify-between gap-2 border-b border-amber-900/15 pb-1.5">
              <span className="font-mono text-[13px] font-bold tracking-tight text-slate-900">
                {caseItem.complaint_id}
              </span>
              <div className="flex items-center gap-1.5">
                {hasMonitorAlert && (
                  <span
                    className="inline-flex h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-amber-300"
                    title="Monitoring Alert"
                  />
                )}
                <span
                  className="rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider"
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

            <div className="mt-2 truncate font-mono text-[14px] font-semibold text-slate-800">
              {caseItem.domain}
            </div>

            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
              <span className="truncate max-w-[190px]">
                {caseItem.website_risk.fraud_type}
              </span>
              <span className="font-semibold text-slate-700">
                {caseItem.website_risk.red_flag_percentage}% risk
              </span>
            </div>

            <div className="mt-1.5 flex items-center justify-between border-t border-slate-200/80 pt-1 text-[10px] text-slate-500">
              <span>Status: {caseItem.verification.status}</span>
              <span>{hasMonitorAlert ? "Monitoring Active" : caseItem.intel_status}</span>
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}
