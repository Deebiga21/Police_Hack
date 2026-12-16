import { useEffect } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GitBranch,
  X,
} from "lucide-react";

interface EvidenceNavigationProps {
  currentIndex: number;
  totalCount: number;
  showRelatedOnly: boolean;
  hasOriginal: boolean;
  onBackToRoom: () => void;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onViewOriginal?: () => void;
  onToggleRelated: () => void;
}

export function EvidenceNavigation({
  currentIndex,
  totalCount,
  showRelatedOnly,
  hasOriginal,
  onBackToRoom,
  onClose,
  onPrev,
  onNext,
  onViewOriginal,
  onToggleRelated,
}: EvidenceNavigationProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        onBackToRoom();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        onPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onNext();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onBackToRoom, onPrev, onNext]);

  return (
    <div
      className="evidence-nav-bar"
      role="toolbar"
      aria-label="Evidence Navigation Controls"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="ev-nav-btn"
        onClick={onBackToRoom}
        title="Back to Room (Esc)"
      >
        <ArrowLeft size={13} />
        Back to Room
      </button>

      <div className="ev-nav-divider" />

      <button
        type="button"
        className="ev-nav-btn"
        onClick={onPrev}
        disabled={totalCount <= 1}
        title="Previous Evidence (←)"
      >
        <ChevronLeft size={14} />
        Prev
      </button>

      <span className="ev-nav-counter">
        {currentIndex + 1} / {totalCount}
      </span>

      <button
        type="button"
        className="ev-nav-btn"
        onClick={onNext}
        disabled={totalCount <= 1}
        title="Next Evidence (→)"
      >
        Next
        <ChevronRight size={14} />
      </button>

      <div className="ev-nav-divider" />

      <button
        type="button"
        className={`ev-nav-btn ${showRelatedOnly ? "active" : ""}`}
        onClick={onToggleRelated}
        title="Highlight & focus related evidence"
      >
        <GitBranch size={13} />
        Related
      </button>

      {hasOriginal && onViewOriginal && (
        <button
          type="button"
          className="ev-nav-btn"
          onClick={onViewOriginal}
          title="Open original captured artifact"
        >
          <ExternalLink size={13} />
          View Original
        </button>
      )}

      <button
        type="button"
        className="ev-nav-btn ev-nav-close"
        onClick={onClose}
        title="Close Evidence (Esc)"
      >
        <X size={13} />
        Close
      </button>
    </div>
  );
}
