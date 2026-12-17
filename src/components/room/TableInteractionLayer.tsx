import type { CaseRecord } from "../../types/kavalan";
import type { RoomViewpoint } from "../../types/investigationRoom";
import { InteractiveCaseFolder } from "./InteractiveCaseFolder";

interface TableInteractionLayerProps {
  viewpoint: RoomViewpoint;
  cases: CaseRecord[];
  activeCaseId: string | null;
  onEnterTableView: () => void;
  onSelectCase: (caseItem: CaseRecord) => void;
}

/**
 * Normalized coordinates over the wooden table's visible folder stacks
 * in investigation-room.jpg (table region: left 4%, top 65%, width 92%, height 32%).
 */
const TABLE_FOLDER_SLOTS: Array<{ left: string; top: string; rotate: string }> = [
  { left: "10%", top: "38%", rotate: "-2deg" },
  { left: "26%", top: "18%", rotate: "1.5deg" },
  { left: "43%", top: "40%", rotate: "-1deg" },
  { left: "63%", top: "14%", rotate: "2deg" },
  { left: "78%", top: "42%", rotate: "-2.5deg" },
  { left: "89%", top: "24%", rotate: "1.8deg" },
];

export function TableInteractionLayer({
  viewpoint,
  cases,
  activeCaseId,
  onEnterTableView,
  onSelectCase,
}: TableInteractionLayerProps) {
  const isRoomView = viewpoint === "room";
  const isTableView = viewpoint === "table";

  const onTableCases = cases.slice(0, TABLE_FOLDER_SLOTS.length);
  const overflowCases = cases.slice(TABLE_FOLDER_SLOTS.length);

  return (
    <div
      className={`table-interaction-layer ${isRoomView ? "is-hotspot" : ""} ${
        isTableView ? "is-active" : ""
      }`}
      onClick={() => {
        if (isRoomView) {
          onEnterTableView();
        }
      }}
      role={isRoomView ? "button" : undefined}
      tabIndex={isRoomView ? 0 : undefined}
      aria-label={
        isRoomView
          ? "Wooden Investigation Table — Click to inspect case folders"
          : "Investigation Table Case Folders"
      }
      onKeyDown={(e) => {
        if (isRoomView && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onEnterTableView();
        }
      }}
    >
      {isRoomView && (
        <div className="region-hotspot-badge table-hotspot-badge">
          <span>Wooden Investigation Table</span>
          <small>{cases.length} Case Folders • Click to Zoom</small>
        </div>
      )}

      {isTableView && (
        <>
          <div className="table-folders-canvas">
            {onTableCases.map((c, idx) => {
              const slot = TABLE_FOLDER_SLOTS[idx];
              return (
                <InteractiveCaseFolder
                  key={c.id}
                  caseItem={c}
                  isSelected={c.id === activeCaseId}
                  style={{
                    position: "absolute",
                    left: slot.left,
                    top: slot.top,
                    transform: `translate(-50%, -50%) rotate(${slot.rotate})`,
                  }}
                  onSelect={onSelectCase}
                />
              );
            })}
          </div>

          {overflowCases.length > 0 && (
            <div
              className="table-overflow-tray"
              data-scrollable="true"
              data-no-pan="true"
            >
              <div className="tray-label">
                Additional Cases ({overflowCases.length})
              </div>
              <div className="tray-scroll-row" data-scrollable="true">
                {overflowCases.map((c) => (
                  <InteractiveCaseFolder
                    key={c.id}
                    caseItem={c}
                    isSelected={c.id === activeCaseId}
                    variant="tray"
                    onSelect={onSelectCase}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
