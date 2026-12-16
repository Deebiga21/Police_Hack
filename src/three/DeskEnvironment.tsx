import { useMemo, useState } from "react";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { CaseRecord } from "../types/kavalan";

export interface DeskDocumentItem {
  id: string;
  title: string;
  subtitle: string;
  kind: "folder" | "complaint" | "notes" | "envelope" | "transactions" | "report";
  lines: string[];
  caseId: string;
}

interface DeskEnvironmentProps {
  activeCase: CaseRecord | null;
  isDeskInteractive: boolean;
  onOpenDeskDoc: (doc: DeskDocumentItem) => void;
}

function createWoodTexture(baseHex = "#442817"): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 120; i++) {
      const y = (i / 120) * 512;
      const alpha = 0.045 + (i % 5) * 0.018;
      ctx.strokeStyle =
        i % 2 === 0 ? `rgba(18,9,3,${alpha})` : `rgba(116,72,38,${alpha})`;
      ctx.lineWidth = 1.4 + (i % 4);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(
        170,
        y + Math.sin(i) * 8,
        340,
        y - Math.cos(i) * 8,
        512,
        y + (i % 3) * 2
      );
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  return texture;
}

function createWallPlasterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#12151a";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      const x = (i * 73) % 256;
      const y = (i * 137) % 256;
      const shade = i % 2 === 0 ? "rgba(255,255,255,0.018)" : "rgba(0,0,0,0.16)";
      ctx.fillStyle = shade;
      ctx.fillRect(x, y, 3 + (i % 4), 3 + (i % 3));
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  return tex;
}

function createGreenBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#10281d";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 650; i++) {
      const x = (i * 53) % 256;
      const y = (i * 97) % 256;
      ctx.fillStyle =
        i % 2 === 0 ? "rgba(255,255,255,0.014)" : "rgba(0,0,0,0.12)";
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

function FolderStack({
  position,
  rotationY = 0,
  count = 4,
}: {
  position: [number, number, number];
  rotationY?: number;
  count?: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {Array.from({ length: count }).map((_, idx) => (
        <group
          key={idx}
          position={[
            ((idx % 2) - 0.5) * 0.04,
            0.016 + idx * 0.032,
            ((idx % 3) - 1) * 0.02,
          ]}
          rotation={[0, ((idx % 3) - 1) * 0.07, 0]}
        >
          <mesh castShadow receiveShadow>
            <boxGeometry args={[1.28, 0.026, 0.92]} />
            <meshStandardMaterial
              color={idx % 2 === 0 ? "#b89056" : "#caa369"}
              roughness={0.86}
            />
          </mesh>
          <mesh position={[-0.36, 0.004, -0.49]}>
            <boxGeometry args={[0.42, 0.018, 0.08]} />
            <meshStandardMaterial color="#d4b37c" roughness={0.84} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function DeskPen({
  position,
  rotationY,
  color,
}: {
  position: [number, number, number];
  rotationY: number;
  color: string;
}) {
  return (
    <group position={position} rotation={[0, rotationY, Math.PI / 2]}>
      <mesh castShadow>
        <cylinderGeometry args={[0.022, 0.022, 0.68, 12]} />
        <meshStandardMaterial color={color} roughness={0.35} metalness={0.35} />
      </mesh>
      <mesh position={[0, 0.37, 0]}>
        <coneGeometry args={[0.022, 0.09, 12]} />
        <meshStandardMaterial color="#d4af37" roughness={0.25} metalness={0.8} />
      </mesh>
    </group>
  );
}

function PaperClip({
  position,
  rotationY = 0,
}: {
  position: [number, number, number];
  rotationY?: number;
}) {
  return (
    <mesh position={position} rotation={[Math.PI / 2, 0, rotationY]} castShadow>
      <torusGeometry args={[0.04, 0.006, 8, 18]} />
      <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.25} />
    </mesh>
  );
}

function DynamicDeskDocument({
  doc,
  position,
  rotationY,
  isInteractive,
  onOpen,
}: {
  doc: DeskDocumentItem;
  position: [number, number, number];
  rotationY: number;
  isInteractive: boolean;
  onOpen: (doc: DeskDocumentItem) => void;
}) {
  const [hovered, setHovered] = useState(false);

  const colorMap: Record<DeskDocumentItem["kind"], string> = {
    folder: "#c8a165",
    complaint: "#f1efe7",
    notes: "#fef9c3",
    envelope: "#b4834b",
    transactions: "#e2e8f0",
    report: "#f8fafc",
  };

  const dims: [number, number, number] =
    doc.kind === "folder"
      ? [1.32, 0.032, 0.96]
      : doc.kind === "envelope"
      ? [1.18, 0.02, 0.78]
      : [0.96, 0.012, 1.18];

  return (
    <group
      position={[position[0], position[1] + (hovered ? 0.025 : 0), position[2]]}
      rotation={[0, rotationY, 0]}
      onClick={(e) => {
        if (!isInteractive) return;
        e.stopPropagation();
        onOpen(doc);
      }}
      onPointerOver={(e) => {
        if (!isInteractive) return;
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = "auto";
      }}
    >
      <mesh castShadow receiveShadow>
        <boxGeometry args={dims} />
        <meshStandardMaterial
          color={colorMap[doc.kind]}
          emissive={hovered ? "#f59e0b" : "#000000"}
          emissiveIntensity={hovered ? 0.2 : 0}
          roughness={0.86}
        />
      </mesh>

      {/* Open file inner sheet for main folder */}
      {doc.kind === "folder" && (
        <mesh position={[0.05, 0.02, 0.02]} rotation={[0, 0.06, 0]} receiveShadow>
          <boxGeometry args={[1.1, 0.008, 0.84]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.9} />
        </mesh>
      )}

      <Html
        transform
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, dims[1] / 2 + 0.012, 0]}
        scale={0.14}
        style={{ pointerEvents: "none", userSelect: "none" }}
      >
        <div className={`desk-doc-label desk-doc-${doc.kind}`}>
          <div className="desk-doc-title">{doc.title}</div>
          <div className="desk-doc-sub">{doc.subtitle}</div>
        </div>
      </Html>
    </group>
  );
}

export function DeskEnvironment({
  activeCase,
  isDeskInteractive,
  onOpenDeskDoc,
}: DeskEnvironmentProps) {
  const deskWood = useMemo(() => createWoodTexture("#3b2212"), []);
  const frameWood = useMemo(() => createWoodTexture("#4c2f1b"), []);
  const wallTexture = useMemo(() => createWallPlasterTexture(), []);
  const greenBoardTexture = useMemo(() => createGreenBoardTexture(), []);

  // Dynamically generate desk documents from the active case (never invented)
  const deskDocs = useMemo<DeskDocumentItem[]>(() => {
    if (!activeCase) return [];
    const docs: DeskDocumentItem[] = [
      {
        id: `desk-folder-${activeCase.id}`,
        title: `CASE FILE: ${activeCase.complaint_id}`,
        subtitle: activeCase.domain,
        kind: "folder",
        caseId: activeCase.id,
        lines: [
          `Category: ${activeCase.website_risk.website_type}`,
          `Fraud Type: ${activeCase.website_risk.fraud_type}`,
          `Risk: ${activeCase.website_risk.risk_level} (${activeCase.website_risk.red_flag_percentage}%)`,
          `Verification: ${activeCase.verification.status}`,
        ],
      },
      {
        id: `desk-complaint-${activeCase.id}`,
        title: "NCRP COMPLAINT",
        subtitle: activeCase.complaint_id,
        kind: "complaint",
        caseId: activeCase.id,
        lines: [
          `Reported URL: ${activeCase.raw_url}`,
          `Final URL: ${activeCase.final_url}`,
          activeCase.narration_excerpt ??
            activeCase.capture.visible_text_excerpt ??
            "No narration excerpt recorded.",
        ],
      },
      {
        id: `desk-notes-${activeCase.id}`,
        title: "INVESTIGATION NOTES",
        subtitle: activeCase.intel_status,
        kind: "notes",
        caseId: activeCase.id,
        lines: [
          `Blacklist: ${activeCase.blacklist_status}${
            activeCase.blacklist_source ? ` (${activeCase.blacklist_source})` : ""
          }`,
          `AI Confidence: ${Math.round(activeCase.website_risk.ai_confidence * 100)}% (Advisory)`,
          ...activeCase.website_risk.website_red_flags
            .slice(0, 2)
            .map((f) => `• ${f.label}`),
        ],
      },
      {
        id: `desk-envelope-${activeCase.id}`,
        title: "EVIDENCE ENVELOPE",
        subtitle: activeCase.capture.screenshot_sha256
          ? `SHA256 ${activeCase.capture.screenshot_sha256.slice(0, 10)}…`
          : activeCase.capture.status,
        kind: "envelope",
        caseId: activeCase.id,
        lines: [
          `Capture Status: ${activeCase.capture.status}`,
          `HTTP Status: ${activeCase.capture.http_status ?? "N/A"}`,
          `SHA-256: ${activeCase.capture.screenshot_sha256 ?? "Not captured"}`,
          `Captured At: ${activeCase.capture.captured_at}`,
        ],
      },
    ];

    if (
      (activeCase.transactions && activeCase.transactions.length > 0) ||
      activeCase.payment_intel.upi_ids.length > 0
    ) {
      docs.push({
        id: `desk-txn-${activeCase.id}`,
        title: "TRANSACTION SHEET",
        subtitle:
          activeCase.payment_intel.upi_ids[0] ??
          `${activeCase.transactions?.length ?? 0} records`,
        kind: "transactions",
        caseId: activeCase.id,
        lines: [
          `Modes: ${activeCase.payment_intel.modes.join(", ") || "N/A"}`,
          `Gateway: ${activeCase.payment_intel.gateway ?? "Direct / None"}`,
          `Payment Risk: ${activeCase.payment_intel.payment_risk_score}%`,
          ...(activeCase.transactions ?? []).map(
            (t) => `UTR ${t.utr_ref}: ₹${t.amount_inr.toLocaleString("en-IN")} → ${t.upi_id}`
          ),
        ],
      });
    } else if (activeCase.apk_evidence) {
      docs.push({
        id: `desk-report-${activeCase.id}`,
        title: "APK FORENSIC REPORT",
        subtitle: activeCase.apk_evidence.filename,
        kind: "report",
        caseId: activeCase.id,
        lines: [
          `Package: ${activeCase.apk_evidence.package_name}`,
          `SHA-256: ${activeCase.apk_evidence.sha256}`,
          `Download URL: ${activeCase.apk_evidence.download_url}`,
          `Permissions: ${activeCase.apk_evidence.permissions_flagged.join(", ")}`,
        ],
      });
    } else {
      docs.push({
        id: `desk-report-${activeCase.id}`,
        title: "URL ANALYSIS REPORT",
        subtitle: activeCase.domain,
        kind: "report",
        caseId: activeCase.id,
        lines: [
          `Registrar: ${activeCase.domain_intel.registrar ?? "Unknown"}`,
          `Domain Age: ${activeCase.domain_intel.domain_age_days ?? "?"} days`,
          `IPs: ${activeCase.domain_intel.resolved_ips.join(", ") || "None"}`,
          `SSL: ${activeCase.domain_intel.ssl_issuer ?? "None"}`,
        ],
      });
    }

    return docs;
  }, [activeCase]);

  const docPositions: Array<{ pos: [number, number, number]; rot: number }> = [
    { pos: [-2.15, 0.02, 2.35], rot: 0.08 },
    { pos: [-0.7, 0.015, 2.45], rot: -0.06 },
    { pos: [0.65, 0.015, 2.38], rot: 0.12 },
    { pos: [2.05, 0.018, 2.42], rot: -0.1 },
    { pos: [3.25, 0.015, 1.9], rot: -0.16 },
  ];

  return (
    <group>
      {/* Overhead Industrial Pendant Lamp */}
      <group position={[0, 5.45, -0.35]}>
        <mesh position={[0, 1.35, 0]}>
          <cylinderGeometry args={[0.02, 0.02, 2.7, 10]} />
          <meshStandardMaterial color="#18181b" roughness={0.8} />
        </mesh>
        <mesh castShadow position={[0, 0, 0]}>
          <coneGeometry args={[0.62, 0.42, 28, 1, true]} />
          <meshStandardMaterial
            color="#27272a"
            roughness={0.45}
            metalness={0.75}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh position={[0, 0.22, 0]}>
          <cylinderGeometry args={[0.1, 0.14, 0.12, 16]} />
          <meshStandardMaterial color="#3f3f46" roughness={0.4} metalness={0.8} />
        </mesh>
        <mesh position={[0, -0.1, 0]}>
          <sphereGeometry args={[0.11, 16, 16]} />
          <meshStandardMaterial
            color="#fef3c7"
            emissive="#f59e0b"
            emissiveIntensity={2.6}
            roughness={0.2}
          />
        </mesh>
        {/* Focused warm spotlight falling on the centre of the pinboard and wooden table */}
        <spotLight
          castShadow
          position={[0, -0.12, 0]}
          angle={0.76}
          penumbra={0.68}
          intensity={42}
          distance={17}
          color="#ffdfb0"
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
        />
      </group>

      {/* Rustic Dark-Wood Investigator's Desk */}
      <mesh receiveShadow position={[0, -0.16, 0.85]}>
        <boxGeometry args={[13.2, 0.32, 7.2]} />
        <meshStandardMaterial map={deskWood} roughness={0.72} metalness={0.08} />
      </mesh>

      {/* Dark Leather Desk Blotter */}
      <mesh receiveShadow position={[0, 0.004, 0.85]}>
        <boxGeometry args={[8.6, 0.008, 4.3]} />
        <meshStandardMaterial color="#141a22" roughness={0.92} metalness={0.04} />
      </mesh>

      {/* Brass front trim */}
      <mesh position={[0, -0.02, 4.46]}>
        <boxGeometry args={[13.2, 0.04, 0.04]} />
        <meshStandardMaterial color="#8c6d3f" roughness={0.38} metalness={0.7} />
      </mesh>

      {/* Static Reference Stacks of Manila CASE FILE Folders on Desk Edges */}
      <FolderStack position={[-4.95, 0, 1.35]} rotationY={0.18} count={5} />
      <FolderStack position={[-4.65, 0, -0.55]} rotationY={-0.12} count={3} />
      <FolderStack position={[4.85, 0, 1.05]} rotationY={-0.22} count={4} />

      {/* Dynamic Case Documents on the Desk */}
      {deskDocs.map((doc, idx) => {
        const slot = docPositions[idx % docPositions.length];
        return (
          <DynamicDeskDocument
            key={doc.id}
            doc={doc}
            position={slot.pos}
            rotationY={slot.rot}
            isInteractive={isDeskInteractive}
            onOpen={onOpenDeskDoc}
          />
        );
      })}

      {/* Pens and Paper Clips */}
      <DeskPen position={[-2.95, 0.024, 2.55]} rotationY={0.42} color="#1e3a8a" />
      <DeskPen position={[2.85, 0.024, 2.25]} rotationY={-0.55} color="#7f1d1d" />
      <DeskPen position={[3.08, 0.024, 2.48]} rotationY={-0.32} color="#18181b" />
      <PaperClip position={[-1.4, 0.012, 2.65]} rotationY={0.3} />
      <PaperClip position={[1.45, 0.012, 2.72]} rotationY={-0.45} />

      {/* Dark Green Pinboard Framed in Weathered Wood */}
      <group position={[0, 2.85, -2.65]}>
        <mesh receiveShadow>
          <boxGeometry args={[8.9, 4.65, 0.12]} />
          <meshStandardMaterial
            map={greenBoardTexture}
            color="#133325"
            roughness={0.93}
            metalness={0.02}
          />
        </mesh>

        {/* Weathered brown wood frame */}
        <mesh castShadow receiveShadow position={[0, 2.41, 0.06]}>
          <boxGeometry args={[9.28, 0.22, 0.24]} />
          <meshStandardMaterial map={frameWood} roughness={0.78} />
        </mesh>
        <mesh castShadow receiveShadow position={[0, -2.41, 0.1]}>
          <boxGeometry args={[9.28, 0.22, 0.34]} />
          <meshStandardMaterial map={frameWood} roughness={0.78} />
        </mesh>
        <mesh castShadow receiveShadow position={[-4.54, 0, 0.06]}>
          <boxGeometry args={[0.22, 4.65, 0.24]} />
          <meshStandardMaterial map={frameWood} roughness={0.78} />
        </mesh>
        <mesh castShadow receiveShadow position={[4.54, 0, 0.06]}>
          <boxGeometry args={[0.22, 4.65, 0.24]} />
          <meshStandardMaterial map={frameWood} roughness={0.78} />
        </mesh>
      </group>

      {/* Dark Charcoal Investigation Room Walls & Wainscoting Rail */}
      <mesh receiveShadow position={[0, 3.5, -2.95]}>
        <planeGeometry args={[26, 14]} />
        <meshStandardMaterial map={wallTexture} color="#181c22" roughness={0.95} />
      </mesh>
      {/* Left & Right Side Walls */}
      <mesh receiveShadow position={[-8.8, 3.5, 1.5]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[14, 14]} />
        <meshStandardMaterial map={wallTexture} color="#14171d" roughness={0.96} />
      </mesh>
      <mesh receiveShadow position={[8.8, 3.5, 1.5]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[14, 14]} />
        <meshStandardMaterial map={wallTexture} color="#14171d" roughness={0.96} />
      </mesh>
      {/* Horizontal Wooden Chair-Rail / Molding */}
      <mesh position={[0, 1.35, -2.88]}>
        <boxGeometry args={[20, 0.14, 0.1]} />
        <meshStandardMaterial map={frameWood} roughness={0.85} />
      </mesh>
    </group>
  );
}
