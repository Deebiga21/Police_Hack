import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  CreditCard,
  FileText,
  Globe,
  Link2,
  Network,
  Server,
  Shield,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  CaseBoardGraph,
  EvidenceField,
  EvidenceNode,
} from "../../types/investigationRoom";
import { EvidenceScrollContainer } from "./EvidenceScrollContainer";

interface EvidencePaperContentProps {
  node: EvidenceNode;
  graph: CaseBoardGraph;
  onSelectNode: (node: EvidenceNode) => void;
  onClose: () => void;
  onScanUrl?: (url: string) => void;
}

function getEvidenceIcon(kind: EvidenceNode["kind"]) {
  switch (kind) {
    case "screenshot":
      return Camera;
    case "complaint":
      return FileText;
    case "domain":
      return Globe;
    case "ip":
      return Server;
    case "tls":
      return ShieldCheck;
    case "upi":
      return CreditCard;
    case "risk":
      return AlertTriangle;
    case "notes":
      return ClipboardCheck;
    case "related":
      return Network;
  }
}

function getDocumentReportTitle(node: EvidenceNode): string {
  switch (node.kind) {
    case "tls":
      return "TLS CERTIFICATE REPORT";
    case "domain":
      return "DOMAIN & WHOIS REPORT";
    case "screenshot":
      return "WEBSITE CAPTURE REPORT";
    case "complaint":
      return "NCRP COMPLAINT DOSSIER";
    case "ip":
      return "IP & HOSTING INTELLIGENCE";
    case "upi":
      return "PAYMENT & UPI EVIDENCE";
    case "risk":
      return "SYSTEM RISK ASSESSMENT";
    case "notes":
      return "OFFICER INVESTIGATION NOTES";
    case "related":
      return "CORRELATED INFRASTRUCTURE";
  }
}

function getStatusTone(node: EvidenceNode): "good" | "warn" | "danger" {
  const text = `${node.badgeText ?? ""} ${node.subtitle}`.toLowerCase();
  if (
    text.includes("critical") ||
    text.includes("high") ||
    text.includes("malicious") ||
    text.includes("blacklisted")
  ) {
    return "danger";
  }
  if (
    text.includes("medium") ||
    text.includes("pending") ||
    text.includes("monitor") ||
    text.includes("captcha") ||
    text.includes("not verified")
  ) {
    return "warn";
  }
  return "good";
}

function buildDocumentSections(
  node: EvidenceNode
): Array<{ heading: string; fields: EvidenceField[] }> {
  const used = new Set<EvidenceField>();
  const pick = (labels: string[]) => {
    const matched = node.fields.filter((f) => labels.includes(f.label));
    matched.forEach((f) => used.add(f));
    return matched;
  };
  const rest = () => node.fields.filter((f) => !used.has(f));

  if (node.kind === "domain") {
    const domainInfo = pick(["Domain", "Registrar", "Created", "Expires"]);
    const dnsRecords = pick(["Nameservers", "IP Addresses", "MX Records"]);
    const extra = rest();
    return [
      { heading: "Domain Information", fields: domainInfo },
      { heading: "DNS Records", fields: dnsRecords },
      { heading: "Additional Domain Intelligence", fields: extra },
    ].filter((s) => s.fields.length > 0);
  }

  if (node.kind === "screenshot") {
    const captureDetails = pick([
      "Capture Status",
      "HTTP Status",
      "Page Title",
      "Captured At",
    ]);
    const hashFields = pick(["SHA-256"]);
    const excerptFields = pick(["Excerpt"]);
    const extra = rest();
    return [
      { heading: "Capture & HTTP Details", fields: captureDetails },
      { heading: "Cryptographic Evidence Hash", fields: hashFields },
      { heading: "Extracted Visible Text", fields: excerptFields },
      { heading: "Additional Capture Metadata", fields: extra },
    ].filter((s) => s.fields.length > 0);
  }

  if (node.kind === "complaint") {
    const caseMeta = pick(["Complaint ID", "Raw URL", "Final URL"]);
    const intelMeta = pick(["Intel Status", "Blacklist", "Blacklist Source"]);
    const indicators = pick(["Phones", "Emails"]);
    const extra = rest();
    return [
      { heading: "NCRP Case & Target URLs", fields: caseMeta },
      { heading: "Intelligence & Blacklist Status", fields: intelMeta },
      { heading: "Extracted Suspect Identifiers", fields: indicators },
      { heading: "Additional Complaint Details", fields: extra },
    ].filter((s) => s.fields.length > 0);
  }

  if (node.kind === "ip") {
    return [{ heading: "IP & Hosting Intelligence", fields: node.fields }];
  }

  if (node.kind === "tls") {
    return [{ heading: "Certificate Overview", fields: node.fields }];
  }

  if (node.kind === "upi") {
    const core = pick([
      "UPI IDs",
      "Modes",
      "Gateway",
      "Gateway Domain",
      "Illegal Gateway",
    ]);
    const flags = rest();
    return [
      { heading: "Payment Identifiers & Gateway", fields: core },
      { heading: "Payment Red Flags", fields: flags },
    ].filter((s) => s.fields.length > 0);
  }

  if (node.kind === "risk") {
    const assessment = pick([
      "Notice",
      "Website Type",
      "Fraud Type",
      "Risk Score",
      "AI Confidence",
    ]);
    const signals = rest();
    return [
      { heading: "Risk Assessment (System Advisory)", fields: assessment },
      { heading: "Detected Indicators & Signals", fields: signals },
    ].filter((s) => s.fields.length > 0);
  }

  if (node.kind === "notes") {
    return [{ heading: "Investigation Notes", fields: node.fields }];
  }

  if (node.kind === "related") {
    return [{ heading: "Clustered & Related Infrastructure", fields: node.fields }];
  }

  return [{ heading: "Evidence Details", fields: node.fields }];
}

/**
 * Renders the complete, structured official police dossier directly inside the
 * expanded physical paper on the green investigation board.
 */
export function EvidencePaperContent({
  node,
  graph,
  onSelectNode,
  onClose,
  onScanUrl,
}: EvidencePaperContentProps) {
  const [copiedHash, setCopiedHash] = useState(false);
  const [fullPageScroll, setFullPageScroll] = useState(false);

  useEffect(() => {
    setCopiedHash(false);
  }, [node.id]);

  const Icon = getEvidenceIcon(node.kind);
  const reportTitle = getDocumentReportTitle(node);
  const sections = buildDocumentSections(node);
  const primarySection = sections[0];
  const secondarySections = sections.slice(1);
  const tone = getStatusTone(node);
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));

  const connectedEdges = graph.edges.filter(
    (e) => e.from === node.id || e.to === node.id
  );

  const shaField = node.fields.find((f) => f.label === "SHA-256");
  const createdField = node.fields.find(
    (f) => f.label === "Created" || f.label === "Captured At"
  );
  const expiresField = node.fields.find(
    (f) => f.label === "Expires" || f.label === "Valid To"
  );

  return (
    <div
      className={`expanded-paper-doc kind-${node.kind}`}
      data-no-pan="true"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Subtle pushpin detail at top center */}
      <span className={`epd-pin pin-${node.pinColor}`} aria-hidden="true" />

      {/* Official Dossier Header */}
      <header className="epd-header">
        <div className="epd-header-brand">
          <div className="epd-emblem" aria-hidden="true">
            <Shield size={20} />
          </div>
          <div className="epd-header-left">
            <div className="epd-eyebrow">
              <Icon size={15} />
              <span>{reportTitle}</span>
            </div>
            <h3 className="epd-subtitle">{node.subtitle}</h3>
          </div>
        </div>

        <div className="epd-header-right">
          <div className="epd-id-box">
            <span className="epd-id-label">Evidence Ref</span>
            <strong className="epd-id-val">{node.id.split("-").slice(-2).join("-").toUpperCase()}</strong>
          </div>
          {node.badgeText && (
            <span className={`epd-badge tone-${tone}`}>{node.badgeText}</span>
          )}
          <button
            type="button"
            className="epd-back-btn"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            title="Return to full investigation board (Esc)"
          >
            <ArrowLeft size={15} />
            <span>Back to Board</span>
          </button>
          <button
            type="button"
            className="epd-close-btn"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            title="Return paper to board (Esc)"
            aria-label="Close expanded evidence paper"
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {/* Independent Scrollable Paper Body */}
      <EvidenceScrollContainer className="epd-body">
        {/* Photograph / Website Capture Inspection Frame */}
        {node.imageUrl && (
          <section className="epd-section">
            <div className="epd-section-header-row">
              <h4 className="epd-section-title">
                <Camera size={16} />
                <span>
                  {node.kind === "screenshot"
                    ? "Captured Page Photograph"
                    : "Photographic Evidence"}
                </span>
              </h4>
              {node.kind === "screenshot" && (
                <button
                  type="button"
                  className="epd-copy-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFullPageScroll((v) => !v);
                  }}
                >
                  {fullPageScroll ? "Fit View" : "Full-Page Scroll"}
                </button>
              )}
            </div>
            <div className={`epd-photo-frame ${fullPageScroll ? "full-scroll" : ""}`}>
              <img
                src={node.imageUrl}
                alt={node.title}
                className="epd-photo-img"
                draggable={false}
              />
            </div>
          </section>
        )}

        {/* Primary Overview + Status Callout Grid */}
        {primarySection && (
          <section className="epd-section">
            <h4 className="epd-section-title">
              <Icon size={16} />
              <span>{primarySection.heading}</span>
            </h4>

            <div className="epd-overview-grid">
              <div className="epd-kv-table">
                {primarySection.fields.map((field) => {
                  const isHash = field.label === "SHA-256";
                  const isLinkList =
                    field.label === "Discovered Links (Not Clicked)" ||
                    field.label === "Extracted URLs";
                  const urls = isLinkList
                    ? field.value
                        .split(/[\n,]+/)
                        .map((u) => u.trim())
                        .filter((u) => u.startsWith("http://") || u.startsWith("https://"))
                    : [];
                  return (
                    <div key={field.label} className="epd-kv-row">
                      <span className="epd-kv-k">{field.label}</span>
                      <span
                        className={`epd-kv-v ${field.mono ? "mono" : ""}`}
                      >
                        {urls.length > 0 && onScanUrl ? (
                          <div className="epd-link-list">
                            {urls.map((u) => (
                              <div key={u} className="epd-link-item">
                                <span className="epd-link-url">{u}</span>
                                <button
                                  type="button"
                                  className="epd-copy-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onClose();
                                    onScanUrl(u);
                                  }}
                                >
                                  Scan Passively
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span>{field.value}</span>
                        )}
                        {isHash && shaField && (
                          <button
                            type="button"
                            className="epd-copy-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              void navigator.clipboard?.writeText(shaField.value);
                              setCopiedHash(true);
                              window.setTimeout(() => setCopiedHash(false), 1800);
                            }}
                            title="Copy SHA-256 hash"
                          >
                            {copiedHash ? (
                              <>
                                <Check size={12} /> Copied
                              </>
                            ) : (
                              <>
                                <Copy size={12} /> Copy
                              </>
                            )}
                          </button>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>

              <aside className={`epd-status-card tone-${tone}`}>
                <div className="epd-status-head">
                  <CheckCircle2 size={18} />
                  <div>
                    <div className="epd-status-k">Document Status</div>
                    <div className="epd-status-v">
                      {node.badgeText ?? node.title}
                    </div>
                  </div>
                </div>
                {expiresField && (
                  <div className="epd-status-meta">
                    <span>{expiresField.label}</span>
                    <strong className="mono">{expiresField.value}</strong>
                  </div>
                )}
                {createdField && (
                  <div className="epd-status-meta">
                    <span>{createdField.label}</span>
                    <strong className="mono">{createdField.value}</strong>
                  </div>
                )}
                <div className="epd-status-meta">
                  <span>Links on Board</span>
                  <strong>{connectedEdges.length} connected</strong>
                </div>
              </aside>
            </div>
          </section>
        )}

        {/* Timeline Strip when date fields exist */}
        {(createdField || expiresField) && (
          <section className="epd-section">
            <h4 className="epd-section-title">
              <Clock size={16} />
              <span>Evidence Timeline</span>
            </h4>
            <div className="epd-timeline-bar">
              {createdField && (
                <div className="epd-tl-node">
                  <span className="epd-tl-dot" />
                  <span className="epd-tl-label">{createdField.label}</span>
                  <span className="epd-tl-val mono">{createdField.value}</span>
                </div>
              )}
              <div className="epd-tl-line" />
              <div className="epd-tl-node is-current">
                <span className="epd-tl-dot" />
                <span className="epd-tl-label">Active Dossier</span>
                <span className="epd-tl-val">{node.title}</span>
              </div>
              {expiresField && (
                <>
                  <div className="epd-tl-line" />
                  <div className="epd-tl-node">
                    <span className="epd-tl-dot" />
                    <span className="epd-tl-label">{expiresField.label}</span>
                    <span className="epd-tl-val mono">{expiresField.value}</span>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* Secondary Sections in Responsive 2-Column Paper Cards */}
        {secondarySections.length > 0 && (
          <div className="epd-cards-grid">
            {secondarySections.map((sec) => (
              <section key={sec.heading} className="epd-subcard">
                <h4 className="epd-section-title">{sec.heading}</h4>
                <div className="epd-kv-table compact">
                  {sec.fields.map((field) => {
                    const isHash = field.label === "SHA-256";
                    const isLinkList =
                      field.label === "Discovered Links (Not Clicked)" ||
                      field.label === "Extracted URLs";
                    const urls = isLinkList
                      ? field.value
                          .split(/[\n,]+/)
                          .map((u) => u.trim())
                          .filter((u) => u.startsWith("http://") || u.startsWith("https://"))
                      : [];
                    return (
                      <div key={field.label} className="epd-kv-row">
                        <span className="epd-kv-k">{field.label}</span>
                        <span
                          className={`epd-kv-v ${field.mono ? "mono" : ""}`}
                        >
                          {urls.length > 0 && onScanUrl ? (
                            <div className="epd-link-list">
                              {urls.map((u) => (
                                <div key={u} className="epd-link-item">
                                  <span className="epd-link-url">{u}</span>
                                  <button
                                    type="button"
                                    className="epd-copy-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onClose();
                                      onScanUrl(u);
                                    }}
                                  >
                                    Scan Passively
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span>{field.value}</span>
                          )}
                          {isHash && shaField && (
                            <button
                              type="button"
                              className="epd-copy-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                void navigator.clipboard?.writeText(shaField.value);
                                setCopiedHash(true);
                                window.setTimeout(() => setCopiedHash(false), 1800);
                              }}
                              title="Copy SHA-256 hash"
                            >
                              {copiedHash ? (
                                <>
                                  <Check size={12} /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy size={12} /> Copy
                                </>
                              )}
                            </button>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* Investigation Observations */}
        {node.summary && (
          <section className="epd-section">
            <h4 className="epd-section-title">
              <AlertTriangle size={16} />
              <span>Investigation Observations</span>
            </h4>
            <p className="epd-summary-text">{node.summary}</p>
          </section>
        )}

        {/* Evidence Source Footer */}
        <section className="epd-source-footer">
          <div className="epd-source-col">
            <span className="epd-source-label">Source Reference</span>
            <span className="epd-source-val mono">{node.sourceRef}</span>
          </div>
          {shaField && (
            <div className="epd-source-col">
              <span className="epd-source-label">SHA-256 Hash</span>
              <span className="epd-source-val mono">{shaField.value}</span>
            </div>
          )}
        </section>

        {/* Linked Evidence on Board */}
        {connectedEdges.length > 0 && (
          <section className="epd-section">
            <h4 className="epd-section-title">
              <Link2 size={15} />
              <span>Connected Board Evidence ({connectedEdges.length})</span>
            </h4>
            <div className="epd-links-list">
              {connectedEdges.map((edge) => {
                const otherId = edge.from === node.id ? edge.to : edge.from;
                const otherNode = nodeMap.get(otherId);
                if (!otherNode) return null;
                return (
                  <button
                    key={edge.id}
                    type="button"
                    className="epd-link-chip"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectNode(otherNode);
                    }}
                  >
                    <span className={`epd-link-dot status-${edge.status}`} />
                    <span className="epd-link-name">{otherNode.title}</span>
                    <span className="epd-link-rel">{edge.label}</span>
                    <ArrowRight size={14} />
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </EvidenceScrollContainer>
    </div>
  );
}
