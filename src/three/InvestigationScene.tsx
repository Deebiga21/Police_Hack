import { categoryLabel, riskLabel } from "../services/evidence";
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { CameraControls } from "@react-three/drei";
import { ChevronLeft, ChevronRight, ExternalLink, RefreshCw, RotateCw, Search, X } from "lucide-react";
import * as THREE from "three";
import gsap from "gsap";
import type { CaseRecord } from "../types/kavalan";
import type {
  EvidenceEdge,
  EvidenceNode,
  RoomViewpoint,
} from "../types/investigationRoom";
import { buildCaseBoardGraph } from "../services/boardGraphBuilder";
import { useScreenshot } from "../services/evidence";
import { DeskEnvironment } from "./DeskEnvironment";
import { CaseFolder3D } from "./CaseFolder3D";
import { GreenBoard3D } from "./GreenBoard3D";
import { CinematicLightingController } from "./lighting/CinematicLightingController";
import { TableViewController } from "../components/room/TableViewController";
import { EvidencePaperController } from "../components/room/EvidencePaperController";
import { InvestigationNavigation } from "../components/room/InvestigationNavigation";
import {
  buildBoardNetworkData,
  NETWORK_FILTER_OPTIONS,
  type NetworkEdge,
  type NetworkFilterKey,
  type NetworkNode,
} from "../services/networkGraphBuilder";
import { Folder } from "../components/Folder/Folder";

export type ViewMode = RoomViewpoint;

interface InvestigationSceneProps {
  cases: CaseRecord[];
  activeCase: CaseRecord | null;
  viewMode: RoomViewpoint;
  isBoardFlipped?: boolean;
  onBoardFlippedChange?: (flipped: boolean) => void;
  onChangeViewpoint: (vp: RoomViewpoint) => void;
  onSelectCase: (caseItem: CaseRecord, nextViewpoint?: RoomViewpoint) => void;
  onScanUrl?: (url: string) => void;
}

interface CameraPose {
  cx: number;
  cy: number;
  cz: number;
  tx: number;
  ty: number;
  tz: number;
}

const ROOM_POSE: CameraPose = {
  cx: 0,
  cy: 1.68,
  cz: 2.75,
  tx: 0,
  ty: 1.32,
  tz: -0.8,
};

const TABLE_POSE: CameraPose = {
  cx: 0,
  cy: 1.54,
  cz: 1.66,
  tx: 0,
  ty: 0.84,
  tz: 0.68,
};

const BOARD_POSE: CameraPose = {
  cx: 0,
  cy: 1.75,
  cz: -0.52,
  tx: 0,
  ty: 1.75,
  tz: -2.86,
};

function getPoseForView(
  viewMode: RoomViewpoint,
  boardScrollX: number,
  folderFocusPos: [number, number, number] | null,
  isBoardFlipped: boolean = false
): CameraPose {
  if (viewMode === "table") {
    if (folderFocusPos) {
      return {
        cx: folderFocusPos[0],
        cy: 1.24,
        cz: folderFocusPos[2] + 0.46,
        tx: folderFocusPos[0],
        ty: 0.79,
        tz: folderFocusPos[2],
      };
    }
    return TABLE_POSE;
  }
  if (viewMode === "board" || viewMode === "evidence") {
    if (isBoardFlipped) {
      return {
        cx: 0,
        cy: 1.75,
        cz: 0.28,
        tx: 0,
        ty: 1.75,
        tz: -2.78,
      };
    }
    return {
      ...BOARD_POSE,
      cx: boardScrollX,
      tx: boardScrollX,
    };
  }
  return ROOM_POSE;
}

function CameraRig({
  viewMode,
  boardScrollX,
  boardHalfW,
  folderFocusPos,
  isBoardFlipped,
  focusNodeTarget,
  zoomCommand,
  enabled,
}: {
  viewMode: RoomViewpoint;
  boardScrollX: number;
  boardHalfW: number;
  folderFocusPos: [number, number, number] | null;
  isBoardFlipped: boolean;
  focusNodeTarget: { id: number; x: number; y: number } | null;
  zoomCommand: { id: number; type: "in" | "out" | "reset" | "fit" } | null;
  enabled: boolean;
}) {
  const controlsRef = useRef<CameraControls>(null);
  const camProxyRef = useRef<CameraPose>({ ...ROOM_POSE });
  const prevViewRef = useRef<RoomViewpoint>(viewMode);

  // Dynamically widen camera X bounds to match the active case's expanded board width
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const xBound = Math.max(3.6, boardHalfW + 1.4);
    controls.setBoundary(
      new THREE.Box3(
        new THREE.Vector3(-xBound, 0.28, -2.55),
        new THREE.Vector3(xBound, 2.95, 2.85)
      )
    );
    controls.boundaryEnclosesCamera = true;
  }, [boardHalfW]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    void controls.setLookAt(
      ROOM_POSE.cx,
      ROOM_POSE.cy,
      ROOM_POSE.cz,
      ROOM_POSE.tx,
      ROOM_POSE.ty,
      ROOM_POSE.tz,
      false
    );
  }, []);

  // Smooth GSAP transition moving camera & target together
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    const curPos = new THREE.Vector3();
    const curTgt = new THREE.Vector3();
    controls.getPosition(curPos);
    controls.getTarget(curTgt);
    const currentPose: CameraPose = {
      cx: curPos.x,
      cy: curPos.y,
      cz: curPos.z,
      tx: curTgt.x,
      ty: curTgt.y,
      tz: curTgt.z,
    };
    camProxyRef.current = currentPose;

    const dest = getPoseForView(
      viewMode,
      boardScrollX,
      folderFocusPos,
      isBoardFlipped
    );
    const isHorizontalPanOnly =
      prevViewRef.current === viewMode &&
      !isBoardFlipped &&
      (viewMode === "board" || viewMode === "evidence");
    prevViewRef.current = viewMode;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const duration = reducedMotion
      ? 0
      : isHorizontalPanOnly
      ? 0.28
      : viewMode === "evidence"
      ? 0.45
      : 1.05;

    gsap.killTweensOf(camProxyRef.current);
    gsap.to(camProxyRef.current, {
      ...dest,
      duration,
      ease: isHorizontalPanOnly ? "power2.out" : "power2.inOut",
      onUpdate: () => {
        const p = camProxyRef.current;
        void controls.setLookAt(p.cx, p.cy, p.cz, p.tx, p.ty, p.tz, false);
      },
    });
  }, [viewMode, boardScrollX, folderFocusPos, isBoardFlipped]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !focusNodeTarget || !isBoardFlipped) return;
    const curPos = new THREE.Vector3();
    const curTgt = new THREE.Vector3();
    controls.getPosition(curPos);
    controls.getTarget(curTgt);
    camProxyRef.current = {
      cx: curPos.x,
      cy: curPos.y,
      cz: curPos.z,
      tx: curTgt.x,
      ty: curTgt.y,
      tz: curTgt.z,
    };
    const wx = -focusNodeTarget.x;
    const wy = 1.75 + focusNodeTarget.y;
    gsap.killTweensOf(camProxyRef.current);
    gsap.to(camProxyRef.current, {
      cx: wx,
      cy: wy,
      cz: -1.42,
      tx: wx,
      ty: wy,
      tz: -2.78,
      duration: 0.55,
      ease: "power2.out",
      onUpdate: () => {
        const p = camProxyRef.current;
        void controls.setLookAt(p.cx, p.cy, p.cz, p.tx, p.ty, p.tz, false);
      },
    });
  }, [focusNodeTarget, isBoardFlipped]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !zoomCommand) return;

    if (zoomCommand.type === "in") {
      void controls.dolly(0.45, true);
    } else if (zoomCommand.type === "out") {
      void controls.dolly(-0.45, true);
    } else if (zoomCommand.type === "reset" || zoomCommand.type === "fit") {
      const dest =
        zoomCommand.type === "reset"
          ? ROOM_POSE
          : getPoseForView(viewMode, boardScrollX, folderFocusPos, isBoardFlipped);
      const curPos = new THREE.Vector3();
      const curTgt = new THREE.Vector3();
      controls.getPosition(curPos);
      controls.getTarget(curTgt);
      camProxyRef.current = {
        cx: curPos.x,
        cy: curPos.y,
        cz: curPos.z,
        tx: curTgt.x,
        ty: curTgt.y,
        tz: curTgt.z,
      };
      gsap.killTweensOf(camProxyRef.current);
      gsap.to(camProxyRef.current, {
        ...dest,
        duration: 0.85,
        ease: "power3.inOut",
        onUpdate: () => {
          const p = camProxyRef.current;
          void controls.setLookAt(p.cx, p.cy, p.cz, p.tx, p.ty, p.tz, false);
        },
      });
    }
  }, [zoomCommand, viewMode, boardScrollX, folderFocusPos, isBoardFlipped]);

  return (
    <CameraControls
      ref={controlsRef}
      makeDefault
      enabled={enabled}
      smoothTime={0.25}
      draggingSmoothTime={0.18}
      dollySpeed={viewMode === "board" && !isBoardFlipped ? 0 : 0.85}
      truckSpeed={1.15}
      azimuthRotateSpeed={viewMode === "board" && !isBoardFlipped ? 0.25 : 0.65}
      polarRotateSpeed={viewMode === "board" && !isBoardFlipped ? 0.25 : 0.65}
      minDistance={0.75}
      maxDistance={5.2}
      maxPolarAngle={Math.PI / 2.05}
      minPolarAngle={0.12}
    />
  );
}

export function InvestigationScene({
  cases,
  activeCase,
  viewMode,
  isBoardFlipped: controlledFlipped,
  onBoardFlippedChange,
  onChangeViewpoint,
  onSelectCase,
  onScanUrl,
}: InvestigationSceneProps) {
  const [selectedNode, setSelectedNode] = useState<EvidenceNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<EvidenceEdge | null>(null);
  const [boardScrollX, setBoardScrollX] = useState<number>(0);
  const [folderFocusPos, setFolderFocusPos] = useState<
    [number, number, number] | null
  >(null);
  const [isDraggingItem, setIsDraggingItem] = useState(false);
  const [internalFlipped, setInternalFlipped] = useState(false);
  const isBoardFlipped = controlledFlipped ?? internalFlipped;
  const setBoardFlipped = (next: boolean) => {
    setInternalFlipped(next);
    onBoardFlippedChange?.(next);
  };
  const [networkFilter, setNetworkFilter] = useState<NetworkFilterKey>("all");
  const [networkSearch, setNetworkSearch] = useState("");
  const [selectedNetworkNode, setSelectedNetworkNode] = useState<NetworkNode | null>(null);
  const [selectedNetworkEdge, setSelectedNetworkEdge] = useState<NetworkEdge | null>(null);
  const [networkLayoutResetVersion, setNetworkLayoutResetVersion] = useState(0);
  const [manualRotOffset, setManualRotOffset] = useState(0);
  const [focusNodeTarget, setFocusNodeTarget] = useState<{ id: number; x: number; y: number } | null>(null);
  const [masterFolderOpen, setMasterFolderOpen] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [zoomCommand, setZoomCommand] = useState<{
    id: number;
    type: "in" | "out" | "reset" | "fit";
  } | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const boardTouchPanRef = useRef<{
    active: boolean;
    startX: number;
    startScrollX: number;
  }>({ active: false, startX: 0, startScrollX: 0 });

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  const screenshotDataUrl = useScreenshot(activeCase);

  const graph = useMemo(
    () => (activeCase ? buildCaseBoardGraph(activeCase, screenshotDataUrl) : null),
    [activeCase, screenshotDataUrl]
  );

  const boardWidth = graph?.boardWidthUnits ?? 3.6;
  const boardHalfW = (boardWidth - 0.24) / 2;
  const maxScrollX = Math.max(0, boardHalfW - 1.25);

  const networkData = useMemo(
    () =>
      activeCase
        ? buildBoardNetworkData(
            activeCase,
            cases,
            1120,
            560,
            Math.max(3.6, boardWidth) - 0.08,
            1.72
          )
        : null,
    [activeCase, cases, boardWidth]
  );

  useEffect(() => {
    setSelectedNode(null);
    setSelectedEdge(null);
    setSelectedNetworkNode(null);
    setSelectedNetworkEdge(null);
    setNetworkFilter("all");
    setNetworkSearch("");
    setManualRotOffset(0);
    setBoardScrollX(-maxScrollX);
  }, [activeCase?.id, maxScrollX]);

  useEffect(() => {
    if (viewMode === "room" || viewMode === "table") {
      setSelectedNode(null);
      setSelectedEdge(null);
      setSelectedNetworkNode(null);
      setSelectedNetworkEdge(null);
      setManualRotOffset(0);
      setBoardFlipped(false);
    }
    if (viewMode !== "table") {
      setFolderFocusPos(null);
      setMasterFolderOpen(false);
    }
  }, [viewMode]);

  const handleFlipBoard = () => {
    setSelectedNode(null);
    setSelectedEdge(null);
    setSelectedNetworkNode(null);
    setSelectedNetworkEdge(null);
    setManualRotOffset(0);
    const next = !isBoardFlipped;
    if (next) {
      setBoardScrollX(0);
    } else {
      setBoardScrollX(-maxScrollX);
    }
    setBoardFlipped(next);
    if (viewMode !== "board") {
      onChangeViewpoint("board");
    }
  };

  const handleCloseExpandedPaper = () => {
    setSelectedNode(null);
    setSelectedEdge(null);
    if (viewMode === "evidence") {
      onChangeViewpoint("board");
    }
  };

  const handleSelectEvidenceNode = (
    node: EvidenceNode,
    worldPos: [number, number, number]
  ) => {
    setSelectedEdge(null);
    setSelectedNode(node);
    const clampedX = THREE.MathUtils.clamp(worldPos[0], -maxScrollX, maxScrollX);
    setBoardScrollX(clampedX);
    onChangeViewpoint("evidence");
  };

  const handleBoardWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (
      viewMode !== "board" ||
      isBoardFlipped ||
      selectedNode !== null ||
      maxScrollX <= 0.05
    ) {
      return;
    }
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        "[data-scrollable='true'], .left-glass-dock, .right-glass-dock, .notepad-hud"
      )
    ) {
      return;
    }
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(delta) < 1) return;
    setBoardScrollX((prev) =>
      THREE.MathUtils.clamp(prev + delta * 0.0032, -maxScrollX, maxScrollX)
    );
  };

  const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      viewMode !== "board" ||
      isBoardFlipped ||
      selectedNode !== null ||
      maxScrollX <= 0.05 ||
      isDraggingItem
    ) {
      return;
    }
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        "button, a, input, [data-no-pan='true'], [data-scrollable='true'], .left-glass-dock, .right-glass-dock, .notepad-hud"
      )
    ) {
      return;
    }
    boardTouchPanRef.current = {
      active: true,
      startX: e.clientX,
      startScrollX: boardScrollX,
    };
  };

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = boardTouchPanRef.current;
    if (!pan.active || isDraggingItem || selectedNode !== null) return;
    const dx = e.clientX - pan.startX;
    if (Math.abs(dx) < 5) return;
    setBoardScrollX(
      THREE.MathUtils.clamp(pan.startScrollX - dx * 0.0035, -maxScrollX, maxScrollX)
    );
  };

  const endBoardPointerPan = () => {
    boardTouchPanRef.current.active = false;
  };

  const triggerZoom = (type: "in" | "out" | "reset" | "fit") => {
    if (type === "reset") {
      setBoardScrollX(-maxScrollX);
      onChangeViewpoint("room");
    } else if (type === "fit" && viewMode === "board") {
      setBoardScrollX(-maxScrollX);
    }
    setZoomCommand((prev) => ({ id: (prev?.id ?? 0) + 1, type }));
  };

  if (webglError) {
    return (
      <div className="webgl-fallback-box">
        <h3>3D Investigation Room Unavailable</h3>
        <p>{webglError}</p>
        <p>
          You can still inspect cases, verify evidence, and generate Section
          79(3)(b) notices using the side panels.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`room-viewport-root ${isBoardFlipped ? "board-is-flipped" : ""}`}
      onWheel={handleBoardWheel}
      onPointerDown={handleBoardPointerDown}
      onPointerMove={handleBoardPointerMove}
      onPointerUp={endBoardPointerPan}
      onPointerCancel={endBoardPointerPan}
    >
      <Canvas
        shadows="soft"
        dpr={[1, 1.5]}
        camera={{ position: [0, 1.68, 2.75], fov: 46, near: 0.05, far: 30 }}
        className="h-full w-full"
        onCreated={({ gl }) => {
          gl.domElement.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            setWebglError("WebGL rendering context was lost.");
          });
        }}
      >
        <color attach="background" args={["#0f1115"]} />
        <fog attach="fog" args={["#0f1115", 5.5, 14]} />

        <CinematicLightingController viewMode={viewMode} />

        <CameraRig
          viewMode={viewMode}
          boardScrollX={boardScrollX}
          boardHalfW={boardHalfW}
          folderFocusPos={folderFocusPos}
          isBoardFlipped={isBoardFlipped}
          focusNodeTarget={focusNodeTarget}
          zoomCommand={zoomCommand}
          enabled={!isDraggingItem && selectedNode === null}
        />

        <DeskEnvironment
          isRoomView={viewMode === "room"}
          boardWidth={viewMode === "room" ? 3.6 : boardWidth}
          hideWallBoard={Boolean(graph)}
          onClickTable={() => onChangeViewpoint("table")}
          onClickBoard={() => onChangeViewpoint("board")}
        />

        {graph && (
          <GreenBoard3D
            graph={graph}
            activeCase={activeCase}
            allCases={cases}
            isRoomView={viewMode === "room"}
            isBoardActive={viewMode === "board" || viewMode === "evidence"}
            isFlipped={isBoardFlipped}
            frameWidth={viewMode === "room" ? 3.6 : boardWidth}
            selectedNodeId={selectedNode?.id ?? null}
            expandedNodeId={selectedNode?.id ?? null}
            expandedCenterX={boardScrollX}
            selectedEdgeId={selectedEdge?.id ?? null}
            onSelectNode={handleSelectEvidenceNode}
            onSelectEdge={(edge) => {
              setSelectedNode(null);
              setSelectedEdge(edge);
            }}
            onCloseExpanded={handleCloseExpandedPaper}
            onScanUrl={onScanUrl}
            onDraggingChange={setIsDraggingItem}
            onClickBoard={() => onChangeViewpoint("board")}
            onFlipBoard={handleFlipBoard}
            onSelectCaseFromGraph={(caseItem) => {
              onSelectCase(caseItem, "board");
            }}
            manualRotOffset={manualRotOffset}
            networkData={networkData}
            networkFilter={networkFilter}
            networkSearch={networkSearch}
            selectedNetworkNodeId={selectedNetworkNode?.id ?? null}
            selectedNetworkEdgeId={selectedNetworkEdge?.id ?? null}
            networkLayoutResetVersion={networkLayoutResetVersion}
            onSelectNetworkNode={(node) => {
              setSelectedNetworkEdge(null);
              setSelectedNetworkNode(node);
            }}
            onDoubleClickNetworkNode={(node, localPos) => {
              setSelectedNetworkEdge(null);
              setSelectedNetworkNode(node);
              setFocusNodeTarget((prev) => ({
                id: (prev?.id ?? 0) + 1,
                x: localPos[0],
                y: localPos[1],
              }));
            }}
            onSelectNetworkEdge={(edge) => {
              setSelectedNetworkEdge(edge);
            }}
          />
        )}

        {/* In Room view, show a single closed Master Folder mesh on the wooden desk */}
        {viewMode === "room" && activeCase && (
          <CaseFolder3D
            key={activeCase.id}
            caseItem={activeCase}
            position={[0, 0.783, 0.7]}
            rotationY={-0.04}
            isSelected={false}
            isInteractive={true}
            onSelect={() => onChangeViewpoint("table")}
          />
        )}
      </Canvas>

      {/* Table View: Interactive Master Folder that fans out enlarged, readable case files */}
      {viewMode === "table" && (
        <div
          className="table-master-folder-stage"
          data-no-pan="true"
          onWheel={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Folder
            label={`NCRP CASE FILES (${cases.length})`}
            mode="flap"
            variant="solid"
            color="#d4a359"
            paperColor="#fffdf7"
            tabPosition="left"
            layout={cases.length > 4 ? "row" : "spread"}
            size={1.9}
            open={masterFolderOpen}
            onOpenChange={setMasterFolderOpen}
            zoomOnClick={false}
            closeOnOutsideClick={false}
            onItemClick={(_item, index) => {
              const targetCase = cases[index];
              if (!targetCase) return;
              onSelectCase(targetCase, "board");
            }}
          >
            {cases.map((c) => (
              <div key={c.id} className="folder-case-file-card">
                <div className="fcf-top">
                  <span className="fcf-id">{c.complaint_id}</span>
                  <span
                    className={`fcf-risk risk-${riskLabel(c).toLowerCase()}`}
                  >
                    {riskLabel(c)}
                  </span>
                </div>
                <div className="fcf-domain">{c.domain}</div>
                <div className="fcf-fraud">{categoryLabel(c)}</div>
                <div className="fcf-foot">
                  <span>{c.website_risk.red_flag_percentage}% risk</span>
                  <span>{c.verification.status}</span>
                </div>
              </div>
            ))}
          </Folder>
          <div className="table-master-folder-hint">
            {masterFolderOpen
              ? "Click any case file to open its Investigation Board"
              : "Click the Case Folder to fan out all case files"}
          </div>
        </div>
      )}

      {/* Crisp 1x HUD Overlays */}
      {viewMode === "table" && (
        <TableViewController
          activeCase={activeCase}
          overflowCases={[]}
          totalCases={cases.length}
          isFolderFocused={folderFocusPos !== null}
          onFitAllFolders={() => {
            setFolderFocusPos(null);
            triggerZoom("fit");
          }}
          onSelectOverflowCase={(c) => {
            setFolderFocusPos(null);
            onSelectCase(c, "table");
          }}
          onOpenBoard={() => onChangeViewpoint("board")}
        />
      )}

      <EvidencePaperController
        expandedNodeId={selectedNode?.id ?? null}
        onClose={handleCloseExpandedPaper}
      />

      {isBoardFlipped &&
        (viewMode === "board" || viewMode === "evidence") &&
        activeCase &&
        networkData && (
          <>
            <div
              className="bng3d-toolbar"
              data-no-pan="true"
              onPointerDown={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
            >
              <div className="bng3d-filters" role="tablist" aria-label="Network Graph Filters">
                {NETWORK_FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`bng3d-chip ${networkFilter === opt.key ? "active" : ""}`}
                    onClick={() => setNetworkFilter(opt.key)}
                  >
                    {opt.dot && (
                      <span className="bng3d-dot" style={{ backgroundColor: opt.dot }} />
                    )}
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="bng3d-tools">
                <label className="bng3d-search">
                  <Search size={12} />
                  <input
                    type="text"
                    value={networkSearch}
                    onChange={(e) => setNetworkSearch(e.target.value)}
                    placeholder="Search node / IP / UPI..."
                    aria-label="Search network graph nodes"
                  />
                  {networkSearch && (
                    <button
                      type="button"
                      className="bng3d-search-clear"
                      onClick={() => setNetworkSearch("")}
                      aria-label="Clear search"
                    >
                      <X size={11} />
                    </button>
                  )}
                </label>

                <label className="bng3d-rotate-slider" title="Rotate board angle">
                  <span>Angle</span>
                  <input
                    type="range"
                    min={-0.65}
                    max={0.65}
                    step={0.02}
                    value={manualRotOffset}
                    onChange={(e) => setManualRotOffset(parseFloat(e.target.value))}
                  />
                </label>

                <button
                  type="button"
                  className="bng3d-btn"
                  onClick={() => {
                    setManualRotOffset(0);
                    setNetworkLayoutResetVersion((v) => v + 1);
                    setSelectedNetworkNode(null);
                    setSelectedNetworkEdge(null);
                    triggerZoom("fit");
                  }}
                  title="Reset node layout and fit all nodes"
                >
                  <RefreshCw size={12} />
                  <span>Fit All</span>
                </button>

                <button
                  type="button"
                  className="bng3d-btn bng3d-btn-primary"
                  onClick={handleFlipBoard}
                  title="Rotate back to Evidence Board"
                >
                  <RotateCw size={12} />
                  <span>Back to Evidence Board</span>
                </button>
              </div>
            </div>

            {selectedNetworkEdge && (
              <div className="bng3d-edge-toast" data-no-pan="true">
                <span
                  className="bng3d-dot"
                  style={{ backgroundColor: selectedNetworkEdge.color }}
                />
                <strong>{selectedNetworkEdge.relationType}</strong>
                <span className={`bng3d-sev sev-${selectedNetworkEdge.severity}`}>
                  {selectedNetworkEdge.severity}
                </span>
                {selectedNetworkEdge.evidence && (
                  <span className="bng3d-edge-ev">{selectedNetworkEdge.evidence}</span>
                )}
                <button
                  type="button"
                  className="bng3d-close-x"
                  onClick={() => setSelectedNetworkEdge(null)}
                  aria-label="Close relationship detail"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            {selectedNetworkNode && (
              <aside
                className="bng3d-evidence-paper"
                data-no-pan="true"
                onPointerDown={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
              >
                <div className="bng3d-ep-head">
                  <div className="bng3d-ep-title-row">
                    <span
                      className="bng3d-dot"
                      style={{ backgroundColor: selectedNetworkNode.color }}
                    />
                    <span className="bng3d-ep-cat">
                      {selectedNetworkNode.category.toUpperCase()}
                    </span>
                    <span className="bng3d-ep-src">
                      {networkData.sourceMode === "backend_json"
                        ? "board_nodes"
                        : selectedNetworkNode.sourceRef ?? "Extracted Evidence"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="bng3d-close-x"
                    onClick={() => setSelectedNetworkNode(null)}
                    aria-label="Close evidence paper"
                  >
                    <X size={14} />
                  </button>
                </div>

                <h4 className="bng3d-ep-label mono">{selectedNetworkNode.label}</h4>
                {selectedNetworkNode.sublabel && (
                  <div className="bng3d-ep-sub">{selectedNetworkNode.sublabel}</div>
                )}

                <div className="bng3d-ep-grid">
                  {selectedNetworkNode.details.map((d) => (
                    <div key={d.label} className="bng3d-ep-row">
                      <span className="bng3d-ep-k">{d.label}</span>
                      <span className={`bng3d-ep-v ${d.mono ? "mono" : ""}`}>
                        {d.value}
                      </span>
                    </div>
                  ))}
                </div>

                {selectedNetworkNode.caseId &&
                  selectedNetworkNode.caseId !== activeCase.id && (
                    <button
                      type="button"
                      className="bng3d-btn bng3d-btn-primary"
                      style={{ marginTop: 10, width: "100%", justifyContent: "center" }}
                      onClick={() => {
                        const target = cases.find(
                          (c) => c.id === selectedNetworkNode.caseId
                        );
                        if (target) {
                          setBoardFlipped(false);
                          setSelectedNetworkNode(null);
                          onSelectCase(target, "board");
                        }
                      }}
                    >
                      <ExternalLink size={12} />
                      <span>Open Related Case Board</span>
                    </button>
                  )}

                <div className="bng3d-ep-hint">
                  Drag nodes directly on the board · Double-click a node to zoom in
                </div>
              </aside>
            )}
          </>
        )}

      {viewMode === "board" &&
        !isBoardFlipped &&
        selectedNode === null &&
        maxScrollX > 0.05 &&
        graph && (
        <div
          className="board-horizontal-nav"
          data-no-pan="true"
          aria-label="Horizontal Investigation Board Navigation"
        >
          <button
            type="button"
            className="bhn-arrow"
            disabled={boardScrollX <= -maxScrollX + 0.02}
            onClick={() =>
              setBoardScrollX((prev) =>
                THREE.MathUtils.clamp(prev - 0.95, -maxScrollX, maxScrollX)
              )
            }
            title="Scroll Board Left"
            aria-label="Scroll Board Left"
          >
            <ChevronLeft size={16} />
          </button>

          <div
            className="bhn-minimap"
            role="slider"
            aria-label="Board Horizontal Position"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(
              ((boardScrollX + maxScrollX) / (2 * maxScrollX)) * 100
            )}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = THREE.MathUtils.clamp(
                (e.clientX - rect.left) / Math.max(1, rect.width),
                0,
                1
              );
              setBoardScrollX(-maxScrollX + ratio * (2 * maxScrollX));
            }}
          >
            {graph.nodes.map((n) => (
              <span
                key={n.id}
                className="bhn-dot"
                style={{
                  left: `${n.xPct}%`,
                  top: `${n.yPct}%`,
                }}
              />
            ))}
            <span
              className="bhn-viewport-box"
              style={{
                width: `${Math.max(18, (2.5 / boardWidth) * 100)}%`,
                left: `${
                  ((boardScrollX + boardHalfW) / (2 * boardHalfW)) * 100
                }%`,
              }}
            />
          </div>

          <button
            type="button"
            className="bhn-arrow"
            disabled={boardScrollX >= maxScrollX - 0.02}
            onClick={() =>
              setBoardScrollX((prev) =>
                THREE.MathUtils.clamp(prev + 0.95, -maxScrollX, maxScrollX)
              )
            }
            title="Scroll Board Right"
            aria-label="Scroll Board Right"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      <InvestigationNavigation
        viewpoint={viewMode}
        zoomScale={1}
        isBoardFlipped={isBoardFlipped}
        onSetViewpoint={(vp) => onChangeViewpoint(vp)}
        onFlipBoard={handleFlipBoard}
        onZoomIn={() => triggerZoom("in")}
        onZoomOut={() => triggerZoom("out")}
        onFitView={() => triggerZoom("fit")}
        onResetView={() => triggerZoom("reset")}
      />
    </div>
  );
}
