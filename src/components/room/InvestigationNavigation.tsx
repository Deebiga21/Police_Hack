import {
  ArrowLeft,
  FolderOpen,
  Maximize2,
  Network,
  RotateCcw,
  RotateCw,
  SquareKanban,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { RoomViewpoint } from "../../types/investigationRoom";

interface InvestigationNavigationProps {
  viewpoint: RoomViewpoint;
  zoomScale: number;
  isBoardFlipped?: boolean;
  onSetViewpoint: (vp: RoomViewpoint) => void;
  onFlipBoard?: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
  onResetView: () => void;
}

export function InvestigationNavigation({
  viewpoint,
  zoomScale,
  isBoardFlipped = false,
  onSetViewpoint,
  onFlipBoard,
  onZoomIn,
  onZoomOut,
  onFitView,
  onResetView,
}: InvestigationNavigationProps) {
  return (
    <div
      className="investigation-nav-bar"
      data-no-pan="true"
      role="toolbar"
      aria-label="Investigation Room Navigation and Zoom Controls"
    >
      {(viewpoint === "board" || viewpoint === "evidence") && (
        <button
          type="button"
          className="inav-btn inav-back"
          onClick={() => onSetViewpoint("table")}
          title="Back to Table"
        >
          <ArrowLeft size={14} />
          <span>Back to Table</span>
        </button>
      )}

      {viewpoint !== "room" && (
        <button
          type="button"
          className="inav-btn inav-back"
          onClick={() => onSetViewpoint("room")}
          title="Back to Room"
        >
          <ArrowLeft size={14} />
          <span>Back to Room</span>
        </button>
      )}

      <button
        type="button"
        className={`inav-btn ${viewpoint === "table" ? "active" : ""}`}
        onClick={() => onSetViewpoint("table")}
        title="Table View"
      >
        <FolderOpen size={14} />
        <span>Table View</span>
      </button>

      <button
        type="button"
        className={`inav-btn ${
          (viewpoint === "board" || viewpoint === "evidence") && !isBoardFlipped
            ? "active"
            : ""
        }`}
        onClick={() => {
          if (isBoardFlipped && onFlipBoard) onFlipBoard();
          onSetViewpoint("board");
        }}
        title="Evidence Board (Front Side)"
      >
        <SquareKanban size={14} />
        <span>Board View</span>
      </button>

      {onFlipBoard && (
        <button
          type="button"
          className={`inav-btn ${
            (viewpoint === "board" || viewpoint === "evidence") && isBoardFlipped
              ? "active"
              : ""
          }`}
          onClick={onFlipBoard}
          title={
            isBoardFlipped
              ? "Rotate Board to Evidence Side"
              : "Rotate Board to Opposite Side (Network Graph)"
          }
        >
          {isBoardFlipped ? <RotateCw size={14} /> : <Network size={14} />}
          <span>{isBoardFlipped ? "Evidence Side" : "Network Side"}</span>
        </button>
      )}

      <span className="inav-divider" aria-hidden="true" />

      <button
        type="button"
        className="inav-icon-btn"
        onClick={onZoomIn}
        title="Zoom In"
        aria-label="Zoom In"
      >
        <ZoomIn size={14} />
      </button>
      <span className="inav-zoom-readout">{Math.round(zoomScale * 100)}%</span>
      <button
        type="button"
        className="inav-icon-btn"
        onClick={onZoomOut}
        title="Zoom Out"
        aria-label="Zoom Out"
      >
        <ZoomOut size={14} />
      </button>
      <button
        type="button"
        className="inav-icon-btn"
        onClick={onFitView}
        title={
          viewpoint === "board" || viewpoint === "evidence"
            ? "Fit All Evidence"
            : "Fit View"
        }
        aria-label={
          viewpoint === "board" || viewpoint === "evidence"
            ? "Fit All Evidence"
            : "Fit View"
        }
      >
        <Maximize2 size={14} />
      </button>
      <button
        type="button"
        className="inav-icon-btn"
        onClick={onResetView}
        title="Reset View"
        aria-label="Reset View"
      >
        <RotateCcw size={14} />
      </button>
    </div>
  );
}
