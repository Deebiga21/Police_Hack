import { useState } from "react";
import type { DomainRelationType, RelatedDomain } from "../types/kavalan";

interface CorrelationGraphProps {
  rootDomain: string;
  relatedDomains: RelatedDomain[];
}

const RELATION_COLORS: Record<DomainRelationType, string> = {
  "Shared IP": "#f87171",
  "Shared NS": "#fb923c",
  "Shared SSL": "#facc15",
  Redirect: "#c084fc",
  "Shared UPI": "#38bdf8",
  "Look-alike": "#4ade80",
};

export function CorrelationGraph({
  rootDomain,
  relatedDomains,
}: CorrelationGraphProps) {
  const [selectedNode, setSelectedNode] = useState<RelatedDomain | null>(null);

  const [page,setPage] = useState(0);
  const pages = Math.ceil(relatedDomains.length / 4);
  const current = Math.max(0, Math.min(page, pages - 1));
  const visible = relatedDomains.slice(current * 4, current * 4 + 4);
  const move = (delta:number) => { setPage(current + delta); setSelectedNode(null); };
  const width = 460;
  const height = 220;
  const cx = width / 2;
  const cy = height / 2;
  const radiusX = 160;
  const radiusY = 74;

  return (
    <div className="correlation-graph-wrap">
      <div className="correlation-legend">
        {(Object.keys(RELATION_COLORS) as DomainRelationType[]).map((rel) => (
          <span key={rel} className="legend-item">
            <span
              className="legend-dot"
              style={{ backgroundColor: RELATION_COLORS[rel] }}
            />
            {rel}
          </span>
        ))}
      </div>

      {relatedDomains.length === 0 ? (
        <div className="empty-graph-state">
          No correlated infrastructure domains detected for {rootDomain}.
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="correlation-svg"
          role="img"
          aria-label={`Infrastructure correlation graph for ${rootDomain}`}
        >
          {visible.map((rel, idx) => {
            const angle = (idx / visible.length) * Math.PI * 2 - Math.PI / 2;
            const nx = cx + Math.cos(angle) * radiusX;
            const ny = cy + Math.sin(angle) * radiusY;
            const color = RELATION_COLORS[rel.relation_type];
            const isActive = selectedNode?.domain === rel.domain && selectedNode.relation_type === rel.relation_type;

            return (
              <g key={`${rel.domain}-${rel.relation_type}`}>
                <line
                  x1={cx}
                  y1={cy}
                  x2={nx}
                  y2={ny}
                  stroke={color}
                  strokeWidth={isActive ? 2.6 : 1.6}
                  strokeDasharray={rel.relation_type === "Redirect" ? "5 3" : undefined}
                  opacity={0.85}
                />
                <text
                  x={(cx + nx) / 2}
                  y={(cy + ny) / 2 - 4}
                  textAnchor="middle"
                  fill={color}
                  fontSize="9.5"
                  fontWeight="600"
                >
                  {rel.relation_type}
                </text>
              </g>
            );
          })}

          {/* Root domain node */}
          <g>
            <rect
              x={cx - 76}
              y={cy - 18}
              width={152}
              height={36}
              rx={8}
              fill="#0f291e"
              stroke="#34d399"
              strokeWidth={2}
            />
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              fill="#ecfdf5"
              fontSize="11"
              fontFamily="monospace"
              fontWeight="700"
            >
              {rootDomain.length > 22
                ? `${rootDomain.slice(0, 20)}..`
                : rootDomain}
            </text>
          </g>

          {/* Related domain nodes */}
          {visible.map((rel, idx) => {
            const angle = (idx / visible.length) * Math.PI * 2 - Math.PI / 2;
            const nx = cx + Math.cos(angle) * radiusX;
            const ny = cy + Math.sin(angle) * radiusY;
            const color = RELATION_COLORS[rel.relation_type];
            const isActive = selectedNode?.domain === rel.domain && selectedNode.relation_type === rel.relation_type;

            return (
              <g
                key={rel.domain + rel.relation_type}
                tabIndex={0} role="button" aria-label={rel.domain + " " + rel.relation_type}
                onKeyDown={e => {if (e.key === "Enter" || e.key === " ") {e.preventDefault(); setSelectedNode(rel);}}}
                style={{ cursor: "pointer" }}
                onClick={() => setSelectedNode(rel)}
              >
                <rect
                  x={nx - 66}
                  y={ny - 15}
                  width={132}
                  height={30}
                  rx={6}
                  fill={isActive ? "#1e293b" : "#0f172a"}
                  stroke={color}
                  strokeWidth={isActive ? 2.4 : 1.4}
                />
                <text
                  x={nx}
                  y={ny + 4}
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  {rel.domain.length > 19
                    ? `${rel.domain.slice(0, 17)}..`
                    : rel.domain}
                </text>
              </g>
            );
          })}
        </svg>
      )}

      {pages > 1 && <div>
        <button disabled={current === 0} onClick={() => move(-1)}>Previous</button>
        {" "}{current+1} / {pages}{" "}
        <button disabled={current+1 === pages} onClick={() => move(1)}>Next</button>
      </div>}
      {selectedNode && (
        <div className="graph-selection-banner">
          Selected Link: <strong>{selectedNode.domain}</strong> —{" "}
          <span>{selectedNode.relation_type}</span>
        </div>
      )}
    </div>
  );
}
