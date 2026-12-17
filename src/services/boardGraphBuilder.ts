import type { CaseRecord } from "../types/kavalan";
import type {
  CaseBoardGraph,
  EdgeVerificationStyle,
  EvidenceEdge,
  EvidenceNode,
} from "../types/investigationRoom";
import { getGradCamPreviewUrl } from "../mocks/mockCases";

/**
 * Deterministically builds a case-specific evidence board graph from real
 * CaseRecord fields. Never fabricates evidence or relationships.
 */
export function buildCaseBoardGraph(caseItem: CaseRecord): CaseBoardGraph {
  const isConfirmed = caseItem.verification.status === "Confirmed";
  const gradCamUrl = getGradCamPreviewUrl(caseItem);
  const captureUrl = caseItem.capture.screenshot_path ?? gradCamUrl;

  const nodes: EvidenceNode[] = [
    {
      id: `${caseItem.id}-complaint`,
      caseId: caseItem.id,
      kind: "complaint",
      title: "NCRP Complaint",
      subtitle: caseItem.complaint_id,
      xPct: 20,
      yPct: 24,
      widthPx: 190,
      rotationDeg: -2.2,
      pinColor: "red",
      badgeText: caseItem.intel_status,
      summary: `Target: ${caseItem.raw_url}`,
      sourceRef: `SQLite cases.${caseItem.id}`,
      fields: [
        { label: "Complaint ID", value: caseItem.complaint_id, mono: true },
        { label: "Raw URL", value: caseItem.raw_url, mono: true },
        { label: "Final URL", value: caseItem.final_url, mono: true },
        { label: "Intel Status", value: caseItem.intel_status },
        { label: "Blacklist", value: caseItem.blacklist_status },
        {
          label: "Blacklist Source",
          value: caseItem.blacklist_source ?? "None",
        },
        {
          label: "Phones",
          value: caseItem.indicators.phones.join(", ") || "None",
          mono: true,
        },
        {
          label: "Emails",
          value: caseItem.indicators.emails.join(", ") || "None",
          mono: true,
        },
      ],
    },
    {
      id: `${caseItem.id}-screenshot`,
      caseId: caseItem.id,
      kind: "screenshot",
      title: "Website Capture",
      subtitle: caseItem.capture.page_title ?? caseItem.domain,
      xPct: 48,
      yPct: 23,
      widthPx: 224,
      rotationDeg: 1.1,
      pinColor: "red",
      badgeText: caseItem.capture.status,
      imageUrl: captureUrl || gradCamUrl,
      summary:
        caseItem.capture.visible_text_excerpt ??
        `HTTP ${caseItem.capture.http_status ?? "N/A"} passive capture`,
      sourceRef: `Sidecar capture (${caseItem.capture.captured_at})`,
      fields: [
        { label: "Capture Status", value: caseItem.capture.status },
        {
          label: "HTTP Status",
          value: caseItem.capture.http_status?.toString() ?? "N/A",
          mono: true,
        },
        {
          label: "Page Title",
          value: caseItem.capture.page_title ?? "Unavailable",
        },
        {
          label: "SHA-256",
          value: caseItem.capture.screenshot_sha256 ?? "Not captured",
          mono: true,
        },
        {
          label: "Captured At",
          value: caseItem.capture.captured_at,
          mono: true,
        },
        {
          label: "Excerpt",
          value: caseItem.capture.visible_text_excerpt ?? "None",
        },
      ],
    },
    {
      id: `${caseItem.id}-risk`,
      caseId: caseItem.id,
      kind: "risk",
      title: "Risk Assessment",
      subtitle: `${caseItem.website_risk.risk_level} (${caseItem.website_risk.red_flag_percentage}%)`,
      xPct: 79,
      yPct: 22,
      widthPx: 176,
      rotationDeg: 2.6,
      pinColor: "amber",
      badgeText: "System — Not Verified",
      summary: caseItem.website_risk.fraud_type,
      sourceRef: `Deterministic Risk Engine (AI conf ${Math.round(caseItem.website_risk.ai_confidence * 100)}%)`,
      fields: [
        {
          label: "Notice",
          value: "System assessment — not verified by officer",
        },
        { label: "Website Type", value: caseItem.website_risk.website_type },
        { label: "Fraud Type", value: caseItem.website_risk.fraud_type },
        {
          label: "Risk Score",
          value: `${caseItem.website_risk.red_flag_percentage}% (${caseItem.website_risk.risk_level})`,
        },
        {
          label: "AI Confidence",
          value: `${Math.round(caseItem.website_risk.ai_confidence * 100)}%`,
        },
        ...caseItem.website_risk.website_red_flags.map((flag) => ({
          label: `${flag.category} Flag (+${flag.weight})`,
          value: `${flag.label}: ${flag.reason}`,
        })),
      ],
    },
    {
      id: `${caseItem.id}-domain`,
      caseId: caseItem.id,
      kind: "domain",
      title: "Domain & WHOIS",
      subtitle: caseItem.domain,
      xPct: 20,
      yPct: 56,
      widthPx: 184,
      rotationDeg: 1.5,
      pinColor: "blue",
      badgeText:
        caseItem.domain_intel.domain_age_days !== null
          ? `${caseItem.domain_intel.domain_age_days}d old`
          : undefined,
      summary: `Registrar: ${caseItem.domain_intel.registrar ?? "Unknown"}`,
      sourceRef: "RDAP / WHOIS & DNS Lookup",
      fields: [
        { label: "Domain", value: caseItem.domain, mono: true },
        {
          label: "Registrar",
          value: caseItem.domain_intel.registrar ?? "Unknown",
        },
        {
          label: "Created",
          value: caseItem.domain_intel.created_at ?? "Unknown",
          mono: true,
        },
        {
          label: "Expires",
          value: caseItem.domain_intel.expires_at ?? "Unknown",
          mono: true,
        },
        {
          label: "Nameservers",
          value: caseItem.domain_intel.nameservers.join(", ") || "None",
          mono: true,
        },
        {
          label: "MX Records",
          value: caseItem.domain_intel.mx_records.join(", ") || "None",
          mono: true,
        },
      ],
    },
    {
      id: `${caseItem.id}-ip`,
      caseId: caseItem.id,
      kind: "ip",
      title: "IP & Hosting",
      subtitle: caseItem.domain_intel.resolved_ips[0] ?? "Unresolved",
      xPct: 48,
      yPct: 55,
      widthPx: 178,
      rotationDeg: -1.4,
      pinColor: "blue",
      badgeText: caseItem.domain_intel.asn ?? undefined,
      summary: caseItem.domain_intel.hosting_org ?? "Unknown Hosting",
      sourceRef: "DNS A/AAAA & ASN Lookup",
      fields: [
        {
          label: "Resolved IPs",
          value: caseItem.domain_intel.resolved_ips.join(", ") || "None",
          mono: true,
        },
        {
          label: "Hosting Org",
          value: caseItem.domain_intel.hosting_org ?? "Unknown",
        },
        {
          label: "ASN",
          value: caseItem.domain_intel.asn ?? "Unknown",
          mono: true,
        },
      ],
    },
    {
      id: `${caseItem.id}-tls`,
      caseId: caseItem.id,
      kind: "tls",
      title: "TLS Certificate",
      subtitle: caseItem.domain_intel.ssl_issuer ?? "No TLS Info",
      xPct: 78,
      yPct: 52,
      widthPx: 174,
      rotationDeg: -2.0,
      pinColor: "green",
      summary: `Valid until ${caseItem.domain_intel.ssl_valid_to ?? "Unknown"}`,
      sourceRef: "Passive TLS Handshake",
      fields: [
        {
          label: "SSL Issuer",
          value: caseItem.domain_intel.ssl_issuer ?? "Unavailable",
        },
        {
          label: "Valid To",
          value: caseItem.domain_intel.ssl_valid_to ?? "Unavailable",
          mono: true,
        },
      ],
    },
    {
      id: `${caseItem.id}-upi`,
      caseId: caseItem.id,
      kind: "upi",
      title: "Payment & UPI",
      subtitle:
        caseItem.payment_intel.upi_ids[0] ??
        caseItem.payment_intel.gateway ??
        "No UPI Detected",
      xPct: 28,
      yPct: 82,
      widthPx: 194,
      rotationDeg: -1.8,
      pinColor: "amber",
      badgeText: `Pay Risk ${caseItem.payment_intel.payment_risk_score}%`,
      summary:
        caseItem.payment_intel.modes.join(", ") || "No payment modes detected",
      sourceRef: "Payment & UPI Extractor",
      fields: [
        {
          label: "UPI IDs",
          value: caseItem.payment_intel.upi_ids.join(", ") || "None",
          mono: true,
        },
        {
          label: "Modes",
          value: caseItem.payment_intel.modes.join(", ") || "None",
        },
        {
          label: "Gateway",
          value: caseItem.payment_intel.gateway ?? "None",
        },
        {
          label: "Gateway Domain",
          value: caseItem.payment_intel.gateway_domain ?? "None",
          mono: true,
        },
        {
          label: "Illegal Gateway",
          value: caseItem.payment_intel.illegal_gateway_indicator,
        },
        ...caseItem.payment_intel.payment_red_flags.map((pf) => ({
          label: `${pf.code} (+${pf.weight})`,
          value: `${pf.label}: ${pf.reason}`,
        })),
      ],
    },
    {
      id: `${caseItem.id}-notes`,
      caseId: caseItem.id,
      kind: "notes",
      title: "Officer Notes",
      subtitle: caseItem.verification.status,
      xPct: 72,
      yPct: 82,
      widthPx: 192,
      rotationDeg: 1.7,
      pinColor: isConfirmed ? "green" : "amber",
      badgeText: caseItem.verification.action_recommended,
      summary:
        caseItem.verification.reviewer_remarks ||
        "Pending officer review & remarks.",
      sourceRef: "HITL Verification Record",
      fields: [
        { label: "Status", value: caseItem.verification.status },
        {
          label: "Verified Category",
          value: caseItem.verification.verified_category ?? "Not verified yet",
        },
        {
          label: "Recommended Action",
          value: caseItem.verification.action_recommended,
        },
        {
          label: "Remarks",
          value: caseItem.verification.reviewer_remarks || "None",
        },
      ],
    },
  ];

  const edges: EvidenceEdge[] = [
    {
      id: `${caseItem.id}-e-complaint-screenshot`,
      from: `${caseItem.id}-complaint`,
      to: `${caseItem.id}-screenshot`,
      label: "Captured URL",
      explanation: `Passive capture executed for ${caseItem.final_url} (${caseItem.capture.status}).`,
      source: "Sidecar Passive Capture",
      status: caseItem.capture.screenshot_sha256 ? "verified" : "unverified",
    },
    {
      id: `${caseItem.id}-e-complaint-domain`,
      from: `${caseItem.id}-complaint`,
      to: `${caseItem.id}-domain`,
      label: "Reported Domain",
      explanation: `Extracted domain ${caseItem.domain} from NCRP complaint ${caseItem.complaint_id}.`,
      source: "NCRP Indicator Extractor",
      status: "verified",
    },
    {
      id: `${caseItem.id}-e-domain-ip`,
      from: `${caseItem.id}-domain`,
      to: `${caseItem.id}-ip`,
      label: "DNS Resolution",
      explanation: `${caseItem.domain} resolves to ${caseItem.domain_intel.resolved_ips.join(", ") || "no IPs"}.`,
      source: "DNS A/AAAA Lookup",
      status:
        caseItem.domain_intel.resolved_ips.length > 0
          ? "verified"
          : "unverified",
    },
    {
      id: `${caseItem.id}-e-ip-tls`,
      from: `${caseItem.id}-ip`,
      to: `${caseItem.id}-tls`,
      label: "TLS Endpoint",
      explanation: `TLS certificate issued by ${caseItem.domain_intel.ssl_issuer ?? "Unknown"}.`,
      source: "TLS Handshake",
      status: caseItem.domain_intel.ssl_issuer ? "verified" : "unverified",
    },
    {
      id: `${caseItem.id}-e-screenshot-risk`,
      from: `${caseItem.id}-screenshot`,
      to: `${caseItem.id}-risk`,
      label: "Risk Signals",
      explanation: `${caseItem.website_risk.website_red_flags.length} red-flag signals evaluated (${caseItem.website_risk.red_flag_percentage}%).`,
      source: "Risk Engine (Advisory)",
      status: isConfirmed ? "verified" : "potential",
    },
    {
      id: `${caseItem.id}-e-screenshot-upi`,
      from: `${caseItem.id}-screenshot`,
      to: `${caseItem.id}-upi`,
      label: "Payment Trace",
      explanation:
        caseItem.payment_intel.upi_ids.length > 0
          ? `Extracted UPI IDs: ${caseItem.payment_intel.upi_ids.join(", ")}.`
          : `Payment modes: ${caseItem.payment_intel.modes.join(", ") || "None"}.`,
      source: "Payment & UPI Analyzer",
      status:
        caseItem.payment_intel.upi_ids.length > 0 ? "potential" : "unverified",
    },
    {
      id: `${caseItem.id}-e-risk-notes`,
      from: `${caseItem.id}-risk`,
      to: `${caseItem.id}-notes`,
      label: "Officer Review",
      explanation: `Verification status: ${caseItem.verification.status} (${caseItem.verification.action_recommended}).`,
      source: "Officer Verification Log",
      status: isConfirmed ? "verified" : "unverified",
    },
  ];

  // Dynamically add related domain nodes & edges from backend correlation
  // Distribute Row 3 items (UPI, Notes, Related Domains) evenly so cards never overlap
  const row3Nodes: EvidenceNode[] = [];
  const upiNodeIdx = nodes.findIndex((n) => n.kind === "upi");
  const notesNodeIdx = nodes.findIndex((n) => n.kind === "notes");
  if (upiNodeIdx !== -1) row3Nodes.push(nodes[upiNodeIdx]);
  if (notesNodeIdx !== -1) row3Nodes.push(nodes[notesNodeIdx]);

  caseItem.related_domains.forEach((rel, idx) => {
    const relId = `${caseItem.id}-rel-${idx}`;
    const relNode: EvidenceNode = {
      id: relId,
      caseId: caseItem.id,
      kind: "related",
      title: rel.relation_type,
      subtitle: rel.domain,
      xPct: 50,
      yPct: 82,
      widthPx: 168,
      rotationDeg: idx % 2 === 0 ? -1.4 : 1.6,
      pinColor: "red",
      badgeText: rel.relation_type,
      summary: `Linked to ${caseItem.domain} via ${rel.relation_type}`,
      sourceRef: "Infrastructure Correlation Engine",
      fields: [
        { label: "Related Domain", value: rel.domain, mono: true },
        { label: "Relation Type", value: rel.relation_type },
        { label: "Root Case Domain", value: caseItem.domain, mono: true },
      ],
    };
    nodes.push(relNode);
    row3Nodes.push(relNode);

    const edgeStatus: EdgeVerificationStyle =
      rel.relation_type === "Shared IP" || rel.relation_type === "Redirect"
        ? "verified"
        : "potential";

    edges.push({
      id: `${caseItem.id}-e-rel-${idx}`,
      from: `${caseItem.id}-ip`,
      to: relId,
      label: rel.relation_type,
      explanation: `${caseItem.domain} shares ${rel.relation_type} with ${rel.domain}.`,
      source: "Infrastructure Correlation",
      status: edgeStatus,
    });
  });

  // Evenly space Row 3 cards across xPct [18..82]
  row3Nodes.forEach((n, i) => {
    const count = row3Nodes.length;
    n.xPct = count === 1 ? 50 : 18 + (i / (count - 1)) * 64;
    n.yPct = 83;
  });

  return {
    caseId: caseItem.id,
    nodes,
    edges,
  };
}
