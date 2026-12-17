import type {
  CaseBoardGraph,
  EvidenceEdge,
  EvidenceNode,
  RoomViewpoint,
} from "../../types/investigationRoom";
import { DynamicEvidenceCard } from "./DynamicEvidenceCard";
import { EvidenceConnectionLayer } from "./EvidenceConnectionLayer";

interface BoardInteractionLayerProps {
  viewpoint: RoomViewpoint;
  graph: CaseBoardGraph | null;
  activeCaseLabel: string | null;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onEnterBoardView: () => void;
  onSelectNode: (node: EvidenceNode) => void;
  onSelectEdge: (edge: EvidenceEdge) => void;
}

export function BoardInteractionLayer({
  viewpoint,
  graph,
  activeCaseLabel,
  selectedNodeId,
  selectedEdgeId,
  onEnterBoardView,
  onSelectNode,
  onSelectEdge,
}: BoardInteractionLayerProps) {
  const isRoomView = viewpoint === "room";
  const isBoardActive = viewpoint === "board" || viewpoint === "evidence";

  const connectedNodeIds = new Set<string>();
  if (graph && selectedNodeId) {
    for (const edge of graph.edges) {
      if (edge.from === selectedNodeId) connectedNodeIds.add(edge.to);
      if (edge.to === selectedNodeId) connectedNodeIds.add(edge.from);
    }
  }

  return (
    <div
      className={`board-interaction-layer ${isRoomView ? "is-hotspot" : ""} ${
        isBoardActive ? "is-active" : ""
      }`}
      onClick={() => {
        if (isRoomView) {
          onEnterBoardView();
        }
      }}
      role={isRoomView ? "button" : undefined}
      tabIndex={isRoomView ? 0 : undefined}
      aria-label={
        isRoomView
          ? "Green Investigation Board — Click to inspect case evidence"
          : "Green Investigation Board"
      }
      onKeyDown={(e) => {
        if (isRoomView && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onEnterBoardView();
        }
      }}
    >
      {isRoomView && (
        <div className="region-hotspot-badge board-hotspot-badge">
          <span>Green Investigation Board</span>
          <small>
            {activeCaseLabel
              ? `Case ${activeCaseLabel} • Click to Zoom`
              : "Click to Inspect Evidence"}
          </small>
        </div>
      )}

      {isBoardActive && graph && (
        <div className="board-evidence-stage">
          <EvidenceConnectionLayer
            nodes={graph.nodes}
            edges={graph.edges}
            selectedNodeId={selectedNodeId}
            selectedEdgeId={selectedEdgeId}
            onSelectEdge={onSelectEdge}
          />

          {graph.nodes.map((node) => {
            const isSelected = node.id === selectedNodeId;
            const isConnected = connectedNodeIds.has(node.id);
            const isDimmed =
              selectedNodeId !== null && !isSelected && !isConnected;

            return (
              <DynamicEvidenceCard
                key={node.id}
                node={node}
                isSelected={isSelected}
                isConnected={isConnected}
                isDimmed={isDimmed}
                onSelect={onSelectNode}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
