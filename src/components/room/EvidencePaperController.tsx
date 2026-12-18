import { useEffect } from "react";

interface EvidencePaperControllerProps {
  expandedNodeId: string | null;
  onClose: () => void;
}

/**
 * Coordinates keyboard shortcuts (Escape) and document-level lifecycle
 * for the currently expanded physical evidence paper on the green board.
 */
export function EvidencePaperController({
  expandedNodeId,
  onClose,
}: EvidencePaperControllerProps) {
  useEffect(() => {
    if (!expandedNodeId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [expandedNodeId, onClose]);

  return null;
}
