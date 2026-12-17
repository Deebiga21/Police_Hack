import type { EvidenceNode } from "../../types/investigationRoom";

interface DynamicEvidenceCardProps {
  node: EvidenceNode;
  isSelected: boolean;
  isConnected: boolean;
  isDimmed: boolean;
  onSelect: (node: EvidenceNode) => void;
}

export function DynamicEvidenceCard({
  node,
  isSelected,
  isConnected,
  isDimmed,
  onSelect,
}: DynamicEvidenceCardProps) {
  return (
    <button
      type="button"
      data-no-pan="true"
      className={`evidence-paper-card kind-${node.kind} ${
        isSelected ? "is-selected" : ""
      } ${isConnected ? "is-connected" : ""} ${isDimmed ? "is-dimmed" : ""}`}
      style={{
        left: `${node.xPct}%`,
        top: `${node.yPct}%`,
        width: `${node.widthPx}px`,
        transform: `translate(-50%, -50%) rotate(${node.rotationDeg}deg)`,
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(node);
      }}
    >
      {/* Colored pushpin at top-center */}
      <span className={`paper-pin pin-${node.pinColor}`} aria-hidden="true" />

      <div className="paper-header">
        <span className="paper-title">{node.title}</span>
        {node.badgeText && (
          <span className="paper-badge">{node.badgeText}</span>
        )}
      </div>

      <div className="paper-subtitle">{node.subtitle}</div>

      {node.imageUrl && (
        <div className="paper-image-frame">
          <img
            src={node.imageUrl}
            alt={node.title}
            className="paper-image"
            draggable={false}
          />
        </div>
      )}

      <div className="paper-summary">{node.summary}</div>

      {/* Show top 2 key fields on the card for immediate readability */}
      <div className="paper-mini-fields">
        {node.fields.slice(0, 2).map((f) => (
          <div key={f.label} className="paper-mini-row">
            <span className="pmr-k">{f.label}:</span>
            <span className={`pmr-v ${f.mono ? "mono" : ""}`}>{f.value}</span>
          </div>
        ))}
      </div>
    </button>
  );
}
