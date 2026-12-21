import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Cpu,
  CreditCard,
  FileText,
  Image as ImageIcon,
  Network,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sliders,
} from "lucide-react";
import type {
  CaseRecord,
  ConfirmedFlagDecision,
  RecommendedAction,
  VerificationStatus,
} from "../types/kavalan";
import { formatHitlError } from "../services/kavalanApi";
import { getGradCamPreviewUrl } from "../mocks/mockCases";
import {
  approveNoticeTemplate,
  listAuditEntries,
  listEvidenceFiles,
  listNoticeTemplates,
  readEvidenceScreenshot,
  readQrEvidenceImage,
  saveNoticeTemplate,
  verifyEvidenceIntegrity,
  type AuditEntry,
  type ClassificationTypeConfig,
  type EvidenceFileRow,
  type EvidenceIntegrityResult,
  type GeneratedNoticeResult,
  type NoticeDraftOptions,
  type NoticeTemplate,
  type OfficerProfile,
  type ScoringWeightsConfig,
  type VerifyCaseOptions,
} from "../services/kavalanApi";
import { CorrelationGraph } from "./CorrelationGraph";

interface BoardPinboardProps {
  caseItem: CaseRecord;
  activeOfficer: OfficerProfile | null;
  weightsConfig: ScoringWeightsConfig;
  classificationTypes: ClassificationTypeConfig[];
  onVerifyCase: (
    caseId: string,
    status: VerificationStatus,
    category: string,
    remarks: string,
    action: RecommendedAction,
    options?: VerifyCaseOptions
  ) => Promise<void>;
  onUpdateWeights: (weights: ScoringWeightsConfig) => Promise<void>;
  onGenerateNotice: (
    caseId: string,
    format: "docx" | "pdf",
    options?: NoticeDraftOptions
  ) => Promise<GeneratedNoticeResult>;
  onRecheckBlacklist: (caseId: string) => Promise<void>;
  onClassifyCase: (caseId: string) => Promise<void>;
}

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
  activeOfficer,
  weightsConfig,
  classificationTypes,
  onVerifyCase,
  onUpdateWeights,
  onGenerateNotice,
  onRecheckBlacklist,
  onClassifyCase,
}: BoardPinboardProps) {
  const [status, setStatus] = useState<VerificationStatus>(
    caseItem.verification.status
  );
  const [category, setCategory] = useState<string>(
    caseItem.verification.verified_category ?? caseItem.website_risk.fraud_type
  );
  const [websiteType, setWebsiteType] = useState<string>(
    caseItem.verification.verified_website_type ??
      caseItem.website_risk.website_type
  );
  const [remarks, setRemarks] = useState<string>(
    caseItem.verification.reviewer_remarks
  );
  const [action, setAction] = useState<RecommendedAction>(
    caseItem.verification.action_recommended
  );
  const [supportingInput, setSupportingInput] = useState<string>(
    (caseItem.verification.supporting_evidence ?? []).join("; ")
  );
  const [flagDecisions, setFlagDecisions] = useState<ConfirmedFlagDecision[]>(
    []
  );
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [evidenceFiles, setEvidenceFiles] = useState<EvidenceFileRow[]>([]);
  const [integrityResult, setIntegrityResult] =
    useState<EvidenceIntegrityResult | null>(null);
  const [previewMode, setPreviewMode] = useState<"capture" | "gradcam">(
    caseItem.capture.screenshot_path ? "capture" : "gradcam"
  );
  const [captureDataUrl, setCaptureDataUrl] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [hashCopied, setHashCopied] = useState(false);
  const [evidenceViewed, setEvidenceViewed] = useState(
    caseItem.verification.status === "Confirmed"
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isOpen, setIsOpen] = useState(true);

  const [weights, setWeights] = useState<ScoringWeightsConfig>(weightsConfig);
  const [weightError, setWeightError] = useState<string | null>(null);
  const [weightSavedMsg, setWeightSavedMsg] = useState<string | null>(null);

  const [noticeOpts, setNoticeOpts] = useState<NoticeDraftOptions>({
    legal_provisions: "",
    intermediary_name: "",
    intermediary_email: "",
    compliance_window_hours: "",
  });
  const [noticeTemplates, setNoticeTemplates] = useState<NoticeTemplate[]>([]);
  const [showTplEditor, setShowTplEditor] = useState(false);
  const [tplName, setTplName] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [lastNotice, setLastNotice] = useState<GeneratedNoticeResult | null>(
    null
  );

  useEffect(() => {
    setWeights(weightsConfig);
  }, [weightsConfig]);

  useEffect(() => {
    setStatus(caseItem.verification.status);
    setCategory(
      caseItem.verification.verified_category ?? caseItem.website_risk.fraud_type
    );
    setWebsiteType(
      caseItem.verification.verified_website_type ??
        caseItem.website_risk.website_type
    );
    setRemarks(caseItem.verification.reviewer_remarks);
    setAction(caseItem.verification.action_recommended);
    setSupportingInput(
      (caseItem.verification.supporting_evidence ?? []).join("; ")
    );
    const savedMap = new Map(
      (caseItem.verification.confirmed_red_flags ?? []).map((f) => [
        `${f.category}:${f.flag_label}`,
        f,
      ])
    );
    const allFlags: ConfirmedFlagDecision[] = [
      ...caseItem.payment_intel.payment_red_flags.map((pf) => {
        const prev = savedMap.get(`Payment:${pf.label}`);
        return (
          prev ?? {
            flag_label: pf.label,
            category: "Payment",
            decision: "Pending" as const,
            note: "",
          }
        );
      }),
      ...caseItem.website_risk.website_red_flags.map((wf) => {
        const prev = savedMap.get(`${wf.category}:${wf.label}`);
        return (
          prev ?? {
            flag_label: wf.label,
            category: wf.category,
            decision: "Pending" as const,
            note: "",
          }
        );
      }),
    ];
    setFlagDecisions(allFlags);
    setEvidenceViewed(caseItem.verification.status === "Confirmed");
    setPreviewMode(caseItem.capture.screenshot_path ? "capture" : "gradcam");
    setCaptureDataUrl(null);
    setQrDataUrl(null);
    setIntegrityResult(null);
    setStatusMessage(null);
    if (caseItem.capture.screenshot_path) {
      void readEvidenceScreenshot(caseItem.id)
        .then((url) => setCaptureDataUrl(url))
        .catch(() => setCaptureDataUrl(null));
    }
    if (caseItem.payment_intel.qr_image_path) {
      void readQrEvidenceImage(caseItem.id)
        .then((url) => setQrDataUrl(url))
        .catch(() => setQrDataUrl(null));
    }
    void listEvidenceFiles(caseItem.id)
      .then((files) => setEvidenceFiles(files))
      .catch(() => setEvidenceFiles([]));
    void listAuditEntries(caseItem.id, 15)
      .then((rows) => setAuditEntries(rows))
      .catch(() => setAuditEntries([]));
    void listNoticeTemplates()
      .then((tpls) => setNoticeTemplates(tpls))
      .catch(() => setNoticeTemplates([]));
    setLastNotice(null);
  }, [caseItem]);

  const gradCamUrl = getGradCamPreviewUrl(caseItem);
  const realCaptureSrc =
    captureDataUrl ??
    (caseItem.capture.screenshot_path?.startsWith("data:")
      ? caseItem.capture.screenshot_path
      : null);
  const activeThumbUrl =
    previewMode === "gradcam" ? gradCamUrl : realCaptureSrc ?? gradCamUrl;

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

  const handleSaveWeights = async () => {
    setWeightError(null);
    setWeightSavedMsg(null);
    try {
      await onUpdateWeights(weights);
      setWeightSavedMsg("Scoring weights & thresholds updated.");
    } catch (err) {
      setWeightError(
        err instanceof Error ? err.message : "Failed to save scoring config."
      );
    }
  };

  const handleSaveVerification = async () => {
    setSaving(true);
    setStatusMessage(null);
    setStatusIsError(false);
    try {
      const supporting = supportingInput
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);
      await onVerifyCase(caseItem.id, status, category, remarks, action, {
        websiteType,
        screenshotViewed: evidenceViewed,
        screenshotSha256Echo: caseItem.capture.screenshot_sha256,
        supportingEvidence: supporting,
        confirmedRedFlags: flagDecisions,
      });
      setStatusMessage(`Officer decision recorded: ${status}`);
      const rows = await listAuditEntries(caseItem.id, 15);
      setAuditEntries(rows);
    } catch (err) {
      setStatusIsError(true);
      setStatusMessage(formatHitlError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleFlagDecision = (
    idx: number,
    decision: "Confirmed" | "Rejected" | "Pending"
  ) => {
    setFlagDecisions((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, decision } : item))
    );
  };

  const handleNotice = async (format: "docx" | "pdf") => {
    setStatusMessage(null);
    setStatusIsError(false);
    try {
      const res = await onGenerateNotice(caseItem.id, format, noticeOpts);
      setLastNotice(res);
      const missingNote =
        res.missing_fields.length > 0
          ? ` | Missing fields marked: ${res.missing_fields.join(", ")}`
          : "";
      setStatusMessage(
        `Sec 79(3)(b) DRAFT ${format.toUpperCase()} ready (${res.template_used}): ${res.selected_path}${missingNote}`
      );
      const rows = await listAuditEntries(caseItem.id, 15);
      setAuditEntries(rows);
    } catch (err) {
      setStatusIsError(true);
      setStatusMessage(formatHitlError(err));
    }
  };

  const activeCategoryTpl = noticeTemplates.find(
    (t) => t.category.toLowerCase() === category.toLowerCase()
  );

  const handleSaveCategoryTemplate = async () => {
    setStatusMessage(null);
    try {
      await saveNoticeTemplate(category, tplName, tplBody);
      setNoticeTemplates(await listNoticeTemplates());
      setTplName("");
      setTplBody("");
      setShowTplEditor(false);
      setStatusMessage(
        `Saved draft template for '${category}' (requires Supervisor approval before notice use).`
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Failed to save template"
      );
    }
  };

  const handleApproveCategoryTemplate = async (approved: boolean) => {
    setStatusMessage(null);
    try {
      await approveNoticeTemplate(category, approved);
      setNoticeTemplates(await listNoticeTemplates());
      setStatusMessage(
        approved
          ? `Approved template for '${category}'.`
          : `Revoked approval for '${category}' template.`
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Template approval failed"
      );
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

      <section className="dock-card">
        <div className="dock-card-head">
          <ImageIcon size={14} />
          <h4>Evidence</h4>
          <span className="advisory-tag">System assessment — not verified</span>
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
                src={realCaptureSrc ?? gradCamUrl}
                alt="Passive Capture"
              />
              <span>Capture</span>
            </button>
          </div>
        </div>

        <div className="evidence-meta-grid">
          <div>
            <strong>Outcome:</strong> {caseItem.capture.status} (HTTP{" "}
            {caseItem.capture.http_status ?? "Not available"})
          </div>
          <div>
            <strong>Captured:</strong>{" "}
            {caseItem.capture.captured_at || "Not available"}
          </div>
          <div>
            <strong>Intel Source:</strong>{" "}
            {caseItem.capture.intelligence_source ||
              "Playwright Passive Collector"}
          </div>
          <div>
            <strong>Page Title:</strong>{" "}
            {caseItem.capture.page_title || "Not available"}
          </div>
          <div className="mono">
            <strong>Redirects:</strong>{" "}
            {caseItem.capture.redirect_chain?.length
              ? caseItem.capture.redirect_chain.join(" → ")
              : `${caseItem.raw_url} → ${caseItem.final_url}`}
          </div>
          {caseItem.capture.html_metadata && (
            <div className="evidence-html-meta">
              <strong>HTML Metadata:</strong>{" "}
              {[
                caseItem.capture.html_metadata.lang &&
                  `lang=${caseItem.capture.html_metadata.lang}`,
                caseItem.capture.html_metadata.generator &&
                  `generator=${caseItem.capture.html_metadata.generator}`,
                caseItem.capture.html_metadata.canonical_url &&
                  `canonical=${caseItem.capture.html_metadata.canonical_url}`,
                caseItem.capture.html_metadata.meta_description &&
                  `desc="${caseItem.capture.html_metadata.meta_description.slice(0, 80)}"`,
                (caseItem.capture.html_metadata.external_script_domains?.length ??
                  0) > 0 &&
                  `3p-scripts=${caseItem.capture.html_metadata.external_script_domains!.join(", ")}`,
                (caseItem.capture.html_metadata.form_actions?.length ?? 0) > 0 &&
                  `form-actions=${caseItem.capture.html_metadata.form_actions!.join(", ")}`,
              ]
                .filter(Boolean)
                .join(" | ") || "Standard / none extracted"}
            </div>
          )}
          {caseItem.capture.error_detail && (
            <div className="evidence-err-note">
              <strong>Detail:</strong> {caseItem.capture.error_detail}
            </div>
          )}
          {caseItem.capture.page_signals && (
            <div className="evidence-signals-list">
              <span>
                Forms:{" "}
                {[
                  caseItem.capture.page_signals.has_login_form && "Login",
                  caseItem.capture.page_signals.has_registration_form &&
                  "Registration",
                  caseItem.capture.page_signals.has_payment_page && "Payment",
                ]
                  .filter(Boolean)
                  .join(", ") || "None detected"}
              </span>
              {caseItem.capture.page_signals.suspicious_claims.length > 0 && (
                <span>
                  Claims:{" "}
                  {caseItem.capture.page_signals.suspicious_claims.join("; ")}
                </span>
              )}
            </div>
          )}
        </div>

        {(qrDataUrl || caseItem.capture.qr_image_sha256) && (
          <div className="evidence-qr-box">
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="Extracted QR evidence"
                className="evidence-qr-thumb"
              />
            )}
            <div className="mono">
              <strong>QR Image SHA256:</strong>{" "}
              {caseItem.capture.qr_image_sha256 ?? "Not hashed"}
            </div>
          </div>
        )}

        {(evidenceFiles.length > 0 ||
          (caseItem.capture.file_hashes?.length ?? 0) > 0) && (
          <div className="evidence-hashes-box">
            <strong>Hashed Evidence Vault ({evidenceFiles.length || caseItem.capture.file_hashes?.length}):</strong>
            <ul>
              {(evidenceFiles.length > 0
                ? evidenceFiles
                : (caseItem.capture.file_hashes ?? []).map((f, idx) => ({
                    id: String(idx),
                    file_kind: f.file_kind,
                    file_path: f.file_path,
                    sha256: f.sha256,
                    size_bytes: f.size_bytes,
                  }))
              ).map((ef) => (
                <li key={ef.id} className="mono">
                  [{ef.file_kind}] {ef.sha256.slice(0, 18)}… ({ef.size_bytes}B)
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="hash-strip">
          <span className="mono hash-short">
            SHA256: {caseItem.capture.screenshot_sha256?.slice(0, 22) ?? "N/A"}...
          </span>
          <button
            type="button"
            className="btn-copy-mini"
            onClick={async () => {
              try {
                const res = await verifyEvidenceIntegrity(caseItem.id);
                setIntegrityResult(res);
                const rows = await listAuditEntries(caseItem.id, 15);
                setAuditEntries(rows);
              } catch (err) {
                setStatusMessage(
                  err instanceof Error ? err.message : "Hash verification failed"
                );
              }
            }}
          >
            Verify Hashes
          </button>
          <button
            type="button"
            className="btn-copy-mini"
            onClick={handleCopyHash}
          >
            <Copy size={11} />
            {hashCopied ? "Copied" : "Copy"}
          </button>
        </div>
        {integrityResult && (
          <div
            className={`dock-toast ${integrityResult.all_valid ? "" : "error"}`}
          >
            {integrityResult.all_valid
              ? `All ${integrityResult.checked_count} evidence file hashes verified OK.`
              : `Integrity alert: ${integrityResult.mismatch_count} mismatch, ${integrityResult.missing_count} missing.`}
          </div>
        )}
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

      {/* 2b. Blacklist & Prior History Check */}
      <section className="dock-card">
        <div className="dock-card-head">
          <ShieldAlert size={14} />
          <h4>Blacklist &amp; Prior History</h4>
          <span className="advisory-tag">Indicator Only</span>
        </div>

        <div className="blacklist-summary-row">
          <span>
            Status:{" "}
            <strong>
              {caseItem.blacklist_intel?.status ?? caseItem.blacklist_status}
            </strong>
          </span>
          <button
            type="button"
            className="btn-copy-mini"
            onClick={() => void onRecheckBlacklist(caseItem.id)}
          >
            <RefreshCw size={10} />
            Recheck
          </button>
        </div>

        <div className="blacklist-disclaimer">
          A blacklist match is an indicator, not a verdict of fraud.
          {caseItem.blacklist_intel?.error_detail && (
            <span className="evidence-err-note">
              {" "}
              Check failed: {caseItem.blacklist_intel.error_detail}
            </span>
          )}
        </div>

        {caseItem.blacklist_intel?.matches.length ? (
          <ul className="blacklist-hits-list">
            {caseItem.blacklist_intel.matches.map((hit, idx) => (
              <li key={`${hit.indicator}-${idx}`}>
                <strong>{hit.source}</strong> ({hit.source_reliability}) —{" "}
                {hit.category}: {hit.reason} [{hit.matched_at}]
              </li>
            ))}
          </ul>
        ) : (
          <div className="blacklist-empty">
            Source: {caseItem.blacklist_source || "Not available"}
          </div>
        )}

        <div className="blacklist-history-line">
          <span>
            Prev. Complaints:{" "}
            <strong>
              {caseItem.blacklist_intel?.previous_complaints.length ?? 0}
            </strong>
          </span>
          <span>
            Prev. Blocks/Notices:{" "}
            <strong>
              {caseItem.blacklist_intel?.previous_actions.length ?? 0}
            </strong>
          </span>
        </div>
      </section>

      {/* 2c. Payment Intelligence & Evidence */}
      <section className="dock-card">
        <div className="dock-card-head">
          <CreditCard size={14} />
          <h4>Payment Intelligence</h4>
          <span className="dock-mini-stat">
            Risk {caseItem.payment_intel.payment_risk_score}%
          </span>
        </div>

        <div className="evidence-meta-grid">
          <div>
            <strong>Modes:</strong>{" "}
            {caseItem.payment_intel.modes.length
              ? caseItem.payment_intel.modes.join(", ")
              : "Not available"}
          </div>
          <div>
            <strong>Gateway:</strong>{" "}
            {caseItem.payment_intel.gateway_domain ??
              caseItem.payment_intel.gateway ??
              "Not available"}{" "}
            ({caseItem.payment_intel.illegal_gateway_indicator})
          </div>
          <div className="mono">
            <strong>UPI IDs:</strong>{" "}
            {caseItem.payment_intel.upi_ids.length
              ? caseItem.payment_intel.upi_ids.join(", ")
              : "Not available"}
          </div>
          {caseItem.payment_intel.qr_payloads?.length ? (
            <div className="mono">
              <strong>QR Decoded:</strong>{" "}
              {caseItem.payment_intel.qr_payloads.join(" | ")}
            </div>
          ) : null}
        </div>

        {caseItem.payment_intel.payment_evidence?.length ? (
          <ul className="payment-evidence-list">
            {caseItem.payment_intel.payment_evidence.map((ev, idx) => (
              <li key={`${ev.method}-${idx}`}>
                <strong>{ev.method}</strong>: {ev.text}{" "}
                <span className="mono">
                  [{ev.element_or_image} @ {ev.page_url}]
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="blacklist-empty">
            Per-method evidence: Not available
          </div>
        )}
      </section>

      {/* 3. AI Classification + Red Flags & Authorised Scoring Config */}
      <section className="dock-card">
        <div className="dock-card-head">
          <Cpu size={14} />
          <h4>AI Classification Recommendation</h4>
          <span className="advisory-tag">System — Not Verified</span>
        </div>

        <div className="blacklist-summary-row">
          <span>
            Type: <strong>{caseItem.website_risk.website_type || "Undetermined"}</strong>{" "}
            / <strong>{caseItem.website_risk.fraud_type || "Undetermined"}</strong>
          </span>
          <button
            type="button"
            className="btn-copy-mini"
            onClick={() => void onClassifyCase(caseItem.id)}
          >
            <RefreshCw size={10} />
            Run AI
          </button>
        </div>
        <div className="evidence-meta-grid">
          <div>
            <strong>Confidence:</strong> {caseItem.website_risk.ai_confidence}% (
            Source: {caseItem.website_risk.classification_source ?? "RULE"})
          </div>
          {caseItem.website_risk.ai_reasons?.length ? (
            <ul className="payment-evidence-list">
              {caseItem.website_risk.ai_reasons.map((r, idx) => (
                <li key={`ai-r-${idx}`}>{r}</li>
              ))}
            </ul>
          ) : (
            <div className="blacklist-empty">
              Click Run AI to generate local LLM reasons.
            </div>
          )}
        </div>
      </section>

      <section className="dock-card">
        <div className="dock-card-head">
          <Sliders size={14} />
          <h4>Red Flags &amp; Risk Breakdown</h4>
          <span className="dock-mini-stat">
            {caseItem.website_risk.risk_level} •{" "}
            {caseItem.website_risk.red_flag_percentage}%
          </span>
        </div>

        <div className="risk-summary-grid">
          <div>
            <strong>Payment Risk:</strong>{" "}
            {caseItem.payment_intel.payment_risk_score}%
          </div>
          <div>
            <strong>Red-Flag %:</strong>{" "}
            {caseItem.website_risk.red_flag_percentage}%
          </div>
          <div>
            <strong>Flag Count:</strong>{" "}
            {caseItem.website_risk.flag_count ??
              caseItem.website_risk.website_red_flags.length +
              caseItem.payment_intel.payment_red_flags.length}
          </div>
          <div>
            <strong>Weighted:</strong>{" "}
            {caseItem.website_risk.weighted_score ??
              caseItem.website_risk.website_red_flags.reduce(
                (s, f) => s + f.weight,
                0
              )}{" "}
            / {caseItem.website_risk.max_applicable_weight ?? 100}
          </div>
        </div>

        {caseItem.website_risk.applicable_criteria?.length ? (
          <div className="criteria-line">
            <strong>Applicable:</strong>{" "}
            {caseItem.website_risk.applicable_criteria.join(", ")}
          </div>
        ) : null}
        {caseItem.website_risk.excluded_criteria?.length ? (
          <div className="criteria-excluded-line">
            <strong>Excluded (unchecked, not counted safe):</strong>{" "}
            {caseItem.website_risk.excluded_criteria.join("; ")}
          </div>
        ) : null}

        <ul className="red-flags-reasons-list">
          {caseItem.payment_intel.payment_red_flags.map((pf, idx) => (
            <li key={`pf-${pf.code}-${idx}`}>
              <strong>[Payment] {pf.label}</strong> (+{pf.weight}): {pf.reason}
            </li>
          ))}
          {caseItem.website_risk.website_red_flags.map((wf, idx) => (
            <li key={`wf-${wf.label}-${idx}`}>
              <strong>[{wf.category}] {wf.label}</strong> (+{wf.weight}):{" "}
              {wf.reason}
            </li>
          ))}
        </ul>

        <div className="weights-auth-header">
          <span>
            Config Access:{" "}
            <strong>
              {activeOfficer?.is_authorised_config
                ? `${activeOfficer.role} (Authorised)`
                : `${activeOfficer?.role ?? "Investigator"} (Read-Only)`}
            </strong>
          </span>
        </div>

        <div className="sliders-compact">
          {(
            [
              ["weight_domain_age", "Domain Age"],
              ["weight_content_red_flags", "Content"],
              ["weight_payment_gateway", "Gateway"],
              ["weight_lookalike", "Correlation"],
              ["weight_anonymous_indicator", "Anon Pay"],
              ["weight_blacklist_match", "Blacklist"],
            ] as Array<[keyof ScoringWeightsConfig, string]>
          ).map(([key, label]) => (
            <label key={key} className="slider-compact-row">
              <span>{label}</span>
              <input
                type="range"
                min={0}
                max={40}
                disabled={!activeOfficer?.is_authorised_config}
                value={weights[key]}
                onChange={(e) =>
                  setWeights((prev) => ({
                    ...prev,
                    [key]: Number(e.target.value),
                  }))
                }
              />
              <span className="mono">{weights[key]}</span>
            </label>
          ))}
        </div>

        <div className="thresholds-row">
          <label>
            Med
            <input
              type="number"
              min={1}
              max={97}
              disabled={!activeOfficer?.is_authorised_config}
              value={weights.threshold_medium}
              onChange={(e) =>
                setWeights((prev) => ({
                  ...prev,
                  threshold_medium: Number(e.target.value),
                }))
              }
            />
          </label>
          <label>
            High
            <input
              type="number"
              min={2}
              max={98}
              disabled={!activeOfficer?.is_authorised_config}
              value={weights.threshold_high}
              onChange={(e) =>
                setWeights((prev) => ({
                  ...prev,
                  threshold_high: Number(e.target.value),
                }))
              }
            />
          </label>
          <label>
            Crit
            <input
              type="number"
              min={3}
              max={100}
              disabled={!activeOfficer?.is_authorised_config}
              value={weights.threshold_critical}
              onChange={(e) =>
                setWeights((prev) => ({
                  ...prev,
                  threshold_critical: Number(e.target.value),
                }))
              }
            />
          </label>
          <button
            type="button"
            className="btn-copy-mini"
            disabled={!activeOfficer?.is_authorised_config}
            onClick={() => void handleSaveWeights()}
          >
            Save Config
          </button>
        </div>
        {weightError && <div className="evidence-err-note">{weightError}</div>}
        {weightSavedMsg && <div className="dock-toast">{weightSavedMsg}</div>}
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
          <div className="original-ai-box">
            <strong>Preserved Original AI Result:</strong>{" "}
            {caseItem.website_risk.ai_original_website_type ??
              caseItem.website_risk.website_type}{" "}
            /{" "}
            {caseItem.website_risk.ai_original_fraud_type ??
              caseItem.website_risk.fraud_type}{" "}
            (
            {caseItem.website_risk.ai_original_confidence ??
              caseItem.website_risk.ai_confidence}
            %)
          </div>

          <select
            value={websiteType}
            onChange={(e) => setWebsiteType(e.target.value)}
            aria-label="Verified Website Type"
          >
            {Array.from(
              new Set([
                ...classificationTypes.filter((t) => t.enabled).map((t) => t.label),
                websiteType,
              ].filter(Boolean))
            ).map((wt) => (
              <option key={`wt-${wt}`} value={wt}>
                Website: {wt}
              </option>
            ))}
          </select>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Verified Fraud Category"
          >
            {Array.from(
              new Set([
                ...classificationTypes.filter((t) => t.enabled).map((t) => t.label),
                category,
              ].filter(Boolean))
            ).map((cat) => (
              <option key={cat} value={cat}>
                Fraud: {cat}
              </option>
            ))}
          </select>

          <select
            value={action}
            onChange={(e) => setAction(e.target.value as RecommendedAction)}
            aria-label="Recommended Action"
          >
            {(["Monitor", "Verify", "Block", "Notice", "Other"] as RecommendedAction[]).map(
              (act) => (
                <option key={act} value={act}>
                  Action: {act}
                </option>
              )
            )}
          </select>

          {flagDecisions.length > 0 && (
            <div className="flag-confirm-box">
              <div className="flag-confirm-title">
                Confirm Individual Red Flags:
              </div>
              {flagDecisions.map((fd, idx) => (
                <div
                  key={`${fd.category}-${fd.flag_label}-${idx}`}
                  className="flag-confirm-row"
                >
                  <span>
                    [{fd.category}] {fd.flag_label}
                  </span>
                  <div className="flag-confirm-btns">
                    {(["Confirmed", "Rejected"] as const).map((dec) => (
                      <button
                        key={dec}
                        type="button"
                        className={`mini-flag-btn ${
                          fd.decision === dec ? `active-${dec.toLowerCase()}` : ""
                        }`}
                        onClick={() => handleFlagDecision(idx, dec)}
                      >
                        {dec === "Confirmed" ? "Yes" : "No"}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <input
            type="text"
            value={supportingInput}
            onChange={(e) => setSupportingInput(e.target.value)}
            placeholder="Supporting evidence refs (e.g. page.png SHA256; WHOIS)"
            aria-label="Supporting evidence"
          />

          <textarea
            rows={2}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Officer remarks / override rationale..."
          />

          <div className="notice-draft-inputs">
            <div className="notice-draft-head">
              <strong>Sec 79(3)(b) Draft Inputs (blank fields marked [MISSING]):</strong>
              <button
                type="button"
                className="btn-copy-mini"
                onClick={() => setShowTplEditor((v) => !v)}
              >
                {showTplEditor ? "Hide Template" : "Category Template"}
              </button>
            </div>
            <div className="notice-tpl-status mono">
              Template ({category}):{" "}
              {activeCategoryTpl
                ? `${activeCategoryTpl.template_name} — ${
                    activeCategoryTpl.is_approved
                      ? `APPROVED (${activeCategoryTpl.approved_by})`
                      : "PENDING SUPERVISOR APPROVAL"
                  }`
                : "Base vetted SECTION_79_TEMPLATE.md"}
            </div>
            {activeCategoryTpl && activeOfficer?.is_authorised_config && (
              <div className="legal-btn-row">
                <button
                  type="button"
                  className="btn-copy-mini"
                  onClick={() =>
                    void handleApproveCategoryTemplate(
                      !activeCategoryTpl.is_approved
                    )
                  }
                >
                  {activeCategoryTpl.is_approved
                    ? "Revoke Template Approval"
                    : "Approve Category Template"}
                </button>
              </div>
            )}
            {showTplEditor && (
              <div className="notice-tpl-editor">
                <input
                  type="text"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder={`Template name for ${category}`}
                />
                <textarea
                  rows={3}
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  placeholder="Provide approved Sec 79(3)(b) template text with {{complaint.id}}, {{target.url}}, {{fraud.category}}, {{fraud.legal_provisions}}, {{evidence.sha256}}..."
                />
                <button
                  type="button"
                  className="btn-copy-mini"
                  onClick={() => void handleSaveCategoryTemplate()}
                >
                  Save Template (Needs Supervisor Approval)
                </button>
              </div>
            )}
            <div className="notice-opt-grid">
              <input
                type="text"
                value={noticeOpts.legal_provisions ?? ""}
                onChange={(e) =>
                  setNoticeOpts((p) => ({ ...p, legal_provisions: e.target.value }))
                }
                placeholder="Legal provisions (e.g. IT Act s.66D) — optional"
              />
              <input
                type="text"
                value={noticeOpts.intermediary_name ?? ""}
                onChange={(e) =>
                  setNoticeOpts((p) => ({ ...p, intermediary_name: e.target.value }))
                }
                placeholder="Intermediary / Registrar name"
              />
              <input
                type="text"
                value={noticeOpts.intermediary_email ?? ""}
                onChange={(e) =>
                  setNoticeOpts((p) => ({ ...p, intermediary_email: e.target.value }))
                }
                placeholder="Intermediary Nodal email"
              />
              <input
                type="text"
                value={noticeOpts.compliance_window_hours ?? ""}
                onChange={(e) =>
                  setNoticeOpts((p) => ({
                    ...p,
                    compliance_window_hours: e.target.value,
                  }))
                }
                placeholder="Compliance window hrs (e.g. 36)"
              />
            </div>
            {!activeOfficer?.is_issuing_authority && (
              <div className="evidence-err-note">
                H5 Gate: Active officer is {activeOfficer?.rank ?? "Investigator"}. Switch to DIG/Supervisor to generate Draft Sec 79(3)(b) Notice.
              </div>
            )}
          </div>

          {caseItem.verification.verified_by && (
            <div className="audit-meta-line">
              Last verified by <strong>{caseItem.verification.verified_by}</strong>{" "}
              at {caseItem.verification.verified_at}
            </div>
          )}

          {auditEntries.length > 0 && (
            <div className="audit-history-mini">
              <strong>Audit Log (Who / What / When):</strong>
              <ul>
                {auditEntries.slice(0, 5).map((entry) => (
                  <li key={entry.id} className="mono">
                    [{entry.created_at}] {entry.action}:{" "}
                    {entry.payload.slice(0, 110)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="legal-btn-row">
          <button
            type="button"
            className="btn-hitl-save"
            disabled={saving || status === "Pending" ||
              (status === "Confirmed" && /^(benign|undetermined)/i.test(category)) ||
              (status === "Confirmed" && !evidenceViewed) ||
              (category !== caseItem.website_risk.fraud_type && !remarks.trim())}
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
        {lastNotice && (
          <div className="notice-draft-summary mono">
            <div>
              <strong>Status:</strong> {lastNotice.status} (WATERMARKED DRAFT — NEVER AUTO-SENT)
            </div>
            <div>
              <strong>DOCX SHA256:</strong> {lastNotice.docx_sha256.slice(0, 18)}…
            </div>
            <div>
              <strong>PDF SHA256:</strong> {lastNotice.pdf_sha256.slice(0, 18)}…
            </div>
            {lastNotice.missing_fields.length > 0 && (
              <div>
                <strong>Marked [MISSING]:</strong>{" "}
                {lastNotice.missing_fields.join(", ")}
              </div>
            )}
          </div>
        )}
      </section>
    </aside>
  );
}
