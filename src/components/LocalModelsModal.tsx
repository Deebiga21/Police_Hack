import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Cpu, Download, RefreshCw, X } from "lucide-react";
import {
  createKavalanQwenAlias,
  isTauriRuntime,
  pullOllamaModel,
  type OllamaModelsStatus,
  type OllamaPullProgress,
} from "../services/kavalanApi";

interface LocalModelsModalProps {
  isOpen: boolean;
  status: OllamaModelsStatus | null;
  checking: boolean;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}

const RECOMMENDED_MODELS = [
  {id:"gemma4:e4b",label:"gemma4:e4b",badge:"Default",desc:"Local complaint and website assessment"},
  {
    id: "qwen3:8b",
    label: "qwen3:8b",
    badge: "Optional",
    desc: "Auto-creates qwen3:8b-8k (8192 ctx) for Kavalan",
  },
  {
    id: "qwen3:4b",
    label: "qwen3:4b",
    badge: "Fast / Low VRAM",
    desc: "Lighter model for 4-6 GB GPUs",
  },
  {
    id: "phi4-mini",
    label: "phi4-mini",
    badge: "Ultra-Light",
    desc: "Compact CPU/laptop fallback",
  },
];

function formatBytes(bytes: number): string {
  if (!bytes) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

export function getOllamaBadgeText(
  status: OllamaModelsStatus | null,
  checking: boolean
): { text: string; tone: "ready" | "warn" | "off" } {
  if (checking && !status) return { text: "Starting...", tone: "warn" };
  if (!status || !status.ollama_up) return { text: "AI assistant offline", tone: "off" };
  const model = status.configured_model ?? "gemma4:e4b";
  if (status.models.some(m => m.name === model)) return {text: "Ready (" + model + ")", tone: "ready"};
  return { text: "Model Missing", tone: "warn" };
}

export function LocalModelsModal({
  isOpen,
  status,
  checking,
  onRefresh,
  onClose,
}: LocalModelsModalProps) {
  const [pulling, setPulling] = useState<string | null>(null);
  const [progress, setProgress] = useState<OllamaPullProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen<OllamaPullProgress>("ollama-pull-progress", (event) => {
      const p = event.payload;
      setProgress(p);
      if (p.error) {
        setErrorMsg(p.error);
        setPulling(null);
      } else if (p.done) {
        setPulling(null);
        void onRefresh();
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [onRefresh]);

  if (!isOpen) return null;

  const badge = getOllamaBadgeText(status, checking);

  const handleDownload = async (modelId: string) => {
    setErrorMsg(null);
    setPulling(modelId);
    setProgress({
      model: modelId,
      status: "starting pull...",
      total: 0,
      completed: 0,
      percent: 0,
      done: false,
    });
    try {
      await pullOllamaModel(modelId);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPulling(null);
    }
  };

  const handleCreateAlias = async () => {
    setErrorMsg(null);
    setPulling("qwen3:8b-8k");
    try {
      await createKavalanQwenAlias();
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPulling(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 520, maxWidth: "94vw" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Cpu size={16} />
            <h3>Local AI Models (Ollama 127.0.0.1:11434)</h3>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              className="ipc-pill"
              style={{
                borderColor:
                  badge.tone === "ready"
                    ? "#22c55e"
                    : badge.tone === "warn"
                    ? "#f59e0b"
                    : "#ef4444",
                color:
                  badge.tone === "ready"
                    ? "#86efac"
                    : badge.tone === "warn"
                    ? "#fde68a"
                    : "#fecaca",
              }}
            >
              {badge.text}
            </span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => void onRefresh()}
              title="Refresh models"
              aria-label="Refresh models"
            >
              <RefreshCw size={14} />
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {errorMsg && (
            <div
              className="dock-toast"
              role="alert"
              style={{
                borderColor: "#ef4444",
                color: "#fecaca",
                background: "rgba(127, 29, 29, 0.45)",
              }}
            >
              {errorMsg}
            </div>
          )}

          {progress && (
            <div className="dock-card" style={{ padding: "10px 12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 6 }}>
                <span>
                  <strong>{progress.model}</strong> — {progress.status}
                </span>
                <span className="mono">{progress.percent.toFixed(1)}%</span>
              </div>
              <div
                style={{
                  height: 6,
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.12)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${Math.max(2, progress.percent)}%`,
                    background: "#38bdf8",
                    transition: "width 150ms linear",
                  }}
                />
              </div>
            </div>
          )}

          {status?.ollama_up && status.has_qwen_base && !status.has_qwen_8k && (
            <button
              type="button"
              className="btn-hitl-save"
              disabled={pulling !== null}
              onClick={() => void handleCreateAlias()}
            >
              Create qwen3:8b-8k (8192 ctx) from installed qwen3:8b
            </button>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {RECOMMENDED_MODELS.map((m) => (
              <div
                key={m.id}
                className="dock-card"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 12px",
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <strong className="mono" style={{ fontSize: 13 }}>{m.label}</strong>
                    <span className="q-badge q-selected">{m.badge}</span>
                  </div>
                  <div style={{ fontSize: 12, opacity: 0.78 }}>{m.desc}</div>
                </div>
                <button
                  type="button"
                  className="btn-notice-gen"
                  disabled={pulling !== null || !status?.ollama_up}
                  onClick={() => void handleDownload(m.id)}
                >
                  <Download size={13} />
                  {pulling === m.id ? "Pulling..." : "Download"}
                </button>
              </div>
            ))}
          </div>

          <div style={{ fontSize: 12, opacity: 0.85 }}>
            <strong>Installed Local Models ({status?.models.length ?? 0}):</strong>{" "}
            {status?.models.length
              ? status.models.map((m) => `${m.name} (${formatBytes(m.size)})`).join(", ")
              : "None detected"}
          </div>
        </div>
      </div>
    </div>
  );
}
