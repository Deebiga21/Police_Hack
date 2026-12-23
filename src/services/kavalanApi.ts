import { invoke } from "@tauri-apps/api/core";
import type {
  CaseRecord,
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
  const fileName = filePathOrName.split(/[/\\]/).pop() || "ncrp_export.csv";
  const newCase: CaseRecord = {
    ...structuredClone(MOCK_CASES[0]),
    id: `case-00${mockStore.length + 1}`,
    complaint_id: `TN-NCRP-2026-${nextNum}`,
    raw_url: `https://ingested-${nextNum}.test/login`,
    final_url: `https://ingested-${nextNum}.test/login`,
    domain: `ingested-${nextNum}.test`,
    intel_status: "New",
    blacklist_status: "Reported",
    verification: {
      status: "Pending",
      verified_category: null,
      reviewer_remarks: `Ingested from ${fileName} (mock IPC)`,
      action_recommended: "Verify",
    },
  };
  mockStore = [newCase, ...mockStore];
  return structuredClone(mockStore);
}

export async function ingestNcrpFile(
  filePath: string,
  allowOnlineOnce?: boolean
): Promise<CaseRecord[]> {
  return callTauriWithFallback<CaseRecord[]>(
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

export interface VerifyCaseHitlOptions {
  screenshotViewed?: boolean;
  captureId?: string | null;
  screenshotSha256Echo?: string | null;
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

export async function verifyCase(
  caseId: string,
  status: VerificationStatus,
  category: string,
  remarks: string,
  action: RecommendedAction,
  hitl?: VerifyCaseHitlOptions
): Promise<CaseRecord> {
  const screenshotViewed = hitl?.screenshotViewed ?? false;
  const captureId = hitl?.captureId ?? null;
  const screenshotSha256Echo = hitl?.screenshotSha256Echo ?? null;

  return callTauriWithFallback<CaseRecord>(
    "verify_case",
    {
      case_id: caseId,
      status,
      category,
      remarks,
      action,
      screenshot_viewed: screenshotViewed,
      capture_id: captureId,
      screenshot_sha256_echo: screenshotSha256Echo,
    },
    () => {
      const idx = mockStore.findIndex((c) => c.id === caseId);
      if (idx === -1) {
        throw new Error(`Case ${caseId} not found`);
      }
      if (status === "Confirmed") {
        if (!screenshotViewed) {
          throw new Error("H2: screenshot_viewed must be true before confirming a case");
        }
        const expectedSha = mockStore[idx].capture.screenshot_sha256;
        if (expectedSha && (!screenshotSha256Echo || screenshotSha256Echo.toLowerCase() !== expectedSha.toLowerCase())) {
          throw new Error("H2: EvidenceTampered — echoed screenshot_sha256 does not match stored capture hash");
        }
      }
      const updated: CaseRecord = {
        ...mockStore[idx],
        verification: {
          status,
          verified_category: category || null,
          reviewer_remarks: remarks,
          action_recommended: action,
          screenshot_viewed: screenshotViewed,
          capture_id: captureId,
          screenshot_sha256_echo: screenshotSha256Echo,
        },
      };
      mockStore[idx] = updated;
      return structuredClone(updated);
    }
  );
}

function computeRiskLevel(pct: number): RiskLevel {
  if (pct >= 80) return "Critical";
  if (pct >= 60) return "High";
  if (pct >= 35) return "Medium";
  return "Low";
}

export async function updateScoringWeights(weightsJson: string): Promise<void> {
  return callTauriWithFallback<void>(
    "update_scoring_weights",
    { weights_json: weightsJson },
    () => {
      try {
        const parsed = JSON.parse(weightsJson) as Record<string, number>;
        mockStore = mockStore.map((c) => {
          const updatedFlags = c.website_risk.website_red_flags.map((flag) => ({
            ...flag,
            weight:
              typeof parsed[flag.category] === "number"
                ? parsed[flag.category]
                : flag.weight,
          }));
          const rawTotal = updatedFlags.reduce((acc, f) => acc + f.weight, 0);
          const pct = Math.max(0, Math.min(100, rawTotal));
          return {
            ...c,
            website_risk: {
              ...c.website_risk,
              website_red_flags: updatedFlags,
              red_flag_percentage: pct,
              risk_level: computeRiskLevel(pct),
            },
          };
        });
      } catch {
        // Ignore malformed weight json in mock
      }
    }
  );
}

const QUALIFYING_ISSUING_RANKS = new Set([
  "DIG",
  "DEPUTY INSPECTOR GENERAL OF POLICE",
  "IG",
  "INSPECTOR GENERAL OF POLICE",
  "ADGP",
  "ADDITIONAL DIRECTOR GENERAL OF POLICE",
  "DGP",
  "DIRECTOR GENERAL OF POLICE",
]);

export async function generateNotice(
  caseId: string,
  format: "docx" | "pdf",
  officerRank?: string
): Promise<string> {
  return callTauriWithFallback<string>(
    "generate_notice",
    { case_id: caseId, format, officer_rank: officerRank ?? null },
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
      if (officerRank && !QUALIFYING_ISSUING_RANKS.has(officerRank.trim().toUpperCase())) {
        throw new Error(
          `H5: IssuingAuthorityRankInsufficient — rank '${officerRank}' is below DIG`
        );
      }
      return `%APPDATA%\\Kavalan\\notices\\Sec79_Notice_${found.complaint_id}.${format}`;
    }
  );
}

export async function exportCasesReport(
  format: "csv" | "xlsx"
): Promise<string> {
  return callTauriWithFallback<string>(
    "export_cases_report",
    { format },
    () => `%APPDATA%\\Kavalan\\exports\\kavalan_cases_report.${format}`
  );
}

export interface NotepadAgentResponse {
  reply: string;
  action_taken: string | null;
}

export async function askNotepadAgent(
  caseId: string | null,
  prompt: string
): Promise<NotepadAgentResponse> {
  return callTauriWithFallback<NotepadAgentResponse>(
    "ask_notepad_agent",
    { case_id: caseId, prompt },
    () => {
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
        };
      }

      if (lower.includes("risk") || lower.includes("flag") || lower.includes("why")) {
        const topFlags = target.website_risk.website_red_flags
          .map((f) => `${f.label} (+${f.weight})`)
          .join("; ");
        return {
          reply: `[System assessment — not verified] ${target.domain} scores ${target.website_risk.red_flag_percentage}% (${target.website_risk.risk_level}). Key signals: ${topFlags || "None"}.`,
          action_taken: null,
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
        };
      }

      if (lower.includes("notice") || lower.includes("79")) {
        if (target.verification.status !== "Confirmed") {
          return {
            reply: `Notice blocked by HITL gate: ${target.complaint_id} is currently "${target.verification.status}". Confirm the case on the Green Board first.`,
            action_taken: null,
          };
        }
        return {
          reply: `${target.complaint_id} is Confirmed (${target.verification.verified_category ?? target.website_risk.fraud_type}). Ready to draft Section 79(3)(b) DOCX/PDF from the board.`,
          action_taken: null,
        };
      }

      return {
        reply: `${target.complaint_id} (${target.domain}): ${target.website_risk.fraud_type} | Capture: ${target.capture.status} | Verification: ${target.verification.status}.`,
        action_taken: null,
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
