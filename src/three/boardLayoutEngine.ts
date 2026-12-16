import type { BoardEdge, BoardNode, CaseRecord } from "../types/kavalan";

export type InvestigationTemplate =
  | "PHISHING"
  | "FINANCIAL"
  | "MULTI_COMPLAINT"
  | "APK_MALWARE"
  | "GENERAL";

export type EvidenceCategory =
  | "Complaint"
  | "URL & Domain"
  | "Network & IP"
  | "Financial"
  | "APK & File"
  | "Person & Contact"
  | "Analysis & Flags";

export type EvidenceVisualStyle =
  | "polaroid_url"
  | "polaroid_person"
  | "complaint_doc"
  | "paper_doc"
  | "ip_card"
  | "upi_card"
  | "transaction_slip"
  | "apk_tag"
  | "sticky_yellow"
  | "sticky_pink"
  | "sticky_cream"
  | "brown_tag";

export type ConnectionConfidence = "verified" | "potential" | "ai_suggestion";

export interface BoardEvidenceNode {
  id: string;
  title: string;
  subtitle: string;
  detailLines: string[];
  category: EvidenceCategory;
  visualStyle: EvidenceVisualStyle;
  pos: [number, number, number];
  size: [number, number];
  rotZ: number;
  pinColor: string;
  sourceRef: string;
  sha256?: string | null;
  imageUrl?: string | null;
  importance: number; // 1..10
  parentId?: string;
  tooltip: string;
}

export interface BoardStringEdge {
  id: string;
  sourceId: string;
  targetId: string;
  relationType: string;
  confidence: ConnectionConfidence;
  strength: number; // 0.3..1.0
  evidenceRef: string;
}

export interface BoardLayoutResult {
  template: InvestigationTemplate;
  hybridTags: InvestigationTemplate[];
  nodes: BoardEvidenceNode[];
  edges: BoardStringEdge[];
}

const STORAGE_PREFIX = "kavalan.board.arrangement.v1.";

export function saveBoardArrangement(
  caseId: string,
  positions: Record<string, [number, number, number]>
): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${caseId}`, JSON.stringify(positions));
  } catch {
    // Ignore storage quota errors in restricted WebViews
  }
}

export function loadBoardArrangement(
  caseId: string
): Record<string, [number, number, number]> | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${caseId}`);
    if (!raw) return null;
    return JSON.parse(raw) as Record<string, [number, number, number]>;
  } catch {
    return null;
  }
}

export function clearBoardArrangement(caseId: string): void {
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${caseId}`);
  } catch {
    // Ignore
  }
}

function deterministicAngle(seed: string, maxAbs = 0.065): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const norm = ((hash % 1000) / 1000) * 2 - 1; // -1..1
  return Number((norm * maxAbs).toFixed(3));
}

function sizeForStyle(style: EvidenceVisualStyle): [number, number] {
  switch (style) {
    case "polaroid_url":
      return [1.62, 1.36];
    case "polaroid_person":
      return [1.28, 1.24];
    case "complaint_doc":
      return [1.46, 1.18];
    case "paper_doc":
      return [1.34, 1.06];
    case "transaction_slip":
      return [1.26, 0.94];
    case "apk_tag":
      return [1.24, 0.84];
    case "brown_tag":
      return [1.14, 0.72];
    case "ip_card":
    case "upi_card":
      return [1.28, 0.88];
    case "sticky_yellow":
    case "sticky_pink":
    case "sticky_cream":
    default:
      return [1.12, 0.9];
  }
}

export function detectTemplates(caseItem: CaseRecord): {
  primary: InvestigationTemplate;
  hybrid: InvestigationTemplate[];
} {
  const tags: InvestigationTemplate[] = [];
  const riskText =
    `${caseItem.website_risk.website_type} ${caseItem.website_risk.fraud_type}`.toLowerCase();

  const hasApk =
    Boolean(caseItem.apk_evidence) ||
    caseItem.final_url.toLowerCase().endsWith(".apk") ||
    riskText.includes("apk") ||
    riskText.includes("malware");

  const hasMultiComplaint =
    (caseItem.linked_complaint_ids && caseItem.linked_complaint_ids.length > 1) ||
    caseItem.related_domains.some(
      (r) => r.relation_type === "Shared IP" || r.relation_type === "Shared NS"
    );

  const hasFinancial =
    (caseItem.transactions && caseItem.transactions.length > 0) ||
    caseItem.payment_intel.upi_ids.length > 0 ||
    caseItem.payment_intel.payment_risk_score >= 65 ||
    riskText.includes("investment") ||
    riskText.includes("financial") ||
    riskText.includes("upi");

  const hasPhishing =
    riskText.includes("phishing") ||
    riskText.includes("impersonation") ||
    riskText.includes("scam") ||
    Boolean(caseItem.capture.screenshot_path);

  if (hasApk) tags.push("APK_MALWARE");
  if (caseItem.linked_complaint_ids && caseItem.linked_complaint_ids.length > 1) {
    tags.push("MULTI_COMPLAINT");
  }
  if (hasFinancial && !hasApk) tags.push("FINANCIAL");
  if (hasPhishing) tags.push("PHISHING");
  if (hasMultiComplaint && !tags.includes("MULTI_COMPLAINT")) {
    tags.push("MULTI_COMPLAINT");
  }
  if (tags.length === 0) tags.push("GENERAL");

  // Priority selection for primary template
  let primary: InvestigationTemplate = "GENERAL";
  if (hasApk) primary = "APK_MALWARE";
  else if (
    caseItem.linked_complaint_ids &&
    caseItem.linked_complaint_ids.length > 1
  ) {
    primary = "MULTI_COMPLAINT";
  } else if (
    (caseItem.transactions && caseItem.transactions.length > 0) ||
    riskText.includes("investment")
  ) {
    primary = "FINANCIAL";
  } else if (hasPhishing) {
    primary = "PHISHING";
  }

  return { primary, hybrid: tags };
}

function resolveOverlap(
  nodes: BoardEvidenceNode[],
  boardHalfW = 3.85,
  boardHalfH = 1.85
): void {
  const padding = 0.14;
  for (let iter = 0; iter < 40; iter++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const reqX = (a.size[0] + b.size[0]) / 2 + padding;
        const reqY = (a.size[1] + b.size[1]) / 2 + padding;
        const dx = b.pos[0] - a.pos[0];
        const dy = b.pos[1] - a.pos[1];
        const overlapX = reqX - Math.abs(dx);
        const overlapY = reqY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          const aAnchor = a.importance >= 10;
          const bAnchor = b.importance >= 10;

          if (overlapX < overlapY) {
            const sign = dx >= 0 ? 1 : -1;
            const shift = overlapX * 0.55;
            if (!aAnchor && !bAnchor) {
              a.pos[0] -= sign * shift * 0.5;
              b.pos[0] += sign * shift * 0.5;
            } else if (aAnchor) {
              b.pos[0] += sign * shift;
            } else {
              a.pos[0] -= sign * shift;
            }
          } else {
            const sign = dy >= 0 ? 1 : -1;
            const shift = overlapY * 0.55;
            if (!aAnchor && !bAnchor) {
              a.pos[1] -= sign * shift * 0.5;
              b.pos[1] += sign * shift * 0.5;
            } else if (aAnchor) {
              b.pos[1] += sign * shift;
            } else {
              a.pos[1] -= sign * shift;
            }
          }
        }
      }
      // Clamp within green board frame
      const n = nodes[i];
      const maxX = boardHalfW - n.size[0] / 2;
      const maxY = boardHalfH - n.size[1] / 2;
      n.pos[0] = Math.max(-maxX, Math.min(maxX, n.pos[0]));
      n.pos[1] = Math.max(-maxY, Math.min(maxY, n.pos[1]));
    }
    if (!moved) break;
  }
}

function assignSpatialPositions(
  nodes: BoardEvidenceNode[],
  template: InvestigationTemplate
): void {
  if (nodes.length === 0) return;

  // Sort by importance descending so center node is first
  const sorted = [...nodes].sort((a, b) => b.importance - a.importance);
  const center = sorted[0];
  center.pos = [0, 0.08, 0.02];

  const rest = sorted.slice(1);
  if (rest.length === 0) return;

  // For sparse cases (<= 3 total), space them cleanly in a wide triangle/arc
  if (nodes.length <= 3) {
    const spread = 2.15;
    rest.forEach((n, idx) => {
      const side = idx % 2 === 0 ? -1 : 1;
      n.pos = [side * spread, idx === 0 ? 0.35 : -0.45, 0.02];
    });
    resolveOverlap(nodes);
    return;
  }

  // Group children around ring radii based on template & category
  const ring1: BoardEvidenceNode[] = [];
  const ring2: BoardEvidenceNode[] = [];

  rest.forEach((n) => {
    const isPrimaryRing =
      n.importance >= 7 ||
      (template === "PHISHING" &&
        (n.category === "URL & Domain" || n.category === "Network & IP")) ||
      (template === "FINANCIAL" && n.category === "Financial") ||
      (template === "APK_MALWARE" &&
        (n.category === "APK & File" || n.category === "URL & Domain")) ||
      (template === "MULTI_COMPLAINT" &&
        (n.category === "Complaint" || n.category === "Network & IP"));

    if (isPrimaryRing && ring1.length < 6) {
      ring1.push(n);
    } else {
      ring2.push(n);
    }
  });

  // Elliptical layout matching the 8.9 x 4.65 board aspect ratio
  ring1.forEach((n, idx) => {
    const angle = (idx / Math.max(1, ring1.length)) * Math.PI * 2 - Math.PI / 2;
    n.pos = [
      Number((Math.cos(angle) * 2.05).toFixed(3)),
      Number((Math.sin(angle) * 1.15 + 0.06).toFixed(3)),
      0.02,
    ];
  });

  ring2.forEach((n, idx) => {
    const angle =
      (idx / Math.max(1, ring2.length)) * Math.PI * 2 + Math.PI / 6;
    n.pos = [
      Number((Math.cos(angle) * 3.15).toFixed(3)),
      Number((Math.sin(angle) * 1.48).toFixed(3)),
      0.02,
    ];
  });

  resolveOverlap(nodes);
}

function buildFromExplicitGraph(
  caseItem: CaseRecord,
  rawNodes: BoardNode[],
  rawEdges: BoardEdge[],
  template: InvestigationTemplate,
  hybridTags: InvestigationTemplate[]
): BoardLayoutResult {
  const nodes: BoardEvidenceNode[] = rawNodes.map((bn, idx) => {
    let style: EvidenceVisualStyle = "paper_doc";
    let category: EvidenceCategory = "Analysis & Flags";
    let pinColor = "#eab308";

    if (bn.type === "polaroid") {
      style = "polaroid_url";
      category = "URL & Domain";
      pinColor = "#38bdf8";
    } else if (bn.type === "center_note") {
      style = "complaint_doc";
      category = "Complaint";
      pinColor = "#ef4444";
    } else if (bn.type === "tag") {
      style = "brown_tag";
      category = "Analysis & Flags";
      pinColor = "#f59e0b";
    } else if (bn.type === "sticky_note") {
      style =
        bn.severity === "critical"
          ? "sticky_pink"
          : bn.severity === "warning"
          ? "sticky_yellow"
          : "sticky_cream";
      category = "Analysis & Flags";
      pinColor = bn.severity === "critical" ? "#ef4444" : "#eab308";
    } else {
      const kind = String(bn.data?.kind ?? "");
      if (kind === "ip" || kind === "nameserver") {
        style = "ip_card";
        category = "Network & IP";
        pinColor = "#38bdf8";
      } else if (kind === "upi") {
        style = "upi_card";
        category = "Financial";
        pinColor = "#f59e0b";
      } else if (kind === "phone") {
        style = "polaroid_person";
        category = "Person & Contact";
        pinColor = "#a855f7";
      } else {
        style = "paper_doc";
        category = "URL & Domain";
        pinColor = "#22c55e";
      }
    }

    const importance =
      bn.type === "center_note"
        ? 10
        : bn.type === "polaroid"
        ? 9
        : bn.severity === "critical"
        ? 8
        : Math.max(3, 7 - (idx % 4));

    return {
      id: bn.id,
      title: bn.label,
      subtitle: String(
        bn.data?.value_defanged ??
          bn.data?.value ??
          bn.data?.domain ??
          bn.data?.outcome ??
          caseItem.domain
      ),
      detailLines: Object.entries(bn.data ?? {})
        .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
        .slice(0, 4)
        .map(([k, v]) => `${k}: ${String(v)}`),
      category,
      visualStyle: style,
      pos: [0, 0, 0.02],
      size: sizeForStyle(style),
      rotZ: deterministicAngle(bn.id),
      pinColor,
      sourceRef: caseItem.complaint_id,
      sha256:
        typeof bn.data?.sha256 === "string"
          ? bn.data.sha256
          : caseItem.capture.screenshot_sha256,
      imageUrl:
        typeof bn.data?.screenshot_path === "string"
          ? bn.data.screenshot_path
          : null,
      importance,
      tooltip: `${bn.label} (${bn.severity.toUpperCase()})`,
    };
  });

  const edges: BoardStringEdge[] = rawEdges.map((be) => ({
    id: be.id,
    sourceId: be.source_id,
    targetId: be.target_id,
    relationType: be.relation_type,
    confidence:
      be.strength >= 0.75
        ? "verified"
        : be.strength >= 0.45
        ? "potential"
        : "ai_suggestion",
    strength: be.strength,
    evidenceRef: be.evidence,
  }));

  assignSpatialPositions(nodes, template);
  return { template, hybridTags, nodes, edges };
}

export function buildAdaptiveBoardLayout(
  caseItem: CaseRecord,
  allCases: CaseRecord[] = []
): BoardLayoutResult {
  const { primary: template, hybrid: hybridTags } = detectTemplates(caseItem);

  // 1. If sidecar/backend provided explicit board_nodes & board_edges, use them
  if (caseItem.board_nodes && caseItem.board_nodes.length > 0) {
    return buildFromExplicitGraph(
      caseItem,
      caseItem.board_nodes,
      caseItem.board_edges ?? [],
      template,
      hybridTags
    );
  }

  const nodes: BoardEvidenceNode[] = [];
  const edges: BoardStringEdge[] = [];
  const addedIds = new Set<string>();

  const addNode = (node: Omit<BoardEvidenceNode, "pos" | "size" | "rotZ">) => {
    if (addedIds.has(node.id)) return;
    addedIds.add(node.id);
    nodes.push({
      ...node,
      pos: [0, 0, 0.02],
      size: sizeForStyle(node.visualStyle),
      rotZ: deterministicAngle(node.id),
    });
  };

  const addEdge = (
    sourceId: string,
    targetId: string,
    relationType: string,
    confidence: ConnectionConfidence,
    strength: number,
    evidenceRef: string
  ) => {
    if (!addedIds.has(sourceId) || !addedIds.has(targetId) || sourceId === targetId) {
      return;
    }
    const exists = edges.some(
      (e) =>
        e.sourceId === sourceId &&
        e.targetId === targetId &&
        e.relationType === relationType
    );
    if (!exists) {
      edges.push({
        id: `edge-${edges.length + 1}`,
        sourceId,
        targetId,
        relationType,
        confidence,
        strength,
        evidenceRef,
      });
    }
  };

  // Determine center node ID by template
  const centerCaptureId = "ev-capture";
  const centerComplaintId = "ev-complaint";
  const centerApkId = "ev-apk";
  const centerSharedInfraId = "ev-ip-0";
  const centerTxnId = "ev-txn-0";

  // Complaint Document (always present)
  addNode({
    id: centerComplaintId,
    title: caseItem.complaint_id,
    subtitle: caseItem.domain,
    detailLines: [
      `Type: ${caseItem.website_risk.website_type}`,
      `Risk: ${caseItem.website_risk.risk_level} (${caseItem.website_risk.red_flag_percentage}%)`,
      `Status: ${caseItem.verification.status}`,
    ],
    category: "Complaint",
    visualStyle: "complaint_doc",
    pinColor: "#ef4444",
    sourceRef: caseItem.complaint_id,
    importance: template === "GENERAL" ? 10 : 8,
    tooltip: `${caseItem.complaint_id} — ${caseItem.website_risk.fraud_type}`,
  });

  // Linked Complaints (for Multi-Complaint template)
  (caseItem.linked_complaint_ids ?? [])
    .filter((cid) => cid !== caseItem.complaint_id)
    .slice(0, 3)
    .forEach((cid, idx) => {
      const nodeId = `ev-linked-complaint-${idx}`;
      addNode({
        id: nodeId,
        title: cid,
        subtitle: "Linked NCRP Filing",
        detailLines: [
          `Shared indicator cluster`,
          `Domain: ${caseItem.domain}`,
        ],
        category: "Complaint",
        visualStyle: "complaint_doc",
        pinColor: "#f97316",
        sourceRef: cid,
        importance: 7,
        tooltip: `Correlated complaint ${cid}`,
      });
    });

  // Website Screenshot / URL Capture
  if (caseItem.capture.screenshot_path || caseItem.raw_url) {
    addNode({
      id: centerCaptureId,
      title: caseItem.capture.screenshot_path ? "WEBSITE CAPTURE" : "REPORTED URL",
      subtitle: caseItem.domain,
      detailLines: [
        `Status: ${caseItem.capture.status} (${caseItem.capture.http_status ?? "N/A"})`,
        `URL: ${caseItem.final_url}`,
      ],
      category: "URL & Domain",
      visualStyle: caseItem.capture.screenshot_path ? "polaroid_url" : "paper_doc",
      pinColor: "#38bdf8",
      sourceRef: caseItem.raw_url,
      sha256: caseItem.capture.screenshot_sha256,
      imageUrl: caseItem.capture.screenshot_path,
      importance: template === "PHISHING" ? 10 : 8,
      tooltip: `Passive Capture: ${caseItem.capture.page_title ?? caseItem.domain}`,
    });
    addEdge(
      centerComplaintId,
      centerCaptureId,
      "Reported URL",
      "verified",
      0.92,
      `Complaint ${caseItem.complaint_id} reported ${caseItem.raw_url}`
    );
  }

  // APK / File Evidence
  if (caseItem.apk_evidence) {
    addNode({
      id: centerApkId,
      title: caseItem.apk_evidence.filename,
      subtitle: caseItem.apk_evidence.package_name,
      detailLines: [
        `SHA-256: ${caseItem.apk_evidence.sha256.slice(0, 16)}…`,
        `Flags: ${caseItem.apk_evidence.permissions_flagged.join(", ")}`,
      ],
      category: "APK & File",
      visualStyle: "apk_tag",
      pinColor: "#ef4444",
      sourceRef: caseItem.apk_evidence.download_url,
      sha256: caseItem.apk_evidence.sha256,
      importance: template === "APK_MALWARE" ? 10 : 8,
      tooltip: `Malicious APK: ${caseItem.apk_evidence.filename}`,
    });
    addEdge(
      centerCaptureId,
      centerApkId,
      "APK Dropper",
      "verified",
      0.95,
      `Download URL: ${caseItem.apk_evidence.download_url}`
    );
  }

  // Domain / WHOIS / SSL Intelligence Sheet
  if (
    caseItem.domain_intel.registrar ||
    caseItem.domain_intel.domain_age_days !== null ||
    caseItem.domain_intel.ssl_issuer
  ) {
    const domId = "ev-domain-intel";
    addNode({
      id: domId,
      title: "DOMAIN & TLS INTEL",
      subtitle: caseItem.domain,
      detailLines: [
        `Age: ${caseItem.domain_intel.domain_age_days ?? "?"} days`,
        `Registrar: ${caseItem.domain_intel.registrar ?? "Unknown"}`,
        `SSL: ${caseItem.domain_intel.ssl_issuer ?? "None"}`,
      ],
      category: "URL & Domain",
      visualStyle: "paper_doc",
      pinColor: "#22c55e",
      sourceRef: `WHOIS/TLS: ${caseItem.domain}`,
      importance: 6,
      tooltip: `Domain Intelligence for ${caseItem.domain}`,
    });
    addEdge(
      centerCaptureId,
      domId,
      "WHOIS / TLS",
      "verified",
      0.78,
      `Registered ${caseItem.domain_intel.domain_age_days ?? "?"} days ago`
    );
  }

  // Resolved IP Addresses
  caseItem.domain_intel.resolved_ips.slice(0, 2).forEach((ip, idx) => {
    const ipId = `ev-ip-${idx}`;
    addNode({
      id: ipId,
      title: "RESOLVED IP",
      subtitle: ip,
      detailLines: [
        `ASN: ${caseItem.domain_intel.asn ?? "N/A"}`,
        `Org: ${caseItem.domain_intel.hosting_org ?? "Unknown"}`,
      ],
      category: "Network & IP",
      visualStyle: "ip_card",
      pinColor: "#38bdf8",
      sourceRef: `DNS A record for ${caseItem.domain}`,
      importance: template === "MULTI_COMPLAINT" && idx === 0 ? 10 : 7,
      tooltip: `IP ${ip} (${caseItem.domain_intel.asn ?? "ASN"})`,
    });
    addEdge(
      centerCaptureId,
      ipId,
      "DNS A Record",
      "verified",
      0.88,
      `${caseItem.domain} resolves to ${ip}`
    );

    // Connect linked complaints to shared IP
    (caseItem.linked_complaint_ids ?? [])
      .filter((cid) => cid !== caseItem.complaint_id)
      .slice(0, 3)
      .forEach((_, cIdx) => {
        addEdge(
          `ev-linked-complaint-${cIdx}`,
          ipId,
          "Shared Infrastructure",
          "verified",
          0.9,
          `Multiple complaints resolve to ${ip}`
        );
      });
  });

  // Transactions (Financial Fraud)
  (caseItem.transactions ?? []).slice(0, 3).forEach((txn, idx) => {
    const txnId = `ev-txn-${idx}`;
    addNode({
      id: txnId,
      title: `TXN ₹${txn.amount_inr.toLocaleString("en-IN")}`,
      subtitle: txn.utr_ref,
      detailLines: [
        `VPA: ${txn.upi_id}`,
        `Beneficiary: ${txn.beneficiary_label}`,
        `Time: ${txn.timestamp.slice(0, 16).replace("T", " ")}`,
      ],
      category: "Financial",
      visualStyle: "transaction_slip",
      pinColor: "#ef4444",
      sourceRef: `UTR ${txn.utr_ref}`,
      importance: template === "FINANCIAL" && idx === 0 ? 10 : 8,
      tooltip: `Transaction ₹${txn.amount_inr.toLocaleString("en-IN")} → ${txn.upi_id}`,
    });
    addEdge(
      centerComplaintId,
      txnId,
      "Reported Payment",
      "verified",
      0.92,
      `UTR ${txn.utr_ref}`
    );
  });

  // UPI / Payment Intelligence
  caseItem.payment_intel.upi_ids.slice(0, 2).forEach((upi, idx) => {
    const upiId = `ev-upi-${idx}`;
    addNode({
      id: upiId,
      title: "UPI / BENEFICIARY",
      subtitle: upi,
      detailLines: [
        `Gateway: ${caseItem.payment_intel.gateway ?? "Direct VPA"}`,
        `Risk Score: ${caseItem.payment_intel.payment_risk_score}%`,
      ],
      category: "Financial",
      visualStyle: "upi_card",
      pinColor: "#f59e0b",
      sourceRef: `Payment extraction: ${caseItem.domain}`,
      importance:
        template === "FINANCIAL" && !(caseItem.transactions?.length) && idx === 0
          ? 10
          : 7,
      tooltip: `UPI VPA: ${upi}`,
    });

    if (caseItem.transactions && caseItem.transactions.length > 0) {
      caseItem.transactions.slice(0, 3).forEach((t, tIdx) => {
        if (t.upi_id === upi) {
          addEdge(
            `ev-txn-${tIdx}`,
            upiId,
            "Beneficiary VPA",
            "verified",
            0.95,
            `UTR ${t.utr_ref} paid to ${upi}`
          );
        }
      });
    } else {
      addEdge(
        centerCaptureId,
        upiId,
        "Extracted VPA",
        "verified",
        0.85,
        `Detected on ${caseItem.domain}`
      );
    }
  });

  // Person / Suspect Handle Card (only if real handle/telegram/phone exists)
  const primaryHandle =
    caseItem.indicators.telegram[0] ??
    caseItem.indicators.social_handles[0] ??
    null;
  if (primaryHandle) {
    const personId = "ev-person-handle";
    addNode({
      id: personId,
      title: "SUSPECT HANDLE",
      subtitle: primaryHandle,
      detailLines: [
        ...(caseItem.indicators.phones[0]
          ? [`Phone: ${caseItem.indicators.phones[0]}`]
          : []),
        ...(caseItem.indicators.emails[0]
          ? [`Email: ${caseItem.indicators.emails[0]}`]
          : []),
      ],
      category: "Person & Contact",
      visualStyle: "polaroid_person",
      pinColor: "#a855f7",
      sourceRef: `Indicator from ${caseItem.complaint_id}`,
      importance: 6,
      tooltip: `Handler / Account: ${primaryHandle}`,
    });
    addEdge(
      centerComplaintId,
      personId,
      "Handler Contact",
      "potential",
      0.68,
      `Reported handle ${primaryHandle}`
    );
  }

  // Related Domains (Redirect, Look-alike, Shared IP/NS/SSL/UPI)
  caseItem.related_domains.slice(0, 3).forEach((rel, idx) => {
    const relId = `ev-related-${idx}`;
    const isRedirect = rel.relation_type === "Redirect";
    const isLookalike = rel.relation_type === "Look-alike";
    addNode({
      id: relId,
      title: rel.relation_type.toUpperCase(),
      subtitle: rel.domain,
      detailLines: [`Relation: ${rel.relation_type}`, `Source: ${caseItem.domain}`],
      category: "URL & Domain",
      visualStyle: isRedirect ? "sticky_yellow" : "sticky_cream",
      pinColor: isRedirect ? "#ef4444" : "#eab308",
      sourceRef: `Correlation: ${rel.relation_type}`,
      importance: 6,
      tooltip: `${rel.relation_type}: ${rel.domain}`,
    });

    const sourceAnchor =
      rel.relation_type === "Shared IP" && addedIds.has(centerSharedInfraId)
        ? centerSharedInfraId
        : rel.relation_type === "Shared UPI" && addedIds.has("ev-upi-0")
        ? "ev-upi-0"
        : centerCaptureId;

    addEdge(
      sourceAnchor,
      relId,
      rel.relation_type,
      isRedirect || rel.relation_type === "Shared IP" || rel.relation_type === "Shared UPI"
        ? "verified"
        : isLookalike
        ? "ai_suggestion"
        : "potential",
      isRedirect ? 0.9 : 0.65,
      `${rel.relation_type} with ${rel.domain}`
    );
  });

  // Cross-case correlation from allCases (real shared IP or UPI only)
  allCases
    .filter((other) => other.id !== caseItem.id)
    .forEach((other) => {
      const sharedIp = caseItem.domain_intel.resolved_ips.find((ip) =>
        other.domain_intel.resolved_ips.includes(ip)
      );
      if (sharedIp && addedIds.has(centerSharedInfraId)) {
        const otherId = `ev-case-${other.id}`;
        addNode({
          id: otherId,
          title: other.complaint_id,
          subtitle: other.domain,
          detailLines: [`Shared IP: ${sharedIp}`],
          category: "Complaint",
          visualStyle: "brown_tag",
          pinColor: "#ef4444",
          sourceRef: other.complaint_id,
          importance: 5,
          tooltip: `Cross-case match: ${other.complaint_id}`,
        });
        addEdge(
          centerSharedInfraId,
          otherId,
          "Cross-Case IP",
          "verified",
          0.92,
          `Shared IP ${sharedIp} with ${other.complaint_id}`
        );
      }
    });

  // Top Risk Red-Flag Sticky Note & Verification Tag (only if flags exist)
  const topFlag = caseItem.website_risk.website_red_flags[0];
  if (topFlag) {
    const flagId = "ev-top-flag";
    addNode({
      id: flagId,
      title: `RISK ${caseItem.website_risk.red_flag_percentage}%`,
      subtitle: topFlag.label,
      detailLines: [
        `AI Conf: ${Math.round(caseItem.website_risk.ai_confidence * 100)}% (Advisory)`,
        topFlag.reason,
      ],
      category: "Analysis & Flags",
      visualStyle:
        caseItem.website_risk.risk_level === "Critical" ||
        caseItem.website_risk.risk_level === "High"
          ? "sticky_pink"
          : "sticky_yellow",
      pinColor: "#ec4899",
      sourceRef: `${topFlag.category} Rule`,
      importance: 5,
      tooltip: `System assessment (not verified): ${topFlag.label}`,
    });
    const anchorTarget =
      template === "FINANCIAL" && addedIds.has(centerTxnId)
        ? centerTxnId
        : template === "APK_MALWARE" && addedIds.has(centerApkId)
        ? centerApkId
        : centerCaptureId;
    addEdge(
      anchorTarget,
      flagId,
      "System Assessment",
      "ai_suggestion",
      0.42,
      `Advisory flag (${Math.round(caseItem.website_risk.ai_confidence * 100)}% AI conf)`
    );
  }

  assignSpatialPositions(nodes, template);

  // Restore saved user arrangement if present
  const saved = loadBoardArrangement(caseItem.id);
  if (saved) {
    nodes.forEach((n) => {
      const p = saved[n.id];
      if (Array.isArray(p) && p.length === 3) {
        n.pos = [p[0], p[1], p[2]];
      }
    });
  }

  return { template, hybridTags, nodes, edges };
}


export interface NormalizedBoardNode extends BoardEvidenceNode {
  xPct: number; // 0..100 inside pinboard container
  yPct: number; // 0..100 inside pinboard container
  wPct: number; // relative width %
  hPct: number; // relative height %
  groupName: string;
}

export interface NormalizedBoardLayout {
  template: InvestigationTemplate;
  hybridTags: InvestigationTemplate[];
  nodes: NormalizedBoardNode[];
  edges: BoardStringEdge[];
  boardScale: number; // >1 for very large 25+ card cases
}

const PHOTO_STORAGE_PREFIX = "kavalan.photo.board.v1.";

export function savePhotoBoardArrangement(
  caseId: string,
  positions: Record<string, [number, number]>
): void {
  try {
    localStorage.setItem(
      `${PHOTO_STORAGE_PREFIX}${caseId}`,
      JSON.stringify(positions)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPhotoBoardArrangement(
  caseId: string
): Record<string, [number, number]> | null {
  try {
    const raw = localStorage.getItem(`${PHOTO_STORAGE_PREFIX}${caseId}`);
    if (!raw) return null;
    return JSON.parse(raw) as Record<string, [number, number]>;
  } catch {
    return null;
  }
}

export function clearPhotoBoardArrangement(caseId: string): void {
  try {
    localStorage.removeItem(`${PHOTO_STORAGE_PREFIX}${caseId}`);
  } catch {
    // Ignore
  }
}

function get2DCardSize(
  style: EvidenceVisualStyle,
  totalCount: number
): [number, number] {
  // Scale factor keeps cards large for small cases, readable for medium, and never tiny for large
  const scale =
    totalCount <= 5
      ? 1.24
      : totalCount <= 12
      ? 1.0
      : totalCount <= 22
      ? 0.86
      : 0.82;

  let base: [number, number];
  switch (style) {
    case "polaroid_url":
      base = [20.5, 29.0];
      break;
    case "polaroid_person":
      base = [16.5, 25.5];
      break;
    case "complaint_doc":
      base = [18.5, 22.5];
      break;
    case "paper_doc":
    case "ip_card":
    case "upi_card":
    case "transaction_slip":
      base = [16.2, 19.5];
      break;
    case "apk_tag":
      base = [16.8, 19.0];
      break;
    case "brown_tag":
    case "sticky_yellow":
    case "sticky_pink":
    case "sticky_cream":
    default:
      base = [14.2, 17.2];
      break;
  }

  return [
    Number((base[0] * scale).toFixed(2)),
    Number((base[1] * scale).toFixed(2)),
  ];
}

function assignGroupName(node: BoardEvidenceNode): string {
  switch (node.category) {
    case "URL & Domain":
      return "Website & Domain";
    case "Network & IP":
    case "APK & File":
      return "Infrastructure & Artifact";
    case "Financial":
      return "Financial Indicators";
    case "Complaint":
    case "Person & Contact":
    case "Analysis & Flags":
    default:
      return "Complaints & Intel";
  }
}

function resolve2DOverlaps(
  nodes: NormalizedBoardNode[],
  minX = 4.5,
  maxX = 95.5,
  minY = 6.5,
  maxY = 93.5
): void {
  const padX = 2.2;
  const padY = 2.8;

  for (let iter = 0; iter < 90; iter++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const reqX = (a.wPct + b.wPct) / 2 + padX;
        const reqY = (a.hPct + b.hPct) / 2 + padY;
        const dx = b.xPct - a.xPct;
        const dy = b.yPct - a.yPct;
        const overlapX = reqX - Math.abs(dx);
        const overlapY = reqY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          const aAnchor = a.importance >= 10;
          const bAnchor = b.importance >= 10;

          // Push apart along the axis with smaller penetration (aspect-weighted)
          if (overlapX * 0.85 < overlapY) {
            const sign = dx === 0 ? (i % 2 === 0 ? 1 : -1) : dx > 0 ? 1 : -1;
            const shift = overlapX * 0.58;
            if (!aAnchor && !bAnchor) {
              a.xPct -= sign * shift * 0.5;
              b.xPct += sign * shift * 0.5;
            } else if (aAnchor) {
              b.xPct += sign * shift;
            } else {
              a.xPct -= sign * shift;
            }
          } else {
            const sign = dy === 0 ? (i % 2 === 0 ? 1 : -1) : dy > 0 ? 1 : -1;
            const shift = overlapY * 0.58;
            if (!aAnchor && !bAnchor) {
              a.yPct -= sign * shift * 0.5;
              b.yPct += sign * shift * 0.5;
            } else if (aAnchor) {
              b.yPct += sign * shift;
            } else {
              a.yPct -= sign * shift;
            }
          }
        }
      }

      // Clamp every node safely inside the usable green board margins
      const n = nodes[i];
      const halfW = n.wPct / 2;
      const halfH = n.hPct / 2;
      n.xPct = Number(
        Math.max(minX + halfW, Math.min(maxX - halfW, n.xPct)).toFixed(2)
      );
      n.yPct = Number(
        Math.max(minY + halfH, Math.min(maxY - halfH, n.yPct)).toFixed(2)
      );
    }
    if (!moved) break;
  }
}

export function buildNormalizedBoardLayout(
  caseItem: CaseRecord,
  allCases: CaseRecord[] = []
): NormalizedBoardLayout {
  const base = buildAdaptiveBoardLayout(caseItem, allCases);
  const saved = loadPhotoBoardArrangement(caseItem.id);
  const totalCount = base.nodes.length;
  const boardScale = totalCount >= 25 ? 1.25 : 1.0;

  // 1. Create normalized nodes with proper evidence-based sizes
  const nodes: NormalizedBoardNode[] = base.nodes.map((n) => {
    const [wPct, hPct] = get2DCardSize(n.visualStyle, totalCount);
    return {
      ...n,
      xPct: 50,
      yPct: 48,
      wPct,
      hPct,
      groupName: assignGroupName(n),
    };
  });

  if (nodes.length > 0) {
    // Sort by importance so the primary anchor sits centrally
    const sorted = [...nodes].sort((a, b) => b.importance - a.importance);
    const center = sorted[0];
    center.xPct = 50;
    center.yPct = 47;

    const rest = sorted.slice(1);

    if (rest.length <= 4) {
      // Sparse case (<= 5 total): wide balanced placement across full board
      const slots: Array<[number, number]> = [
        [20, 28],
        [80, 28],
        [20, 74],
        [80, 74],
      ];
      rest.forEach((n, idx) => {
        const slot = slots[idx % slots.length];
        n.xPct = slot[0];
        n.yPct = slot[1];
      });
    } else {
      // Group into 4 distinct spatial quadrants spanning 92% width x 88% height
      const groups: Record<string, NormalizedBoardNode[]> = {
        "Website & Domain": [],
        "Infrastructure & Artifact": [],
        "Financial Indicators": [],
        "Complaints & Intel": [],
      };
      rest.forEach((n) => {
        groups[n.groupName].push(n);
      });

      const zoneCenters: Record<
        string,
        { cx: number; cy: number; rx: number; ry: number }
      > = {
        "Website & Domain": { cx: 21, cy: 26, rx: 14, ry: 15 },
        "Infrastructure & Artifact": { cx: 79, cy: 26, rx: 14, ry: 15 },
        "Financial Indicators": { cx: 79, cy: 73, rx: 14, ry: 15 },
        "Complaints & Intel": { cx: 21, cy: 73, rx: 14, ry: 15 },
      };

      Object.entries(groups).forEach(([gName, list]) => {
        const z = zoneCenters[gName];
        list.forEach((n, idx) => {
          if (list.length === 1) {
            n.xPct = z.cx;
            n.yPct = z.cy;
          } else {
            const cols = Math.min(2, list.length);
            const col = idx % cols;
            const row = Math.floor(idx / cols);
            const rows = Math.ceil(list.length / cols);
            const dx = (col - (cols - 1) / 2) * (z.rx * 1.15);
            const dy = (row - (rows - 1) / 2) * (z.ry * 1.15);
            n.xPct = z.cx + dx;
            n.yPct = z.cy + dy;
          }
        });
      });
    }

    // 2. Run 2D collision resolution + boundary clamping
    resolve2DOverlaps(nodes, 4.2, 95.8, 6.2, 93.8);
  }

  // 3. Apply any saved manual officer arrangement
  if (saved) {
    nodes.forEach((n) => {
      const override = saved[n.id];
      if (override) {
        n.xPct = Math.max(4.5 + n.wPct / 2, Math.min(95.5 - n.wPct / 2, override[0]));
        n.yPct = Math.max(6.5 + n.hPct / 2, Math.min(93.5 - n.hPct / 2, override[1]));
      }
    });
  }

  return {
    template: base.template,
    hybridTags: base.hybridTags,
    nodes,
    edges: base.edges,
    boardScale,
  };
}
