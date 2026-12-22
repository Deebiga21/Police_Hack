import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import gsap from "gsap";
import type { CaseRecord } from "../types/kavalan";
import type {
  CaseBoardGraph,
  EvidenceEdge,
  EvidenceNode,
} from "../types/investigationRoom";
import type {
  BoardNetworkData,
  NetworkEdge,
  NetworkFilterKey,
  NetworkNode,
} from "../services/networkGraphBuilder";
import { ExpandableEvidencePaper } from "../components/room/ExpandableEvidencePaper";
import { NetworkGraph3D } from "./NetworkGraph3D";

export const BOARD_ORIGIN: [number, number, number] = [0, 1.75, -2.86];
export const BOARD_HALF_W = 1.6;
export const BOARD_HALF_H = 0.74;

interface GreenBoard3DProps {
  graph: CaseBoardGraph;
  activeCase?: CaseRecord | null;
  allCases?: CaseRecord[];
  isRoomView?: boolean;
  isBoardActive: boolean;
  isFlipped?: boolean;
  frameWidth?: number;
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
  onClickBoard?: () => void;
  onFlipBoard?: () => void;
  onSelectCaseFromGraph?: (caseItem: CaseRecord) => void;
  manualRotOffset?: number;
  networkData?: BoardNetworkData | null;
  networkFilter?: NetworkFilterKey;
  networkSearch?: string;
  selectedNetworkNodeId?: string | null;
  selectedNetworkEdgeId?: string | null;
  networkLayoutResetVersion?: number;
  onSelectNetworkNode?: (node: NetworkNode) => void;
  onDoubleClickNetworkNode?: (node: NetworkNode, localPos: [number, number]) => void;
  onSelectNetworkEdge?: (edge: NetworkEdge) => void;
  onNetworkPositionsChange?: (positions: Record<string, [number, number]>) => void;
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

function createBoardFeltTextures(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colCanvas = document.createElement("canvas");
  const nrmCanvas = document.createElement("canvas");
  colCanvas.width = nrmCanvas.width = size;
  colCanvas.height = nrmCanvas.height = size;
  const col = colCanvas.getContext("2d");
  const nrm = nrmCanvas.getContext("2d");

  if (col && nrm) {
    col.fillStyle = "#112c21";
    col.fillRect(0, 0, size, size);
    nrm.fillStyle = "rgb(128,128,255)";
    nrm.fillRect(0, 0, size, size);
    for (let i = 0; i < 1400; i++) {
      const x = (i * 61) % size;
      const y = (i * 37) % size;
      col.fillStyle =
        i % 2 === 0 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.08)";
      col.fillRect(x, y, 2, 2);
      nrm.fillStyle =
        i % 2 === 0 ? "rgba(140,140,255,0.22)" : "rgba(116,116,255,0.22)";
      nrm.fillRect(x, y, 2, 2);
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  const normalMap = new THREE.CanvasTexture(nrmCanvas);
  for (const t of [map, normalMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(5, 3);
  }
  return { map, normalMap };
}

function createBoardFrameTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#4b2e1b";
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 90; i++) {
      const y = (i / 90) * size;
      ctx.strokeStyle =
        i % 2 === 0 ? "rgba(18,9,3,0.14)" : "rgba(116,74,40,0.14)";
      ctx.lineWidth = 1 + (i % 3);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function createNetworkBackTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // Dark green felt investigation board reverse surface matching front board
    const grad = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w * 0.62);
    grad.addColorStop(0, "#133326");
    grad.addColorStop(0.68, "#0e261c");
    grad.addColorStop(1, "#091b14");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle felt weave grain
    for (let i = 0; i < 2400; i++) {
      const x = (i * 73) % w;
      const y = (i * 41) % h;
      ctx.fillStyle =
        i % 2 === 0 ? "rgba(255,255,255,0.022)" : "rgba(0,0,0,0.09)";
      ctx.fillRect(x, y, 2, 2);
    }

    // Restrained tactical investigation grid
    ctx.strokeStyle = "rgba(134, 239, 172, 0.08)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Subtle radial correlation rings
    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.setLineDash([6, 8]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, 210, 125, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, 370, 200, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Restrained brass inner border
    ctx.strokeStyle = "rgba(212, 163, 89, 0.34)";
    ctx.lineWidth = 3;
    ctx.strokeRect(12, 12, w - 24, h - 24);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function GreenBoard3D({
  graph,
  isRoomView = false,
  isBoardActive,
  isFlipped = false,
  frameWidth,
  selectedNodeId,
  expandedNodeId,
  expandedCenterX = 0,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  onCloseExpanded,
  onDraggingChange,
  onScanUrl,
  onClickBoard,
  manualRotOffset = 0,
  networkData = null,
  networkFilter = "all",
  networkSearch = "",
  selectedNetworkNodeId = null,
  selectedNetworkEdgeId = null,
  networkLayoutResetVersion = 0,
  onSelectNetworkNode,
  onDoubleClickNetworkNode,
  onSelectNetworkEdge,
  onNetworkPositionsChange,
}: GreenBoard3DProps) {
  const safeBoardW = Math.max(3.6, frameWidth ?? graph.boardWidthUnits ?? 3.6);
  const frameHalfW = safeBoardW / 2;
  const boardHalfW = Math.max(
    BOARD_HALF_W,
    ((graph.boardWidthUnits ?? 3.6) - 0.24) / 2
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [positions, setPositions] = useState<Record<string, [number, number]>>(
    {}
  );
  const [showingBack, setShowingBack] = useState<boolean>(isFlipped);

  const flipGroupRef = useRef<THREE.Group>(null);
  const flipProxyRef = useRef<{ rotY: number }>({
    rotY: isFlipped ? Math.PI : 0,
  });

  const feltMaps = useMemo(() => createBoardFeltTextures(), []);
  const frameMap = useMemo(() => createBoardFrameTexture(), []);
  const networkBackMap = useMemo(() => createNetworkBackTexture(), []);

  useEffect(() => {
    return () => {
      feltMaps.map.dispose();
      feltMaps.normalMap.dispose();
      frameMap.dispose();
      networkBackMap.dispose();
    };
  }, [feltMaps, frameMap, networkBackMap]);

  // Smoothly flip the entire double-sided board 180° around Y with wall-clearance arc
  useEffect(() => {
    const targetRot = (isFlipped ? Math.PI : 0) + manualRotOffset;
    const gStart = flipGroupRef.current;
    if (gStart) {
      flipProxyRef.current.rotY = gStart.rotation.y;
    }
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const isManualDrag = Math.abs(manualRotOffset) > 0.001;
    const duration = reducedMotion ? 0 : isManualDrag ? 0.14 : 0.9;

    // Defer React state swap outside GSAP's synchronous onUpdate frame
    // to avoid drei <Html> + React 19 removeChild races.
    const midpointTimer = window.setTimeout(
      () => setShowingBack(isFlipped),
      reducedMotion || isManualDrag ? 0 : 420
    );

    gsap.killTweensOf(flipProxyRef.current);
    gsap.to(flipProxyRef.current, {
      rotY: targetRot,
      duration,
      ease: isManualDrag ? "power1.out" : "power2.inOut",
      onUpdate: () => {
        const g = flipGroupRef.current;
        if (!g) return;
        const rotY = flipProxyRef.current.rotY;
        g.rotation.y = rotY;
        // Pull board forward during rotation so its outer edge clears the back wall (z = -3.0)
        const clearance =
          Math.abs(Math.sin(rotY)) * Math.min(1.85, frameHalfW * 0.92);
        g.position.z = BOARD_ORIGIN[2] + clearance;
      },
      onComplete: () => {
        if (flipGroupRef.current) {
          flipGroupRef.current.rotation.y = targetRot;
          flipGroupRef.current.position.z =
            BOARD_ORIGIN[2] +
            Math.abs(Math.sin(targetRot)) * Math.min(1.85, frameHalfW * 0.92);
        }
      },
    });

    return () => {
      window.clearTimeout(midpointTimer);
    };
  }, [isFlipped, frameHalfW, manualRotOffset]);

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
    const activeId = selectedNodeId ?? hoveredId;
    if (activeId) {
      for (const edge of graph.edges) {
        if (edge.from === activeId) set.add(edge.to);
        if (edge.to === activeId) set.add(edge.from);
      }
    }
    if (selectedEdgeId) {
      const selEdge = graph.edges.find((e) => e.id === selectedEdgeId);
      if (selEdge) {
        set.add(selEdge.from);
        set.add(selEdge.to);
      }
    }
    return set;
  }, [graph.edges, selectedNodeId, hoveredId, selectedEdgeId]);

  // Smooth dynamic warm spotlight target following hovered / selected paper
  const hoverSpotRef = useRef<THREE.PointLight>(null);
  const activeLightTarget = useMemo<[number, number] | null>(() => {
    const focusId = selectedNodeId ?? hoveredId;
    if (!focusId || showingBack) return null;
    const node = graph.nodes.find((n) => n.id === focusId);
    if (!node) return null;
    return positions[node.id] ?? pctToBoardXY(node.xPct, node.yPct, boardHalfW);
  }, [selectedNodeId, hoveredId, showingBack, graph.nodes, positions, boardHalfW]);

  useFrame((_, delta) => {
    const light = hoverSpotRef.current;
    if (!light) return;
    const step = Math.min(1, delta * 5.2);
    if (activeLightTarget && isBoardActive) {
      light.position.x += (activeLightTarget[0] - light.position.x) * step;
      light.position.y += (activeLightTarget[1] - light.position.y) * step;
      light.intensity += ((selectedNodeId ? 3.2 : 2.35) - light.intensity) * step;
    } else {
      light.intensity += (0 - light.intensity) * step;
    }
  });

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
      ref={flipGroupRef}
      position={BOARD_ORIGIN}
      onPointerMove={handleBoardPointerMove}
      onPointerUp={endDrag}
      onClick={(e) => {
        if (!isRoomView || !onClickBoard) return;
        e.stopPropagation();
        onClickBoard();
      }}
      onPointerOver={(e) => {
        if (!isRoomView) return;
        e.stopPropagation();
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        if (isRoomView) document.body.style.cursor = "auto";
      }}
    >
      {/* Physical Double-Sided Board Core (Front = Green Felt, Back = Dark Cyber Slate) */}
      <group position={[0, 0, -0.06]}>
        {/* Main felt board core */}
        <mesh receiveShadow castShadow>
          <boxGeometry args={[safeBoardW, 1.8, 0.04]} />
          <meshStandardMaterial
            map={feltMaps.map}
            normalMap={feltMaps.normalMap}
            emissive="#0d291d"
            emissiveIntensity={0.32}
            roughness={0.9}
            metalness={0.02}
          />
        </mesh>

        {/* Back-face dark green investigation felt surface facing local -Z (faces camera when flipped 180°) */}
        <mesh position={[0, 0, -0.022]} rotation={[0, Math.PI, 0]} receiveShadow>
          <planeGeometry args={[safeBoardW - 0.04, 1.76]} />
          <meshStandardMaterial
            map={networkBackMap}
            roughness={0.82}
            metalness={0.06}
            emissive="#071f16"
            emissiveIntensity={0.22}
          />
        </mesh>

        {/* Wooden Frame (double-sided depth) */}
        <mesh castShadow receiveShadow position={[0, 0.935, 0]}>
          <boxGeometry args={[safeBoardW + 0.14, 0.07, 0.11]} />
          <meshStandardMaterial map={frameMap} roughness={0.76} />
        </mesh>
        <mesh castShadow receiveShadow position={[0, -0.935, 0]}>
          <boxGeometry args={[safeBoardW + 0.14, 0.07, 0.12]} />
          <meshStandardMaterial map={frameMap} roughness={0.76} />
        </mesh>
        <mesh castShadow receiveShadow position={[-(frameHalfW + 0.035), 0, 0]}>
          <boxGeometry args={[0.07, 1.8, 0.11]} />
          <meshStandardMaterial map={frameMap} roughness={0.76} />
        </mesh>
        <mesh castShadow receiveShadow position={[frameHalfW + 0.035, 0, 0]}>
          <boxGeometry args={[0.07, 1.8, 0.11]} />
          <meshStandardMaterial map={frameMap} roughness={0.76} />
        </mesh>

        {/* Subtle glowing emerald trim around the reverse network-graph side */}
        <mesh position={[0, 0, -0.025]} rotation={[0, Math.PI, 0]}>
          <ringGeometry args={[0, 0, 4]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>

      {/* BACK FACE: Full-Board 3D Cyber Intelligence Network Graph */}
      {networkData && (
        <NetworkGraph3D
          data={networkData}
          boardWidth={safeBoardW - 0.08}
          boardHeight={1.72}
          filter={networkFilter}
          searchQuery={networkSearch}
          selectedNodeId={selectedNetworkNodeId}
          selectedEdgeId={selectedNetworkEdgeId}
          layoutResetVersion={networkLayoutResetVersion}
          isActive={isBoardActive && isFlipped}
          onSelectNode={(n) => onSelectNetworkNode?.(n)}
          onDoubleClickNode={(n, localPos) =>
            onDoubleClickNetworkNode?.(n, localPos)
          }
          onSelectEdge={(edge) => onSelectNetworkEdge?.(edge)}
          onDraggingChange={onDraggingChange}
          onPositionsChange={onNetworkPositionsChange}
        />
      )}

      {/* FRONT FACE: Evidence Pinboard Papers & Red Strings */}
      {/* Kept mounted (visible={!showingBack}) to avoid drei <Html> unmount race errors on flip */}
      <group visible={!showingBack}>
          {isBoardActive && !showingBack && (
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
                  <div
                    className="board-section-pill"
                    style={{ opacity: showingBack ? 0 : 1 }}
                  >
                    {sec.label}
                  </div>
                </Html>
              );
            })}

      {/* Dynamic warm golden spotlight pool that follows the hovered / selected paper */}
      <pointLight
        ref={hoverSpotRef}
        position={[0, 0, 0.72]}
        color="#ffe8b0"
        intensity={0}
        distance={2.9}
        decay={1.8}
      />

      {/* Even wing fill lights pinned to the board edges so left & right sides never go dark */}
      <pointLight
        position={[-frameHalfW * 0.78, 0.3, 1.9]}
        color="#fff1d6"
        intensity={4.2}
        distance={frameHalfW * 1.9}
        decay={1.0}
      />
      <pointLight
        position={[frameHalfW * 0.78, 0.3, 1.9]}
        color="#fff1d6"
        intensity={4.2}
        distance={frameHalfW * 1.9}
        decay={1.0}
      />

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

            const activeFocusId = selectedNodeId ?? hoveredId;
            const isRelated =
              activeFocusId !== null &&
              (edge.from === activeFocusId || edge.to === activeFocusId);
            const isSelected = edge.id === selectedEdgeId;
            const isDimmed =
              (activeFocusId !== null && !isRelated) ||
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
            const activeFocusId = selectedNodeId ?? hoveredId;
            const isDimmed =
              (selectedNodeId !== null && !isSelected && !isConnected) ||
              (selectedNodeId === null &&
                hoveredId !== null &&
                node.id !== hoveredId &&
                !isConnected) ||
              (selectedEdgeId !== null && !isConnected);
            const isDimmedForFocus =
              isDimmed || (activeFocusId !== null && !isSelected && !isHovered && !isConnected);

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
                isDimmed={isDimmedForFocus || showingBack}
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
    </group>
  );
}
