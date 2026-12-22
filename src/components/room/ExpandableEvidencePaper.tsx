import { useEffect, useLayoutEffect, useRef } from "react";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import gsap from "gsap";
import type { CaseBoardGraph, EvidenceNode } from "../../types/investigationRoom";
import { EvidencePaperContent } from "./EvidencePaperContent";

interface ExpandableEvidencePaperProps {
  node: EvidenceNode;
  graph: CaseBoardGraph;
  positionXY: [number, number];
  dimensions: [number, number];
  densityScale: number;
  isBoardActive: boolean;
  isSelected: boolean;
  isExpanded: boolean;
  isHovered: boolean;
  isConnected: boolean;
  isDimmed: boolean;
  expandedCenterX?: number;
  cardColor: string;
  pinHex: string;
  onHoverChange: (nodeId: string | null) => void;
  onStartDrag: (nodeId: string, clientX: number, clientY: number) => void;
  onPointerUpCard: (
    node: EvidenceNode,
    worldPos: [number, number, number],
    e: ThreeEvent<PointerEvent>
  ) => void;
  onSelectNode: (node: EvidenceNode) => void;
  onCloseExpanded: () => void;
  onScanUrl?: (url: string) => void;
}

interface BoardCardFaceProps {
  node: EvidenceNode;
  widthPx: number;
  heightPx: number;
  isHovered: boolean;
  isConnected: boolean;
  isDimmed: boolean;
  onHoverChange: (nodeId: string | null) => void;
  onSelectNode: (node: EvidenceNode) => void;
}

function BoardCardFace({
  node,
  widthPx,
  heightPx,
  isHovered,
  isConnected,
  isDimmed,
  onHoverChange,
  onSelectNode,
}: BoardCardFaceProps) {
  const faceRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = faceRef.current;
    if (!el || node.kind === "screenshot") return;

    const fit = () => {
      let lo = 0.78;
      let hi = 1.32;
      let best = lo;

      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        el.style.setProperty("--card-font-scale", mid.toFixed(3));
        if (el.scrollHeight <= el.clientHeight + 1) {
          best = mid;
          lo = mid;
        } else {
          hi = mid;
        }
      }

      el.style.setProperty("--card-font-scale", best.toFixed(3));
    };

    fit();
    const rafId = window.requestAnimationFrame(fit);
    return () => window.cancelAnimationFrame(rafId);
  }, [node, widthPx, heightPx]);

  if (node.kind === "screenshot") {
    const httpVal = node.fields.find((f) => f.label === "HTTP Status")?.value ?? "N/A";
    return (
      <div
        ref={faceRef}
        className={[
          "board-3d-card",
          `kind-${node.kind}`,
          isHovered ? "is-hovered" : "",
          isConnected ? "is-connected" : "",
          isDimmed ? "is-soft-dimmed" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        style={{
          width: `${widthPx}px`,
          height: `${heightPx}px`,
          ["--card-font-scale" as string]: "1",
        }}
        role="button"
        tabIndex={0}
        aria-label={`Inspect ${node.title}: ${node.subtitle}`}
        onMouseEnter={() => onHoverChange(node.id)}
        onMouseLeave={() => onHoverChange(null)}
        onClick={(e) => {
          e.stopPropagation();
          onSelectNode(node);
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            onSelectNode(node);
          }
        }}
      >
        <div className="b3d-head">
          <span className="b3d-title">{node.title}</span>
          {node.badgeText && (
            <span className="b3d-badge">{node.badgeText}</span>
          )}
        </div>
        {node.imageUrl && (
          <img
            src={node.imageUrl}
            alt={node.title}
            className="b3d-img b3d-img-full"
          />
        )}
        <div className="b3d-photo-footer">
          <span>{node.imageUrl ? `HTTP ${httpVal} · Inspect screenshot` : "Screenshot unavailable"}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={faceRef}
      className={[
        "board-3d-card",
        `kind-${node.kind}`,
        isHovered ? "is-hovered" : "",
        isConnected ? "is-connected" : "",
        isDimmed ? "is-soft-dimmed" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        width: `${widthPx}px`,
        height: `${heightPx}px`,
      }}
      role="button"
      tabIndex={0}
      aria-label={`Inspect ${node.title}: ${node.subtitle}`}
      onMouseEnter={() => onHoverChange(node.id)}
      onMouseLeave={() => onHoverChange(null)}
      onClick={(e) => {
        e.stopPropagation();
        onSelectNode(node);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onSelectNode(node);
        }
      }}
    >
      <div className="b3d-head">
        <span className="b3d-title">{node.title}</span>
        {node.badgeText && (
          <span className="b3d-badge">{node.badgeText}</span>
        )}
      </div>
      <div className="b3d-sub">{node.subtitle}</div>
      {node.imageUrl && (
        <img
          src={node.imageUrl}
          alt={node.title}
          className="b3d-img"
        />
      )}
      <div className="b3d-summary">{node.summary}</div>
      <div className="b3d-fields">
        {node.fields.slice(0, 4).map((f) => (
          <div key={f.label} className="b3d-field-row">
            <span className="b3d-fk">{f.label}:</span>
            <span className="b3d-fv">{f.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const EXPANDED_LOCAL_Z = 1.28;
const COLLAPSED_CARD_WIDTH_PX = 340;

export function ExpandableEvidencePaper({
  node,
  graph,
  positionXY,
  dimensions,
  densityScale: _densityScale,
  isBoardActive,
  isSelected,
  isExpanded,
  isHovered,
  isConnected,
  isDimmed,
  expandedCenterX = 0,
  cardColor,
  pinHex,
  onHoverChange,
  onStartDrag,
  onPointerUpCard,
  onSelectNode,
  onCloseExpanded,
  onScanUrl,
}: ExpandableEvidencePaperProps) {
  const groupRef = useRef<THREE.Group>(null);
  const paperMeshRef = useRef<THREE.Mesh>(null);
  const pinMeshRef = useRef<THREE.Mesh>(null);

  const [x, y] = positionXY;
  const [w, h] = dimensions;
  const zOffset = isExpanded ? EXPANDED_LOCAL_Z : isSelected ? 0.045 : isHovered ? 0.022 : 0.008;
  const rotZ = (node.rotationDeg * Math.PI) / 180;

  const { size } = useThree();

  // Compute responsive expanded scale & 1:1 native screen-pixel dimensions
  const aspect = Math.max(0.75, size.width / Math.max(1, size.height));
  // At BOARD_POSE (camera z=-0.52, expanded paper z=-1.58 -> dist=1.06m, fov=46deg)
  const visibleH = 2 * 1.06 * Math.tan((46 * Math.PI) / 360);
  const visibleW = visibleH * aspect;
  const portraitStretchY = node.kind === "screenshot" ? 1.24 : 1.42;
  const maxScaleW = (visibleW * 0.78) / w;
  const maxScaleH = (visibleH * 0.84) / (h * portraitStretchY);
  const expandedScale = Math.max(1.1, Math.min(1.65, maxScaleW, maxScaleH));

  // Dynamic document sizing in native screen pixels based on evidence content density
  const isCompactDoc = !node.imageUrl && node.fields.length <= 3;
  const availScreenW = Math.max(400, size.width - 80);
  const availScreenH = Math.max(420, size.height - 116);

  const expandedDocWidthPx = isCompactDoc
    ? Math.round(availScreenW * 0.72)
    : Math.round(availScreenW * 0.84);
  const expandedDocHeightPx = isCompactDoc
    ? Math.round(availScreenH * 0.84)
    : Math.round(availScreenH * 0.96);

  // Exact 1:1 CSS-px to screen-px ratio so text & photos are razor-sharp (zero transform blur)
  const worldPerScreenPx = visibleH / Math.max(1, size.height);
  const expandedHtmlScale = worldPerScreenPx / (0.025 * expandedScale);
  // Scale 340px high-res collapsed card to fill ~94% of the 3D paper width cleanly,
  // and lock its CSS height to stay strictly inside the 3D paper bounds
  const collapsedHtmlScale = (w * 0.94) / (COLLAPSED_CARD_WIDTH_PX * 0.025);
  const collapsedCardHeightPx = Math.floor(
    (h * 0.92) / (0.025 * collapsedHtmlScale)
  );

  // Animate the physical 3D paper group smoothly with GSAP
  useEffect(() => {
    const grp = groupRef.current;
    const mesh = paperMeshRef.current;
    const pin = pinMeshRef.current;
    if (!grp) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const duration = reducedMotion ? 0 : isExpanded ? 0.62 : 0.52;

    gsap.killTweensOf(grp.position);
    gsap.killTweensOf(grp.rotation);
    gsap.killTweensOf(grp.scale);
    if (mesh) gsap.killTweensOf(mesh.scale);
    if (pin) gsap.killTweensOf(pin.position);

    if (isExpanded) {
      // Lift slightly, then glide forward toward the camera center at the current horizontal scroll
      gsap.to(grp.position, {
        x: expandedCenterX,
        y: -0.01,
        z: EXPANDED_LOCAL_Z,
        duration,
        ease: "power3.out",
      });
      gsap.to(grp.rotation, {
        x: -0.015,
        y: 0.018,
        z: 0,
        duration,
        ease: "power3.out",
      });
      gsap.to(grp.scale, {
        x: expandedScale,
        y: expandedScale,
        z: 1,
        duration,
        ease: "power3.out",
      });
      if (mesh) {
        gsap.to(mesh.scale, {
          x: 1,
          y: portraitStretchY,
          z: 1,
          duration,
          ease: "power3.out",
        });
      }
      if (pin) {
        gsap.to(pin.position, {
          x: 0,
          y: (h * portraitStretchY) / 2 - 0.025,
          z: 0.014,
          duration,
          ease: "power3.out",
        });
      }
    } else {
      gsap.to(grp.position, {
        x,
        y,
        z: isSelected ? 0.045 : isHovered ? 0.022 : 0.008,
        duration,
        ease: "power3.inOut",
      });
      gsap.to(grp.rotation, {
        x: 0,
        y: 0,
        z: rotZ,
        duration,
        ease: "power3.inOut",
      });
      gsap.to(grp.scale, {
        x: 1,
        y: 1,
        z: 1,
        duration,
        ease: "power3.inOut",
      });
      if (mesh) {
        gsap.to(mesh.scale, {
          x: 1,
          y: 1,
          z: 1,
          duration,
          ease: "power3.inOut",
        });
      }
      if (pin) {
        gsap.to(pin.position, {
          x: 0,
          y: h / 2 - 0.03,
          z: 0.012,
          duration,
          ease: "power3.inOut",
        });
      }
    }
  }, [
    isExpanded,
    expandedCenterX,
    x,
    y,
    rotZ,
    isSelected,
    isHovered,
    expandedScale,
    portraitStretchY,
    h,
  ]);

  // Group-level scale and native-pixel Html scale are already computed above

  return (
    <group
      ref={groupRef}
      position={[x, y, zOffset]}
      rotation={[0, 0, rotZ]}
      onPointerDown={(e) => {
        if (!isBoardActive || isExpanded) return;
        e.stopPropagation();
        onStartDrag(node.id, e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (!isBoardActive || isExpanded) return;
        onPointerUpCard(node, [x, y, zOffset], e);
      }}
      onPointerOver={(e) => {
        if (!isBoardActive || isExpanded) return;
        e.stopPropagation();
        onHoverChange(node.id);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        if (isExpanded) return;
        onHoverChange(null);
        document.body.style.cursor = "auto";
      }}
    >
      {/* Physical 3D Paper Mesh (hidden when expanded so no outer layer frames the zoomed paper) */}
      <mesh ref={paperMeshRef} visible={!isExpanded} castShadow receiveShadow>
        <boxGeometry args={[w, h, 0.008]} />
        <meshStandardMaterial
          color={cardColor}
          emissive={
            isExpanded
              ? cardColor
              : isSelected
              ? "#f59e0b"
              : isHovered || isConnected
              ? "#fbbf24"
              : "#000000"
          }
          emissiveIntensity={
            isExpanded
              ? 0.45
              : isSelected
              ? 0.22
              : isHovered
              ? 0.14
              : isConnected
              ? 0.08
              : 0
          }
          roughness={0.86}
          transparent={isDimmed}
          opacity={isDimmed ? 0.8 : 1}
        />
      </mesh>

      {/* Colored 3D Pushpin Detail (hidden when expanded; expanded paper renders its own crisp pin) */}
      <mesh ref={pinMeshRef} visible={!isExpanded} position={[0, h / 2 - 0.03, 0.012]} castShadow>
        <sphereGeometry args={[0.017, 10, 10]} />
        <meshStandardMaterial
          color={pinHex}
          emissive={isSelected || isExpanded ? pinHex : "#000000"}
          emissiveIntensity={isSelected || isExpanded ? 0.55 : 0}
          roughness={0.3}
        />
      </mesh>

      {/* Keep the paper legible from the desk without intercepting desk controls. */}
        <Html
          transform
          zIndexRange={isExpanded ? [120, 60] : [5, 0]}
          position={[0, 0, 0.007]}
          scale={isExpanded ? expandedHtmlScale : collapsedHtmlScale}
          style={{
            pointerEvents: isBoardActive ? "auto" : "none",
            userSelect: isExpanded ? "text" : "none",
            opacity: isDimmed ? 0.8 : 1,
          }}
        >
          {isExpanded ? (
            <div
              style={{
                width: `${expandedDocWidthPx}px`,
                height: `${expandedDocHeightPx}px`,
              }}
            >
              <EvidencePaperContent
                node={node}
                graph={graph}
                onSelectNode={onSelectNode}
                onClose={onCloseExpanded}
                onScanUrl={onScanUrl}
              />
            </div>
          ) : (
            <BoardCardFace
              node={node}
              widthPx={COLLAPSED_CARD_WIDTH_PX}
              heightPx={collapsedCardHeightPx}
              isHovered={isHovered}
              isConnected={isConnected}
              isDimmed={isDimmed}
              onHoverChange={onHoverChange}
              onSelectNode={onSelectNode}
            />
          )}
        </Html>
    </group>
  );
}
