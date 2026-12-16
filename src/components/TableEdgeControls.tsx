import { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, FolderOpen, Plus, Upload } from "lucide-react";
import type { CaseRecord, RiskLevel } from "../types/kavalan";

export type RiskFilter = "All" | RiskLevel;

interface TableEdgeControlsProps {
  cases: CaseRecord[];
  activeCaseId: string | null;
  activeFilter: RiskFilter;
  onFilterChange: (filter: RiskFilter) => void;
  onSelectCase: (caseItem: CaseRecord) => void;
  onIngestFile: (filePath: string) => Promise<void>;
  onAddCaseUrl?: (url: string, complaintId?: string) => Promise<void>;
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
  onAddCaseUrl,
}: TableEdgeControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ingesting, setIngesting] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUrl, setNewUrl] = useState("");
  const [newComplaintId, setNewComplaintId] = useState("");

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIngesting(true);
    try {
      await onIngestFile(file.name);
    } finally {
      setIngesting(false);
      e.target.value = "";
    }
  };

  return (
    <aside className="left-glass-dock" aria-label="Case Ingestion and Queue">
      <div className="dock-header">
        <div className="dock-title">
          <FolderOpen size={14} />
          <span>CASE INGESTION & QUEUE</span>
        </div>
        <span className="dock-count">{cases.length} Cases</span>
      </div>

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

        {showAddForm && onAddCaseUrl && (
          <form
            style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 6 }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newUrl.trim()) return;
              setIngesting(true);
              try {
                await onAddCaseUrl(newUrl.trim(), newComplaintId.trim() || undefined);
                setNewUrl("");
                setNewComplaintId("");
                setShowAddForm(false);
              } finally {
                setIngesting(false);
              }
            }}
          >
            <input
              type="text"
              placeholder="Suspect URL (e.g. https://fake-bank.test)"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              style={{
                padding: "6px 8px",
                borderRadius: 6,
                border: "1px solid rgba(148,163,184,0.35)",
                background: "rgba(15,23,42,0.9)",
                color: "#e2e8f0",
                fontSize: 11,
              }}
            />
            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="text"
                placeholder="NCRP ID (optional)"
                value={newComplaintId}
                onChange={(e) => setNewComplaintId(e.target.value)}
                style={{
                  flex: 1,
                  padding: "6px 8px",
                  borderRadius: 6,
                  border: "1px solid rgba(148,163,184,0.35)",
                  background: "rgba(15,23,42,0.9)",
                  color: "#e2e8f0",
                  fontSize: 11,
                }}
              />
              <button
                type="submit"
                className="btn-ingest-full"
                style={{ width: "auto", padding: "6px 12px" }}
                disabled={ingesting || !newUrl.trim()}
              >
                Add
              </button>
            </div>
          </form>
        )}

        <div style={{ display: "flex", gap: 6 }}>
          {onAddCaseUrl && (
            <button
              type="button"
              className="btn-ingest-full"
              style={{
                flex: 0.75,
                background: "rgba(30, 41, 59, 0.85)",
                border: "1px solid rgba(148, 163, 184, 0.35)",
              }}
              onClick={() => setShowAddForm((v) => !v)}
              disabled={ingesting}
            >
              <Plus size={14} />
              Add Case
            </button>
          )}
          <button
            type="button"
            className="btn-ingest-full"
            style={{ flex: 1 }}
            disabled={ingesting}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} />
            {ingesting ? "Ingesting..." : "Ingest CSV/XLSX"}
          </button>
        </div>
      </div>
    </aside>
  );
}
