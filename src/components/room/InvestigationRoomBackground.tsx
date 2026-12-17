import type { RoomViewpoint } from "../../types/investigationRoom";

interface InvestigationRoomBackgroundProps {
  viewpoint: RoomViewpoint;
  hasSelectedEvidence: boolean;
}

export function InvestigationRoomBackground({
  viewpoint,
  hasSelectedEvidence,
}: InvestigationRoomBackgroundProps) {
  return (
    <div className="room-bg-layer" aria-hidden="true">
      <img
        src="/assets/investigation-room.jpg"
        alt="Kavalan Investigation Room"
        className="room-bg-photo"
        draggable={false}
      />

      {/* Subtle warm ambient lighting overlays — never alters the photo asset */}
      <div
        className={`room-lighting-overlay viewpoint-${viewpoint} ${
          hasSelectedEvidence ? "evidence-focused" : ""
        }`}
      />
    </div>
  );
}
