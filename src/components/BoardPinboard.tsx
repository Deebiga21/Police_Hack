import { useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Globe,
  Network,
  ShieldAlert,
  Sliders,
} from "lucide-react";
import type {
  CaseRecord,
  RecommendedAction,
  RedFlagCategory,
  VerificationStatus,
} from "../types/kavalan";
import { CorrelationGraph } from "./CorrelationGraph";

interface BoardPinboardProps {
  caseItem: CaseRecord;
  onBackToDesk: () => void;
  onVerifyCase: (
    caseId: string,
    status: VerificationStatus,
    category: string,
    remarks: string,
    action: RecommendedAction
  ) => Promise<void>;
  onUpdateWeights: (weights: Record<RedFlagCategory, number>) => Promise<void>;
  onGenerateNotice: (caseId: string, format: "docx" | "pdf") => Promise<string>;
  onExportReport: (format: "csv" | "xlsx") => Promise<string>;
}

const FRAUD_CATEGORIES = [
  "Phishing / Fake Utility Payment",
  "Investment Fraud",
  "Courier Scam",
  "Loan App Extortion",
  "Fake E-Commerce / Storefront",
  "Impersonation / Govt Portal",
  "Benign / False Positive",
];

const VERIFICATION_OPTIONS: VerificationStatus[] = [
  "Confirmed",
  "Rejected",
  "Benign",
  "Further Examination",
];

const ACTION_OPTIONS: RecommendedAction[] = [
  "Notice",
  "Block",
  "Verify",
  "Monitor",
  "Other",
];

export function BoardPinboard({
  caseItem,
  onBackToDesk,
  onVerifyCase,
  onUpdateWeights,
  onGenerateNotice,
  onExportReport,
}: BoardPinboardProps) {
  const [status, setStatus] = useState<VerificationStatus>(
    caseItem.verification.status
  );
  const [category, setCategory] = useState<string>(
    caseItem.verification.verified_category ?? caseItem.website_risk.fraud_type
  );
  const [remarks, setRemarks] = useState<string>(
    caseItem.verification.reviewer_remarks
  );
  const [action, setAction] = useState<RecommendedAction>(
    caseItem.verification.action_recommended
  );
  const [hashCopied, setHashCopied] = useState(false);
  const [evidenceViewed, setEvidenceViewed] = useState(
    caseItem.verification.status === "Confirmed"
  );
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [weights, setWeights] = useState<Record<RedFlagCategory, number>>({
    Domain: 20,
    Content: 22,
    Payment: 28,
    Correlation: 18,
  });

  useEffect(() => {
    setStatus(caseItem.verification.status);
    setCategory(
      caseItem.verification.verified_category ?? caseItem.website_risk.fraud_type
    );
    setRemarks(caseItem.verification.reviewer_remarks);
    setAction(caseItem.verification.action_recommended);
    setEvidenceViewed(caseItem.verification.status === "Confirmed");
    setActionMessage(null);
  }, [caseItem]);

  const handleCopyHash = async () => {
    if (!caseItem.capture.screenshot_sha256) return;
    try {
      await navigator.clipboard.writeText(caseItem.capture.screenshot_sha256);
      setHashCopied(true);
      setTimeout(() => setHashCopied(false), 1800);
    } catch {
      setHashCopied(false);
    }
  };

  const handleSliderChange = async (cat: RedFlagCategory, val: number) => {
    const next = { ...weights, [cat]: val };
    setWeights(next);
    await onUpdateWeights(next);
  };

  const handleSaveVerification = async () => {
    setSaving(true);
    setActionMessage(null);
    try {
      await onVerifyCase(caseItem.id, status, category, remarks, action);
      setActionMessage(`Verification saved: ${status}`);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleNotice = async (format: "docx" | "pdf") => {
    setActionMessage(null);
    try {
      const path = await onGenerateNotice(caseItem.id, format);
      setActionMessage(`Sec 79(3)(b) ${format.toUpperCase()} drafted: ${path}`);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Notice generation blocked");
    }
  };

  const handleExport = async (format: "csv" | "xlsx") => {
    setActionMessage(null);
    try {
      const path = await onExportReport(format);
      setActionMessage(`Exported ${format.toUpperCase()} report: ${path}`);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Export failed");
    }
  };

  const isConfirmed = caseItem.verification.status === "Confirmed";

  return (
    <div className="board-overlay">
      <div className="board-frame">
        {/* Board Header */}
        <header className="board-header">
          <div className="board-title-group">
            <button
              type="button"
              className="btn-back-desk"
              onClick={onBackToDesk}
            >
              <ArrowLeft size={16} />
              Back to Desk
            </button>
            <div>
              <div className="board-case-id">
                <span>{caseItem.complaint_id}</span>
                <span
                  className={`risk-pill risk-${caseItem.website_risk.risk_level.toLowerCase()}`}
                >
                  {caseItem.website_risk.risk_level} ({caseItem.website_risk.red_flag_percentage}%)
                </span>
                <span className="advisory-pill">
                  System assessment — not verified
                </span>
              </div>
              <div className="board-domain">{caseItem.domain}</div>
            </div>
          </div>

          <div className="board-export-actions">
            <button
              type="button"
              className="btn-board-secondary"
              onClick={() => handleExport("csv")}
            >
              <Download size={14} />
              Export CSV
            </button>
            <button
              type="button"
              className="btn-board-secondary"
              onClick={() => handleExport("xlsx")}
            >
              <Download size={14} />
              Export XLSX
            </button>
            <button
              type="button"
              className="btn-board-primary"
              disabled={!isConfirmed}
              title={
                isConfirmed
                  ? "Generate Section 79(3)(b) DOCX"
                  : "Officer must Confirm verification before generating notice"
              }
              onClick={() => handleNotice("docx")}
            >
              <FileText size={14} />
              Sec 79(3)(b) DOCX
            </button>
            <button
              type="button"
              className="btn-board-primary"
              disabled={!isConfirmed}
              title={
                isConfirmed
                  ? "Generate Section 79(3)(b) PDF"
                  : "Officer must Confirm verification before generating notice"
              }
              onClick={() => handleNotice("pdf")}
            >
              <FileText size={14} />
              Sec 79(3)(b) PDF
            </button>
          </div>
        </header>

        {actionMessage && (
          <div className="board-toast">{actionMessage}</div>
        )}

        {/* Pinboard Grid */}
        <div className="board-grid">
          {/* Card 1: Evidence Capture & SHA-256 */}
          <section className="pin-card">
            <div className="pin-head">
              <span className="push-pin" />
              <h3>Passive Capture & SHA-256 Evidence</h3>
              <span className="status-tag">{caseItem.capture.status}</span>
            </div>

            {caseItem.capture.screenshot_path ? (
              <img
                src={caseItem.capture.screenshot_path}
                alt={`Captured evidence of ${caseItem.domain}`}
                className="evidence-img"
                onLoad={() => setEvidenceViewed(true)}
              />
            ) : (
              <div className="evidence-placeholder">
                No screenshot available ({caseItem.capture.status})
              </div>
            )}

            <div className="hash-box">
              <div className="hash-label">
                <span>SHA-256 Digest</span>
                <button
                  type="button"
                  className="btn-icon-mini"
                  onClick={handleCopyHash}
                >
                  <Copy size={12} />
                  {hashCopied ? "Copied" : "Copy"}
                </button>
              </div>
              <code className="hash-value">
                {caseItem.capture.screenshot_sha256 ?? "N/A"}
              </code>
            </div>

            <div className="meta-row">
              <span>HTTP {caseItem.capture.http_status ?? "—"}</span>
              <span>{caseItem.capture.page_title ?? "Untitled"}</span>
            </div>
            {caseItem.capture.visible_text_excerpt && (
              <p className="excerpt-text">
                “{caseItem.capture.visible_text_excerpt}”
              </p>
            )}
          </section>

          {/* Card 2: Extracted Indicators & Domain/DNS/SSL */}
          <section className="pin-card">
            <div className="pin-head">
              <span className="push-pin pin-blue" />
              <Globe size={15} />
              <h3>Indicators & Domain / DNS / SSL Intel</h3>
            </div>

            <div className="intel-grid">
              <div>
                <span className="intel-k">Registrar</span>
                <span className="intel-v">
                  {caseItem.domain_intel.registrar ?? "Unknown"}
                </span>
              </div>
              <div>
                <span className="intel-k">Domain Age</span>
                <span className="intel-v">
                  {caseItem.domain_intel.domain_age_days !== null
                    ? `${caseItem.domain_intel.domain_age_days} days`
                    : "Unknown"}
                </span>
              </div>
              <div>
                <span className="intel-k">Resolved IPs</span>
                <span className="intel-v mono">
                  {caseItem.domain_intel.resolved_ips.join(", ") || "None"}
                </span>
              </div>
              <div>
                <span className="intel-k">Hosting / ASN</span>
                <span className="intel-v">
                  {caseItem.domain_intel.hosting_org ?? "—"} (
                  {caseItem.domain_intel.asn ?? "—"})
                </span>
              </div>
              <div>
                <span className="intel-k">Nameservers</span>
                <span className="intel-v mono">
                  {caseItem.domain_intel.nameservers.join(", ") || "None"}
                </span>
              </div>
              <div>
                <span className="intel-k">SSL Issuer</span>
                <span className="intel-v">
                  {caseItem.domain_intel.ssl_issuer ?? "None"}
                </span>
              </div>
            </div>

            <div className="indicators-block">
              <h4>Extracted Indicators</h4>
              <div className="indicator-chips">
                {caseItem.indicators.upi_ids.map((u) => (
                  <span key={u} className="ind-chip chip-upi">
                    UPI: {u}
                  </span>
                ))}
                {caseItem.indicators.phones.map((p) => (
                  <span key={p} className="ind-chip chip-phone">
                    Tel: {p}
                  </span>
                ))}
                {caseItem.indicators.telegram.map((t) => (
                  <span key={t} className="ind-chip chip-tg">
                    TG: {t}
                  </span>
                ))}
                {caseItem.indicators.emails.map((e) => (
                  <span key={e} className="ind-chip chip-mail">
                    {e}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Card 3: Payment & Website Red Flags + Scoring Sliders */}
          <section className="pin-card">
            <div className="pin-head">
              <span className="push-pin pin-amber" />
              <ShieldAlert size={15} />
              <h3>Payment & Website Red Flags</h3>
              <span className="score-chip">
                Pay Risk: {caseItem.payment_intel.payment_risk_score}/100
              </span>
            </div>

            <div className="payment-summary">
              <span>
                Gateway: <strong>{caseItem.payment_intel.gateway ?? "None"}</strong>
              </span>
              <span>
                Illegal Gateway:{" "}
                <strong>{caseItem.payment_intel.illegal_gateway_indicator}</strong>
              </span>
            </div>

            <ul className="flag-list">
              {caseItem.payment_intel.payment_red_flags.map((pf) => (
                <li key={pf.code} className="flag-item flag-pay">
                  <div className="flag-top">
                    <strong>{pf.label}</strong>
                    <span>+{pf.weight}</span>
                  </div>
                  <p>{pf.reason}</p>
                </li>
              ))}
              {caseItem.website_risk.website_red_flags.map((wf, idx) => (
                <li key={`${wf.category}-${idx}`} className="flag-item">
                  <div className="flag-top">
                    <strong>
                      [{wf.category}] {wf.label}
                    </strong>
                    <span>+{wf.weight}</span>
                  </div>
                  <p>{wf.reason}</p>
                </li>
              ))}
            </ul>

            <div className="weights-panel">
              <div className="weights-title">
                <Sliders size={13} />
                <span>Configurable Scoring Weights</span>
              </div>
              <div className="sliders-grid">
                {(Object.keys(weights) as RedFlagCategory[]).map((cat) => (
                  <label key={cat} className="slider-row">
                    <span>{cat}</span>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={weights[cat]}
                      onChange={(e) =>
                        void handleSliderChange(cat, Number(e.target.value))
                      }
                    />
                    <span className="mono">{weights[cat]}</span>
                  </label>
                ))}
              </div>
            </div>
          </section>

          {/* Card 4: Infrastructure Correlation Graph + HITL Verification */}
          <section className="pin-card">
            <div className="pin-head">
              <span className="push-pin pin-green" />
              <Network size={15} />
              <h3>Infrastructure Correlation & Officer Verification</h3>
            </div>

            <CorrelationGraph
              rootDomain={caseItem.domain}
              relatedDomains={caseItem.related_domains}
            />

            <div className="verification-panel">
              <div className="verify-header">
                <h4>Human Verification (HITL)</h4>
                <label className="evidence-check">
                  <input
                    type="checkbox"
                    checked={evidenceViewed}
                    onChange={(e) => setEvidenceViewed(e.target.checked)}
                  />
                  Screenshot & SHA-256 reviewed
                </label>
              </div>

              <div className="stamp-row">
                {VERIFICATION_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={`stamp-btn ${status === opt ? "active" : ""} stamp-${opt
                      .toLowerCase()
                      .replace(/\s+/g, "-")}`}
                    onClick={() => setStatus(opt)}
                  >
                    {opt}
                  </button>
                ))}
              </div>

              <div className="verify-fields">
                <label>
                  Verified Category
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    {FRAUD_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Recommended Action
                  <select
                    value={action}
                    onChange={(e) =>
                      setAction(e.target.value as RecommendedAction)
                    }
                  >
                    {ACTION_OPTIONS.map((act) => (
                      <option key={act} value={act}>
                        {act}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="remarks-label">
                Officer Remarks
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Record verification rationale, evidence notes, or override reason..."
                />
              </label>

              <button
                type="button"
                className="btn-save-verify"
                disabled={saving || (!evidenceViewed && status === "Confirmed")}
                onClick={handleSaveVerification}
              >
                <CheckCircle2 size={15} />
                {saving ? "Saving..." : "Record Officer Verification"}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
