import type { CaseRecord } from "../types/kavalan";
import type {
  CaseBoardGraph,
  EdgeVerificationStyle,
  EvidenceEdge,
  EvidenceNode,
} from "../types/investigationRoom";
import { captureLabel, riskLabel, categoryLabel, hasCapture } from "./evidence";

/**
 * Deterministically builds a case-specific evidence board graph from real
 * CaseRecord fields. Only creates cards for evidence that actually exists
 * on the selected case — never fabricates missing evidence.
 */
export function buildCaseBoardGraph(
  caseItem: CaseRecord,
  resolvedScreenshotUrl?: string | null
): CaseBoardGraph {
  const isConfirmed = caseItem.verification.status === "Confirmed";
  const captureUrl = resolvedScreenshotUrl ?? undefined;

  const confPct = Math.round(
    caseItem.website_risk.ai_confidence <= 1
      ? caseItem.website_risk.ai_confidence * 100
      : caseItem.website_risk.ai_confidence
  );
  const evParts: string[] = [];
  if (caseItem.capture.screenshot_path) evParts.push("Screenshot");
  if (caseItem.capture.screenshot_sha256) evParts.push("SHA-256");
  if (caseItem.payment_intel.qr_image_path) evParts.push("QR");
  const evidenceAvailable = evParts.length > 0 ? evParts.join(", ") : "None";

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
      { label: "Final URL", value: caseItem.capture.http_status ? caseItem.final_url : "Not observed", mono: true },
      { label: "Intel Status", value: caseItem.intel_status },
      { label: "Blacklist", value: caseItem.blacklist_status },
      {
        label: "Blacklist Source",
        value: caseItem.blacklist_source ?? "None",
      },
      {
        label: "Extracted URLs",
        value: caseItem.indicators.urls.join(", ") || "None",
        mono: true,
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
    badgeText: captureLabel(caseItem),
    imageUrl: captureUrl,
    summary:
      caseItem.capture.visible_text_excerpt ??
      `HTTP ${caseItem.capture.http_status ?? "N/A"} passive capture`,
    sourceRef: `Sidecar capture (${caseItem.capture.captured_at})`,
    fields: [
      { label: "Capture Status", value: captureLabel(caseItem) },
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
        label: "Evidence Available",
        value: evidenceAvailable,
      },
      {
        label: "SHA-256",
        value: caseItem.capture.screenshot_sha256 ?? "Not captured",
        mono: true,
      },
      {
        label: "Capture Timestamp",
        value: caseItem.capture.captured_at || "Not captured",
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
    label: captureUrl ? "Captured URL" : "Capture status",
    explanation: `Capture status for ${caseItem.final_url} (${captureLabel(caseItem)}).`,
    source: "Sidecar Passive Capture",
    status: isConfirmed && captureUrl ? "verified" : "unverified",
  });

  // 3. Risk Assessment (always present)
  nodes.push({
    id: `${caseItem.id}-risk`,
    caseId: caseItem.id,
    kind: "risk",
    title: "Risk Assessment",
    subtitle: `${riskLabel(caseItem)} (${caseItem.website_risk.red_flag_percentage}%)`,
    xPct: 80,
    yPct: 22,
    widthPx: 176,
    rotationDeg: 2.3,
    pinColor: "amber",
    badgeText: "System — Not Verified",
    summary: categoryLabel(caseItem),
    sourceRef: `Deterministic Risk Engine (AI conf ${confPct}%)`,
    fields: [
      {
        label: "Notice",
        value: "System assessment — not verified by officer",
      },
      { label: "Website Type", value: caseItem.website_risk.website_type },
      { label: "Fraud Type", value: categoryLabel(caseItem) },
      {
        label: "Red-Flag % / Risk",
        value: `${caseItem.website_risk.red_flag_percentage}% (${riskLabel(caseItem)})`,
      },
      {
        label: "AI Confidence",
        value: `${confPct}%`,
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
        label: "Domain Age (days)",
        value:
          caseItem.domain_intel.domain_age_days !== null
            ? `${caseItem.domain_intel.domain_age_days}`
            : "Not available",
        mono: true,
      },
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

  // 5. IP & Hosting (always rendered so all 24 Excel columns are visible on the board)
  const hasIpIntel = true;
  {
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
      summary: caseItem.domain_intel.hosting_org ?? "Not available",
      sourceRef: "DNS A/AAAA & ASN Lookup",
      fields: [
        {
          label: "Hosting / IP",
          value: `${caseItem.domain_intel.hosting_org ?? "Not available"} (${caseItem.domain_intel.resolved_ips.join(", ") || "Not available"})`,
          mono: true,
        },
        {
          label: "Resolved IPs",
          value: caseItem.domain_intel.resolved_ips.join(", ") || "Not available",
          mono: true,
        },
        {
          label: "Hosting Org",
          value: caseItem.domain_intel.hosting_org ?? "Not available",
        },
        {
          label: "ASN",
          value: caseItem.domain_intel.asn ?? "Not available",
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
        { label: "Final URL", value: caseItem.capture.http_status ? caseItem.final_url : "Not observed", mono: true },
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

  // 9. Payment & UPI (always rendered so all 24 Excel columns are visible on the board)
  {
    const unavailable = !hasCapture(caseItem) && !caseItem.payment_intel.modes.length && !caseItem.payment_intel.payment_red_flags.length;
    const payModes =
      caseItem.payment_intel.modes.length > 0
        ? caseItem.payment_intel.modes.join(", ")
        : unavailable ? "Unavailable" : "None detected";
    const payFlagsText =
      caseItem.payment_intel.payment_red_flags.length > 0
        ? caseItem.payment_intel.payment_red_flags.map((pf) => pf.label).join("; ")
        : "None";
    const candidatePaymentLinks = caseItem.indicators.urls.filter(
      (u) => u && u !== caseItem.raw_url && u !== caseItem.final_url
    );
    const upiNode: EvidenceNode = {
      id: `${caseItem.id}-upi`,
      caseId: caseItem.id,
      kind: "upi",
      title: "Payment & UPI",
      subtitle:
        caseItem.payment_intel.upi_ids[0] ??
        caseItem.payment_intel.gateway ??
        payModes,
      xPct: 50,
      yPct: 82,
      widthPx: 184,
      rotationDeg: -1.6,
      pinColor: "amber",
      badgeText: unavailable ? "Unknown" : `Pay Risk ${caseItem.payment_intel.payment_risk_score}%`,
      summary: payModes,
      sourceRef: "Payment & UPI Extractor",
      fields: [
        { label: "Payment Mode", value: payModes },
        { label: "Gateway", value: caseItem.payment_intel.gateway ?? "None" },
        {
          label: "Discovered Links (Not Clicked)",
          value:
            candidatePaymentLinks.length > 0
              ? candidatePaymentLinks.join("\n")
              : "None",
          mono: true,
        },
        {
          label: "Anonymous Transfer",
          value: caseItem.payment_intel.anonymous_indicator ? "Yes" : unavailable ? "Unknown" : "No",
        },
        {
          label: "Suspicious Payment",
          value: caseItem.payment_intel.suspicious_indicator ? "Yes" : unavailable ? "Unknown" : "No",
        },
        { label: "Payment Red Flags", value: payFlagsText },
        {
          label: "UPI IDs",
          value: caseItem.payment_intel.upi_ids.join(", ") || "None",
          mono: true,
        },
        {
          label: "Gateway Domain",
          value: caseItem.payment_intel.gateway_domain ?? "None",
          mono: true,
        },
        {
          label: "Illegal Gateway",
          value: unavailable ? "Unknown" : caseItem.payment_intel.illegal_gateway_indicator,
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
      { label: "Human Verification", value: caseItem.verification.status },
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
      { label: "Evidence Available", value: evidenceAvailable },
      {
        label: "Capture Timestamp",
        value: caseItem.capture.captured_at || "Not captured",
        mono: true,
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

  // Group existing evidence nodes into organised horizontal sections (never creating empty sections)
  const sectionDefs: Array<{
    id: string;
    label: string;
    kinds: EvidenceNode["kind"][];
  }> = [
    { id: "case", label: "Case & Capture", kinds: ["complaint", "screenshot"] },
    { id: "risk", label: "Risk & Triage", kinds: ["risk", "notes"] },
    { id: "infra", label: "Domain & Hosting", kinds: ["domain", "ip", "tls"] },
    { id: "payment", label: "Channels & Payment", kinds: ["upi"] },
    { id: "related", label: "Correlated Infrastructure", kinds: ["related"] },
  ];

  const grouped: Array<{ id: string; label: string; items: EvidenceNode[] }> = [];
  const assignedIds = new Set<string>();

  for (const def of sectionDefs) {
    const items = nodes.filter(
      (n) => def.kinds.includes(n.kind) && !assignedIds.has(n.id)
    );
    if (items.length > 0) {
      items.forEach((n) => assignedIds.add(n.id));
      grouped.push({ id: def.id, label: def.label, items });
    }
  }

  const remaining = nodes.filter((n) => !assignedIds.has(n.id));
  if (remaining.length > 0) {
    grouped.push({ id: "other", label: "Additional Evidence", items: remaining });
  }

  // Lay out each section into 2-row columns with a small section gap between groups
  const colSlots: Array<{ sectionId: string; label: string; colIndex: number; items: EvidenceNode[] }> = [];
  let cursorCol = 0;

  grouped.forEach((sec, secIdx) => {
    const secCols = Math.ceil(sec.items.length / 2);
    for (let c = 0; c < secCols; c++) {
      const pair = sec.items.slice(c * 2, c * 2 + 2);
      colSlots.push({
        sectionId: sec.id,
        label: sec.label,
        colIndex: cursorCol,
        items: pair,
      });
      cursorCol += 1;
    }
    if (secIdx < grouped.length - 1) {
      cursorCol += 0.35; // subtle visual breathing room between sections
    }
  });

  const totalColSpan = Math.max(1, cursorCol - 0.35);
  const colPitch = 0.72; // 0.56m card + 0.16m clear gap
  const boardWidthUnits = Math.max(3.6, totalColSpan * colPitch + 0.65);
  const usableHalfW = (boardWidthUnits - 0.24) / 2;
  const contentSpan = (totalColSpan - 1) * colPitch;
  const startX = -contentSpan / 2;

  const sectionAccum = new Map<string, { label: string; sumPct: number; count: number }>();

  colSlots.forEach((slot) => {
    const worldX = startX + slot.colIndex * colPitch;
    const xPct = 50 + (worldX / usableHalfW) * 50;

    slot.items.forEach((n, rowIdx) => {
      n.xPct = xPct;
      n.yPct = slot.items.length === 1 ? 48 : rowIdx === 0 ? 29 : 71;
    });

    const cur = sectionAccum.get(slot.sectionId) ?? {
      label: slot.label,
      sumPct: 0,
      count: 0,
    };
    cur.sumPct += xPct;
    cur.count += 1;
    sectionAccum.set(slot.sectionId, cur);
  });

  const sections = Array.from(sectionAccum.entries()).map(([id, v]) => ({
    id,
    label: v.label,
    xPct: v.sumPct / v.count,
  }));

  return {
    caseId: caseItem.id,
    nodes,
    edges,
    boardWidthUnits,
    sections,
  };
}
