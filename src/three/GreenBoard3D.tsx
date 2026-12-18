import { useMemo, useState } from "react";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { CaseRecord } from "../types/kavalan";
import { getGradCamPreviewUrl } from "../mocks/mockCases";

interface GreenBoard3DProps {
  activeCase: CaseRecord;
  isBoardView: boolean;
}

interface PinNode {
  id: string;
  kind: "anchor" | "polaroid" | "sticky-yellow" | "sticky-pink" | "tag";
  pos: [number, number, number];
  rotZ: number;
  pinColor: string;
  title: string;
  subtitle: string;
  tooltip: string;
  imageUrl?: string;
}

interface StringLink {
  id: string;
  from: string;
  to: string;
  strength: number; // 1..3
}

function RedStringTube({
  start,
  end,
  thickness,
  highlighted,
}: {
  start: [number, number, number];
  end: [number, number, number];
  thickness: number;
  highlighted: boolean;
}) {
  const geometry = useMemo(() => {
    const p1 = new THREE.Vector3(start[0], start[1], start[2] + 0.04);
    const p2 = new THREE.Vector3(end[0], end[1], end[2] + 0.04);
    const curve = new THREE.LineCurve3(p1, p2);
    return new THREE.TubeGeometry(curve, 8, thickness, 6, false);
  }, [start, end, thickness]);

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial
        color={highlighted ? "#f87171" : "#dc2626"}
        emissive={highlighted ? "#ef4444" : "#7f1d1d"}
        emissiveIntensity={highlighted ? 1.4 : 0.25}
        roughness={0.55}
      />
    </mesh>
  );
}

export function GreenBoard3D({ activeCase, isBoardView }: GreenBoard3DProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pinnedTooltipId, setPinnedTooltipId] = useState<string | null>(null);

  const activeNodeId = pinnedTooltipId ?? hoveredId;

  const { nodes, links } = useMemo(() => {
    const gradCamUrl = getGradCamPreviewUrl(activeCase);
    const firstRelated = activeCase.related_domains[0];
    const secondRelated = activeCase.related_domains[1];
    const sharedIp = activeCase.domain_intel.resolved_ips[0] ?? "Not available";
    const upi = activeCase.payment_intel.upi_ids[0] ?? "Not available";

    const boardNodes: PinNode[] = [
      {
        id: "anchor",
        kind: "anchor",
        pos: [0, 0.1, 0.02],
        rotZ: -0.02,
        pinColor: "#ef4444",
        title: activeCase.complaint_id,
        subtitle: activeCase.domain,
        tooltip: `CRITICAL LINK: ${activeCase.complaint_id} (${activeCase.website_risk.risk_level} ${activeCase.website_risk.red_flag_percentage}%)`,
      },
      {
        id: "polaroid-capture",
        kind: "polaroid",
        pos: [-2.35, 0.72, 0.02],
        rotZ: 0.06,
        pinColor: "#38bdf8",
        title: "PASSIVE CAPTURE",
        subtitle: activeCase.capture.status,
        tooltip: `EVIDENCE SNAPSHOT: ${activeCase.capture.page_title ?? activeCase.domain}`,
        imageUrl: activeCase.capture.screenshot_path ?? gradCamUrl,
      },
      {
        id: "polaroid-gradcam",
        kind: "polaroid",
        pos: [2.3, 0.68, 0.02],
        rotZ: -0.05,
        pinColor: "#f59e0b",
        title: "GRAD-CAM SALIENCY",
        subtitle: `${Math.round(activeCase.website_risk.ai_confidence * 100)}% AI Conf`,
        tooltip: `GRAD-CAM HEATMAP: ${activeCase.website_risk.fraud_type}`,
        imageUrl: gradCamUrl,
      },
      {
        id: "sticky-ip",
        kind: "sticky-yellow",
        pos: [-1.35, -0.95, 0.02],
        rotZ: -0.04,
        pinColor: "#ef4444",
        title: firstRelated
          ? `${firstRelated.relation_type.toUpperCase()} DETECTED`
          : "SHARED IP DETECTED",
        subtitle: firstRelated ? firstRelated.domain : sharedIp,
        tooltip: `CRITICAL LINK: ${activeCase.complaint_id} → ${
          firstRelated ? firstRelated.domain : sharedIp
        }`,
      },
      {
        id: "sticky-risk",
        kind: "sticky-pink",
        pos: [1.35, -0.92, 0.02],
        rotZ: 0.05,
        pinColor: "#ec4899",
        title: `RISK ${activeCase.website_risk.red_flag_percentage}%`,
        subtitle:
          activeCase.verification.status === "Confirmed"
            ? "SEC. 79(3)(b) READY"
            : "SEC. 79(3)(b) EVIDENCE",
        tooltip: `LEGAL ACTION: ${activeCase.verification.action_recommended} (${activeCase.verification.status})`,
      },
      {
        id: "sticky-redirect",
        kind: "sticky-yellow",
        pos: [0, 1.35, 0.02],
        rotZ: 0.02,
        pinColor: "#22c55e",
        title: secondRelated ? "RE-DIRECT CHAIN" : "DOMAIN AGE",
        subtitle: secondRelated
          ? secondRelated.domain
          : activeCase.domain_intel.domain_age_days != null
          ? `${activeCase.domain_intel.domain_age_days} days old`
          : "Not available",
        tooltip: `INFRASTRUCTURE: ${activeCase.domain_intel.hosting_org ?? "Not available"} (${activeCase.domain_intel.asn ?? "Not available"})`,
      },
      {
        id: "tag-payment",
        kind: "tag",
        pos: [-2.65, -0.92, 0.02],
        rotZ: 0.08,
        pinColor: "#eab308",
        title: "PAYMENT VPA",
        subtitle: upi,
        tooltip: `ILLEGAL GATEWAY: ${activeCase.payment_intel.illegal_gateway_indicator} (Score ${activeCase.payment_intel.payment_risk_score})`,
      },
      {
        id: "tag-asn",
        kind: "tag",
        pos: [2.65, -0.88, 0.02],
        rotZ: -0.07,
        pinColor: "#38bdf8",
        title: activeCase.domain_intel.asn ?? "ASN: Not available",
        subtitle: sharedIp,
        tooltip: `SSL: ${activeCase.domain_intel.ssl_issuer ?? "Not available"}`,
      },
    ];

    const boardLinks: StringLink[] = [
      { id: "l1", from: "anchor", to: "polaroid-capture", strength: 2.4 },
      { id: "l2", from: "anchor", to: "polaroid-gradcam", strength: 2.6 },
      { id: "l3", from: "anchor", to: "sticky-ip", strength: 3.0 },
      { id: "l4", from: "anchor", to: "sticky-risk", strength: 2.8 },
      { id: "l5", from: "anchor", to: "sticky-redirect", strength: 2.0 },
      { id: "l6", from: "sticky-ip", to: "tag-payment", strength: 1.6 },
      { id: "l7", from: "polaroid-gradcam", to: "tag-asn", strength: 1.8 },
      { id: "l8", from: "polaroid-capture", to: "sticky-redirect", strength: 1.5 },
    ];

    return { nodes: boardNodes, links: boardLinks };
  }, [activeCase]);

  const nodeMap = useMemo(
    () => new Map(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  const activeNode = activeNodeId ? nodeMap.get(activeNodeId) ?? null : null;

  return (
    <group position={[0, 2.85, -2.56]}>
      {/* Taut Red Strings connecting related clues */}
      {links.map((link) => {
        const a = nodeMap.get(link.from);
        const b = nodeMap.get(link.to);
        if (!a || !b) return null;
        const isConnected =
          activeNodeId !== null &&
          (link.from === activeNodeId || link.to === activeNodeId);
        return (
          <RedStringTube
            key={link.id}
            start={a.pos}
            end={b.pos}
            thickness={0.006 * link.strength}
            highlighted={isConnected}
          />
        );
      })}

      {/* Pinned 3D Polaroids, Sticky Notes, Tags, and Central Anchor */}
      {nodes.map((node) => {
        const isActive = activeNodeId === node.id;
        const size: [number, number] =
          node.kind === "polaroid"
            ? [1.55, 1.32]
            : node.kind === "anchor"
            ? [1.5, 0.92]
            : node.kind === "tag"
            ? [1.15, 0.68]
            : [1.22, 0.95];

        const bgColor =
          node.kind === "polaroid"
            ? "#f8fafc"
            : node.kind === "sticky-yellow"
            ? "#fef08a"
            : node.kind === "sticky-pink"
            ? "#fbcfe8"
            : node.kind === "tag"
            ? "#b48a5a"
            : "#f5f5f4";

        return (
          <group
            key={node.id}
            position={node.pos}
            rotation={[0, 0, node.rotZ]}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHoveredId(node.id);
              document.body.style.cursor = "pointer";
            }}
            onPointerOut={() => {
              setHoveredId((prev) => (prev === node.id ? null : prev));
              document.body.style.cursor = "auto";
            }}
            onClick={(e) => {
              e.stopPropagation();
              setPinnedTooltipId((prev) => (prev === node.id ? null : node.id));
            }}
          >
            {/* Card / Note Mesh */}
            <mesh castShadow receiveShadow>
              <boxGeometry args={[size[0], size[1], 0.02]} />
              <meshStandardMaterial
                color={bgColor}
                emissive={isActive ? "#f59e0b" : "#000000"}
                emissiveIntensity={isActive ? 0.22 : 0}
                roughness={0.88}
              />
            </mesh>

            {/* Colored Push-Pin */}
            <mesh position={[0, size[1] / 2 - 0.08, 0.045]}>
              <sphereGeometry args={[0.048, 12, 12]} />
              <meshStandardMaterial
                color={node.pinColor}
                emissive={isActive ? node.pinColor : "#000000"}
                emissiveIntensity={isActive ? 0.8 : 0}
                roughness={0.3}
              />
            </mesh>

            {/* Crisp printed face */}
            <Html
              transform
              position={[0, 0, 0.015]}
              scale={isBoardView ? 0.145 : 0.13}
              style={{ pointerEvents: "none", userSelect: "none" }}
            >
              {node.kind === "polaroid" ? (
                <div className="board-polaroid-face">
                  {node.imageUrl && (
                    <img
                      src={node.imageUrl}
                      alt={node.title}
                      className="board-polaroid-img"
                    />
                  )}
                  <div className="board-polaroid-caption">
                    <strong>{node.title}</strong>
                    <span>{node.subtitle}</span>
                  </div>
                </div>
              ) : (
                <div className={`board-note-face note-${node.kind}`}>
                  <div className="board-note-title">{node.title}</div>
                  <div className="board-note-sub">{node.subtitle}</div>
                </div>
              )}
            </Html>
          </group>
        );
      })}

      {/* Floating Dark-Glass Tooltip on Hover/Click */}
      {activeNode && (
        <Html
          position={[
            activeNode.pos[0],
            activeNode.pos[1] + 0.85,
            activeNode.pos[2] + 0.15,
          ]}
          center
          style={{ pointerEvents: "none" }}
        >
          <div className="board-floating-tooltip">{activeNode.tooltip}</div>
        </Html>
      )}
    </group>
  );
}
