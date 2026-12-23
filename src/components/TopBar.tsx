import { riskLabel } from "../services/evidence";
import {
  Activity,
  Clock,
  Cpu,
  Download,
  LayoutGrid,
  Network,
  Shield,
  SquareKanban,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { CaseRecord } from "../types/kavalan";
import type { OllamaModelsStatus } from "../services/kavalanApi";
import type { OfficerProfile } from "../services/kavalanApi";
import { getOllamaBadgeText } from "./LocalModelsModal";

export type HudPanelTab =
  | "table"
  | "board"
  | "network"
  | "timeline"
  | "monitor"
  | "export";

interface TopBarProps {
  activeCase: CaseRecord | null;
  activeTab: HudPanelTab;
  isMockBackend: boolean;
  offlineMode: boolean;
  onToggleOfflineMode: () => void;
  ollamaStatus: OllamaModelsStatus | null;
  ollamaChecking: boolean;
  onOpenModels: () => void;
  officers: OfficerProfile[];
  activeOfficer: OfficerProfile | null;
  onSwitchOfficer: (officerId: string) => void;
  onSelectTab: (tab: HudPanelTab) => void;
}

const TABS: Array<{ id: HudPanelTab; label: string; icon: typeof Shield }> = [
  { id: "table", label: "Table Desk View", icon: LayoutGrid },
  { id: "board", label: "Board View", icon: SquareKanban },
  { id: "network", label: "Network Graph", icon: Network },
  { id: "timeline", label: "Timeline", icon: Clock },
  { id: "monitor", label: "Monitoring", icon: Activity },
  { id: "export", label: "Expected Output", icon: Download },
];

export function TopBar({
  activeCase,
  activeTab,
  isMockBackend,
  offlineMode,
  onToggleOfflineMode,
  ollamaStatus,
  ollamaChecking,
  onOpenModels,
  officers,
  activeOfficer,
  onSwitchOfficer,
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
              className={`risk-pill risk-${riskLabel(activeCase).toLowerCase()}`}
            >
              {riskLabel(activeCase)} •{" "}
              {activeCase.website_risk.red_flag_percentage}%
            </span>
          </div>
        )}

        <span className="ipc-pill">
          {isMockBackend ? "Mock IPC" : "Live IPC"}
        </span>
        <button
          type="button"
          className={`network-mode-pill ${offlineMode ? "is-offline" : "is-online"}`}
          onClick={onToggleOfflineMode}
          aria-pressed={offlineMode}
          title={
            offlineMode
              ? "Offline Air-Gapped Mode: outbound DNS, WHOIS, TLS, Playwright, and model downloads are BLOCKED."
              : "Online Mode: passive capture and intel lookups enabled. Click to switch to Offline Air-Gapped Mode."
          }
        >
          {offlineMode ? <WifiOff size={12} /> : <Wifi size={12} />}
          {offlineMode ? "Offline (Air-Gapped)" : "Online"}
        </button>
        <button
          type="button"
          className="view-pill-btn"
          onClick={onOpenModels}
          title="Manage Local Ollama AI Models"
        >
          <Cpu size={13} />
          AI: {aiBadge.text}
        </button>

        {officers.length > 0 && (
          <select
            className="officer-role-select"
            aria-label="Active Officer Role"
            value={activeOfficer?.id ?? officers[0].id}
            onChange={(e) => onSwitchOfficer(e.target.value)}
            title="Switch active officer role (Supervisor required to edit weights/thresholds)"
          >
            {officers.map((o) => (
              <option key={o.id} value={o.id}>
                {o.role}: {o.name}
              </option>
            ))}
          </select>
        )}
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
