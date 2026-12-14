import { useRef, useState } from "react";
import { Upload, Filter, AlertCircle } from "lucide-react";
import type { RiskLevel } from "../types/kavalan";

export type RiskFilter = "All" | RiskLevel;

interface TableEdgeControlsProps {
  activeFilter: RiskFilter;
  onFilterChange: (filter: RiskFilter) => void;
  totalCount: number;
  monitoringCount: number;
  isMockBackend: boolean;
  onIngestFile: (filePath: string) => Promise<void>;
}

const FILTERS: RiskFilter[] = ["All", "Critical", "High", "Medium", "Low"];

export function TableEdgeControls({
  activeFilter,
  onFilterChange,
  totalCount,
  monitoringCount,
  isMockBackend,
  onIngestFile,
}: TableEdgeControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ingesting, setIngesting] = useState(false);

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
    <div className="table-edge-bar">
      <div className="table-edge-left">
        <div className="brand-badge">
          <span className="brand-dot" />
          <strong>KAVALAN</strong>
          <span className="brand-sub">TN Police Cyber Crime Wing</span>
        </div>
        <span className="ipc-pill">
          {isMockBackend ? "Mock IPC Mode" : "Tauri IPC Live"}
        </span>
      </div>

      <div className="table-edge-center">
        <span className="filter-label">
          <Filter size={13} />
          Risk:
        </span>
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className={`risk-filter-btn ${activeFilter === f ? "active" : ""}`}
            onClick={() => onFilterChange(f)}
          >
            {f}
          </button>
        ))}
      </div>

      <div className="table-edge-right">
        <span className="desk-stat">
          {totalCount} Folders
        </span>
        {monitoringCount > 0 && (
          <span className="desk-alert-stat">
            <AlertCircle size={13} />
            {monitoringCount} Monitored
          </span>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx,.xls"
          style={{ display: "none" }}
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="btn-ingest"
          disabled={ingesting}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={14} />
          {ingesting ? "Ingesting..." : "Ingest NCRP XLSX/CSV"}
        </button>
      </div>
    </div>
  );
}
