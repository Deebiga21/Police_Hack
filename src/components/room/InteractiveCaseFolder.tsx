import { categoryLabel, riskLabel } from "../../services/evidence";
import { useState } from "react";
import { CheckCircle2, ExternalLink, FolderOpen } from "lucide-react";
import type { CaseRecord } from "../../types/kavalan";

interface InteractiveCaseFolderProps {
  caseItem: CaseRecord;
  isSelected: boolean;
  style?: React.CSSProperties;
  variant?: "table" | "tray";
  onSelect: (caseItem: CaseRecord) => void;
}

export function InteractiveCaseFolder({
  caseItem,
  isSelected,
  style,
  variant = "table",
  onSelect,
}: InteractiveCaseFolderProps) {
  const [hovered, setHovered] = useState(false);
  const riskClass = caseItem.website_risk.risk_level.toLowerCase();
  const isConfirmed = caseItem.verification.status === "Confirmed";

  return (
    <button
      type="button"
      data-no-pan="true"
      className={`interactive-folder variant-${variant} ${
        isSelected ? "is-selected" : ""
      } ${hovered ? "is-hovered" : ""}`}
      style={style}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(caseItem);
      }}
      title={`${caseItem.complaint_id} — ${caseItem.domain}`}
    >
      {/* Folder top tab */}
      <div className="folder-tab-ear">
        <FolderOpen size={10} />
        <span>{caseItem.complaint_id}</span>
      </div>

      {/* Folder cover body */}
      <div className="folder-cover-body">
        <div className="folder-cover-head">
          <span className={`folder-risk-dot risk-${riskClass}`} />
          <span className="folder-status-text">
            {isConfirmed ? (
              <>
                <CheckCircle2 size={10} /> Confirmed
              </>
            ) : (
              caseItem.verification.status
            )}
          </span>
        </div>

        <div className="folder-domain">{caseItem.domain}</div>
        <div className="folder-category">{categoryLabel(caseItem)}</div>

        <div className="folder-footer-meta">
          <span>{caseItem.website_risk.red_flag_percentage}% risk</span>
          <span>{caseItem.intel_status}</span>
        </div>
      </div>

      {/* Hover summary tooltip */}
      {hovered && (
        <div className="folder-hover-tooltip" role="tooltip">
          <div className="fht-title">{caseItem.complaint_id}</div>
          <div className="fht-url">
            <ExternalLink size={10} />
            <span>{caseItem.raw_url}</span>
          </div>
          <div className="fht-meta">
            {riskLabel(caseItem)} ({caseItem.website_risk.red_flag_percentage}%) •{" "}
            {caseItem.verification.status}
          </div>
        </div>
      )}
    </button>
  );
}
