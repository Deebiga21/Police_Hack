import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type {
  BoardNetworkData,
  NetworkEdge,
  NetworkFilterKey,
  NetworkNode,
} from "../services/networkGraphBuilder";

interface NetworkGraph3DProps {
  data: BoardNetworkData;
  boardWidth: number;
  boardHeight: number;
  filter: NetworkFilterKey;
  searchQuery: string;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  layoutResetVersion: number;
  isActive: boolean;
  onSelectNode: (node: NetworkNode) => void;
  onDoubleClickNode: (node: NetworkNode, localPos: [number, number]) => void;
  onSelectEdge: (edge: NetworkEdge) => void;
  onDraggingChange?: (dragging: boolean) => void;
  onPositionsChange?: (positions: Record<string, [number, number]>) => void;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 2)}..` : text;
}

function createNodeLabelTexture(
  label: string,
  sublabel: string | undefined,
  accent: string,
  isRoot: boolean,
  isHighlighted: boolean
): THREE.CanvasTexture {
  const w = isRoot ? 384 : 300;
  const h = isRoot ? 96 : 74;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const r = 14;
    ctx.beginPath();
    ctx.moveTo(r, 4);
    ctx.lineTo(w - r, 4);
    ctx.quadraticCurveTo(w - 4, 4, w - 4, r);
    ctx.lineTo(w - 4, h - r);
    ctx.quadraticCurveTo(w - 4, h - 4, w - r, h - 4);
    ctx.lineTo(r, h - 4);
    ctx.quadraticCurveTo(4, h - 4, 4, h - r);
    ctx.lineTo(4, r);
    ctx.quadraticCurveTo(4, 4, r, 4);
    ctx.closePath();

    ctx.fillStyle = isRoot
      ? "rgba(8, 29, 21, 0.94)"
      : isHighlighted
      ? "rgba(13, 38, 29, 0.96)"
      : "rgba(9, 22, 17, 0.90)";
    ctx.fill();

    ctx.lineWidth = isHighlighted || isRoot ? 4 : 2.2;
    ctx.strokeStyle = accent;
    ctx.stroke();

    // Accent dot
    ctx.beginPath();
    ctx.arc(24, sublabel ? h * 0.38 : h * 0.5, isRoot ? 8 : 6, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();

    // Title
    ctx.fillStyle = "#f8fafc";
    ctx.font = `700 ${isRoot ? 26 : 20}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textBaseline = "middle";
    ctx.fillText(truncate(label, isRoot ? 20 : 18), 42, sublabel ? h * 0.38 : h * 0.5);

    if (sublabel) {
      ctx.fillStyle = "#cbd5e1";
      ctx.font = `500 ${isRoot ? 18 : 14}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(truncate(sublabel, isRoot ? 28 : 26), 42, h * 0.72);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createEdgePillTexture(label: string, color: string): THREE.CanvasTexture {
  const w = 220;
  const h = 44;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, 12);
    ctx.fillStyle = "rgba(8, 22, 17, 0.92)";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = color;
    ctx.stroke();

    ctx.fillStyle = "#f1f5f9";
    ctx.font = "600 17px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(truncate(label, 18), w / 2, h / 2 + 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function NodeShape({
  category,
  isRoot,
  color,
  emissiveIntensity,
  opacity,
}: {
  category: NetworkNode["category"];
  isRoot: boolean;
  color: string;
  emissiveIntensity: number;
  opacity: number;
}) {
  const s = isRoot ? 0.068 : 0.044;
  const matProps = {
    color,
    emissive: color,
    emissiveIntensity,
    roughness: 0.28,
    metalness: 0.35,
    transparent: opacity < 0.99,
    opacity,
  };

  if (isRoot) {
    return (
      <mesh castShadow>
        <octahedronGeometry args={[s, 0]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
    );
  }

  switch (category) {
    case "ip":
    case "hosting":
      return (
        <mesh castShadow>
          <boxGeometry args={[s * 1.4, s * 1.4, s * 0.9]} />
          <meshStandardMaterial {...matProps} />
        </mesh>
      );
    case "payment":
      return (
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[s * 1.05, s * 1.05, s * 0.65, 6]} />
          <meshStandardMaterial {...matProps} />
        </mesh>
      );
    case "ns":
      return (
        <mesh castShadow>
          <octahedronGeometry args={[s * 1.05, 0]} />
          <meshStandardMaterial {...matProps} />
        </mesh>
      );
    case "redirect":
      return (
        <mesh rotation={[0, 0, -Math.PI / 2]} castShadow>
          <coneGeometry args={[s * 0.85, s * 1.6, 5]} />
          <meshStandardMaterial {...matProps} />
        </mesh>
      );
    case "case":
    case "capture":
      return (
        <mesh castShadow>
          <boxGeometry args={[s * 1.55, s * 1.15, s * 0.55]} />
          <meshStandardMaterial {...matProps} />
        </mesh>
      );
    case "suspect":
    case "related":
    case "domain":
    default:
      return (
        <mesh castShadow>
          <sphereGeometry args={[s * 0.95, 18, 18]} />
          <meshStandardMaterial {...matProps} />
        </mesh>
      );
  }
}

function NetworkNodeMesh({
  node,
  pos,
  isRoot,
  isSelected,
  isHovered,
  isConnected,
  isDimmed,
  isSearchMatch,
  isActive,
  onHover,
  onStartDrag,
  onClickNode,
  onDoubleClickNode,
}: {
  node: NetworkNode;
  pos: [number, number];
  isRoot: boolean;
  isSelected: boolean;
  isHovered: boolean;
  isConnected: boolean;
  isDimmed: boolean;
  isSearchMatch: boolean;
  isActive: boolean;
  onHover: (id: string | null) => void;
  onStartDrag: (nodeId: string, clientX: number, clientY: number) => void;
  onClickNode: (node: NetworkNode) => void;
  onDoubleClickNode: (node: NetworkNode, pos: [number, number]) => void;
}) {
  const pulseRef = useRef<THREE.Mesh>(null);
  const shapeRef = useRef<THREE.Group>(null);
  const isHighlighted = isSelected || isHovered || isConnected || isSearchMatch;

  const labelTex = useMemo(
    () =>
      createNodeLabelTexture(
        node.label,
        node.sublabel,
        node.color,
        isRoot,
        isHighlighted
      ),
    [node.label, node.sublabel, node.color, isRoot, isHighlighted]
  );

  useEffect(() => {
    return () => {
      labelTex.dispose();
    };
  }, [labelTex]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (pulseRef.current) {
      const pulse = isRoot || isSelected || isSearchMatch
        ? 1 + Math.sin(t * 2.8 + pos[0] * 2) * 0.08
        : 1 + Math.sin(t * 1.8 + pos[1] * 3) * 0.03;
      pulseRef.current.scale.setScalar(pulse);
    }
    if (shapeRef.current && (isRoot || isSelected)) {
      shapeRef.current.rotation.y = t * 0.45;
    }
  });

  const labelW = isRoot ? 0.5 : 0.36;
  const labelH = isRoot ? 0.125 : 0.088;
  const opacity = isDimmed ? 0.24 : 1;
  const emissiveIntensity = isSelected
    ? 1.15
    : isHovered || isSearchMatch
    ? 0.9
    : isRoot
    ? 0.65
    : 0.32;

  return (
    <group position={[pos[0], pos[1], isSelected ? 0.052 : isHovered ? 0.042 : 0.028]}>
      {/* Subtle glowing ring behind node */}
      <mesh ref={pulseRef} position={[0, 0, -0.01]}>
        <ringGeometry args={[isRoot ? 0.075 : 0.048, isRoot ? 0.098 : 0.064, 28]} />
        <meshBasicMaterial
          color={node.color}
          transparent
          opacity={isDimmed ? 0.08 : isHighlighted || isRoot ? 0.72 : 0.34}
        />
      </mesh>

      {/* Distinct 3D node geometry */}
      <group
        ref={shapeRef}
        onPointerOver={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          onHover(node.id);
          document.body.style.cursor = "grab";
        }}
        onPointerOut={() => {
          if (!isActive) return;
          onHover(null);
          document.body.style.cursor = "auto";
        }}
        onPointerDown={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          onStartDrag(node.id, e.clientX, e.clientY);
        }}
        onClick={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          onClickNode(node);
        }}
        onDoubleClick={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          onDoubleClickNode(node, pos);
        }}
      >
        <NodeShape
          category={node.category}
          isRoot={isRoot}
          color={node.color}
          emissiveIntensity={emissiveIntensity}
          opacity={opacity}
        />
      </group>

      {/* Crisp 3D CanvasTexture label card pinned directly below the node */}
      <mesh
        position={[0, isRoot ? -0.145 : -0.105, 0.004]}
        onPointerOver={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          onHover(node.id);
          document.body.style.cursor = "grab";
        }}
        onPointerOut={() => {
          if (!isActive) return;
          onHover(null);
          document.body.style.cursor = "auto";
        }}
        onPointerDown={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          onStartDrag(node.id, e.clientX, e.clientY);
        }}
        onClick={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          onClickNode(node);
        }}
        onDoubleClick={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          onDoubleClickNode(node, pos);
        }}
      >
        <planeGeometry args={[labelW, labelH]} />
        <meshBasicMaterial map={labelTex} transparent opacity={opacity} />
      </mesh>
    </group>
  );
}

function NetworkEdgeTube({
  edge,
  start,
  end,
  isHighlighted,
  isDimmed,
  showLabel,
  isActive,
  onSelectEdge,
}: {
  edge: NetworkEdge;
  start: [number, number];
  end: [number, number];
  isHighlighted: boolean;
  isDimmed: boolean;
  showLabel: boolean;
  isActive: boolean;
  onSelectEdge: (edge: NetworkEdge) => void;
}) {
  const { geometry, mid } = useMemo(() => {
    const p1 = new THREE.Vector3(start[0], start[1], 0.014);
    const p2 = new THREE.Vector3(end[0], end[1], 0.014);
    const m = p1.clone().add(p2).multiplyScalar(0.5);
    // Gentle physical string arc
    m.y -= 0.028;
    m.z += isHighlighted ? 0.022 : 0.01;
    const curve = new THREE.CatmullRomCurve3([p1, m, p2]);
    const radius = isHighlighted ? 0.0085 : edge.severity === "critical" ? 0.0055 : 0.004;
    return {
      geometry: new THREE.TubeGeometry(curve, 16, radius, 6, false),
      mid: m,
    };
  }, [start, end, isHighlighted, edge.severity]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  const pillTex = useMemo(
    () => (showLabel ? createEdgePillTexture(edge.label, edge.color) : null),
    [showLabel, edge.label, edge.color]
  );

  useEffect(() => {
    return () => {
      pillTex?.dispose();
    };
  }, [pillTex]);

  return (
    <group>
      <mesh
        geometry={geometry}
        onClick={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          onSelectEdge(edge);
        }}
        onPointerOver={(e) => {
          if (!isActive) return;
          e.stopPropagation();
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          if (isActive) document.body.style.cursor = "auto";
        }}
      >
        <meshStandardMaterial
          color={edge.color}
          emissive={edge.color}
          emissiveIntensity={isHighlighted ? 0.95 : edge.severity === "critical" ? 0.35 : 0.14}
          roughness={0.42}
          transparent
          opacity={isDimmed ? 0.14 : isHighlighted ? 1 : 0.82}
        />
      </mesh>

      {showLabel && pillTex && (
        <mesh
          position={[mid.x, mid.y + 0.022, mid.z + 0.012]}
          onClick={(e) => {
            if (!isActive) return;
            e.stopPropagation();
            onSelectEdge(edge);
          }}
        >
          <planeGeometry args={[0.29, 0.058]} />
          <meshBasicMaterial map={pillTex} transparent opacity={isDimmed ? 0.2 : 0.95} />
        </mesh>
      )}
    </group>
  );
}

export function NetworkGraph3D({
  data,
  boardWidth,
  boardHeight,
  filter,
  searchQuery,
  selectedNodeId,
  selectedEdgeId,
  layoutResetVersion,
  isActive,
  onSelectNode,
  onDoubleClickNode,
  onSelectEdge,
  onDraggingChange,
  onPositionsChange,
}: NetworkGraph3DProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [positions, setPositions] = useState<Record<string, [number, number]>>({});
  const dragRef = useRef<{
    nodeId: string;
    moved: boolean;
    startClientX: number;
    startClientY: number;
  } | null>(null);

  const halfW = Math.max(1.2, boardWidth / 2 - 0.24);
  const halfH = Math.max(0.58, boardHeight / 2 - 0.14);

  useEffect(() => {
    const init: Record<string, [number, number]> = {};
    for (const n of data.nodes) {
      init[n.id] = [n.x3d, n.y3d];
    }
    setPositions(init);
    setHoveredId(null);
    onPositionsChange?.(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, layoutResetVersion]);

  const query = searchQuery.trim().toLowerCase();

  const matchingSearchIds = useMemo(() => {
    if (!query) return new Set<string>();
    const set = new Set<string>();
    for (const n of data.nodes) {
      const hay = `${n.label} ${n.sublabel ?? ""} ${n.category} ${n.details.map((d) => d.value).join(" ")}`.toLowerCase();
      if (hay.includes(query)) set.add(n.id);
    }
    return set;
  }, [data.nodes, query]);

  const visibleNodes = useMemo(() => {
    return data.nodes.filter((n) => {
      if (filter === "all") return true;
      if (n.group === "root" || n.filterKey === "core") return true;
      return n.filterKey === filter;
    });
  }, [data.nodes, filter]);

  const visibleIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(() => {
    return data.edges.filter(
      (e) => visibleIds.has(e.from) && visibleIds.has(e.to)
    );
  }, [data.edges, visibleIds]);

  const focusNodeId = hoveredId ?? selectedNodeId;
  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (!focusNodeId) return set;
    for (const e of visibleEdges) {
      if (e.from === focusNodeId) set.add(e.to);
      if (e.to === focusNodeId) set.add(e.from);
    }
    return set;
  }, [visibleEdges, focusNodeId]);

  const handlePlanePointerMove = (e: ThreeEvent<PointerEvent>) => {
    const d = dragRef.current;
    if (!d || !isActive) return;
    if (Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) > 4) {
      d.moved = true;
    }
    if (!d.moved) return;
    // Transform hit point into this rotated back-board's local coordinate system
    const local = e.object.worldToLocal(e.point.clone());
    const nx = THREE.MathUtils.clamp(local.x, -halfW, halfW);
    const ny = THREE.MathUtils.clamp(local.y, -halfH, halfH);
    setPositions((prev) => {
      const next = { ...prev, [d.nodeId]: [nx, ny] as [number, number] };
      onPositionsChange?.(next);
      return next;
    });
  };

  const endDrag = () => {
    if (dragRef.current) {
      dragRef.current = null;
      onDraggingChange?.(false);
    }
  };

  return (
    <group
      position={[0, 0, -0.085]}
      rotation={[0, Math.PI, 0]}
      onPointerUp={endDrag}
      onPointerLeave={endDrag}
    >
      {/* Invisible interaction plane for smooth node dragging on the board surface */}
      <mesh
        position={[0, 0, 0.005]}
        visible={false}
        onPointerMove={handlePlanePointerMove}
        onPointerUp={endDrag}
      >
        <planeGeometry args={[boardWidth, boardHeight]} />
        <meshBasicMaterial />
      </mesh>

      {/* Investigation string edges */}
      {visibleEdges.map((edge) => {
        const start = positions[edge.from];
        const end = positions[edge.to];
        if (!start || !end) return null;
        const isEdgeSelected = edge.id === selectedEdgeId;
        const isEdgeRelated =
          focusNodeId !== null &&
          (edge.from === focusNodeId || edge.to === focusNodeId);
        const isHighlighted = isEdgeSelected || isEdgeRelated;
        const isDimmed =
          (focusNodeId !== null && !isEdgeRelated) ||
          (selectedEdgeId !== null && !isEdgeSelected);

        return (
          <NetworkEdgeTube
            key={edge.id}
            edge={edge}
            start={start}
            end={end}
            isHighlighted={isHighlighted}
            isDimmed={isDimmed}
            showLabel={isHighlighted || visibleEdges.length <= 10}
            isActive={isActive}
            onSelectEdge={onSelectEdge}
          />
        );
      })}

      {/* 3D Evidence Network Nodes */}
      {visibleNodes.map((node) => {
        const pos = positions[node.id] ?? [node.x3d, node.y3d];
        const isRoot = node.id === data.rootId;
        const isSelected = node.id === selectedNodeId;
        const isHovered = node.id === hoveredId;
        const isConnected = connectedIds.has(node.id);
        const isSearchMatch = query.length > 0 && matchingSearchIds.has(node.id);
        const isDimmedBySelection =
          focusNodeId !== null &&
          node.id !== focusNodeId &&
          !isConnected;
        const isDimmedBySearch = query.length > 0 && !isSearchMatch;

        return (
          <NetworkNodeMesh
            key={node.id}
            node={node}
            pos={pos}
            isRoot={isRoot}
            isSelected={isSelected}
            isHovered={isHovered}
            isConnected={isConnected}
            isDimmed={isDimmedBySelection || isDimmedBySearch}
            isSearchMatch={isSearchMatch}
            isActive={isActive}
            onHover={setHoveredId}
            onStartDrag={(nodeId, cx, cy) => {
              dragRef.current = {
                nodeId,
                moved: false,
                startClientX: cx,
                startClientY: cy,
              };
              onDraggingChange?.(true);
            }}
            onClickNode={(n) => {
              if (!dragRef.current?.moved) {
                onSelectNode(n);
              }
            }}
            onDoubleClickNode={onDoubleClickNode}
          />
        );
      })}
    </group>
  );
}
