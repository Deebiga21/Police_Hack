import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type {
  CaseBoardGraph,
  EvidenceEdge,
  EvidenceNode,
} from "../types/investigationRoom";
import { ExpandableEvidencePaper } from "../components/room/ExpandableEvidencePaper";

export const BOARD_ORIGIN: [number, number, number] = [0, 1.75, -2.86];
export const BOARD_HALF_W = 1.6;
export const BOARD_HALF_H = 0.74;

interface GreenBoard3DProps {
  graph: CaseBoardGraph;
  isBoardActive: boolean;
  selectedNodeId: string | null;
  expandedNodeId: string | null;
  expandedCenterX?: number;
  selectedEdgeId: string | null;
  onSelectNode: (
    node: EvidenceNode,
    worldPos: [number, number, number]
  ) => void;
  onSelectEdge: (edge: EvidenceEdge) => void;
  onCloseExpanded: () => void;
  onDraggingChange?: (dragging: boolean) => void;
  onScanUrl?: (url: string) => void;
}

export function pctToBoardXY(
  xPct: number,
  yPct: number,
  halfW: number = BOARD_HALF_W
): [number, number] {
  const x = ((xPct - 50) / 50) * halfW;
  const y = ((50 - yPct) / 50) * BOARD_HALF_H;
  return [x, y];
}

function getCardDimensions(
  node: EvidenceNode,
  densityScale: number
): [number, number] {
  const base: [number, number] =
    node.kind === "screenshot"
      ? [0.66, 0.56]
      : node.kind === "complaint" || node.kind === "upi" || node.kind === "risk"
      ? [0.56, 0.45]
      : [0.54, 0.43];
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
    const p1 = new THREE.Vector3(start[0], start[1], start[2] + 0.008);
    const p2 = new THREE.Vector3(end[0], end[1], end[2] + 0.008);
    const mid = p1.clone().add(p2).multiplyScalar(0.5);
    mid.y -= 0.025;
    mid.z += 0.006;
    const curve = new THREE.CatmullRomCurve3([p1, mid, p2]);
    return new THREE.TubeGeometry(curve, 16, highlighted ? 0.005 : 0.0032, 6, false);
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
  expandedNodeId,
  expandedCenterX = 0,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  onCloseExpanded,
  onDraggingChange,
  onScanUrl,
}: GreenBoard3DProps) {
  const boardHalfW = Math.max(
    BOARD_HALF_W,
    ((graph.boardWidthUnits ?? 3.6) - 0.24) / 2
  );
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
      initial[n.id] = pctToBoardXY(n.xPct, n.yPct, boardHalfW);
    }
    setPositions(initial);
    setHoveredId(null);
  }, [graph, boardHalfW]);

  const densityScale = 1.02;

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
      -boardHalfW,
      boardHalfW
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
        <mesh
          position={[0, 0, -0.005]}
          visible={false}
          onClick={(e) => {
            if (expandedNodeId) {
              e.stopPropagation();
              onCloseExpanded();
            }
          }}
        >
          <planeGeometry args={[boardHalfW * 2 + 0.4, 1.78]} />
          <meshBasicMaterial />
        </mesh>
      )}

      {/* Section Header Labels along top of expanded board */}
      {isBoardActive &&
        graph.sections?.map((sec) => {
          const [sx] = pctToBoardXY(sec.xPct, 10, boardHalfW);
          return (
            <Html
              key={sec.id}
              transform
              zIndexRange={[4, 0]}
              position={[sx, BOARD_HALF_H + 0.08, 0.005]}
              scale={0.045}
              style={{ pointerEvents: "none", userSelect: "none" }}
            >
              <div className="board-section-pill">{sec.label}</div>
            </Html>
          );
        })}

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

      {/* Independent 3D Expandable Evidence Papers */}
      {graph.nodes.map((node) => {
        const [x, y] =
          positions[node.id] ?? pctToBoardXY(node.xPct, node.yPct, boardHalfW);
        const dims = getCardDimensions(node, densityScale);
        const isSelected = node.id === selectedNodeId;
        const isExpanded = node.id === expandedNodeId;
        const isHovered = node.id === hoveredId;
        const isConnected = connectedNodeIds.has(node.id);
        const isDimmed =
          selectedNodeId !== null && !isSelected && !isConnected;

        return (
          <ExpandableEvidencePaper
            key={node.id}
            node={node}
            graph={graph}
            positionXY={[x, y]}
            dimensions={dims}
            densityScale={densityScale}
            isBoardActive={isBoardActive}
            isSelected={isSelected}
            isExpanded={isExpanded}
            isHovered={isHovered}
            isConnected={isConnected}
            isDimmed={isDimmed}
            expandedCenterX={expandedCenterX}
            cardColor={getCardColor(node.kind)}
            pinHex={getPinHex(node.pinColor)}
            onHoverChange={(id) =>
              setHoveredId((prev) => (id ? id : prev === node.id ? null : prev))
            }
            onStartDrag={(nodeId, clientX, clientY) => {
              dragRef.current = {
                nodeId,
                moved: false,
                startClientX: clientX,
                startClientY: clientY,
              };
              onDraggingChange?.(true);
            }}
            onPointerUpCard={(clickedNode, localPos, e) => {
              const wasMoved = dragRef.current?.moved ?? false;
              endDrag();
              if (!wasMoved) {
                e.stopPropagation();
                onSelectNode(clickedNode, [
                  BOARD_ORIGIN[0] + localPos[0],
                  BOARD_ORIGIN[1] + localPos[1],
                  BOARD_ORIGIN[2] + localPos[2],
                ]);
              }
            }}
            onSelectNode={(nextNode) => {
              const [bx, by] =
                positions[nextNode.id] ??
                pctToBoardXY(nextNode.xPct, nextNode.yPct, boardHalfW);
              onSelectNode(nextNode, [
                BOARD_ORIGIN[0] + bx,
                BOARD_ORIGIN[1] + by,
                BOARD_ORIGIN[2] + 0.008,
              ]);
            }}
            onCloseExpanded={onCloseExpanded}
            onScanUrl={onScanUrl}
          />
        );
      })}
    </group>
  );
}
