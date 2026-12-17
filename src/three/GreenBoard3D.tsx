import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type {
  CaseBoardGraph,
  EvidenceEdge,
  EvidenceNode,
} from "../types/investigationRoom";

export const BOARD_ORIGIN: [number, number, number] = [0, 1.75, -2.86];
export const BOARD_HALF_W = 1.52;
export const BOARD_HALF_H = 0.72;

interface GreenBoard3DProps {
  graph: CaseBoardGraph;
  isBoardActive: boolean;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (
    node: EvidenceNode,
    worldPos: [number, number, number]
  ) => void;
  onSelectEdge: (edge: EvidenceEdge) => void;
  onDraggingChange?: (dragging: boolean) => void;
}

export function pctToBoardXY(xPct: number, yPct: number): [number, number] {
  const x = ((xPct - 50) / 50) * BOARD_HALF_W;
  const y = ((50 - yPct) / 50) * BOARD_HALF_H;
  return [x, y];
}

function getCardDimensions(
  node: EvidenceNode,
  densityScale: number
): [number, number] {
  const base: [number, number] =
    node.kind === "screenshot"
      ? [0.66, 0.52]
      : node.kind === "complaint" || node.kind === "upi" || node.kind === "notes"
      ? [0.6, 0.42]
      : node.kind === "risk"
      ? [0.52, 0.4]
      : [0.54, 0.37];
  return [base[0] * densityScale, base[1] * densityScale];
}

function getCardColor(kind: EvidenceNode["kind"]): string {
  switch (kind) {
    case "risk":
      return "#fef08a";
    case "screenshot":
      return "#f8fafc";
    case "related":
      return "#fee2e2";
    case "upi":
      return "#fef3c7";
    default:
      return "#f5eedc";
  }
}

function getPinHex(pinColor: EvidenceNode["pinColor"]): string {
  switch (pinColor) {
    case "red":
      return "#ef4444";
    case "amber":
      return "#f59e0b";
    case "blue":
      return "#38bdf8";
    case "green":
      return "#22c55e";
  }
}

function DynamicStringTube({
  edge,
  start,
  end,
  highlighted,
  dimmed,
  onSelect,
}: {
  edge: EvidenceEdge;
  start: [number, number, number];
  end: [number, number, number];
  highlighted: boolean;
  dimmed: boolean;
  onSelect: (edge: EvidenceEdge) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const progressRef = useRef(0);

  useEffect(() => {
    progressRef.current = 0;
  }, [edge.id]);

  useFrame((_, delta) => {
    if (!meshRef.current) return;
    if (progressRef.current < 1) {
      progressRef.current = Math.min(1, progressRef.current + delta * 2.2);
      meshRef.current.scale.setScalar(0.88 + 0.12 * progressRef.current);
    }
  });

  const geometry = useMemo(() => {
    const p1 = new THREE.Vector3(start[0], start[1], start[2] + 0.018);
    const p2 = new THREE.Vector3(end[0], end[1], end[2] + 0.018);
    const mid = p1.clone().add(p2).multiplyScalar(0.5);
    mid.y -= 0.055;
    mid.z += 0.02;
    const curve = new THREE.CatmullRomCurve3([p1, mid, p2]);
    return new THREE.TubeGeometry(curve, 16, highlighted ? 0.0055 : 0.0036, 6, false);
  }, [start, end, highlighted]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  const color =
    edge.status === "verified"
      ? "#dc2626"
      : edge.status === "potential"
      ? "#f59e0b"
      : "#94a3b8";

  return (
    <mesh
      ref={meshRef}
      geometry={geometry}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(edge);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        document.body.style.cursor = "auto";
      }}
    >
      <meshStandardMaterial
        color={highlighted ? "#fca5a5" : color}
        emissive={highlighted ? color : "#450a0a"}
        emissiveIntensity={highlighted ? 1.1 : 0.18}
        roughness={0.5}
        transparent={dimmed}
        opacity={dimmed ? 0.22 : 1}
      />
    </mesh>
  );
}

export function GreenBoard3D({
  graph,
  isBoardActive,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  onDraggingChange,
}: GreenBoard3DProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [positions, setPositions] = useState<Record<string, [number, number]>>(
    {}
  );
  const dragRef = useRef<{
    nodeId: string;
    moved: boolean;
    startClientX: number;
    startClientY: number;
  } | null>(null);

  useEffect(() => {
    const initial: Record<string, [number, number]> = {};
    for (const n of graph.nodes) {
      initial[n.id] = pctToBoardXY(n.xPct, n.yPct);
    }
    setPositions(initial);
    setHoveredId(null);
  }, [graph]);

  const densityScale =
    graph.nodes.length <= 6 ? 1.1 : graph.nodes.length >= 10 ? 0.88 : 1.0;

  const connectedNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedNodeId) return set;
    for (const edge of graph.edges) {
      if (edge.from === selectedNodeId) set.add(edge.to);
      if (edge.to === selectedNodeId) set.add(edge.from);
    }
    return set;
  }, [graph.edges, selectedNodeId]);

  const handleBoardPointerMove = (e: ThreeEvent<PointerEvent>) => {
    const d = dragRef.current;
    if (!d || !isBoardActive) return;
    const dist = Math.hypot(
      e.clientX - d.startClientX,
      e.clientY - d.startClientY
    );
    if (dist > 4) {
      d.moved = true;
    }
    if (!d.moved) return;

    const localX = THREE.MathUtils.clamp(
      e.point.x - BOARD_ORIGIN[0],
      -BOARD_HALF_W,
      BOARD_HALF_W
    );
    const localY = THREE.MathUtils.clamp(
      e.point.y - BOARD_ORIGIN[1],
      -BOARD_HALF_H,
      BOARD_HALF_H
    );
    setPositions((prev) => ({
      ...prev,
      [d.nodeId]: [localX, localY],
    }));
  };

  const endDrag = () => {
    if (dragRef.current) {
      dragRef.current = null;
      onDraggingChange?.(false);
    }
  };

  return (
    <group
      position={BOARD_ORIGIN}
      onPointerMove={handleBoardPointerMove}
      onPointerUp={endDrag}
    >
      {isBoardActive && (
        <mesh position={[0, 0, -0.005]} visible={false}>
          <planeGeometry args={[3.5, 1.72]} />
          <meshBasicMaterial />
        </mesh>
      )}

      {/* Dynamic 3D Red / Amber / Neutral Connecting Strings */}
      {graph.edges.map((edge) => {
        const fromXY = positions[edge.from] ?? [0, 0];
        const toXY = positions[edge.to] ?? [0, 0];
        const fromNode = graph.nodes.find((n) => n.id === edge.from);
        const toNode = graph.nodes.find((n) => n.id === edge.to);
        if (!fromNode || !toNode) return null;

        const [, fromH] = getCardDimensions(fromNode, densityScale);
        const [, toH] = getCardDimensions(toNode, densityScale);

        const startPin: [number, number, number] = [
          fromXY[0],
          fromXY[1] + fromH / 2 - 0.03,
          0.01,
        ];
        const endPin: [number, number, number] = [
          toXY[0],
          toXY[1] + toH / 2 - 0.03,
          0.01,
        ];

        const isRelated =
          selectedNodeId !== null &&
          (edge.from === selectedNodeId || edge.to === selectedNodeId);
        const isSelected = edge.id === selectedEdgeId;
        const isDimmed =
          (selectedNodeId !== null && !isRelated) ||
          (selectedEdgeId !== null && !isSelected);

        return (
          <DynamicStringTube
            key={edge.id}
            edge={edge}
            start={startPin}
            end={endPin}
            highlighted={isSelected || isRelated}
            dimmed={isDimmed}
            onSelect={onSelectEdge}
          />
        );
      })}

      {/* Independent 3D Evidence Cards */}
      {graph.nodes.map((node) => {
        const [x, y] = positions[node.id] ?? pctToBoardXY(node.xPct, node.yPct);
        const [w, h] = getCardDimensions(node, densityScale);
        const isSelected = node.id === selectedNodeId;
        const isHovered = node.id === hoveredId;
        const isConnected = connectedNodeIds.has(node.id);
        const isDimmed =
          selectedNodeId !== null && !isSelected && !isConnected;
        const zOffset = isSelected ? 0.045 : isHovered ? 0.022 : 0.008;
        const rotZ = (node.rotationDeg * Math.PI) / 180;

        return (
          <group
            key={node.id}
            position={[x, y, zOffset]}
            rotation={[0, 0, rotZ]}
            onPointerDown={(e) => {
              if (!isBoardActive) return;
              e.stopPropagation();
              dragRef.current = {
                nodeId: node.id,
                moved: false,
                startClientX: e.clientX,
                startClientY: e.clientY,
              };
              onDraggingChange?.(true);
            }}
            onPointerUp={(e) => {
              if (!isBoardActive) return;
              const wasMoved = dragRef.current?.moved ?? false;
              endDrag();
              if (!wasMoved) {
                e.stopPropagation();
                onSelectNode(node, [
                  BOARD_ORIGIN[0] + x,
                  BOARD_ORIGIN[1] + y,
                  BOARD_ORIGIN[2] + zOffset,
                ]);
              }
            }}
            onPointerOver={(e) => {
              if (!isBoardActive) return;
              e.stopPropagation();
              setHoveredId(node.id);
              document.body.style.cursor = "pointer";
            }}
            onPointerOut={() => {
              setHoveredId((prev) => (prev === node.id ? null : prev));
              document.body.style.cursor = "auto";
            }}
          >
            {/* Paper / Card Mesh */}
            <mesh castShadow receiveShadow>
              <boxGeometry args={[w, h, 0.008]} />
              <meshStandardMaterial
                color={getCardColor(node.kind)}
                emissive={
                  isSelected
                    ? "#f59e0b"
                    : isHovered || isConnected
                    ? "#fbbf24"
                    : "#000000"
                }
                emissiveIntensity={
                  isSelected ? 0.25 : isHovered ? 0.14 : isConnected ? 0.08 : 0
                }
                roughness={0.88}
                transparent={isDimmed}
                opacity={isDimmed ? 0.35 : 1}
              />
            </mesh>

            {/* Colored 3D Drawing Pin */}
            <mesh position={[0, h / 2 - 0.03, 0.012]} castShadow>
              <sphereGeometry args={[0.017, 10, 10]} />
              <meshStandardMaterial
                color={getPinHex(node.pinColor)}
                emissive={isSelected ? getPinHex(node.pinColor) : "#000000"}
                emissiveIntensity={isSelected ? 0.75 : 0}
                roughness={0.3}
              />
            </mesh>

            {/* Crisp Printed Face */}
            <Html
              transform
              zIndexRange={[5, 0]}
              position={[0, 0, 0.006]}
              scale={0.062 * densityScale}
              style={{
                pointerEvents: "none",
                userSelect: "none",
                opacity: isDimmed ? 0.38 : 1,
              }}
            >
              <div className={`board-3d-card kind-${node.kind}`}>
                <div className="b3d-head">
                  <span className="b3d-title">{node.title}</span>
                  {node.badgeText && (
                    <span className="b3d-badge">{node.badgeText}</span>
                  )}
                </div>
                <div className="b3d-sub">{node.subtitle}</div>
                {node.imageUrl && (
                  <img
                    src={node.imageUrl}
                    alt={node.title}
                    className="b3d-img"
                  />
                )}
                <div className="b3d-summary">{node.summary}</div>
                <div className="b3d-fields">
                  {node.fields.slice(0, 2).map((f) => (
                    <div key={f.label} className="b3d-field-row">
                      <span className="b3d-fk">{f.label}:</span>
                      <span className="b3d-fv">{f.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Html>
          </group>
        );
      })}
    </group>
  );
}
