import { useEffect, useMemo, useRef, useState } from "react";
import { RotateCw, RefreshCw, ExternalLink } from "lucide-react";
import type { CaseRecord } from "../../types/kavalan";
import {
  buildBoardNetworkData,
  type NetworkNode,
  type NetworkNodeGroup,
} from "../../services/networkGraphBuilder";

interface BoardNetworkGraphProps {
  activeCase: CaseRecord;
  allCases: CaseRecord[];
  onFlipToFront: () => void;
  onSelectCase?: (caseItem: CaseRecord) => void;
}

type FilterKey = "all" | Exclude<NetworkNodeGroup, "root">;

const FILTER_OPTIONS: Array<{ key: FilterKey; label: string; dot?: string }> = [
  { key: "all", label: "All Links" },
  { key: "related", label: "Correlated Domains", dot: "#f87171" },
  { key: "infra", label: "Infrastructure", dot: "#60a5fa" },
  { key: "indicator", label: "UPI / Contacts", dot: "#fbbf24" },
  { key: "case", label: "Cross-Case", dot: "#c084fc" },
];

const SVG_W = 1120;
const SVG_H = 560;

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 2)}..` : text;
}

export function BoardNetworkGraph({
  activeCase,
  allCases,
  onFlipToFront,
  onSelectCase,
}: BoardNetworkGraphProps) {
  const graph = useMemo(
    () => buildBoardNetworkData(activeCase, allCases, SVG_W, SVG_H),
    [activeCase, allCases]
  );

  const [filter, setFilter] = useState<FilterKey>("all");
  const [selectedId, setSelectedId] = useState<string>(graph.rootId);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>(
    {}
  );

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const init: Record<string, { x: number; y: number }> = {};
    for (const n of graph.nodes) {
      init[n.id] = { x: n.x, y: n.y };
    }
    setPositions(init);
    setSelectedId(graph.rootId);
    setHoveredId(null);
  }, [graph]);

  const resetLayout = () => {
    const init: Record<string, { x: number; y: number }> = {};
    for (const n of graph.nodes) {
      init[n.id] = { x: n.x, y: n.y };
    }
    setPositions(init);
  };

  const visibleNodes = useMemo(
    () =>
      graph.nodes.filter(
        (n) => filter === "all" || n.group === "root" || n.group === filter
      ),
    [graph.nodes, filter]
  );

  const visibleNodeIds = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const visibleEdges = useMemo(
    () =>
      graph.edges.filter(
        (e) =>
          (filter === "all" || e.group === filter) &&
          visibleNodeIds.has(e.from) &&
          visibleNodeIds.has(e.to)
      ),
    [graph.edges, filter, visibleNodeIds]
  );

  const activeFocusId = hoveredId ?? selectedId;
  const selectedNode: NetworkNode | undefined =
    graph.nodes.find((n) => n.id === selectedId) ?? graph.nodes[0];

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dxPx = e.clientX - d.startClientX;
    const dyPx = e.clientY - d.startClientY;
    if (Math.hypot(dxPx, dyPx) > 3) d.moved = true;
    if (!d.moved) return;

    const nx = Math.max(84, Math.min(SVG_W - 84, d.startX + (dxPx / rect.width) * SVG_W));
    const ny = Math.max(42, Math.min(SVG_H - 42, d.startY + (dyPx / rect.height) * SVG_H));
    setPositions((prev) => ({ ...prev, [d.id]: { x: nx, y: ny } }));
  };

  const handleSvgPointerUp = () => {
    dragRef.current = null;
  };

  const connectedTargetCase =
    selectedNode?.group === "case" && selectedNode.caseId
      ? allCases.find((c) => c.id === selectedNode.caseId)
      : undefined;

  return (
    <div
      className="board-network-back"
      data-no-pan="true"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="bng-header">
        <div className="bng-title-group">
          <span className="bng-eyebrow">BOARD REVERSE · INFRASTRUCTURE INTELLIGENCE</span>
          <h4 className="bng-title">
            Network Graph — <span className="mono">{activeCase.domain}</span>
          </h4>
        </div>

        <div className="bng-filters" role="tablist" aria-label="Filter network graph">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`bng-filter-pill ${filter === opt.key ? "active" : ""}`}
              onClick={() => setFilter(opt.key)}
            >
              {opt.dot && (
                <span className="bng-pill-dot" style={{ backgroundColor: opt.dot }} />
              )}
              {opt.label}
            </button>
          ))}
        </div>

        <div className="bng-actions">
          <button
            type="button"
            className="bng-action-btn"
            onClick={resetLayout}
            title="Reset node layout"
          >
            <RefreshCw size={13} />
            <span>Reset</span>
          </button>
          <button
            type="button"
            className="bng-action-btn bng-flip-btn"
            onClick={onFlipToFront}
            title="Flip back to evidence board"
          >
            <RotateCw size={13} />
            <span>Evidence Side</span>
          </button>
        </div>
      </div>

      <div className="bng-canvas-wrap">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="bng-svg"
          role="img"
          aria-label={`Interactive network graph for ${activeCase.domain}`}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerLeave={handleSvgPointerUp}
        >
          <defs>
            <pattern
              id="bng-grid"
              width="36"
              height="36"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 36 0 L 0 0 0 36"
                fill="none"
                stroke="rgba(52, 211, 153, 0.08)"
                strokeWidth="1"
              />
            </pattern>
            <filter id="bng-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <rect x="0" y="0" width={SVG_W} height={SVG_H} fill="url(#bng-grid)" />

          {/* Subtle orbital rings around center */}
          <ellipse
            cx={SVG_W / 2}
            cy={SVG_H / 2 + 8}
            rx={240}
            ry={145}
            fill="none"
            stroke="rgba(148, 163, 184, 0.12)"
            strokeDasharray="4 6"
          />
          <ellipse
            cx={SVG_W / 2}
            cy={SVG_H / 2 + 8}
            rx={385}
            ry={210}
            fill="none"
            stroke="rgba(148, 163, 184, 0.09)"
            strokeDasharray="4 8"
          />

          {/* Edges */}
          {visibleEdges.map((edge) => {
            const p1 = positions[edge.from];
            const p2 = positions[edge.to];
            if (!p1 || !p2) return null;
            const isHighlighted =
              activeFocusId === edge.from || activeFocusId === edge.to;
            const isDimmed =
              hoveredId !== null &&
              hoveredId !== edge.from &&
              hoveredId !== edge.to;
            const mx = (p1.x + p2.x) / 2;
            const my = (p1.y + p2.y) / 2 - 8;

            return (
              <g
                key={edge.id}
                style={{ opacity: isDimmed ? 0.18 : 1, transition: "opacity 160ms" }}
              >
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={edge.color}
                  strokeWidth={isHighlighted ? 2.8 : 1.7}
                  strokeDasharray={edge.dashed ? "6 4" : undefined}
                  opacity={isHighlighted ? 0.98 : 0.7}
                />
                <rect
                  x={mx - 44}
                  y={my - 9}
                  width={88}
                  height={16}
                  rx={4}
                  fill="rgba(7, 13, 21, 0.9)"
                  stroke={edge.color}
                  strokeWidth={0.7}
                  opacity={isHighlighted ? 1 : 0.78}
                />
                <text
                  x={mx}
                  y={my + 2}
                  textAnchor="middle"
                  fill={edge.color}
                  fontSize="9.5"
                  fontWeight="600"
                >
                  {truncate(edge.label, 14)}
                </text>
              </g>
            );
          })}

          {/* Nodes */}
          {visibleNodes.map((node) => {
            const pos = positions[node.id] ?? { x: node.x, y: node.y };
            const isRoot = node.group === "root";
            const isSelected = selectedId === node.id;
            const isHovered = hoveredId === node.id;
            const w = isRoot ? 210 : 164;
            const h = isRoot ? 60 : 46;

            return (
              <g
                key={node.id}
                transform={`translate(${pos.x}, ${pos.y})`}
                style={{ cursor: "grab" }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragRef.current = {
                    id: node.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startX: pos.x,
                    startY: pos.y,
                    moved: false,
                  };
                  setSelectedId(node.id);
                }}
                onPointerEnter={() => setHoveredId(node.id)}
                onPointerLeave={() =>
                  setHoveredId((prev) => (prev === node.id ? null : prev))
                }
              >
                {(isRoot || isSelected || isHovered) && (
                  <rect
                    x={-w / 2 - 4}
                    y={-h / 2 - 4}
                    width={w + 8}
                    height={h + 8}
                    rx={isRoot ? 14 : 10}
                    fill="none"
                    stroke={node.color}
                    strokeWidth={isRoot ? 2 : 1.5}
                    opacity={0.45}
                    filter="url(#bng-glow)"
                  />
                )}
                <rect
                  x={-w / 2}
                  y={-h / 2}
                  width={w}
                  height={h}
                  rx={isRoot ? 10 : 8}
                  fill={isRoot ? "#0b221a" : isSelected ? "#132032" : "#0b1320"}
                  stroke={node.color}
                  strokeWidth={isRoot ? 2.6 : isSelected ? 2.2 : 1.5}
                />
                <circle cx={-w / 2 + 12} cy={-4} r={4} fill={node.color} />
                <text
                  x={-w / 2 + 22}
                  y={-1}
                  fill="#f8fafc"
                  fontSize={isRoot ? "12.5" : "10.8"}
                  fontFamily="monospace"
                  fontWeight={isRoot ? "700" : "600"}
                >
                  {truncate(node.label, isRoot ? 22 : 19)}
                </text>
                {node.sublabel && (
                  <text
                    x={-w / 2 + 22}
                    y={14}
                    fill="#94a3b8"
                    fontSize={isRoot ? "9.5" : "8.8"}
                    fontWeight="500"
                  >
                    {truncate(node.sublabel, isRoot ? 29 : 23)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {visibleNodes.length <= 1 && (
          <div className="bng-empty-overlay">
            No {filter} links recorded for this case. Try switching to{" "}
            <strong>All Links</strong>.
          </div>
        )}
      </div>

      {/* Compact Node Inspector Bar */}
      <div className="bng-inspector">
        <div className="bng-inspector-head">
          <span
            className="bng-inspector-dot"
            style={{ backgroundColor: selectedNode?.color ?? "#34d399" }}
          />
          <strong className="mono">{selectedNode?.label}</strong>
          <span className="bng-inspector-group">
            {selectedNode?.group.toUpperCase()}
          </span>
          {connectedTargetCase && onSelectCase && (
            <button
              type="button"
              className="bng-open-case-btn"
              onClick={() => onSelectCase(connectedTargetCase)}
            >
              <ExternalLink size={12} />
              <span>Open Case</span>
            </button>
          )}
        </div>

        <div className="bng-inspector-grid">
          {selectedNode?.details.slice(0, 4).map((d) => (
            <div key={d.label} className="bng-detail-item">
              <span className="bng-detail-k">{d.label}</span>
              <span className={`bng-detail-v ${d.mono ? "mono" : ""}`}>
                {d.value}
              </span>
            </div>
          ))}
        </div>

        <div className="bng-stats">
          <span>{visibleNodes.length} nodes</span>
          <span>·</span>
          <span>{visibleEdges.length} links</span>
          <span>·</span>
          <span>Drag nodes to rearrange</span>
        </div>
      </div>
    </div>
  );
}
