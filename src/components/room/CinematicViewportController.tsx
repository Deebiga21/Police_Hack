import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import gsap from "gsap";
import type { RoomViewpoint } from "../../types/investigationRoom";

export interface ViewportTransform {
  scale: number;
  x: number;
  y: number;
}

interface CinematicViewportControllerProps {
  viewpoint: RoomViewpoint;
  focusPointPct?: { xPct: number; yPct: number } | null;
  zoomCommand?: { id: number; type: "in" | "out" | "reset" | "fit" } | null;
  onZoomChange?: (scale: number) => void;
  children: ReactNode;
}

const MIN_SCALE = 0.85;
const MAX_SCALE = 3.6;

/**
 * Computes target transform (scale, x, y in px relative to stage center)
 * for a given viewpoint and stage dimensions.
 */
function getViewpointTarget(
  viewpoint: RoomViewpoint,
  stageW: number,
  stageH: number,
  focusPointPct?: { xPct: number; yPct: number } | null
): ViewportTransform {
  if (viewpoint === "room") {
    return { scale: 1, x: 0, y: 0 };
  }

  if (viewpoint === "table") {
    // Wooden table occupies lower third of investigation-room.jpg (y ~ 67%–96%, center ~81%)
    const scale = 1.65;
    const targetY = (0.5 - 0.8) * stageH * scale;
    return { scale, x: 0, y: targetY };
  }

  if (viewpoint === "board") {
    // Green board occupies upper-middle of investigation-room.jpg (x: 20%–80%, y: 18%–66%, center ~42%)
    const scale = 1.62;
    const targetY = (0.5 - 0.42) * stageH * scale;
    return { scale, x: 0, y: targetY };
  }

  // "evidence": zoom further into a specific card inside the board region
  // Board region in photo: left 19.5%, top 17.5%, width 61%, height 49%
  const boardX = focusPointPct ? 0.195 + (focusPointPct.xPct / 100) * 0.61 : 0.5;
  const boardY = focusPointPct ? 0.175 + (focusPointPct.yPct / 100) * 0.49 : 0.42;
  const scale = 2.45;
  return {
    scale,
    x: (0.5 - boardX) * stageW * scale,
    y: (0.5 - boardY) * stageH * scale,
  };
}

export function CinematicViewportController({
  viewpoint,
  focusPointPct,
  zoomCommand,
  onZoomChange,
  children,
}: CinematicViewportControllerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef<ViewportTransform>({ scale: 1, x: 0, y: 0 });
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  const [isPanning, setIsPanning] = useState(false);

  const applyTransform = useCallback(
    (next: ViewportTransform, animate: boolean) => {
      const clampedScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next.scale));
      const target = { ...next, scale: clampedScale };
      transformRef.current = target;
      onZoomChange?.(clampedScale);

      if (!stageRef.current) return;
      gsap.killTweensOf(stageRef.current);

      if (animate) {
        gsap.to(stageRef.current, {
          x: target.x,
          y: target.y,
          scale: target.scale,
          duration: 0.72,
          ease: "power3.inOut",
          overwrite: true,
        });
      } else {
        gsap.set(stageRef.current, {
          x: target.x,
          y: target.y,
          scale: target.scale,
        });
      }
    },
    [onZoomChange]
  );

  // Smoothly animate camera when viewpoint or focused evidence changes
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const baseW = stage.offsetWidth || rect.width || 1280;
    const baseH = stage.offsetHeight || rect.height || 720;
    const target = getViewpointTarget(viewpoint, baseW, baseH, focusPointPct);
    applyTransform(target, true);
  }, [viewpoint, focusPointPct, applyTransform]);

  // Handle toolbar zoom commands (in / out / reset / fit)
  useEffect(() => {
    if (!zoomCommand) return;
    const cur = transformRef.current;
    if (zoomCommand.type === "in") {
      applyTransform({ ...cur, scale: cur.scale * 1.25 }, true);
    } else if (zoomCommand.type === "out") {
      applyTransform({ ...cur, scale: cur.scale / 1.25 }, true);
    } else if (zoomCommand.type === "reset" || zoomCommand.type === "fit") {
      const stage = stageRef.current;
      const baseW = stage?.offsetWidth || 1280;
      const baseH = stage?.offsetHeight || 720;
      const target = getViewpointTarget(
        zoomCommand.type === "reset" ? "room" : viewpoint,
        baseW,
        baseH,
        focusPointPct
      );
      applyTransform(target, true);
    }
  }, [zoomCommand, viewpoint, focusPointPct, applyTransform]);

  // Mouse wheel zoom (skip when scrolling inside a scrollable card/tray)
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest("[data-scrollable='true']")) {
      return;
    }
    e.preventDefault();
    const cur = transformRef.current;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    applyTransform({ ...cur, scale: cur.scale * factor }, false);
  };

  // Click-and-drag panning
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest("button, a, input, select, textarea, [data-no-pan='true']")) {
      return;
    }
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: transformRef.current.x,
      originY: transformRef.current.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragStateRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 5) {
      d.moved = true;
      setIsPanning(true);
    }
    if (d.moved) {
      applyTransform(
        {
          scale: transformRef.current.scale,
          x: d.originX + dx,
          y: d.originY + dy,
        },
        false
      );
    }
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
    setIsPanning(false);
  };

  return (
    <div
      ref={containerRef}
      className={`cinematic-viewport ${isPanning ? "is-panning" : ""}`}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      <div ref={stageRef} className="cinematic-stage">
        {children}
      </div>
    </div>
  );
}
