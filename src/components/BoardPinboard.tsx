import type { Match } from "../services/relationships";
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
  type VerifyCaseHitlOptions,
} from "../services/kavalanApi";
import { captureLabel, hasCapture, useScreenshot } from "../services/evidence";
import InvestigationTools from "./InvestigationTools";
import { IntelligenceMatches } from "./IntelligenceMatches";
import { CorrelationGraph } from "./CorrelationGraph";

interface BoardPinboardProps {
  offline: boolean;
  onRefresh: () => Promise<void>;
  matches: Match[];
  onSelectCase: (c: CaseRecord) => void;
  caseItem: CaseRecord;
  onVerifyCase: (
    caseId: string,
    status: VerificationStatus,
    category: string,
    remarks: string,
    action: RecommendedAction,
    hitl?: VerifyCaseHitlOptions
  ) => Promise<void>;
  onUpdateWeights: (weights: Record<RedFlagCategory, number>, thresholds: number[]) => Promise<void>;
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
  "Phishing website", "Fake website", "Impersonation website",
  "Fake government website", "Fake banking or financial website",
  "Fake investment or trading website", "Fake loan website",
  "Fake job or recruitment website", "Fake e-commerce or shopping website",
  "Fake customer support website", "Fake service provider website",
  "Fake social media login page", "Malware or malicious download website",
  "Scam landing page", "Gambling or betting website", "Illegal content website",
  "Fraudulent payment website", "Cryptocurrency or virtual asset scam",
  "Other cyber-fraud website", "Undetermined — further examination required",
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
  matches, onSelectCase,
  caseItem,
  onVerifyCase,
  offline, onRefresh, onUpdateWeights,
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
  const [hashCopied, setHashCopied] = useState(false);
  const screenshotDataUrl = useScreenshot(caseItem);
  const [loaded, setLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [evidenceViewed, setEvidenceViewed] = useState(false);
  const payment = caseItem.payment_intel;
  const [officerRank, setOfficerRank] = useState<string>("DIG");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isOpen, setIsOpen] = useState(true);

  const [thresholds, setThresholds] = useState([25,50,75]);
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
    setEvidenceViewed(false);
    setStatusMessage(null);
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

  const [weightStatus, setWeightStatus] = useState("");
  const applyWeights = async () => {
    setSaving(true);
    try {
      await onUpdateWeights(weights, thresholds);
      setWeightStatus("Saved for new analyses. Existing records are unchanged.");
    } catch (err) {
      setWeightStatus(formatHitlError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVerification = async () => {
    setSaving(true);
    setStatusMessage(null);
    setStatusIsError(false);
    try {
      await onVerifyCase(caseItem.id, status, category, remarks, action, {
        screenshotViewed: evidenceViewed,
        captureId: caseItem.id,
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

  const isConfirmed = caseItem.verification.status === "Confirmed" && status === "Confirmed" &&
    category === caseItem.verification.verified_category && remarks === caseItem.verification.reviewer_remarks &&
    action === caseItem.verification.action_recommended && !saving;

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

      <section className="dock-card">
        <div className="dock-card-head">
          <ImageIcon size={14} />
          <h4>Evidence</h4>
          <span className="advisory-tag">System assessment — not verified</span>
        </div>
        {screenshotDataUrl && !hasCapture(caseItem) && (
          <p className="partial-evidence">Partial analysis · {captureLabel(caseItem)}</p>
        )}
        {screenshotDataUrl && !imageFailed ? (
          <img src={screenshotDataUrl} alt={`Capture of ${caseItem.domain}`}
            style={{ width: "100%", height: "auto" }}
            onLoad={() => setLoaded(true)}
            onError={() => { setImageFailed(true); setLoaded(false); setEvidenceViewed(false); }} />
        ) : (
          <p role="status" className="partial-evidence">
            Partial analysis · {captureLabel(caseItem) === "Success" ? "Evidence could not be verified" : captureLabel(caseItem)}. Screenshot unavailable.
            Review required before confirmation.
          </p>
        )}
        {caseItem.capture.screenshot_sha256 && (
          <div className="hash-strip">
            <code style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>
              SHA-256 {caseItem.capture.screenshot_sha256}
            </code>
            <button type="button" className="btn-copy-mini" onClick={handleCopyHash}>
              <Copy size={11} />{hashCopied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
      </section>

      <section className="dock-card">
        <div className="dock-card-head"><h4>Payment risk</h4></div>
        {loaded || payment.payment_red_flags.length || payment.modes.length ? (
          <div className="payment-assessment">
            <strong>{payment.payment_risk_score}% · {payment.payment_red_flags.length} flags</strong>
            <div>{payment.modes.join(", ") || "Mode unknown"}</div>
            <div>Gateway {payment.gateway ?? "unknown"} {payment.gateway_domain}</div>
            <div>Beneficiary {payment.beneficiary_visible ? "visible" : "not visible"}</div>
            <div>Anonymous transfer {payment.anonymous_indicator ? "flagged" : "not detected"}</div>
            <div>Suspicious payment {payment.suspicious_indicator ? "flagged" : "not detected"}</div>
            <div>Unauthorised gateway · {payment.illegal_gateway_indicator}</div>
            {payment.payment_red_flags.map((flag, i) => (
              <p key={i}>{flag.label} (+{flag.weight}) · {flag.reason}</p>
            ))}
          </div>
        ) : <p className="partial-evidence">Payment information unavailable</p>}
      </section>

      <InvestigationTools item={caseItem} offline={offline} onRefresh={onRefresh} onThresholds={setThresholds} />
      <IntelligenceMatches matches={matches} selected={caseItem} onSelect={onSelectCase} />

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
          <h4>Proposed rule weights</h4>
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
                disabled={saving}
                value={weights[cat]}
                onChange={(e) =>
                  setWeights({ ...weights, [cat]: Number(e.target.value) })
                }
              />
              <span className="mono">{weights[cat]}</span>
            </label>
          ))}
        </div>
        <div className="investigation-tools">Risk thresholds for future analyses
          {["Medium","High","Critical"].map((label,i) => <label key={label}>{label} from (%)
            <input type="number" min={1} max={100} value={thresholds[i]}
              onChange={e => setThresholds(thresholds.map((n,j) => i === j ? Number(e.target.value) : n))}/>
          </label>)}
        </div>
        <button className="btn-hitl-save" type="button" disabled={saving || thresholds.some((n,i) => !Number.isInteger(n) || n <= (thresholds[i-1] ?? 0) || n > 100)} onClick={applyWeights}>
          Apply all weights to new analyses
        </button>
        <p role="status">{weightStatus}</p>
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
            disabled={!hasCapture(caseItem) || !loaded || !screenshotDataUrl}
            checked={loaded && evidenceViewed}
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
              aria-pressed={s.value === status}
              onClick={() => {
                setStatus(s.value);
                if (s.value !== "Confirmed" && ["Block", "Notice"].includes(action)) setAction("Verify");
                if (s.value === "Benign") setCategory("Benign / False Positive");
                else if (s.value === "Further Examination") setCategory("Undetermined — further examination required");
                else setCategory(caseItem.website_risk.fraud_type);
              }}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="hitl-inputs">
          <select
            disabled={status === "Benign" || status === "Further Examination"}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Verified Fraud Category"
          >
            {Array.from(new Set([category, caseItem.website_risk.fraud_type, ...FRAUD_CATEGORIES].filter(Boolean))).map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <label>Recommended action
            <select value={action} onChange={e => setAction(e.target.value as RecommendedAction)}>
              {["Monitor", "Verify", "Block", "Notice", "Other"].map(value =>
                <option key={value} disabled={status !== "Confirmed" && ["Block", "Notice"].includes(value)}>{value}</option>)}
            </select>
          </label>
          {category !== caseItem.website_risk.fraud_type && !remarks.trim() &&
            <small role="status">Explain the category change before saving.</small>}
          <textarea
            aria-label="Officer remarks"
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
            disabled={saving || status === "Pending" ||
              (status === "Confirmed" && /^(benign|undetermined)/i.test(category)) ||
              (status === "Confirmed" && (!loaded || !screenshotDataUrl || !evidenceViewed)) ||
              (category !== caseItem.website_risk.fraud_type && !remarks.trim())}
            onClick={handleSaveVerification}
          >
            <CheckCircle2 size={13} />
            {saving ? "Saving..." : "Save Decision"}
          </button>
          <button
            type="button"
            className="btn-notice-gen"
            disabled={!isConfirmed || !hasCapture(caseItem) || !loaded || !screenshotDataUrl}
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
            disabled={!isConfirmed || !hasCapture(caseItem) || !loaded || !screenshotDataUrl}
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
