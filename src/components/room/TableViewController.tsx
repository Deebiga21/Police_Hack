import { categoryLabel, riskLabel } from "../../services/evidence";
import { ArrowRight, FolderOpen, Maximize2 } from "lucide-react";
import type { CaseRecord } from "../../types/kavalan";

interface TableViewControllerProps {
  activeCase: CaseRecord | null;
  overflowCases?: CaseRecord[];
  totalCases: number;
  isFolderFocused?: boolean;
  onFitAllFolders?: () => void;
  onSelectOverflowCase?: (caseItem: CaseRecord) => void;
  onOpenBoard: () => void;
}

export function TableViewController({
  activeCase,
  overflowCases = [],
  totalCases,
  isFolderFocused = false,
  onFitAllFolders,
  onSelectOverflowCase,
  onOpenBoard,
}: TableViewControllerProps) {
  if (!activeCase) return null;

  return (
    <>
      <div className="table-inspector-banner" data-no-pan="true">
        <div className="tib-left">
          <FolderOpen size={15} className="tib-icon" />
          <div>
            <div className="tib-title">
              Selected Folder: <strong>{activeCase.complaint_id}</strong> —{" "}
              {activeCase.domain}
            </div>
            <div className="tib-sub">
              {categoryLabel(activeCase)} •{" "}
              {riskLabel(activeCase)} (
              {activeCase.website_risk.red_flag_percentage}%) • {totalCases}{" "}
              total cases
            </div>
          </div>
        </div>

        <div className="tib-actions">
          {isFolderFocused && (
            <button
              type="button"
              className="tib-fit-btn"
              onClick={onFitAllFolders}
              title="Fit All Folders on Table"
            >
              <Maximize2 size={13} />
              <span>Fit All Folders</span>
            </button>
          )}
          <button
            type="button"
            className="tib-board-btn"
            onClick={onOpenBoard}
          >
            <span>Inspect on Green Board</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>

      {overflowCases.length > 0 && (
        <div
          className="table-overflow-tray table-tray-hud"
          data-no-pan="true"
          data-scrollable="true"
        >
          <div className="tray-label">
            Additional Case Folders ({overflowCases.length})
          </div>
          <div className="tray-scroll-row" data-scrollable="true">
            {overflowCases.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`tray-case-chip ${
                  c.id === activeCase.id ? "active" : ""
                }`}
                onClick={() => onSelectOverflowCase?.(c)}
              >
                <strong>{c.complaint_id}</strong>
                <span>{c.domain}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
