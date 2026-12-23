import type { Match } from "../services/relationships";
import { useEffect, useRef, useState } from "react";
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  CreditCard,
  Eye,
  FileText,
  Flag,
  Image as ImageIcon,
  Link2,
  RefreshCw,
  Scale,
  Search,
  Settings2,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  CaseRecord,
  ConfirmedFlagDecision,
  RecommendedAction,
  VerificationStatus,
} from "../types/kavalan";
import {
  approveNoticeTemplate,
  formatHitlError,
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
import { captureLabel, hasCapture, riskLabel } from "../services/evidence";
import InvestigationTools from "./InvestigationTools";
import { IntelligenceMatches } from "./IntelligenceMatches";
import { getGradCamPreviewUrl } from "../mocks/mockCases";
import { CorrelationGraph } from "./CorrelationGraph";

interface BoardPinboardProps {
  visible: boolean;
  demo: boolean;
  offline: boolean;
  onRefresh: () => Promise<void>;
  matches: Match[];
  onSelectCase: (c: CaseRecord) => void;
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
  Icon: typeof Check;
}> = [
  { value: "Confirmed", label: "Confirm", Icon: Check },
  { value: "Rejected", label: "Reject", Icon: X },
  { value: "Benign", label: "Benign", Icon: Eye },
  { value: "Further Examination", label: "Examine", Icon: Search },
];

function getSeverityFromWeight(weight: number): "Critical" | "High" | "Medium" {
  if (weight >= 24) return "Critical";
  if (weight >= 18) return "High";
  return "Medium";
}

export function BoardPinboard({
  visible, demo, matches, onSelectCase,
  caseItem,
  activeOfficer,
  weightsConfig,
  classificationTypes,
  onVerifyCase,
  offline, onRefresh, onUpdateWeights,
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
  const [evidenceTab, setEvidenceTab] = useState<"gradcam" | "capture" | "metadata">(
    "capture"
  );
  const [captureDataUrl, setCaptureDataUrl] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [hashCopied, setHashCopied] = useState(false);
  const [evidenceViewed, setEvidenceViewed] = useState(false);
  const [loadedCapture,setLoadedCapture] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [saving, setSaving] = useState(false);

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
    setEvidenceViewed(false);
    setLoadedCapture(false);
    setEvidenceTab("capture");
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

  const gradCamUrl = demo ? getGradCamPreviewUrl(caseItem) : null;
  const realCaptureSrc =
    captureDataUrl ??
    (caseItem.capture.screenshot_path?.startsWith("data:")
      ? caseItem.capture.screenshot_path
      : null);
  const activeThumbUrl =
    evidenceTab === "gradcam" ? gradCamUrl : realCaptureSrc;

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
      setWeightSavedMsg("Saved for future assessments.");
    } catch (err) {
      setWeightError(
        err instanceof Error ? err.message : "Failed to save scoring config."
      );
    }
  };

  const handleSaveVerification = async () => {
    setStatusMessage(null);
    setStatusIsError(false);

    if (status === "Confirmed" && !(evidenceViewed && loadedCapture)) {
      setStatusIsError(true);
      setStatusMessage(
        "H2 Gate: Please check 'Evidence & SHA-256 verified by officer' (and ensure capture is loaded) before saving Confirmed."
      );
      return;
    }
    if (status === "Confirmed" && /^(benign|undetermined)/i.test(category)) {
      setStatusIsError(true);
      setStatusMessage(
        "Select a fraud category (not Benign/Undetermined) to Confirm, or choose Reject / Benign instead."
      );
      return;
    }
    if (category !== caseItem.website_risk.fraud_type && !remarks.trim()) {
      setStatusIsError(true);
      setStatusMessage(
        "H4 Gate: Officer remarks / override rationale are required when overriding the AI category."
      );
      return;
    }

    setSaving(true);
    try {
      const supporting = supportingInput
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);
      await onVerifyCase(caseItem.id, status, category, remarks, action, {
        websiteType,
        captureId: caseItem.id,
        screenshotViewed: evidenceViewed && loadedCapture,
        screenshotSha256Echo: caseItem.capture.screenshot_sha256,
        supportingEvidence: supporting,
        confirmedRedFlags: flagDecisions,
      });
      setStatusMessage(`Officer Verified — decision saved (${status}).`);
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

  const isConfirmed = caseItem.verification.status === "Confirmed" && status === "Confirmed" &&
    category === caseItem.verification.verified_category && remarks === caseItem.verification.reviewer_remarks &&
    action === caseItem.verification.action_recommended && !saving && hasCapture(caseItem) && !!captureDataUrl;
  const combinedFlags = [
    ...caseItem.payment_intel.payment_red_flags.map((pf) => ({
      key: `pf-${pf.code}-${pf.label}`,
      category: "Payment",
      label: pf.label,
      reason: pf.reason,
      weight: pf.weight,
      severity: getSeverityFromWeight(pf.weight),
    })),
    ...caseItem.website_risk.website_red_flags.map((wf) => ({
      key: `wf-${wf.category}-${wf.label}`,
      category: wf.category,
      label: wf.label,
      reason: wf.reason,
      weight: wf.weight,
      severity: getSeverityFromWeight(wf.weight),
    })),
  ];

  const greenFlags: Array<{
    key: string;
    category: string;
    label: string;
    reason: string;
  }> = [];

  const formatReadableDate = (iso: string | null | undefined): string | null => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);
  };

  if (
    caseItem.domain_intel.domain_age_days !== null &&
    caseItem.domain_intel.domain_age_days >= 365
  ) {
    const age = caseItem.domain_intel.domain_age_days;
    const years = Math.floor(age / 365);
    const createdLabel = formatReadableDate(caseItem.domain_intel.created_at);
    const registrar = caseItem.domain_intel.registrar;
    greenFlags.push({
      key: "gf-domain-age",
      category: "Domain",
      label: createdLabel
        ? `Established Domain · Created ${createdLabel}`
        : `Established Domain (${age}d old)`,
      reason: createdLabel
        ? `Registered on ${createdLabel} (~${years} yr${years === 1 ? "" : "s"} / ${age} days old)${registrar ? ` via ${registrar}` : ""}, reducing throwaway-phishing likelihood.`
        : `Domain has been registered for ${age} days${registrar ? ` via ${registrar}` : ""}, reducing throwaway-phishing likelihood.`,
    });
  }

  if (
    caseItem.final_url.toLowerCase().startsWith("https://") &&
    Boolean(caseItem.domain_intel.ssl_issuer)
  ) {
    const validToLabel = formatReadableDate(caseItem.domain_intel.ssl_valid_to);
    greenFlags.push({
      key: "gf-tls",
      category: "TLS",
      label: `Valid HTTPS / TLS (${caseItem.domain_intel.ssl_issuer})`,
      reason: `Served over HTTPS with an active certificate issued by ${caseItem.domain_intel.ssl_issuer}${validToLabel ? ` (valid until ${validToLabel})` : ""}.`,
    });
  }

  if ((caseItem.blacklist_intel?.status ?? caseItem.blacklist_status) === "Not Found") {
    greenFlags.push({
      key: "gf-blacklist",
      category: "Blacklist",
      label: "Not on Local Blacklists",
      reason:
        "Domain and indicators did not match any known local cybercrime or phishing blacklist.",
    });
  }

  if (
    hasCapture(caseItem) &&
    !caseItem.payment_intel.suspicious_indicator &&
    !caseItem.payment_intel.anonymous_indicator &&
    caseItem.payment_intel.upi_ids.length === 0 &&
    caseItem.payment_intel.payment_red_flags.length === 0
  ) {
    greenFlags.push({
      key: "gf-payment",
      category: "Payment",
      label: "No Suspicious Payment Collection",
      reason:
        "Passive capture detected no unverified UPI VPAs, crypto/gift-card demands, or suspicious payment forms.",
    });
  }

  if (
    caseItem.domain_intel.resolved_ips.length > 0 &&
    caseItem.related_domains.length === 0
  ) {
    greenFlags.push({
      key: "gf-infra",
      category: "Infrastructure",
      label: "No Correlated Fraud Clusters",
      reason: `Resolved IP (${caseItem.domain_intel.resolved_ips[0]}) is not linked to any known fraud infrastructure cluster in Kavalan.`,
    });
  }

  if (
    hasCapture(caseItem) &&
    caseItem.website_risk.risk_level === "Low" &&
    caseItem.website_risk.red_flag_percentage < 25
  ) {
    greenFlags.push({
      key: "gf-risk",
      category: "Risk",
      label: `Low Automated Risk (${caseItem.website_risk.red_flag_percentage}%)`,
      reason:
        "Combined ML URL classifier and passive page checks scored below the suspicious threshold (advisory — requires officer verification).",
    });
  }

  const vaultRows =
    evidenceFiles.length > 0
      ? evidenceFiles
      : (caseItem.capture.file_hashes ?? []).map((f, idx) => ({
          id: String(idx),
          file_kind: f.file_kind,
          file_path: f.file_path,
          sha256: f.sha256,
          size_bytes: f.size_bytes,
        }));

  const weightedScore =
    caseItem.website_risk.weighted_score ??
    caseItem.website_risk.website_red_flags.reduce((s, f) => s + f.weight, 0);
  const maxWeight = caseItem.website_risk.max_applicable_weight ?? 100;
  const flagCount =
    caseItem.website_risk.flag_count ?? combinedFlags.length;

  const items = [
    { id: "capture", group: "Evidence", title: "Site capture", Icon: ImageIcon, info: captureLabel(caseItem) + (caseItem.capture.http_status ? ` · HTTP ${caseItem.capture.http_status}` : "") },
    { id: "network", group: "Evidence", title: "Infrastructure", Icon: Link2, info: `${caseItem.related_domains.length} linked domains` },
    { id: "payment", group: "Evidence", title: "Payment intel", Icon: CreditCard, info: `${caseItem.payment_intel.upi_ids.length} UPI IDs` },
    { id: "history", group: "Evidence", title: "Blacklist history", Icon: Ban, info: caseItem.blacklist_intel?.status ?? caseItem.blacklist_status },
    { id: "risk", group: "Analysis", title: "Risk assessment", Icon: ShieldCheck, info: hasCapture(caseItem) ? `${riskLabel(caseItem)} · ${caseItem.website_risk.red_flag_percentage}%` : "Partial analysis" },
    { id: "flags", group: "Analysis", title: "Flags", Icon: Flag, info: `${combinedFlags.length} red · ${greenFlags.length} green` },
    { id: "classification", group: "Analysis", title: "Classification", Icon: Cpu, info: caseItem.website_risk.fraud_type || "Undetermined" },
    { id: "legal", group: "Actions", title: "Verification & notice", Icon: Scale, info: caseItem.verification.status !== "Pending" ? `Officer Verified · ${caseItem.verification.status}` : "Pending" },
    { id: "config", group: "Actions", title: "Scoring settings", Icon: Settings2, info: activeOfficer?.is_authorised_config ? "Authorised" : "Read-only" },
  ] as const;
  type ItemId = typeof items[number]["id"];
  const [filter, setFilter] = useState("All");
  const [selected, select] = useState<ItemId>("capture");
  const detail = useRef<HTMLDivElement>(null);
  const filters = useRef<HTMLDivElement>(null);
  const current = items.find(item => item.id === selected)!;
  const shown = items.filter(item => filter === "All" || item.group === filter);

  useEffect(() => {
    if (visible) filters.current?.querySelector("button")?.focus({preventScroll: true});
  }, [visible, caseItem.id]);

  useEffect(() => {
    if (detail.current) detail.current.scrollTop = 0;
  }, [selected]);

  function openItem(id: ItemId) {
    if (!shown.some(item => item.id === id)) setFilter("All");
    select(id);
    detail.current?.focus({preventScroll: true});
    detail.current?.scrollIntoView({block: "nearest"});
  }

  return (
    <div className="evws2-shell locker">
      <div className="locker-index">
        <div className="locker-heading">
          <h3>Evidence locker</h3>
          <span className="mono" aria-live="polite">{shown.length} of {items.length} items</span>
        </div>
        <div className="locker-filters" role="group" aria-label="Filter case items" ref={filters}>
          {["All", "Evidence", "Analysis", "Actions"].map(group => (
            <button key={group} type="button" aria-pressed={group === filter} onClick={() => {
              setFilter(group);
              if (group !== "All" && current.group !== group) select(items.find(item => item.group === group)!.id);
            }}>{group}</button>
          ))}
        </div>
        <div className="locker-grid" data-filtered={filter !== "All"} role="group" aria-label="Case items">
          {shown.map(({ id, title, Icon, info, group }) => (
            <button key={id} type="button" className="locker-note" data-group={group}
              aria-pressed={selected === id} aria-controls="locker-detail" onClick={() => openItem(id)}>
              <span className="locker-index-no mono" aria-hidden="true">{String(items.findIndex(item => item.id === id) + 1).padStart(2, "0")}</span>
              {selected === id && <Check className="locker-check" aria-hidden="true" size={16}/>}
              {id === "capture" && realCaptureSrc && hasCapture(caseItem)
                ? <img alt="" className="locker-thumb" src={realCaptureSrc} />
                : <Icon className="locker-symbol" aria-hidden="true" size={32} strokeWidth={1.65} />}
              <strong>{title}</strong>
              <span className="locker-info">{info || "Unavailable"}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="locker-inspector">
        <div className="locker-detail-top">
          <span aria-live="polite">{current.group} / {current.title}</span>
          <button type="button" onClick={() => filters.current?.querySelector<HTMLButtonElement>("button[aria-pressed=true]")?.focus()}>Back to items</button>
        </div>
        <div className="locker-scroll" id="locker-detail" role="region" tabIndex={-1} ref={detail} aria-label={current.title}>
        <section hidden={selected !== "classification"} className="evws-card evws2-card">
          <div className="evws-card-head">
            <div className="evws-head-title">
              <Cpu size={16} color="#c5a059" />
              <h4>AI Classification Recommendation</h4>
            </div>
            <span className="evws-pill-amber">System assessment — not verified</span>
          </div>

          <div className="evws-ai-body">
            <div className="evws-ai-lines">
              <div>
                <strong>Type:</strong>{" "}
                {caseItem.website_risk.website_type || "Undetermined"} /{" "}
                {caseItem.website_risk.fraud_type || "Undetermined"}
              </div>
              <div>
                <strong>Confidence:</strong>{" "}
                {caseItem.website_risk.ai_confidence}% (Source:{" "}
                {caseItem.website_risk.classification_source ?? "RULE"})
              </div>
            </div>
            <button
              type="button"
              className="evws-btn-dark"
              onClick={() => void onClassifyCase(caseItem.id)}
            >
              <RefreshCw size={12} />
              <span>Run AI Analysis</span>
            </button>
          </div>
          {caseItem.website_risk.ai_reasons?.length ? (
            <ul className="evws-ai-reasons">
              {caseItem.website_risk.ai_reasons.slice(0, 3).map((r, idx) => (
                <li key={`ai-r-${idx}`}>{r}</li>
              ))}
            </ul>
          ) : null}
        </section>
        <section hidden={selected !== "risk"} className="evws-card evws2-card">
          <div className="evws-card-head">
            <div className="evws-head-title">
              <Flag size={16} color="#a84a3b" />
              <h4>Red Flags &amp; Risk Assessment</h4>
            </div>
            <span
              className={`evws-risk-pill risk-${caseItem.website_risk.risk_level.toLowerCase()}`}
            >
              {caseItem.website_risk.risk_level} —{" "}
              {caseItem.website_risk.red_flag_percentage}%
            </span>
          </div>

          <div className="evws2-kpi-grid">
            <div className="evws2-kpi tint-red">
              <span className="evws-kpi-k">Payment Risk</span>
              <strong className="evws2-kpi-v">
                {caseItem.payment_intel.payment_risk_score}%
              </strong>
            </div>
            <div className="evws2-kpi tint-red">
              <span className="evws-kpi-k">Red-Flag</span>
              <strong className="evws2-kpi-v evws-text-red">
                {caseItem.website_risk.red_flag_percentage}%
              </strong>
            </div>
            <div className="evws2-kpi">
              <span className="evws-kpi-k">Flag Count</span>
              <strong className="evws2-kpi-v">{flagCount}</strong>
            </div>
            <div className="evws2-kpi">
              <span className="evws-kpi-k">Weighted Score</span>
              <strong className="evws2-kpi-v">
                {weightedScore} / {maxWeight}
              </strong>
            </div>
          </div>
        </section>
          <section hidden={selected !== "capture"} className="evws-card evws2-card">
            <div className="evws-card-head">
              <div className="evws-head-title">
                <ImageIcon size={16} color="#c5a059" />
                <h4>Site capture &amp; integrity</h4>
              </div>
              <span className="evws-pill-amber">
                System assessment — not verified
              </span>
            </div>

            <div className="evws2-evidence-split">
              <div className="evws2-ev-media">
                {evidenceTab !== "metadata" && (
                <div className="evws-preview-frame" tabIndex={0} role="region" aria-label="Screenshot preview">
                  {visible && selected === "capture" && activeThumbUrl ? <img
                    src={activeThumbUrl}
                    alt={`Evidence preview for ${caseItem.domain}`}
                    className="evws-preview-img"
                    key={evidenceTab + activeThumbUrl}
                    onLoad={() => {if (evidenceTab === "capture" && realCaptureSrc && hasCapture(caseItem)) setLoadedCapture(true);}}
                    onError={() => {setLoadedCapture(false);setEvidenceViewed(false);}}
                  /> : <p>Capture unavailable · partial analysis</p>}
                </div>
                )}
                <div className="evws-tabs" role="group" aria-label="Evidence view tabs">
                  {demo && (<button
                    type="button"
                    aria-pressed={evidenceTab === "gradcam"}
                    className={`evws-tab ${evidenceTab === "gradcam" ? "active" : ""}`}
                    onClick={() => setEvidenceTab("gradcam")}
                  >
                    Grad-CAM (demo)
                  </button>)}
                  <button
                    type="button"
                    aria-pressed={evidenceTab === "capture"}
                    className={`evws-tab ${evidenceTab === "capture" ? "active" : ""}`}
                    onClick={() => setEvidenceTab("capture")}
                  >
                    Capture
                  </button>
                  <button
                    type="button"
                    aria-pressed={evidenceTab === "metadata"}
                    className={`evws-tab ${evidenceTab === "metadata" ? "active" : ""}`}
                    onClick={() => setEvidenceTab("metadata")}
                  >
                    Metadata
                  </button>
                </div>
              </div>

              <div className="evws2-ev-meta">
                <ul className="evws-meta-list">
                  <li>
                    <strong>Outcome:</strong> {caseItem.capture.status} (HTTP{" "}
                    {caseItem.capture.http_status ?? "N/A"})
                  </li>
                  <li>
                    <strong>Captured:</strong>{" "}
                    <span className="mono">
                      {caseItem.capture.captured_at || "Not available"}
                    </span>
                  </li>
                  <li>
                    <strong>Intel Source:</strong>{" "}
                    {caseItem.capture.intelligence_source ||
                      "Playwright Passive Collector (sidecar/capture.py); Local DNS Resolver; WHOIS/RDAP; TLS Probe; Local Threat Feeds"}
                  </li>
                  <li>
                    <strong>Page Title:</strong>{" "}
                    {caseItem.capture.page_title || "Not available"}
                  </li>
                  <li>
                    <strong>Redirects:</strong>{" "}
                    <span className="mono">
                      {caseItem.capture.redirect_chain?.length
                        ? caseItem.capture.redirect_chain.join(" → ")
                        : `${caseItem.raw_url} → ${caseItem.final_url}`}
                    </span>
                  </li>
                  {caseItem.capture.html_metadata && (
                    <li>
                      <strong>HTML Metadata:</strong>{" "}
                      <span className="mono">
                        {[
                          caseItem.capture.html_metadata.lang &&
                            `lang=${caseItem.capture.html_metadata.lang}`,
                          caseItem.capture.html_metadata.generator &&
                            `generator=${caseItem.capture.html_metadata.generator}`,
                          caseItem.capture.html_metadata.canonical_url &&
                            `canonical=${caseItem.capture.html_metadata.canonical_url}`,
                          caseItem.capture.html_metadata.meta_description &&
                            `desc="${caseItem.capture.html_metadata.meta_description.slice(0, 90)}"`,
                          (caseItem.capture.html_metadata.external_script_domains?.length ??
                            0) > 0 &&
                            `3p-scripts=${caseItem.capture.html_metadata.external_script_domains!.join(", ")}`,
                          (caseItem.capture.html_metadata.form_actions?.length ?? 0) > 0 &&
                            `form-actions=${caseItem.capture.html_metadata.form_actions!.join(", ")}`,
                        ]
                          .filter(Boolean)
                          .join(" | ") || "Standard / none extracted"}
                      </span>
                    </li>
                  )}
                  {caseItem.capture.qr_image_sha256 && (
                    <li>
                      <strong>QR Image SHA256:</strong>
                      <div className="evws-hash-wrap mono">
                        {caseItem.capture.qr_image_sha256}
                      </div>
                    </li>
                  )}
                  {caseItem.capture.error_detail && (
                    <li className="evws-err-text">
                      <strong>Detail:</strong> {caseItem.capture.error_detail}
                    </li>
                  )}
                  {qrDataUrl && (
                    <li className="evws-qr-inline">
                      <img
                        src={qrDataUrl}
                        alt="Extracted QR evidence"
                        className="evws-qr-thumb"
                      />
                      <span>Extracted QR Evidence</span>
                    </li>
                  )}
                </ul>
              </div>
            </div>

            <div className="evws-vault-section">
              <div className="evws-vault-footer" style={{ borderTop: "none", paddingTop: 0 }}>
                <span className="mono evws-vault-sha">
                  <strong>Evidence Vault ({vaultRows.length}):</strong>{" "}
                  SHA-256: {caseItem.capture.screenshot_sha256 || "Unavailable"}
                </span>
                <div className="evws-vault-btns">
                  <button
                    type="button"
                    className="evws-mini-btn"
                    onClick={async () => {
                      try {
                        const res = await verifyEvidenceIntegrity(caseItem.id);
                        setIntegrityResult(res);
                        setAuditEntries(await listAuditEntries(caseItem.id, 15));
                      } catch (err) {
                        setStatusIsError(true);
                        setStatusMessage(
                          err instanceof Error
                            ? err.message
                            : "Hash verification failed"
                        );
                      }
                    }}
                  >
                    <ShieldCheck size={12} />
                    <span>Verify Hashes</span>
                  </button>
                  <button
                    type="button"
                    className="evws-mini-btn"
                    disabled={!caseItem.capture.screenshot_sha256}
                    onClick={handleCopyHash}
                  >
                    <Copy size={12} />
                    <span>{hashCopied ? "Copied" : "Copy"}</span>
                  </button>
                </div>
              </div>

              {vaultRows.length > 0 && (
                <ul className="evws2-vault-inline">
                  {vaultRows.map((ef) => (
                    <li key={ef.id} className="mono">
                      <FileText size={11} />
                      <span className="evws-vault-kind">[{ef.file_kind}]</span>
                      <span>{ef.sha256.slice(0, 14)}…</span>
                      <span className="evws-vault-size">
                        ({Math.max(1, Math.round(ef.size_bytes / 1024))} KB)
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {integrityResult && (
                <div
                  className={`evws-toast ${integrityResult.all_valid ? "ok" : "err"}`}
                >
                  {integrityResult.all_valid
                    ? `All ${integrityResult.checked_count} evidence file hashes verified OK.`
                    : `Integrity alert: ${integrityResult.mismatch_count} mismatch, ${integrityResult.missing_count} missing.`}
                </div>
              )}
            </div>
          </section>
          <section hidden={selected !== "network"} className="evws-card evws2-card">
            <div className="evws-card-head">
              <div className="evws-head-title">
                <Link2 size={16} color="#c5a059" />
                <h4>Infrastructure Correlation</h4>
              </div>
              <span className="evws-pill-muted">
                {caseItem.related_domains.length} connected links
              </span>
            </div>

            <IntelligenceMatches selected={caseItem} matches={matches} onSelect={onSelectCase}/>
            <InvestigationTools item={caseItem} offline={offline} onRefresh={onRefresh}/>
            <div className="evws-corr-graph">
              <CorrelationGraph
                rootDomain={caseItem.domain}
                relatedDomains={caseItem.related_domains}
              />
            </div>

            {caseItem.related_domains.length > 0 && (
              <ul className="evws-corr-list">
                {caseItem.related_domains.map((rel, idx) => (
                  <li key={`${rel.domain}-${idx}`}>
                    <span className="evws-corr-name">
                      <Link2 size={12} />
                      <span className="mono">{rel.domain}</span>{" "}
                      <span className="evws-muted">({rel.relation_type})</span>
                    </span>
                    <span
                      className={`evws-strength-pill str-${(
                        rel.strength ?? "Medium"
                      ).toLowerCase()}`}
                    >
                      {rel.strength ?? "Medium"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
            <section hidden={selected !== "history"} className="evws-card evws2-card">
              <div className="evws-card-head compact">
                <div className="evws-head-title">
                  <Ban size={14} color="#a84a3b" />
                  <h4>Blacklist &amp; Prior History</h4>
                </div>
                <button
                  type="button"
                  className="evws-mini-btn"
                  onClick={() => void onRecheckBlacklist(caseItem.id)}
                >
                  <RefreshCw size={10} />
                </button>
              </div>
              <ul className="evws-compact-list">
                <li>
                  • Status:{" "}
                  <strong>
                    {caseItem.blacklist_intel?.status ?? caseItem.blacklist_status}
                  </strong>{" "}
                  {caseItem.blacklist_source
                    ? `(${caseItem.blacklist_source})`
                    : ""}
                </li>
                <li>
                  • Complaints:{" "}
                  {caseItem.blacklist_intel?.previous_complaints.length ?? 0}
                </li>
                <li>
                  • Blocks:{" "}
                  {caseItem.blacklist_intel?.previous_actions.length ?? 0}
                </li>
              </ul>
            </section>
            <section hidden={selected !== "payment"} className="evws-card evws2-card">
              <div className="evws-card-head compact">
                <div className="evws-head-title">
                  <CreditCard size={14} color="#c5a059" />
                  <h4>Payment Intelligence</h4>
                </div>
              </div>
              <ul className="evws-compact-list">
                <li>
                  • UPI IDs:{" "}
                  <span className="mono">
                    {caseItem.payment_intel.upi_ids.length
                      ? caseItem.payment_intel.upi_ids.join(", ")
                      : "None"}
                  </span>
                </li>
                <li>
                  • Modes:{" "}
                  {caseItem.payment_intel.modes.length
                    ? caseItem.payment_intel.modes.join(", ")
                    : "Not available"}
                </li>
                <li>
                  • Gateway:{" "}
                  <span className="mono">
                    {caseItem.payment_intel.gateway_domain ??
                      caseItem.payment_intel.gateway ??
                      "Not available"}
                  </span>
                </li>
              </ul>
            </section>
          <section hidden={selected !== "flags"} className="evws-card evws2-card">
            <div className="evws-card-head">
              <div className="evws-head-title">
                <Flag size={15} color="#c5a059" />
                <h4>Flags (Red &amp; Green)</h4>
              </div>
              <span className="evws-pill-muted">
                {combinedFlags.length} red · {greenFlags.length} green
              </span>
            </div>

            <div className="evws-flag-section-title is-red">
              Red Flags ({combinedFlags.length})
            </div>
            {!combinedFlags.length ? (
              <p className="evws-muted">No red flags recorded.</p>
            ) : (
              <ul className="evws-flag-list">
                {combinedFlags.map((f) => (
                  <li key={f.key} className="evws-flag-row">
                    <span className={`evws-flag-badge sev-${f.severity.toLowerCase()}`}>
                      <Flag size={11} />
                      {f.category} - {f.severity}
                    </span>
                    <div className="evws-flag-main">
                      <span className="evws-flag-desc">{f.label}</span>
                      {f.reason && <span className="evws-flag-reason">{f.reason}</span>}
                    </div>
                    <span className={`evws-flag-weight sev-${f.severity.toLowerCase()}`}>
                      +{f.weight}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="evws-flag-section-title is-green">
              Green Flags — Positive Trust Signals ({greenFlags.length})
            </div>
            {!greenFlags.length ? (
              <p className="evws-muted">
                No positive trust signals verified yet (partial/unverified evidence).
              </p>
            ) : (
              <ul className="evws-flag-list">
                {greenFlags.map((f) => (
                  <li key={f.key} className="evws-flag-row">
                    <span className="evws-flag-badge sev-green">
                      <CheckCircle2 size={11} />
                      {f.category} - Green
                    </span>
                    <div className="evws-flag-main">
                      <span className="evws-flag-desc">{f.label}</span>
                      <span className="evws-flag-reason">{f.reason}</span>
                    </div>
                    <span className="evws-flag-weight sev-green">Safe</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section hidden={selected !== "legal"} className="evws-card evws2-card evws-card-grow">
            <div className="evws-card-head">
              <div className="evws-head-title">
                <Scale size={16} color="#c5a059" />
                <h4>Legal Action: Sec 79(3)(b) Notice</h4>
              </div>
              <span className="evws-pill-amber">{action}</span>
            </div>

            <label className="evws-check-row">
              <input
                type="checkbox"
                disabled={!loadedCapture}
                checked={evidenceViewed}
                onChange={(e) => setEvidenceViewed(e.target.checked)}
              />
              <span>Evidence &amp; SHA-256 verified by officer</span>
            </label>

            <div className="evws-stamp-grid">
              {VERIFICATION_STAMPS.map(({ value, label, Icon }) => (
                <button
                  key={value}
                  type="button"
                  className={`evws-stamp ${
                    status === value ? "active" : ""
                  } stamp-${value.toLowerCase().replace(/\s+/g, "-")}`}
                  aria-pressed={status === value}
                  onClick={() => setStatus(value)}
                >
                  <Icon size={13} />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="evws-orig-ai">
              <strong>Preserved Original AI Result</strong>
              <div>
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
            </div>

            <div className="evws-select-row">
              <label>
                <span>Website</span>
                <select
                  value={websiteType}
                  onChange={(e) => setWebsiteType(e.target.value)}
                  aria-label="Verified Website Type"
                >
                  {Array.from(
                    new Set(
                      [
                        ...classificationTypes
                          .filter((t) => t.enabled)
                          .map((t) => t.label),
                        websiteType,
                      ].filter(Boolean)
                    )
                  ).map((wt) => (
                    <option key={`wt-${wt}`} value={wt}>
                      {wt}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Fraud</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  aria-label="Verified Fraud Category"
                >
                  {Array.from(
                    new Set(
                      [
                        ...classificationTypes
                          .filter((t) => t.enabled)
                          .map((t) => t.label),
                        category,
                      ].filter(Boolean)
                    )
                  ).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Action</span>
                <select
                  value={action}
                  onChange={(e) =>
                    setAction(e.target.value as RecommendedAction)
                  }
                  aria-label="Recommended Action"
                >
                  {(
                    [
                      "Monitor",
                      "Verify",
                      "Block",
                      "Notice",
                      "Other",
                    ] as RecommendedAction[]
                  ).map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {flagDecisions.length > 0 && (
              <div className="evws-flag-confirm">
                <div className="evws-subhead-sm">Confirm Individual Red Flags</div>
                <div className="evws-fc-list">
                  {flagDecisions.map((fd, idx) => {
                    const sev = combinedFlags[idx]?.severity ?? "Medium";
                    return (
                      <div
                        key={`${fd.category}-${fd.flag_label}-${idx}`}
                        className="evws-fc-row"
                      >
                        <span
                          className={`evws-fc-sev sev-${sev.toLowerCase()}`}
                        >
                          {sev}
                        </span>
                        <span className="evws-fc-label">{fd.flag_label}</span>
                        <div className="evws-fc-btns">
                          {(["Confirmed", "Rejected"] as const).map((dec) => (
                            <button
                              key={dec}
                              type="button"
                              className={`evws-fc-btn ${
                                fd.decision === dec
                                  ? `active-${dec.toLowerCase()}`
                                  : ""
                              }`}
                              onClick={() => handleFlagDecision(idx, dec)}
                            >
                              {dec === "Confirmed" ? "Yes" : "No"}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <input
              type="text"
              className="evws-input"
              value={supportingInput}
              onChange={(e) => setSupportingInput(e.target.value)}
              placeholder="Supporting evidence refs (e.g. page.png SHA256; WHOIS)"
              aria-label="Supporting evidence"
            />

            <textarea
              className="evws-textarea"
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              aria-label="Officer remarks or override rationale"
              placeholder="Officer remarks / override rationale..."
            />

            <div className="evws-draft-section">
              <div className="evws-draft-head">
                <strong>Sec 79(3)(b) Draft Inputs</strong>
                <button
                  type="button"
                  className="evws-mini-btn"
                  onClick={() => setShowTplEditor((v) => !v)}
                >
                  {showTplEditor ? "Hide Template" : "Category Template"}
                </button>
              </div>

              {showTplEditor && (
                <div className="evws-tpl-editor">
                  <input
                    type="text"
                    className="evws-input"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder={`Template name for ${category}`}
                  />
                  <textarea
                    className="evws-textarea"
                    rows={2}
                    value={tplBody}
                    onChange={(e) => setTplBody(e.target.value)}
                    placeholder="Approved Sec 79(3)(b) template text..."
                  />
                  <button
                    type="button"
                    className="evws-mini-btn"
                    onClick={() => void handleSaveCategoryTemplate()}
                  >
                    Save Template
                  </button>
                  {activeCategoryTpl && activeOfficer?.is_authorised_config && (
                    <button
                      type="button"
                      className="evws-mini-btn"
                      onClick={() =>
                        void handleApproveCategoryTemplate(
                          !activeCategoryTpl.is_approved
                        )
                      }
                    >
                      {activeCategoryTpl.is_approved
                        ? "Revoke Approval"
                        : "Approve Template"}
                    </button>
                  )}
                </div>
              )}

              <div className="evws-draft-grid">
                <label>
                  <span>Intermediary / Registrar</span>
                  <input
                    type="text"
                    className="evws-input"
                    value={noticeOpts.intermediary_name ?? ""}
                    onChange={(e) =>
                      setNoticeOpts((p) => ({
                        ...p,
                        intermediary_name: e.target.value,
                      }))
                    }
                    placeholder="Registrar / Intermediary"
                  />
                </label>
                <label>
                  <span>Intermediary Nodal email</span>
                  <input
                    type="text"
                    className="evws-input"
                    value={noticeOpts.intermediary_email ?? ""}
                    onChange={(e) =>
                      setNoticeOpts((p) => ({
                        ...p,
                        intermediary_email: e.target.value,
                      }))
                    }
                    placeholder="nodal@domain.example"
                  />
                </label>
                <label>
                  <span>Legal provisions</span>
                  <input
                    type="text"
                    className="evws-input"
                    value={noticeOpts.legal_provisions ?? ""}
                    onChange={(e) =>
                      setNoticeOpts((p) => ({
                        ...p,
                        legal_provisions: e.target.value,
                      }))
                    }
                    placeholder="IT Act s.66D"
                  />
                </label>
                <label>
                  <span>Compliance window hrs</span>
                  <input
                    type="text"
                    className="evws-input"
                    value={noticeOpts.compliance_window_hours ?? ""}
                    onChange={(e) =>
                      setNoticeOpts((p) => ({
                        ...p,
                        compliance_window_hours: e.target.value,
                      }))
                    }
                    placeholder="36"
                  />
                </label>
              </div>

              {!activeOfficer?.is_issuing_authority && (
                <div className="evws-toast warn">
                  H5 Gate: Active officer is {activeOfficer?.rank ?? "Investigator"}.
                  Switch to DIG/Supervisor to generate Draft Sec 79(3)(b) Notice.
                </div>
              )}
            </div>

            {auditEntries.length > 0 && (
              <div className="evws-audit-mini">
                <strong>Recent Audit ({auditEntries.length})</strong>
                <span className="mono">
                  {auditEntries[0].action} · {auditEntries[0].created_at}
                </span>
              </div>
            )}

            <div className="evws-action-bar">
              <button
                type="button"
                className="evws-btn-save"
                disabled={
                  saving ||
                  status === "Pending" ||
                  (status === "Confirmed" &&
                    /^(benign|undetermined)/i.test(category)) ||
                  (status === "Confirmed" && !evidenceViewed) ||
                  (category !== caseItem.website_risk.fraud_type &&
                    !remarks.trim())
                }
                onClick={handleSaveVerification}
              >
                <CheckCircle2 size={15} />
                <span>{saving ? "Saving..." : "Save Decision"}</span>
              </button>
              <button
                type="button"
                className="evws-btn-export"
                disabled={!isConfirmed}
                title={
                  isConfirmed
                    ? "Draft Section 79(3)(b) DOCX"
                    : "Confirm verification first"
                }
                onClick={() => handleNotice("docx")}
              >
                <FileText size={14} />
                <span>DOCX</span>
              </button>
              <button
                type="button"
                className="evws-btn-export"
                disabled={!isConfirmed}
                title={
                  isConfirmed
                    ? "Draft Section 79(3)(b) PDF"
                    : "Confirm verification first"
                }
                onClick={() => handleNotice("pdf")}
              >
                <FileText size={14} />
                <span>PDF</span>
              </button>
            </div>

            {lastNotice && (
              <div className="evws-toast ok mono">
                DRAFT READY · DOCX {lastNotice.docx_sha256.slice(0, 12)}… · PDF{" "}
                {lastNotice.pdf_sha256.slice(0, 12)}…
              </div>
            )}
          </section>
      <section hidden={selected !== "config"} className="evws-card evws2-card evws2-config-bar">
        <div className="evws2-cfg-head">
          <div className="evws-head-title">
            <Settings2 size={15} color="#c5a059" />
            <h4>
              Config Access:{" "}
              {activeOfficer?.is_authorised_config
                ? `${activeOfficer.role} (Authorised)`
                : `${activeOfficer?.role ?? "Investigator"} (Read-Only)`}
            </h4>
          </div>
          <div className="evws-th-group">
            <span>Threshold:</span>
            <label className="evws-th-pill med">
              Med:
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
            <label className="evws-th-pill high">
              High:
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
            <label className="evws-th-pill crit">
              Crit:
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
              className="evws-btn-dark"
              disabled={!activeOfficer?.is_authorised_config}
              onClick={() => void handleSaveWeights()}
            >
              Save Config
            </button>
          </div>
        </div>

        <div className="evws2-sliders-inline">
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
            <label key={key} className="evws-slider-row">
              <span className="evws-slider-lbl">{label}</span>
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
              <span className="evws-slider-val mono">{weights[key]}</span>
            </label>
          ))}
        </div>
        {weightError && <div className="evws-toast err">{weightError}</div>}
        {weightSavedMsg && <div className="evws-toast ok">{weightSavedMsg}</div>}
      </section>
        </div>
        <div className="locker-footer">
            {statusMessage && (
              <div
                className={`evws-toast ${statusIsError ? "err" : "ok"}`}
                role={statusIsError ? "alert" : "status"}
              >
                {statusMessage}
              </div>
            )}
          <span>
            Officer review{" "}
            <strong className={caseItem.verification.status !== "Pending" ? "is-verified" : undefined}>
              {caseItem.verification.status !== "Pending"
                ? `Officer Verified (${caseItem.verification.status})`
                : "Pending"}
            </strong>
          </span>
          {selected === "legal" ? (
            <button type="button" onClick={() => { setEvidenceTab("capture"); openItem("capture"); }}><Eye size={16}/> Review capture</button>
          ) : (
            <button type="button" onClick={() => openItem("legal")}><Scale size={16}/> Verification &amp; notice</button>
          )}
        </div>
      </div>
    </div>
  );
}
