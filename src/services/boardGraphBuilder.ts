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
 * CaseRecord fields. Only creates cards for evidence that actually exists
 * on the selected case — never fabricates missing evidence.
 */
export function buildCaseBoardGraph(caseItem: CaseRecord): CaseBoardGraph {
  const isConfirmed = caseItem.verification.status === "Confirmed";
  const gradCamUrl = getGradCamPreviewUrl(caseItem);
  const captureUrl = caseItem.capture.screenshot_path ?? gradCamUrl;

  const nodes: EvidenceNode[] = [];
  const edges: EvidenceEdge[] = [];

  // 1. NCRP Complaint (always present)
  nodes.push({
    id: `${caseItem.id}-complaint`,
    caseId: caseItem.id,
    kind: "complaint",
    title: "NCRP Complaint",
    subtitle: caseItem.complaint_id,
    xPct: 20,
    yPct: 22,
    widthPx: 190,
    rotationDeg: -2.0,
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
  });

  // 2. Website Capture (always present when capture exists)
  nodes.push({
    id: `${caseItem.id}-screenshot`,
    caseId: caseItem.id,
    kind: "screenshot",
    title: "Website Capture",
    subtitle: caseItem.capture.page_title ?? caseItem.domain,
    xPct: 50,
    yPct: 22,
    widthPx: 224,
    rotationDeg: 1.0,
    pinColor: "red",
    badgeText: caseItem.capture.status,
    imageUrl: captureUrl,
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
  });

  edges.push({
    id: `${caseItem.id}-e-complaint-screenshot`,
    from: `${caseItem.id}-complaint`,
    to: `${caseItem.id}-screenshot`,
    label: "Captured URL",
    explanation: `Passive capture executed for ${caseItem.final_url} (${caseItem.capture.status}).`,
    source: "Sidecar Passive Capture",
    status: caseItem.capture.screenshot_sha256 ? "verified" : "unverified",
  });

  // 3. Risk Assessment (always present)
  nodes.push({
    id: `${caseItem.id}-risk`,
    caseId: caseItem.id,
    kind: "risk",
    title: "Risk Assessment",
    subtitle: `${caseItem.website_risk.risk_level} (${caseItem.website_risk.red_flag_percentage}%)`,
    xPct: 80,
    yPct: 22,
    widthPx: 176,
    rotationDeg: 2.3,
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
  });

  edges.push({
    id: `${caseItem.id}-e-screenshot-risk`,
    from: `${caseItem.id}-screenshot`,
    to: `${caseItem.id}-risk`,
    label: "Risk Signals",
    explanation: `${caseItem.website_risk.website_red_flags.length} red-flag signals evaluated (${caseItem.website_risk.red_flag_percentage}%).`,
    source: "Risk Engine (Advisory)",
    status: isConfirmed ? "verified" : "potential",
  });

  // 4. Domain & WHOIS
  nodes.push({
    id: `${caseItem.id}-domain`,
    caseId: caseItem.id,
    kind: "domain",
    title: "Domain & WHOIS",
    subtitle: caseItem.domain,
    xPct: 20,
    yPct: 52,
    widthPx: 184,
    rotationDeg: 1.4,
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
  });

  edges.push({
    id: `${caseItem.id}-e-complaint-domain`,
    from: `${caseItem.id}-complaint`,
    to: `${caseItem.id}-domain`,
    label: "Reported Domain",
    explanation: `Extracted domain ${caseItem.domain} from NCRP complaint ${caseItem.complaint_id}.`,
    source: "NCRP Indicator Extractor",
    status: "verified",
  });

  // 5. IP & Hosting (only if IP/ASN/Hosting data exists)
  const hasIpIntel =
    caseItem.domain_intel.resolved_ips.length > 0 ||
    caseItem.domain_intel.hosting_org !== null ||
    caseItem.domain_intel.asn !== null;

  if (hasIpIntel) {
    nodes.push({
      id: `${caseItem.id}-ip`,
      caseId: caseItem.id,
      kind: "ip",
      title: "IP & Hosting",
      subtitle: caseItem.domain_intel.resolved_ips[0] ?? "Unresolved",
      xPct: 50,
      yPct: 52,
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
    });

    edges.push({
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
    });
  }

  // 6. TLS Certificate (only if SSL info exists)
  if (caseItem.domain_intel.ssl_issuer || caseItem.domain_intel.ssl_valid_to) {
    nodes.push({
      id: `${caseItem.id}-tls`,
      caseId: caseItem.id,
      kind: "tls",
      title: "TLS Certificate",
      subtitle: caseItem.domain_intel.ssl_issuer ?? "TLS Info",
      xPct: 80,
      yPct: 52,
      widthPx: 174,
      rotationDeg: -1.8,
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
    });

    if (hasIpIntel) {
      edges.push({
        id: `${caseItem.id}-e-ip-tls`,
        from: `${caseItem.id}-ip`,
        to: `${caseItem.id}-tls`,
        label: "TLS Endpoint",
        explanation: `TLS certificate issued by ${caseItem.domain_intel.ssl_issuer ?? "Unknown"}.`,
        source: "TLS Handshake",
        status: "verified",
      });
    }
  }

  // Dynamic Row 3 nodes: only include evidence that actually exists for this case!
  const row3Nodes: EvidenceNode[] = [];

  // 7. Redirect Chain (only when raw_url !== final_url)
  if (caseItem.raw_url !== caseItem.final_url) {
    const redirectNode: EvidenceNode = {
      id: `${caseItem.id}-redirect`,
      caseId: caseItem.id,
      kind: "related",
      title: "Redirect Chain",
      subtitle: caseItem.final_url,
      xPct: 50,
      yPct: 82,
      widthPx: 176,
      rotationDeg: -1.2,
      pinColor: "amber",
      badgeText: "URL Redirect",
      summary: `${caseItem.raw_url} → ${caseItem.final_url}`,
      sourceRef: "Sidecar Navigation Trace",
      fields: [
        { label: "Initial URL", value: caseItem.raw_url, mono: true },
        { label: "Final URL", value: caseItem.final_url, mono: true },
      ],
    };
    nodes.push(redirectNode);
    row3Nodes.push(redirectNode);

    edges.push({
      id: `${caseItem.id}-e-complaint-redirect`,
      from: `${caseItem.id}-complaint`,
      to: redirectNode.id,
      label: "Redirect Trace",
      explanation: `Initial complaint URL redirected to ${caseItem.final_url}.`,
      source: "Sidecar Passive Capture",
      status: "verified",
    });
  }

  // 8. Messaging / Social Handles (only when Telegram, WhatsApp, or Social handles exist)
  const hasSocial =
    caseItem.indicators.telegram.length > 0 ||
    caseItem.indicators.whatsapp.length > 0 ||
    caseItem.indicators.social_handles.length > 0;

  if (hasSocial) {
    const primaryHandle =
      caseItem.indicators.telegram[0] ??
      caseItem.indicators.social_handles[0] ??
      caseItem.indicators.whatsapp[0] ??
      "Contact";
    const socialNode: EvidenceNode = {
      id: `${caseItem.id}-social`,
      caseId: caseItem.id,
      kind: "complaint",
      title: "Suspect Channels",
      subtitle: primaryHandle,
      xPct: 50,
      yPct: 82,
      widthPx: 178,
      rotationDeg: 1.3,
      pinColor: "amber",
      badgeText:
        caseItem.indicators.telegram.length > 0 ? "Telegram" : "Messaging",
      summary: [
        ...caseItem.indicators.telegram,
        ...caseItem.indicators.whatsapp,
        ...caseItem.indicators.social_handles,
      ].join(", "),
      sourceRef: "NCRP Indicator Extractor",
      fields: [
        {
          label: "Telegram",
          value: caseItem.indicators.telegram.join(", ") || "None",
          mono: true,
        },
        {
          label: "WhatsApp",
          value: caseItem.indicators.whatsapp.join(", ") || "None",
          mono: true,
        },
        {
          label: "Social Handles",
          value: caseItem.indicators.social_handles.join(", ") || "None",
          mono: true,
        },
      ],
    };
    nodes.push(socialNode);
    row3Nodes.push(socialNode);

    edges.push({
      id: `${caseItem.id}-e-complaint-social`,
      from: `${caseItem.id}-complaint`,
      to: socialNode.id,
      label: "Suspect Handle",
      explanation: `Extracted suspect contact/channel (${primaryHandle}) from case indicators.`,
      source: "Indicator Extractor",
      status: "potential",
    });
  }

  // 9. Payment & UPI (only when payment modes, UPIs, gateway, or payment flags exist)
  const hasPayment =
    caseItem.payment_intel.upi_ids.length > 0 ||
    caseItem.payment_intel.modes.length > 0 ||
    caseItem.payment_intel.gateway !== null ||
    caseItem.payment_intel.payment_red_flags.length > 0;

  if (hasPayment) {
    const upiNode: EvidenceNode = {
      id: `${caseItem.id}-upi`,
      caseId: caseItem.id,
      kind: "upi",
      title: "Payment & UPI",
      subtitle:
        caseItem.payment_intel.upi_ids[0] ??
        caseItem.payment_intel.gateway ??
        caseItem.payment_intel.modes[0] ??
        "Payment",
      xPct: 50,
      yPct: 82,
      widthPx: 184,
      rotationDeg: -1.6,
      pinColor: "amber",
      badgeText: `Pay Risk ${caseItem.payment_intel.payment_risk_score}%`,
      summary:
        caseItem.payment_intel.modes.join(", ") || "Payment trace detected",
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
    };
    nodes.push(upiNode);
    row3Nodes.push(upiNode);

    edges.push({
      id: `${caseItem.id}-e-screenshot-upi`,
      from: `${caseItem.id}-screenshot`,
      to: upiNode.id,
      label: "Payment Trace",
      explanation:
        caseItem.payment_intel.upi_ids.length > 0
          ? `Extracted UPI IDs: ${caseItem.payment_intel.upi_ids.join(", ")}.`
          : `Payment modes: ${caseItem.payment_intel.modes.join(", ")}.`,
      source: "Payment & UPI Analyzer",
      status:
        caseItem.payment_intel.upi_ids.length > 0 ? "potential" : "unverified",
    });
  }

  // 10. Officer Notes (always present)
  const notesNode: EvidenceNode = {
    id: `${caseItem.id}-notes`,
    caseId: caseItem.id,
    kind: "notes",
    title: "Officer Notes",
    subtitle: caseItem.verification.status,
    xPct: 50,
    yPct: 82,
    widthPx: 184,
    rotationDeg: 1.5,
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
  };
  nodes.push(notesNode);
  row3Nodes.push(notesNode);

  edges.push({
    id: `${caseItem.id}-e-risk-notes`,
    from: `${caseItem.id}-risk`,
    to: notesNode.id,
    label: "Officer Review",
    explanation: `Verification status: ${caseItem.verification.status} (${caseItem.verification.action_recommended}).`,
    source: "Officer Verification Log",
    status: isConfirmed ? "verified" : "unverified",
  });

  // 11. Related Domains (0..N from backend correlation)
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

    if (hasIpIntel) {
      edges.push({
        id: `${caseItem.id}-e-rel-${idx}`,
        from: `${caseItem.id}-ip`,
        to: relId,
        label: rel.relation_type,
        explanation: `${caseItem.domain} shares ${rel.relation_type} with ${rel.domain}.`,
        source: "Infrastructure Correlation",
        status: edgeStatus,
      });
    }
  });

  // Evenly space Row 3 cards across xPct [18..82] so no cards overlap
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
