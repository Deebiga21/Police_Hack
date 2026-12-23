import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, Line, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import gsap from "gsap";
import {
  Crosshair,
  ExternalLink,
  Layers,
  Maximize,
  Maximize2,
  Minimize,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  SquareKanban,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { CaseRecord } from "../types/kavalan";
import {
  buildBoardNetworkData,
  computeResponsiveNetworkLayout,
  NETWORK_FILTER_OPTIONS,
  RELATION_LEGEND_ITEMS,
  type BoardNetworkData,
  type NetworkEdge,
  type NetworkFilterKey,
  type NetworkNode,
} from "../services/networkGraphBuilder";
import { NetworkNodeIcon } from "../components/room/NetworkNodeIcon";

/* -------------------------------------------------------------------------- */
/*  Legacy stub kept for GreenBoard3D back-face compatibility                 */
/* -------------------------------------------------------------------------- */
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

export function NetworkGraph3D(_props: NetworkGraph3DProps) {
  // The interactive Network Graph now renders in the full-viewport
  // <NetworkGraphCanvas /> overlay so every node and label is crisp and
  // occupies 100% of the available screen space.
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Full-Viewport Interactive Three.js Network Graph                          */
/* -------------------------------------------------------------------------- */

function createFeltBoardBackdropTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    // Rich dark green investigation-board gradient with warm spotlight center
    const grad = ctx.createRadialGradient(w / 2, h / 2, 30, w / 2, h / 2, w * 0.62);
    grad.addColorStop(0, "#194333");
    grad.addColorStop(0.45, "#112f23");
    grad.addColorStop(0.82, "#0b1f17");
    grad.addColorStop(1, "#07140f");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle felt weave grain
    for (let i = 0; i < 3200; i++) {
      const x = (i * 73) % w;
      const y = (i * 41) % h;
      ctx.fillStyle =
        i % 2 === 0 ? "rgba(255,255,255,0.018)" : "rgba(0,0,0,0.08)";
      ctx.fillRect(x, y, 2, 2);
    }

    // Crisp tactical coordinate grid
    ctx.strokeStyle = "rgba(134, 239, 172, 0.065)";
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
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function GraphBackdrop() {
  const tex = useMemo(() => createFeltBoardBackdropTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);

  return (
    <group position={[0, 0, -0.7]}>
      {/* Main dark green investigation felt surface */}
      <mesh receiveShadow>
        <planeGeometry args={[120, 80]} />
        <meshBasicMaterial map={tex} />
      </mesh>

      {/* Subtle orbital distance rings centered behind the investigated case */}
      <mesh position={[0, 0, 0.02]}>
        <ringGeometry args={[6.9, 6.98, 96]} />
        <meshBasicMaterial
          color="#4ade80"
          transparent
          opacity={0.14}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh position={[0, 0, 0.02]}>
        <ringGeometry args={[12.4, 12.48, 96]} />
        <meshBasicMaterial
          color="#86efac"
          transparent
          opacity={0.09}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

interface CameraGoal {
  id: number;
  position: [number, number, number];
  target: [number, number, number];
  duration?: number;
}

function GraphCameraController({
  controlsRef,
  goal,
}: {
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  goal: CameraGoal | null;
}) {
  const { camera } = useThree();
  const tweenProxy = useRef({ cx: 0, cy: 0, cz: 15, tx: 0, ty: 0, tz: 0 });

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !goal) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    tweenProxy.current = {
      cx: camera.position.x,
      cy: camera.position.y,
      cz: camera.position.z,
      tx: controls.target.x,
      ty: controls.target.y,
      tz: controls.target.z,
    };

    gsap.killTweensOf(tweenProxy.current);
    gsap.to(tweenProxy.current, {
      cx: goal.position[0],
      cy: goal.position[1],
      cz: goal.position[2],
      tx: goal.target[0],
      ty: goal.target[1],
      tz: goal.target[2],
      duration: reducedMotion ? 0 : (goal.duration ?? 0.65),
      ease: "power2.inOut",
      onUpdate: () => {
        const p = tweenProxy.current;
        camera.position.set(p.cx, p.cy, p.cz);
        controls.target.set(p.tx, p.ty, p.tz);
        controls.update();
      },
    });
  }, [goal, camera, controlsRef]);

  return null;
}

function GraphEdgeLine({
  edge,
  start,
  end,
  isHighlighted,
  isDimmed,
  showLabel,
  onHover,
  onSelect,
}: {
  edge: NetworkEdge;
  start: [number, number, number];
  end: [number, number, number];
  isHighlighted: boolean;
  isDimmed: boolean;
  showLabel: boolean;
  onHover: (edge: NetworkEdge | null) => void;
  onSelect: (edge: NetworkEdge) => void;
}) {
  const { points, midPoint, arrowPos, arrowQuat } = useMemo(() => {
    const p1 = new THREE.Vector3(start[0], start[1], start[2] - 0.08);
    const p2 = new THREE.Vector3(end[0], end[1], end[2] - 0.08);
    const mid = p1.clone().add(p2).multiplyScalar(0.5);
    // Slight smooth curve away from exact overlap
    const dir = p2.clone().sub(p1);
    const len = dir.length();
    const perp = new THREE.Vector3(-dir.y, dir.x, 0).normalize();
    mid.addScaledVector(perp, Math.min(0.45, len * 0.06));
    mid.z = Math.max(p1.z, p2.z) + (isHighlighted ? 0.1 : -0.05);

    const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
    const sampled = curve.getPoints(24);
    const midPt = curve.getPoint(0.52);

    // Redirect directional arrow
    const ap = curve.getPoint(0.76);
    const tangent = curve.getTangent(0.76).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      tangent
    );

    return { points: sampled, midPoint: midPt, arrowPos: ap, arrowQuat: quat };
  }, [start, end, isHighlighted]);

  const opacity = isDimmed ? 0.16 : isHighlighted ? 1 : 0.78;
  const lineWidth = isHighlighted ? 3.2 : edge.severity === "critical" ? 2.4 : 1.7;

  return (
    <group>
      <Line
        points={points}
        color={edge.color}
        lineWidth={lineWidth}
        dashed={Boolean(edge.dashed)}
        dashSize={0.28}
        gapSize={0.16}
        transparent
        opacity={opacity}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(edge);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          onHover(null);
          document.body.style.cursor = "auto";
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(edge);
        }}
      />

      {edge.isRedirect && (
        <mesh position={arrowPos} quaternion={arrowQuat}>
          <coneGeometry args={[0.13, 0.34, 8]} />
          <meshBasicMaterial color={edge.color} transparent opacity={opacity} />
        </mesh>
      )}

      {showLabel && !isDimmed && (
        <Html
          position={[midPoint.x, midPoint.y, midPoint.z + 0.08]}
          center
          zIndexRange={[10, 0]}
          style={{ pointerEvents: "none" }}
        >
          <div
            className={`ng-edge-pill ${isHighlighted ? "is-highlighted" : ""}`}
            style={{
              borderColor: edge.color,
              color: "#f8fafc",
            }}
          >
            <span
              className="ng-edge-pill-dot"
              style={{ backgroundColor: edge.color }}
            />
            {edge.label}
          </div>
        </Html>
      )}
    </group>
  );
}

function GraphNodeObject({
  node,
  position,
  isRoot,
  isSelected,
  isHovered,
  isConnected,
  isDimmed,
  isSearchMatch,
  onHover,
  onClick,
  onDoubleClick,
}: {
  node: NetworkNode;
  position: [number, number, number];
  isRoot: boolean;
  isSelected: boolean;
  isHovered: boolean;
  isConnected: boolean;
  isDimmed: boolean;
  isSearchMatch: boolean;
  onHover: (id: string | null) => void;
  onClick: (node: NetworkNode) => void;
  onDoubleClick: (node: NetworkNode) => void;
}) {
  const glowRef = useRef<THREE.Mesh>(null);
  const isHighlighted = isSelected || isHovered || isConnected || isSearchMatch;

  useFrame((state) => {
    if (!glowRef.current) return;
    const t = state.clock.elapsedTime;
    const pulse =
      isRoot || isSelected || isSearchMatch
        ? 1 + Math.sin(t * 2.5) * 0.07
        : 1 + Math.sin(t * 1.6 + position[0]) * 0.025;
    glowRef.current.scale.setScalar(pulse);
  });

  const ringRadius = isRoot ? 0.62 : node.tier === "primary" ? 0.42 : 0.34;
  const opacity = isDimmed ? 0.28 : 1;

  return (
    <group position={position}>
      {/* Controlled glow halo behind important nodes */}
      {(isRoot || isSelected || isHovered || isSearchMatch || node.riskLevel === "Critical") && (
        <mesh ref={glowRef} position={[0, 0, -0.06]}>
          <circleGeometry args={[ringRadius * 1.55, 36]} />
          <meshBasicMaterial
            color={node.color}
            transparent
            opacity={isDimmed ? 0.04 : isSelected || isSearchMatch ? 0.28 : isRoot ? 0.24 : 0.14}
          />
        </mesh>
      )}

      {/* Subtle 3D anchor disc */}
      <mesh position={[0, 0, -0.03]}>
        <ringGeometry args={[ringRadius * 0.92, ringRadius * 1.06, 36]} />
        <meshBasicMaterial
          color={node.color}
          transparent
          opacity={isDimmed ? 0.15 : isHighlighted || isRoot ? 0.78 : 0.38}
        />
      </mesh>

      {/* Crisp HTML / CSS2D-equivalent interactive node card with vivid icon / thumbnail */}
      <Html
        center
        distanceFactor={19}
        zIndexRange={[isSelected || isHovered ? 120 : isRoot ? 95 : 35, 1]}
        style={{
          opacity,
          transition: "opacity 180ms ease, transform 180ms ease",
        }}
      >
        <button
          type="button"
          className={[
            "ng-node-card",
            `tier-${isRoot ? "root" : node.tier}`,
            isSelected ? "is-selected" : "",
            isHovered ? "is-hovered" : "",
            isConnected ? "is-connected" : "",
            isSearchMatch ? "is-search-match" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          style={{
            borderColor: isSelected || isSearchMatch ? "#fef08a" : node.color,
            boxShadow:
              isSelected || isSearchMatch
                ? `0 0 0 2px ${node.color}, 0 0 24px ${node.color}66, 0 10px 26px rgba(0,0,0,0.65)`
                : isRoot
                ? `0 0 26px ${node.color}55, 0 12px 30px rgba(0,0,0,0.72)`
                : isHovered
                ? `0 0 18px ${node.color}55, 0 10px 24px rgba(0,0,0,0.68)`
                : `0 6px 18px rgba(0,0,0,0.58)`,
          }}
          onMouseEnter={() => onHover(node.id)}
          onMouseLeave={() => onHover(null)}
          onClick={(e) => {
            e.stopPropagation();
            onClick(node);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onDoubleClick(node);
          }}
          aria-label={`${node.categoryLabel}: ${node.label}`}
        >
          <span
            className={`ng-node-icon ${node.imageUrl ? "has-thumb" : ""}`}
            style={{
              backgroundColor: node.imageUrl ? "#07140f" : `${node.color}32`,
              borderColor: node.color,
              color: node.color,
              boxShadow: `0 0 12px ${node.color}44`,
            }}
          >
            <NetworkNodeIcon
              category={node.category}
              size={isRoot ? 28 : node.tier === "primary" ? 24 : 22}
              color={node.color}
              imageUrl={node.imageUrl}
              label={node.label}
            />
          </span>

          <span className="ng-node-text">
            <span className="ng-node-label">{node.label}</span>
            <span className="ng-node-sub">
              {node.sublabel || node.categoryLabel}
            </span>
          </span>
        </button>
      </Html>
    </group>
  );
}

interface NetworkGraphCanvasProps {
  activeCase: CaseRecord;
  allCases: CaseRecord[];
  onFlipToFront: () => void;
  onSelectCase?: (caseItem: CaseRecord) => void;
}

export function NetworkGraphCanvas({
  activeCase,
  allCases,
  onFlipToFront,
  onSelectCase,
}: NetworkGraphCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const [size, setSize] = useState({ width: 1280, height: 720 });
  const [filter, setFilter] = useState<NetworkFilterKey>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<NetworkEdge | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<NetworkEdge | null>(null);
  const [legendOpen, setLegendOpen] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= 1180
  );
  const [headerOffsetPx, setHeaderOffsetPx] = useState(114);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cameraGoal, setCameraGoal] = useState<CameraGoal | null>(null);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = () => {
    const el = wrapRef.current;
    if (!document.fullscreenElement && el?.requestFullscreen) {
      void el.requestFullscreen().catch(() => setIsFullscreen(true));
    } else if (document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen().catch(() => setIsFullscreen(false));
    } else {
      setIsFullscreen((v) => !v);
    }
  };

  // Measure the fixed KAVALAN top header so the Network Graph starts cleanly below it
  useEffect(() => {
    const measureHeader = () => {
      const headerEl =
        document.querySelector<HTMLElement>(".hud-topbar") ??
        document.querySelector<HTMLElement>(".top-bar") ??
        document.querySelector<HTMLElement>("header");
      if (headerEl) {
        const rect = headerEl.getBoundingClientRect();
        setHeaderOffsetPx(Math.ceil(rect.bottom) + 6);
      }
    };
    measureHeader();
    window.addEventListener("resize", measureHeader);
    const ro = new ResizeObserver(measureHeader);
    const headerEl =
      document.querySelector<HTMLElement>(".hud-topbar") ??
      document.querySelector<HTMLElement>(".top-bar") ??
      document.querySelector<HTMLElement>("header");
    if (headerEl) ro.observe(headerEl);
    return () => {
      window.removeEventListener("resize", measureHeader);
      ro.disconnect();
    };
  }, []);

  // Track available container dimensions responsively
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 100 && rect.height > 100) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Build dynamic graph from the currently selected case
  const data = useMemo(
    () => buildBoardNetworkData(activeCase, allCases, size.width, size.height),
    [activeCase, allCases, size.width, size.height]
  );

  const visibleNodes = useMemo(() => {
    return data.nodes.filter((n) => {
      if (filter === "all") return true;
      if (n.group === "root" || n.filterKey === "core") return true;
      return n.filterKey === filter;
    });
  }, [data.nodes, filter]);

  const visibleNodeIds = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const visibleEdges = useMemo(() => {
    return data.edges.filter(
      (e) => visibleNodeIds.has(e.from) && visibleNodeIds.has(e.to)
    );
  }, [data.edges, visibleNodeIds]);

  // Recalculate real 3D node positions dynamically based on visible node count & screen aspect ratio
  const layoutPositions = useMemo(() => {
    const aspect = size.width / Math.max(1, size.height);
    return computeResponsiveNetworkLayout(
      visibleNodes,
      visibleEdges,
      data.rootId,
      aspect
    );
  }, [visibleNodes, visibleEdges, data.rootId, size.width, size.height]);

  // Compute ideal camera distance to fit every visible node cleanly inside viewport
  const computeFitDistance = useCallback(() => {
    const pts = Object.values(layoutPositions);
    if (pts.length === 0) return 30;
    let maxX = 10;
    let maxY = 6;
    for (const p of pts) {
      maxX = Math.max(maxX, Math.abs(p[0]) + 4.4);
      maxY = Math.max(maxY, Math.abs(p[1]) + 2.6);
    }
    const vFov = (46 * Math.PI) / 180;
    const aspect = size.width / Math.max(1, size.height);
    const distY = maxY / Math.tan(vFov / 2);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const distX = maxX / Math.tan(hFov / 2);
    return Math.max(18, Math.min(62, Math.max(distX, distY) * 1.15));
  }, [layoutPositions, size.width, size.height]);

  const fitAll = useCallback(
    (duration = 0.65) => {
      const dist = computeFitDistance();
      setCameraGoal((prev) => ({
        id: (prev?.id ?? 0) + 1,
        position: [0, 0, dist],
        target: [0, 0, 0],
        duration,
      }));
    },
    [computeFitDistance]
  );

  // Reset state and auto-fit whenever active case changes
  useEffect(() => {
    setFilter("all");
    setSearchQuery("");
    setSelectedNodeId(null);
    setHoveredNodeId(null);
    setHoveredEdge(null);
    setSelectedEdge(null);
  }, [activeCase.id]);

  // Fit graph smoothly when case, filter, or viewport dimensions change
  useEffect(() => {
    fitAll(0.55);
  }, [activeCase.id, filter, fitAll]);

  const focusOnNode = useCallback(
    (nodeId: string, zoomDist = 8.4) => {
      const pos = layoutPositions[nodeId];
      if (!pos) return;
      setCameraGoal((prev) => ({
        id: (prev?.id ?? 0) + 1,
        position: [pos[0], pos[1], pos[2] + zoomDist],
        target: [pos[0], pos[1], pos[2]],
        duration: 0.58,
      }));
    },
    [layoutPositions]
  );

  const query = searchQuery.trim().toLowerCase();
  const matchingSearchIds = useMemo(() => {
    if (!query) return new Set<string>();
    const set = new Set<string>();
    for (const n of visibleNodes) {
      const hay = `${n.label} ${n.sublabel ?? ""} ${n.categoryLabel} ${n.details
        .map((d) => d.value)
        .join(" ")}`.toLowerCase();
      if (hay.includes(query)) set.add(n.id);
    }
    return set;
  }, [visibleNodes, query]);

  // Auto-focus first search match smoothly
  useEffect(() => {
    if (!query || matchingSearchIds.size === 0) return;
    const firstId = Array.from(matchingSearchIds)[0];
    setSelectedNodeId(firstId);
    focusOnNode(firstId, 9.2);
  }, [query, matchingSearchIds, focusOnNode]);

  const activeFocusId = hoveredNodeId ?? selectedNodeId;
  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeFocusId) return set;
    for (const e of visibleEdges) {
      if (e.from === activeFocusId) set.add(e.to);
      if (e.to === activeFocusId) set.add(e.from);
    }
    return set;
  }, [visibleEdges, activeFocusId]);

  const selectedNode = useMemo(
    () => visibleNodes.find((n) => n.id === selectedNodeId) ?? null,
    [visibleNodes, selectedNodeId]
  );

  const hoveredNode = useMemo(
    () => visibleNodes.find((n) => n.id === hoveredNodeId) ?? null,
    [visibleNodes, hoveredNodeId]
  );

  const nodeMap = useMemo(
    () => new Map(data.nodes.map((n) => [n.id, n])),
    [data.nodes]
  );

  const activeEdgeTooltip = hoveredEdge ?? selectedEdge;

  const handleZoomStep = (factor: number) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const camPos = controls.object.position;
    const target = controls.target;
    const dir = camPos.clone().sub(target);
    const nextLen = THREE.MathUtils.clamp(dir.length() * factor, 4.5, 38);
    dir.normalize().multiplyScalar(nextLen);
    setCameraGoal((prev) => ({
      id: (prev?.id ?? 0) + 1,
      position: [target.x + dir.x, target.y + dir.y, target.z + dir.z],
      target: [target.x, target.y, target.z],
      duration: 0.3,
    }));
  };

  const connectedTargetCase =
    selectedNode?.caseId && selectedNode.caseId !== activeCase.id
      ? allCases.find((c) => c.id === selectedNode.caseId) ?? null
      : null;

  return (
    <div
      ref={wrapRef}
      className="ng-fullscreen-root"
      style={{ paddingTop: `${headerOffsetPx}px` }}
      role="region"
      aria-label={`Full-screen interactive network graph for ${activeCase.complaint_id}`}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Sleek top control bar inside the full-screen graph */}
      <div className="ng-topbar">
        <div className="ng-filters" role="tablist" aria-label="Network Graph Filters">
          {NETWORK_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`ng-filter-chip ${filter === opt.key ? "active" : ""}`}
              onClick={() => {
                setFilter(opt.key);
                setSelectedNodeId(null);
              }}
            >
              {opt.dot && (
                <span className="ng-dot" style={{ backgroundColor: opt.dot }} />
              )}
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        <div className="ng-search-wrap">
          <Search size={15} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search domain, IP, UPI, phone..."
            aria-label="Search network graph nodes"
          />
          {searchQuery && (
            <button
              type="button"
              className="ng-icon-clear"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="ng-topbar-stats">
          <span>
            <strong>{visibleNodes.length}</strong> nodes
          </span>
          <span className="ng-sep">·</span>
          <span>
            <strong>{visibleEdges.length}</strong> links
          </span>
        </div>

        <button
          type="button"
          className="ng-btn ng-btn-primary"
          onClick={onFlipToFront}
          title="Return to Evidence Board"
        >
          <RotateCw size={14} />
          <span>Evidence Board</span>
        </button>
      </div>

      {/* Full-viewport interactive Three.js Canvas */}
      <div className="ng-canvas-stage">
        <Canvas
          dpr={[1, 2]}
          camera={{ position: [0, 0, 28], fov: 46, near: 0.1, far: 160 }}
          onPointerMissed={() => {
            setSelectedNodeId(null);
            setSelectedEdge(null);
          }}
        >
          <color attach="background" args={["#07140f"]} />
          <ambientLight intensity={0.9} />
          <pointLight position={[0, 0, 9]} intensity={1.4} color="#a7f3d0" />

          <GraphBackdrop />

          <OrbitControls
            ref={controlsRef}
            makeDefault
            enableDamping
            dampingFactor={0.08}
            enablePan
            screenSpacePanning
            enableZoom
            enableRotate
            rotateSpeed={0.55}
            panSpeed={0.95}
            zoomSpeed={0.9}
            minDistance={5.5}
            maxDistance={68}
            maxPolarAngle={Math.PI * 0.72}
            minPolarAngle={Math.PI * 0.28}
            maxAzimuthAngle={Math.PI * 0.35}
            minAzimuthAngle={-Math.PI * 0.35}
          />

          <GraphCameraController controlsRef={controlsRef} goal={cameraGoal} />

          {/* Connecting Relationship Lines */}
          {visibleEdges.map((edge) => {
            const start = layoutPositions[edge.from];
            const end = layoutPositions[edge.to];
            if (!start || !end) return null;
            const isRelated =
              activeFocusId !== null &&
              (edge.from === activeFocusId || edge.to === activeFocusId);
            const isHovered = hoveredEdge?.id === edge.id;
            const isSel = selectedEdge?.id === edge.id;
            const isHighlighted = isRelated || isHovered || isSel;
            const isDimmed =
              (activeFocusId !== null && !isRelated) ||
              (selectedEdge !== null && !isSel && hoveredEdge === null);

            return (
              <GraphEdgeLine
                key={edge.id}
                edge={edge}
                start={start}
                end={end}
                isHighlighted={isHighlighted}
                isDimmed={isDimmed}
                showLabel={isHighlighted}
                onHover={setHoveredEdge}
                onSelect={(e) => {
                  setSelectedNodeId(null);
                  setSelectedEdge(e);
                }}
              />
            );
          })}

          {/* Semantic Interactive Nodes (render root last so it always sits on top) */}
          {[...visibleNodes]
            .sort((a, b) =>
              a.id === data.rootId ? 1 : b.id === data.rootId ? -1 : 0
            )
            .map((node) => {
            const pos = layoutPositions[node.id] ?? [0, 0, 0];
            const isRoot = node.id === data.rootId;
            const isSelected = node.id === selectedNodeId;
            const isHovered = node.id === hoveredNodeId;
            const isConnected = connectedIds.has(node.id);
            const isSearchMatch = query.length > 0 && matchingSearchIds.has(node.id);
            const isDimmedBySelection =
              activeFocusId !== null &&
              node.id !== activeFocusId &&
              !isConnected;
            const isDimmedBySearch = query.length > 0 && !isSearchMatch;

            return (
              <GraphNodeObject
                key={node.id}
                node={node}
                position={pos}
                isRoot={isRoot}
                isSelected={isSelected}
                isHovered={isHovered}
                isConnected={isConnected}
                isDimmed={isDimmedBySelection || isDimmedBySearch}
                isSearchMatch={isSearchMatch}
                onHover={setHoveredNodeId}
                onClick={(n) => {
                  setSelectedEdge(null);
                  setSelectedNodeId(n.id);
                  focusOnNode(n.id, 13.5);
                }}
                onDoubleClick={(n) => {
                  setSelectedEdge(null);
                  setSelectedNodeId(n.id);
                  focusOnNode(n.id, 8.8);
                }}
              />
            );
          })}
        </Canvas>
      </div>

      {/* Hover Node Tooltip (14-16px crisp text with full identifier) */}
      {hoveredNode && hoveredNode.id !== selectedNodeId && (
        <div className="ng-hover-tooltip" role="tooltip">
          <div className="ng-tt-head">
            <span
              className="ng-dot"
              style={{ backgroundColor: hoveredNode.color }}
            />
            <strong>{hoveredNode.categoryLabel}</strong>
          </div>
          <div className="ng-tt-id">{hoveredNode.label}</div>
          {hoveredNode.sublabel && (
            <div className="ng-tt-sub">{hoveredNode.sublabel}</div>
          )}
          {hoveredNode.sourceRef && (
            <div className="ng-tt-src">Source: {hoveredNode.sourceRef}</div>
          )}
        </div>
      )}

      {/* Relationship Hover / Selection Tooltip */}
      {activeEdgeTooltip && (
        <div className="ng-edge-tooltip">
          <div className="ng-et-head">
            <span
              className="ng-dot"
              style={{ backgroundColor: activeEdgeTooltip.color }}
            />
            <strong>{activeEdgeTooltip.relationType}</strong>
            <span className={`ng-sev sev-${activeEdgeTooltip.severity}`}>
              {activeEdgeTooltip.verificationStatus ?? activeEdgeTooltip.severity}
            </span>
            {selectedEdge && (
              <button
                type="button"
                className="ng-icon-clear"
                onClick={() => setSelectedEdge(null)}
                aria-label="Close relationship tooltip"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <div className="ng-et-route">
            <span>{nodeMap.get(activeEdgeTooltip.from)?.label ?? activeEdgeTooltip.from}</span>
            <span className="ng-et-arrow">→</span>
            <span>{nodeMap.get(activeEdgeTooltip.to)?.label ?? activeEdgeTooltip.to}</span>
          </div>
          {activeEdgeTooltip.evidence && (
            <div className="ng-et-ev">{activeEdgeTooltip.evidence}</div>
          )}
          {activeEdgeTooltip.sourceRef && (
            <div className="ng-tt-src">Evidence Source: {activeEdgeTooltip.sourceRef}</div>
          )}
        </div>
      )}

      {/* Empty Filter Notice */}
      {visibleNodes.length <= 1 && (
        <div className="ng-empty-banner">
          No <strong>{filter}</strong> indicators recorded for {activeCase.complaint_id}.{" "}
          <button type="button" onClick={() => setFilter("all")}>
            Show All Nodes
          </button>
        </div>
      )}

      {/* Readable Evidence Detail Panel on Node Selection */}
      {selectedNode && (
        <aside className="ng-detail-panel" aria-label="Selected node details">
          <div className="ng-dp-head">
            <div className="ng-dp-badge">
              <NetworkNodeIcon
                category={selectedNode.category}
                size={22}
                color={selectedNode.color}
                imageUrl={selectedNode.imageUrl}
                label={selectedNode.label}
              />
              <span>{selectedNode.categoryLabel}</span>
            </div>
            <button
              type="button"
              className="ng-icon-clear"
              onClick={() => {
                setSelectedNodeId(null);
                fitAll(0.55);
              }}
              aria-label="Close detail panel"
            >
              <X size={16} />
            </button>
          </div>

          <h3 className="ng-dp-title">{selectedNode.label}</h3>
          {selectedNode.sublabel && (
            <p className="ng-dp-sub">{selectedNode.sublabel}</p>
          )}

          <div className="ng-dp-list">
            {selectedNode.details.map((d) => (
              <div key={d.label} className="ng-dp-row">
                <span className="ng-dp-k">{d.label}</span>
                <span className={`ng-dp-v ${d.mono ? "mono" : ""}`}>
                  {d.value}
                </span>
              </div>
            ))}
          </div>

          <div className="ng-dp-actions">
            {connectedTargetCase && onSelectCase && (
              <button
                type="button"
                className="ng-btn ng-btn-primary"
                onClick={() => onSelectCase(connectedTargetCase)}
              >
                <ExternalLink size={14} />
                <span>Open Case {connectedTargetCase.complaint_id}</span>
              </button>
            )}
            <button
              type="button"
              className="ng-btn"
              onClick={onFlipToFront}
            >
              <SquareKanban size={14} />
              <span>Open on Investigation Board</span>
            </button>
            <button
              type="button"
              className="ng-btn"
              onClick={() => {
                setSelectedNodeId(null);
                fitAll(0.55);
              }}
            >
              <Maximize2 size={14} />
              <span>Return to Complete Graph</span>
            </button>
          </div>
        </aside>
      )}

      {/* Relationship Color & Style Legend (Bottom-Left) */}
      <div className={`ng-legend ${legendOpen ? "is-open" : "is-collapsed"}`}>
        <button
          type="button"
          className="ng-legend-toggle"
          onClick={() => setLegendOpen((v) => !v)}
        >
          <Layers size={14} />
          <span>Relationship Legend</span>
        </button>
        {legendOpen && (
          <div className="ng-legend-grid">
            {RELATION_LEGEND_ITEMS.map((item) => (
              <div key={item.key} className="ng-legend-item">
                <span
                  className={`ng-legend-line ${item.dashed ? "is-dashed" : ""}`}
                  style={{ borderColor: item.color }}
                />
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Camera & View Controls (Bottom-Right) */}
      <div className="ng-controls" role="toolbar" aria-label="Network Graph Camera Controls">
        <button
          type="button"
          className="ng-ctrl-btn"
          onClick={() => handleZoomStep(0.76)}
          title="Zoom In"
          aria-label="Zoom In"
        >
          <ZoomIn size={16} />
        </button>
        <button
          type="button"
          className="ng-ctrl-btn"
          onClick={() => handleZoomStep(1.32)}
          title="Zoom Out"
          aria-label="Zoom Out"
        >
          <ZoomOut size={16} />
        </button>
        {selectedNodeId && (
          <button
            type="button"
            className="ng-ctrl-btn"
            onClick={() => focusOnNode(selectedNodeId, 7.6)}
            title="Focus Selected Node"
            aria-label="Focus Selected Node"
          >
            <Crosshair size={16} />
          </button>
        )}
        <button
          type="button"
          className="ng-ctrl-btn ng-ctrl-labeled"
          onClick={() => fitAll(0.55)}
          title="Fit All Nodes"
        >
          <Maximize2 size={15} />
          <span>Fit All</span>
        </button>
        <button
          type="button"
          className="ng-ctrl-btn ng-ctrl-labeled"
          onClick={() => {
            setFilter("all");
            setSearchQuery("");
            setSelectedNodeId(null);
            setSelectedEdge(null);
            fitAll(0.55);
          }}
          title="Reset View"
        >
          <RotateCcw size={15} />
          <span>Reset View</span>
        </button>
        <button
          type="button"
          className="ng-ctrl-btn"
          onClick={toggleFullscreen}
          title={isFullscreen ? "Exit Full Screen" : "Full Screen Mode"}
          aria-label={isFullscreen ? "Exit Full Screen" : "Full Screen Mode"}
        >
          {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
        </button>
        <button
          type="button"
          className="ng-ctrl-btn"
          onClick={() => fitAll(0.45)}
          title="Re-center Layout"
          aria-label="Re-center Layout"
        >
          <RefreshCw size={15} />
        </button>
      </div>
    </div>
  );
}
