import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { CaseRecord } from "../types/kavalan";
import {
  buildAdaptiveBoardLayout,
  type BoardEvidenceNode,
  type BoardStringEdge,
  type EvidenceCategory,
  type EvidenceVisualStyle,
} from "./boardLayoutEngine";

export const BOARD_GROUP_POS: [number, number, number] = [0, 2.85, -2.56];

interface GreenBoard3DProps {
  activeCase: CaseRecord;
  allCases: CaseRecord[];
  isBoardView: boolean;
  showConnections: boolean;
  categoryFilter: EvidenceCategory | "All";
  arrangementRevision: number;
  onSelectNodes: (nodes: BoardEvidenceNode[]) => void;
  onFocusNode: (worldPos: [number, number, number]) => void;
  onPositionsChange: (
    caseId: string,
    positions: Record<string, [number, number, number]>
  ) => void;
  onDragStateChange?: (dragging: boolean) => void;
}

function StringConnectionTube({
  edge,
  fromNode,
  toNode,
  highlighted,
  dimmed,
}: {
  edge: BoardStringEdge;
  fromNode: BoardEvidenceNode;
  toNode: BoardEvidenceNode;
  highlighted: boolean;
  dimmed: boolean;
}) {
  const matRef = useRef<THREE.MeshStandardMaterial>(null);

  const { solidGeometry, dottedSegments } = useMemo(() => {
    const start = new THREE.Vector3(
      fromNode.pos[0],
      fromNode.pos[1] + fromNode.size[1] / 2 - 0.08,
      fromNode.pos[2] + 0.045
    );
    const end = new THREE.Vector3(
      toNode.pos[0],
      toNode.pos[1] + toNode.size[1] / 2 - 0.08,
      toNode.pos[2] + 0.045
    );
    const dist = start.distanceTo(end);
    const mid = start.clone().lerp(end, 0.5);
    mid.y -= Math.min(0.28, dist * 0.085); // realistic string sag
    mid.z += 0.015;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);

    const thickness =
      (0.0055 + edge.strength * 0.0045) * (highlighted ? 1.35 : 1);

    if (edge.confidence === "ai_suggestion") {
      const segs: THREE.TubeGeometry[] = [];
      const count = Math.max(4, Math.floor(dist * 5));
      for (let i = 0; i < count; i += 2) {
        const t0 = i / count;
        const t1 = Math.min(1, (i + 0.9) / count);
        const subCurve = new THREE.LineCurve3(
          curve.getPoint(t0),
          curve.getPoint(t1)
        );
        segs.push(new THREE.TubeGeometry(subCurve, 2, thickness * 0.85, 5, false));
      }
      return { solidGeometry: null, dottedSegments: segs };
    }

    return {
      solidGeometry: new THREE.TubeGeometry(curve, 18, thickness, 6, false),
      dottedSegments: [] as THREE.TubeGeometry[],
    };
  }, [fromNode, toNode, edge.strength, edge.confidence, highlighted]);

  useFrame(({ clock }) => {
    if (!matRef.current) return;
    if (highlighted) {
      matRef.current.emissiveIntensity =
        1.1 + Math.sin(clock.getElapsedTime() * 4.2) * 0.35;
    } else {
      matRef.current.emissiveIntensity =
        edge.confidence === "verified" ? 0.22 : 0.14;
    }
  });

  const baseColor =
    edge.confidence === "verified"
      ? highlighted
        ? "#f87171"
        : "#dc2626"
      : edge.confidence === "potential"
      ? highlighted
        ? "#fbbf24"
        : "#d97706"
      : highlighted
      ? "#cbd5e1"
      : "#94a3b8";

  const emissiveColor =
    edge.confidence === "verified"
      ? "#b91c1c"
      : edge.confidence === "potential"
      ? "#b45309"
      : "#475569";

  if (dottedSegments.length > 0) {
    return (
      <group>
        {dottedSegments.map((geo, i) => (
          <mesh key={i} geometry={geo}>
            <meshStandardMaterial
              color={baseColor}
              emissive={emissiveColor}
              emissiveIntensity={highlighted ? 0.9 : 0.15}
              transparent
              opacity={dimmed ? 0.22 : 0.88}
              roughness={0.6}
            />
          </mesh>
        ))}
      </group>
    );
  }

  return solidGeometry ? (
    <mesh geometry={solidGeometry}>
      <meshStandardMaterial
        ref={matRef}
        color={baseColor}
        emissive={emissiveColor}
        emissiveIntensity={0.22}
        transparent
        opacity={dimmed ? 0.2 : 0.96}
        roughness={0.55}
      />
    </mesh>
  ) : null;
}

function cardBackgroundColor(style: EvidenceVisualStyle): string {
  switch (style) {
    case "polaroid_url":
    case "polaroid_person":
      return "#f8fafc";
    case "complaint_doc":
      return "#f5f2e9";
    case "paper_doc":
      return "#f1f5f9";
    case "ip_card":
      return "#e0f2fe";
    case "upi_card":
    case "transaction_slip":
      return "#fef3c7";
    case "apk_tag":
      return "#fee2e2";
    case "sticky_yellow":
      return "#fef08a";
    case "sticky_pink":
      return "#fbcfe8";
    case "sticky_cream":
      return "#fef9c3";
    case "brown_tag":
      return "#b48a5a";
  }
}

function EvidenceCardMesh({
  node,
  index,
  isBoardView,
  isSelected,
  isConnected,
  isDimmed,
  onPointerDown,
  onClick,
  onDoubleClick,
  onHover,
}: {
  node: BoardEvidenceNode;
  index: number;
  isBoardView: boolean;
  isSelected: boolean;
  isConnected: boolean;
  isDimmed: boolean;
  onPointerDown: (e: ThreeEvent<PointerEvent>, node: BoardEvidenceNode) => void;
  onClick: (e: ThreeEvent<MouseEvent>, node: BoardEvidenceNode) => void;
  onDoubleClick: (e: ThreeEvent<MouseEvent>, node: BoardEvidenceNode) => void;
  onHover: (id: string | null) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const revealRef = useRef(0);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    // Subtle staggered entrance reveal
    const targetScale = 1;
    revealRef.current = Math.min(
      1,
      revealRef.current + delta * (3.8 - Math.min(1.5, index * 0.12))
    );
    const s = THREE.MathUtils.lerp(0.86, targetScale, revealRef.current);
    groupRef.current.scale.set(s, s, 1);
  });

  const bgColor = cardBackgroundColor(node.visualStyle);
  const highlighted = isSelected || isConnected;

  return (
    <group
      ref={groupRef}
      position={[
        node.pos[0],
        node.pos[1],
        node.pos[2] + (isSelected ? 0.035 : isConnected ? 0.015 : 0),
      ]}
      rotation={[0, 0, node.rotZ]}
      onPointerDown={(e) => onPointerDown(e, node)}
      onClick={(e) => onClick(e, node)}
      onDoubleClick={(e) => onDoubleClick(e, node)}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover(node.id);
        document.body.style.cursor = "grab";
      }}
      onPointerOut={() => {
        onHover(null);
        document.body.style.cursor = "auto";
      }}
    >
      {/* Card / Paper / Tag Body with realistic thickness */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[node.size[0], node.size[1], 0.022]} />
        <meshStandardMaterial
          color={bgColor}
          emissive={
            isSelected ? "#f59e0b" : isConnected ? "#ef4444" : "#000000"
          }
          emissiveIntensity={isSelected ? 0.28 : isConnected ? 0.14 : 0}
          transparent={isDimmed}
          opacity={isDimmed ? 0.32 : 1}
          roughness={0.86}
        />
      </mesh>

      {/* Brown tag eyelet hole / string loop accent */}
      {(node.visualStyle === "brown_tag" || node.visualStyle === "apk_tag") && (
        <mesh position={[0, node.size[1] / 2 - 0.11, 0.015]}>
          <ringGeometry args={[0.028, 0.048, 16]} />
          <meshStandardMaterial color="#e5e7eb" roughness={0.6} />
        </mesh>
      )}

      {/* Colored Push-Pin at top */}
      <mesh position={[0, node.size[1] / 2 - 0.08, 0.048]} castShadow>
        <sphereGeometry args={[0.048, 12, 12]} />
        <meshStandardMaterial
          color={node.pinColor}
          emissive={highlighted ? node.pinColor : "#000000"}
          emissiveIntensity={highlighted ? 0.9 : 0}
          roughness={0.28}
        />
      </mesh>

      {/* Crisp printed face */}
      <Html
        transform
        position={[0, 0, 0.016]}
        scale={isBoardView ? 0.142 : 0.125}
        style={{
          pointerEvents: "none",
          userSelect: "none",
          opacity: isDimmed ? 0.32 : 1,
        }}
      >
        {node.visualStyle === "polaroid_url" ? (
          <div className="board-polaroid-face">
            {node.imageUrl && (
              <img
                src={node.imageUrl}
                alt={node.title}
                className="board-polaroid-img"
              />
            )}
            <div className="board-polaroid-caption">
              <strong>{node.title}</strong>
              <span>{node.subtitle}</span>
            </div>
          </div>
        ) : node.visualStyle === "polaroid_person" ? (
          <div className="board-polaroid-face">
            <div className="board-person-silhouette">
              <span>SUSPECT HANDLE</span>
            </div>
            <div className="board-polaroid-caption">
              <strong>{node.title}</strong>
              <span>{node.subtitle}</span>
            </div>
          </div>
        ) : (
          <div className={`board-note-face style-${node.visualStyle}`}>
            <div className="board-note-title">{node.title}</div>
            <div className="board-note-sub">{node.subtitle}</div>
            {node.detailLines.length > 0 && (
              <div className="board-note-meta">{node.detailLines[0]}</div>
            )}
          </div>
        )}
      </Html>
    </group>
  );
}

export function GreenBoard3D({
  activeCase,
  allCases,
  isBoardView,
  showConnections,
  categoryFilter,
  arrangementRevision,
  onSelectNodes,
  onFocusNode,
  onPositionsChange,
  onDragStateChange,
}: GreenBoard3DProps) {
  const baseLayout = useMemo(
    () => buildAdaptiveBoardLayout(activeCase, allCases),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeCase, allCases, arrangementRevision]
  );

  const [positions, setPositions] = useState<
    Record<string, [number, number, number]>
  >({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragOffset = useRef<[number, number]>([0, 0]);

  useEffect(() => {
    const initial: Record<string, [number, number, number]> = {};
    baseLayout.nodes.forEach((n) => {
      initial[n.id] = n.pos;
    });
    setPositions(initial);
    setSelectedIds([]);
    setHoveredId(null);
    onSelectNodes([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseLayout]);

  const nodes = useMemo<BoardEvidenceNode[]>(() => {
    return baseLayout.nodes.map((n) => ({
      ...n,
      pos: positions[n.id] ?? n.pos,
    }));
  }, [baseLayout.nodes, positions]);

  const nodeMap = useMemo(
    () => new Map(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  const activeIds = useMemo(() => {
    const set = new Set<string>(selectedIds);
    if (hoveredId) set.add(hoveredId);
    return set;
  }, [selectedIds, hoveredId]);

  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (activeIds.size === 0) return set;
    baseLayout.edges.forEach((e) => {
      if (activeIds.has(e.sourceId)) set.add(e.targetId);
      if (activeIds.has(e.targetId)) set.add(e.sourceId);
    });
    return set;
  }, [baseLayout.edges, activeIds]);

  const handleCardPointerDown = (
    e: ThreeEvent<PointerEvent>,
    node: BoardEvidenceNode
  ) => {
    e.stopPropagation();
    setDraggingId(node.id);
    onDragStateChange?.(true);
    dragOffset.current = [
      node.pos[0] - e.point.x,
      node.pos[1] - (e.point.y - BOARD_GROUP_POS[1]),
    ];
    document.body.style.cursor = "grabbing";
  };

  const handleBoardPointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!draggingId) return;
    e.stopPropagation();
    const localX = Math.max(-3.8, Math.min(3.8, e.point.x + dragOffset.current[0]));
    const localY = Math.max(
      -1.85,
      Math.min(1.85, e.point.y - BOARD_GROUP_POS[1] + dragOffset.current[1])
    );
    setPositions((prev) => {
      const next = {
        ...prev,
        [draggingId]: [localX, localY, 0.02] as [number, number, number],
      };
      onPositionsChange(activeCase.id, next);
      return next;
    });
  };

  const handleBoardPointerUp = () => {
    if (!draggingId) return;
    setDraggingId(null);
    onDragStateChange?.(false);
    document.body.style.cursor = "auto";
  };

  const handleCardClick = (
    e: ThreeEvent<MouseEvent>,
    node: BoardEvidenceNode
  ) => {
    e.stopPropagation();
    const multi = e.nativeEvent.shiftKey;
    let nextIds: string[];
    if (multi) {
      nextIds = selectedIds.includes(node.id)
        ? selectedIds.filter((id) => id !== node.id)
        : [...selectedIds, node.id];
    } else {
      nextIds =
        selectedIds.length === 1 && selectedIds[0] === node.id
          ? []
          : [node.id];
    }
    setSelectedIds(nextIds);
    onSelectNodes(
      nextIds
        .map((id) => nodeMap.get(id))
        .filter((x): x is BoardEvidenceNode => Boolean(x))
    );
  };

  const handleCardDoubleClick = (
    e: ThreeEvent<MouseEvent>,
    node: BoardEvidenceNode
  ) => {
    e.stopPropagation();
    onFocusNode([
      BOARD_GROUP_POS[0] + node.pos[0],
      BOARD_GROUP_POS[1] + node.pos[1],
      BOARD_GROUP_POS[2] + node.pos[2],
    ]);
  };

  const tooltipNode = hoveredId
    ? nodeMap.get(hoveredId) ?? null
    : selectedIds.length === 1
    ? nodeMap.get(selectedIds[0]) ?? null
    : null;

  return (
    <group position={BOARD_GROUP_POS}>
      {/* Invisible drag-capture plane covering the green board */}
      <mesh
        position={[0, 0, 0.01]}
        onPointerMove={handleBoardPointerMove}
        onPointerUp={handleBoardPointerUp}
        onPointerLeave={handleBoardPointerUp}
      >
        <planeGeometry args={[8.9, 4.65]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Dynamic Red / Amber / Dotted AI String Connections */}
      {showConnections &&
        baseLayout.edges.map((edge) => {
          const fromNode = nodeMap.get(edge.sourceId);
          const toNode = nodeMap.get(edge.targetId);
          if (!fromNode || !toNode) return null;

          const passesFilter =
            categoryFilter === "All" ||
            fromNode.category === categoryFilter ||
            toNode.category === categoryFilter;
          if (!passesFilter) return null;

          const isHighlighted =
            activeIds.size > 0 &&
            (activeIds.has(edge.sourceId) || activeIds.has(edge.targetId));
          const isDimmed = activeIds.size > 0 && !isHighlighted;

          return (
            <StringConnectionTube
              key={edge.id}
              edge={edge}
              fromNode={fromNode}
              toNode={toNode}
              highlighted={isHighlighted}
              dimmed={isDimmed}
            />
          );
        })}

      {/* Pinned 3D Evidence Cards */}
      {nodes.map((node, index) => {
        const matchesFilter =
          categoryFilter === "All" || node.category === categoryFilter;
        const isSelected = selectedIds.includes(node.id);
        const isConnected = connectedIds.has(node.id);
        const isDimmed =
          !matchesFilter ||
          (activeIds.size > 0 && !activeIds.has(node.id) && !isConnected);

        return (
          <EvidenceCardMesh
            key={node.id}
            node={node}
            index={index}
            isBoardView={isBoardView}
            isSelected={isSelected}
            isConnected={isConnected}
            isDimmed={isDimmed}
            onPointerDown={handleCardPointerDown}
            onClick={handleCardClick}
            onDoubleClick={handleCardDoubleClick}
            onHover={setHoveredId}
          />
        );
      })}

      {/* Floating Dark-Glass Tooltip */}
      {tooltipNode && !draggingId && (
        <Html
          position={[
            tooltipNode.pos[0],
            tooltipNode.pos[1] + tooltipNode.size[1] / 2 + 0.38,
            tooltipNode.pos[2] + 0.16,
          ]}
          center
          style={{ pointerEvents: "none" }}
        >
          <div className="board-floating-tooltip">{tooltipNode.tooltip}</div>
        </Html>
      )}
    </group>
  );
}
