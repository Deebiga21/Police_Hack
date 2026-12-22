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
  | "central-case"
  | "officer"
  | "case"
  | "domain"
  | "ip"
  | "shared-ip"
  | "hosting"
  | "ns"
  | "shared-ns"
  | "tls"
  | "suspect"
  | "victim"
  | "social"
  | "messaging"
  | "email"
  | "phone"
  | "sim"
  | "location"
  | "auth"
  | "credentials"
  | "bank"
  | "upi"
  | "card"
  | "payment"
  | "redirect"
  | "url-redirect"
  | "malware"
  | "pdf"
  | "image"
  | "video"
  | "audio"
  | "capture"
  | "legal"
  | "report"
  | "timeline"
  | "evidence-doc"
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
  categoryLabel: string;
  group: NetworkNodeGroup;
  category: NetworkNodeCategory;
  filterKey: Exclude<NetworkFilterKey, "all"> | "core";
  tier: "root" | "primary" | "secondary";
  x: number;
  y: number;
  /** World coordinates for the full-viewport 3D graph canvas */
  x3d: number;
  y3d: number;
  z3d: number;
  color: string;
  imageUrl?: string | null;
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
  isRedirect?: boolean;
  strength?: string;
  verificationStatus?: string;
  evidence?: string;
  sourceRef?: string;
  group: Exclude<NetworkNodeGroup, "root">;
  filterKey: Exclude<NetworkFilterKey, "all"> | "core";
}

export interface BoardNetworkData {
  rootId: string;
  sourceMode: "backend_json" | "derived_evidence";
  nodes: NetworkNode[];
  edges: NetworkEdge[];
}

export interface RelationStyleSpec {
  color: string;
  dashed: boolean;
  legendLabel: string;
}

export const RELATION_STYLE_MAP: Record<string, RelationStyleSpec> = {
  "Shared IP": { color: "#ef4444", dashed: false, legendLabel: "Shared IP" },
  "Shared NS": { color: "#f59e0b", dashed: false, legendLabel: "Shared DNS / NS" },
  "NS Record": { color: "#eab308", dashed: true, legendLabel: "Shared DNS / NS" },
  "DNS A Record": { color: "#38bdf8", dashed: false, legendLabel: "DNS / Hosting" },
  "Hosted On": { color: "#60a5fa", dashed: true, legendLabel: "DNS / Hosting" },
  "TLS Certificate": { color: "#2dd4bf", dashed: false, legendLabel: "TLS / SSL" },
  "Shared SSL": { color: "#2dd4bf", dashed: false, legendLabel: "TLS / SSL" },
  Redirect: { color: "#c084fc", dashed: true, legendLabel: "Redirect" },
  "Redirect Chain": { color: "#c084fc", dashed: true, legendLabel: "Redirect" },
  "Shared UPI": { color: "#f43f5e", dashed: false, legendLabel: "Shared Payment" },
  "UPI Payment": { color: "#f43f5e", dashed: false, legendLabel: "Shared Payment" },
  "Uses Gateway": { color: "#fb7185", dashed: true, legendLabel: "Shared Payment" },
  "Look-alike": { color: "#fb923c", dashed: true, legendLabel: "Look-alike Domain" },
  "Registration Pattern": { color: "#14b8a6", dashed: true, legendLabel: "Other Verified" },
  "Page Reference": { color: "#a3e635", dashed: true, legendLabel: "Other Verified" },
  "Historical Overlap": { color: "#94a3b8", dashed: true, legendLabel: "Other Verified" },
  "Related Case": { color: "#a78bfa", dashed: false, legendLabel: "Related Case" },
  "Reported Domain": { color: "#22c55e", dashed: false, legendLabel: "Reported / Case" },
  "Passive Capture": { color: "#a3e635", dashed: false, legendLabel: "Other Verified" },
  "Evidence Record": { color: "#cbd5e1", dashed: true, legendLabel: "Other Verified" },
  "Email Contact": { color: "#38bdf8", dashed: true, legendLabel: "Suspect Contact" },
  "Phone Contact": { color: "#fb923c", dashed: true, legendLabel: "Suspect Contact" },
  "Social Handle": { color: "#f97316", dashed: true, legendLabel: "Suspect Contact" },
  Telegram: { color: "#f97316", dashed: true, legendLabel: "Suspect Contact" },
  WhatsApp: { color: "#f97316", dashed: true, legendLabel: "Suspect Contact" },
};

export const RELATION_LEGEND_ITEMS: Array<{
  key: string;
  label: string;
  color: string;
  dashed: boolean;
}> = [
  { key: "shared-ip", label: "Shared IP", color: "#ef4444", dashed: false },
  { key: "shared-ns", label: "Shared DNS / NS", color: "#f59e0b", dashed: false },
  { key: "redirect", label: "Redirect", color: "#c084fc", dashed: true },
  { key: "payment", label: "Shared Payment / UPI", color: "#f43f5e", dashed: false },
  { key: "lookalike", label: "Look-alike Domain", color: "#fb923c", dashed: true },
  { key: "related-case", label: "Related Case", color: "#a78bfa", dashed: false },
  { key: "dns-tls", label: "DNS / TLS / Hosting", color: "#38bdf8", dashed: false },
  { key: "contact", label: "Suspect Contacts", color: "#f97316", dashed: true },
];

export const RELATION_COLORS: Record<DomainRelationType, string> = {
  "Shared IP": "#ef4444",
  "Shared NS": "#f59e0b",
  "Shared SSL": "#2dd4bf",
  "Registration Pattern": "#14b8a6",
  Redirect: "#c084fc",
  "Shared UPI": "#f43f5e",
  "Page Reference": "#a3e635",
  "Historical Overlap": "#94a3b8",
  "Look-alike": "#fb923c",
};

export const CATEGORY_COLORS: Record<NetworkNodeCategory, string> = {
  "central-case": "#ef4444",
  officer: "#60a5fa",
  case: "#a78bfa",
  domain: "#f87171",
  ip: "#38bdf8",
  "shared-ip": "#ef4444",
  hosting: "#60a5fa",
  ns: "#fbbf24",
  "shared-ns": "#f59e0b",
  tls: "#2dd4bf",
  suspect: "#f97316",
  victim: "#34d399",
  social: "#fb923c",
  messaging: "#22d3ee",
  email: "#38bdf8",
  phone: "#fb923c",
  sim: "#facc15",
  location: "#4ade80",
  auth: "#eab308",
  credentials: "#f59e0b",
  bank: "#10b981",
  upi: "#f43f5e",
  card: "#fb7185",
  payment: "#f43f5e",
  redirect: "#c084fc",
  "url-redirect": "#c084fc",
  malware: "#dc2626",
  pdf: "#f87171",
  image: "#a3e635",
  video: "#a78bfa",
  audio: "#2dd4bf",
  capture: "#a3e635",
  legal: "#fde047",
  report: "#cbd5e1",
  timeline: "#94a3b8",
  "evidence-doc": "#cbd5e1",
  related: "#f87171",
};

export const CATEGORY_LABELS: Record<NetworkNodeCategory, string> = {
  "central-case": "Central Case",
  officer: "Investigating Officer",
  case: "Related Case",
  domain: "Domain / Website",
  ip: "IP Address",
  "shared-ip": "Shared IP",
  hosting: "Hosting / ASN",
  ns: "Nameserver",
  "shared-ns": "Shared NS",
  tls: "TLS Certificate",
  suspect: "Suspect / Accused",
  victim: "Victim / Complainant",
  social: "Social Media Account",
  messaging: "Messaging App",
  email: "Email Address",
  phone: "Phone / CDR",
  sim: "SIM / Subscriber",
  location: "Location / GPS",
  auth: "Authentication / Login",
  credentials: "Password / Credentials",
  bank: "Bank Account",
  upi: "UPI Transaction",
  card: "Credit / Debit Card",
  payment: "Payment / Gateway",
  redirect: "Redirect",
  "url-redirect": "URL / Redirect",
  malware: "Malware / Suspicious File",
  pdf: "PDF Evidence",
  image: "Image / Photograph",
  video: "Video Evidence",
  audio: "Audio Recording",
  capture: "Website Capture",
  legal: "Legal Notice / Order",
  report: "Investigation Report",
  timeline: "Timeline Event",
  "evidence-doc": "Evidence Document",
  related: "Related Domain",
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
  { key: "domains", label: "Domains", dot: "#f87171" },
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

function getRelationStyle(relationType: string, severity: EdgeSeverity): RelationStyleSpec {
  const direct = RELATION_STYLE_MAP[relationType];
  if (direct) return direct;
  const r = relationType.toLowerCase();
  if (r.includes("shared ip")) return RELATION_STYLE_MAP["Shared IP"];
  if (r.includes("shared ns") || r.includes("nameserver") || r.includes("dns")) {
    return RELATION_STYLE_MAP["Shared NS"];
  }
  if (r.includes("redirect")) return RELATION_STYLE_MAP.Redirect;
  if (r.includes("upi") || r.includes("payment") || r.includes("gateway")) {
    return RELATION_STYLE_MAP["Shared UPI"];
  }
  if (r.includes("look-alike") || r.includes("lookalike")) {
    return RELATION_STYLE_MAP["Look-alike"];
  }
  if (r.includes("ssl") || r.includes("tls") || r.includes("cert")) {
    return RELATION_STYLE_MAP["TLS Certificate"];
  }
  if (r.includes("case") || r.includes("complaint")) {
    return RELATION_STYLE_MAP["Related Case"];
  }
  if (r.includes("email")) return RELATION_STYLE_MAP["Email Contact"];
  if (r.includes("phone")) return RELATION_STYLE_MAP["Phone Contact"];
  if (r.includes("social") || r.includes("telegram") || r.includes("whatsapp")) {
    return RELATION_STYLE_MAP["Social Handle"];
  }
  return {
    color: SEVERITY_COLORS[severity],
    dashed: severity === "unverified",
    legendLabel: "Other Verified",
  };
}

function classifyBackendCategory(
  rawType: string,
  rawLabel = ""
): {
  category: NetworkNodeCategory;
  group: NetworkNodeGroup;
  filterKey: Exclude<NetworkFilterKey, "all"> | "core";
} {
  const t = `${rawType} ${rawLabel}`.toLowerCase();
  if (t.includes("officer") || t.includes("inspector") || t.includes("dig ") || t.includes("badge") || t.includes("investigator")) {
    return { category: "officer", group: "case", filterKey: "related" };
  }
  if (t.includes("victim") || t.includes("complainant")) {
    return { category: "victim", group: "case", filterKey: "related" };
  }
  if (t.includes("legal") || t.includes("notice") || t.includes("court") || t.includes("79(3)")) {
    return { category: "legal", group: "case", filterKey: "related" };
  }
  if (t.includes("case") || t.includes("complaint")) {
    return { category: "case", group: "case", filterKey: "related" };
  }
  if (t.includes("report") || t.includes("dossier")) {
    return { category: "report", group: "case", filterKey: "related" };
  }
  if (t.includes("timeline") || t.includes("event") || t.includes("timestamp")) {
    return { category: "timeline", group: "case", filterKey: "domains" };
  }
  if (t.includes(".pdf") || t.includes("pdf")) {
    return { category: "pdf", group: "indicator", filterKey: "domains" };
  }
  if (t.includes(".mp4") || t.includes(".mov") || t.includes("video")) {
    return { category: "video", group: "indicator", filterKey: "domains" };
  }
  if (t.includes(".mp3") || t.includes(".wav") || t.includes("audio") || t.includes("recording")) {
    return { category: "audio", group: "indicator", filterKey: "domains" };
  }
  if (t.includes(".png") || t.includes(".jpg") || t.includes(".jpeg") || t.includes("image") || t.includes("photo")) {
    return { category: "image", group: "indicator", filterKey: "domains" };
  }
  if (t.includes("malware") || t.includes(".apk") || t.includes("trojan") || t.includes("virus") || t.includes("exploit")) {
    return { category: "malware", group: "indicator", filterKey: "domains" };
  }
  if (t.includes("password") || t.includes("credential") || t.includes("otp") || t.includes("pin")) {
    return { category: "credentials", group: "indicator", filterKey: "domains" };
  }
  if (t.includes("login") || t.includes("auth") || t.includes("signin")) {
    return { category: "auth", group: "indicator", filterKey: "domains" };
  }
  if (t.includes("redirect") || t.includes("hop")) {
    return { category: "redirect", group: "related", filterKey: "redirects" };
  }
  if (t.includes("bank") || t.includes("ifsc") || t.includes("account")) {
    return { category: "bank", group: "indicator", filterKey: "payments" };
  }
  if (t.includes("card") || t.includes("visa") || t.includes("mastercard") || t.includes("cvv")) {
    return { category: "card", group: "indicator", filterKey: "payments" };
  }
  if (t.includes("upi") || /@[a-z]{2,12}$/.test(rawLabel.toLowerCase())) {
    return { category: "upi", group: "indicator", filterKey: "payments" };
  }
  if (t.includes("pay") || t.includes("beneficiar") || t.includes("gateway")) {
    return { category: "payment", group: "indicator", filterKey: "payments" };
  }
  if (t.includes("shared ip") || t.includes("shared-ip")) {
    return { category: "shared-ip", group: "infra", filterKey: "ips" };
  }
  if (t.includes("ip") || t.includes("asn")) {
    return { category: "ip", group: "infra", filterKey: "ips" };
  }
  if (t.includes("host") || t.includes("org") || t.includes("cdn")) {
    return { category: "hosting", group: "infra", filterKey: "ips" };
  }
  if (t.includes("ssl") || t.includes("tls") || t.includes("cert")) {
    return { category: "tls", group: "infra", filterKey: "ips" };
  }
  if (t.includes("shared ns") || t.includes("shared-ns")) {
    return { category: "shared-ns", group: "infra", filterKey: "ips" };
  }
  if (t.includes("ns") || t.includes("nameserver") || t.includes("dns") || t.includes("mx")) {
    return { category: "ns", group: "infra", filterKey: "ips" };
  }
  if (t.includes("sim") || t.includes("imei") || t.includes("imsi") || t.includes("subscriber")) {
    return { category: "sim", group: "indicator", filterKey: "suspects" };
  }
  if (t.includes("gps") || t.includes("location") || t.includes("coord") || t.includes("lat")) {
    return { category: "location", group: "indicator", filterKey: "suspects" };
  }
  if (t.includes("email") || t.includes("mail")) {
    return { category: "email", group: "indicator", filterKey: "suspects" };
  }
  if (t.includes("telegram") || t.includes("whatsapp") || t.includes("signal") || t.includes("chat")) {
    return { category: "messaging", group: "indicator", filterKey: "suspects" };
  }
  if (t.includes("phone") || t.includes("mobile") || t.includes("tel") || t.includes("cdr")) {
    return { category: "phone", group: "indicator", filterKey: "suspects" };
  }
  if (t.includes("social") || t.includes("handle") || t.includes("instagram") || t.includes("twitter")) {
    return { category: "social", group: "indicator", filterKey: "suspects" };
  }
  if (t.includes("suspect") || t.includes("accused")) {
    return { category: "suspect", group: "indicator", filterKey: "suspects" };
  }
  if (t.includes("capture") || t.includes("screenshot") || t.includes("page")) {
    return { category: "capture", group: "indicator", filterKey: "domains" };
  }
  if (t.includes("evidence") || t.includes("doc") || t.includes("hash")) {
    return { category: "evidence-doc", group: "indicator", filterKey: "domains" };
  }
  if (t.includes("related") || t.includes("cluster")) {
    return { category: "related", group: "related", filterKey: "related" };
  }
  if (t.includes("domain") || t.includes("url") || t.includes("site") || t.includes(".test") || t.includes(".example")) {
    return { category: "domain", group: "related", filterKey: "domains" };
  }
  return { category: "evidence-doc", group: "indicator", filterKey: "domains" };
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

/**
 * Computes spacious, non-overlapping 3D radial + force-relaxed positions
 * scaled to the viewport aspect ratio and total node count.
 */
export function computeResponsiveNetworkLayout(
  nodes: NetworkNode[],
  edges: NetworkEdge[],
  rootId: string,
  aspectRatio = 1.78
): Record<string, [number, number, number]> {
  const clampedAspect = Math.max(1.15, Math.min(2.25, aspectRatio));
  const nonRoot = nodes.filter((n) => n.id !== rootId);
  const count = nonRoot.length;

  // Generous world-space radii sized for vivid icon medallions & thumbnails
  const scaleFactor =
    count <= 6 ? 0.95 : count <= 12 ? 1.18 : count <= 18 ? 1.4 : 1.62;
  const rxBase = 11.8 * (clampedAspect / 1.45) * scaleFactor;
  const ryBase = 7.6 * scaleFactor;

  const positions: Record<string, [number, number, number]> = {};
  positions[rootId] = [0, 0, 0.3];

  // Logical angular sectors around the central case so categories cluster cleanly
  const sectorMap: Record<NetworkNodeCategory, number> = {
    "central-case": 0,
    officer: 2.38,
    victim: 2.25,
    case: 2.15, // top-left
    legal: 1.92,
    report: 1.78,
    "evidence-doc": 1.65, // top
    pdf: 1.56,
    image: 1.48,
    video: 1.4,
    audio: 1.32,
    timeline: 1.25,
    tls: 1.2, // top-right-center
    capture: 0.72, // top-right
    auth: 0.56,
    credentials: 0.45,
    malware: 0.34,
    redirect: 0.25, // upper-right
    "url-redirect": 0.14,
    domain: -0.05, // right
    related: -0.35, // lower-right
    email: -0.78, // bottom-right
    messaging: -0.96,
    phone: -1.18, // bottom-right
    sim: -1.32,
    location: -1.42,
    social: -1.52,
    suspect: -1.55, // bottom
    bank: -1.9,
    card: -2.0,
    upi: -2.1,
    payment: -2.2, // bottom-left
    "shared-ip": 2.95, // left
    ip: 2.6, // left
    hosting: 2.32, // upper-left
    "shared-ns": -2.85, // mid-left-lower
    ns: -2.55, // lower-left
  };

  const sorted = [...nonRoot].sort((a, b) => {
    const sa = sectorMap[a.category] ?? 0;
    const sb = sectorMap[b.category] ?? 0;
    return sa - sb;
  });

  // Two spacious concentric elliptical rings sized for wide horizontal node cards
  const innerCount = Math.min(6, Math.max(4, Math.floor(sorted.length * 0.32)));
  const outerCount = Math.max(0, sorted.length - innerCount);

  sorted.forEach((n, idx) => {
    const isInner = idx < innerCount;
    if (isInner) {
      const angle =
        (idx / Math.max(1, innerCount)) * Math.PI * 2 - Math.PI * 0.5;
      positions[n.id] = [
        Math.cos(angle) * rxBase * 0.62,
        Math.sin(angle) * ryBase * 0.62,
        0.1,
      ];
    } else {
      const oIdx = idx - innerCount;
      const step = (Math.PI * 2) / Math.max(1, outerCount);
      const angle = oIdx * step - Math.PI * 0.5 + step * 0.5;
      positions[n.id] = [
        Math.cos(angle) * rxBase * 1.18,
        Math.sin(angle) * ryBase * 1.12,
        -0.08,
      ];
    }
  });

  // Repulsion relaxation matched to actual horizontal card footprints
  const minDistX = 9.6;
  const minDistY = 3.7;
  const ids = nodes.map((n) => n.id);
  const edgeLookup = new Set(edges.map((e) => `${e.from}|${e.to}`));

  for (let iter = 0; iter < 85; iter++) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const aId = ids[i];
        const bId = ids[j];
        const pa = positions[aId];
        const pb = positions[bId];
        if (!pa || !pb) continue;

        const dx = pb[0] - pa[0];
        const dy = pb[1] - pa[1];
        const nx = dx / minDistX;
        const ny = dy / minDistY;
        const d2 = nx * nx + ny * ny;

        if (d2 < 1.0 && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const overlap = (1.0 - d) * 0.34;
          const pushX = (nx / d) * overlap * minDistX;
          const pushY = (ny / d) * overlap * minDistY;

          if (aId !== rootId) {
            pa[0] -= pushX * (bId === rootId ? 1 : 0.5);
            pa[1] -= pushY * (bId === rootId ? 1 : 0.5);
          }
          if (bId !== rootId) {
            pb[0] += pushX * (aId === rootId ? 1 : 0.5);
            pb[1] += pushY * (aId === rootId ? 1 : 0.5);
          }
        }
      }
    }

    for (const id of ids) {
      if (id === rootId) continue;
      const p = positions[id];
      const isDirect =
        edgeLookup.has(`${rootId}|${id}`) || edgeLookup.has(`${id}|${rootId}`);
      const pull = isDirect ? 0.002 : 0.001;
      p[0] *= 1 - pull;
      p[1] *= 1 - pull;
      const maxX = rxBase * 1.42;
      const maxY = ryBase * 1.32;
      p[0] = Math.max(-maxX, Math.min(maxX, p[0]));
      p[1] = Math.max(-maxY, Math.min(maxY, p[1]));
    }
  }

  return positions;
}

function finalizeLayout(
  nodes: NetworkNode[],
  edges: NetworkEdge[],
  rootId: string,
  width: number,
  height: number
): void {
  const aspect = width > 0 && height > 0 ? width / height : 1.78;
  const worldPos = computeResponsiveNetworkLayout(nodes, edges, rootId, aspect);
  let maxX = 1;
  let maxY = 1;
  for (const p of Object.values(worldPos)) {
    maxX = Math.max(maxX, Math.abs(p[0]));
    maxY = Math.max(maxY, Math.abs(p[1]));
  }
  for (const n of nodes) {
    const p = worldPos[n.id] ?? [0, 0, 0];
    n.x3d = p[0];
    n.y3d = p[1];
    n.z3d = p[2];
    // Also populate 2D SVG coords consistently
    n.x = width / 2 + (p[0] / (maxX * 1.25)) * (width / 2);
    n.y = height / 2 - (p[1] / (maxY * 1.25)) * (height / 2);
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
  width = 1440,
  height = 820
): BoardNetworkData {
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

    rawNodes.forEach((rn, idx) => {
      const typeStr = String(
        rn.type ?? rn.kind ?? rn.category ?? (idx === 0 ? "central-case" : "related")
      );
      const label = String(rn.label ?? rn.title ?? rn.value ?? rn.id);
      const cls =
        idx === 0
          ? {
              category: "central-case" as NetworkNodeCategory,
              group: "root" as NetworkNodeGroup,
              filterKey: "core" as const,
            }
          : classifyBackendCategory(typeStr, label);
      const sublabel = String(rn.sublabel ?? rn.subtitle ?? CATEGORY_LABELS[cls.category]);
      const color =
        idx === 0
          ? RISK_COLORS[activeCase.website_risk.risk_level] ?? CATEGORY_COLORS["central-case"]
          : CATEGORY_COLORS[cls.category];

      nodes.push({
        id: rn.id,
        label,
        sublabel,
        categoryLabel: CATEGORY_LABELS[cls.category],
        group: cls.group,
        category: cls.category,
        filterKey: cls.filterKey,
        tier: idx === 0 ? "root" : cls.group === "infra" || cls.category === "payment" ? "primary" : "secondary",
        x: width / 2,
        y: height / 2,
        x3d: 0,
        y3d: 0,
        z3d: 0,
        color,
        riskLevel: (rn.risk_level as CaseRecord["website_risk"]["risk_level"]) ?? undefined,
        caseId: rn.case_id ? String(rn.case_id) : undefined,
        sourceRef: rn.source ? String(rn.source) : "Backend board_nodes",
        details: backendDetailsToList(rn.details, [
          { label: "Node ID", value: rn.id, mono: true },
          { label: "Type", value: typeStr },
          { label: "Identifier", value: label, mono: true },
          ...(rn.evidence ? [{ label: "Evidence", value: String(rn.evidence) }] : []),
        ]),
      });
    });

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const edges: NetworkEdge[] = [];
    rawEdges.forEach((re, idx) => {
      const from = String(re.from ?? re.source ?? "");
      const to = String(re.to ?? re.target ?? "");
      if (!from || !to || !nodeMap.has(from) || !nodeMap.has(to)) return;
      const relType = String(re.relation_type ?? re.relation ?? re.type ?? re.label ?? "Related");
      const sev = normalizeSeverity(re.severity ?? re.status ?? re.strength, relType);
      const style = getRelationStyle(relType, sev);
      const targetNode = nodeMap.get(to);
      const filterKey =
        targetNode && targetNode.filterKey !== "core" ? targetNode.filterKey : "domains";
      const group: Exclude<NetworkNodeGroup, "root"> =
        targetNode && targetNode.group !== "root" ? targetNode.group : "related";

      edges.push({
        id: re.id ?? `be:${idx}:${from}:${to}`,
        from,
        to,
        label: re.label ? String(re.label) : relType,
        relationType: relType,
        color: style.color,
        severity: sev,
        dashed: style.dashed,
        isRedirect: relType.toLowerCase().includes("redirect"),
        strength: re.strength ? String(re.strength) : undefined,
        verificationStatus: re.status ? String(re.status) : sev === "critical" ? "Verified" : "System Match",
        evidence: re.evidence ? String(re.evidence) : re.reason ? String(re.reason) : undefined,
        sourceRef: "Backend board_edges",
        group,
        filterKey,
      });
    });

    finalizeLayout(nodes, edges, rootId, width, height);
    return { rootId, sourceMode: "backend_json", nodes, edges };
  }

  // 2) Derive deterministically from actual extracted CaseRecord evidence
  const nodes: NetworkNode[] = [];
  const edges: NetworkEdge[] = [];
  const rootId = `root:${activeCase.id}`;
  const isConfirmed = activeCase.verification.status === "Confirmed";

  // Center root: Primary investigated case & domain
  nodes.push({
    id: rootId,
    label: activeCase.domain,
    sublabel: `${activeCase.complaint_id} · ${activeCase.website_risk.risk_level} (${activeCase.website_risk.red_flag_percentage}%)`,
    categoryLabel: "Central Case",
    group: "root",
    category: "central-case",
    filterKey: "core",
    tier: "root",
    x: width / 2,
    y: height / 2,
    x3d: 0,
    y3d: 0,
    z3d: 0.25,
    color: RISK_COLORS[activeCase.website_risk.risk_level] ?? CATEGORY_COLORS["central-case"],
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

  // Complaint / Evidence Document node
  const caseNodeId = `case-root:${activeCase.complaint_id}`;
  nodes.push({
    id: caseNodeId,
    label: activeCase.complaint_id,
    sublabel: `NCRP Report · ${activeCase.intel_status}`,
    categoryLabel: "Evidence Document",
    group: "case",
    category: "evidence-doc",
    filterKey: "core",
    tier: "primary",
    x: 0,
    y: 0,
    x3d: 0,
    y3d: 0,
    z3d: 0,
    color: CATEGORY_COLORS["evidence-doc"],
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
    color: RELATION_STYLE_MAP["Reported Domain"].color,
    severity: isConfirmed ? "critical" : "suspicious",
    verificationStatus: activeCase.verification.status,
    sourceRef: "NCRP Complaint Intake",
    evidence: `NCRP complaint ${activeCase.complaint_id} reports ${activeCase.raw_url}.`,
    group: "case",
    filterKey: "domains",
  });

  // Website Capture node
  if (
    activeCase.capture.captured_at ||
    activeCase.capture.http_status !== null ||
    activeCase.capture.page_title
  ) {
    const capId = `cap:${activeCase.id}`;
    nodes.push({
      id: capId,
      label: activeCase.capture.page_title || `Capture (${activeCase.capture.status})`,
      sublabel: activeCase.capture.http_status
        ? `HTTP ${activeCase.capture.http_status} · ${activeCase.capture.status}`
        : activeCase.capture.status,
      categoryLabel: "Website Capture",
      group: "indicator",
      category: "capture",
      filterKey: "domains",
      tier: "primary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.capture,
      imageUrl: activeCase.capture.screenshot_path?.startsWith("data:")
        ? activeCase.capture.screenshot_path
        : null,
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
      color: RELATION_STYLE_MAP["Passive Capture"].color,
      severity: activeCase.capture.screenshot_sha256 ? "suspicious" : "unverified",
      verificationStatus: activeCase.capture.screenshot_sha256 ? "SHA-256 Sealed" : "Pending",
      sourceRef: "Sidecar Passive Capture",
      evidence:
        activeCase.capture.visible_text_excerpt ??
        `Capture status: ${activeCase.capture.status}`,
      group: "indicator",
      filterKey: "domains",
    });
  }

  // TLS Certificate node (from real domain_intel)
  if (activeCase.domain_intel.ssl_issuer) {
    const tlsId = `tls:${activeCase.id}`;
    nodes.push({
      id: tlsId,
      label: activeCase.domain_intel.ssl_issuer,
      sublabel: activeCase.domain_intel.ssl_valid_to
        ? `TLS · Valid to ${activeCase.domain_intel.ssl_valid_to.slice(0, 10)}`
        : "TLS Certificate",
      categoryLabel: "TLS Certificate",
      group: "infra",
      category: "tls",
      filterKey: "ips",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.tls,
      sourceRef: "TLS Handshake Probe",
      details: [
        { label: "Issuer", value: activeCase.domain_intel.ssl_issuer },
        { label: "Subject", value: activeCase.domain_intel.ssl_subject ?? activeCase.domain, mono: true },
        { label: "Valid From", value: activeCase.domain_intel.ssl_valid_from ?? "N/A", mono: true },
        { label: "Valid To", value: activeCase.domain_intel.ssl_valid_to ?? "N/A", mono: true },
      ],
    });
    edges.push({
      id: `edge:${tlsId}`,
      from: rootId,
      to: tlsId,
      label: "TLS Certificate",
      relationType: "TLS Certificate",
      color: RELATION_STYLE_MAP["TLS Certificate"].color,
      severity: "unverified",
      verificationStatus: "Observed via TLS",
      sourceRef: "TLS Handshake Probe",
      evidence: `Certificate issued by ${activeCase.domain_intel.ssl_issuer} for ${activeCase.domain}.`,
      group: "infra",
      filterKey: "ips",
    });
  }

  // Redirect chain nodes
  const redirects = (activeCase.capture.redirect_chain ?? []).filter(Boolean);
  let prevRedirectId = rootId;
  redirects.forEach((hop, idx) => {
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
      sublabel: `Redirect Hop #${idx + 1}`,
      categoryLabel: "Redirect",
      group: "related",
      category: "redirect",
      filterKey: "redirects",
      tier: "primary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.redirect,
      sourceRef: "Passive Capture Redirect Chain",
      details: [
        { label: "Hop #", value: `${idx + 1}`, mono: true },
        { label: "Target URL", value: hop, mono: true },
        { label: "Origin", value: activeCase.raw_url, mono: true },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: prevRedirectId,
      to: id,
      label: `Redirect #${idx + 1}`,
      relationType: "Redirect Chain",
      color: RELATION_STYLE_MAP["Redirect Chain"].color,
      severity: "suspicious",
      dashed: true,
      isRedirect: true,
      verificationStatus: "Observed Redirect",
      sourceRef: "Sidecar Passive Capture",
      evidence: `Observed HTTP redirect to ${hop}.`,
      group: "related",
      filterKey: "redirects",
    });
    prevRedirectId = id;
  });

  // Related Domains (with accurate semantic category for Shared IP / Shared NS / Redirect / Look-alike)
  activeCase.related_domains.forEach((rel, idx) => {
    const id = `rel:${idx}:${rel.domain}`;
    const isRedirectRel = rel.relation_type === "Redirect";
    const isSharedIp = rel.relation_type === "Shared IP";
    const isSharedNs = rel.relation_type === "Shared NS";
    const isSharedSsl = rel.relation_type === "Shared SSL";

    const category: NetworkNodeCategory = isRedirectRel
      ? "redirect"
      : isSharedIp
      ? "shared-ip"
      : isSharedNs
      ? "shared-ns"
      : isSharedSsl
      ? "tls"
      : "domain";

    const severity = normalizeSeverity(rel.strength, rel.relation_type);
    const style = getRelationStyle(rel.relation_type, severity);

    nodes.push({
      id,
      label: rel.domain,
      sublabel: `${rel.relation_type}${rel.strength ? ` · ${rel.strength}` : ""}`,
      categoryLabel: CATEGORY_LABELS[category],
      group: "related",
      category,
      filterKey: isRedirectRel
        ? "redirects"
        : isSharedIp || isSharedNs
        ? "ips"
        : "domains",
      tier: "primary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: style.color,
      relationType: rel.relation_type,
      strength: rel.strength ?? "Medium",
      reason: rel.reason,
      sourceRef: "Infrastructure Correlation",
      details: [
        { label: "Related Domain", value: rel.domain, mono: true },
        { label: "Relation", value: rel.relation_type },
        { label: "Strength", value: rel.strength ?? "Medium" },
        ...(rel.matched_value
          ? [{ label: "Matched Value", value: rel.matched_value, mono: true }]
          : []),
        {
          label: "Evidence",
          value:
            rel.reason ||
            `Correlated with ${activeCase.domain} via ${rel.relation_type}`,
        },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: rel.relation_type,
      relationType: rel.relation_type,
      color: style.color,
      severity,
      dashed: style.dashed,
      isRedirect: isRedirectRel,
      strength: rel.strength ?? "Medium",
      verificationStatus: rel.strength ? `${rel.strength} Confidence` : "Correlated",
      sourceRef: "Infrastructure Correlation",
      evidence: rel.reason || `Linked by ${rel.relation_type}`,
      group: "related",
      filterKey: isRedirectRel
        ? "redirects"
        : isSharedIp || isSharedNs
        ? "ips"
        : "domains",
    });
  });

  // Infrastructure nodes: Resolved IPs, Hosting/ASN, Nameservers
  activeCase.domain_intel.resolved_ips.forEach((ip, idx) => {
    const id = `infra:ip:${idx}:${ip}`;
    nodes.push({
      id,
      label: ip,
      sublabel: activeCase.domain_intel.asn
        ? `IPv4 · ${activeCase.domain_intel.asn}`
        : "Resolved IP (A)",
      categoryLabel: "IP Address",
      group: "infra",
      category: "ip",
      filterKey: "ips",
      tier: "primary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.ip,
      sourceRef: "DNS Resolver",
      details: [
        { label: "IP Address", value: ip, mono: true },
        { label: "Hosting Org", value: activeCase.domain_intel.hosting_org ?? "Unknown" },
        { label: "ASN", value: activeCase.domain_intel.asn ?? "Unknown", mono: true },
        { label: "Registrar", value: activeCase.domain_intel.registrar ?? "Unknown" },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "DNS A Record",
      relationType: "DNS A Record",
      color: RELATION_STYLE_MAP["DNS A Record"].color,
      severity: "suspicious",
      verificationStatus: "DNS Verified",
      sourceRef: "Local DNS Resolver",
      evidence: `${activeCase.domain} resolves to ${ip}.`,
      group: "infra",
      filterKey: "ips",
    });
  });

  if (activeCase.domain_intel.hosting_org || activeCase.domain_intel.asn) {
    const id = `infra:asn:${activeCase.domain_intel.asn ?? activeCase.domain_intel.hosting_org}`;
    nodes.push({
      id,
      label: activeCase.domain_intel.hosting_org ?? activeCase.domain_intel.asn ?? "Hosting",
      sublabel: activeCase.domain_intel.asn
        ? `ASN ${activeCase.domain_intel.asn}`
        : "Hosting Provider",
      categoryLabel: "Hosting / ASN",
      group: "infra",
      category: "hosting",
      filterKey: "ips",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.hosting,
      sourceRef: "WHOIS / RDAP",
      details: [
        { label: "Hosting Org", value: activeCase.domain_intel.hosting_org ?? "Unknown" },
        { label: "ASN", value: activeCase.domain_intel.asn ?? "Unknown", mono: true },
        { label: "CDN / Proxy", value: activeCase.domain_intel.cdn_proxy ?? "None" },
        { label: "Registrar", value: activeCase.domain_intel.registrar ?? "Unknown" },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "Hosted On",
      relationType: "Hosted On",
      color: RELATION_STYLE_MAP["Hosted On"].color,
      severity: "unverified",
      dashed: true,
      verificationStatus: "RDAP / WHOIS",
      sourceRef: "WHOIS / RDAP",
      evidence: `${activeCase.domain} hosted by ${activeCase.domain_intel.hosting_org ?? activeCase.domain_intel.asn}.`,
      group: "infra",
      filterKey: "ips",
    });
  }

  activeCase.domain_intel.nameservers.slice(0, 3).forEach((ns, idx) => {
    const id = `infra:ns:${idx}:${ns}`;
    nodes.push({
      id,
      label: ns,
      sublabel: "Nameserver (NS)",
      categoryLabel: "Shared NS",
      group: "infra",
      category: "shared-ns",
      filterKey: "ips",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS["shared-ns"],
      sourceRef: "DNS NS Record",
      details: [
        { label: "Nameserver", value: ns, mono: true },
        { label: "Domain", value: activeCase.domain, mono: true },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "NS Record",
      relationType: "NS Record",
      color: RELATION_STYLE_MAP["NS Record"].color,
      severity: "unverified",
      dashed: true,
      verificationStatus: "DNS Verified",
      sourceRef: "Local DNS Resolver",
      evidence: `${activeCase.domain} delegates DNS to ${ns}.`,
      group: "infra",
      filterKey: "ips",
    });
  });

  // Payment indicators (UPI IDs + Gateway)
  activeCase.payment_intel.upi_ids.forEach((upi, idx) => {
    const id = `pay:upi:${idx}:${upi}`;
    nodes.push({
      id,
      label: upi,
      sublabel: "UPI Identifier",
      categoryLabel: "UPI Transaction",
      group: "indicator",
      category: "upi",
      filterKey: "payments",
      tier: "primary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.payment,
      sourceRef: "Payment Intelligence",
      details: [
        { label: "UPI ID", value: upi, mono: true },
        { label: "Payment Risk", value: `${activeCase.payment_intel.payment_risk_score}%` },
        { label: "Gateway", value: activeCase.payment_intel.gateway ?? "Unknown" },
        {
          label: "Beneficiary Visible",
          value: activeCase.payment_intel.beneficiary_visible ? "Yes" : "No",
        },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "UPI Payment",
      relationType: "UPI Payment",
      color: RELATION_STYLE_MAP["UPI Payment"].color,
      severity: "critical",
      verificationStatus: "Extracted Indicator",
      sourceRef: "Payment Intelligence",
      evidence: `UPI ID ${upi} extracted from ${activeCase.domain}.`,
      group: "indicator",
      filterKey: "payments",
    });
  });

  if (activeCase.payment_intel.gateway) {
    const id = `pay:gw:${activeCase.payment_intel.gateway}`;
    const isIllegal = activeCase.payment_intel.illegal_gateway_indicator === "Yes";
    nodes.push({
      id,
      label: activeCase.payment_intel.gateway,
      sublabel: "Payment Gateway",
      categoryLabel: "UPI Transaction",
      group: "indicator",
      category: "upi",
      filterKey: "payments",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.payment,
      sourceRef: "Payment Intelligence",
      details: [
        { label: "Gateway", value: activeCase.payment_intel.gateway },
        {
          label: "Domain",
          value: activeCase.payment_intel.gateway_domain ?? "Unknown",
          mono: true,
        },
        {
          label: "Illegal Indicator",
          value: activeCase.payment_intel.illegal_gateway_indicator,
        },
        {
          label: "Modes",
          value: activeCase.payment_intel.modes.join(", ") || "Unknown",
        },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "Uses Gateway",
      relationType: "Uses Gateway",
      color: RELATION_STYLE_MAP["Uses Gateway"].color,
      severity: isIllegal ? "critical" : "suspicious",
      dashed: true,
      verificationStatus: isIllegal ? "High Risk" : "Advisory",
      sourceRef: "Payment Intelligence",
      evidence: `${activeCase.domain} references gateway ${activeCase.payment_intel.gateway}.`,
      group: "indicator",
      filterKey: "payments",
    });
  }

  // Distinct Contact Indicators: Email, Phone, Social/Telegram/WhatsApp
  activeCase.indicators.emails.slice(0, 2).forEach((em, idx) => {
    const id = `sus:em:${idx}:${em}`;
    nodes.push({
      id,
      label: em,
      sublabel: "Email Address",
      categoryLabel: "Email Address",
      group: "indicator",
      category: "email",
      filterKey: "suspects",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.email,
      sourceRef: "Indicator Extractor",
      details: [
        { label: "Email", value: em, mono: true },
        { label: "Source", value: "Extracted from complaint / page" },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "Email Contact",
      relationType: "Email Contact",
      color: RELATION_STYLE_MAP["Email Contact"].color,
      severity: "suspicious",
      dashed: true,
      verificationStatus: "Extracted Indicator",
      sourceRef: "Indicator Extractor",
      evidence: `Email ${em} linked to ${activeCase.complaint_id}.`,
      group: "indicator",
      filterKey: "suspects",
    });
  });

  // Deduplicate phone/whatsapp so identical phone numbers aren't shown redundantly unless distinct channels
  const seenPhones = new Set<string>();
  activeCase.indicators.phones.slice(0, 3).forEach((ph, idx) => {
    seenPhones.add(ph);
    const id = `sus:ph:${idx}:${ph}`;
    nodes.push({
      id,
      label: ph,
      sublabel: "Phone Number",
      categoryLabel: "Phone Number",
      group: "indicator",
      category: "phone",
      filterKey: "suspects",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.phone,
      sourceRef: "Indicator Extractor",
      details: [
        { label: "Phone", value: ph, mono: true },
        { label: "Source", value: "Extracted from complaint / page" },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "Phone Contact",
      relationType: "Phone Contact",
      color: RELATION_STYLE_MAP["Phone Contact"].color,
      severity: "suspicious",
      dashed: true,
      verificationStatus: "Extracted Indicator",
      sourceRef: "Indicator Extractor",
      evidence: `Phone number ${ph} extracted from ${activeCase.complaint_id}.`,
      group: "indicator",
      filterKey: "suspects",
    });
  });

  [
    ...activeCase.indicators.social_handles.slice(0, 2).map((s) => ({
      v: s,
      lbl: "Social Handle",
      cat: "social" as NetworkNodeCategory,
    })),
    ...activeCase.indicators.telegram.slice(0, 1).map((s) => ({
      v: s,
      lbl: "Telegram",
      cat: "messaging" as NetworkNodeCategory,
    })),
    ...activeCase.indicators.whatsapp
      .filter((s) => !seenPhones.has(s))
      .slice(0, 1)
      .map((s) => ({
        v: s,
        lbl: "WhatsApp",
        cat: "messaging" as NetworkNodeCategory,
      })),
  ].forEach((h, idx) => {
    const id = `sus:soc:${idx}:${h.v}`;
    nodes.push({
      id,
      label: h.v,
      sublabel: h.lbl,
      categoryLabel: CATEGORY_LABELS[h.cat],
      group: "indicator",
      category: h.cat,
      filterKey: "suspects",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS[h.cat],
      sourceRef: "Indicator Extractor",
      details: [
        { label: h.lbl, value: h.v, mono: true },
        { label: "Source", value: "Extracted Indicator" },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: h.lbl,
      relationType: h.lbl,
      color: RELATION_STYLE_MAP[h.lbl]?.color ?? CATEGORY_COLORS.suspect,
      severity: "suspicious",
      dashed: true,
      verificationStatus: "Extracted Indicator",
      sourceRef: "Indicator Extractor",
      evidence: `${h.lbl} ${h.v} associated with ${activeCase.complaint_id}.`,
      group: "indicator",
      filterKey: "suspects",
    });
  });

  // Investigating / Verifying Officer (only when actually recorded)
  if (activeCase.verification.verified_by) {
    const id = `officer:${activeCase.id}`;
    nodes.push({
      id,
      label: activeCase.verification.verified_by,
      sublabel: "Investigating Officer",
      categoryLabel: CATEGORY_LABELS.officer,
      group: "case",
      category: "officer",
      filterKey: "related",
      tier: "primary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.officer,
      sourceRef: "Verification Record",
      details: [
        { label: "Officer", value: activeCase.verification.verified_by },
        { label: "Status", value: activeCase.verification.status },
        { label: "Action", value: activeCase.verification.action_recommended },
        ...(activeCase.verification.verified_at
          ? [{ label: "Verified At", value: activeCase.verification.verified_at, mono: true }]
          : []),
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: id,
      to: rootId,
      label: "Investigating",
      relationType: "Related Case",
      color: CATEGORY_COLORS.officer,
      severity: "unverified",
      verificationStatus: activeCase.verification.status,
      sourceRef: "Verification Record",
      evidence: `${activeCase.verification.verified_by} recorded verification on ${activeCase.complaint_id}.`,
      group: "case",
      filterKey: "related",
    });
  }

  // Authentication / Login Form signal (only when actually detected by capture)
  if (activeCase.capture.page_signals?.has_login_form) {
    const id = `auth:login:${activeCase.id}`;
    nodes.push({
      id,
      label: "Credential / Login Form",
      sublabel: "Authentication Surface",
      categoryLabel: CATEGORY_LABELS.auth,
      group: "indicator",
      category: "auth",
      filterKey: "domains",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.auth,
      sourceRef: "Passive Capture Page Signals",
      details: [
        { label: "Signal", value: "Login / Auth Form Detected" },
        { label: "Registration Form", value: activeCase.capture.page_signals.has_registration_form ? "Yes" : "No" },
        { label: "Passive Policy", value: "No credentials submitted" },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "Login Form",
      relationType: "Page Reference",
      color: CATEGORY_COLORS.auth,
      severity: "suspicious",
      dashed: true,
      verificationStatus: "Passive Detection",
      sourceRef: "Sidecar Passive Capture",
      evidence: `Login form observed passively on ${activeCase.domain}.`,
      group: "indicator",
      filterKey: "domains",
    });
  }

  // Legal Notice Action (only when actually recommended/actioned)
  if (activeCase.verification.action_recommended === "Notice") {
    const id = `legal:notice:${activeCase.id}`;
    nodes.push({
      id,
      label: "Section 79(3)(b) Notice",
      sublabel: activeCase.verification.status === "Confirmed" ? "Eligible to Draft" : "Pending Verification",
      categoryLabel: CATEGORY_LABELS.legal,
      group: "case",
      category: "legal",
      filterKey: "related",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS.legal,
      sourceRef: "HITL Legal Gate",
      details: [
        { label: "Legal Basis", value: "IT Act Section 79(3)(b)" },
        { label: "Verification Gate", value: activeCase.verification.status },
        { label: "Action", value: activeCase.verification.action_recommended },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "Legal Action",
      relationType: "Related Case",
      color: CATEGORY_COLORS.legal,
      severity: "suspicious",
      dashed: activeCase.verification.status !== "Confirmed",
      verificationStatus: activeCase.verification.status,
      sourceRef: "HITL Legal Gate",
      evidence: `Officer recommended Notice for ${activeCase.complaint_id}.`,
      group: "case",
      filterKey: "related",
    });
  }

  // Captured Evidence Files (PDF / Image / Video / Audio / Hash records)
  (activeCase.capture.file_hashes ?? []).slice(0, 4).forEach((fh, idx) => {
    const cls = classifyBackendCategory(fh.file_kind, fh.file_path);
    const baseName = fh.file_path.split(/[/\\]/).pop() || fh.file_kind;
    const id = `file:${idx}:${baseName}`;
    nodes.push({
      id,
      label: baseName,
      sublabel: `${fh.file_kind} · SHA-256 Sealed`,
      categoryLabel: CATEGORY_LABELS[cls.category],
      group: "indicator",
      category: cls.category,
      filterKey: "domains",
      tier: "secondary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: CATEGORY_COLORS[cls.category],
      imageUrl:
        cls.category === "image" &&
        fh.file_kind.toLowerCase().includes("screenshot") &&
        activeCase.capture.screenshot_path?.startsWith("data:")
          ? activeCase.capture.screenshot_path
          : null,
      sourceRef: "Immutable Evidence Store",
      details: [
        { label: "File", value: baseName, mono: true },
        { label: "Kind", value: fh.file_kind },
        { label: "SHA-256", value: fh.sha256, mono: true },
        { label: "Size", value: `${fh.size_bytes.toLocaleString()} bytes`, mono: true },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: "Evidence File",
      relationType: "Passive Capture",
      color: CATEGORY_COLORS[cls.category],
      severity: "unverified",
      dashed: true,
      verificationStatus: "SHA-256 Sealed",
      sourceRef: "Immutable Evidence Store",
      evidence: `Sealed evidence artifact ${baseName} linked to ${activeCase.complaint_id}.`,
      group: "indicator",
      filterKey: "domains",
    });
  });

  // Cross-case correlations from real cases only
  const activeIps = new Set(activeCase.domain_intel.resolved_ips);
  const activeUpis = new Set(activeCase.payment_intel.upi_ids);
  const activePhones = new Set(activeCase.indicators.phones);
  const activeRelated = new Set(activeCase.related_domains.map((r) => r.domain));

  const matchedCases: Array<{
    item: CaseRecord;
    reason: string;
    severity: EdgeSeverity;
  }> = [];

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

  matchedCases.slice(0, 6).forEach((m) => {
    const id = `case:${m.item.id}`;
    nodes.push({
      id,
      label: m.item.complaint_id,
      sublabel: `${m.item.domain} · ${m.reason}`,
      categoryLabel: "Related Case",
      group: "case",
      category: "case",
      filterKey: "related",
      tier: "primary",
      x: 0,
      y: 0,
      x3d: 0,
      y3d: 0,
      z3d: 0,
      color: m.severity === "critical" ? "#ef4444" : "#a78bfa",
      riskLevel: m.item.website_risk.risk_level,
      caseId: m.item.id,
      reason: m.reason,
      sourceRef: "Cross-Case Cluster Engine",
      details: [
        { label: "Case ID", value: m.item.complaint_id, mono: true },
        { label: "Domain", value: m.item.domain, mono: true },
        { label: "Link Basis", value: m.reason },
        {
          label: "Risk",
          value: `${m.item.website_risk.red_flag_percentage}% (${m.item.website_risk.risk_level})`,
        },
      ],
    });
    edges.push({
      id: `edge:${id}`,
      from: rootId,
      to: id,
      label: m.reason,
      relationType: "Related Case",
      color: m.severity === "critical" ? "#ef4444" : "#a78bfa",
      severity: m.severity,
      dashed: m.severity !== "critical",
      verificationStatus: m.severity === "critical" ? "Verified Indicator Match" : "Cluster Match",
      sourceRef: "Cross-Case Cluster Engine",
      evidence: `Cross-case correlation with ${m.item.complaint_id} (${m.reason}).`,
      group: "case",
      filterKey: "related",
    });
  });

  finalizeLayout(nodes, edges, rootId, width, height);
  return { rootId, sourceMode: "derived_evidence", nodes, edges };
}
