import type { EvidenceEdge, EvidenceNode } from "../../types/investigationRoom";

interface EvidenceConnectionLayerProps {
  nodes: EvidenceNode[];
  edges: EvidenceEdge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectEdge: (edge: EvidenceEdge) => void;
}

export function EvidenceConnectionLayer({
  nodes,
  edges,
  selectedNodeId,
  selectedEdgeId,
  onSelectEdge,
}: EvidenceConnectionLayerProps) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  return (
    <svg
      className="board-strings-svg"
      viewBox="0 0 1000 600"
      preserveAspectRatio="none"
      aria-label="Evidence correlation strings"
    >
      <defs>
        <filter id="string-shadow" x="-10%" y="-10%" width="120%" height="120%">
          <feDropShadow
            dx="0"
            dy="2"
            stdDeviation="1.6"
            floodColor="#000000"
            floodOpacity="0.6"
          />
        </filter>
      </defs>

      {edges.map((edge, idx) => {
        const fromNode = nodeMap.get(edge.from);
        const toNode = nodeMap.get(edge.to);
        if (!fromNode || !toNode) return null;

        // Convert normalized % to 1000x600 SVG space, targeting top-pin area
        const x1 = (fromNode.xPct / 100) * 1000;
        const y1 = (fromNode.yPct / 100) * 600 - 26;
        const x2 = (toNode.xPct / 100) * 1000;
        const y2 = (toNode.yPct / 100) * 600 - 26;

        // Slight natural string sag + arc offset to avoid crossing card centers
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2 + 26 + (idx % 2 === 0 ? 12 : -10);
        const d = `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;

        const isRelatedToNode =
          selectedNodeId !== null &&
          (edge.from === selectedNodeId || edge.to === selectedNodeId);
        const isSelected = edge.id === selectedEdgeId;
        const isDimmed =
          (selectedNodeId !== null && !isRelatedToNode) ||
          (selectedEdgeId !== null && !isSelected);

        return (
          <g
            key={edge.id}
            className={`string-group status-${edge.status} ${
              isSelected || isRelatedToNode ? "is-highlighted" : ""
            } ${isDimmed ? "is-dimmed" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelectEdge(edge);
            }}
          >
            {/* Invisible wider hit-target for easy clicking */}
            <path d={d} className="string-hit-path" />
            <path
              d={d}
              className="string-visible-path"
              filter="url(#string-shadow)"
              style={{ animationDelay: `${idx * 60}ms` }}
            />
          </g>
        );
      })}
    </svg>
  );
}
