import type {
  BackendBoardEdge,
  BackendBoardNode,
  CaseRecord,
  DomainRelationType,
} from "../types/kavalan";

export type NetworkNodeGroup =
  | "root"
  | "related"
  | "infra"
  | "indicator"
  | "case";

export type NetworkNodeCategory =
  | "case"
  | "domain"
  | "ip"
  | "hosting"
  | "ns"
  | "suspect"
  | "payment"
  | "redirect"
  | "capture"
  | "related";

export type NetworkFilterKey =
  | "all"
  | "domains"
  | "ips"
  | "payments"
  | "suspects"
  | "redirects"
  | "related";

export type EdgeSeverity = "critical" | "suspicious" | "unverified";

export interface NetworkNode {
  id: string;
  label: string;
  sublabel?: string;
  group: NetworkNodeGroup;
  category: NetworkNodeCategory;
  filterKey: Exclude<NetworkFilterKey, "all"> | "core";
  x: number;
  y: number;
  /** Local coordinates inside the 3D back-board plane (meters) */
  x3d: number;
  y3d: number;
  color: string;
  riskLevel?: CaseRecord["website_risk"]["risk_level"];
  caseId?: string;
  relationType?: DomainRelationType | string;
  strength?: string;
  reason?: string;
  sourceRef?: string;
  details: Array<{ label: string; value: string; mono?: boolean }>;
}

export interface NetworkEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  relationType: string;
  color: string;
  severity: EdgeSeverity;
  dashed?: boolean;
  strength?: string;
  evidence?: string;
  group: Exclude<NetworkNodeGroup, "root">;
  filterKey: Exclude<NetworkFilterKey, "all"> | "core";
}

export interface BoardNetworkData {
  rootId: string;
  sourceMode: "backend_json" | "derived_evidence";
  nodes: NetworkNode[];
  edges: NetworkEdge[];
}

export const RELATION_COLORS: Record<DomainRelationType, string> = {
  "Shared IP": "#ef4444",
  "Shared NS": "#f59e0b",
  "Shared SSL": "#eab308",
  "Registration Pattern": "#14b8a6",
  Redirect: "#f97316",
  "Shared UPI": "#ef4444",
  "Page Reference": "#f59e0b",
  "Historical Overlap": "#94a3b8",
  "Look-alike": "#f59e0b",
};

export const CATEGORY_COLORS: Record<NetworkNodeCategory, string> = {
  case: "#22c55e",
  domain: "#ef4444",
  ip: "#38bdf8",
  hosting: "#60a5fa",
  ns: "#fbbf24",
  suspect: "#f97316",
  payment: "#f43f5e",
  redirect: "#c084fc",
  capture: "#a3e635",
  related: "#f87171",
};

export const SEVERITY_COLORS: Record<EdgeSeverity, string> = {
  critical: "#ef4444",
  suspicious: "#f59e0b",
  unverified: "#94a3b8",
};

export const NETWORK_FILTER_OPTIONS: Array<{
  key: NetworkFilterKey;
  label: string;
  dot?: string;
}> = [
  { key: "all", label: "All" },
  { key: "domains", label: "Domains", dot: "#ef4444" },
  { key: "ips", label: "IPs", dot: "#38bdf8" },
  { key: "payments", label: "Payments", dot: "#f43f5e" },
  { key: "suspects", label: "Suspects", dot: "#f97316" },
  { key: "redirects", label: "Redirects", dot: "#c084fc" },
  { key: "related", label: "Related Cases", dot: "#a78bfa" },
];

const RISK_COLORS: Record<CaseRecord["website_risk"]["risk_level"], string> = {
  Critical: "#ef4444",
  High: "#f97316",
  Medium: "#eab308",
  Low: "#22c55e",
};

function placeOnArc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  startDeg: number,
  endDeg: number,
  index: number,
  total: number
): [number, number] {
  if (total <= 1) {
    const mid = ((startDeg + endDeg) / 2) * (Math.PI / 180);
    return [cx + Math.cos(mid) * rx, cy + Math.sin(mid) * ry];
  }
  const t = index / (total - 1);
  const rad = (startDeg + (endDeg - startDeg) * t) * (Math.PI / 180);
  return [cx + Math.cos(rad) * rx, cy + Math.sin(rad) * ry];
}

function classifyBackendCategory(rawType: string): {
  category: NetworkNodeCategory;
  group: NetworkNodeGroup;
  filterKey: Exclude<NetworkFilterKey, "all"> | "core";
} {
  const t = rawType.toLowerCase();
  if (t.includes("case") || t.includes("complaint")) {
    return { category: "case", group: "case", filterKey: "related" };
  }
  if (t.includes("redirect") || t.includes("hop")) {
    return { category: "redirect", group: "related", filterKey: "redirects" };
  }
  if (t.includes("upi") || t.includes("pay") || t.includes("beneficiar") || t.includes("gateway") || t.includes("account") || t.includes("bank")) {
    return { category: "payment", group: "indicator", filterKey: "payments" };
  }
  if (t.includes("ip") || t.includes("asn")) {
    return { category: "ip", group: "infra", filterKey: "ips" };
  }
  if (t.includes("host") || t.includes("org") || t.includes("cdn")) {
    return { category: "hosting", group: "infra", filterKey: "ips" };
  }
  if (t.includes("ns") || t.includes("nameserver") || t.includes("dns") || t.includes("ssl") || t.includes("tls") || t.includes("mx")) {
    return { category: "ns", group: "infra", filterKey: "ips" };
  }
  if (t.includes("email") || t.includes("phone") || t.includes("social") || t.includes("telegram") || t.includes("whatsapp") || t.includes("suspect") || t.includes("handle")) {
    return { category: "suspect", group: "indicator", filterKey: "suspects" };
  }
  if (t.includes("capture") || t.includes("screenshot") || t.includes("page")) {
    return { category: "capture", group: "indicator", filterKey: "domains" };
  }
  if (t.includes("related") || t.includes("cluster")) {
    return { category: "related", group: "related", filterKey: "related" };
  }
  return { category: "domain", group: "related", filterKey: "domains" };
}

function normalizeSeverity(raw: string | undefined, relationType: string): EdgeSeverity {
  const s = (raw ?? "").toLowerCase();
  const r = relationType.toLowerCase();
  if (s === "critical" || s === "high" || s === "verified" || s === "strong") {
    return "critical";
  }
  if (s === "suspicious" || s === "medium" || s === "potential" || s === "warn") {
    return "suspicious";
  }
  if (s === "unverified" || s === "low" || s === "weak" || s === "neutral") {
    return "unverified";
  }
  if (r.includes("upi") || r.includes("blacklist") || r.includes("shared ip") || r.includes("payment")) {
    return "critical";
  }
  if (r.includes("redirect") || r.includes("ns") || r.includes("ssl") || r.includes("suspect") || r.includes("look-alike")) {
    return "suspicious";
  }
  return "unverified";
}

function backendDetailsToList(
  raw: BackendBoardNode["details"],
  fallback: Array<{ label: string; value: string; mono?: boolean }>
): Array<{ label: string; value: string; mono?: boolean }> {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((d) => ({
      label: String(d.label ?? "Detail"),
      value: String(d.value ?? ""),
      mono: Boolean(d.mono),
    }));
  }
  if (raw && typeof raw === "object") {
    const out: Array<{ label: string; value: string; mono?: boolean }> = [];
    for (const [k, v] of Object.entries(raw)) {
      if (v === null || v === undefined || v === "") continue;
      out.push({
        label: k.replace(/_/g, " "),
        value: Array.isArray(v) ? v.join(", ") : String(v),
        mono: true,
      });
    }
    if (out.length > 0) return out;
  }
  return fallback;
}

function applyBoardCoordinates(
  nodes: NetworkNode[],
  svgW: number,
  svgH: number,
  boardW: number,
  boardH: number
): void {
  const usableW = Math.max(2.6, boardW - 0.56);
  const usableH = Math.max(1.25, boardH - 0.34);
  for (const n of nodes) {
    const nx = n.x / svgW - 0.5;
    const ny = 0.5 - n.y / svgH;
    n.x3d = nx * usableW;
    n.y3d = ny * usableH;
  }
}

/**
 * Builds the network graph from backend `board_nodes` / `board_edges` JSON
 * when provided, or deterministically derives it from the selected case's
 * actual extracted evidence (zero hardcoded sample nodes).
 */
export function buildBoardNetworkData(
  activeCase: CaseRecord,
  allCases: CaseRecord[],
  width = 1120,
  height = 560,
  boardW = 3.4,
  boardH = 1.56
): BoardNetworkData {
  const cx = width / 2;
  const cy = height / 2;

  // 1) Prefer backend board_nodes / board_edges JSON directly when available
  if (
    Array.isArray(activeCase.board_nodes) &&
    activeCase.board_nodes.length > 0
  ) {
    const rawNodes = activeCase.board_nodes;
    const rawEdges: BackendBoardEdge[] = Array.isArray(activeCase.board_edges)
      ? activeCase.board_edges
      : [];

    const rootRaw = rawNodes[0];
    const rootId = rootRaw.id;
    const nodes: NetworkNode[] = [];
    const byCategory = new Map<NetworkNodeCategory, number[]>();

    rawNodes.forEach((rn, idx) => {
      const typeStr = String(rn.type ?? rn.kind ?? rn.category ?? (idx === 0 ? "domain" : "related"));
      const cls = idx === 0
        ? { category: "domain" as NetworkNodeCategory, group: "root" as NetworkNodeGroup, filterKey: "core" as const }
        : classifyBackendCategory(typeStr);
      const label = String(rn.label ?? rn.title ?? rn.value ?? rn.id);
      const sublabel = String(rn.sublabel ?? rn.subtitle ?? typeStr.toUpperCase());
      const color =
        idx === 0
          ? RISK_COLORS[activeCase.website_risk.risk_level] ?? CATEGORY_COLORS.domain
          : CATEGORY_COLORS[cls.category];

      const list = byCategory.get(cls.category) ?? [];
      list.push(idx);
      byCategory.set(cls.category, list);

      nodes.push({
        id: rn.id,
        label,
        sublabel,
        group: cls.group,
        category: cls.category,
        filterKey: cls.filterKey,
        x: cx,
        y: cy,
        x3d: 0,
        y3d: 0,
        color,
        riskLevel: (rn.risk_level as CaseRecord["website_risk"]["risk_level"]) ?? undefined,
        caseId: rn.case_id ? String(rn.case_id) : undefined,
        sourceRef: rn.source ? String(rn.source) : "Backend board_nodes",
        details: backendDetailsToList(rn.details, [
          { label: "Node ID", value: rn.id, mono: true },
          { label: "Type", value: typeStr },
          { label: "Value", value: label, mono: true },
          ...(rn.evidence ? [{ label: "Evidence", value: String(rn.evidence) }] : []),
        ]),
      });
    });

    // Distribute non-root backend nodes cleanly around concentric arcs by category
    const nonRoot = nodes.slice(1);
    const total = nonRoot.length;
    nonRoot.forEach((node, idx) => {
      const ring = total > 14 ? (idx % 2 === 0 ? 0.62 : 0.92) : 0.82;
      const angle = (idx / Math.max(1, total)) * Math.PI * 2 - Math.PI / 2;
      node.x = cx + Math.cos(angle) * (width * 0.43 * ring);
      node.y = cy + Math.sin(angle) * (height * 0.40 * ring);
    });

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const edges: NetworkEdge[] = [];
    rawEdges.forEach((re, idx) => {
      const from = String(re.from ?? re.source ?? "");
      const to = String(re.to ?? re.target ?? "");
      if (!from || !to || !nodeMap.has(from) || !nodeMap.has(to)) return;
      const relType = String(re.relation_type ?? re.relation ?? re.type ?? re.label ?? "Related");
      const sev = normalizeSeverity(re.severity ?? re.status ?? re.strength, relType);
      const targetNode = nodeMap.get(to);
      const filterKey =
        targetNode && targetNode.filterKey !== "core"
          ? targetNode.filterKey
          : "domains";
      const group: Exclude<NetworkNodeGroup, "root"> =
        targetNode && targetNode.group !== "root" ? targetNode.group : "related";

      edges.push({
        id: re.id ?? `be:${idx}:${from}:${to}`,
        from,
        to,
        label: re.label ? String(re.label) : relType,
        relationType: relType,
        color: SEVERITY_COLORS[sev],
        severity: sev,
        dashed: sev === "unverified" || relType.toLowerCase().includes("redirect"),
        strength: re.strength ? String(re.strength) : undefined,
        evidence: re.evidence ? String(re.evidence) : re.reason ? String(re.reason) : undefined,
        group,
        filterKey,
      });
    });

    applyBoardCoordinates(nodes, width, height, boardW, boardH);
    return { rootId, sourceMode: "backend_json", nodes, edges };
  }

  // 2) Derive deterministically from actual extracted CaseRecord evidence
  const nodes: NetworkNode[] = [];
  const edges: NetworkEdge[] = [];
  const rootId = `root:${activeCase.id}`;
  const isConfirmed = activeCase.verification.status === "Confirmed";

  // Center root: Primary suspicious domain
  nodes.push({
    id: rootId,
    label: activeCase.domain,
    sublabel: `${activeCase.website_risk.risk_level} · ${activeCase.website_risk.red_flag_percentage}%`,
    group: "root",
    category: "domain",
    filterKey: "core",
    x: cx,
    y: cy,
    x3d: 0,
    y3d: 0,
    color: RISK_COLORS[activeCase.website_risk.risk_level] ?? CATEGORY_COLORS.domain,
    riskLevel: activeCase.website_risk.risk_level,
    caseId: activeCase.id,
    sourceRef: `cases.${activeCase.id}`,
    details: [
      { label: "Complaint ID", value: activeCase.complaint_id, mono: true },
      { label: "Domain", value: activeCase.domain, mono: true },
      { label: "Raw URL", value: activeCase.raw_url, mono: true },
      { label: "Final URL", value: activeCase.final_url || "Not observed", mono: true },
      {
        label: "Risk Score",
        value: `${activeCase.website_risk.red_flag_percentage}% (${activeCase.website_risk.risk_level})`,
      },
      { label: "Fraud Type", value: activeCase.website_risk.fraud_type },
      { label: "Blacklist", value: activeCase.blacklist_status },
      { label: "Verification", value: activeCase.verification.status },
    ],
  });

  // Complaint / Case ID node (inner top-left)
  const caseNodeId = `case-root:${activeCase.complaint_id}`;
  nodes.push({
    id: caseNodeId,
    label: activeCase.complaint_id,
    sublabel: activeCase.intel_status,
    group: "case",
    category: "case",
    filterKey: "core",
    x: cx - 150,
    y: cy - 115,
    x3d: 0,
    y3d: 0,
    color: CATEGORY_COLORS.case,
    caseId: activeCase.id,
    sourceRef: "NCRP Complaint Intake",
    details: [
      { label: "Complaint ID", value: activeCase.complaint_id, mono: true },
      { label: "Intel Status", value: activeCase.intel_status },
      { label: "Blacklist", value: activeCase.blacklist_status },
      { label: "Blacklist Source", value: activeCase.blacklist_source ?? "None" },
      { label: "Verification", value: activeCase.verification.status },
    ],
  });
  edges.push({
    id: `edge:${caseNodeId}`,
    from: caseNodeId,
    to: rootId,
    label: "Reported Domain",
    relationType: "Reported Domain",
    color: isConfirmed ? SEVERITY_COLORS.critical : SEVERITY_COLORS.suspicious,
    severity: isConfirmed ? "critical" : "suspicious",
    evidence: `NCRP complaint ${activeCase.complaint_id} reports ${activeCase.raw_url}.`,
    group: "case",
    filterKey: "domains",
  });

  // Website Capture node (inner top-right)
  if (activeCase.capture.captured_at || activeCase.capture.http_status !== null || activeCase.capture.page_title) {
    const capId = `cap:${activeCase.id}`;
    nodes.push({
      id: capId,
      label: activeCase.capture.page_title || `Capture ${activeCase.capture.status}`,
      sublabel: activeCase.capture.http_status ? `HTTP ${activeCase.capture.http_status} · ${activeCase.capture.status}` : activeCase.capture.status,
      group: "indicator",
      category: "capture",
      filterKey: "domains",
      x: cx + 165,
      y: cy - 115,
      x3d: 0,
      y3d: 0,
      color: CATEGORY_COLORS.capture,
      sourceRef: "Sidecar Passive Capture",
      details: [
        { label: "Status", value: activeCase.capture.status },
        { label: "HTTP Status", value: activeCase.capture.http_status?.toString() ?? "N/A", mono: true },
        { label: "Page Title", value: activeCase.capture.page_title ?? "Unavailable" },
        { label: "SHA-256", value: activeCase.capture.screenshot_sha256 ?? "Not captured", mono: true },
        { label: "Captured At", value: activeCase.capture.captured_at || "N/A", mono: true },
      ],
    });
    edges.push({
      id: `edge:${capId}`,
      from: rootId,
      to: capId,
      label: "Website Capture",
      relationType: "Passive Capture",
      color: activeCase.capture.screenshot_sha256 ? SEVERITY_COLORS.suspicious : SEVERITY_COLORS.unverified,
      severity: activeCase.capture.screenshot_sha256 ? "suspicious" : "unverified",
      evidence: activeCase.capture.visible_text_excerpt ?? `Capture status: ${activeCase.capture.status}`,
      group: "indicator",
      filterKey: "domains",
    });
  }

  // Redirect chain nodes (top-right arc)
  const redirects = (activeCase.capture.redirect_chain ?? []).filter(Boolean);
  let prevRedirectId = rootId;
  redirects.forEach((hop, idx) => {
    const [x, y] = placeOnArc(cx, cy, 420, 200, -72, -26, idx, redirects.length);
    const id = `redirect:${idx}`;
    let hopHost = hop;
    try {
      hopHost = new URL(hop).hostname || hop;
    } catch {
      // keep raw hop string
    }
    nodes.push({
      id,
      label: hopHost,
      sublabel: `Redirect Hop ${idx + 1}`,
      group: "related",
      category: "redirect",
      filterKey: "redirects",
      x,
      y,
      x3d: 0,
      y3d: 0,
      color: CATEGORY_COLORS.redirect,
      sourceRef: "Passive Capture Redirect Chain",
      details: [
        { label: "Hop #", value: `${idx + 1}`, mono: true },
        { label: "URL", value: hop, mono: true },
        { label: "Origin", value: activeCase.raw_url, mono: true },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: prevRedirectId,
      to: id,
      label: `Redirect #${idx + 1}`,
      relationType: "Redirect Chain",
      color: SEVERITY_COLORS.suspicious,
      severity: "suspicious",
      dashed: true,
      evidence: `Observed HTTP redirect to ${hop}.`,
      group: "related",
      filterKey: "redirects",
    });
    prevRedirectId = id;
  });

  // Related Domains (right arc)
  const related = activeCase.related_domains;
  related.forEach((rel, idx) => {
    const [x, y] = placeOnArc(cx, cy, 425, 205, -18, 52, idx, related.length);
    const id = `rel:${idx}:${rel.domain}`;
    const isRedirectRel = rel.relation_type === "Redirect";
    const severity = normalizeSeverity(rel.strength, rel.relation_type);
    nodes.push({
      id,
      label: rel.domain,
      sublabel: `${rel.relation_type}${rel.strength ? ` · ${rel.strength}` : ""}`,
      group: "related",
      category: isRedirectRel ? "redirect" : "related",
      filterKey: isRedirectRel ? "redirects" : "domains",
      x,
      y,
      x3d: 0,
      y3d: 0,
      color: RELATION_COLORS[rel.relation_type] ?? CATEGORY_COLORS.related,
      relationType: rel.relation_type,
      strength: rel.strength ?? "Medium",
      reason: rel.reason,
      sourceRef: "Infrastructure Correlation",
      details: [
        { label: "Related Domain", value: rel.domain, mono: true },
        { label: "Relation", value: rel.relation_type },
        { label: "Strength", value: rel.strength ?? "Medium" },
        ...(rel.matched_value ? [{ label: "Matched Value", value: rel.matched_value, mono: true }] : []),
        {
          label: "Evidence",
          value: rel.reason || `Correlated with ${activeCase.domain} via ${rel.relation_type}`,
        },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: rel.relation_type,
      relationType: rel.relation_type,
      color: SEVERITY_COLORS[severity],
      severity,
      dashed: severity === "unverified" || isRedirectRel,
      strength: rel.strength ?? "Medium",
      evidence: rel.reason || `Linked by ${rel.relation_type}`,
      group: "related",
      filterKey: isRedirectRel ? "redirects" : "domains",
    });
  });

  // Infrastructure nodes: IPs, Hosting, Nameservers (left arc)
  const infraSpecs: Array<{
    key: string;
    label: string;
    sublabel: string;
    edgeLabel: string;
    category: NetworkNodeCategory;
    severity: EdgeSeverity;
    details: NetworkNode["details"];
  }> = [];

  activeCase.domain_intel.resolved_ips.forEach((ip, idx) => {
    infraSpecs.push({
      key: `ip:${idx}:${ip}`,
      label: ip,
      sublabel: "Resolved IP (A)",
      edgeLabel: "DNS A Record",
      category: "ip",
      severity: "suspicious",
      details: [
        { label: "IP Address", value: ip, mono: true },
        { label: "Hosting Org", value: activeCase.domain_intel.hosting_org ?? "Unknown" },
        { label: "ASN", value: activeCase.domain_intel.asn ?? "Unknown", mono: true },
        { label: "Registrar", value: activeCase.domain_intel.registrar ?? "Unknown" },
      ],
    });
  });

  if (activeCase.domain_intel.hosting_org || activeCase.domain_intel.asn) {
    infraSpecs.push({
      key: `asn:${activeCase.domain_intel.asn ?? activeCase.domain_intel.hosting_org}`,
      label: activeCase.domain_intel.hosting_org ?? activeCase.domain_intel.asn ?? "Hosting",
      sublabel: activeCase.domain_intel.asn ? `ASN ${activeCase.domain_intel.asn}` : "Hosting Provider",
      edgeLabel: "Hosted On",
      category: "hosting",
      severity: "unverified",
      details: [
        { label: "Hosting Org", value: activeCase.domain_intel.hosting_org ?? "Unknown" },
        { label: "ASN", value: activeCase.domain_intel.asn ?? "Unknown", mono: true },
        { label: "CDN / Proxy", value: activeCase.domain_intel.cdn_proxy ?? "None" },
        { label: "Registrar", value: activeCase.domain_intel.registrar ?? "Unknown" },
      ],
    });
  }

  activeCase.domain_intel.nameservers.slice(0, 3).forEach((ns, idx) => {
    infraSpecs.push({
      key: `ns:${idx}:${ns}`,
      label: ns,
      sublabel: "Nameserver",
      edgeLabel: "NS Record",
      category: "ns",
      severity: "unverified",
      details: [
        { label: "Nameserver", value: ns, mono: true },
        { label: "Domain", value: activeCase.domain, mono: true },
      ],
    });
  });

  infraSpecs.forEach((spec, idx) => {
    const [x, y] = placeOnArc(cx, cy, 430, 210, 128, 232, idx, infraSpecs.length);
    const id = `infra:${spec.key}`;
    nodes.push({
      id,
      label: spec.label,
      sublabel: spec.sublabel,
      group: "infra",
      category: spec.category,
      filterKey: "ips",
      x,
      y,
      x3d: 0,
      y3d: 0,
      color: CATEGORY_COLORS[spec.category],
      sourceRef: "DNS / WHOIS / RDAP",
      details: spec.details,
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: spec.edgeLabel,
      relationType: spec.edgeLabel,
      color: SEVERITY_COLORS[spec.severity],
      severity: spec.severity,
      evidence: `${activeCase.domain} → ${spec.label} (${spec.edgeLabel})`,
      group: "infra",
      filterKey: "ips",
    });
  });

  // Payment & Suspect Contact Indicators (bottom arc)
  const paymentSpecs: Array<{
    key: string;
    label: string;
    sublabel: string;
    edgeLabel: string;
    severity: EdgeSeverity;
    details: NetworkNode["details"];
  }> = [];

  activeCase.payment_intel.upi_ids.forEach((upi, idx) => {
    paymentSpecs.push({
      key: `upi:${idx}:${upi}`,
      label: upi,
      sublabel: "UPI ID",
      edgeLabel: "UPI Payment",
      severity: "critical",
      details: [
        { label: "UPI ID", value: upi, mono: true },
        { label: "Payment Risk", value: `${activeCase.payment_intel.payment_risk_score}%` },
        { label: "Gateway", value: activeCase.payment_intel.gateway ?? "Unknown" },
        { label: "Beneficiary Visible", value: activeCase.payment_intel.beneficiary_visible ? "Yes" : "No" },
      ],
    });
  });

  if (activeCase.payment_intel.gateway) {
    paymentSpecs.push({
      key: `gw:${activeCase.payment_intel.gateway}`,
      label: activeCase.payment_intel.gateway,
      sublabel: "Payment Gateway",
      edgeLabel: "Uses Gateway",
      severity: activeCase.payment_intel.illegal_gateway_indicator === "Yes" ? "critical" : "suspicious",
      details: [
        { label: "Gateway", value: activeCase.payment_intel.gateway },
        { label: "Domain", value: activeCase.payment_intel.gateway_domain ?? "Unknown", mono: true },
        { label: "Illegal Indicator", value: activeCase.payment_intel.illegal_gateway_indicator },
        { label: "Modes", value: activeCase.payment_intel.modes.join(", ") || "Unknown" },
      ],
    });
  }

  paymentSpecs.forEach((spec, idx) => {
    const [x, y] = placeOnArc(cx, cy, 405, 195, 102, 136, idx, paymentSpecs.length);
    const id = `pay:${spec.key}`;
    nodes.push({
      id,
      label: spec.label,
      sublabel: spec.sublabel,
      group: "indicator",
      category: "payment",
      filterKey: "payments",
      x,
      y,
      x3d: 0,
      y3d: 0,
      color: CATEGORY_COLORS.payment,
      sourceRef: "Payment Intelligence",
      details: spec.details,
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: spec.edgeLabel,
      relationType: spec.edgeLabel,
      color: SEVERITY_COLORS[spec.severity],
      severity: spec.severity,
      evidence: `Payment indicator extracted from ${activeCase.domain}.`,
      group: "indicator",
      filterKey: "payments",
    });
  });

  const suspectSpecs: Array<{
    key: string;
    label: string;
    sublabel: string;
    edgeLabel: string;
    details: NetworkNode["details"];
  }> = [];

  activeCase.indicators.emails.slice(0, 2).forEach((em, idx) => {
    suspectSpecs.push({
      key: `em:${idx}:${em}`,
      label: em,
      sublabel: "Suspect Email",
      edgeLabel: "Email Contact",
      details: [
        { label: "Email", value: em, mono: true },
        { label: "Source", value: "Extracted from complaint / page" },
      ],
    });
  });

  activeCase.indicators.phones.slice(0, 2).forEach((ph, idx) => {
    suspectSpecs.push({
      key: `ph:${idx}:${ph}`,
      label: ph,
      sublabel: "Suspect Phone",
      edgeLabel: "Phone Contact",
      details: [
        { label: "Phone", value: ph, mono: true },
        { label: "Source", value: "Extracted from complaint / page" },
      ],
    });
  });

  [
    ...activeCase.indicators.social_handles.slice(0, 2).map((s) => ({ v: s, lbl: "Social Handle" })),
    ...activeCase.indicators.telegram.slice(0, 1).map((s) => ({ v: s, lbl: "Telegram" })),
    ...activeCase.indicators.whatsapp.slice(0, 1).map((s) => ({ v: s, lbl: "WhatsApp" })),
  ].forEach((h, idx) => {
    suspectSpecs.push({
      key: `soc:${idx}:${h.v}`,
      label: h.v,
      sublabel: h.lbl,
      edgeLabel: h.lbl,
      details: [
        { label: h.lbl, value: h.v, mono: true },
        { label: "Source", value: "Extracted Indicator" },
      ],
    });
  });

  suspectSpecs.forEach((spec, idx) => {
    const isOuter = idx % 2 === 0;
    const [x, y] = placeOnArc(
      cx,
      cy,
      isOuter ? 430 : 285,
      isOuter ? 218 : 138,
      36,
      86,
      idx,
      suspectSpecs.length
    );
    const id = `sus:${spec.key}`;
    nodes.push({
      id,
      label: spec.label,
      sublabel: spec.sublabel,
      group: "indicator",
      category: "suspect",
      filterKey: "suspects",
      x,
      y,
      x3d: 0,
      y3d: 0,
      color: CATEGORY_COLORS.suspect,
      sourceRef: "Indicator Extractor",
      details: spec.details,
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: spec.edgeLabel,
      relationType: spec.edgeLabel,
      color: SEVERITY_COLORS.suspicious,
      severity: "suspicious",
      dashed: true,
      evidence: `Suspect handle/contact associated with ${activeCase.complaint_id}.`,
      group: "indicator",
      filterKey: "suspects",
    });
  });

  // Cross-case correlations (top arc)
  const activeIps = new Set(activeCase.domain_intel.resolved_ips);
  const activeUpis = new Set(activeCase.payment_intel.upi_ids);
  const activePhones = new Set(activeCase.indicators.phones);
  const activeRelated = new Set(activeCase.related_domains.map((r) => r.domain));

  const matchedCases: Array<{ item: CaseRecord; reason: string; severity: EdgeSeverity }> = [];
  for (const other of allCases) {
    if (other.id === activeCase.id) continue;
    const reasons: string[] = [];
    let severity: EdgeSeverity = "unverified";
    if (other.domain_intel.resolved_ips.some((ip) => activeIps.has(ip))) {
      reasons.push("Shared IP");
      severity = "critical";
    }
    if (other.payment_intel.upi_ids.some((u) => activeUpis.has(u))) {
      reasons.push("Shared UPI");
      severity = "critical";
    }
    if (other.indicators.phones.some((p) => activePhones.has(p))) {
      reasons.push("Shared Phone");
      if (severity === "unverified") severity = "suspicious";
    }
    if (activeRelated.has(other.domain)) {
      reasons.push("Linked Domain");
      if (severity === "unverified") severity = "suspicious";
    }
    if (
      activeCase.domain_intel.hosting_org &&
      other.domain_intel.hosting_org === activeCase.domain_intel.hosting_org
    ) {
      reasons.push("Same Hosting");
    }
    if (reasons.length > 0) {
      matchedCases.push({ item: other, reason: reasons.join(", "), severity });
    }
  }

  matchedCases.slice(0, 6).forEach((m, idx) => {
    const [x, y] = placeOnArc(cx, cy, 315, 212, -128, -80, idx, matchedCases.length);
    const id = `case:${m.item.id}`;
    nodes.push({
      id,
      label: m.item.complaint_id,
      sublabel: m.item.domain,
      group: "case",
      category: "related",
      filterKey: "related",
      x,
      y,
      x3d: 0,
      y3d: 0,
      color: m.severity === "critical" ? "#ef4444" : "#a78bfa",
      riskLevel: m.item.website_risk.risk_level,
      caseId: m.item.id,
      reason: m.reason,
      sourceRef: "Cross-Case Cluster Engine",
      details: [
        { label: "Case ID", value: m.item.complaint_id, mono: true },
        { label: "Domain", value: m.item.domain, mono: true },
        { label: "Link Basis", value: m.reason },
        { label: "Risk", value: `${m.item.website_risk.red_flag_percentage}% (${m.item.website_risk.risk_level})` },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: m.reason,
      relationType: m.reason,
      color: SEVERITY_COLORS[m.severity],
      severity: m.severity,
      dashed: m.severity !== "critical",
      evidence: `Cross-case correlation with ${m.item.complaint_id} (${m.reason}).`,
      group: "case",
      filterKey: "related",
    });
  });

  applyBoardCoordinates(nodes, width, height, boardW, boardH);
  return { rootId, sourceMode: "derived_evidence", nodes, edges };
}
