import { categoryLabel, captureLabel, hasCapture } from "../services/evidence";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Briefcase,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Layers,
  Link2,
  Maximize2,
  RotateCcw,
  Search,
  ShieldCheck,
  Upload,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { CaseRecord, RiskLevel } from "../types/kavalan";
import { CaseRoadScene, type CaseRoadStop } from "./CaseRoadScene";
import "./CaseRoad.css";

export type RiskFilter = "All" | "Partial" | RiskLevel;

interface TableEdgeControlsProps {
  cases: CaseRecord[];
  allCases?: CaseRecord[];
  activeCaseId: string | null;
  activeFilter: RiskFilter;
  onFilterChange: (filter: RiskFilter) => void;
  onSelectCase: (caseItem: CaseRecord) => void;
  onViewEvidence?: (caseItem: CaseRecord) => void;
  onIngestFile: (fileName: string, fileBytes?: number[]) => Promise<void>;
  onAnalyzeUrl: (url: string) => Promise<void>;
}

const FILTERS: Array<{ id: RiskFilter; label: string }> = [
  { id: "All", label: "All" },
  { id: "Critical", label: "Critical" },
  { id: "High", label: "High Risk" },
  { id: "Medium", label: "Medium" },
  { id: "Low", label: "Low" },
  { id: "Partial", label: "Partial" },
];

const STOP_SPACING_WORLD = 4.9;
const STOP_SPACING_PX = 332;
const HOVER_DEBOUNCE_MS = 150;

function getCaseSortDate(c: CaseRecord): string {
  return c.domain_intel.created_at || c.capture.captured_at || "";
}

function formatShortDate(raw: string): string {
  if (!raw) return "Unknown";
  return raw.slice(0, 10);
}

function getRelationStyle(relType: string): {
  label: string;
  color: string;
  dashed: boolean;
} {
  const r = relType.toLowerCase();
  if (r.includes("shared ip")) {
    return { label: "Shared IP", color: "#d4845a", dashed: false };
  }
  if (r.includes("shared ssl") || r.includes("ssl") || r.includes("tls")) {
    return { label: "Shared SSL", color: "#2dd4bf", dashed: false };
  }
  if (r.includes("redirect")) {
    return { label: "Redirect", color: "#c084fc", dashed: true };
  }
  if (r.includes("shared ns") || r.includes("nameserver")) {
    return { label: "Shared NS", color: "#c5a059", dashed: true };
  }
  return { label: relType || "Case Link", color: "#c5a059", dashed: true };
}

export function TableEdgeControls({
  cases,
  allCases,
  activeCaseId,
  activeFilter,
  onFilterChange,
  onSelectCase,
  onViewEvidence,
  onIngestFile,
  onAnalyzeUrl,
}: TableEdgeControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const prevCaseIdsRef = useRef<Set<string>>(new Set());

  const [ingesting, setIngesting] = useState(false);
  const [liveUrl, setLiveUrl] = useState("");
  const [scanningUrl, setScanningUrl] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [targetStopId, setTargetStopId] = useState<string | null>(null);
  const [arrivedStopId, setArrivedStopId] = useState<string | null>(null);
  const [isPointerOnStop, setIsPointerOnStop] = useState<string | null>(null);
  const [newlyAddedId, setNewlyAddedId] = useState<string | null>(null);

  const panDragRef = useRef<{
    active: boolean;
    startX: number;
    origPanX: number;
  }>({ active: false, startX: 0, origPanX: 0 });

  // Deduplicate by case id/domain and order oldest → newest, tie-break by complaint_id
  const orderedCases = useMemo(() => {
    const source = cases;
    const seen = new Set<string>();
    const unique: CaseRecord[] = [];
    for (const c of source) {
      const key = `${c.id}|${c.complaint_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(c);
    }
    return unique.sort((a, b) => {
      const da = getCaseSortDate(a);
      const db = getCaseSortDate(b);
      if (da !== db) return da.localeCompare(db);
      return a.complaint_id.localeCompare(b.complaint_id);
    });
  }, [allCases, cases]);

  const countSource = allCases ?? orderedCases;
  const getFilterCount = (id: RiskFilter): number => {
    if (id === "Partial") return countSource.filter(c=>!hasCapture(c)).length;
    if (id === "All") return countSource.length;
    return countSource.filter(
      (c) => c.website_risk.risk_level === id && (id !== "Low" || hasCapture(c))
    ).length;
  };

  const matchesFilter = (c: CaseRecord): boolean => {
    if (activeFilter === "Partial") return !hasCapture(c);
    if (activeFilter === "All") return true;
    return (
      c.website_risk.risk_level === activeFilter &&
      (activeFilter !== "Low" || hasCapture(c))
    );
  };

  // Detect newly added case to trigger rise-in animation & drive car to it
  useEffect(() => {
    const prev = prevCaseIdsRef.current;
    if (prev.size > 0) {
      const added = orderedCases.find((c) => !prev.has(c.id));
      if (added) {
        setNewlyAddedId(added.id);
        setTargetStopId(added.id);
        const idx = orderedCases.findIndex((c) => c.id === added.id);
        const centerOffset = (idx - (orderedCases.length - 1) / 2) * STOP_SPACING_PX;
        setPanX(-centerOffset);
        window.setTimeout(() => setNewlyAddedId((cur) => (cur === added.id ? null : cur)), 1400);
      }
    }
    prevCaseIdsRef.current = new Set(orderedCases.map((c) => c.id));
  }, [orderedCases]);

  // Road coordinates: centered around 0
  const roadStops = useMemo<CaseRoadStop[]>(() => {
    const n = orderedCases.length;
    return orderedCases.map((c, idx) => ({
      id: c.id,
      x: (idx - (n - 1) / 2) * STOP_SPACING_WORLD,
      side: idx % 2 === 0 ? "above" : "below",
      isDimmed: !matchesFilter(c),
      isSelected: c.id === activeCaseId,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderedCases, activeFilter, activeCaseId]);

  const roadLength = Math.max(14, orderedCases.length * STOP_SPACING_WORLD + 8);
  const cameraWorldX = -panX * (STOP_SPACING_WORLD / STOP_SPACING_PX);

  const maxPanPx = Math.max(240, (orderedCases.length * STOP_SPACING_PX) / 2 + 180);
  const clampPan = (v: number) => Math.max(-maxPanPx, Math.min(maxPanPx, v));
  const clampZoom = (v: number) => Math.max(0.85, Math.min(1.18, Number(v.toFixed(2))));

  // Debounced hover/focus drives the patrol car smoothly without jitter
  const scheduleCarTarget = useCallback((stopId: string) => {
    setIsPointerOnStop(stopId);
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
    }
    hoverTimerRef.current = window.setTimeout(() => {
      setTargetStopId(stopId);
    }, HOVER_DEBOUNCE_MS);
  }, []);

  const clearHover = useCallback((stopId: string) => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setIsPointerOnStop((cur) => (cur === stopId ? null : cur));
  }, []);

  const handleCarArrive = useCallback((stopId: string) => {
    setArrivedStopId(stopId);
  }, []);

  const handleCarDepart = useCallback(() => {
    setArrivedStopId(null);
  }, []);

  // Show linked domains only AFTER the car has arrived at the stop & pointer is on it (or it's selected)
  const activeLinkedStop = useMemo(() => {
    const id = arrivedStopId;
    if (!id) return null;
    if (isPointerOnStop && isPointerOnStop !== id) return null;
    return orderedCases.find((c) => c.id === id) ?? null;
  }, [arrivedStopId, isPointerOnStop, orderedCases]);

  const linkedMainCaseIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeLinkedStop) return set;
    const relDomains = new Set(activeLinkedStop.related_domains.map((r) => r.domain));
    for (const c of orderedCases) {
      if (c.id !== activeLinkedStop.id && relDomains.has(c.domain)) {
        set.add(c.id);
      }
    }
    return set;
  }, [activeLinkedStop, orderedCases]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey) {
      setZoom((z) => clampZoom(z * (e.deltaY < 0 ? 1.09 : 0.92)));
    } else {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      setPanX((p) => clampPan(p - delta * 0.95));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, article.cr-card, .cr-linked-card, .tcf-nav-controls, .tcf-legend-box")) {
      return;
    }
    panDragRef.current = {
      active: true,
      startX: e.clientX,
      origPanX: panX,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = panDragRef.current;
    if (!d.active) return;
    setPanX(clampPan(d.origPanX + (e.clientX - d.startX)));
  };

  const endPan = () => {
    panDragRef.current.active = false;
  };

  const handleFitAll = () => {
    const w = stageRef.current?.clientWidth ?? 1100;
    const needed = Math.max(400, orderedCases.length * STOP_SPACING_PX + 120);
    setZoom(clampZoom(Math.min(1, w / needed)));
    setPanX(0);
  };

  const handleResetView = () => {
    setZoom(1);
    setPanX(0);
  };

  const handleScanLiveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = liveUrl.trim();
    if (!trimmed) return;
    // Duplicate guard
    if (orderedCases.some((c) => c.raw_url === trimmed || c.domain === trimmed)) {
      setIngestError(`Duplicate skipped: "${trimmed}" is already on the Case Road.`);
      return;
    }
    setScanningUrl(true);
    setIngestError(null);
    try {
      await onAnalyzeUrl(trimmed);
      setLiveUrl("");
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanningUrl(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIngesting(true);
    setIngestError(null);
    try {
      const lower = file.name.toLowerCase();
      if (!lower.endsWith(".csv") && !lower.endsWith(".xlsx")) {
        throw new Error("Only .csv and .xlsx NCRP exports are supported.");
      }
      if (file.size > 10 * 1024 * 1024) {
        throw new Error("File exceeds the 10 MB NCRP ingestion safety limit.");
      }
      const buf = await file.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buf));
      await onIngestFile(file.name, bytes);
    } catch (err) {
      setIngestError(
        err instanceof Error
          ? err.message
          : typeof err === "string"
          ? err
          : "Failed to ingest NCRP file"
      );
    } finally {
      setIngesting(false);
      e.target.value = "";
    }
  };

  const leadCase = orderedCases[0];

  return (
    <div className="cr-root" aria-label="Case Road Timeline">
      {/* Main 2.5D Isometric Case Road Stage */}
      <div
        ref={stageRef}
        className="cr-stage"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPan}
        onPointerLeave={endPan}
      >
        {/* Real Three.js 2.5D Orthographic Road & Patrol Police Car */}
        <div className="cr-canvas-layer">
          <CaseRoadScene
            stops={roadStops}
            roadLength={roadLength}
            targetStopId={targetStopId}
            cameraX={cameraWorldX}
            zoom={zoom}
            arrivedVersion={0}
            onCarArrive={handleCarArrive}
            onCarDepart={handleCarDepart}
          />
        </div>

        {/* Compact Legend (Top-Left) */}
        <div className={`tcf-legend-box ${legendOpen ? "open" : "closed"}`}>
          <button
            type="button"
            className="tcf-legend-toggle"
            onClick={() => setLegendOpen((v) => !v)}
          >
            <Layers size={13} />
            <span>Legend</span>
          </button>
          {legendOpen && (
            <div className="tcf-legend-items">
              <span><i className="dot brass" /> Main Case</span>
              <span><i className="dot muted" /> Linked Domain</span>
              <span><i className="line ip" /> Shared IP</span>
              <span><i className="line ssl" /> Shared SSL</span>
              <span><i className="line redir" /> Redirect</span>
              <span><i className="line ns" /> Shared NS</span>
              <span><i className="dot crit" /> Critical / High</span>
              <span><i className="dot med" /> Med / Low</span>
            </div>
          )}
        </div>

        {/* Road Navigation Controls (Top-Right) */}
        <div className="tcf-nav-controls" role="toolbar" aria-label="Case Road Navigation">
          <button
            type="button"
            className="tcf-nav-btn"
            title="Zoom Out"
            aria-label="Zoom Out"
            onClick={() => setZoom((z) => clampZoom(z * 0.86))}
          >
            <ZoomOut size={14} />
          </button>
          <span className="tcf-zoom-pct mono">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="tcf-nav-btn"
            title="Zoom In"
            aria-label="Zoom In"
            onClick={() => setZoom((z) => clampZoom(z * 1.15))}
          >
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            className="tcf-nav-btn labeled"
            title="Fit All Cases on Road"
            onClick={handleFitAll}
          >
            <Maximize2 size={13} />
            <span>Fit All</span>
          </button>
          <button
            type="button"
            className="tcf-nav-btn labeled"
            title="Reset View"
            onClick={handleResetView}
          >
            <RotateCcw size={13} />
            <span>Reset</span>
          </button>
        </div>

        {/* Crisp HTML Folder-Tab Cards Alternating Above / Below the Road */}
        <div
          className="cr-overlay-track"
          style={{
            transform: `translateX(${panX}px) scale(${zoom})`,
          }}
        >
          {orderedCases.length === 0 && (
            <div className="cr-empty-road">
              <FolderOpen size={24} color="#c5a059" />
              <div>
                <strong>The Case Road is empty</strong>
                <p>Use Scan &amp; Analyze or Bulk Ingest NCRP Cases below to place your first case on the timeline.</p>
              </div>
            </div>
          )}

          {orderedCases.map((c, idx) => {
            const side: "above" | "below" = idx % 2 === 0 ? "above" : "below";
            const xPx = (idx - (orderedCases.length - 1) / 2) * STOP_SPACING_PX;
            const isDimmed = !matchesFilter(c);
            const isSelected = c.id === activeCaseId;
            const isLinkedMatch = linkedMainCaseIds.has(c.id);
            const isArrived = arrivedStopId === c.id;
            const isNew = newlyAddedId === c.id;
            const isConfirmed = c.verification.status === "Confirmed";
            const risk = c.website_risk.risk_level;
            const riskPct = c.website_risk.red_flag_percentage;

            const showLinked =
              isArrived &&
              activeLinkedStop?.id === c.id &&
              c.related_domains.length > 0 &&
              (isPointerOnStop === c.id || isSelected);

            return (
              <div
                key={c.id}
                className={`cr-stop cr-${side} ${isDimmed ? "is-dimmed" : ""} ${
                  isNew ? "is-rising" : ""
                }`}
                style={{ transform: `translateX(${xPx}px)` }}
                onMouseEnter={() => scheduleCarTarget(c.id)}
                onMouseLeave={() => clearHover(c.id)}
              >
                {/* Connector line & date marker */}
                <div className="cr-stem" />
                <div className="cr-date-marker mono">
                  {formatShortDate(getCaseSortDate(c))}
                </div>

                {/* Folder-Tab Case Card — alternate green & light along the same side/path */}
                <article
                  tabIndex={0}
                  className={[
                    "cr-card",
                    Math.floor(idx / 2) % 2 === 0 ? "is-theme-green" : "is-theme-light",
                    isSelected ? "is-selected" : "",
                    isArrived ? "is-arrived" : "",
                    isLinkedMatch ? "is-linked-match" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onFocus={() => scheduleCarTarget(c.id)}
                  onBlur={() => clearHover(c.id)}
                  onClick={() => {
                    setTargetStopId(c.id);
                    onSelectCase(c);
                  }}
                >
                  <div className="cr-folder-back" aria-hidden="true" />
                  <div className="cr-folder-sheets" aria-hidden="true">
                    <span className="cr-sheet-back" />
                    <span className="cr-sheet-front" />
                  </div>
                  <div className="tcf-card-tab cr-file-tab">
                    <FolderOpen size={11} />
                    <span className="mono">{c.complaint_id}</span>
                  </div>
                  <div className="tcf-card-inner cr-file-body">
                    <div className="tcf-card-head">
                      <span className="tcf-card-icon">
                        {idx === 0 ? (
                          <Search size={14} />
                        ) : risk === "Low" ? (
                          <FileText size={14} />
                        ) : (
                          <Briefcase size={14} />
                        )}
                      </span>
                      <span className="tcf-card-tab-text">
                        CASE FILE
                      </span>
                      <span className="tcf-card-badge-slot">
                        {isConfirmed ? (
                          <ShieldCheck size={16} color="#b58d3d" />
                        ) : risk === "Low" ? (
                          <AlertTriangle size={15} color="#b58d3d" />
                        ) : (
                          <span className="tcf-terracotta-chip">{risk}</span>
                        )}
                      </span>
                    </div>

                    <div className="tcf-card-domain">{c.domain}</div>
                    <div className="tcf-card-sub">{categoryLabel(c)}</div>

                    <div className="tcf-card-meta-row cr-clean-footer">
                      <strong className="cr-risk-inline">{riskPct}% Risk</strong>
                      <div className="tcf-card-actions">
                        {onViewEvidence && (
                          <button
                            type="button"
                            className="tcf-mini-icon-btn"
                            title="Open Evidence & Legal Actions"
                            aria-label={`View evidence for ${c.complaint_id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onViewEvidence(c);
                            }}
                          >
                            <ExternalLink size={12} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="tcf-mini-icon-btn"
                          title="Ingest NCRP file"
                          aria-label="Upload NCRP export"
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                        >
                          <Upload size={12} />
                        </button>
                        <button
                          type="button"
                          className="tcf-open-arrow"
                          title={`Open ${c.complaint_id}`}
                          aria-label={`Open ${c.complaint_id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setTargetStopId(c.id);
                            onSelectCase(c);
                          }}
                        >
                          <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>

                {/* Linked Domains — revealed ONLY after the police car arrives */}
                {showLinked && (
                  <div
                    className={`cr-linked-tray cr-linked-${side}`}
                    onMouseEnter={() => setIsPointerOnStop(c.id)}
                  >
                    {c.related_domains.slice(0, 4).map((rel, rIdx) => {
                      const style = getRelationStyle(rel.relation_type);
                      return (
                        <div
                          key={`${rel.domain}-${rIdx}`}
                          className="cr-linked-card"
                          style={{ borderColor: style.color }}
                        >
                          <span
                            className={`cr-linked-pill ${style.dashed ? "dashed" : ""}`}
                            style={{ borderColor: style.color, color: style.color }}
                          >
                            {style.label}
                          </span>
                          <div className="cr-linked-row">
                            <Globe size={12} color={style.color} />
                            <span className="mono">{rel.domain}</span>
                            <Link2 size={11} color="#9db0a9" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Broad Dark Tactical Bottom Panel Bar (#163025) */}
      <div className="tcf-bottom-panel">
        <div className="tcf-bp-top">
          <div className="tcf-filter-row" role="tablist" aria-label="Filter cases by risk level">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={activeFilter === f.id}
                className={`tcf-filter-pill ${activeFilter === f.id ? "active" : ""}`}
                onClick={() => onFilterChange(f.id)}
              >
                {f.label} ({getFilterCount(f.id)})
              </button>
            ))}
          </div>

          <form
            className="tcf-scan-form"
            onSubmit={(e) => void handleScanLiveUrl(e)}
          >
            <Search size={14} />
            <input
              type="text"
              value={liveUrl}
              onChange={(e) => setLiveUrl(e.target.value)}
              placeholder="Scan live target URL (https://...)"
              aria-label="Scan live suspect URL"
              disabled={scanningUrl}
            />
            <button
              type="submit"
              className="tcf-scan-btn"
              disabled={scanningUrl || !liveUrl.trim()}
            >
              <Zap size={13} />
              <span>{scanningUrl ? "Scanning..." : "Scan & Analyze"}</span>
            </button>
          </form>

          <div className="tcf-bp-status">
            <FolderOpen size={13} />
            <span>
              {countSource.length} Active Cases
              {leadCase
                ? ` · ${hasCapture(leadCase) ? "Ready" : captureLabel(leadCase)}`
                : ""}
            </span>
          </div>
        </div>

        {ingestError && (
          <div className="tcf-err-note" role="alert">
            {ingestError}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx"
          style={{ display: "none" }}
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="tcf-wide-ingest-btn"
          disabled={ingesting}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={15} />
          <span>
            {ingesting
              ? "Ingesting NCRP File..."
              : "Bulk Ingest NCRP Cases (CSV / XLSX)"}
          </span>
        </button>
      </div>
    </div>
  );
}
