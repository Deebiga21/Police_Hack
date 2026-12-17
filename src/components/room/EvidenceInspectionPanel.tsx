import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  ClipboardCheck,
  Copy,
  CreditCard,
  FileText,
  Globe,
  Link2,
  Maximize2,
  Network,
  Server,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  CaseBoardGraph,
  EvidenceEdge,
  EvidenceField,
  EvidenceNode,
} from "../../types/investigationRoom";

interface EvidenceInspectionPanelProps {
  graph: CaseBoardGraph;
  selectedNode: EvidenceNode | null;
  selectedEdge: EvidenceEdge | null;
  onSelectNode: (node: EvidenceNode) => void;
  onClose: () => void;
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

function groupFieldsByKind(
  node: EvidenceNode
): Array<{ heading: string; fields: EvidenceField[] }> {
  const byLabel = (labels: string[]) =>
    node.fields.filter((f) => labels.includes(f.label));

  if (node.kind === "screenshot") {
    const captureMeta = byLabel([
      "Capture Status",
      "HTTP Status",
      "Page Title",
      "Captured At",
    ]);
    const hashFields = byLabel(["SHA-256"]);
    const textFields = byLabel(["Excerpt"]);
    return [
      { heading: "Capture & HTTP Details", fields: captureMeta },
      { heading: "Cryptographic Evidence Hash", fields: hashFields },
      { heading: "Extracted Visible Text", fields: textFields },
    ].filter((s) => s.fields.length > 0);
  }

  if (node.kind === "complaint") {
    const caseMeta = byLabel(["Complaint ID", "Raw URL", "Final URL"]);
    const intelMeta = byLabel([
      "Intel Status",
      "Blacklist",
      "Blacklist Source",
    ]);
    const indicatorMeta = byLabel(["Phones", "Emails"]);
    return [
      { heading: "NCRP Case & Target URLs", fields: caseMeta },
      { heading: "Intelligence & Blacklist Status", fields: intelMeta },
      { heading: "Extracted Suspect Identifiers", fields: indicatorMeta },
    ].filter((s) => s.fields.length > 0);
  }

  if (node.kind === "domain") {
    const reg = byLabel(["Domain", "Registrar", "Created", "Expires"]);
    const dns = byLabel(["Nameservers", "MX Records"]);
    return [
      { heading: "WHOIS & Registration", fields: reg },
      { heading: "DNS Records", fields: dns },
    ].filter((s) => s.fields.length > 0);
  }

  if (node.kind === "upi") {
    const core = byLabel([
      "UPI IDs",
      "Modes",
      "Gateway",
      "Gateway Domain",
      "Illegal Gateway",
    ]);
    const flags = node.fields.filter((f) => !core.includes(f));
    return [
      { heading: "Payment Identifiers & Gateway", fields: core },
      { heading: "Payment Red Flags", fields: flags },
    ].filter((s) => s.fields.length > 0);
  }

  if (node.kind === "risk") {
    const summary = byLabel([
      "Notice",
      "Website Type",
      "Fraud Type",
      "Risk Score",
      "AI Confidence",
    ]);
    const signals = node.fields.filter((f) => !summary.includes(f));
    return [
      { heading: "System Risk Assessment (Advisory)", fields: summary },
      { heading: "Detected Red-Flag Signals", fields: signals },
    ].filter((s) => s.fields.length > 0);
  }

  return [{ heading: "Evidence Details", fields: node.fields }];
}

export function EvidenceInspectionPanel({
  graph,
  selectedNode,
  selectedEdge,
  onSelectNode,
  onClose,
}: EvidenceInspectionPanelProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  useEffect(() => {
    setLightboxOpen(false);
    setCopiedHash(false);
  }, [selectedNode?.id, selectedEdge?.id]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxOpen]);

  if (!selectedNode && !selectedEdge) return null;

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const complaintField = graph.nodes
    .find((n) => n.kind === "complaint")
    ?.fields.find((f) => f.label === "Complaint ID")?.value;
  const caseLabel = complaintField ?? graph.caseId;

  if (selectedEdge && !selectedNode) {
    const fromNode = nodeMap.get(selectedEdge.from);
    const toNode = nodeMap.get(selectedEdge.to);

    return (
      <aside
        className="evidence-inspection-panel"
        data-no-pan="true"
        data-scrollable="true"
        aria-label="Evidence Connection Details"
        onWheel={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="eip-head">
          <div className="eip-title-wrap">
            <div className="eip-icon-badge">
              <Link2 size={16} />
            </div>
            <div>
              <div className="eip-title-row">
                <h4>{selectedEdge.label}</h4>
                <span className="eip-case-pill">{caseLabel}</span>
              </div>
              <span className={`eip-edge-pill status-${selectedEdge.status}`}>
                {selectedEdge.status.toUpperCase()}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="eip-close-btn"
            onClick={onClose}
            aria-label="Close Connection Details"
          >
            <X size={15} />
          </button>
        </div>

        <div className="eip-body" data-scrollable="true">
          <div className="eip-section">
            <div className="eip-section-heading">Relationship Explanation</div>
            <p className="eip-explanation">{selectedEdge.explanation}</p>
          </div>

          <div className="eip-section">
            <div className="eip-section-heading">Source</div>
            <div className="eip-field-card">
              <span className="eip-v">{selectedEdge.source}</span>
            </div>
          </div>

          <div className="eip-section">
            <div className="eip-section-heading">Related Evidence</div>
            <div className="eip-chip-list">
              {fromNode && (
                <button
                  type="button"
                  className="eip-node-chip"
                  onClick={() => onSelectNode(fromNode)}
                >
                  <span>{fromNode.title}: {fromNode.subtitle}</span>
                  <ArrowRight size={13} />
                </button>
              )}
              {toNode && (
                <button
                  type="button"
                  className="eip-node-chip"
                  onClick={() => onSelectNode(toNode)}
                >
                  <span>{toNode.title}: {toNode.subtitle}</span>
                  <ArrowRight size={13} />
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>
    );
  }

  if (!selectedNode) return null;

  const Icon = getEvidenceIcon(selectedNode.kind);
  const sections = groupFieldsByKind(selectedNode);
  const connectedEdges = graph.edges.filter(
    (e) => e.from === selectedNode.id || e.to === selectedNode.id
  );
  const shaField = selectedNode.fields.find((f) => f.label === "SHA-256");
  const capturedAtField = selectedNode.fields.find(
    (f) => f.label === "Captured At"
  );

  const handleCopySha = async () => {
    if (!shaField) return;
    try {
      await navigator.clipboard.writeText(shaField.value);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      // Ignore clipboard failure in restricted contexts
    }
  };

  return (
    <>
      <aside
        className="evidence-inspection-panel"
        data-no-pan="true"
        data-scrollable="true"
        aria-label="Evidence Inspection Panel"
        onWheel={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Fixed Translucent Glass Header */}
        <div className="eip-head">
          <div className="eip-title-wrap">
            <div className="eip-icon-badge">
              <Icon size={16} />
            </div>
            <div className="eip-head-text">
              <div className="eip-title-row">
                <h4>{selectedNode.title}</h4>
                <span className="eip-case-pill">{caseLabel}</span>
                {selectedNode.badgeText && (
                  <span className="eip-status-pill">
                    {selectedNode.badgeText}
                  </span>
                )}
              </div>
              <div className="eip-subtitle">{selectedNode.subtitle}</div>
            </div>
          </div>
          <button
            type="button"
            className="eip-close-btn"
            onClick={onClose}
            aria-label="Close Evidence Inspection"
            title="Close Panel"
          >
            <X size={15} />
          </button>
        </div>

        {/* Independently Scrollable Body */}
        <div className="eip-body" data-scrollable="true">
          {/* Large Website Screenshot / Photograph Preview */}
          {selectedNode.imageUrl && (
            <div className="eip-screenshot-section">
              <div
                className="eip-screenshot-frame"
                onClick={() => setLightboxOpen(true)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setLightboxOpen(true);
                  }
                }}
              >
                <img
                  src={selectedNode.imageUrl}
                  alt={selectedNode.title}
                  className="eip-preview-img"
                />
                <button
                  type="button"
                  className="eip-enlarge-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxOpen(true);
                  }}
                >
                  <Maximize2 size={12} />
                  <span>Full-Screen Preview</span>
                </button>
              </div>
              <div className="eip-screenshot-caption">
                <span>Source: {selectedNode.sourceRef}</span>
                {capturedAtField && (
                  <span className="mono">{capturedAtField.value}</span>
                )}
              </div>
            </div>
          )}

          {/* Evidence-Type-Specific Structured Sections */}
          {sections.map((section) => (
            <div key={section.heading} className="eip-section">
              <div className="eip-section-heading">{section.heading}</div>
              <div className="eip-fields-list">
                {section.fields.map((f) => (
                  <div key={f.label} className="eip-field-card">
                    <div className="eip-field-top">
                      <span className="eip-k">{f.label}</span>
                      {f.label === "SHA-256" && (
                        <button
                          type="button"
                          className="eip-copy-btn"
                          onClick={() => void handleCopySha()}
                        >
                          {copiedHash ? <Check size={11} /> : <Copy size={11} />}
                          <span>{copiedHash ? "Copied" : "Copy"}</span>
                        </button>
                      )}
                    </div>
                    <span className={`eip-v ${f.mono ? "mono" : ""}`}>
                      {f.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}

          {/* Source Reference (when not already shown under screenshot) */}
          {!selectedNode.imageUrl && (
            <div className="eip-section">
              <div className="eip-section-heading">Evidence Source</div>
              <div className="eip-field-card">
                <span className="eip-k">Source Reference</span>
                <span className="eip-v">{selectedNode.sourceRef}</span>
              </div>
            </div>
          )}

          {/* Related Evidence Section */}
          {connectedEdges.length > 0 && (
            <div className="eip-section">
              <div className="eip-section-heading">
                Related Evidence ({connectedEdges.length})
              </div>
              <div className="eip-chip-list">
                {connectedEdges.map((edge) => {
                  const otherId =
                    edge.from === selectedNode.id ? edge.to : edge.from;
                  const other = nodeMap.get(otherId);
                  if (!other) return null;
                  return (
                    <button
                      key={edge.id}
                      type="button"
                      className="eip-node-chip"
                      onClick={() => onSelectNode(other)}
                    >
                      <div className="eip-chip-left">
                        <span
                          className={`eip-edge-dot status-${edge.status}`}
                        />
                        <span className="eip-chip-rel">{edge.label}</span>
                        <span className="eip-chip-target">
                          {other.title} — {other.subtitle}
                        </span>
                      </div>
                      <ArrowRight size={13} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Full-Screen Screenshot Lightbox */}
      {lightboxOpen &&
        selectedNode.imageUrl &&
        createPortal(
          <div
            className="eip-lightbox-backdrop"
            data-no-pan="true"
            onClick={() => setLightboxOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Full-Screen Evidence Image Inspection"
          >
            <div
              className="eip-lightbox-card"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="eip-lightbox-head">
                <div>
                  <strong>{selectedNode.title}</strong>
                  <span>
                    {" "}
                    — {caseLabel} ({selectedNode.subtitle})
                  </span>
                </div>
                <button
                  type="button"
                  className="eip-close-btn"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="Close Full-Screen Preview"
                >
                  <X size={16} />
                </button>
              </div>
              <img
                src={selectedNode.imageUrl}
                alt={selectedNode.title}
                className="eip-lightbox-img"
              />
              {shaField && (
                <div className="eip-lightbox-foot mono">
                  SHA-256: {shaField.value}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
