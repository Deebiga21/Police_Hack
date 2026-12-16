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

let usingMockFallback = !isTauriRuntime();

export function isUsingMockBackend(): boolean {
  return usingMockFallback;
}

async function callTauriWithFallback<T>(
  command: string,
  args: Record<string, unknown>,
  fallback: () => T
): Promise<T> {
  if (!isTauriRuntime()) {
    usingMockFallback = true;
    return fallback();
  }
  try {
    const result = await invoke<T>(command, args);
    usingMockFallback = false;
    return result;
  } catch (err) {
    // Graceful fallback when running Tauri dev before Rust IPC commands are merged
    console.warn(`[kavalanApi] Falling back to mock for "${command}":`, err);
    usingMockFallback = true;
    return fallback();
  }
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

export async function ingestNcrpFile(filePath: string): Promise<CaseRecord[]> {
  return callTauriWithFallback<CaseRecord[]>(
    "ingest_ncrp_file",
    { file_path: filePath },
    () => {
      const nextNum = 44160 + mockStore.length;
      const fileName = filePath.split(/[/\\]/).pop() || "ncrp_export.csv";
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
  );
}

export async function addCaseByUrl(
  rawUrl: string,
  complaintId?: string,
  fraudType?: string
): Promise<CaseRecord[]> {
  return callTauriWithFallback<CaseRecord[]>(
    "add_case_url",
    { url: rawUrl, complaint_id: complaintId ?? null, fraud_type: fraudType ?? null },
    () => {
      const normalized = /^https?:\/\//i.test(rawUrl.trim())
        ? rawUrl.trim()
        : `https://${rawUrl.trim()}`;
      let host = normalized;
      try {
        host = new URL(normalized).hostname || normalized;
      } catch {
        host = normalized.replace(/^https?:\/\//i, "").split("/")[0];
      }
      const nextNum = 44200 + mockStore.length;
      const cid = complaintId?.trim() || `NCRP-2026-${nextNum}`;
      const newCase: CaseRecord = {
        ...structuredClone(MOCK_CASES[0]),
        id: `case-${Date.now().toString(36)}`,
        complaint_id: cid,
        raw_url: normalized,
        final_url: normalized,
        domain: host,
        indicators: {
          urls: [normalized],
          social_handles: [],
          telegram: [],
          whatsapp: [],
          emails: [],
          phones: [],
          upi_ids: [],
        },
        intel_status: "New",
        blacklist_status: "Suspected",
        blacklist_source: null,
        domain_intel: {
          ...structuredClone(MOCK_CASES[0].domain_intel),
          resolved_ips: ["198.51.100.99"],
        },
        payment_intel: {
          ...structuredClone(MOCK_CASES[0].payment_intel),
          upi_ids: [],
          payment_red_flags: [],
          payment_risk_score: 25,
        },
        website_risk: {
          ...structuredClone(MOCK_CASES[0].website_risk),
          website_type: fraudType?.trim() || "Suspected Cyber Fraud",
          fraud_type: fraudType?.trim() || "Suspected Phishing / Fraud",
          red_flag_percentage: 68,
          risk_level: "High",
        },
        related_domains: [],
        verification: {
          status: "Pending",
          verified_category: null,
          reviewer_remarks: "",
          action_recommended: "Verify",
        },
        narration_excerpt: `Added case ${cid} for URL ${normalized}.`,
      };
      mockStore = [newCase, ...mockStore];
      return structuredClone(mockStore);
    }
  );
}

export async function verifyCase(
  caseId: string,
  status: VerificationStatus,
  category: string,
  remarks: string,
  action: RecommendedAction
): Promise<CaseRecord> {
  return callTauriWithFallback<CaseRecord>(
    "verify_case",
    {
      case_id: caseId,
      status,
      category,
      remarks,
      action,
    },
    () => {
      const idx = mockStore.findIndex((c) => c.id === caseId);
      if (idx === -1) {
        throw new Error(`Case ${caseId} not found`);
      }
      const updated: CaseRecord = {
        ...mockStore[idx],
        verification: {
          status,
          verified_category: category || null,
          reviewer_remarks: remarks,
          action_recommended: action,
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

export async function generateNotice(
  caseId: string,
  format: "docx" | "pdf"
): Promise<string> {
  return callTauriWithFallback<string>(
    "generate_notice",
    { case_id: caseId, format },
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
