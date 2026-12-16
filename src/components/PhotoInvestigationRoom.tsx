import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import type { CaseRecord } from "../types/kavalan";
import {
  buildNormalizedBoardLayout,
  clearPhotoBoardArrangement,
  savePhotoBoardArrangement,
  type BoardStringEdge,
  type EvidenceCategory,
  type NormalizedBoardNode,
} from "../three/boardLayoutEngine";
import { EvidenceInspectionPanel } from "./inspection/EvidenceInspectionPanel";
import { EvidenceNavigation } from "./inspection/EvidenceNavigation";
import {
  CaseFolderInspector,
  type DeskInspectionTarget,
} from "./inspection/CaseFolderInspector";

interface PhotoInvestigationRoomProps {
  cases: CaseRecord[];
  activeCase: CaseRecord | null;
  onSelectCase: (caseItem: CaseRecord) => void;
  onSwitchTo3D?: () => void;
}

interface TableHotspot extends DeskInspectionTarget {
  rotDeg: number;
}

const BOARD_RECT = { left: 21.1, top: 19.8, width: 57.8, height: 44.4 };

const CATEGORIES: Array<EvidenceCategory | "All"> = [
  "All",
  "Complaint",
  "URL & Domain",
  "Network & IP",
  "Financial",
  "APK & File",
  "Person & Contact",
  "Analysis & Flags",
];

function computeStageTransform(
  stageX: number,
  stageY: number,
  zoom: number,
  shiftLeftPct = 0
): { x: number; y: number } {
  // With transform-origin: center center and transform: translate(x%, y%) scale(zoom)
  return {
    x: Number(((50 - stageX) * zoom + shiftLeftPct).toFixed(2)),
    y: Number(((50 - stageY) * zoom).toFixed(2)),
  };
}

export function PhotoInvestigationRoom({
  cases,
  activeCase,
  onSelectCase,
  onSwitchTo3D,
}: PhotoInvestigationRoomProps) {
  const boardRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [deepInspect, setDeepInspect] = useState(false);
  const [showConnections, setShowConnections] = useState(true);
  const [showRelatedOnly, setShowRelatedOnly] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<EvidenceCategory | "All">(
    "All"
  );
  const [arrangementRevision, setArrangementRevision] = useState(0);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const [positions, setPositions] = useState<Record<string, [number, number]>>(
    {}
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEdge, setSelectedEdge] = useState<BoardStringEdge | null>(null);
  const [liftingCaseId, setLiftingCaseId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragOffset = useRef<[number, number]>([0, 0]);
  const didDragRef = useRef(false);
  const [openTableDoc, setOpenTableDoc] = useState<TableHotspot | null>(null);

  const layout = useMemo(() => {
    if (!activeCase) return null;
    return buildNormalizedBoardLayout(activeCase, cases);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCase, cases, arrangementRevision]);

  useEffect(() => {
    if (!layout) return;
    const init: Record<string, [number, number]> = {};
    layout.nodes.forEach((n) => {
      init[n.id] = [n.xPct, n.yPct];
    });
    setPositions(init);
    setSelectedIds([]);
    setSelectedEdge(null);
    setHoveredId(null);
    setOpenTableDoc(null);
    setDeepInspect(false);
    setShowRelatedOnly(false);
  }, [layout]);

  const nodes = useMemo<NormalizedBoardNode[]>(() => {
    if (!layout) return [];
    return layout.nodes.map((n) => {
      const p = positions[n.id];
      return p ? { ...n, xPct: p[0], yPct: p[1] } : n;
    });
  }, [layout, positions]);

  const nodeMap = useMemo(
    () => new Map(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  const activeIds = useMemo(() => {
    const s = new Set<string>(selectedIds);
    if (hoveredId) s.add(hoveredId);
    return s;
  }, [selectedIds, hoveredId]);

  const connectedIds = useMemo(() => {
    const s = new Set<string>();
    if (!layout || activeIds.size === 0) return s;
    layout.edges.forEach((e) => {
      if (activeIds.has(e.sourceId)) s.add(e.targetId);
      if (activeIds.has(e.targetId)) s.add(e.sourceId);
    });
    return s;
  }, [layout, activeIds]);

  const primarySelectedNode = useMemo(() => {
    if (selectedIds.length === 0) return null;
    return nodeMap.get(selectedIds[selectedIds.length - 1]) ?? null;
  }, [selectedIds, nodeMap]);

  const focusOnBoardNode = useCallback(
    (node: NormalizedBoardNode, isDeep: boolean) => {
      const targetZoom = isDeep ? 2.55 : 2.05;
      const stageX = BOARD_RECT.left + (node.xPct / 100) * BOARD_RECT.width;
      const stageY = BOARD_RECT.top + (node.yPct / 100) * BOARD_RECT.height;
      // Offset slightly left so the inspection panel on the right doesn't cover the card
      const offset = computeStageTransform(stageX, stageY, targetZoom, -11);
      setZoom(targetZoom);
      setPanOffset(offset);
      setDeepInspect(isDeep);
    },
    []
  );

  const focusOnBoardOverview = useCallback(() => {
    const targetZoom = 1.48;
    const offset = computeStageTransform(50, 42, targetZoom, 0);
    setZoom(targetZoom);
    setPanOffset(offset);
  }, []);

  const focusOnTableOverview = useCallback(() => {
    setSelectedIds([]);
    setSelectedEdge(null);
    setOpenTableDoc(null);
    setDeepInspect(false);
    const targetZoom = 1.32;
    const offset = computeStageTransform(50, 81, targetZoom, 0);
    setZoom(targetZoom);
    setPanOffset(offset);
  }, []);

  const returnToRoom = useCallback(() => {
    setSelectedIds([]);
    setSelectedEdge(null);
    setOpenTableDoc(null);
    setDeepInspect(false);
    setShowRelatedOnly(false);
    setZoom(1);
    setPanOffset({ x: 0, y: 0 });
  }, []);

  // Table hotspots aligned to the wooden table in the photograph
  const tableHotspots = useMemo<TableHotspot[]>(() => {
    const spots: TableHotspot[] = [];
    const folderCoords = [
      { xPct: 27.5, yPct: 75.5, rotDeg: -2 },
      { xPct: 40.5, yPct: 73.5, rotDeg: 1 },
      { xPct: 55.5, yPct: 74.5, rotDeg: -1 },
      { xPct: 68.5, yPct: 74.0, rotDeg: 2 },
      { xPct: 47.0, yPct: 86.5, rotDeg: 1 },
    ];

    cases.slice(0, 5).forEach((c, idx) => {
      const coord = folderCoords[idx];
      spots.push({
        id: `table-case-${c.id}`,
        label: c.complaint_id,
        sublabel: `${c.domain} • ${c.website_risk.fraud_type} (${c.verification.status})`,
        kind: "case_folder",
        xPct: coord.xPct,
        yPct: coord.yPct,
        rotDeg: coord.rotDeg,
        caseItem: c,
        evidenceCount:
          2 +
          c.domain_intel.resolved_ips.length +
          c.payment_intel.upi_ids.length +
          c.related_domains.length +
          (c.transactions?.length ?? 0) +
          (c.apk_evidence ? 1 : 0),
      });
    });

    if (activeCase) {
      spots.push({
        id: `table-complaint-${activeCase.id}`,
        label: "NCRP COMPLAINT",
        sublabel: activeCase.complaint_id,
        kind: "document",
        xPct: 31.0,
        yPct: 87.0,
        rotDeg: -3,
        lines: [
          `Reported URL: ${activeCase.raw_url}`,
          `Final URL: ${activeCase.final_url}`,
          activeCase.narration_excerpt ??
            activeCase.capture.visible_text_excerpt ??
            "No narration excerpt recorded.",
        ],
      });

      spots.push({
        id: `table-report-${activeCase.id}`,
        label: activeCase.apk_evidence
          ? "APK FORENSICS"
          : activeCase.transactions?.length
          ? "TXN STATEMENT"
          : "URL INTEL REPORT",
        sublabel: activeCase.apk_evidence
          ? activeCase.apk_evidence.filename
          : activeCase.domain,
        kind: "report",
        xPct: 61.5,
        yPct: 86.5,
        rotDeg: 2,
        lines: activeCase.apk_evidence
          ? [
              `Package: ${activeCase.apk_evidence.package_name}`,
              `SHA-256: ${activeCase.apk_evidence.sha256}`,
              `URL: ${activeCase.apk_evidence.download_url}`,
              `Flags: ${activeCase.apk_evidence.permissions_flagged.join(", ")}`,
            ]
          : activeCase.transactions?.length
          ? [
              `Gateway: ${activeCase.payment_intel.gateway ?? "Direct VPA"}`,
              `UPIs: ${activeCase.payment_intel.upi_ids.join(", ")}`,
              ...activeCase.transactions.map(
                (t) => `UTR ${t.utr_ref}: ₹${t.amount_inr.toLocaleString("en-IN")}`
              ),
            ]
          : [
              `Registrar: ${activeCase.domain_intel.registrar ?? "Unknown"}`,
              `Age: ${activeCase.domain_intel.domain_age_days ?? "?"} days`,
              `IPs: ${activeCase.domain_intel.resolved_ips.join(", ") || "None"}`,
              `SSL: ${activeCase.domain_intel.ssl_issuer ?? "None"}`,
            ],
      });

      spots.push({
        id: `table-envelope-${activeCase.id}`,
        label: "EVIDENCE SEAL",
        sublabel: activeCase.capture.screenshot_sha256
          ? `SHA ${activeCase.capture.screenshot_sha256.slice(0, 8)}…`
          : activeCase.capture.status,
        kind: "envelope",
        xPct: 72.5,
        yPct: 86.5,
        rotDeg: -3,
        lines: [
          `Capture Status: ${activeCase.capture.status}`,
          `HTTP Status: ${activeCase.capture.http_status ?? "N/A"}`,
          `SHA-256: ${activeCase.capture.screenshot_sha256 ?? "None"}`,
          `Captured: ${activeCase.capture.captured_at}`,
        ],
      });
    }

    return spots;
  }, [cases, activeCase]);

  const handleCardPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    node: NormalizedBoardNode
  ) => {
    e.stopPropagation();
    const boardEl = boardRef.current;
    if (!boardEl) return;
    const rect = boardEl.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    dragOffset.current = [node.xPct - px, node.yPct - py];
    didDragRef.current = false;
    setDraggingId(node.id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleBoardPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingId) return;
    const boardEl = boardRef.current;
    if (!boardEl) return;
    const rect = boardEl.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const nextX = Math.max(7, Math.min(93, px + dragOffset.current[0]));
    const nextY = Math.max(10, Math.min(90, py + dragOffset.current[1]));
    didDragRef.current = true;
    setPositions((prev) => ({
      ...prev,
      [draggingId]: [Number(nextX.toFixed(2)), Number(nextY.toFixed(2))],
    }));
  };

  const handleBoardPointerUp = () => {
    if (draggingId) setDraggingId(null);
  };

  const handleCardClick = (
    e: ReactMouseEvent<HTMLDivElement>,
    node: NormalizedBoardNode
  ) => {
    e.stopPropagation();
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    setOpenTableDoc(null);
    if (e.shiftKey) {
      setSelectedIds((prev) =>
        prev.includes(node.id)
          ? prev.filter((id) => id !== node.id)
          : [...prev, node.id]
      );
    } else {
      setSelectedIds([node.id]);
    }
    focusOnBoardNode(node, false);
  };

  const handleCardDoubleClick = (
    e: ReactMouseEvent<HTMLDivElement>,
    node: NormalizedBoardNode
  ) => {
    e.stopPropagation();
    setOpenTableDoc(null);
    setSelectedIds([node.id]);
    focusOnBoardNode(node, true);
  };

  const handleNavigateToNode = useCallback(
    (targetNode: NormalizedBoardNode) => {
      setSelectedIds([targetNode.id]);
      focusOnBoardNode(targetNode, deepInspect);
    },
    [deepInspect, focusOnBoardNode]
  );

  const currentNodeIndex = useMemo(() => {
    if (!primarySelectedNode) return 0;
    const idx = nodes.findIndex((n) => n.id === primarySelectedNode.id);
    return idx >= 0 ? idx : 0;
  }, [nodes, primarySelectedNode]);

  const handlePrevEvidence = useCallback(() => {
    if (nodes.length === 0) return;
    const prevIdx = (currentNodeIndex - 1 + nodes.length) % nodes.length;
    handleNavigateToNode(nodes[prevIdx]);
  }, [nodes, currentNodeIndex, handleNavigateToNode]);

  const handleNextEvidence = useCallback(() => {
    if (nodes.length === 0) return;
    const nextIdx = (currentNodeIndex + 1) % nodes.length;
    handleNavigateToNode(nodes[nextIdx]);
  }, [nodes, currentNodeIndex, handleNavigateToNode]);

  const handleZoomIn = () => {
    setZoom((z) => Math.min(2.6, Number((z + 0.3).toFixed(2))));
    if (zoom === 1) {
      setPanOffset({ x: 0, y: 12 });
    }
  };

  const handleZoomOut = () => {
    setZoom((z) => {
      const next = Math.max(1, Number((z - 0.3).toFixed(2)));
      if (next === 1) setPanOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const handleSaveArrangement = () => {
    if (!activeCase) return;
    savePhotoBoardArrangement(activeCase.id, positions);
    setSaveFeedback("Board arrangement saved");
    window.setTimeout(() => setSaveFeedback(null), 2000);
  };

  const handleResetArrangement = () => {
    if (!activeCase) return;
    clearPhotoBoardArrangement(activeCase.id);
    setArrangementRevision((r) => r + 1);
    setSaveFeedback("Restored adaptive layout");
    window.setTimeout(() => setSaveFeedback(null), 2000);
  };

  const isFocused = Boolean(primarySelectedNode || openTableDoc || zoom > 1.05);

  return (
    <div className="photo-room-viewport" onClick={returnToRoom}>
      {/* 16:9 Stage maintaining exact photograph proportions */}
      <div
        className="photo-room-stage"
        style={{
          transform: `translate(${panOffset.x}%, ${panOffset.y}%) scale(${zoom})`,
        }}
      >
        {/* LAYER 1: Permanent Reference Photograph */}
        <img
          src="/assets/investigation-room.jpg"
          alt="Kavalan Investigation Room"
          className="photo-room-bg"
          draggable={false}
        />

        {/* Subtle cinematic focus dimming over surrounding room when inspecting */}
        {isFocused && <div className="photo-focus-vignette" />}

        {/* LAYER 2: Dynamic Green Pinboard Overlay (aligned inside wooden frame) */}
        <div
          ref={boardRef}
          className="photo-pinboard-overlay"
          onPointerMove={handleBoardPointerMove}
          onPointerUp={handleBoardPointerUp}
          onPointerLeave={handleBoardPointerUp}
        >
          {/* SVG Dynamic Red / Amber / Dotted Connection Strings */}
          {showConnections && layout && (
            <svg
              className="photo-strings-svg"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              {layout.edges.map((edge) => {
                const fromNode = nodeMap.get(edge.sourceId);
                const toNode = nodeMap.get(edge.targetId);
                if (!fromNode || !toNode) return null;

                const passesFilter =
                  categoryFilter === "All" ||
                  fromNode.category === categoryFilter ||
                  toNode.category === categoryFilter;
                if (!passesFilter) return null;

                const x1 = fromNode.xPct;
                const y1 = fromNode.yPct - fromNode.hPct * 0.42;
                const x2 = toNode.xPct;
                const y2 = toNode.yPct - toNode.hPct * 0.42;
                const dist = Math.hypot(x2 - x1, y2 - y1);
                // Curve gently outward away from board center to avoid crossing card text
                const midX = (x1 + x2) / 2;
                const midY = (y1 + y2) / 2;
                const outX = midX >= 50 ? 3.5 : -3.5;
                const mx = midX + (Math.abs(y2 - y1) > 25 ? outX : 0);
                const my = midY + Math.min(7, dist * 0.14);

                const isEdgeSelected = selectedEdge?.id === edge.id;
                const isHighlighted =
                  isEdgeSelected ||
                  (activeIds.size > 0 &&
                    (activeIds.has(edge.sourceId) ||
                      activeIds.has(edge.targetId)));
                const isDimmed =
                  (activeIds.size > 0 && !isHighlighted) ||
                  (showRelatedOnly && !isHighlighted);

                const stroke =
                  edge.confidence === "verified"
                    ? isHighlighted
                      ? "#f87171"
                      : "#dc2626"
                    : edge.confidence === "potential"
                    ? isHighlighted
                      ? "#fbbf24"
                      : "#d97706"
                    : "#94a3b8";

                const dash =
                  edge.confidence === "potential"
                    ? "1.8 1.2"
                    : edge.confidence === "ai_suggestion"
                    ? "0.6 1.1"
                    : undefined;

                const d = `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;

                return (
                  <g
                    key={edge.id}
                    style={{ pointerEvents: "stroke", cursor: "pointer" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedEdge(edge);
                      setSelectedIds([edge.sourceId, edge.targetId]);
                      setOpenTableDoc(null);
                    }}
                  >
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={2.4}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={
                        isHighlighted ? 0.7 : 0.35 + edge.strength * 0.12
                      }
                      strokeDasharray={dash}
                      strokeLinecap="round"
                      opacity={isDimmed ? 0.14 : 0.95}
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {/* Dynamic Physical Paper Evidence Cards */}
          {nodes.map((node) => {
            const matchesFilter =
              categoryFilter === "All" || node.category === categoryFilter;
            const isSelected = selectedIds.includes(node.id);
            const isConnected = connectedIds.has(node.id);
            const isDimmed =
              !matchesFilter ||
              (activeIds.size > 0 && !isSelected && !isConnected) ||
              (showRelatedOnly &&
                activeIds.size > 0 &&
                !isSelected &&
                !isConnected);

            return (
              <div
                key={node.id}
                className={`photo-evidence-card style-${node.visualStyle} ${
                  isSelected ? "selected" : ""
                } ${isConnected ? "connected" : ""} ${isDimmed ? "dimmed" : ""}`}
                style={{
                  left: `${node.xPct}%`,
                  top: `${node.yPct}%`,
                  width: `${node.wPct}%`,
                  minHeight: `${node.hPct}%`,
                  transform: `translate(-50%, -50%) rotate(${node.rotZ}rad)`,
                  zIndex: isSelected ? 24 : isConnected ? 14 : 5,
                }}
                title={node.tooltip}
                onPointerDown={(e) => handleCardPointerDown(e, node)}
                onClick={(e) => handleCardClick(e, node)}
                onDoubleClick={(e) => handleCardDoubleClick(e, node)}
                onMouseEnter={() => setHoveredId(node.id)}
                onMouseLeave={() =>
                  setHoveredId((prev) => (prev === node.id ? null : prev))
                }
              >
                <span
                  className="photo-card-pin"
                  style={{ backgroundColor: node.pinColor }}
                />
                {node.visualStyle === "polaroid_url" && node.imageUrl && (
                  <img
                    src={node.imageUrl}
                    alt={node.title}
                    className="photo-card-img"
                    draggable={false}
                  />
                )}
                <div className="photo-card-title">{node.title}</div>
                <div className="photo-card-sub">{node.subtitle}</div>
                {node.detailLines[0] && (
                  <div className="photo-card-meta">{node.detailLines[0]}</div>
                )}
              </div>
            );
          })}
        </div>

        {/* LAYER 3 (Table): Interactive Case Folders & Documents over the Wooden Desk */}
        <div className="photo-table-overlay">
          {tableHotspots.map((spot) => {
            const isActiveCaseFolder =
              spot.kind === "case_folder" &&
              spot.caseItem?.id === activeCase?.id;
            const isLifting =
              spot.kind === "case_folder" &&
              spot.caseItem?.id === liftingCaseId;
            const isFocusedSpot = openTableDoc?.id === spot.id;
            return (
              <button
                key={spot.id}
                type="button"
                className={`photo-table-spot kind-${spot.kind} ${
                  isActiveCaseFolder ? "active-case" : ""
                } ${isLifting ? "selected-lifting" : ""} ${
                  isFocusedSpot ? "focused-spot" : ""
                }`}
                style={{
                  left: `${spot.xPct}%`,
                  top: `${spot.yPct}%`,
                  transform: `translate(-50%, -50%) rotate(${spot.rotDeg}deg)`,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (spot.kind === "case_folder" && spot.caseItem) {
                    const targetCase = spot.caseItem;
                    setSelectedIds([]);
                    setSelectedEdge(null);
                    setOpenTableDoc(null);
                    setLiftingCaseId(targetCase.id);
                    onSelectCase(targetCase);
                    window.setTimeout(() => {
                      setLiftingCaseId(null);
                    }, 220);
                  } else {
                    setSelectedIds([]);
                    setSelectedEdge(null);
                    setOpenTableDoc(spot);
                  }
                }}
              >
                <span className="table-spot-title">{spot.label}</span>
                <span className="table-spot-sub">{spot.sublabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* LAYER 3 (Controls HUD): Zoom (no rotate), Filter, Strings, Save/Reset */}
      <div
        className="board-controls-hud"
        onClick={(e) => e.stopPropagation()}
      >
        {layout && (
          <span className="board-template-badge" title="Adaptive Board Template">
            {layout.template.replace("_", " ")}
          </span>
        )}

        <button
          type="button"
          className="board-ctrl-btn"
          title="Return to Wooden Table Folders"
          onClick={focusOnTableOverview}
        >
          Table Folders
        </button>

        <button
          type="button"
          className="board-ctrl-btn"
          title="Zoom Into Board"
          aria-label="Zoom In"
          onClick={handleZoomIn}
        >
          <ZoomIn size={13} style={{ display: "inline", verticalAlign: "-2px" }} />
        </button>
        <button
          type="button"
          className="board-ctrl-btn"
          title="Zoom Out"
          aria-label="Zoom Out"
          onClick={handleZoomOut}
        >
          <ZoomOut size={13} style={{ display: "inline", verticalAlign: "-2px" }} />
        </button>
        {zoom > 1 && (
          <button
            type="button"
            className="board-ctrl-btn"
            title="Back to Full Room"
            onClick={returnToRoom}
          >
            <RotateCcw
              size={12}
              style={{ display: "inline", verticalAlign: "-2px", marginRight: 3 }}
            />
            {Math.round(zoom * 100)}%
          </button>
        )}

        <button
          type="button"
          className={`board-ctrl-btn ${showConnections ? "active" : ""}`}
          onClick={() => setShowConnections((v) => !v)}
        >
          {showConnections ? "Strings: On" : "Strings: Off"}
        </button>

        <select
          className="board-ctrl-select"
          aria-label="Filter evidence category"
          value={categoryFilter}
          onChange={(e) =>
            setCategoryFilter(e.target.value as EvidenceCategory | "All")
          }
        >
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat === "All" ? "All Evidence" : cat}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="board-ctrl-btn"
          title="Fit all evidence cards inside the visible board"
          onClick={() => {
            setSelectedIds([]);
            setSelectedEdge(null);
            setOpenTableDoc(null);
            focusOnBoardOverview();
          }}
        >
          Fit All Evidence
        </button>

        <button
          type="button"
          className="board-ctrl-btn"
          onClick={handleSaveArrangement}
        >
          Save Layout
        </button>
        <button
          type="button"
          className="board-ctrl-btn"
          title="Recalculate adaptive full-board layout"
          onClick={() => {
            handleResetArrangement();
            focusOnBoardOverview();
          }}
        >
          Auto Arrange
        </button>

        {onSwitchTo3D && (
          <button
            type="button"
            className="board-ctrl-btn"
            title="Switch to 3D Three.js View"
            onClick={onSwitchTo3D}
          >
            3D Scene
          </button>
        )}

        {saveFeedback && (
          <span className="board-save-toast">{saveFeedback}</span>
        )}
      </div>

      {/* Cinematic Evidence Navigation & Inspection Panel */}
      {primarySelectedNode && activeCase && layout && (
        <>
          <EvidenceNavigation
            currentIndex={currentNodeIndex}
            totalCount={nodes.length}
            showRelatedOnly={showRelatedOnly}
            hasOriginal={Boolean(primarySelectedNode.imageUrl)}
            onBackToRoom={returnToRoom}
            onClose={returnToRoom}
            onPrev={handlePrevEvidence}
            onNext={handleNextEvidence}
            onToggleRelated={() => setShowRelatedOnly((v) => !v)}
          />
          <EvidenceInspectionPanel
            node={primarySelectedNode}
            caseItem={activeCase}
            edges={layout.edges}
            nodeMap={nodeMap}
            deepInspect={deepInspect}
            onNavigateToNode={handleNavigateToNode}
            onToggleDeepInspect={() =>
              focusOnBoardNode(primarySelectedNode, !deepInspect)
            }
          />
        </>
      )}

      {/* Desk Folder / Document Inspector */}
      {openTableDoc && (
        <CaseFolderInspector
          target={openTableDoc}
          isActiveCase={openTableDoc.caseItem?.id === activeCase?.id}
          onOpenCase={(c) => {
            onSelectCase(c);
            focusOnBoardOverview();
          }}
          onClose={returnToRoom}
        />
      )}

      {/* Clicked Red String Connection Reason Card */}
      {selectedEdge && (
        <div
          className="board-inspector-card"
          role="region"
          aria-label="Connection Details"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="inspector-head">
            <strong>
              Connection: {selectedEdge.relationType} (
              {selectedEdge.confidence.replace("_", " ")})
            </strong>
            <button
              type="button"
              className="inspector-close"
              onClick={() => {
                setSelectedEdge(null);
                setSelectedIds([]);
              }}
            >
              ×
            </button>
          </div>
          <div className="inspector-sub">
            {nodeMap.get(selectedEdge.sourceId)?.title ?? selectedEdge.sourceId}{" "}
            →{" "}
            {nodeMap.get(selectedEdge.targetId)?.title ?? selectedEdge.targetId}
          </div>
          <div className="inspector-provenance" style={{ marginTop: 6 }}>
            Evidence: {selectedEdge.evidenceRef}
          </div>
        </div>
      )}
    </div>
  );
}
