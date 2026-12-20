import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  FileText,
  Image as ImageIcon,
  Network,
  PanelRightClose,
  PanelRightOpen,
  Scale,
  Sliders,
} from "lucide-react";
import type {
  CaseRecord,
  RecommendedAction,
  RedFlagCategory,
  VerificationStatus,
} from "../types/kavalan";
import {
  formatHitlError,
  getCaptureScreenshot,
  type VerifyCaseHitlOptions,
} from "../services/kavalanApi";
import { getGradCamPreviewUrl } from "../mocks/mockCases";
import { CorrelationGraph } from "./CorrelationGraph";

interface BoardPinboardProps {
  caseItem: CaseRecord;
  onVerifyCase: (
    caseId: string,
    status: VerificationStatus,
    category: string,
    remarks: string,
    action: RecommendedAction,
    hitl?: VerifyCaseHitlOptions
  ) => Promise<void>;
  onUpdateWeights: (weights: Record<RedFlagCategory, number>) => Promise<void>;
  onGenerateNotice: (
    caseId: string,
    format: "docx" | "pdf",
    officerRank?: string
  ) => Promise<string>;
}

const ISSUING_RANKS = [
  { code: "DIG", label: "DIG — Deputy Inspector General (Authorised)" },
  { code: "IG", label: "IG — Inspector General (Authorised)" },
  { code: "ADGP", label: "ADGP — Additional DGP (Authorised)" },
  { code: "DGP", label: "DGP — Director General (Authorised)" },
  { code: "SP", label: "SP — Superintendent (Below DIG — H5 Blocked)" },
  { code: "Inspector", label: "Inspector of Police (Below DIG — H5 Blocked)" },
];

const FRAUD_CATEGORIES = [
  "Phishing / Fake Utility Payment",
  "Investment Fraud",
  "Courier Scam",
  "Loan App Extortion",
  "Fake E-Commerce / Storefront",
  "Impersonation / Govt Portal",
  "Benign / False Positive",
];

const VERIFICATION_STAMPS: Array<{
  value: VerificationStatus;
  label: string;
}> = [
  { value: "Confirmed", label: "Confirm" },
  { value: "Rejected", label: "Reject" },
  { value: "Benign", label: "Benign" },
  { value: "Further Examination", label: "Examine" },
];

export function BoardPinboard({
  caseItem,
  onVerifyCase,
  onUpdateWeights,
  onGenerateNotice,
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
  const [previewMode, setPreviewMode] = useState<"capture" | "gradcam">(
    "gradcam"
  );
  const [hashCopied, setHashCopied] = useState(false);
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [evidenceViewed, setEvidenceViewed] = useState(
    caseItem.verification.status === "Confirmed"
  );
  const [officerRank, setOfficerRank] = useState<string>("DIG");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isOpen, setIsOpen] = useState(true);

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
    setStatusMessage(null);
    let cancelled = false;
    void getCaptureScreenshot(caseItem.id)
      .then((url) => {
        if (!cancelled) setScreenshotDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setScreenshotDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [caseItem]);

  const gradCamUrl = getGradCamPreviewUrl(caseItem);
  const resolvedCaptureUrl =
    screenshotDataUrl ??
    (caseItem.capture.screenshot_path?.startsWith("data:")
      ? caseItem.capture.screenshot_path
      : gradCamUrl);
  const activeThumbUrl =
    previewMode === "gradcam" ? gradCamUrl : resolvedCaptureUrl;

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
    setStatusMessage(null);
    setStatusIsError(false);
    try {
      await onVerifyCase(caseItem.id, status, category, remarks, action, {
        screenshotViewed: evidenceViewed,
        captureId: caseItem.verification.capture_id ?? caseItem.id,
        screenshotSha256Echo: caseItem.capture.screenshot_sha256 ?? null,
      });
      setStatusMessage(`Officer decision recorded: ${status}`);
    } catch (err) {
      setStatusIsError(true);
      setStatusMessage(formatHitlError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleNotice = async (format: "docx" | "pdf") => {
    setStatusMessage(null);
    setStatusIsError(false);
    try {
      const path = await onGenerateNotice(caseItem.id, format, officerRank);
      setStatusMessage(`Sec 79(3)(b) ${format.toUpperCase()} ready: ${path}`);
    } catch (err) {
      setStatusIsError(true);
      setStatusMessage(formatHitlError(err));
    }
  };

  const isConfirmed = caseItem.verification.status === "Confirmed";

  if (!isOpen) {
    return (
      <button
        type="button"
        className="right-dock-toggle"
        onClick={() => setIsOpen(true)}
        title="Open Evidence & Legal Action"
        aria-label="Open Evidence & Legal Action"
        aria-expanded={false}
      >
        <span className="left-dock-toggle-count">{caseItem.complaint_id}</span>
        <span>Evidence & Actions</span>
        <PanelRightOpen size={15} />
      </button>
    );
  }

  return (
    <aside className="right-glass-dock" aria-label="Evidence and Legal Action">
      <div className="right-dock-header">
        <div className="dock-title">
          <Scale size={14} />
          <span>EVIDENCE & ACTIONS</span>
        </div>
        <div className="dock-header-actions">
          <span className="dock-count">{caseItem.complaint_id}</span>
          <button
            type="button"
            className="dock-close-btn"
            onClick={() => setIsOpen(false)}
            title="Close Evidence & Legal Action"
            aria-label="Close Evidence & Legal Action"
            aria-expanded={true}
          >
            <PanelRightClose size={14} />
          </button>
        </div>
      </div>

      {/* 1. Evidence Gallery (Grad-CAM) */}
      <section className="dock-card">
        <div className="dock-card-head">
          <ImageIcon size={14} />
          <h4>Evidence Gallery (Grad-CAM)</h4>
          <span className="advisory-tag">System — Not Verified</span>
        </div>

        <div className="evidence-preview-wrap">
          <img
            src={activeThumbUrl}
            alt={`Evidence for ${caseItem.domain}`}
            className="evidence-thumb-main"
            onLoad={() => setEvidenceViewed(true)}
          />
          <div className="thumb-strip">
            <button
              type="button"
              className={`thumb-btn ${previewMode === "gradcam" ? "active" : ""}`}
              onClick={() => setPreviewMode("gradcam")}
            >
              <img src={gradCamUrl} alt="Grad-CAM Saliency" />
              <span>Grad-CAM</span>
            </button>
            <button
              type="button"
              className={`thumb-btn ${previewMode === "capture" ? "active" : ""}`}
              onClick={() => setPreviewMode("capture")}
            >
              <img
                src={resolvedCaptureUrl}
                alt="Passive Capture"
              />
              <span>Capture</span>
            </button>
          </div>
        </div>

        <div className="hash-strip">
          <span className="mono hash-short">
            SHA256: {caseItem.capture.screenshot_sha256?.slice(0, 22) ?? "N/A"}...
          </span>
          <button
            type="button"
            className="btn-copy-mini"
            onClick={handleCopyHash}
          >
            <Copy size={11} />
            {hashCopied ? "Copied" : "Copy"}
          </button>
        </div>
      </section>

      {/* 2. Infrastructure Correlation Graph */}
      <section className="dock-card">
        <div className="dock-card-head">
          <Network size={14} />
          <h4>Infrastructure Correlation</h4>
          <span className="dock-mini-stat">
            {caseItem.related_domains.length} links
          </span>
        </div>
        <CorrelationGraph
          rootDomain={caseItem.domain}
          relatedDomains={caseItem.related_domains}
        />
      </section>

      {/* 3. Scoring Sliders */}
      <section className="dock-card">
        <div className="dock-card-head">
          <Sliders size={14} />
          <h4>Red-Flag Weights</h4>
          <span className="dock-mini-stat">
            {caseItem.website_risk.red_flag_percentage}%
          </span>
        </div>
        <div className="sliders-compact">
          {(Object.keys(weights) as RedFlagCategory[]).map((cat) => (
            <label key={cat} className="slider-compact-row">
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
      </section>

      {/* 4. Legal Action: Sec 79(3)(b) Notice Generator + HITL Verification */}
      <section className="dock-card">
        <div className="dock-card-head">
          <Scale size={14} />
          <h4>Legal Action: Sec 79(3)(b) Notice</h4>
        </div>

        <label className="hitl-check-row">
          <input
            type="checkbox"
            checked={evidenceViewed}
            onChange={(e) => setEvidenceViewed(e.target.checked)}
          />
          <span>Evidence & SHA-256 verified by officer</span>
        </label>

        <div className="hitl-stamp-grid">
          {VERIFICATION_STAMPS.map((s) => (
            <button
              key={s.value}
              type="button"
              className={`hitl-stamp ${status === s.value ? "active" : ""} stamp-${s.value
                .toLowerCase()
                .replace(/\s+/g, "-")}`}
              onClick={() => setStatus(s.value)}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="hitl-inputs">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Verified Fraud Category"
          >
            {FRAUD_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <textarea
            rows={2}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Officer remarks / override rationale..."
          />

          <select
            value={officerRank}
            onChange={(e) => setOfficerRank(e.target.value)}
            aria-label="Issuing Officer Rank (H5)"
          >
            {ISSUING_RANKS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="legal-btn-row">
          <button
            type="button"
            className="btn-hitl-save"
            disabled={saving || (!evidenceViewed && status === "Confirmed")}
            onClick={handleSaveVerification}
          >
            <CheckCircle2 size={13} />
            {saving ? "Saving..." : "Save Decision"}
          </button>
          <button
            type="button"
            className="btn-notice-gen"
            disabled={!isConfirmed}
            title={
              isConfirmed
                ? "Draft Section 79(3)(b) DOCX"
                : "Confirm verification first"
            }
            onClick={() => handleNotice("docx")}
          >
            <FileText size={13} />
            DOCX
          </button>
          <button
            type="button"
            className="btn-notice-gen"
            disabled={!isConfirmed}
            title={
              isConfirmed
                ? "Draft Section 79(3)(b) PDF"
                : "Confirm verification first"
            }
            onClick={() => handleNotice("pdf")}
          >
            <FileText size={13} />
            PDF
          </button>
        </div>

        {statusMessage && (
          <div
            className="dock-toast"
            role={statusIsError ? "alert" : "status"}
            style={
              statusIsError
                ? { borderColor: "#ef4444", color: "#fecaca", background: "rgba(127, 29, 29, 0.45)" }
                : undefined
            }
          >
            {statusMessage}
          </div>
        )}
      </section>
    </aside>
  );
}
