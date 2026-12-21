import { useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Globe,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type { CaseRecord } from "../types/kavalan";
import {
  askNotepadAgent,
  resolveUrlInspection,
  setNotepadOnline,
  type PendingUrlApproval,
  type SidecarCaptureRecord,
} from "../services/kavalanApi";

interface NotepadEntry {
  id: string;
  role: "officer" | "agent";
  text: string;
  capture?: SidecarCaptureRecord | null;
}

export type InternetPermissionDecision =
  | "allow_once"
  | "online"
  | "offline"
  | "cancel";

interface NotepadHudProps {
  activeCase: CaseRecord | null;
  offlineMode: boolean;
  onRequestInternetForPrompt?: (
    prompt: string,
    extractedUrl: string | null
  ) => Promise<InternetPermissionDecision>;
  onAnalyzeUrlFromChat?: (
    url: string,
    allowOnlineOnce: boolean
  ) => Promise<CaseRecord>;
}

const QUICK_PROMPTS = [
  "Why is this high risk?",
  "Show related infrastructure",
  "Can I draft Sec 79(3)(b) notice?",
];

export function NotepadHud({
  activeCase,
}: NotepadHudProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  // Requirement 2: "Online" toggle in the chat box, off at every startup.
  const [online, setOnline] = useState(false);
  const [pendingApproval, setPendingApproval] =
    useState<PendingUrlApproval | null>(null);
  const [entries, setEntries] = useState<NotepadEntry[]>([
    {
      id: "init-1",
      role: "agent",
      text: "Kavalan Notepad ready (Offline mode). Select a folder or ask about risk flags, correlated domains, or notice readiness.",
    },
  ]);

  const handleToggleOnline = async () => {
    if (sending) return;
    const next = !online;
    try {
      const updated = await setNotepadOnline(next);
      setOnline(updated);
      if (!updated) {
        setPendingApproval(null);
      }
    } catch (err) {
      setEntries((prev) => [
        ...prev,
        {
          id: `e-toggle-${Date.now()}`,
          role: "agent",
          text:
            err instanceof Error
              ? err.message
              : "Failed to update Online state.",
        },
      ]);
    }
  };

  const handleResolveInspection = async (allow: boolean) => {
    if (!pendingApproval || sending) return;
    const current = pendingApproval;
    setSending(true);
    try {
      const res = await resolveUrlInspection(current.approval_id, allow);
      setOnline(res.online_enabled);
      setPendingApproval(res.pending_inspection);
      setEntries((prev) => [
        ...prev,
        {
          id: `u-perm-${Date.now()}`,
          role: "officer",
          text: allow
            ? `Allow once: ${current.url}`
            : `Deny: ${current.url}`,
        },
        {
          id: `a-perm-${Date.now()}`,
          role: "agent",
          text: res.reply,
          capture: res.inspection_result,
        },
      ]);
    } catch (err) {
      setPendingApproval(null);
      setEntries((prev) => [
        ...prev,
        {
          id: `e-perm-${Date.now()}`,
          role: "agent",
          text:
            err instanceof Error
              ? err.message
              : "URL inspection failed or approval expired.",
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const submitPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

    // Requirement 4: sending a new message clears any prior pending approval.
    setPendingApproval(null);

    const userMsg: NotepadEntry = {
      id: `u-${Date.now()}`,
      role: "officer",
      text: trimmed,
    };
    setEntries((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const res = await askNotepadAgent(activeCase?.id ?? null, trimmed);
      setOnline(res.online_enabled);
      setPendingApproval(res.pending_inspection);
      setEntries((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "agent",
          text: res.reply,
          capture: res.inspection_result,
        },
      ]);
    } catch (err) {
      setEntries((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "agent",
          text: err instanceof Error ? err.message : "Agent unavailable.",
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <aside
      className={`notepad-hud ${collapsed ? "collapsed" : ""}`}
      aria-label="Investigator AI Notepad"
    >
      {/* Spiral binding / pad top */}
      <div className="notepad-binding">
        <div className="notepad-title">
          <Sparkles size={13} />
          <span>INVESTIGATOR NOTEPAD</span>
          <span className="notepad-ctx">
            {activeCase ? activeCase.complaint_id : "Desk Overview"}
          </span>
        </div>
        <div className="notepad-binding-actions">
          <button
            type="button"
            role="switch"
            aria-checked={online}
            className={`notepad-online-toggle ${online ? "is-online" : ""}`}
            onClick={() => void handleToggleOnline()}
            disabled={sending}
            title="Online inspection toggle (off at startup; Allow once enables for single approved URL)"
          >
            <Globe size={11} />
            <span>Online: {online ? "ON" : "OFF"}</span>
          </button>
          <button
            type="button"
            className="notepad-toggle"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand notepad" : "Collapse notepad"}
          >
            {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="notepad-sheet">
          <div className="notepad-margin-line" />

          <div className="notepad-messages">
            {entries.map((entry) => (
              <div key={entry.id} className="notepad-entry-wrap">
                <div
                  className={`notepad-line ${
                    entry.role === "officer" ? "line-officer" : "line-agent"
                  }`}
                >
                  <span className="line-prefix">
                    {entry.role === "officer" ? "IO:" : "AI:"}
                  </span>
                  <span>{entry.text}</span>
                </div>
                {entry.capture && (
                  <div className="notepad-capture-meta">
                    <div>
                      <strong>Outcome:</strong> {entry.capture.outcome} (HTTP{" "}
                      {entry.capture.http_status ?? "—"})
                    </div>
                    <div className="mono">
                      <strong>Final URL:</strong> {entry.capture.final_url}
                    </div>
                    {entry.capture.screenshot_sha256 && (
                      <div className="mono">
                        <strong>SHA-256:</strong>{" "}
                        {entry.capture.screenshot_sha256.slice(0, 24)}…
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {pendingApproval && (
              <div
                className="notepad-approval-card"
                role="alert"
                aria-label="URL Inspection Permission Request"
              >
                <div className="approval-head">
                  <ShieldAlert size={13} />
                  <span>Permission Required: inspect_url</span>
                </div>
                <div className="approval-url mono">{pendingApproval.url}</div>
                {pendingApproval.pii_warning && (
                  <div className="approval-pii-warn">
                    <AlertTriangle size={12} />
                    <span>{pendingApproval.pii_warning}</span>
                  </div>
                )}
                <div className="approval-actions">
                  <button
                    type="button"
                    className="btn-allow-once"
                    disabled={sending}
                    onClick={() => void handleResolveInspection(true)}
                  >
                    Allow once
                  </button>
                  <button
                    type="button"
                    className="btn-deny-url"
                    disabled={sending}
                    onClick={() => void handleResolveInspection(false)}
                  >
                    Deny
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="notepad-chips">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                className="notepad-chip"
                disabled={sending}
                onClick={() => void submitPrompt(q)}
              >
                {q}
              </button>
            ))}
          </div>

          <form
            className="notepad-form"
            onSubmit={(e) => {
              e.preventDefault();
              void submitPrompt(input);
            }}
          >
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submitPrompt(input);
                }
              }}
              placeholder="Ask local AI about risk, links, or Sec 79 notice... (Enter to send, Shift+Enter for new line)"
              aria-label="Ask Kavalan AI Notepad"
            />
            <button type="submit" disabled={sending || !input.trim()} aria-label="Send message">
              <Send size={15} />
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}
