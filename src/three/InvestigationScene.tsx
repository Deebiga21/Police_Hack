import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas } from "@react-three/fiber";
import { CameraControls } from "@react-three/drei";
import { ZoomIn, ZoomOut } from "lucide-react";
import type { CaseRecord } from "../types/kavalan";
import { DeskEnvironment, type DeskDocumentItem } from "./DeskEnvironment";
import { CaseFolder3D } from "./CaseFolder3D";
import { GreenBoard3D } from "./GreenBoard3D";
import {
  clearBoardArrangement,
  detectTemplates,
  saveBoardArrangement,
  type BoardEvidenceNode,
  type EvidenceCategory,
} from "./boardLayoutEngine";

export type ViewMode = "room" | "table" | "board";

interface InvestigationSceneProps {
  cases: CaseRecord[];
  activeCase: CaseRecord | null;
  viewMode: ViewMode;
  onSelectCase: (caseItem: CaseRecord) => void;
  onChangeViewMode?: (mode: ViewMode) => void;
}

const CATEGORIES: Array<EvidenceCategory | "All"> = [
  "All",
  "Complaint",
  "URL & Domain",
  "Network & IP",
  "Financial",
  "APK & File",
  "Person & Contact",
  "Analysis & Flags",
];

function CameraRig({
  controlsRef,
  viewMode,
  focusTarget,
  activeCaseId,
  disabled,
}: {
  controlsRef: MutableRefObject<CameraControls | null>;
  viewMode: ViewMode;
  focusTarget: [number, number, number] | null;
  activeCaseId: string | null;
  disabled: boolean;
}) {
  const didStartupSweep = useRef(false);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (!didStartupSweep.current) {
      didStartupSweep.current = true;
      void controls.setLookAt(0, 2.55, 7.2, 0, 2.05, -1.5, false);
      const timer = window.setTimeout(() => {
        void controls.setLookAt(0, 2.32, 5.35, 0, 2.15, -1.75, true);
      }, 450);
      return () => window.clearTimeout(timer);
    }

    if (focusTarget) {
      const [fx, fy, fz] = focusTarget;
      void controls.setLookAt(fx, fy, fz + 2.35, fx, fy, fz, true);
      return;
    }

    if (viewMode === "room") {
      // Full investigation room framing both the pinboard and wooden desk
      void controls.setLookAt(0, 2.32, 5.35, 0, 2.15, -1.75, true);
    } else if (viewMode === "table") {
      // Top-down view looking down at case folders & documents on the wooden desk
      void controls.setLookAt(0, 5.8, 2.45, 0, 0, 0.95, true);
    } else {
      // Front-facing Green Pinboard view (keeping desk top edge visible at bottom)
      void controls.setLookAt(0, 2.65, 2.55, 0, 2.75, -2.56, true);
    }
  }, [viewMode, focusTarget, activeCaseId]);

  return (
    <CameraControls
      ref={controlsRef}
      makeDefault
      enabled={!disabled}
      azimuthRotateSpeed={0}
      polarRotateSpeed={0}
      smoothTime={0.65}
      minDistance={1.6}
      maxDistance={10.5}
      maxPolarAngle={Math.PI / 1.95}
      minPolarAngle={0.05}
    />
  );
}

export function InvestigationScene({
  cases,
  activeCase,
  viewMode,
  onSelectCase,
  onChangeViewMode,
}: InvestigationSceneProps) {
  const [showConnections, setShowConnections] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<EvidenceCategory | "All">(
    "All"
  );
  const [selectedNodes, setSelectedNodes] = useState<BoardEvidenceNode[]>([]);
  const [focusTarget, setFocusTarget] = useState<
    [number, number, number] | null
  >(null);
  const [isDraggingCard, setIsDraggingCard] = useState(false);
  const [openDeskDoc, setOpenDeskDoc] = useState<DeskDocumentItem | null>(null);
  const [arrangementRevision, setArrangementRevision] = useState(0);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const cameraControlsRef = useRef<CameraControls | null>(null);

  const handleZoom = (delta: number) => {
    void cameraControlsRef.current?.dolly(delta, true);
  };

  const livePositionsRef = useRef<
    Record<string, Record<string, [number, number, number]>>
  >({});

  useEffect(() => {
    setFocusTarget(null);
    setOpenDeskDoc(null);
  }, [activeCase?.id, viewMode]);

  const handlePositionsChange = useCallback(
    (caseId: string, posMap: Record<string, [number, number, number]>) => {
      livePositionsRef.current[caseId] = posMap;
    },
    []
  );

  const handleSaveArrangement = () => {
    if (!activeCase) return;
    const posMap = livePositionsRef.current[activeCase.id];
    if (posMap) {
      saveBoardArrangement(activeCase.id, posMap);
      setSaveFeedback("Board arrangement saved");
      window.setTimeout(() => setSaveFeedback(null), 2000);
    }
  };

  const handleRestoreDefault = () => {
    if (!activeCase) return;
    clearBoardArrangement(activeCase.id);
    delete livePositionsRef.current[activeCase.id];
    setArrangementRevision((r) => r + 1);
    setSaveFeedback("Restored adaptive layout");
    window.setTimeout(() => setSaveFeedback(null), 2000);
  };

  const templateInfo = useMemo(
    () => (activeCase ? detectTemplates(activeCase) : null),
    [activeCase]
  );

  const folderLayout = useMemo(() => {
    const cols = 4;
    const xSpacing = 1.85;
    const zSpacing = 1.25;
    return cases.map((c, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const countInRow = Math.min(cols, cases.length - row * cols);
      const xOffset = ((countInRow - 1) * xSpacing) / 2;
      const x = col * xSpacing - xOffset;
      const z = -0.35 + row * zSpacing;
      const slightAngle = ((idx % 3) - 1) * 0.04;
      return {
        caseItem: c,
        position: [x, 0.008, z] as [number, number, number],
        rotationY: slightAngle,
      };
    });
  }, [cases]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 2.55, 7.2], fov: 44, near: 0.1, far: 60 }}
        style={{ width: "100%", height: "100%", display: "block" }}
        onPointerMissed={() => {
          setSelectedNodes([]);
          setFocusTarget(null);
        }}
      >
        <color attach="background" args={["#070a0f"]} />
        <fog attach="fog" args={["#070a0f", 11, 25]} />

        <ambientLight intensity={0.28} />
        <pointLight position={[-4.2, 4.1, 2.0]} intensity={0.35} color="#fde68a" />
        <pointLight position={[4.2, 3.8, -0.5]} intensity={0.25} color="#6ee7b7" />

        <CameraRig
          controlsRef={cameraControlsRef}
          viewMode={viewMode}
          focusTarget={focusTarget}
          activeCaseId={activeCase?.id ?? null}
          disabled={isDraggingCard}
        />

        <DeskEnvironment
          activeCase={activeCase}
          isDeskInteractive={viewMode === "table" || viewMode === "room"}
          onOpenDeskDoc={setOpenDeskDoc}
        />

        {activeCase && (
          <GreenBoard3D
            activeCase={activeCase}
            allCases={cases}
            isBoardView={viewMode === "board"}
            showConnections={showConnections}
            categoryFilter={categoryFilter}
            arrangementRevision={arrangementRevision}
            onSelectNodes={setSelectedNodes}
            onFocusNode={(pos) => setFocusTarget(pos)}
            onPositionsChange={handlePositionsChange}
            onDragStateChange={setIsDraggingCard}
          />
        )}

        {folderLayout.map(({ caseItem, position, rotationY }) => (
          <CaseFolder3D
            key={caseItem.id}
            caseItem={caseItem}
            position={position}
            rotationY={rotationY}
            isSelected={caseItem.id === activeCase?.id}
            isInteractive={viewMode === "table" || viewMode === "room"}
            onSelect={onSelectCase}
          />
        ))}
      </Canvas>

      {/* Compact Board & Room Controls Bar */}
      <div className="board-controls-hud">
        {templateInfo && (
          <span className="board-template-badge" title="Adaptive Board Template">
            {templateInfo.primary.replace("_", " ")}
          </span>
        )}

        <button
          type="button"
          className={`board-ctrl-btn ${viewMode === "room" ? "active" : ""}`}
          onClick={() => {
            setFocusTarget(null);
            onChangeViewMode?.("room");
          }}
        >
          Full Room
        </button>

        <button
          type="button"
          className="board-ctrl-btn"
          title="Zoom In"
          aria-label="Zoom In"
          onClick={() => handleZoom(0.85)}
        >
          <ZoomIn size={13} style={{ display: "inline", verticalAlign: "-2px" }} />
        </button>
        <button
          type="button"
          className="board-ctrl-btn"
          title="Zoom Out"
          aria-label="Zoom Out"
          onClick={() => handleZoom(-0.85)}
        >
          <ZoomOut size={13} style={{ display: "inline", verticalAlign: "-2px" }} />
        </button>

        <button
          type="button"
          className={`board-ctrl-btn ${showConnections ? "active" : ""}`}
          onClick={() => setShowConnections((v) => !v)}
        >
          {showConnections ? "Strings: On" : "Strings: Off"}
        </button>

        <select
          className="board-ctrl-select"
          aria-label="Filter evidence category"
          value={categoryFilter}
          onChange={(e) =>
            setCategoryFilter(e.target.value as EvidenceCategory | "All")
          }
        >
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat === "All" ? "All Evidence" : cat}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="board-ctrl-btn"
          onClick={handleSaveArrangement}
        >
          Save Layout
        </button>
        <button
          type="button"
          className="board-ctrl-btn"
          onClick={handleRestoreDefault}
        >
          Reset Layout
        </button>

        {saveFeedback && (
          <span className="board-save-toast">{saveFeedback}</span>
        )}
      </div>

      {/* Selected Evidence Card(s) Inspector */}
      {selectedNodes.length > 0 && (
        <div className="board-inspector-card" role="region" aria-label="Evidence Details">
          <div className="inspector-head">
            <strong>
              {selectedNodes.length === 1
                ? selectedNodes[0].title
                : `${selectedNodes.length} Evidence Items Selected`}
            </strong>
            <button
              type="button"
              className="inspector-close"
              onClick={() => {
                setSelectedNodes([]);
                setFocusTarget(null);
              }}
            >
              ×
            </button>
          </div>
          {selectedNodes.map((n) => (
            <div key={n.id} className="inspector-item">
              <div className="inspector-sub">
                <span>{n.category}</span> • <span>{n.subtitle}</span>
              </div>
              <ul className="inspector-lines">
                {n.detailLines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <div className="inspector-provenance">
                Source: {n.sourceRef}
                {n.sha256 ? ` • SHA-256: ${n.sha256.slice(0, 14)}…` : ""}
              </div>
            </div>
          ))}
          <div className="inspector-hint">
            Drag card to rearrange • Double-click to zoom • Shift+Click to multi-select
          </div>
        </div>
      )}

      {/* Dynamic Desk Document Modal */}
      {openDeskDoc && (
        <div className="desk-doc-modal" role="dialog" aria-modal="false">
          <div className="inspector-head">
            <strong>{openDeskDoc.title}</strong>
            <button
              type="button"
              className="inspector-close"
              onClick={() => setOpenDeskDoc(null)}
            >
              ×
            </button>
          </div>
          <div className="inspector-sub">{openDeskDoc.subtitle}</div>
          <ul className="inspector-lines">
            {openDeskDoc.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
