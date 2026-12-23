import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  Crosshair,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
  Server,
  ClipboardList,
} from "lucide-react";
import type { CaseRecord } from "../types/kavalan";
import type {
  EvidenceCardKind,
  EvidenceEdge,
  EvidenceNode,
  PinColor,
} from "../types/investigationRoom";
import { buildCaseBoardGraph } from "../services/boardGraphBuilder";
import { useScreenshot } from "../services/evidence";
import "./NotepadEvidenceBoard.css";

interface NotepadEvidenceBoardProps {
  activeCase: CaseRecord | null;
}

const BOARD_HEIGHT_PX = 760;
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 1.65;
const DEFAULT_ZOOM = 0.78;

/** Maps pin colors to muted forensic physical pushpin styles. */
function pinToneClass(pinColor: PinColor): string {
  switch (pinColor) {
    case "red":
      return "pin-red";
    case "amber":
      return "pin-gold";
    case "blue":
    case "green":
    default:
      return "pin-silver";
  }
}

/** Distinct paper tone variation so cards feel like real physical documents. */
function paperToneClass(kind: EvidenceCardKind): string {
  switch (kind) {
    case "complaint":
      return "paper-aged";
    case "risk":
      return "paper-manila";
    case "screenshot":
      return "paper-photo";
    case "notes":
      return "paper-cream";
    case "upi":
      return "paper-buff";
    case "related":
      return "paper-ledger";
    default:
      return "paper-offwhite";
  }
}

function kindIcon(kind: EvidenceCardKind) {
  switch (kind) {
    case "complaint":
      return <FileText size={12} />;
    case "screenshot":
      return <ExternalLink size={12} />;
    case "risk":
      return <ShieldAlert size={12} />;
    case "domain":
      return <Globe size={12} />;
    case "ip":
      return <Server size={12} />;
    case "tls":
      return <ShieldCheck size={12} />;
    case "upi":
      return <Wallet size={12} />;
    case "notes":
      return <ClipboardList size={12} />;
    case "related":
      return <Link2 size={12} />;
    default:
      return <FileText size={12} />;
  }
}

function edgeStrokeColor(status: EvidenceEdge["status"]): string {
  switch (status) {
    case "verified":
      return "#c8564b"; // muted investigation red
    case "potential":
      return "#d6a44e"; // muted amber/gold
    case "unverified":
    default:
      return "#ddd8cc"; // warm off-white twine
  }
}

export function NotepadEvidenceBoard({
  activeCase,
}: NotepadEvidenceBoardProps) {
  const screenshotUrl = useScreenshot(activeCase);
  const graph = useMemo(
    () => (activeCase ? buildCaseBoardGraph(activeCase, screenshotUrl) : null),
    [activeCase, screenshotUrl]
  );

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const boardWidthPx = useMemo(() => {
    const units = graph?.boardWidthUnits ?? 4.2;
    return Math.max(1560, Math.round(units * 320));
  }, [graph?.boardWidthUnits]);

  // Center & clear selection cleanly when switching cases.
  useEffect(() => {
    setPan({ x: 0, y: 0 });
    setZoom(DEFAULT_ZOOM);
    setHoveredNodeId(null);
    setSelectedNodeId(null);
  }, [activeCase?.id]);

  // Global mouse listeners for smooth drag-panning.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        drag.moved = true;
      }
      setPan({
        x: Math.max(-1400, Math.min(1400, drag.origX + dx)),
        y: Math.max(-420, Math.min(420, drag.origY + dy)),
      });
    };
    const onUp = () => {
      if (dragRef.current) {
        dragRef.current = null;
        setIsDragging(false);
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const handleViewportMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    // Only start dragging from the board surface or non-button chrome.
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest(".neb-detail-drawer") ||
      target.closest(".neb-controls") ||
      target.closest(".neb-paper-card")
    ) {
      return;
    }
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      setZoom((z) =>
        Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((z * factor).toFixed(2))))
      );
      return;
    }
    // Horizontal scrolling pans naturally left/right across the wide board.
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
      const delta = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
      setPan((prev) => ({
        ...prev,
        x: Math.max(-1400, Math.min(1400, prev.x - delta)),
      }));
    } else {
      // Gentle vertical pan when wheel-scrolling directly on the board.
      setPan((prev) => ({
        ...prev,
        y: Math.max(-420, Math.min(420, prev.y - e.deltaY * 0.5)),
      }));
    }
  };

  const handleZoomIn = useCallback(() => {
    setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.12).toFixed(2))));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.12).toFixed(2))));
  }, []);

  const handleCentre = useCallback(() => {
    setPan({ x: 0, y: 0 });
  }, []);

  const handleReset = useCallback(() => {
    setPan({ x: 0, y: 0 });
    setZoom(DEFAULT_ZOOM);
    setSelectedNodeId(null);
  }, []);

  const handleFitBoard = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const fitX = (vp.clientWidth - 48) / boardWidthPx;
    const fitY = (vp.clientHeight - 96) / BOARD_HEIGHT_PX;
    const nextZoom = Math.max(
      MIN_ZOOM,
      Math.min(1.15, Number(Math.min(fitX, fitY).toFixed(2)))
    );
    setZoom(nextZoom);
    setPan({ x: 0, y: 0 });
  }, [boardWidthPx]);

  const activeFocusId = hoveredNodeId ?? selectedNodeId;

  const nodeMap = useMemo(() => {
    const map = new Map<string, EvidenceNode>();
    graph?.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [graph]);

  const connectedNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeFocusId || !graph) return set;
    set.add(activeFocusId);
    graph.edges.forEach((edge) => {
      if (edge.from === activeFocusId) set.add(edge.to);
      if (edge.to === activeFocusId) set.add(edge.from);
    });
    return set;
  }, [activeFocusId, graph]);

  const selectedNode = selectedNodeId
    ? (nodeMap.get(selectedNodeId) ?? null)
    : null;

  const selectedEdges = useMemo(() => {
    if (!selectedNodeId || !graph) return [];
    return graph.edges.filter(
      (e) => e.from === selectedNodeId || e.to === selectedNodeId
    );
  }, [selectedNodeId, graph]);

  return (
    <div
      ref={viewportRef}
      className={`neb-viewport ${isDragging ? "is-dragging" : ""}`}
      onMouseDown={handleViewportMouseDown}
      onWheel={handleWheel}
      aria-label="Investigation Evidence Board Background"
    >
      {/* Fixed 3 Overhead Investigation Lamp Fixtures (Left, Center, Right) */}
      <div className="neb-lamp-rail" aria-hidden="true">
        <div className="neb-lamp-fixture neb-lamp-left">
          <div className="neb-lamp-cord" />
          <div className="neb-lamp-shade" />
          <div className="neb-lamp-bulb" />
          <div className="neb-lamp-beam" />
        </div>
        <div className="neb-lamp-fixture neb-lamp-center">
          <div className="neb-lamp-cord" />
          <div className="neb-lamp-shade" />
          <div className="neb-lamp-bulb" />
          <div className="neb-lamp-beam" />
        </div>
        <div className="neb-lamp-fixture neb-lamp-right">
          <div className="neb-lamp-cord" />
          <div className="neb-lamp-shade" />
          <div className="neb-lamp-bulb" />
          <div className="neb-lamp-beam" />
        </div>
      </div>

      {/* Even ambient warm-white + golden overhead pools illuminating left, center & right */}
      <div className="neb-room-wash" aria-hidden="true" />

      {/* Pannable & zoomable forensic board canvas (centered by default) */}
      <div className="neb-stage-anchor">
        <div
          className={`neb-board-canvas ${isDragging ? "is-dragging" : ""}`}
          style={{
            width: `${boardWidthPx}px`,
            height: `${BOARD_HEIGHT_PX}px`,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {/* Matte wooden outer frame & subtle forensic crosshair markings */}
          <div className="neb-board-felt" aria-hidden="true" />

          {/* Section header tabs along top of board */}
          {graph?.sections?.map((sec) => (
            <div
              key={sec.id}
              className="neb-section-label"
              style={{ left: `${sec.xPct}%` }}
            >
              {sec.label}
            </div>
          ))}

          {/* SVG connecting evidence threads pinned between cards */}
          {graph && (
            <svg
              className="neb-threads-svg"
              viewBox={`0 0 ${boardWidthPx} ${BOARD_HEIGHT_PX}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {graph.edges.map((edge) => {
                const fromNode = nodeMap.get(edge.from);
                const toNode = nodeMap.get(edge.to);
                if (!fromNode || !toNode) return null;

                const x1 = (fromNode.xPct / 100) * boardWidthPx;
                const y1 = (fromNode.yPct / 100) * BOARD_HEIGHT_PX - 68;
                const x2 = (toNode.xPct / 100) * boardWidthPx;
                const y2 = (toNode.yPct / 100) * BOARD_HEIGHT_PX - 68;

                // Natural catenary sag for physical investigation twine.
                const midX = (x1 + x2) / 2;
                const dist = Math.hypot(x2 - x1, y2 - y1);
                const sag = Math.min(48, Math.max(16, dist * 0.08));
                const midY = (y1 + y2) / 2 + sag;

                const isHighlighted =
                  activeFocusId !== null &&
                  (edge.from === activeFocusId || edge.to === activeFocusId);
                const isDimmed = activeFocusId !== null && !isHighlighted;

                return (
                  <g key={edge.id}>
                    <path
                      d={`M ${x1} ${y1} Q ${midX} ${midY} ${x2} ${y2}`}
                      fill="none"
                      stroke="rgba(0, 0, 0, 0.35)"
                      strokeWidth={isHighlighted ? 3.8 : 2.6}
                      transform="translate(0, 4)"
                      opacity={isDimmed ? 0.14 : 0.45}
                    />
                    <path
                      className={`neb-thread-path ${isHighlighted ? "is-highlighted" : ""} ${isDimmed ? "is-dimmed" : ""}`}
                      d={`M ${x1} ${y1} Q ${midX} ${midY} ${x2} ${y2}`}
                      fill="none"
                      stroke={edgeStrokeColor(edge.status)}
                      strokeWidth={isHighlighted ? 2.8 : 1.7}
                      strokeDasharray={
                        edge.status === "unverified"
                          ? "5 4"
                          : edge.status === "potential"
                            ? "8 3"
                            : undefined
                      }
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {/* Real Case Evidence Papers */}
          {graph ? (
            graph.nodes.map((node) => {
              const isSelected = selectedNodeId === node.id;
              const isHovered = hoveredNodeId === node.id;
              const isConnected =
                activeFocusId !== null && connectedNodeIds.has(node.id);
              const isDimmed = activeFocusId !== null && !isConnected;

              const leftPx = (node.xPct / 100) * boardWidthPx;
              const topPx = (node.yPct / 100) * BOARD_HEIGHT_PX;
              const previewFields = node.fields.slice(0, node.imageUrl ? 2 : 4);

              return (
                <button
                  key={node.id}
                  type="button"
                  className={`neb-paper-card ${paperToneClass(node.kind)} ${
                    isSelected ? "is-selected" : ""
                  } ${isHovered ? "is-hovered" : ""} ${
                    isDimmed ? "is-dimmed" : ""
                  }`}
                  style={{
                    left: `${leftPx}px`,
                    top: `${topPx}px`,
                    width: `${Math.max(206, Math.min(258, node.widthPx + 24))}px`,
                    transform: `translate(-50%, -50%) rotate(${
                      isSelected || isHovered ? 0 : node.rotationDeg
                    }deg)`,
                  }}
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedNodeId((cur) =>
                      cur === node.id ? null : node.id
                    );
                  }}
                  aria-label={`Inspect evidence: ${node.title}`}
                >
                  {/* Physical pushpin */}
                  <span
                    className={`neb-pushpin ${pinToneClass(node.pinColor)} ${
                      isSelected || isHovered ? "is-lit" : ""
                    }`}
                    aria-hidden="true"
                  />

                  <div className="neb-paper-head">
                    <span className="neb-paper-kind">
                      {kindIcon(node.kind)}
                      <span>{node.title}</span>
                    </span>
                    {node.badgeText && (
                      <span className="neb-paper-badge">{node.badgeText}</span>
                    )}
                  </div>

                  <div className="neb-paper-subtitle">{node.subtitle}</div>

                  {node.imageUrl && (
                    <div className="neb-paper-photo-wrap">
                      <img
                        src={node.imageUrl}
                        alt={node.subtitle}
                        className="neb-paper-photo"
                        draggable={false}
                      />
                    </div>
                  )}

                  <div className="neb-paper-fields">
                    {previewFields.map((f, idx) => (
                      <div key={idx} className="neb-paper-field">
                        <span className="neb-field-label">{f.label}:</span>
                        <span
                          className={`neb-field-value ${
                            f.mono ? "neb-mono" : ""
                          }`}
                        >
                          {f.value}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="neb-paper-foot">
                    <span>{node.sourceRef}</span>
                  </div>
                </button>
              );
            })
          ) : (
            <div className="neb-empty-board">
              <div className="neb-empty-paper">
                <span className="neb-pushpin pin-gold" aria-hidden="true" />
                <h3>No Active Case Selected</h3>
                <p>
                  Select an NCRP case from Case Queue or Investigation Room to
                  pin its evidence documents, captures, and relationship threads
                  onto this board.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Subtle board zoom / pan controls anchored away from the chat panel */}
      <div className="neb-controls" role="toolbar" aria-label="Evidence board controls">
        <button
          type="button"
          className="neb-ctrl-btn"
          onClick={handleZoomOut}
          title="Zoom out evidence board"
          aria-label="Zoom out evidence board"
        >
          <Minus size={13} />
        </button>
        <span className="neb-ctrl-zoom neb-mono">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          className="neb-ctrl-btn"
          onClick={handleZoomIn}
          title="Zoom in evidence board"
          aria-label="Zoom in evidence board"
        >
          <Plus size={13} />
        </button>
        <span className="neb-ctrl-sep" aria-hidden="true" />
        <button
          type="button"
          className="neb-ctrl-btn"
          onClick={handleCentre}
          title="Center evidence board"
          aria-label="Center evidence board"
        >
          <Crosshair size={13} />
        </button>
        <button
          type="button"
          className="neb-ctrl-btn"
          onClick={handleFitBoard}
          title="Fit full evidence board"
          aria-label="Fit full evidence board"
        >
          <Maximize2 size={13} />
        </button>
        <button
          type="button"
          className="neb-ctrl-btn"
          onClick={handleReset}
          title="Reset board view"
          aria-label="Reset board view"
        >
          <RotateCcw size={13} />
        </button>
      </div>

      {/* Click-to-inspect Evidence Detail Drawer */}
      {selectedNode && (
        <aside
          className="neb-detail-drawer"
          aria-label={`Evidence details for ${selectedNode.title}`}
        >
          <div className="neb-detail-head">
            <div>
              <div className="neb-detail-eyebrow">
                {kindIcon(selectedNode.kind)}
                <span>EVIDENCE DOSSIER</span>
              </div>
              <h3 className="neb-detail-title">{selectedNode.title}</h3>
              <div className="neb-detail-sub neb-mono">
                {selectedNode.subtitle}
              </div>
            </div>
            <button
              type="button"
              className="neb-detail-close"
              onClick={() => setSelectedNodeId(null)}
              aria-label="Close evidence details"
            >
              <X size={15} />
            </button>
          </div>

          <div className="neb-detail-body">
            {selectedNode.badgeText && (
              <div className="neb-detail-badge">{selectedNode.badgeText}</div>
            )}

            {selectedNode.imageUrl && (
              <div className="neb-detail-photo-wrap">
                <img
                  src={selectedNode.imageUrl}
                  alt={selectedNode.subtitle}
                  className="neb-detail-photo"
                />
              </div>
            )}

            <p className="neb-detail-summary">{selectedNode.summary}</p>

            <div className="neb-detail-section">
              <div className="neb-detail-sec-label">Recorded Attributes</div>
              <dl className="neb-detail-dl">
                {selectedNode.fields.map((f, idx) => (
                  <div key={idx} className="neb-detail-row">
                    <dt>{f.label}</dt>
                    <dd className={f.mono ? "neb-mono" : ""}>{f.value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {selectedEdges.length > 0 && (
              <div className="neb-detail-section">
                <div className="neb-detail-sec-label">
                  Connected Threads ({selectedEdges.length})
                </div>
                <ul className="neb-detail-links">
                  {selectedEdges.map((edge) => {
                    const otherId =
                      edge.from === selectedNode.id ? edge.to : edge.from;
                    const other = nodeMap.get(otherId);
                    if (!other) return null;
                    return (
                      <li key={edge.id}>
                        <button
                          type="button"
                          className="neb-detail-link-btn"
                          onClick={() => setSelectedNodeId(other.id)}
                        >
                          <span
                            className="neb-thread-dot"
                            style={{
                              backgroundColor: edgeStrokeColor(edge.status),
                            }}
                          />
                          <span className="neb-detail-link-main">
                            <strong>{other.title}</strong>
                            <span>{edge.label}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="neb-detail-source">
              Source: {selectedNode.sourceRef}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
