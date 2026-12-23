import { invoke } from "@tauri-apps/api/core";
import type {
  CaseRecord,
  ConfirmedFlagDecision,
  RecommendedAction,
  RiskLevel,
  VerificationStatus,
} from "../types/kavalan";
import { MOCK_CASES } from "../mocks/mockCases";

let mockStore: CaseRecord[] = structuredClone(MOCK_CASES);

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

export function isMockEnvEnabled(): boolean {
  return import.meta.env.VITE_MOCK_IPC === "1";
}

let usingMockFallback = !isTauriRuntime() || isMockEnvEnabled();

export function isUsingMockBackend(): boolean {
  return usingMockFallback;
}

async function callTauriWithFallback<T>(
  command: string,
  args: Record<string, unknown>,
  fallback: () => T
): Promise<T> {
  if (!isTauriRuntime() || isMockEnvEnabled()) {
    usingMockFallback = true;
    return fallback();
  }
  const result = await invoke<T>(command, args);
  usingMockFallback = false;
  return result;
}

async function callTauriStrict<T>(
  command: string,
  args: Record<string, unknown>,
  mockFallback: () => T
): Promise<T> {
  if (!isTauriRuntime()) {
    usingMockFallback = true;
    return mockFallback();
  }
  usingMockFallback = false;
  return invoke<T>(command, args);
}

export async function listCases(): Promise<CaseRecord[]> {
  return callTauriWithFallback<CaseRecord[]>("list_cases", {}, () =>
    structuredClone(mockStore)
  );
}

export async function getCaseDetail(caseId: string): Promise<CaseRecord> {
  return callTauriWithFallback<CaseRecord>(
    "get_case_detail",
    { case_id: caseId },
    () => {
      const found = mockStore.find((c) => c.id === caseId);
      if (!found) {
        throw new Error(`Case ${caseId} not found`);
      }
      return structuredClone(found);
    }
  );
}

function mockIngestRecord(filePathOrName: string): CaseRecord[] {
  const nextNum = 44160 + mockStore.length;
  const nowIso = new Date().toISOString();
  const fileName = filePathOrName.split(/[/\\]/).pop() || "ncrp_export.csv";
  const newCase: CaseRecord = {
    ...structuredClone(MOCK_CASES[0]),
    id: `case-${Date.now()}-${mockStore.length + 1}`,
    complaint_id: `TN-NCRP-2026-${nextNum}`,
    raw_url: `https://ingested-${nextNum}.test/login`,
    final_url: `https://ingested-${nextNum}.test/login`,
    domain: `ingested-${nextNum}.test`,
    intel_status: "New",
    blacklist_status: "Reported",
    capture: {
      ...structuredClone(MOCK_CASES[0].capture),
      captured_at: nowIso,
      page_title: `Ingested Report — ${fileName}`,
    },
    domain_intel: {
      ...structuredClone(MOCK_CASES[0].domain_intel),
      created_at: nowIso,
    },
    verification: {
      status: "Pending",
      verified_category: null,
      reviewer_remarks: `Ingested from ${fileName} (mock IPC)`,
      action_recommended: "Verify",
    },
  };
  mockStore = [newCase, ...mockStore];
  mockPendingBatch = {
    batch_id: `mock-batch-${Date.now()}`,
    items: [
      {
        case_id: newCase.id,
        complaint_id: newCase.complaint_id,
        url: newCase.raw_url,
        domain: newCase.domain,
        pii_warning: detectMockPiiWarning(newCase.raw_url),
        blocked_reason: isMockPrivateUrl(newCase.raw_url),
      },
    ],
  };
  return structuredClone(mockStore);
}

export interface BatchTargetItem {
  case_id: string;
  complaint_id: string;
  url: string;
  domain: string;
  pii_warning: string | null;
  blocked_reason: string | null;
}

export interface PendingBatchApproval {
  batch_id: string;
  items: BatchTargetItem[];
}

let mockPendingBatch: PendingBatchApproval | null = null;

function isMockPrivateUrl(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return `Unsupported URL scheme '${u.protocol}'; only http and https are allowed`;
    }
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h.endsWith(".localhost") ||
      h.startsWith("127.") ||
      h.startsWith("10.") ||
      h.startsWith("192.168.") ||
      h.startsWith("169.254.") ||
      h === "[::1]"
    ) {
      return `Blocked target '${h}': localhost and private/reserved addresses are not permitted`;
    }
    return null;
  } catch {
    return "Invalid URL";
  }
}

export async function ingestNcrpFile(
  filePath: string,
  allowOnlineOnce?: boolean
): Promise<CaseRecord[]> {
  return callTauriStrict<CaseRecord[]>(
    "ingest_ncrp_file",
    { file_path: filePath, allow_online_once: allowOnlineOnce ?? false },
    () => mockIngestRecord(filePath)
  );
}

export async function ingestNcrpUpload(
  fileName: string,
  fileBytes: number[],
  allowOnlineOnce?: boolean
): Promise<CaseRecord[]> {
  return callTauriWithFallback<CaseRecord[]>(
    "ingest_ncrp_bytes",
    {
      file_name: fileName,
      file_bytes: fileBytes,
      allow_online_once: allowOnlineOnce ?? false,
    },
    () => mockIngestRecord(fileName)
  );
}

export async function analyzeSingleUrl(
  url: string,
  complaintId?: string,
  allowOnlineOnce?: boolean
): Promise<CaseRecord> {
  return callTauriWithFallback<CaseRecord>(
    "analyze_single_url",
    {
      url,
      complaint_id: complaintId ?? null,
      allow_online_once: allowOnlineOnce ?? false,
    },
    () => {
      const normalized = url.includes("://") ? url.trim() : `https://${url.trim()}`;
      let host = normalized;
      try {
        host = new URL(normalized).hostname;
      } catch {
        host = normalized.replace(/^https?:\/\//i, "").split("/")[0];
      }
      const nextNum = 44200 + mockStore.length;
      const created: CaseRecord = {
        ...structuredClone(MOCK_CASES[0]),
        id: `live-case-${nextNum}`,
        complaint_id: complaintId?.trim() || `LIVE-URL-${nextNum}`,
        raw_url: normalized,
        final_url: normalized,
        domain: host,
        intel_status: "New",
        verification: {
          status: "Pending",
          verified_category: null,
          reviewer_remarks: "Live URL scanned (mock IPC)",
          action_recommended: "Verify",
        },
      };
      mockStore = [created, ...mockStore];
      return structuredClone(created);
    }
  );
}

export async function getCaptureScreenshot(
  caseId: string
): Promise<string | null> {
  return callTauriWithFallback<string | null>(
    "get_capture_screenshot",
    { case_id: caseId },
    () => null
  );
}

export async function getPendingBatchUrls(): Promise<PendingBatchApproval | null> {
  return callTauriStrict<PendingBatchApproval | null>(
    "get_pending_batch_urls",
    {},
    () => (mockPendingBatch ? structuredClone(mockPendingBatch) : null)
  );
}

export async function resolveBatchInspection(
  batchId: string,
  allow: boolean
): Promise<CaseRecord[]> {
  return callTauriStrict<CaseRecord[]>(
    "resolve_batch_inspection",
    { batch_id: batchId, allow },
    () => {
      if (!allow) {
        mockPendingBatch = null;
        return structuredClone(mockStore);
      }
      if (!mockPendingBatch || mockPendingBatch.batch_id !== batchId) {
        throw new Error(
          "No pending batch approval (already used, denied, or cleared)."
        );
      }
      const batch = mockPendingBatch;
      mockPendingBatch = null;
      for (const item of batch.items) {
        const idx = mockStore.findIndex((c) => c.id === item.case_id);
        if (idx === -1) continue;
        if (item.blocked_reason) {
          mockStore[idx].capture = {
            ...mockStore[idx].capture,
            status: "Access Denied",
            error_detail: item.blocked_reason,
          };
        } else {
          mockStore[idx].payment_intel = {
            ...mockStore[idx].payment_intel,
            payment_evidence: [
              {
                method: "UPI",
                text: mockStore[idx].payment_intel.upi_ids[0] ?? "upi://pay",
                element_or_image: "visible_text",
                page_url: item.url,
              },
            ],
          };
          mockStore[idx].capture = {
            status: "Success",
            http_status: 200,
            screenshot_path: null,
            screenshot_sha256: "a".repeat(64),
            page_title: `Captured ${item.domain}`,
            visible_text_excerpt: "Mock batch passive capture completed.",
            captured_at: new Date().toISOString(),
            redirect_chain: [item.url],
            error_detail: null,
            page_signals: {
              has_login_form: true,
              has_registration_form: false,
              has_payment_page: true,
              contacts: { emails: [], phones: [], telegram: [], whatsapp: [] },
              suspicious_claims: ["Urgency / countdown pressure claim"],
            },
          };
        }
      }
      return structuredClone(mockStore);
    }
  );
}

export async function readEvidenceScreenshot(
  caseId: string
): Promise<string | null> {
  return callTauriStrict<string | null>(
    "read_evidence_screenshot",
    { case_id: caseId },
    () => null
  );
}

export function formatHitlError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("EvidenceTampered") || raw.includes("H2:") || raw.includes("SHA-256")) {
    return `H2 Evidence Gate Blocked: ${raw}`;
  }
  if (raw.includes("IssuingAuthorityRankInsufficient") || raw.includes("H5:")) {
    return `H5 Issuing Authority Gate Blocked: ${raw} (DIG or above required under Rule 3(1)(d)).`;
  }
  if (raw.includes("VerificationRequired") || raw.includes("H1:")) {
    return `H1 Verification Gate Blocked: ${raw}`;
  }
  return raw;
}

export async function readQrEvidenceImage(
  caseId: string
): Promise<string | null> {
  return callTauriStrict<string | null>(
    "read_qr_evidence_image",
    { case_id: caseId },
    () => null
  );
}

export interface EvidenceFileRow {
  id: string;
  case_id: string;
  file_kind: string;
  file_path: string;
  sha256: string;
  size_bytes: number;
  created_by: string | null;
  created_at: string;
}

export interface EvidenceFileVerification {
  file_kind: string;
  file_path: string;
  expected_sha256: string;
  actual_sha256: string | null;
  status: string;
}

export interface EvidenceIntegrityResult {
  case_id: string;
  all_valid: boolean;
  checked_count: number;
  missing_count: number;
  mismatch_count: number;
  entries: EvidenceFileVerification[];
}

export async function listEvidenceFiles(
  caseId: string
): Promise<EvidenceFileRow[]> {
  return callTauriStrict<EvidenceFileRow[]>(
    "list_evidence_files_cmd",
    { case_id: caseId },
    () => {
      const found = mockStore.find((c) => c.id === caseId);
      if (!found) return [];
      const fromCapture = (found.capture.file_hashes ?? []).map((fh, i) => ({
        id: `mock-ev-${caseId}-${i}`,
        case_id: caseId,
        file_kind: fh.file_kind,
        file_path: fh.file_path,
        sha256: fh.sha256,
        size_bytes: fh.size_bytes,
        created_by: mockActiveOfficerId,
        created_at: found.capture.captured_at,
      }));
      if (fromCapture.length > 0) return fromCapture;
      if (found.capture.screenshot_sha256) {
        return [
          {
            id: `mock-ev-${caseId}-0`,
            case_id: caseId,
            file_kind: "screenshot",
            file_path: found.capture.screenshot_path ?? "page.png",
            sha256: found.capture.screenshot_sha256,
            size_bytes: 0,
            created_by: mockActiveOfficerId,
            created_at: found.capture.captured_at,
          },
        ];
      }
      return [];
    }
  );
}

export async function verifyEvidenceIntegrity(
  caseId: string
): Promise<EvidenceIntegrityResult> {
  return callTauriStrict<EvidenceIntegrityResult>(
    "verify_evidence_integrity_cmd",
    { case_id: caseId },
    () => {
      const found = mockStore.find((c) => c.id === caseId);
      if (!found) {
        throw new Error(`Case ${caseId} not found`);
      }
      const hashes = found.capture.file_hashes?.length
        ? found.capture.file_hashes
        : found.capture.screenshot_sha256
        ? [
            {
              file_kind: "screenshot",
              file_path: found.capture.screenshot_path ?? "page.png",
              sha256: found.capture.screenshot_sha256,
              size_bytes: 0,
            },
          ]
        : [];
      const entries: EvidenceFileVerification[] = hashes.map((h) => ({
        file_kind: h.file_kind,
        file_path: h.file_path,
        expected_sha256: h.sha256,
        actual_sha256: h.sha256,
        status: "VALID",
      }));
      const now = new Date().toISOString();
      mockAuditLog = [
        {
          id: mockAuditLog.length + 1,
          case_id: caseId,
          action: "verify_evidence_integrity",
          row_hash: `mockhash-${Date.now()}`,
          payload: JSON.stringify({
            actor: mockActiveOfficerId,
            all_valid: entries.length > 0,
            checked_count: entries.length,
          }),
          created_at: now,
        },
        ...mockAuditLog,
      ];
      return {
        case_id: caseId,
        all_valid: entries.length > 0,
        checked_count: entries.length,
        missing_count: 0,
        mismatch_count: 0,
        entries,
      };
    }
  );
}

export interface AuthorisedHistoricalSource {
  id: string;
  name: string;
  endpoint_template: string;
  api_key_header: string | null;
  api_key_value: string | null;
  enabled: boolean;
  created_at: string;
}

let mockHistoricalSources: AuthorisedHistoricalSource[] = [];

export async function listHistoricalSources(): Promise<
  AuthorisedHistoricalSource[]
> {
  return callTauriStrict<AuthorisedHistoricalSource[]>(
    "list_historical_sources_cmd",
    {},
    () => structuredClone(mockHistoricalSources)
  );
}

export async function saveHistoricalSource(
  name: string,
  endpointTemplate: string,
  apiKeyHeader: string | null,
  apiKeyValue: string | null,
  enabled: boolean
): Promise<AuthorisedHistoricalSource> {
  return callTauriStrict<AuthorisedHistoricalSource>(
    "save_historical_source_cmd",
    {
      name,
      endpoint_template: endpointTemplate,
      api_key_header: apiKeyHeader,
      api_key_value: apiKeyValue,
      enabled,
    },
    () => {
      if (!endpointTemplate.includes("{domain}")) {
        throw new Error(
          "Endpoint template must include {domain} placeholder."
        );
      }
      const err = isMockPrivateUrl(
        endpointTemplate.replace("{domain}", "example.test")
      );
      if (err) {
        throw new Error(err);
      }
      const src: AuthorisedHistoricalSource = {
        id: `hist-${Date.now()}`,
        name: name.trim(),
        endpoint_template: endpointTemplate.trim(),
        api_key_header: apiKeyHeader,
        api_key_value: apiKeyValue,
        enabled,
        created_at: new Date().toISOString(),
      };
      mockHistoricalSources = [...mockHistoricalSources, src];
      return structuredClone(src);
    }
  );
}

export async function toggleHistoricalSource(
  id: string,
  enabled: boolean
): Promise<void> {
  return callTauriStrict<void>(
    "toggle_historical_source_cmd",
    { id, enabled },
    () => {
      mockHistoricalSources = mockHistoricalSources.map((s) =>
        s.id === id ? { ...s, enabled } : s
      );
    }
  );
}

export async function deleteHistoricalSource(id: string): Promise<void> {
  return callTauriStrict<void>(
    "delete_historical_source_cmd",
    { id },
    () => {
      mockHistoricalSources = mockHistoricalSources.filter((s) => s.id !== id);
    }
  );
}

export interface ConfiguredThreatFeed {
  id: string;
  name: string;
  local_file_path: string;
  reliability: string;
  enabled: boolean;
  entry_count: number;
  last_loaded_at: string | null;
  created_at: string;
}

let mockThreatFeeds: ConfiguredThreatFeed[] = [];

export async function listThreatFeeds(): Promise<ConfiguredThreatFeed[]> {
  return callTauriStrict<ConfiguredThreatFeed[]>(
    "list_threat_feeds_cmd",
    {},
    () => structuredClone(mockThreatFeeds)
  );
}

export async function addAndLoadThreatFeed(
  name: string,
  localFilePath: string,
  reliability: "High" | "Medium" | "Low"
): Promise<ConfiguredThreatFeed> {
  return callTauriStrict<ConfiguredThreatFeed>(
    "add_and_load_threat_feed_cmd",
    { name, local_file_path: localFilePath, reliability },
    () => {
      if (!name.trim() || !localFilePath.trim()) {
        throw new Error("Feed name and local file path are required.");
      }
      if (/^https?:\/\//i.test(localFilePath.trim())) {
        throw new Error(
          "Threat feeds must be local copies on disk, not remote URLs."
        );
      }
      const feed: ConfiguredThreatFeed = {
        id: `feed-${Date.now()}`,
        name: name.trim(),
        local_file_path: localFilePath.trim(),
        reliability,
        enabled: true,
        entry_count: 10,
        last_loaded_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
      mockThreatFeeds = [...mockThreatFeeds, feed];
      return structuredClone(feed);
    }
  );
}

export async function toggleThreatFeed(
  id: string,
  enabled: boolean
): Promise<void> {
  return callTauriStrict<void>(
    "toggle_threat_feed_cmd",
    { id, enabled },
    () => {
      mockThreatFeeds = mockThreatFeeds.map((f) =>
        f.id === id ? { ...f, enabled } : f
      );
    }
  );
}

export async function deleteThreatFeed(id: string): Promise<void> {
  return callTauriStrict<void>("delete_threat_feed_cmd", { id }, () => {
    mockThreatFeeds = mockThreatFeeds.filter((f) => f.id !== id);
  });
}

export async function recheckCaseBlacklist(
  caseId: string
): Promise<CaseRecord> {
  return callTauriStrict<CaseRecord>(
    "recheck_case_blacklist_cmd",
    { case_id: caseId },
    () => {
      const idx = mockStore.findIndex((c) => c.id === caseId);
      if (idx === -1) {
        throw new Error(`Case ${caseId} not found`);
      }
      const current = mockStore[idx];
      const priorComplaints = mockStore
        .filter(
          (other) =>
            other.id !== current.id &&
            (other.domain === current.domain ||
              other.related_domains.some((r) => r.domain === current.domain))
        )
        .map((other) => ({
          case_id: other.id,
          complaint_id: other.complaint_id,
          domain: other.domain,
          matched_on: "Domain / Related",
          verification_status: other.verification.status,
        }));
      const priorActions = mockStore
        .filter(
          (other) =>
            other.id !== current.id &&
            other.domain === current.domain &&
            (other.verification.action_recommended === "Block" ||
              other.verification.action_recommended === "Notice" ||
              other.verification.status === "Confirmed")
        )
        .map((other) => ({
          case_id: other.id,
          complaint_id: other.complaint_id,
          action: other.verification.action_recommended,
          status: other.verification.status,
          recorded_at: other.capture.captured_at,
        }));

      const matches =
        current.blacklist_status === "Not Found" ||
        current.blacklist_status === "Unknown"
          ? []
          : [
              {
                indicator: current.domain,
                indicator_type: "domain",
                source: current.blacklist_source ?? "Internal DB",
                matched_at: current.capture.captured_at,
                reason: current.website_risk.fraud_type,
                category: current.website_risk.fraud_type,
                source_reliability:
                  current.blacklist_status === "Confirmed Blacklisted"
                    ? "High"
                    : "Medium",
                confidence:
                  current.blacklist_status === "Confirmed Blacklisted"
                    ? 0.95
                    : 0.7,
              },
            ];

      const updated: CaseRecord = {
        ...current,
        related_domains: current.related_domains.map((r) => ({
          ...r,
          strength:
            r.strength ??
            (r.relation_type === "Shared IP" &&
            (current.domain_intel.cdn_proxy ||
              /cloudflare|akamai|cloudfront|fastly|hosting|cdn|cloud/i.test(
                current.domain_intel.hosting_org ?? ""
              ))
              ? "Weak"
              : r.relation_type === "Shared UPI" || r.relation_type === "Redirect"
              ? "Strong"
              : "Medium"),
          reason:
            r.reason ??
            (r.relation_type === "Shared IP" &&
            (current.domain_intel.cdn_proxy ||
              /cloudflare|akamai|cloudfront|fastly|hosting|cdn|cloud/i.test(
                current.domain_intel.hosting_org ?? ""
              ))
              ? "Shared CDN/hosting IP alone (weak link without secondary indicators)"
              : `Correlated via ${r.relation_type}`),
        })),
        blacklist_intel: {
          status: current.blacklist_status,
          is_indicator_only: true,
          checked_at: new Date().toISOString(),
          error_detail: null,
          matches,
          previous_complaints: priorComplaints,
          previous_actions: priorActions,
        },
      };
      mockStore[idx] = updated;
      return structuredClone(updated);
    }
  );
}

export interface AuditEntry {
  id: number;
  case_id: string | null;
  action: string;
  row_hash: string;
  payload: string;
  created_at: string;
}

let mockAuditLog: AuditEntry[] = [];

export async function listAuditEntries(
  caseId: string | null = null,
  limit: number = 30
): Promise<AuditEntry[]> {
  return callTauriStrict<AuditEntry[]>(
    "list_audit_cmd",
    { case_id: caseId, limit },
    () => {
      const active =
        MOCK_OFFICERS.find((o) => o.id === mockActiveOfficerId) ??
        MOCK_OFFICERS[0];
      if (caseId === null && !active.is_authorised_config) {
        throw new Error(
          "RBAC: only Supervisor / Authorised Audit roles can view the global audit log; filter by a case ID instead."
        );
      }
      const filtered = caseId
        ? mockAuditLog.filter((a) => a.case_id === caseId)
        : mockAuditLog;
      return structuredClone(filtered.slice(0, limit));
    }
  );
}

export interface VerifyCaseOptions {
  websiteType?: string | null;
  screenshotViewed?: boolean;
  captureId?: string | null;
  screenshotSha256Echo?: string | null;
  supportingEvidence?: string[];
  confirmedRedFlags?: ConfirmedFlagDecision[];
}

export async function verifyCase(
  caseId: string,
  status: VerificationStatus,
  category: string,
  remarks: string,
  action: RecommendedAction,
  options: VerifyCaseOptions = {}
): Promise<CaseRecord> {
  return callTauriStrict<CaseRecord>(
    "verify_case",
    {
      case_id: caseId,
      status,
      category,
      remarks,
      action,
      website_type: options.websiteType ?? null,
      screenshot_viewed: options.screenshotViewed ?? false,
      capture_id: options.captureId ?? null,
      screenshot_sha256_echo: options.screenshotSha256Echo ?? null,
      supporting_evidence: options.supportingEvidence ?? [],
      confirmed_red_flags: options.confirmedRedFlags ?? [],
    },
    () => {
      const idx = mockStore.findIndex((c) => c.id === caseId);
      if (idx === -1) {
        throw new Error(`Case ${caseId} not found`);
      }
      const existing = mockStore[idx];
      if (status === "Confirmed" && !options.screenshotViewed) {
        throw new Error("H2: screenshot_viewed must be true for Confirmed.");
      }
      const origFraud =
        existing.website_risk.ai_original_fraud_type ??
        existing.website_risk.fraud_type;
      const origWeb =
        existing.website_risk.ai_original_website_type ??
        existing.website_risk.website_type;
      const overrode =
        (Boolean(category) && category !== origFraud) ||
        (Boolean(options.websiteType) && options.websiteType !== origWeb) ||
        status === "Rejected" ||
        status === "Benign";

      if (overrode && !remarks.trim()) {
        throw new Error(
          "H4: Officer remark is mandatory when overriding or rejecting the system assessment."
        );
      }

      const active =
        MOCK_OFFICERS.find((o) => o.id === mockActiveOfficerId) ??
        MOCK_OFFICERS[0];
      const verifiedBy = `${active.name} (${active.rank}, ${active.id})`;
      const now = new Date().toISOString();

      const updated: CaseRecord = {
        ...existing,
        website_risk: {
          ...existing.website_risk,
          ai_original_website_type: origWeb,
          ai_original_fraud_type: origFraud,
          ai_original_confidence:
            existing.website_risk.ai_original_confidence ??
            existing.website_risk.ai_confidence,
          ai_original_reasons: existing.website_risk.ai_original_reasons?.length
            ? existing.website_risk.ai_original_reasons
            : existing.website_risk.ai_reasons ?? [],
        },
        verification: {
          status,
          verified_category: category || null,
          verified_website_type: options.websiteType ?? null,
          reviewer_remarks: remarks,
          action_recommended: action,
          screenshot_viewed: options.screenshotViewed ?? false,
          capture_id: options.captureId ?? null,
          screenshot_sha256_echo:
            options.screenshotSha256Echo ??
            existing.capture.screenshot_sha256 ??
            null,
          supersedes_id: existing.verification.verification_id ?? null,
          overrode_system: overrode,
          verification_id: `ver-${Date.now()}`,
          verified_by: verifiedBy,
          verified_at: now,
          supporting_evidence: options.supportingEvidence ?? [],
          confirmed_red_flags: options.confirmedRedFlags ?? [],
        },
      };
      mockStore[idx] = updated;
      mockAuditLog = [
        {
          id: mockAuditLog.length + 1,
          case_id: caseId,
          action: "verify_case",
          row_hash: `mockhash-${Date.now()}`,
          payload: JSON.stringify({
            who: verifiedBy,
            when: now,
            previous_status: existing.verification.status,
            new_status: status,
            previous_category: existing.verification.verified_category,
            new_category: category,
            overrode_system: overrode,
            confirmed_red_flags: options.confirmedRedFlags ?? [],
            supporting_evidence: options.supportingEvidence ?? [],
          }),
          created_at: now,
        },
        ...mockAuditLog,
      ];
      return structuredClone(updated);
    }
  );
}

export interface OfficerProfile {
  id: string;
  name: string;
  rank: string;
  role: string;
  is_authorised_config: boolean;
  is_issuing_authority: boolean;
}

export interface ScoringWeightsConfig {
  weight_payment_gateway: number;
  weight_anonymous_indicator: number;
  weight_suspicious_indicator: number;
  weight_illegal_gateway: number;
  weight_domain_age: number;
  weight_blacklist_match: number;
  weight_lookalike: number;
  weight_content_red_flags: number;
  threshold_medium: number;
  threshold_high: number;
  threshold_critical: number;
}

const MOCK_OFFICERS: OfficerProfile[] = [
  {
    id: "officer-io",
    name: "Investigating Officer",
    rank: "Inspector of Police",
    role: "Investigator",
    is_authorised_config: false,
    is_issuing_authority: false,
  },
  {
    id: "officer-admin",
    name: "Cyber Wing Supervisor",
    rank: "Deputy Inspector General of Police",
    role: "Supervisor",
    is_authorised_config: true,
    is_issuing_authority: true,
  },
];

let mockActiveOfficerId = "officer-io";
let mockWeightsConfig: ScoringWeightsConfig = {
  weight_payment_gateway: 25,
  weight_anonymous_indicator: 15,
  weight_suspicious_indicator: 20,
  weight_illegal_gateway: 20,
  weight_domain_age: 10,
  weight_blacklist_match: 10,
  weight_lookalike: 15,
  weight_content_red_flags: 20,
  threshold_medium: 25,
  threshold_high: 50,
  threshold_critical: 75,
};

export async function listOfficers(): Promise<OfficerProfile[]> {
  return callTauriStrict<OfficerProfile[]>("list_officers_cmd", {}, () =>
    structuredClone(MOCK_OFFICERS)
  );
}

export async function getActiveOfficer(): Promise<OfficerProfile> {
  return callTauriStrict<OfficerProfile>("get_active_officer_cmd", {}, () => {
    const found =
      MOCK_OFFICERS.find((o) => o.id === mockActiveOfficerId) ??
      MOCK_OFFICERS[0];
    return structuredClone(found);
  });
}

export async function switchActiveOfficer(
  officerId: string
): Promise<OfficerProfile> {
  return callTauriStrict<OfficerProfile>(
    "switch_active_officer_cmd",
    { officer_id: officerId },
    () => {
      const found = MOCK_OFFICERS.find((o) => o.id === officerId);
      if (!found) {
        throw new Error(`Officer ${officerId} not found`);
      }
      mockActiveOfficerId = found.id;
      return structuredClone(found);
    }
  );
}

export async function getScoringWeights(): Promise<ScoringWeightsConfig> {
  return callTauriStrict<ScoringWeightsConfig>(
    "get_scoring_weights_cmd",
    {},
    () => structuredClone(mockWeightsConfig)
  );
}

function computeRiskLevel(
  pct: number,
  cfg: ScoringWeightsConfig = mockWeightsConfig
): RiskLevel {
  if (pct >= cfg.threshold_critical) return "Critical";
  if (pct >= cfg.threshold_high) return "High";
  if (pct >= cfg.threshold_medium) return "Medium";
  return "Low";
}

export async function updateScoringWeights(weightsJson: string): Promise<void> {
  return callTauriStrict<void>(
    "update_scoring_weights",
    { weights_json: weightsJson },
    () => {
      const active =
        MOCK_OFFICERS.find((o) => o.id === mockActiveOfficerId) ??
        MOCK_OFFICERS[0];
      if (!active.is_authorised_config) {
        throw new Error(
          `Officer '${active.name}' (${active.role}) is not authorised to modify scoring weights or risk thresholds.`
        );
      }
      const parsed = JSON.parse(weightsJson) as Partial<ScoringWeightsConfig> &
        Record<string, number>;
      const nextCfg: ScoringWeightsConfig = {
        ...mockWeightsConfig,
        ...parsed,
      };
      if (
        !(
          0 < nextCfg.threshold_medium &&
          nextCfg.threshold_medium < nextCfg.threshold_high &&
          nextCfg.threshold_high < nextCfg.threshold_critical &&
          nextCfg.threshold_critical <= 100
        )
      ) {
        throw new Error(
          "Thresholds must satisfy 0 < Medium < High < Critical <= 100."
        );
      }
      mockWeightsConfig = nextCfg;

      const catWeightMap: Record<string, number> = {
        Domain: nextCfg.weight_domain_age,
        Content: nextCfg.weight_content_red_flags,
        Payment: nextCfg.weight_payment_gateway,
        Correlation: nextCfg.weight_lookalike,
      };

      mockStore = mockStore.map((c) => {
        const updatedFlags = c.website_risk.website_red_flags.map((flag) => ({
          ...flag,
          weight:
            typeof parsed[flag.category] === "number"
              ? parsed[flag.category]
              : typeof catWeightMap[flag.category] === "number"
              ? catWeightMap[flag.category]
              : flag.weight,
        }));
        const rawTotal = updatedFlags.reduce((acc, f) => acc + f.weight, 0);
        const maxApplicable = Math.max(
          100,
          updatedFlags.length > 0 ? updatedFlags.length * 25 : 100
        );
        const pct =
          Math.round(
            Math.max(0, Math.min(100, (rawTotal / maxApplicable) * 100)) * 10
          ) / 10;
        return {
          ...c,
          website_risk: {
            ...c.website_risk,
            website_red_flags: updatedFlags,
            red_flag_percentage: pct,
            weighted_score: rawTotal,
            max_applicable_weight: maxApplicable,
            flag_count:
              updatedFlags.length + c.payment_intel.payment_red_flags.length,
            risk_level: computeRiskLevel(pct, nextCfg),
          },
        };
      });
    }
  );
}

export interface ClassificationTypeConfig {
  id: string;
  label: string;
  kind: string;
  enabled: boolean;
  is_builtin: boolean;
}

const DEFAULT_21_TYPES: ClassificationTypeConfig[] = [
  "Phishing",
  "Fake",
  "Impersonation",
  "Fake Government",
  "Banking",
  "Investment",
  "Loan",
  "Job",
  "E-Commerce",
  "Customer Care",
  "Service Provider",
  "Social Login",
  "Malware",
  "Scam Landing Page",
  "Gambling",
  "Illegal Content",
  "Fraudulent Payment",
  "Crypto Scam",
  "Other Cyber Fraud",
  "Undetermined",
  "Benign",
].map((label) => ({
  id: `type-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  label,
  kind: "both",
  enabled: true,
  is_builtin: true,
}));

let mockClassificationTypes: ClassificationTypeConfig[] =
  structuredClone(DEFAULT_21_TYPES);

export async function listClassificationTypes(): Promise<
  ClassificationTypeConfig[]
> {
  return callTauriStrict<ClassificationTypeConfig[]>(
    "list_classification_types_cmd",
    {},
    () => structuredClone(mockClassificationTypes)
  );
}

export async function addClassificationType(
  label: string,
  kind: string = "both"
): Promise<ClassificationTypeConfig> {
  return callTauriStrict<ClassificationTypeConfig>(
    "add_classification_type_cmd",
    { label, kind },
    () => {
      const active =
        MOCK_OFFICERS.find((o) => o.id === mockActiveOfficerId) ??
        MOCK_OFFICERS[0];
      if (!active.is_authorised_config) {
        throw new Error(
          "Authorised supervisor role required to edit classification types."
        );
      }
      const clean = label.trim();
      if (!clean) {
        throw new Error("Classification label cannot be empty.");
      }
      const item: ClassificationTypeConfig = {
        id: `type-custom-${Date.now()}`,
        label: clean,
        kind,
        enabled: true,
        is_builtin: false,
      };
      mockClassificationTypes = [...mockClassificationTypes, item];
      return structuredClone(item);
    }
  );
}

export async function toggleClassificationType(
  id: string,
  enabled: boolean
): Promise<void> {
  return callTauriStrict<void>(
    "toggle_classification_type_cmd",
    { id, enabled },
    () => {
      const active =
        MOCK_OFFICERS.find((o) => o.id === mockActiveOfficerId) ??
        MOCK_OFFICERS[0];
      if (!active.is_authorised_config) {
        throw new Error(
          "Authorised supervisor role required to edit classification types."
        );
      }
      mockClassificationTypes = mockClassificationTypes.map((t) =>
        t.id === id ? { ...t, enabled } : t
      );
    }
  );
}

export async function classifyCase(caseId: string): Promise<CaseRecord> {
  return callTauriStrict<CaseRecord>(
    "classify_case_cmd",
    { case_id: caseId },
    () => {
      const idx = mockStore.findIndex((c) => c.id === caseId);
      if (idx === -1) {
        throw new Error(`Case ${caseId} not found`);
      }
      const c = mockStore[idx];
      const text = `${c.domain} ${c.raw_url} ${c.capture.visible_text_excerpt ?? ""}`.toLowerCase();
      let websiteType = c.website_risk.website_type || "Scam Landing Page";
      let fraudType = c.website_risk.fraud_type || "Other Cyber Fraud";
      const reasons: string[] = [
        `Evaluated URL (${c.domain}), capture (${c.capture.status}), payment modes (${c.payment_intel.modes.join(", ") || "None"}), blacklist (${c.blacklist_status}), and ${c.related_domains.length} correlated site(s).`,
      ];
      if (text.includes("ebill") || text.includes("tneb") || text.includes("bill")) {
        websiteType = "Service Provider";
        fraudType = "Phishing";
        reasons.push("Impersonates utility bill payment portal with unverified UPI collection.");
      } else if (text.includes("crypto") || text.includes("quant") || text.includes("roi")) {
        websiteType = "Investment";
        fraudType = "Crypto Scam";
        reasons.push("Promises high returns and solicits crypto/offshore deposits.");
      } else if (text.includes("courier") || text.includes("customs")) {
        websiteType = "Service Provider";
        fraudType = "Impersonation";
        reasons.push("Uses courier/customs clearance lure.");
      }

      const updated: CaseRecord = {
        ...c,
        website_risk: {
          ...c.website_risk,
          website_type: websiteType,
          fraud_type: fraudType,
          ai_reasons: reasons,
          classification_source: "RULE",
          ai_original_website_type:
            c.website_risk.ai_original_website_type ?? websiteType,
          ai_original_fraud_type:
            c.website_risk.ai_original_fraud_type ?? fraudType,
          ai_original_confidence:
            c.website_risk.ai_original_confidence ?? c.website_risk.ai_confidence,
          ai_original_reasons: c.website_risk.ai_original_reasons?.length
            ? c.website_risk.ai_original_reasons
            : reasons,
        },
      };
      mockStore[idx] = updated;
      return structuredClone(updated);
    }
  );
}

export interface NoticeTemplate {
  id: string;
  category: string;
  template_name: string;
  template_body: string;
  is_approved: boolean;
  approved_by: string | null;
  approved_at: string | null;
  updated_at: string;
}

export interface NoticeDraftOptions {
  legal_provisions?: string;
  intermediary_name?: string;
  intermediary_type?: string;
  intermediary_address?: string;
  intermediary_email?: string;
  intermediary_portal_url?: string;
  compliance_window_hours?: string;
  preservation_days?: string;
  reference_no?: string;
  place?: string;
}

export interface GeneratedNoticeResult {
  selected_path: string;
  docx_path: string;
  pdf_path: string;
  docx_sha256: string;
  pdf_sha256: string;
  missing_fields: string[];
  template_used: string;
  watermarked_draft: boolean;
  auto_sent: boolean;
  status: string;
}

let mockNoticeTemplates: NoticeTemplate[] = [];

export async function listNoticeTemplates(): Promise<NoticeTemplate[]> {
  return callTauriStrict<NoticeTemplate[]>(
    "list_notice_templates_cmd",
    {},
    () => structuredClone(mockNoticeTemplates)
  );
}

export async function saveNoticeTemplate(
  category: string,
  templateName: string,
  templateBody: string
): Promise<NoticeTemplate> {
  return callTauriStrict<NoticeTemplate>(
    "save_notice_template_cmd",
    {
      category,
      template_name: templateName,
      template_body: templateBody,
    },
    () => {
      if (!category.trim() || !templateName.trim() || !templateBody.trim()) {
        throw new Error(
          "Category, template name, and template body are required."
        );
      }
      const now = new Date().toISOString();
      const idx = mockNoticeTemplates.findIndex(
        (t) => t.category.toLowerCase() === category.trim().toLowerCase()
      );
      const tpl: NoticeTemplate = {
        id: idx >= 0 ? mockNoticeTemplates[idx].id : `tpl-${Date.now()}`,
        category: category.trim(),
        template_name: templateName.trim(),
        template_body: templateBody,
        is_approved: false,
        approved_by: null,
        approved_at: null,
        updated_at: now,
      };
      if (idx >= 0) {
        mockNoticeTemplates[idx] = tpl;
      } else {
        mockNoticeTemplates = [...mockNoticeTemplates, tpl];
      }
      return structuredClone(tpl);
    }
  );
}

export async function approveNoticeTemplate(
  category: string,
  approved: boolean
): Promise<NoticeTemplate> {
  return callTauriStrict<NoticeTemplate>(
    "approve_notice_template_cmd",
    { category, approved },
    () => {
      const active =
        MOCK_OFFICERS.find((o) => o.id === mockActiveOfficerId) ??
        MOCK_OFFICERS[0];
      if (!active.is_authorised_config) {
        throw new Error(
          "Supervisor / Authorised role required to approve notice templates."
        );
      }
      const idx = mockNoticeTemplates.findIndex(
        (t) => t.category.toLowerCase() === category.trim().toLowerCase()
      );
      if (idx < 0) {
        throw new Error(`No template found for category ${category}`);
      }
      const now = new Date().toISOString();
      const desc = `${active.name} (${active.rank}, ${active.id})`;
      const next: NoticeTemplate = {
        ...mockNoticeTemplates[idx],
        is_approved: approved,
        approved_by: approved ? desc : null,
        approved_at: approved ? now : null,
        updated_at: now,
      };
      mockNoticeTemplates[idx] = next;
      return structuredClone(next);
    }
  );
}

export async function generateNotice(
  caseId: string,
  format: "docx" | "pdf",
  options?: NoticeDraftOptions
): Promise<GeneratedNoticeResult> {
  return callTauriStrict<GeneratedNoticeResult>(
    "generate_notice",
    { case_id: caseId, format, options: options ?? null },
    () => {
      const found = mockStore.find((c) => c.id === caseId);
      if (!found) {
        throw new Error(`Case ${caseId} not found`);
      }
      if (found.verification.status !== "Confirmed") {
        throw new Error(
          "HITL Gate (H1): Case must be Confirmed by an officer before generating a Section 79(3)(b) notice."
        );
      }
      const active =
        MOCK_OFFICERS.find((o) => o.id === mockActiveOfficerId) ??
        MOCK_OFFICERS[0];
      if (!active.is_issuing_authority) {
        throw new Error(
          "H5: Section 79(3)(b) notice issuance requires rank Deputy Inspector General of Police or above."
        );
      }
      const verifiedCategory = found.verification.verified_category?.trim();
      if (!verifiedCategory) {
        throw new Error(
          "Verified fraud category is required before generating notice."
        );
      }
      const customTpl = mockNoticeTemplates.find(
        (t) => t.category.toLowerCase() === verifiedCategory.toLowerCase()
      );
      if (customTpl && !customTpl.is_approved) {
        throw new Error(
          `Template '${customTpl.template_name}' for category '${customTpl.category}' is not yet approved by an authorised officer.`
        );
      }

      const missing: string[] = [];
      if (!options?.legal_provisions?.trim()) missing.push("fraud.legal_provisions");
      if (!options?.intermediary_name?.trim()) missing.push("intermediary.name");
      if (!options?.intermediary_email?.trim()) missing.push("intermediary.email");
      if (!options?.compliance_window_hours?.trim()) {
        missing.push("notice.compliance_window_hours");
      }
      if (!found.capture.screenshot_sha256) missing.push("evidence.sha256");
      if (!found.domain_intel.registrar) missing.push("target.registrar");

      const stem = `DRAFT_${found.complaint_id}_${Date.now()}`;
      const docxPath = `%APPDATA%\\Kavalan\\notices\\${stem}.docx`;
      const pdfPath = `%APPDATA%\\Kavalan\\notices\\${stem}.pdf`;
      const now = new Date().toISOString();
      const templateUsed = customTpl
        ? `user_approved:${customTpl.template_name}`
        : "SECTION_79_TEMPLATE.md";
      const docxHash = `mockdocx-${Date.now().toString(16)}`;
      const pdfHash = `mockpdf-${Date.now().toString(16)}`;

      mockAuditLog = [
        {
          id: mockAuditLog.length + 1,
          case_id: caseId,
          action: "generate_draft_notice",
          row_hash: `mockhash-${Date.now()}`,
          payload: JSON.stringify({
            actor: active.id,
            rank: active.rank,
            verified_category: verifiedCategory,
            template_used: templateUsed,
            missing_fields: missing,
            auto_sent: false,
          }),
          created_at: now,
        },
        ...mockAuditLog,
      ];

      return {
        selected_path: format === "pdf" ? pdfPath : docxPath,
        docx_path: docxPath,
        pdf_path: pdfPath,
        docx_sha256: docxHash,
        pdf_sha256: pdfHash,
        missing_fields: missing,
        template_used: templateUsed,
        watermarked_draft: true,
        auto_sent: false,
        status: "DRAFT_UNSIGNED",
      };
    }
  );
}

export const EXPECTED_OUTPUT_HEADERS = [
  "Complaint ID",
  "URL",
  "Final URL",
  "Domain",
  "Website Type",
  "Fraud Type",
  "Blacklist Status",
  "Blacklist Source",
  "Domain Age (days)",
  "Hosting / IP",
  "Payment Mode",
  "Gateway",
  "Anonymous Transfer",
  "Suspicious Payment",
  "Payment Red Flags",
  "Website Red Flags",
  "Red-Flag %",
  "Risk Level",
  "AI Confidence",
  "Evidence Available",
  "Human Verification",
  "Remarks",
  "Recommended Action",
  "Capture Timestamp",
] as const;

export interface ExpectedOutputRow {
  complaint_id: string;
  url: string;
  final_url: string;
  domain: string;
  website_type: string;
  fraud_type: string;
  blacklist_status: string;
  blacklist_source: string;
  domain_age: string;
  hosting_ip: string;
  payment_mode: string;
  gateway: string;
  anonymous_transfer: string;
  suspicious_payment: string;
  payment_red_flags: string;
  website_red_flags: string;
  red_flag_percentage: number;
  risk_level: string;
  ai_confidence: number;
  evidence_available: string;
  human_verification: string;
  remarks: string;
  recommended_action: string;
  capture_timestamp: string;
}

export function buildExpectedOutputRow(c: CaseRecord): ExpectedOutputRow {
  const hosting = c.domain_intel.hosting_org ?? "Not available";
  const ips = c.domain_intel.resolved_ips.length
    ? c.domain_intel.resolved_ips.join(", ")
    : "Not available";
  const evParts: string[] = [];
  if (c.capture.screenshot_path) evParts.push("Screenshot");
  if (c.payment_intel.qr_image_path) evParts.push("QR");
  if (c.capture.file_hashes?.length) evParts.push("Hashed Vault");
  if (evParts.length === 0) evParts.push("Metadata Only");

  return {
    complaint_id: c.complaint_id,
    url: c.raw_url,
    final_url: c.final_url,
    domain: c.domain,
    website_type: c.website_risk.website_type || "Undetermined",
    fraud_type: c.website_risk.fraud_type,
    blacklist_status: c.blacklist_status,
    blacklist_source: c.blacklist_source ?? "None",
    domain_age:
      c.domain_intel.domain_age_days != null
        ? String(c.domain_intel.domain_age_days)
        : "Not available",
    hosting_ip: `${hosting} / ${ips}`,
    payment_mode: c.payment_intel.modes.length
      ? c.payment_intel.modes.join(", ")
      : "None",
    gateway:
      c.payment_intel.gateway ??
      c.payment_intel.gateway_domain ??
      "Not available",
    anonymous_transfer: c.payment_intel.anonymous_indicator ? "Yes" : "No",
    suspicious_payment: c.payment_intel.suspicious_indicator ? "Yes" : "No",
    payment_red_flags: c.payment_intel.payment_red_flags.length
      ? c.payment_intel.payment_red_flags.map((f) => f.label).join("; ")
      : "None",
    website_red_flags: c.website_risk.website_red_flags.length
      ? c.website_risk.website_red_flags.map((f) => f.label).join("; ")
      : "None",
    red_flag_percentage: c.website_risk.red_flag_percentage,
    risk_level: c.website_risk.risk_level,
    ai_confidence: c.website_risk.ai_confidence,
    evidence_available: `${evParts.join("+")} (SHA256: ${
      c.capture.screenshot_sha256?.slice(0, 12) ?? "N/A"
    })`,
    human_verification: c.verification.status,
    remarks: c.verification.reviewer_remarks || "—",
    recommended_action: c.verification.action_recommended,
    capture_timestamp: c.capture.captured_at || "Not available",
  };
}

export async function exportCasesReport(
  format: "csv" | "xlsx"
): Promise<string> {
  return callTauriWithFallback<string>(
    "export_cases_report",
    { format },
    () => `%APPDATA%\\Kavalan\\exports\\kavalan_expected_output.${format}`
  );
}

export interface MonitoringApproval {
  id: string;
  case_id: string;
  url: string;
  domain: string;
  interval_minutes: number;
  approved_by: string;
  approved_at: string;
  revoked_at: string | null;
  is_active: boolean;
  last_checked_at: string | null;
}

export interface MonitoringAlert {
  id: string;
  approval_id: string;
  case_id: string;
  domain: string;
  url: string;
  dimension: string;
  previous_value: string;
  new_value: string;
  severity: string;
  acknowledged: boolean;
  checked_at: string;
}

export interface MonitoringHistoryEntry {
  id: string;
  approval_id: string;
  case_id: string;
  domain: string;
  url: string;
  checked_at: string;
  availability: string;
  http_status: number | null;
  changes_detected: number;
  error_detail: string | null;
}

export interface MonitoringRunSummary {
  checked_count: number;
  alert_count: number;
  alerts: MonitoringAlert[];
}

interface MockSnapshot {
  ip_addresses: string;
  dns_records: string;
  hosting: string;
  registrar: string;
  ssl_summary: string;
  content_hash: string;
  gateway: string;
  payment_ids: string;
  related_domains: string;
  blacklist_status: string;
  availability: string;
}

function snapshotFromCase(c: CaseRecord): MockSnapshot {
  return {
    ip_addresses: [...c.domain_intel.resolved_ips].sort().join(", "),
    dns_records: [...c.domain_intel.nameservers, ...c.domain_intel.mx_records]
      .sort()
      .join(", "),
    hosting: `${c.domain_intel.hosting_org ?? ""}|${c.domain_intel.asn ?? ""}`,
    registrar: c.domain_intel.registrar ?? "",
    ssl_summary: `${c.domain_intel.ssl_issuer ?? ""}|${c.domain_intel.ssl_valid_to ?? ""}`,
    content_hash: `${c.capture.screenshot_sha256 ?? ""}|${c.capture.page_title ?? ""}`,
    gateway: c.payment_intel.gateway_domain ?? c.payment_intel.gateway ?? "",
    payment_ids: [...c.payment_intel.upi_ids].sort().join(", "),
    related_domains: [...c.related_domains.map((r) => r.domain)].sort().join(", "),
    blacklist_status: c.blacklist_status,
    availability: `${c.capture.status} (HTTP ${c.capture.http_status ?? "N/A"})`,
  };
}

let mockMonitorApprovals: MonitoringApproval[] = [];
const mockMonitorSnapshots = new Map<string, MockSnapshot>();
let mockMonitorAlerts: MonitoringAlert[] = [];
let mockMonitorHistory: MonitoringHistoryEntry[] = [];

export async function listMonitoringTargets(): Promise<MonitoringApproval[]> {
  return callTauriStrict<MonitoringApproval[]>(
    "list_monitoring_targets_cmd",
    {},
    () => structuredClone(mockMonitorApprovals)
  );
}

export async function approveMonitoringBatch(
  caseIds: string[],
  intervalMinutes: number = 60
): Promise<MonitoringApproval[]> {
  return callTauriStrict<MonitoringApproval[]>(
    "approve_monitoring_batch_cmd",
    { case_ids: caseIds, interval_minutes: intervalMinutes },
    () => {
      if (caseIds.length === 0) {
        throw new Error(
          "Select at least one URL/case to approve for scheduled monitoring."
        );
      }
      const now = new Date().toISOString();
      const interval = Math.max(5, Math.min(10080, intervalMinutes));
      for (const cid of caseIds) {
        const c = mockStore.find((x) => x.id === cid);
        if (!c) continue;
        const url = c.final_url || c.raw_url;
        const blocked = isMockPrivateUrl(url);
        if (blocked) throw new Error(blocked);

        const existingIdx = mockMonitorApprovals.findIndex(
          (a) => a.case_id === cid
        );
        const row: MonitoringApproval = {
          id:
            existingIdx >= 0
              ? mockMonitorApprovals[existingIdx].id
              : `mon-${cid}-${Date.now()}`,
          case_id: cid,
          url,
          domain: c.domain,
          interval_minutes: interval,
          approved_by: mockActiveOfficerId,
          approved_at: now,
          revoked_at: null,
          is_active: true,
          last_checked_at:
            existingIdx >= 0
              ? mockMonitorApprovals[existingIdx].last_checked_at
              : null,
        };
        if (existingIdx >= 0) {
          mockMonitorApprovals[existingIdx] = row;
        } else {
          mockMonitorApprovals = [row, ...mockMonitorApprovals];
        }
        if (!mockMonitorSnapshots.has(cid)) {
          mockMonitorSnapshots.set(cid, snapshotFromCase(c));
        }
        mockStore = mockStore.map((x) =>
          x.id === cid ? { ...x, intel_status: "Under Monitoring" } : x
        );
      }
      return structuredClone(mockMonitorApprovals);
    }
  );
}

export async function revokeMonitoringBatch(
  caseIds: string[]
): Promise<MonitoringApproval[]> {
  return callTauriStrict<MonitoringApproval[]>(
    "revoke_monitoring_batch_cmd",
    { case_ids: caseIds },
    () => {
      if (caseIds.length === 0) {
        throw new Error("Select at least one monitored URL to revoke.");
      }
      const now = new Date().toISOString();
      mockMonitorApprovals = mockMonitorApprovals.map((a) =>
        caseIds.includes(a.case_id) && a.is_active
          ? { ...a, is_active: false, revoked_at: now }
          : a
      );
      mockStore = mockStore.map((c) =>
        caseIds.includes(c.id) && c.intel_status === "Under Monitoring"
          ? { ...c, intel_status: "Previously Reported" }
          : c
      );
      return structuredClone(mockMonitorApprovals);
    }
  );
}

export async function runMonitoringCheck(
  caseIds: string[] | null = null
): Promise<MonitoringRunSummary> {
  return callTauriStrict<MonitoringRunSummary>(
    "run_monitoring_check_cmd",
    { case_ids: caseIds },
    () => {
      const activeTargets = mockMonitorApprovals.filter(
        (a) => a.is_active && (!caseIds || caseIds.includes(a.case_id))
      );
      if (activeTargets.length === 0) {
        throw new Error(
          "No active approved monitoring URLs found (monitoring approval is separate and revocable)."
        );
      }
      const raised: MonitoringAlert[] = [];
      const now = new Date().toISOString();

      for (const target of activeTargets) {
        const c = mockStore.find((x) => x.id === target.case_id);
        if (!c) continue;
        const prev = mockMonitorSnapshots.get(c.id) ?? snapshotFromCase(c);
        const curr = snapshotFromCase(c);

        const dims: Array<[keyof MockSnapshot, string, string]> = [
          ["ip_addresses", "IP", "High"],
          ["dns_records", "DNS", "Medium"],
          ["hosting", "Hosting", "Medium"],
          ["registrar", "Registrar", "High"],
          ["ssl_summary", "SSL", "Medium"],
          ["content_hash", "Content", "High"],
          ["gateway", "Gateway", "Critical"],
          ["payment_ids", "Payment IDs", "Critical"],
          ["related_domains", "Related Domains", "Medium"],
          ["blacklist_status", "Blacklist Status", "High"],
          ["availability", "Availability", "High"],
        ];

        let changeCount = 0;
        for (const [k, label, sev] of dims) {
          if (prev[k] !== curr[k]) {
            changeCount += 1;
            const alert: MonitoringAlert = {
              id: `alert-${c.id}-${label}-${Date.now()}`,
              approval_id: target.id,
              case_id: c.id,
              domain: c.domain,
              url: target.url,
              dimension: label,
              previous_value: prev[k] || "None",
              new_value: curr[k] || "None",
              severity: sev,
              acknowledged: false,
              checked_at: now,
            };
            raised.push(alert);
            mockMonitorAlerts = [alert, ...mockMonitorAlerts];
          }
        }

        mockMonitorSnapshots.set(c.id, curr);
        mockMonitorHistory = [
          {
            id: `hist-${c.id}-${Date.now()}`,
            approval_id: target.id,
            case_id: c.id,
            domain: c.domain,
            url: target.url,
            checked_at: now,
            availability: c.capture.status,
            http_status: c.capture.http_status,
            changes_detected: changeCount,
            error_detail: c.capture.error_detail ?? null,
          },
          ...mockMonitorHistory,
        ];
        mockMonitorApprovals = mockMonitorApprovals.map((a) =>
          a.id === target.id ? { ...a, last_checked_at: now } : a
        );
      }

      return {
        checked_count: activeTargets.length,
        alert_count: raised.length,
        alerts: raised,
      };
    }
  );
}

export async function listMonitoringAlerts(
  caseId: string | null = null,
  limit: number = 50
): Promise<MonitoringAlert[]> {
  return callTauriStrict<MonitoringAlert[]>(
    "list_monitoring_alerts_cmd",
    { case_id: caseId, limit },
    () =>
      structuredClone(
        (caseId
          ? mockMonitorAlerts.filter((a) => a.case_id === caseId)
          : mockMonitorAlerts
        ).slice(0, limit)
      )
  );
}

export async function listMonitoringHistory(
  caseId: string | null = null,
  limit: number = 50
): Promise<MonitoringHistoryEntry[]> {
  return callTauriStrict<MonitoringHistoryEntry[]>(
    "list_monitoring_history_cmd",
    { case_id: caseId, limit },
    () =>
      structuredClone(
        (caseId
          ? mockMonitorHistory.filter((h) => h.case_id === caseId)
          : mockMonitorHistory
        ).slice(0, limit)
      )
  );
}

export async function exportMonitoringReport(
  format: "csv" | "xlsx"
): Promise<string> {
  return callTauriWithFallback<string>(
    "export_monitoring_report_cmd",
    { format },
    () => `%APPDATA%\\Kavalan\\exports\\monitoring_report.${format}`
  );
}

export interface PendingUrlApproval {
  approval_id: string;
  url: string;
  pii_warning: string | null;
}

export interface SidecarCaptureRecord {
  capture_id: string;
  initial_url: string;
  final_url: string;
  redirect_chain: string[];
  http_status: number | null;
  timestamp_utc: string;
  outcome: string;
  error_detail: string | null;
  screenshot_path: string | null;
  screenshot_sha256: string | null;
  text_excerpt: string;
  domain: string | null;
  ip_addresses: string[];
}

export interface NotepadAgentResponse {
  reply: string;
  action_taken: string | null;
  online_enabled: boolean;
  pending_inspection: PendingUrlApproval | null;
  inspection_result: SidecarCaptureRecord | null;
}

let mockOnlineEnabled = false;
let mockPendingApproval: PendingUrlApproval | null = null;

function detectMockPiiWarning(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    const piiKeys = [
      "email",
      "phone",
      "mobile",
      "name",
      "aadhaar",
      "pan",
      "account",
      "upi",
      "otp",
      "token",
      "victim",
    ];
    const flagged: string[] = [];
    u.searchParams.forEach((value, key) => {
      const k = key.toLowerCase();
      if (
        (piiKeys.some((p) => k.includes(p)) && value.length > 0) ||
        /@/.test(value) ||
        /\b\d{10,12}\b/.test(value)
      ) {
        flagged.push(key);
      }
    });
    if (flagged.length === 0) return null;
    return `Warning: URL query string may contain personal data (${flagged.join(", ")}). Confirm no victim PII leaves the machine before allowing.`;
  } catch {
    return null;
  }
}

export async function setNotepadOnline(enabled: boolean): Promise<boolean> {
  return callTauriStrict<boolean>("set_notepad_online", { enabled }, () => {
    mockOnlineEnabled = enabled;
    if (!enabled) {
      mockPendingApproval = null;
    }
    return mockOnlineEnabled;
  });
}

export async function resolveUrlInspection(
  approvalId: string,
  allow: boolean
): Promise<NotepadAgentResponse> {
  return callTauriStrict<NotepadAgentResponse>(
    "resolve_url_inspection",
    { approval_id: approvalId, allow },
    () => {
      if (!allow) {
        mockPendingApproval = null;
        return {
          reply: "URL inspection denied. No external request was made.",
          action_taken: "denied_url_inspection",
          online_enabled: mockOnlineEnabled,
          pending_inspection: null,
          inspection_result: null,
        };
      }
      if (!mockPendingApproval || mockPendingApproval.approval_id !== approvalId) {
        throw new Error(
          "No active URL inspection approval (already used, denied, or cleared)."
        );
      }
      const approved = mockPendingApproval;
      mockPendingApproval = null;
      mockOnlineEnabled = true;
      return {
        reply: `[Mock collector summary] Passively captured ${approved.url} (HTTP 200, SHA-256 verified, zero forms submitted).`,
        action_taken: "inspected_url",
        online_enabled: true,
        pending_inspection: null,
        inspection_result: {
          capture_id: "mock-capture-001",
          initial_url: approved.url,
          final_url: approved.url,
          redirect_chain: [approved.url],
          http_status: 200,
          timestamp_utc: new Date().toISOString(),
          outcome: "Success",
          error_detail: null,
          screenshot_path: null,
          screenshot_sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
          text_excerpt: "Mock passive capture preview (no live external request in browser mock mode).",
          domain: new URL(approved.url).hostname,
          ip_addresses: [],
        },
      };
    }
  );
}

export async function askNotepadAgent(
  caseId: string | null,
  prompt: string
): Promise<NotepadAgentResponse> {
  return callTauriStrict<NotepadAgentResponse>(
    "ask_notepad_agent",
    { case_id: caseId, prompt },
    () => {
      mockPendingApproval = null;
      const urlMatch = prompt.match(/https?:\/\/[^\s"'<>]+/i);
      if (urlMatch) {
        const candidate = urlMatch[0];
        const lowerUrl = candidate.toLowerCase();
        if (
          lowerUrl.includes("://localhost") ||
          lowerUrl.includes("://127.") ||
          lowerUrl.includes("://10.") ||
          lowerUrl.includes("://192.168.") ||
          lowerUrl.includes("://169.254.") ||
          lowerUrl.includes("://[::1]")
        ) {
          return {
            reply: `URL inspection blocked before approval: localhost and private/reserved addresses are not permitted (${candidate}).`,
            action_taken: "blocked_url",
            online_enabled: mockOnlineEnabled,
            pending_inspection: null,
            inspection_result: null,
          };
        }
        const pending: PendingUrlApproval = {
          approval_id: `mock-approval-${Date.now()}`,
          url: candidate,
          pii_warning: detectMockPiiWarning(candidate),
        };
        mockPendingApproval = pending;
        return {
          reply: `Approval required to inspect URL:\n${candidate}\nClick "Allow once" (turns Online on for this single URL) or "Deny".`,
          action_taken: "awaiting_url_approval",
          online_enabled: mockOnlineEnabled,
          pending_inspection: pending,
          inspection_result: null,
        };
      }

      const target = caseId
        ? mockStore.find((c) => c.id === caseId) ?? null
        : null;
      const lower = prompt.toLowerCase();

      if (!target) {
        const criticalCount = mockStore.filter(
          (c) => c.website_risk.risk_level === "Critical"
        ).length;
        const monitoringCount = mockStore.filter(
          (c) => c.intel_status === "Under Monitoring"
        ).length;
        return {
          reply: `Desk overview: ${mockStore.length} cases loaded (${criticalCount} Critical, ${monitoringCount} Under Monitoring). Select a folder on the desk to inspect evidence, or ask about a specific indicator.`,
          action_taken: null,
          online_enabled: mockOnlineEnabled,
          pending_inspection: null,
          inspection_result: null,
        };
      }

      if (lower.includes("risk") || lower.includes("flag") || lower.includes("why")) {
        const topFlags = target.website_risk.website_red_flags
          .map((f) => `${f.label} (+${f.weight})`)
          .join("; ");
        return {
          reply: `[System assessment — not verified] ${target.domain} scores ${target.website_risk.red_flag_percentage}% (${target.website_risk.risk_level}). Key signals: ${topFlags || "None"}.`,
          action_taken: null,
          online_enabled: mockOnlineEnabled,
          pending_inspection: null,
          inspection_result: null,
        };
      }

      if (lower.includes("related") || lower.includes("cluster") || lower.includes("ip")) {
        const rel =
          target.related_domains.length > 0
            ? target.related_domains
                .map((r) => `${r.domain} (${r.relation_type})`)
                .join(", ")
            : "No linked domains detected.";
        return {
          reply: `Infrastructure for ${target.domain}: IP ${target.domain_intel.resolved_ips.join(", ") || "N/A"}, ASN ${target.domain_intel.asn ?? "N/A"}. Linked: ${rel}`,
          action_taken: null,
          online_enabled: mockOnlineEnabled,
          pending_inspection: null,
          inspection_result: null,
        };
      }

      if (lower.includes("notice") || lower.includes("79")) {
        if (target.verification.status !== "Confirmed") {
          return {
            reply: `Notice blocked by HITL gate: ${target.complaint_id} is currently "${target.verification.status}". Confirm the case on the Green Board first.`,
            action_taken: null,
            online_enabled: mockOnlineEnabled,
            pending_inspection: null,
            inspection_result: null,
          };
        }
        return {
          reply: `${target.complaint_id} is Confirmed (${target.verification.verified_category ?? target.website_risk.fraud_type}). Ready to draft Section 79(3)(b) DOCX/PDF from the board.`,
          action_taken: null,
          online_enabled: mockOnlineEnabled,
          pending_inspection: null,
          inspection_result: null,
        };
      }

      return {
        reply: `${target.complaint_id} (${target.domain}): ${target.website_risk.fraud_type} | Capture: ${target.capture.status} | Verification: ${target.verification.status}.`,
        action_taken: null,
        online_enabled: mockOnlineEnabled,
        pending_inspection: null,
        inspection_result: null,
      };
    }
  );
}

export interface OllamaModelInfo {
  name: string;
  size: number;
  modified_at?: string | null;
}

export interface OllamaModelsStatus {
  ollama_up: boolean;
  models: OllamaModelInfo[];
  configured_model?: string;
  has_qwen_8k: boolean;
  has_qwen_base: boolean;
}

export interface OllamaPullProgress {
  model: string;
  status: string;
  total: number;
  completed: number;
  percent: number;
  done: boolean;
  error?: string | null;
}

export async function listOllamaModels(): Promise<OllamaModelsStatus> {
  return callTauriWithFallback<OllamaModelsStatus>(
    "list_ollama_models",
    {},
    () => ({
      ollama_up: false,
      models: [],
      has_qwen_8k: false,
      has_qwen_base: false,
    })
  );
}

export async function pullOllamaModel(model: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("Model download requires Tauri desktop runtime.");
  }
  await invoke<void>("pull_ollama_model", { model });
}

export async function createKavalanQwenAlias(): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("Creating model alias requires Tauri desktop runtime.");
  }
  return invoke<string>("create_kavalan_qwen_alias", {});
}

let mockOfflineMode = true;

export async function getNetworkMode(): Promise<boolean> {
  return callTauriWithFallback<boolean>(
    "get_network_mode",
    {},
    () => mockOfflineMode
  );
}

export async function setNetworkMode(offline: boolean): Promise<boolean> {
  return callTauriWithFallback<boolean>(
    "set_network_mode",
    { offline },
    () => {
      mockOfflineMode = offline;
      return offline;
    }
  );
}
