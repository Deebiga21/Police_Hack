import {
  Clock,
  Cpu,
  Download,
  LayoutGrid,
  Network,
  Shield,
  SquareKanban,
} from "lucide-react";
import type { CaseRecord } from "../types/kavalan";
import type { OllamaModelsStatus } from "../services/kavalanApi";
import { getOllamaBadgeText } from "./LocalModelsModal";

export type HudPanelTab =
  | "table"
  | "board"
  | "network"
  | "timeline"
  | "export";

interface TopBarProps {
  activeCase: CaseRecord | null;
  activeTab: HudPanelTab;
  isMockBackend: boolean;
  ollamaStatus: OllamaModelsStatus | null;
  ollamaChecking: boolean;
  onOpenModels: () => void;
  onSelectTab: (tab: HudPanelTab) => void;
}

const TABS: Array<{ id: HudPanelTab; label: string; icon: typeof Shield }> = [
  { id: "table", label: "Table Desk View", icon: LayoutGrid },
  { id: "board", label: "Board View", icon: SquareKanban },
  { id: "network", label: "Network Graph", icon: Network },
  { id: "timeline", label: "Timeline", icon: Clock },
  { id: "export", label: "Export Reports", icon: Download },
];

export function TopBar({
  activeCase,
  activeTab,
  isMockBackend,
  ollamaStatus,
  ollamaChecking,
  onOpenModels,
  onSelectTab,
}: TopBarProps) {
  const aiBadge = getOllamaBadgeText(ollamaStatus, ollamaChecking);
  return (
    <header className="top-glass-bar">
      <div className="top-bar-left">
        <div className="top-brand">
          <Shield size={16} className="top-brand-icon" />
          <span className="top-brand-title">KAVALAN</span>
          <span className="top-brand-sub">
            — Tamil Nadu Police Cyber Patrolling
          </span>
        </div>

        {activeCase && (
          <div className="top-active-pills">
            <span className="active-case-pill">
              Active Case: <strong>{activeCase.complaint_id}</strong> (
              {activeCase.domain})
            </span>
            <span
              className={`risk-pill risk-${activeCase.website_risk.risk_level.toLowerCase()}`}
            >
              {activeCase.website_risk.risk_level} •{" "}
              {activeCase.website_risk.red_flag_percentage}%
            </span>
          </div>
        )}

        <span className="ipc-pill">
          {isMockBackend ? "Offline Mock IPC" : "Tauri Live IPC"}
        </span>
        <button
          type="button"
          className="view-pill-btn"
          onClick={onOpenModels}
          title="Manage Local Ollama AI Models"
        >
          <Cpu size={13} />
          AI: {aiBadge.text}
        </button>
      </div>

      <nav className="top-bar-nav" aria-label="Workspace Views">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={`view-pill-btn ${activeTab === id ? "active" : ""}`}
            onClick={() => onSelectTab(id)}
          >
            <Icon size={13} />
            {label}
          </button>
        ))}
      </nav>
    </header>
  );
}
