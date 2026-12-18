import { useRef, type ReactNode } from "react";

interface EvidenceScrollContainerProps {
  children: ReactNode;
  className?: string;
}

/**
 * Independent vertical scroll container for expanded evidence papers.
 * Handles mouse wheel, trackpad two-finger swipe, touch swipe, and pointer drag
 * directly so CSS 3D matrix3d transforms never interfere with scrolling.
 */
export function EvidenceScrollContainer({
  children,
  className = "",
}: EvidenceScrollContainerProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startY: number;
    startScrollTop: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startY: 0,
    startScrollTop: 0,
    moved: false,
  });

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollHeight > el.clientHeight) {
      e.preventDefault();
      el.scrollTop += e.deltaY;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select, textarea")) return;
    const el = scrollRef.current;
    if (!el) return;

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startScrollTop: el.scrollTop,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const d = dragRef.current;
    const el = scrollRef.current;
    if (!d.active || !el) return;

    const dy = e.clientY - d.startY;
    if (!d.moved && Math.abs(dy) > 4) {
      d.moved = true;
      if (d.pointerId !== null) {
        try {
          el.setPointerCapture(d.pointerId);
        } catch {
          // Ignore if capture is not supported
        }
      }
    }
    if (d.moved) {
      el.scrollTop = d.startScrollTop - dy;
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    const el = scrollRef.current;
    if (d.active && d.moved && d.pointerId !== null && el) {
      try {
        if (el.hasPointerCapture(d.pointerId)) {
          el.releasePointerCapture(d.pointerId);
        }
      } catch {
        // Ignore
      }
    }
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    e.stopPropagation();
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select, textarea")) return;
    const el = scrollRef.current;
    const touch = e.touches[0];
    if (!el || !touch) return;

    dragRef.current = {
      active: true,
      pointerId: null,
      startY: touch.clientY,
      startScrollTop: el.scrollTop,
      moved: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const d = dragRef.current;
    const el = scrollRef.current;
    const touch = e.touches[0];
    if (!d.active || !el || !touch) return;

    const dy = touch.clientY - d.startY;
    if (!d.moved && Math.abs(dy) > 4) {
      d.moved = true;
    }
    if (d.moved) {
      el.scrollTop = d.startScrollTop - dy;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    dragRef.current.active = false;
  };

  return (
    <div
      ref={scrollRef}
      className={`evidence-paper-scroll ${className}`.trim()}
      data-scrollable="true"
      data-no-pan="true"
      tabIndex={0}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {children}
    </div>
  );
}
