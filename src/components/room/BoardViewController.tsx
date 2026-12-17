import { useMemo } from "react";
import type { CaseRecord } from "../../types/kavalan";
import type {
  CaseBoardGraph,
  EvidenceEdge,
  EvidenceNode,
  RoomViewpoint,
} from "../../types/investigationRoom";
import { buildCaseBoardGraph } from "../../services/boardGraphBuilder";
import { BoardInteractionLayer } from "./BoardInteractionLayer";
import { EvidenceInspectionPanel } from "./EvidenceInspectionPanel";

interface BoardViewControllerProps {
  viewpoint: RoomViewpoint;
  activeCase: CaseRecord | null;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onEnterBoardView: () => void;
  onSelectNode: (node: EvidenceNode | null) => void;
  onSelectEdge: (edge: EvidenceEdge | null) => void;
}

export function useCaseBoardGraph(
  activeCase: CaseRecord | null
): CaseBoardGraph | null {
  return useMemo(
    () => (activeCase ? buildCaseBoardGraph(activeCase) : null),
    [activeCase]
  );
}

export function BoardViewController({
  viewpoint,
  activeCase,
  selectedNodeId,
  selectedEdgeId,
  onEnterBoardView,
  onSelectNode,
  onSelectEdge,
}: BoardViewControllerProps) {
  const graph = useCaseBoardGraph(activeCase);

  const selectedNode = useMemo(
    () => graph?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph, selectedNodeId]
  );

  const selectedEdge = useMemo(
    () => graph?.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [graph, selectedEdgeId]
  );

  return (
    <>
      <BoardInteractionLayer
        viewpoint={viewpoint}
        graph={graph}
        activeCaseLabel={activeCase?.complaint_id ?? null}
        selectedNodeId={selectedNodeId}
        selectedEdgeId={selectedEdgeId}
        onEnterBoardView={onEnterBoardView}
        onSelectNode={(node) => {
          onSelectEdge(null);
          onSelectNode(node);
        }}
        onSelectEdge={(edge) => {
          onSelectNode(null);
          onSelectEdge(edge);
        }}
      />

      {graph && (viewpoint === "board" || viewpoint === "evidence") && (
        <EvidenceInspectionPanel
          graph={graph}
          selectedNode={selectedNode}
          selectedEdge={selectedEdge}
          onSelectNode={(node) => {
            onSelectEdge(null);
            onSelectNode(node);
          }}
          onClose={() => {
            onSelectNode(null);
            onSelectEdge(null);
          }}
        />
      )}
    </>
  );
}
