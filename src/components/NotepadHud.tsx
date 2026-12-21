import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Send, Sparkles } from "lucide-react";
import type { CaseRecord } from "../types/kavalan";
import { askNotepadAgent } from "../services/kavalanApi";

interface NotepadEntry {
  id: string;
  role: "officer" | "agent";
  text: string;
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

const URL_IN_PROMPT_RE = /(https?:\/\/[^\s]+|\b(?:[a-z0-9-]+\.)+(?:com|in|org|net|gov|edu|io|co|xyz|top|icu|info|site|online|app|test|example)(?:\/[^\s]*)?\b)/i;
const ONLINE_INTENT_RE = /\b(scan|fetch|lookup|look up|whois|dns|live|internet|check online|browse|visit|open url|scrape|capture)\b/i;

const QUICK_PROMPTS = [
  "Why is this high risk?",
  "Show related infrastructure",
  "Can I draft Sec 79(3)(b) notice?",
];

export function NotepadHud({
  activeCase,
  offlineMode,
  onRequestInternetForPrompt,
  onAnalyzeUrlFromChat,
}: NotepadHudProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [entries, setEntries] = useState<NotepadEntry[]>([
    {
      id: "init-1",
      role: "agent",
      text: "Kavalan Notepad ready. Select a folder or ask about risk flags, correlated domains, or notice readiness.",
    },
  ]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries, sending, collapsed]);

  const submitPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

    const urlMatch = trimmed.match(URL_IN_PROMPT_RE);
    const extractedUrl = urlMatch ? urlMatch[1] : null;
    const needsInternet = Boolean(extractedUrl) || ONLINE_INTENT_RE.test(trimmed);

    let targetCaseId: string | null = activeCase?.id ?? null;

    if (offlineMode && needsInternet && onRequestInternetForPrompt) {
      const decision = await onRequestInternetForPrompt(trimmed, extractedUrl);
      if (decision === "cancel") {
        return;
      }
      if ((decision === "allow_once" || decision === "online") && extractedUrl && onAnalyzeUrlFromChat) {
        setEntries((prev) => [
          ...prev,
          { id: `u-${Date.now()}`, role: "officer", text: trimmed },
          {
            id: `s-${Date.now()}`,
            role: "agent",
            text: `Internet permission granted (${decision === "online" ? "Online Mode" : "One-Time"}). Scanning ${extractedUrl} passively...`,
          },
        ]);
        setInput("");
        setSending(true);
        try {
          const scanned = await onAnalyzeUrlFromChat(
            extractedUrl,
            decision === "allow_once"
          );
          targetCaseId = scanned.id;
          const res = await askNotepadAgent(targetCaseId, trimmed);
          setEntries((prev) => [
            ...prev,
            { id: `a-${Date.now()}`, role: "agent", text: res.reply },
          ]);
        } catch (err) {
          setEntries((prev) => [
            ...prev,
            {
              id: `e-${Date.now()}`,
              role: "agent",
              text: err instanceof Error ? err.message : "Live URL scan failed.",
            },
          ]);
        } finally {
          setSending(false);
        }
        return;
      }
    }

    const userMsg: NotepadEntry = {
      id: `u-${Date.now()}`,
      role: "officer",
      text: trimmed,
    };
    setEntries((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const res = await askNotepadAgent(targetCaseId, trimmed);
      setEntries((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "agent",
          text: res.reply,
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
        <button
          type="button"
          className="notepad-toggle"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? "Expand notepad" : "Collapse notepad"}
        >
          {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>

      {!collapsed && (
        <div className="notepad-sheet">
          <div className="notepad-margin-line" />

          <div className="notepad-messages">
            {entries.map((entry) => (
              <div
                key={entry.id}
                className={`notepad-line ${
                  entry.role === "officer" ? "line-officer" : "line-agent"
                }`}
              >
                <span className="line-prefix">
                  {entry.role === "officer" ? "IO:" : "AI:"}
                </span>
                <span>{entry.text}</span>
              </div>
            ))}
            {sending && (
              <div className="notepad-line line-agent">
                <span className="line-prefix">AI:</span>
                <span>Analyzing case evidence...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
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
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                activeCase
                  ? `Ask about ${activeCase.domain}...`
                  : "Ask Kavalan assistant..."
              }
              disabled={sending}
            />
            <button type="submit" disabled={sending || !input.trim()}>
              <Send size={13} />
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}
