import { useEffect, useMemo, useState } from "react";
import type { CaseRecord } from "../../types/kavalan";
import type {
  EvidenceEdge,
  EvidenceNode,
  RoomViewpoint,
} from "../../types/investigationRoom";
import { buildCaseBoardGraph } from "../../services/boardGraphBuilder";
import { useScreenshot } from "../../services/evidence";
import { CinematicViewportController } from "./CinematicViewportController";
import { InvestigationRoomBackground } from "./InvestigationRoomBackground";
import { TableInteractionLayer } from "./TableInteractionLayer";
import { TableViewController } from "./TableViewController";
import { BoardInteractionLayer } from "./BoardInteractionLayer";
import { EvidenceInspectionPanel } from "./EvidenceInspectionPanel";
import { InvestigationNavigation } from "./InvestigationNavigation";

interface InvestigationRoomViewportProps {
  cases: CaseRecord[];
  activeCase: CaseRecord | null;
  viewpoint: RoomViewpoint;
  onChangeViewpoint: (vp: RoomViewpoint) => void;
  onSelectCase: (caseItem: CaseRecord, nextViewpoint?: RoomViewpoint) => void;
}

export function InvestigationRoomViewport({
  cases,
  activeCase,
  viewpoint,
  onChangeViewpoint,
  onSelectCase,
}: InvestigationRoomViewportProps) {
  const [selectedNode, setSelectedNode] = useState<EvidenceNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<EvidenceEdge | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [zoomCommand, setZoomCommand] = useState<{
    id: number;
    type: "in" | "out" | "reset" | "fit";
  } | null>(null);

  const screenshotDataUrl = useScreenshot(activeCase);

  const graph = useMemo(
    () => (activeCase ? buildCaseBoardGraph(activeCase, screenshotDataUrl) : null),
    [activeCase, screenshotDataUrl]
  );

  // Clear selected evidence when switching cases or leaving board/evidence view
  useEffect(() => {
    setSelectedNode(null);
    setSelectedEdge(null);
  }, [activeCase?.id]);

  useEffect(() => {
    if (viewpoint === "room" || viewpoint === "table") {
      setSelectedNode(null);
      setSelectedEdge(null);
    }
  }, [viewpoint]);

  const handleSelectNode = (node: EvidenceNode | null) => {
    setSelectedEdge(null);
    setSelectedNode(node);
    if (node) {
      onChangeViewpoint("evidence");
    } else if (viewpoint === "evidence") {
      onChangeViewpoint("board");
    }
  };

  const handleSelectEdge = (edge: EvidenceEdge | null) => {
    setSelectedNode(null);
    setSelectedEdge(edge);
  };

  const triggerZoom = (type: "in" | "out" | "reset" | "fit") => {
    if (type === "reset") {
      onChangeViewpoint("room");
    }
    setZoomCommand((prev) => ({ id: (prev?.id ?? 0) + 1, type }));
  };

  const focusPointPct = selectedNode
    ? { xPct: selectedNode.xPct, yPct: selectedNode.yPct }
    : null;

  return (
    <div className="room-viewport-root">
      <CinematicViewportController
        viewpoint={viewpoint}
        focusPointPct={focusPointPct}
        zoomCommand={zoomCommand}
        onZoomChange={setZoomScale}
      >
        <InvestigationRoomBackground
          viewpoint={viewpoint}
          hasSelectedEvidence={selectedNode !== null || selectedEdge !== null}
        />

        <TableInteractionLayer
          viewpoint={viewpoint}
          cases={cases}
          activeCaseId={activeCase?.id ?? null}
          onEnterTableView={() => onChangeViewpoint("table")}
          onSelectCase={(c) => onSelectCase(c, "table")}
        />

        <BoardInteractionLayer
          viewpoint={viewpoint}
          graph={graph}
          activeCaseLabel={activeCase?.complaint_id ?? null}
          selectedNodeId={selectedNode?.id ?? null}
          selectedEdgeId={selectedEdge?.id ?? null}
          onEnterBoardView={() => onChangeViewpoint("board")}
          onSelectNode={handleSelectNode}
          onSelectEdge={handleSelectEdge}
        />
      </CinematicViewportController>

      {/* Crisp 1x HUD overlays outside scaled stage */}
      {viewpoint === "table" && (
        <TableViewController
          activeCase={activeCase}
          totalCases={cases.length}
          onOpenBoard={() => onChangeViewpoint("board")}
        />
      )}

      {graph && (viewpoint === "board" || viewpoint === "evidence") && (
        <EvidenceInspectionPanel
          graph={graph}
          selectedNode={selectedNode}
          selectedEdge={selectedEdge}
          onSelectNode={handleSelectNode}
          onClose={() => {
            setSelectedNode(null);
            setSelectedEdge(null);
            if (viewpoint === "evidence") {
              onChangeViewpoint("board");
            }
          }}
        />
      )}

      <InvestigationNavigation
        viewpoint={viewpoint}
        zoomScale={zoomScale}
        onSetViewpoint={(vp) => onChangeViewpoint(vp)}
        onZoomIn={() => triggerZoom("in")}
        onZoomOut={() => triggerZoom("out")}
        onFitView={() => triggerZoom("fit")}
        onResetView={() => triggerZoom("reset")}
      />
    </div>
  );
}
