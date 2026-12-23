import { categoryLabel, captureLabel, hasCapture } from "../services/evidence";
import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FolderOpen,
  Globe,
  PanelLeftClose,
  PanelLeftOpen,
  Upload,
} from "lucide-react";
import type { CaseRecord, RiskLevel } from "../types/kavalan";

export type RiskFilter = "All" | "Partial" | RiskLevel;

interface TableEdgeControlsProps {
  cases: CaseRecord[];
  total: number;
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
  query: string;
  onQuery: (value: string) => void;
  activeCaseId: string | null;
  activeFilter: RiskFilter;
  onFilterChange: (filter: RiskFilter) => void;
  onSelectCase: (caseItem: CaseRecord) => void;
  onIngestFile: (fileName: string, fileBytes?: number[]) => Promise<void>;
  onAnalyzeUrl: (url: string) => Promise<void>;
}

const FILTERS: Array<{ id: RiskFilter; label: string }> = [
  { id: "All", label: "All" },
  { id: "Critical", label: "Critical" },
  { id: "High", label: "High Risk" },
  { id: "Medium", label: "Medium" },
  { id: "Low", label: "Low" },
  { id: "Partial", label: "Partial" },
];

export function TableEdgeControls({
  cases, total, page, pageCount, onPage, query, onQuery,
  activeCaseId,
  activeFilter,
  onFilterChange,
  onSelectCase,
  onIngestFile,
  onAnalyzeUrl,
}: TableEdgeControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ingesting, setIngesting] = useState(false);
  const [liveUrl, setLiveUrl] = useState("");
  const [scanningUrl, setScanningUrl] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(true);

  const handleScanLiveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = liveUrl.trim();
    if (!trimmed) return;
    setScanningUrl(true);
    setIngestError(null);
    try {
      await onAnalyzeUrl(trimmed);
      setLiveUrl("");
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanningUrl(false);
    }
  };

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
      setIngestError(err instanceof Error ? err.message : typeof err === "string" ? err : "Failed to ingest NCRP file");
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
        <span className="left-dock-toggle-count">{total}</span>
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
          <span className="dock-count">{total} Cases</span>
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

      <form
        onSubmit={(e) => void handleScanLiveUrl(e)}
        style={{ display: "flex", gap: 6, margin: "0 0 8px", alignItems: "center" }}
      >
        <input
          type="text"
          value={liveUrl}
          onChange={(e) => setLiveUrl(e.target.value)}
          placeholder="Scan live URL (https://...)"
          aria-label="Scan live suspect URL"
          disabled={scanningUrl}
          style={{
            flex: 1,
            minWidth: 0,
            padding: "6px 8px",
            borderRadius: 6,
            border: "1px solid rgba(148,163,184,0.28)",
            background: "rgba(15,23,42,0.7)",
            color: "#e2e8f0",
            fontSize: 12,
          }}
        />
        <button
          type="submit"
          className="btn-hitl-save"
          disabled={scanningUrl || !liveUrl.trim()}
          style={{ padding: "6px 9px", fontSize: 11, whiteSpace: "nowrap" }}
          title="Run passive capture + ML URL classifier + local assessment"
        >
          <Globe size={12} />
          {scanningUrl ? "Scanning..." : "Scan"}
        </button>
      </form>

      {ingestError && (
        <div
          className="dock-toast"
          role="alert"
          style={{ borderColor: "#ef4444", color: "#fecaca", background: "rgba(127, 29, 29, 0.45)", margin: "0 0 8px" }}
        >
          {ingestError}
        </div>
      )}

      <input className="case-search" type="search" placeholder="Search complaints, URLs, IPs or UPI"
        aria-label="Search cases and indicators" value={query} onChange={e => onQuery(e.target.value)} />
      {pageCount > 1 && <nav aria-label="Case pages" className="case-pages">
        <button type="button" disabled={!page} onClick={() => onPage(page - 1)}>Previous</button>
        <span aria-live="polite">{page + 1} / {pageCount}</span>
        <button type="button" disabled={page + 1 >= pageCount} onClick={() => onPage(page + 1)}>Next</button>
      </nav>}
      {/* Scrollable Complaint Cards */}
      <div className="queue-list" key={page + activeFilter + query}>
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
              <div className="queue-summary">{categoryLabel(c)}</div>

              <div className="queue-footer">
                <span>
                  {hasCapture(c) && c.capture.captured_at
                    ? new Date(c.capture.captured_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : captureLabel(c)}
                </span>
                <span>{c.website_risk.red_flag_percentage}% risk</span>
              </div>
            </button>
          );
        })}

        {cases.length === 0 && (
          <div className="queue-empty">
            <AlertCircle size={16} />
            <span>No cases to show. Check filters or import a complaint file.</span>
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
          accept=".csv,.xlsx"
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
