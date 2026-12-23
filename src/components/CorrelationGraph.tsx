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
  "Registration Pattern": "#2dd4bf",
  Redirect: "#c084fc",
  "Shared UPI": "#38bdf8",
  "Page Reference": "#f472b6",
  "Historical Overlap": "#a78bfa",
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
  const width = 660;
  const height = 220;
  const cx = width / 2;
  const cy = height / 2;
  const radiusX = 244;
  const radiusY = 112;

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
          {/* 1. Connection lines */}
          {visible.map((rel, idx) => {
            const angle = (idx / visible.length) * Math.PI * 2 - Math.PI / 2;
            const nx = cx + Math.cos(angle) * radiusX;
            const ny = cy + Math.sin(angle) * radiusY;
            const color = RELATION_COLORS[rel.relation_type] ?? "#94a3b8";
            const isActive = selectedNode?.domain === rel.domain;
            const isWeak = rel.strength === "Weak";

            return (
              <line
                key={`line-${rel.domain}-${rel.relation_type}-${idx}`}
                x1={cx}
                y1={cy}
                x2={nx}
                y2={ny}
                stroke={color}
                strokeWidth={isActive ? 2.8 : isWeak ? 1.2 : 2.1}
                strokeDasharray={
                  isWeak || rel.relation_type === "Redirect" ? "5 3" : undefined
                }
                opacity={isWeak ? 0.55 : 0.9}
              />
            );
          })}

          {/* 2. Edge labels drawn in clear dark pills positioned outside root node */}
          {visible.map((rel, idx) => {
            const angle = (idx / visible.length) * Math.PI * 2 - Math.PI / 2;
            const nx = cx + Math.cos(angle) * radiusX;
            const ny = cy + Math.sin(angle) * radiusY;
            const lx = cx + (nx - cx) * 0.56;
            const ly = cy + (ny - cy) * 0.56;
            const color = RELATION_COLORS[rel.relation_type] ?? "#94a3b8";
            const label = rel.relation_type;
            const pillW = Math.max(66, label.length * 6.6 + 14);

            return (
              <g key={`lbl-${rel.domain}-${rel.relation_type}-${idx}`}>
                <rect
                  x={lx - pillW / 2}
                  y={ly - 9}
                  width={pillW}
                  height={18}
                  rx={9}
                  fill="#0b1220"
                  stroke={color}
                  strokeWidth={1}
                  opacity={0.95}
                />
                <text
                  x={lx}
                  y={ly + 3.5}
                  textAnchor="middle"
                  fill={color}
                  fontSize="9.5"
                  fontWeight="700"
                >
                  {label}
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
                key={`${rel.domain}-${rel.relation_type}-${idx}`}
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
          <span>
            {selectedNode.relation_type} (
            {selectedNode.strength ?? "Medium"})
          </span>
          {selectedNode.reason ? `: ${selectedNode.reason}` : ""}
        </div>
      )}

      {relatedDomains.length > 0 && (
        <ul className="correlation-reasons-list">
          {visible.map((rel, idx) => (
            <li key={`reason-${rel.domain}-${rel.relation_type}-${idx}`}>
              <span
                className={`link-strength-pill strength-${(
                  rel.strength ?? "Medium"
                ).toLowerCase()}`}
              >
                {rel.strength ?? "Medium"}
              </span>{" "}
              <strong>{rel.domain}</strong> ({rel.relation_type}):{" "}
              {rel.reason ||
                (rel.relation_type === "Shared IP"
                  ? "Shares resolved IP (check CDN/hosting context)"
                  : `Correlated via ${rel.relation_type}`)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
