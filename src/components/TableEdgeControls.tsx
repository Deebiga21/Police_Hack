import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FolderOpen,
  PanelLeftClose,
  PanelLeftOpen,
  Upload,
} from "lucide-react";
import type { CaseRecord, RiskLevel } from "../types/kavalan";

export type RiskFilter = "All" | RiskLevel;

interface TableEdgeControlsProps {
  cases: CaseRecord[];
  activeCaseId: string | null;
  activeFilter: RiskFilter;
  onFilterChange: (filter: RiskFilter) => void;
  onSelectCase: (caseItem: CaseRecord) => void;
  onIngestFile: (fileName: string, fileBytes?: number[]) => Promise<void>;
}

const FILTERS: Array<{ id: RiskFilter; label: string }> = [
  { id: "All", label: "All" },
  { id: "Critical", label: "Critical" },
  { id: "High", label: "High Risk" },
  { id: "Medium", label: "Medium" },
  { id: "Low", label: "Low" },
];

export function TableEdgeControls({
  cases,
  activeCaseId,
  activeFilter,
  onFilterChange,
  onSelectCase,
  onIngestFile,
}: TableEdgeControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(true);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIngesting(true);
    setIngestError(null);
    try {
      const lower = file.name.toLowerCase();
      if (!lower.endsWith(".csv") && !lower.endsWith(".xlsx")) {
        throw new Error("Only .csv and .xlsx NCRP exports are supported.");
      }
      if (file.size > 10 * 1024 * 1024) {
        throw new Error("File exceeds the 10 MB NCRP ingestion safety limit.");
      }
      const buf = await file.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buf));
      await onIngestFile(file.name, bytes);
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : "Failed to ingest NCRP file");
    } finally {
      setIngesting(false);
      e.target.value = "";
    }
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        className="left-dock-toggle"
        onClick={() => setIsOpen(true)}
        title="Open Case Ingestion & Queue"
        aria-label="Open Case Ingestion & Queue"
        aria-expanded={false}
      >
        <PanelLeftOpen size={15} />
        <span>Case Queue</span>
        <span className="left-dock-toggle-count">{cases.length}</span>
      </button>
    );
  }

  return (
    <aside className="left-glass-dock" aria-label="Case Ingestion and Queue">
      <div className="dock-header">
        <div className="dock-title">
          <FolderOpen size={14} />
          <span>CASE INGESTION & QUEUE</span>
        </div>
        <div className="dock-header-actions">
          <span className="dock-count">{cases.length} Cases</span>
          <button
            type="button"
            className="dock-close-btn"
            onClick={() => setIsOpen(false)}
            title="Close Case Queue"
            aria-label="Close Case Queue"
            aria-expanded={true}
          >
            <PanelLeftClose size={14} />
          </button>
        </div>
      </div>

      {ingestError && (
        <div
          className="dock-toast"
          role="alert"
          style={{ borderColor: "#ef4444", color: "#fecaca", background: "rgba(127, 29, 29, 0.45)", margin: "0 0 8px" }}
        >
          {ingestError}
        </div>
      )}

      {/* Scrollable Complaint Cards */}
      <div className="queue-list">
        {cases.map((c) => {
          const isSelected = c.id === activeCaseId;
          const isConfirmed = c.verification.status === "Confirmed";
          const isCritical = c.website_risk.risk_level === "Critical";
          const isMonitored = c.intel_status === "Under Monitoring";

          return (
            <button
              key={c.id}
              type="button"
              className={`queue-card ${isSelected ? "selected" : ""}`}
              onClick={() => onSelectCase(c)}
            >
              <div className="queue-card-top">
                <span className="queue-id">{c.complaint_id}</span>
                <div className="queue-badges">
                  {isMonitored && (
                    <span className="queue-alert-dot" title="Monitoring Alert" />
                  )}
                  {isCritical && (
                    <span className="q-badge q-critical">Critical</span>
                  )}
                  {isConfirmed && (
                    <span className="q-badge q-confirmed">
                      <CheckCircle2 size={10} />
                      Confirmed
                    </span>
                  )}
                  {isSelected && (
                    <span className="q-badge q-selected">Selected</span>
                  )}
                </div>
              </div>

              <div className="queue-domain">{c.domain}</div>
              <div className="queue-summary">{c.website_risk.fraud_type}</div>

              <div className="queue-footer">
                <span>
                  {new Date(c.capture.captured_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span>{c.website_risk.red_flag_percentage}% risk</span>
              </div>
            </button>
          );
        })}

        {cases.length === 0 && (
          <div className="queue-empty">
            <AlertCircle size={16} />
            <span>No cases match this risk filter.</span>
          </div>
        )}
      </div>

      {/* Bottom-left Filter Bar + Ingest Trigger */}
      <div className="dock-footer">
        <div className="filter-pill-row">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`filter-pill ${activeFilter === f.id ? "active" : ""}`}
              onClick={() => onFilterChange(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx,.xls"
          style={{ display: "none" }}
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="btn-ingest-full"
          disabled={ingesting}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={14} />
          {ingesting ? "Ingesting NCRP File..." : "Ingest NCRP CSV/XLSX"}
        </button>
      </div>
    </aside>
  );
}
