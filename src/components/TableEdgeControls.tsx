import { categoryLabel, captureLabel, hasCapture } from "../services/evidence";
import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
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
  Trash2,
  Upload,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { CaseRecord, RiskLevel } from "../types/kavalan";

export type RiskFilter = "All" | RiskLevel;

interface TableEdgeControlsProps {
  cases: CaseRecord[];
  allCases?: CaseRecord[];
  activeCaseId: string | null;
  activeFilter: RiskFilter;
  onFilterChange: (filter: RiskFilter) => void;
  onSelectCase: (caseItem: CaseRecord) => void;
  onViewEvidence?: (caseItem: CaseRecord) => void;
  onDeleteCase?: (caseId: string) => void;
  onIngestFile: (fileName: string, fileBytes?: number[]) => Promise<void>;
  onAnalyzeUrl: (url: string) => Promise<void>;
}

const FILTERS: Array<{ id: RiskFilter; label: string }> = [
  { id: "All", label: "All" },
  { id: "Critical", label: "Critical" },
  { id: "High", label: "High Risk" },
  { id: "Medium", label: "Medium" },
  { id: "Low", label: "Low" },
];

interface DossierSlot {
  key: string;
  caseItem: CaseRecord;
  isSubNode?: boolean;
  tabLabel: string;
  title: string;
  subtitle: string;
  line3: string;
  line4: string;
  icon: "search" | "globe" | "briefcase" | "doc";
  badgeKind: "shield" | "risk" | "alert" | "none";
  riskLabel?: string;
  xPct: number;
  yPct: number;
}

function computeTacticalSlotPositions(count: number): Array<[number, number]> {
  if (count === 0) return [];
  if (count === 1) return [[50, 50]];
  if (count === 2) return [[30, 50], [70, 50]];
  if (count === 3) return [[18, 52], [50, 38], [82, 52]];
  if (count === 4) return [[16, 30], [42, 62], [62, 30], [84, 62]];
  if (count === 5) return [[16, 28], [50, 28], [84, 28], [32, 72], [68, 72]];
  if (count === 6) {
    return [
      [14, 24],
      [39, 43],
      [63, 24],
      [87, 24],
      [19, 73],
      [63, 73],
    ];
  }
  // Dynamic staggered grid for 7+ cases (3 per row, vertically balanced)
  const cols = 3;
  const rows = Math.ceil(count / cols);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const itemsInRow = r === rows - 1 ? count - r * cols : cols;
    const xPct =
      itemsInRow === 1
        ? 50
        : 16 + (c / (itemsInRow - 1)) * 68;
    const stagger = itemsInRow >= 3 && c === 1 ? (r % 2 === 0 ? 4 : -4) : 0;
    const yPct = 100 / (rows * 2) + (r / rows) * 100 + stagger;
    out.push([xPct, yPct]);
  }
  return out;
}

export function TableEdgeControls({
  cases,
  allCases,
  activeCaseId,
  activeFilter,
  onFilterChange,
  onSelectCase,
  onViewEvidence,
  onDeleteCase,
  onIngestFile,
  onAnalyzeUrl,
}: TableEdgeControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ingesting, setIngesting] = useState(false);
  const [liveUrl, setLiveUrl] = useState("");
  const [scanningUrl, setScanningUrl] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [focusedSlotKey, setFocusedSlotKey] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [legendOpen, setLegendOpen] = useState(true);
  const panDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const clampZoom = (v: number) => Math.max(0.58, Math.min(1.65, Number(v.toFixed(2))));

  const handleBoardWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      setZoom((prev) => clampZoom(prev * factor));
    } else {
      setPan((prev) => ({ x: prev.x - e.deltaX * 0.7, y: prev.y - e.deltaY * 0.7 }));
    }
  };

  const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, article.tcf-card, .tcf-nav-controls, .tcf-legend-box")) {
      return;
    }
    panDragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = panDragRef.current;
    if (!d.active) return;
    setPan({
      x: d.origX + (e.clientX - d.startX),
      y: d.origY + (e.clientY - d.startY),
    });
  };

  const endBoardPan = () => {
    panDragRef.current.active = false;
  };

  const fitAllBoard = () => {
    setZoom(0.92);
    setPan({ x: 0, y: 0 });
  };

  const resetBoardView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setFocusedSlotKey(null);
  };

  const countSource = allCases ?? cases;
  const getFilterCount = (id: RiskFilter): number => {
    if (id === "All") return countSource.length;
    return countSource.filter(
      (c) => c.website_risk.risk_level === id && (id !== "Low" || hasCapture(c))
    ).length;
  };

  // Dynamically lay out ALL real cases (no 6-card cap) + linked infrastructure nodes
  // when fewer than 6 cases are shown under the "All" filter.
  const dossierSlots = useMemo<DossierSlot[]>(() => {
    const rawItems: Array<Omit<DossierSlot, "xPct" | "yPct">> = [];

    cases.forEach((c, idx) => {
      const isConfirmed = c.verification.status === "Confirmed";
      const risk = c.website_risk.risk_level;
      const riskPct = c.website_risk.red_flag_percentage;
      const assetCount =
        (c.capture.file_hashes?.length ?? 0) +
        (c.capture.screenshot_sha256 ? 1 : 0) +
        c.indicators.upi_ids.length +
        c.related_domains.length;

      rawItems.push({
        key: c.id,
        caseItem: c,
        tabLabel: `CASE FILE • ${c.complaint_id}`,
        title: c.domain,
        subtitle: categoryLabel(c),
        line3: `Risk Score: ${riskPct}%`,
        line4:
          assetCount > 0
            ? `Evidence: ${assetCount} Logged Assets`
            : `Status: ${c.verification.status === "Pending" ? "Pending Review" : c.verification.status}`,
        icon: idx === 0 ? "search" : risk === "Low" ? "doc" : "briefcase",
        badgeKind: isConfirmed
          ? "shield"
          : risk === "Low"
          ? "alert"
          : "risk",
        riskLabel: `${risk.toUpperCase()}`,
      });
    });

    if (activeFilter === "All" && rawItems.length < 6 && cases.length > 0) {
      const anchor = cases.find((c) => c.id === activeCaseId) ?? cases[0];
      const existingDomains = new Set(rawItems.map((s) => s.title));
      const linkedExtras = anchor.related_domains.filter(
        (r) => !existingDomains.has(r.domain)
      );

      for (const rel of linkedExtras) {
        if (rawItems.length >= 6) break;
        const isRedirect = rel.relation_type === "Redirect";
        rawItems.push({
          key: `linked:${anchor.id}:${rel.domain}`,
          caseItem: anchor,
          isSubNode: true,
          tabLabel: `LINKED • ${anchor.complaint_id}`,
          title: rel.domain,
          subtitle: `${rel.relation_type} (${rel.strength ?? "Medium"})`,
          line3: isRedirect ? "Redirect / Relay Endpoint" : "Shared Infrastructure",
          line4: `Status: ${isRedirect ? "Flagged" : "Linked"}`,
          icon: isRedirect ? "globe" : "briefcase",
          badgeKind: "risk",
          riskLabel: isRedirect ? "FLAGGED" : "LINKED",
        });
      }
    }

    const coords = computeTacticalSlotPositions(rawItems.length);
    return rawItems.map((item, idx) => ({
      ...item,
      xPct: coords[idx]?.[0] ?? 50,
      yPct: coords[idx]?.[1] ?? 50,
    }));
  }, [cases, activeFilter, activeCaseId]);

  const rowCount = Math.max(2, Math.ceil(dossierSlots.length / 3));
  const canvasHeightPx = Math.max(500, rowCount * 225);

  // Real tactical connection paths with meaningful relationship labels
  const connections = useMemo(() => {
    const pairs: Array<{
      from: DossierSlot;
      to: DossierSlot;
      dashed: boolean;
      label: string;
      color: string;
    }> = [];

    const classifyConn = (
      a: DossierSlot,
      b: DossierSlot
    ): { label: string; color: string; dashed: boolean } => {
      const sub = `${a.subtitle} ${b.subtitle}`.toLowerCase();
      if (sub.includes("redirect")) {
        return { label: "Redirect", color: "#c084fc", dashed: true };
      }
      if (sub.includes("shared ssl") || sub.includes("ssl")) {
        return { label: "Shared SSL", color: "#2dd4bf", dashed: false };
      }
      if (sub.includes("shared ns") || sub.includes("ns")) {
        return { label: "Shared NS", color: "#c5a059", dashed: true };
      }
      if (sub.includes("shared ip")) {
        return { label: "Shared IP", color: "#d4845a", dashed: false };
      }
      if (sub.includes("upi")) {
        return { label: "Shared UPI", color: "#f43f5e", dashed: false };
      }
      if (a.isSubNode || b.isSubNode) {
        return { label: "Shared Infra", color: "#c5a059", dashed: true };
      }
      return { label: "Case Link", color: "rgba(197, 160, 89, 0.72)", dashed: true };
    };

    for (let i = 0; i < dossierSlots.length - 1; i++) {
      const meta = classifyConn(dossierSlots[i], dossierSlots[i + 1]);
      pairs.push({
        from: dossierSlots[i],
        to: dossierSlots[i + 1],
        ...meta,
      });
    }
    if (dossierSlots.length >= 5) {
      const meta = classifyConn(dossierSlots[0], dossierSlots[4]);
      pairs.push({ from: dossierSlots[0], to: dossierSlots[4], ...meta });
    }
    if (dossierSlots.length >= 6) {
      const m1 = classifyConn(dossierSlots[1], dossierSlots[5]);
      pairs.push({ from: dossierSlots[1], to: dossierSlots[5], ...m1 });
      const m2 = classifyConn(dossierSlots[3], dossierSlots[5]);
      pairs.push({ from: dossierSlots[3], to: dossierSlots[5], ...m2 });
    }
    return pairs;
  }, [dossierSlots]);

  const activeHighlightKey =
    focusedSlotKey ??
    dossierSlots.find((s) => !s.isSubNode && s.caseItem.id === activeCaseId)?.key ??
    null;

  const connectedSlotKeys = useMemo(() => {
    const set = new Set<string>();
    if (!activeHighlightKey) return set;
    for (const c of connections) {
      if (c.from.key === activeHighlightKey) set.add(c.to.key);
      if (c.to.key === activeHighlightKey) set.add(c.from.key);
    }
    return set;
  }, [connections, activeHighlightKey]);

  const handleScanLiveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = liveUrl.trim();
    if (!trimmed) return;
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

  const renderSlotIcon = (icon: DossierSlot["icon"]) => {
    switch (icon) {
      case "search":
        return <Search size={14} />;
      case "globe":
        return <Globe size={14} />;
      case "doc":
        return <FileText size={14} />;
      case "briefcase":
      default:
        return <Briefcase size={14} />;
    }
  };

  return (
    <div className="tcf-root" aria-label="Tactical Case File Board">
      {/* Main Forest-Green Tactical Board Canvas (auto-expands vertically for 7+ cases) */}
      <div
        className="tcf-canvas"
        style={{ minHeight: `${canvasHeightPx}px` }}
        onWheel={handleBoardWheel}
        onPointerDown={handleBoardPointerDown}
        onPointerMove={handleBoardPointerMove}
        onPointerUp={endBoardPan}
        onPointerLeave={endBoardPan}
      >
        {/* Compact Visual Legend (Top-Left) */}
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
              <span><i className="dot muted" /> Linked Infra</span>
              <span><i className="line ip" /> Shared IP</span>
              <span><i className="line ssl" /> Shared SSL</span>
              <span><i className="line redir" /> Redirect</span>
              <span><i className="line ns" /> Shared NS</span>
              <span><i className="dot crit" /> Critical / High</span>
              <span><i className="dot med" /> Med / Low</span>
            </div>
          )}
        </div>

        {/* Smooth Board Navigation Controls (Top-Right) */}
        <div className="tcf-nav-controls" role="toolbar" aria-label="Case Board Navigation">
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
            title="Fit All Case Files"
            onClick={fitAllBoard}
          >
            <Maximize2 size={13} />
            <span>Fit All</span>
          </button>
          <button
            type="button"
            className="tcf-nav-btn labeled"
            title="Reset View"
            onClick={resetBoardView}
          >
            <RotateCcw size={13} />
            <span>Reset</span>
          </button>
        </div>

        <div
          className="tcf-stage-transform"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
        {/* Subtle forensic SVG overlay: grid, reticles, map pins, connections */}
        <svg
          className="tcf-svg-overlay"
          viewBox={`0 0 1200 ${canvasHeightPx}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {/* Ruler ticks */}
          {Array.from({ length: 19 }).map((_, i) => (
            <line
              key={`lt-${i}`}
              x1={10}
              y1={30 + i * 26}
              x2={i % 4 === 0 ? 22 : 16}
              y2={30 + i * 26}
              stroke="rgba(230,235,232,0.18)"
              strokeWidth="1"
            />
          ))}
          {Array.from({ length: 19 }).map((_, i) => (
            <line
              key={`rt-${i}`}
              x1={i % 4 === 0 ? 1178 : 1184}
              y1={30 + i * 26}
              x2={1190}
              y2={30 + i * 26}
              stroke="rgba(230,235,232,0.18)"
              strokeWidth="1"
            />
          ))}

          {/* Alignment crosshairs (+) */}
          {[
            [330, 88],
            [610, 265],
            [920, 74],
            [1110, 440],
          ].map(([cx, cy], idx) => (
            <g key={`pl-${idx}`} stroke="rgba(230,235,232,0.2)" strokeWidth="1.2">
              <line x1={cx - 8} y1={cy} x2={cx + 8} y2={cy} />
              <line x1={cx} y1={cy - 8} x2={cx} y2={cy + 8} />
            </g>
          ))}

          {/* Faint Compass Reticle (bottom-right) */}
          <g transform="translate(1035, 365)" stroke="rgba(230,235,232,0.13)" fill="none">
            <circle cx="0" cy="0" r="46" strokeWidth="1" />
            <circle cx="0" cy="0" r="28" strokeWidth="1" strokeDasharray="4 4" />
            <line x1="-58" y1="0" x2="58" y2="0" strokeWidth="1" />
            <line x1="0" y1="-58" x2="0" y2="58" strokeWidth="1" />
          </g>

          {/* Subtle Forensic Connection Lines with Relationship Labels */}
          {connections.map((conn, idx) => {
            const x1 = (conn.from.xPct / 100) * 1200;
            const y1 = (conn.from.yPct / 100) * canvasHeightPx;
            const x2 = (conn.to.xPct / 100) * 1200;
            const y2 = (conn.to.yPct / 100) * canvasHeightPx;
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2 + (conn.dashed ? 34 : -22);
            const lx = (x1 + x2 + 2 * mx) / 4;
            const ly = (y1 + y2 + 2 * my) / 4;
            const d = `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;
            const isConnActive =
              activeHighlightKey === conn.from.key ||
              activeHighlightKey === conn.to.key;
            const pillW = Math.max(66, conn.label.length * 6.4 + 14);
            return (
              <g
                key={`c-${idx}`}
                opacity={activeHighlightKey && !isConnActive ? 0.36 : 1}
              >
                <path
                  d={d}
                  fill="none"
                  stroke={isConnActive ? "#e6c980" : conn.color}
                  strokeWidth={isConnActive ? 2.2 : conn.dashed ? 1.5 : 1.8}
                  strokeDasharray={conn.dashed ? "5 5" : undefined}
                />
                <circle
                  cx={lx}
                  cy={ly}
                  r="3.5"
                  fill="#132620"
                  stroke={isConnActive ? "#e6c980" : conn.color}
                  strokeWidth="1.4"
                />
                <rect
                  x={lx - pillW / 2}
                  y={ly - 18}
                  width={pillW}
                  height={16}
                  rx="4"
                  fill="#132620"
                  stroke={isConnActive ? "#e6c980" : conn.color}
                  strokeWidth="0.9"
                />
                <text
                  x={lx}
                  y={ly - 7}
                  textAnchor="middle"
                  fill="#e6ebe8"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="Inter, system-ui, sans-serif"
                >
                  {conn.label}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Interconnected Folder-Tab Dossier Cards */}
        <div className="tcf-cards-layer" style={{ minHeight: `${canvasHeightPx}px` }}>
          {dossierSlots.map((slot) => {
            const isSelected = activeHighlightKey === slot.key;
            const isConnected = connectedSlotKeys.has(slot.key);
            return (
              <article
                key={slot.key}
                className={[
                  "tcf-card",
                  isSelected ? "is-selected" : "",
                  isConnected ? "is-connected" : "",
                  slot.isSubNode ? "is-subnode" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{
                  left: `${slot.xPct}%`,
                  top: `${slot.yPct}%`,
                }}
                onClick={() => setFocusedSlotKey(slot.key)}
              >
                {/* Brass Folder Tab */}
                <div className="tcf-card-tab" aria-hidden="true" />

                <div className="tcf-card-inner">
                  <div className="tcf-card-head">
                    <span className="tcf-card-icon">
                      {renderSlotIcon(slot.icon)}
                    </span>
                    <span className="tcf-card-tab-text mono">
                      {slot.tabLabel}
                    </span>
                    <span className="tcf-card-badge-slot">
                      {slot.badgeKind === "shield" && (
                        <ShieldCheck size={16} color="#c5a059" />
                      )}
                      {slot.badgeKind === "risk" && (
                        <span className="tcf-terracotta-chip">
                          {slot.riskLabel ?? "FLAGGED"}
                        </span>
                      )}
                      {slot.badgeKind === "alert" && (
                        <AlertTriangle size={15} color="#c5a059" />
                      )}
                    </span>
                  </div>

                  <div className="tcf-card-domain">{slot.title}</div>
                  <div className="tcf-card-sub">{slot.subtitle}</div>
                  <div className="tcf-card-meta">{slot.line3}</div>
                  <div className="tcf-card-meta-row">
                    <span>{slot.line4}</span>
                    <div className="tcf-card-actions">
                      {onViewEvidence && (
                        <button
                          type="button"
                          className="tcf-mini-icon-btn"
                          title="Open Evidence & Legal Actions"
                          aria-label={`View evidence for ${slot.title}`}
                          onClick={() => onViewEvidence(slot.caseItem)}
                        >
                          <ExternalLink size={12} />
                        </button>
                      )}
                      {slot.isSubNode && (
                        <span className="tcf-mini-icon-btn" title="Linked indicator">
                          <Link2 size={12} />
                        </span>
                      )}
                      {!slot.isSubNode && slot.badgeKind === "alert" && (
                        <button
                          type="button"
                          className="tcf-mini-icon-btn"
                          title="Ingest NCRP file"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <Upload size={12} />
                        </button>
                      )}
                      {!slot.isSubNode && onDeleteCase && (
                        <button
                          type="button"
                          className="tcf-mini-icon-btn tcf-delete-btn"
                          title={`Remove ${slot.caseItem.complaint_id} from queue`}
                          aria-label={`Delete case ${slot.caseItem.complaint_id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteCase(slot.caseItem.id);
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                      {slot.isSubNode && (
                        <span className="tcf-mini-icon-btn muted" title="Read-only linked node">
                          <Trash2 size={11} />
                        </span>
                      )}
                      <button
                        type="button"
                        className="tcf-open-arrow"
                        title={`Open ${slot.caseItem.complaint_id}`}
                        aria-label={`Open ${slot.caseItem.complaint_id}`}
                        onClick={() => onSelectCase(slot.caseItem)}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}

          {dossierSlots.length === 0 && (
            <div className="tcf-empty">
              <AlertCircle size={18} />
              <span>No cases match this risk filter.</span>
            </div>
          )}
        </div>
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
              {cases[0] ?? countSource[0]
                ? ` · ${
                    hasCapture(cases[0] ?? countSource[0])
                      ? "Ready"
                      : captureLabel(cases[0] ?? countSource[0])
                  }`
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
          accept=".csv,.xlsx,.xls"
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
