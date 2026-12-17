import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { CameraControls } from "@react-three/drei";
import * as THREE from "three";
import gsap from "gsap";
import type { CaseRecord } from "../types/kavalan";
import type {
  EvidenceEdge,
  EvidenceNode,
  RoomViewpoint,
} from "../types/investigationRoom";
import { buildCaseBoardGraph } from "../services/boardGraphBuilder";
import { DeskEnvironment } from "./DeskEnvironment";
import { CaseFolder3D } from "./CaseFolder3D";
import {
  BOARD_ORIGIN,
  GreenBoard3D,
  pctToBoardXY,
} from "./GreenBoard3D";
import { CinematicLightingController } from "./lighting/CinematicLightingController";
import { TableViewController } from "../components/room/TableViewController";
import { EvidenceInspectionPanel } from "../components/room/EvidenceInspectionPanel";
import { InvestigationNavigation } from "../components/room/InvestigationNavigation";
import { Folder } from "../components/Folder/Folder";

export type ViewMode = RoomViewpoint;

interface InvestigationSceneProps {
  cases: CaseRecord[];
  activeCase: CaseRecord | null;
  viewMode: RoomViewpoint;
  onChangeViewpoint: (vp: RoomViewpoint) => void;
  onSelectCase: (caseItem: CaseRecord, nextViewpoint?: RoomViewpoint) => void;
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
  cz: -0.35,
  tx: 0,
  ty: 1.75,
  tz: -2.86,
};

function getPoseForView(
  viewMode: RoomViewpoint,
  focusWorldPos: [number, number, number] | null,
  folderFocusPos: [number, number, number] | null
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
  if (viewMode === "board") return BOARD_POSE;
  if (viewMode === "evidence" && focusWorldPos) {
    return {
      cx: focusWorldPos[0],
      cy: focusWorldPos[1],
      cz: -1.82,
      tx: focusWorldPos[0],
      ty: focusWorldPos[1],
      tz: -2.86,
    };
  }
  return ROOM_POSE;
}

function CameraRig({
  viewMode,
  focusWorldPos,
  folderFocusPos,
  zoomCommand,
  enabled,
}: {
  viewMode: RoomViewpoint;
  focusWorldPos: [number, number, number] | null;
  folderFocusPos: [number, number, number] | null;
  zoomCommand: { id: number; type: "in" | "out" | "reset" | "fit" } | null;
  enabled: boolean;
}) {
  const controlsRef = useRef<CameraControls>(null);
  const camProxyRef = useRef<CameraPose>({ ...ROOM_POSE });
  const savedBoardPoseRef = useRef<CameraPose | null>(null);
  const prevViewRef = useRef<RoomViewpoint>(viewMode);

  // Clamp camera inside the 8m x 6m x 3.2m room
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.setBoundary(
      new THREE.Box3(
        new THREE.Vector3(-3.6, 0.28, -2.55),
        new THREE.Vector3(3.6, 2.95, 2.85)
      )
    );
    controls.boundaryEnclosesCamera = true;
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

    // Save board camera pose before zooming into an evidence card
    if (viewMode === "evidence" && prevViewRef.current === "board") {
      savedBoardPoseRef.current = { ...currentPose };
    }

    let dest = getPoseForView(viewMode, focusWorldPos, folderFocusPos);
    if (
      viewMode === "board" &&
      prevViewRef.current === "evidence" &&
      savedBoardPoseRef.current
    ) {
      dest = savedBoardPoseRef.current;
      savedBoardPoseRef.current = null;
    }
    prevViewRef.current = viewMode;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const duration = reducedMotion
      ? 0
      : viewMode === "evidence"
      ? 0.65
      : 1.15;

    gsap.killTweensOf(camProxyRef.current);
    gsap.to(camProxyRef.current, {
      ...dest,
      duration,
      ease: "power2.inOut",
      onUpdate: () => {
        const p = camProxyRef.current;
        void controls.setLookAt(p.cx, p.cy, p.cz, p.tx, p.ty, p.tz, false);
      },
    });
  }, [viewMode, focusWorldPos, folderFocusPos]);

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
          : getPoseForView(viewMode, focusWorldPos, folderFocusPos);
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
        duration: 1.0,
        ease: "power3.inOut",
        onUpdate: () => {
          const p = camProxyRef.current;
          void controls.setLookAt(p.cx, p.cy, p.cz, p.tx, p.ty, p.tz, false);
        },
      });
    }
  }, [zoomCommand, viewMode, focusWorldPos, folderFocusPos]);

  return (
    <CameraControls
      ref={controlsRef}
      makeDefault
      enabled={enabled}
      smoothTime={0.28}
      draggingSmoothTime={0.2}
      dollySpeed={0.85}
      truckSpeed={1.15}
      azimuthRotateSpeed={0.65}
      polarRotateSpeed={0.65}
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
  onChangeViewpoint,
  onSelectCase,
}: InvestigationSceneProps) {
  const [selectedNode, setSelectedNode] = useState<EvidenceNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<EvidenceEdge | null>(null);
  const [focusWorldPos, setFocusWorldPos] = useState<
    [number, number, number] | null
  >(null);
  const [folderFocusPos, setFolderFocusPos] = useState<
    [number, number, number] | null
  >(null);
  const [isDraggingItem, setIsDraggingItem] = useState(false);
  const [masterFolderOpen, setMasterFolderOpen] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [zoomCommand, setZoomCommand] = useState<{
    id: number;
    type: "in" | "out" | "reset" | "fit";
  } | null>(null);
  const transitionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  const graph = useMemo(
    () => (activeCase ? buildCaseBoardGraph(activeCase) : null),
    [activeCase]
  );

  useEffect(() => {
    setSelectedNode(null);
    setSelectedEdge(null);
    setFocusWorldPos(null);
  }, [activeCase?.id]);

  useEffect(() => {
    if (viewMode === "room" || viewMode === "table") {
      setSelectedNode(null);
      setSelectedEdge(null);
      setFocusWorldPos(null);
    }
    if (viewMode !== "table") {
      setFolderFocusPos(null);
      setMasterFolderOpen(false);
    }
  }, [viewMode]);

  // All cases are placed inside the single Master Folder without any cap

  const handleSelectEvidenceNode = (
    node: EvidenceNode,
    worldPos: [number, number, number]
  ) => {
    setSelectedEdge(null);
    setSelectedNode(node);
    setFocusWorldPos(worldPos);
    onChangeViewpoint("evidence");
  };

  const triggerZoom = (type: "in" | "out" | "reset" | "fit") => {
    if (type === "reset") {
      onChangeViewpoint("room");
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
    <div className="room-viewport-root">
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
          focusWorldPos={focusWorldPos}
          folderFocusPos={folderFocusPos}
          zoomCommand={zoomCommand}
          enabled={!isDraggingItem}
        />

        <DeskEnvironment
          isRoomView={viewMode === "room"}
          onClickTable={() => onChangeViewpoint("table")}
          onClickBoard={() => onChangeViewpoint("board")}
        />

        {graph && (
          <GreenBoard3D
            graph={graph}
            isBoardActive={viewMode === "board" || viewMode === "evidence"}
            selectedNodeId={selectedNode?.id ?? null}
            selectedEdgeId={selectedEdge?.id ?? null}
            onSelectNode={handleSelectEvidenceNode}
            onSelectEdge={(edge) => {
              setSelectedNode(null);
              setSelectedEdge(edge);
            }}
            onDraggingChange={setIsDraggingItem}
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

      {/* Table View: Single Interactive Master Folder that fans out all cases when clicked */}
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
            size={1.25}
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
                    className={`fcf-risk risk-${c.website_risk.risk_level.toLowerCase()}`}
                  >
                    {c.website_risk.risk_level}
                  </span>
                </div>
                <div className="fcf-domain">{c.domain}</div>
                <div className="fcf-fraud">{c.website_risk.fraud_type}</div>
                <div className="fcf-lines">
                  <span className="fcf-line" style={{ width: "90%" }} />
                  <span className="fcf-line" style={{ width: "72%" }} />
                </div>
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

      {graph && (viewMode === "board" || viewMode === "evidence") && (
        <EvidenceInspectionPanel
          graph={graph}
          selectedNode={selectedNode}
          selectedEdge={selectedEdge}
          onSelectNode={(node) => {
            setSelectedEdge(null);
            setSelectedNode(node);
            const [bx, by] = pctToBoardXY(node.xPct, node.yPct);
            setFocusWorldPos([
              BOARD_ORIGIN[0] + bx,
              BOARD_ORIGIN[1] + by,
              BOARD_ORIGIN[2],
            ]);
            onChangeViewpoint("evidence");
          }}
          onClose={() => {
            setSelectedNode(null);
            setSelectedEdge(null);
            setFocusWorldPos(null);
            if (viewMode === "evidence") {
              onChangeViewpoint("board");
            }
          }}
        />
      )}

      <InvestigationNavigation
        viewpoint={viewMode}
        zoomScale={1}
        onSetViewpoint={(vp) => onChangeViewpoint(vp)}
        onZoomIn={() => triggerZoom("in")}
        onZoomOut={() => triggerZoom("out")}
        onFitView={() => triggerZoom("fit")}
        onResetView={() => triggerZoom("reset")}
      />
    </div>
  );
}
