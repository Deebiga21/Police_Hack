import { useState } from "react";
import { ChevronDown, ChevronUp, Send, Sparkles } from "lucide-react";
import type { CaseRecord } from "../types/kavalan";
import { askNotepadAgent } from "../services/kavalanApi";

interface NotepadEntry {
  id: string;
  role: "officer" | "agent";
  text: string;
}

interface NotepadHudProps {
  activeCase: CaseRecord | null;
}

const QUICK_PROMPTS = [
  "Why is this high risk?",
  "Show related infrastructure",
  "Can I draft Sec 79(3)(b) notice?",
];

export function NotepadHud({ activeCase }: NotepadHudProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [entries, setEntries] = useState<NotepadEntry[]>([
    {
      id: "init-1",
      role: "agent",
      text: "Kavalan Notepad ready. Select a folder or ask about risk flags, correlated domains, or notice readiness.",
    },
  ]);

  const submitPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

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
          </div>

          <div className="notepad-chips">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                className="notepad-chip"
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
