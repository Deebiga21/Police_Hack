import { useState } from "react";
import {
  FileText,
  Globe,
  Hash,
  Link2,
  Maximize2,
  Network,
  Receipt,
  ShieldAlert,
  Smartphone,
  User,
} from "lucide-react";
import type { CaseRecord } from "../../types/kavalan";
import type {
  BoardStringEdge,
  NormalizedBoardNode,
} from "../../three/boardLayoutEngine";

interface EvidenceInspectionPanelProps {
  node: NormalizedBoardNode;
  caseItem: CaseRecord;
  edges: BoardStringEdge[];
  nodeMap: Map<string, NormalizedBoardNode>;
  deepInspect: boolean;
  onNavigateToNode: (targetNode: NormalizedBoardNode) => void;
  onToggleDeepInspect: () => void;
}

export function EvidenceInspectionPanel({
  node,
  caseItem,
  edges,
  nodeMap,
  deepInspect,
  onNavigateToNode,
  onToggleDeepInspect,
}: EvidenceInspectionPanelProps) {
  const [showOriginalModal, setShowOriginalModal] = useState(false);

  const connectedEdges = edges.filter(
    (e) => e.sourceId === node.id || e.targetId === node.id
  );

  const isUrlOrDomain = node.category === "URL & Domain";
  const isNetwork = node.category === "Network & IP";
  const isFinancial = node.category === "Financial";
  const isApk = node.category === "APK & File";
  const isPerson = node.category === "Person & Contact";
  const isDocument =
    node.visualStyle === "complaint_doc" || node.visualStyle === "paper_doc";

  const renderCategoryIcon = () => {
    if (isUrlOrDomain) return <Globe size={15} />;
    if (isNetwork) return <Network size={15} />;
    if (isFinancial) return <Receipt size={15} />;
    if (isApk) return <Smartphone size={15} />;
    if (isPerson) return <User size={15} />;
    if (isDocument) return <FileText size={15} />;
    return <ShieldAlert size={15} />;
  };

  return (
    <>
      <aside
        className={`evidence-inspect-panel ${deepInspect ? "deep" : ""}`}
        role="region"
        aria-label="Evidence Inspection Panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ev-panel-header">
          <div className="ev-panel-title-wrap">
            <span className="ev-panel-icon">{renderCategoryIcon()}</span>
            <div>
              <div className="ev-panel-kicker">{node.category}</div>
              <h3 className="ev-panel-title">{node.title}</h3>
            </div>
          </div>
          <button
            type="button"
            className="ev-panel-expand-btn"
            onClick={onToggleDeepInspect}
            title={deepInspect ? "Standard Zoom" : "Deeper Inspection"}
          >
            <Maximize2 size={13} />
            {deepInspect ? "Standard" : "Deep Zoom"}
          </button>
        </div>

        <div className="ev-panel-subtitle mono">{node.subtitle}</div>

        {/* Enlarged Photograph / Website Capture */}
        {node.imageUrl && (
          <div className="ev-preview-frame">
            <img
              src={node.imageUrl}
              alt={node.title}
              className="ev-preview-img"
            />
            <div className="ev-preview-caption">
              <span>Passive Capture • {caseItem.capture.status}</span>
              <button
                type="button"
                className="ev-inline-link"
                onClick={() => setShowOriginalModal(true)}
              >
                Open Original
              </button>
            </div>
          </div>
        )}

        {/* Person / Handle Metadata */}
        {isPerson && (
          <div className="ev-section">
            <div className="ev-section-label">Subject &amp; Contact Indicators</div>
            <div className="ev-kv-grid">
              {caseItem.indicators.telegram.length > 0 && (
                <div>
                  <span className="ev-k">Telegram</span>
                  <span className="ev-v mono">
                    {caseItem.indicators.telegram.join(", ")}
                  </span>
                </div>
              )}
              {caseItem.indicators.social_handles.length > 0 && (
                <div>
                  <span className="ev-k">Social</span>
                  <span className="ev-v mono">
                    {caseItem.indicators.social_handles.join(", ")}
                  </span>
                </div>
              )}
              {caseItem.indicators.phones.length > 0 && (
                <div>
                  <span className="ev-k">Phone</span>
                  <span className="ev-v mono">
                    {caseItem.indicators.phones.join(", ")}
                  </span>
                </div>
              )}
              {caseItem.indicators.emails.length > 0 && (
                <div>
                  <span className="ev-k">Email</span>
                  <span className="ev-v mono">
                    {caseItem.indicators.emails.join(", ")}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Suspicious URL / Domain Forensics */}
        {isUrlOrDomain && (
          <div className="ev-section">
            <div className="ev-section-label">URL &amp; Domain Forensics</div>
            <div className="ev-kv-grid">
              <div>
                <span className="ev-k">Reported URL</span>
                <span className="ev-v mono">{caseItem.raw_url}</span>
              </div>
              <div>
                <span className="ev-k">Final URL</span>
                <span className="ev-v mono">{caseItem.final_url}</span>
              </div>
              <div>
                <span className="ev-k">Domain / Age</span>
                <span className="ev-v">
                  {caseItem.domain} ({caseItem.domain_intel.domain_age_days ?? "?"}{" "}
                  days)
                </span>
              </div>
              <div>
                <span className="ev-k">Resolved IPs</span>
                <span className="ev-v mono">
                  {caseItem.domain_intel.resolved_ips.join(", ") || "None"}
                </span>
              </div>
              <div>
                <span className="ev-k">TLS Issuer</span>
                <span className="ev-v">
                  {caseItem.domain_intel.ssl_issuer ?? "None"}
                </span>
              </div>
              <div>
                <span className="ev-k">Nameservers</span>
                <span className="ev-v mono">
                  {caseItem.domain_intel.nameservers.join(", ") || "None"}
                </span>
              </div>
            </div>
            {caseItem.related_domains.length > 0 && (
              <div className="ev-chip-row">
                {caseItem.related_domains.map((r, i) => (
                  <span key={i} className="ev-chip">
                    {r.relation_type}: {r.domain}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Network / IP Forensics */}
        {isNetwork && (
          <div className="ev-section">
            <div className="ev-section-label">Network &amp; Hosting Evidence</div>
            <div className="ev-kv-grid">
              <div>
                <span className="ev-k">IP Address(es)</span>
                <span className="ev-v mono">
                  {caseItem.domain_intel.resolved_ips.join(", ") || "None"}
                </span>
              </div>
              <div>
                <span className="ev-k">ASN / Org</span>
                <span className="ev-v">
                  {caseItem.domain_intel.asn ?? "N/A"} •{" "}
                  {caseItem.domain_intel.hosting_org ?? "Unknown"}
                </span>
              </div>
              <div>
                <span className="ev-k">Associated Domain</span>
                <span className="ev-v mono">{caseItem.domain}</span>
              </div>
              {caseItem.linked_complaint_ids &&
                caseItem.linked_complaint_ids.length > 0 && (
                  <div>
                    <span className="ev-k">Linked Complaints</span>
                    <span className="ev-v mono">
                      {caseItem.linked_complaint_ids.join(", ")}
                    </span>
                  </div>
                )}
            </div>
          </div>
        )}

        {/* Financial / UPI / Transaction Evidence */}
        {isFinancial && (
          <div className="ev-section">
            <div className="ev-section-label">Financial &amp; UPI Evidence</div>
            <div className="ev-kv-grid">
              <div>
                <span className="ev-k">UPI IDs</span>
                <span className="ev-v mono">
                  {caseItem.payment_intel.upi_ids.join(", ") || "None"}
                </span>
              </div>
              <div>
                <span className="ev-k">Gateway / Mode</span>
                <span className="ev-v">
                  {caseItem.payment_intel.gateway ?? "Direct VPA"} (
                  {caseItem.payment_intel.modes.join(", ") || "N/A"})
                </span>
              </div>
            </div>
            {caseItem.transactions && caseItem.transactions.length > 0 && (
              <div className="ev-txn-list">
                {caseItem.transactions.map((t) => (
                  <div key={t.id} className="ev-txn-row">
                    <strong>₹{t.amount_inr.toLocaleString("en-IN")}</strong>
                    <span className="mono">UTR {t.utr_ref}</span>
                    <span>{t.beneficiary_label}</span>
                    <span className="ev-txn-time">
                      {t.timestamp.slice(0, 16).replace("T", " ")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* APK / File Evidence */}
        {isApk && caseItem.apk_evidence && (
          <div className="ev-section">
            <div className="ev-section-label">APK Artifact &amp; Hash</div>
            <div className="ev-kv-grid">
              <div>
                <span className="ev-k">Filename</span>
                <span className="ev-v mono">{caseItem.apk_evidence.filename}</span>
              </div>
              <div>
                <span className="ev-k">Package</span>
                <span className="ev-v mono">
                  {caseItem.apk_evidence.package_name}
                </span>
              </div>
              <div>
                <span className="ev-k">Download URL</span>
                <span className="ev-v mono">
                  {caseItem.apk_evidence.download_url}
                </span>
              </div>
              <div>
                <span className="ev-k">Permissions</span>
                <span className="ev-v mono">
                  {caseItem.apk_evidence.permissions_flagged.join(", ")}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Document / Complaint Preview */}
        {isDocument && (
          <div className="ev-section">
            <div className="ev-section-label">Document Preview</div>
            <div className="ev-doc-preview">
              <div className="ev-doc-head">
                <span>{caseItem.complaint_id}</span>
                <span>{caseItem.capture.captured_at.slice(0, 10)}</span>
              </div>
              <p>
                {caseItem.narration_excerpt ??
                  caseItem.capture.visible_text_excerpt ??
                  "No extracted text preview available."}
              </p>
            </div>
          </div>
        )}

        {/* Core Extracted Details */}
        <div className="ev-section">
          <div className="ev-section-label">Extracted Evidence Lines</div>
          <ul className="ev-detail-list">
            {node.detailLines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>

        {/* Source & SHA-256 Integrity */}
        <div className="ev-provenance-box">
          <div>
            <Hash size={11} style={{ display: "inline", marginRight: 4 }} />
            <strong>Source:</strong> {node.sourceRef}
          </div>
          {node.sha256 && (
            <div className="mono ev-sha">
              SHA-256: {node.sha256}
            </div>
          )}
          <div>Extracted: {caseItem.capture.captured_at}</div>
        </div>

        {/* Connected Evidence Navigation */}
        {connectedEdges.length > 0 && (
          <div className="ev-section">
            <div className="ev-section-label">
              <Link2 size={12} style={{ display: "inline", marginRight: 4 }} />
              Connected Evidence ({connectedEdges.length})
            </div>
            <div className="ev-connected-list">
              {connectedEdges.map((edge) => {
                const targetId =
                  edge.sourceId === node.id ? edge.targetId : edge.sourceId;
                const targetNode = nodeMap.get(targetId);
                if (!targetNode) return null;
                return (
                  <button
                    key={edge.id}
                    type="button"
                    className={`ev-connected-item conf-${edge.confidence}`}
                    onClick={() => onNavigateToNode(targetNode)}
                  >
                    <div className="ev-conn-top">
                      <strong>{targetNode.title}</strong>
                      <span className="ev-conn-rel">{edge.relationType}</span>
                    </div>
                    <div className="ev-conn-reason">{edge.evidenceRef}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </aside>

      {/* Original Artifact Modal */}
      {showOriginalModal && node.imageUrl && (
        <div
          className="ev-original-backdrop"
          onClick={() => setShowOriginalModal(false)}
        >
          <div
            className="ev-original-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="inspector-head">
              <strong>Original Capture — {caseItem.domain}</strong>
              <button
                type="button"
                className="inspector-close"
                onClick={() => setShowOriginalModal(false)}
              >
                ×
              </button>
            </div>
            <img
              src={node.imageUrl}
              alt={node.title}
              className="ev-original-full-img"
            />
            {node.sha256 && (
              <div className="ev-sha mono" style={{ marginTop: 8 }}>
                SHA-256: {node.sha256}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
