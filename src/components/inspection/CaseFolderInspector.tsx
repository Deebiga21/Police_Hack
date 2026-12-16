import { FolderOpen, FileText, ShieldCheck, X } from "lucide-react";
import type { CaseRecord } from "../../types/kavalan";

export interface DeskInspectionTarget {
  id: string;
  label: string;
  sublabel: string;
  kind: "case_folder" | "document" | "report" | "envelope";
  xPct: number;
  yPct: number;
  caseItem?: CaseRecord;
  evidenceCount?: number;
  lines?: string[];
}

interface CaseFolderInspectorProps {
  target: DeskInspectionTarget;
  isActiveCase: boolean;
  onOpenCase: (caseItem: CaseRecord) => void;
  onClose: () => void;
}

export function CaseFolderInspector({
  target,
  isActiveCase,
  onOpenCase,
  onClose,
}: CaseFolderInspectorProps) {
  const c = target.caseItem;

  return (
    <aside
      className="evidence-inspect-panel desk-folder-panel"
      role="dialog"
      aria-label="Desk File Inspector"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="ev-panel-header">
        <div className="ev-panel-title-wrap">
          <span className="ev-panel-icon">
            {target.kind === "case_folder" ? (
              <FolderOpen size={15} />
            ) : (
              <FileText size={15} />
            )}
          </span>
          <div>
            <div className="ev-panel-kicker">
              {target.kind === "case_folder" ? "Desk Case File" : "Desk Document"}
            </div>
            <h3 className="ev-panel-title">{target.label}</h3>
          </div>
        </div>
        <button
          type="button"
          className="inspector-close"
          onClick={onClose}
          aria-label="Close Desk Inspector"
        >
          <X size={16} />
        </button>
      </div>

      <div className="ev-panel-subtitle mono">{target.sublabel}</div>

      {c ? (
        <>
          <div className="ev-section">
            <div className="ev-section-label">Case Dossier Summary</div>
            <div className="ev-kv-grid">
              <div>
                <span className="ev-k">Case ID</span>
                <span className="ev-v mono">{c.complaint_id}</span>
              </div>
              <div>
                <span className="ev-k">Fraud Type</span>
                <span className="ev-v">{c.website_risk.fraud_type}</span>
              </div>
              <div>
                <span className="ev-k">Risk Score</span>
                <span className="ev-v">
                  {c.website_risk.risk_level} ({c.website_risk.red_flag_percentage}%)
                </span>
              </div>
              <div>
                <span className="ev-k">Verification</span>
                <span className="ev-v">{c.verification.status}</span>
              </div>
              <div>
                <span className="ev-k">Evidence Items</span>
                <span className="ev-v">
                  {target.evidenceCount ??
                    1 +
                      c.domain_intel.resolved_ips.length +
                      c.payment_intel.upi_ids.length +
                      c.related_domains.length}
                </span>
              </div>
              <div>
                <span className="ev-k">Intel Status</span>
                <span className="ev-v">{c.intel_status}</span>
              </div>
            </div>
          </div>

          {c.narration_excerpt && (
            <div className="ev-section">
              <div className="ev-section-label">Complaint Summary</div>
              <div className="ev-doc-preview">
                <p>{c.narration_excerpt}</p>
              </div>
            </div>
          )}

          <div className="ev-folder-actions">
            <button
              type="button"
              className="ev-open-case-btn"
              onClick={() => onOpenCase(c)}
            >
              <ShieldCheck size={14} />
              {isActiveCase ? "Focus Case Board" : "Open Case on Board"}
            </button>
            <button type="button" className="ev-nav-btn" onClick={onClose}>
              Back to Room
            </button>
          </div>
        </>
      ) : (
        <div className="ev-section">
          <div className="ev-section-label">Document Contents</div>
          <ul className="ev-detail-list">
            {(target.lines ?? []).map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
