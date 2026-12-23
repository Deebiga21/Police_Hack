import { relatedCases, graphLinks, searchCases } from "./services/relationships";
import { captureLabel, hasCapture } from "./services/evidence";
import { useEffect, useMemo, useState } from "react";
import { Download, ShieldAlert, Wifi, WifiOff, X } from "lucide-react";
import type {
  CaseRecord,
  RecommendedAction,
  RedFlagCategory,
  VerificationStatus,
} from "./types/kavalan";
import {
  analyzeSingleUrl,
  exportCasesReport,
  generateNotice,
  getNetworkMode,
  ingestNcrpFile,
  ingestNcrpUpload,
  isUsingMockBackend,
  listCases,
  listOllamaModels,
  setNetworkMode,
  updateScoringWeights,
  verifyCase,
  type OllamaModelsStatus,
  type VerifyCaseHitlOptions,
} from "./services/kavalanApi";
import { LocalModelsModal } from "./components/LocalModelsModal";
import { InvestigationScene } from "./three/InvestigationScene";
import type { RoomViewpoint } from "./types/investigationRoom";
import { TopBar, type HudPanelTab } from "./components/TopBar";
import {
  TableEdgeControls,
  type RiskFilter,
} from "./components/TableEdgeControls";
import { BoardPinboard } from "./components/BoardPinboard";
import { CorrelationGraph } from "./components/CorrelationGraph";
import {
  NotepadHud,
  type InternetPermissionDecision,
} from "./components/NotepadHud";

interface PendingInternetPermission {
  title: string;
  detail: string;
  resolve: (decision: InternetPermissionDecision) => void;
}
import "./App.css";

export function App() {
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("All");
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [viewpoint, setViewpoint] = useState<RoomViewpoint>("room");
  const [activeTab, setActiveTab] = useState<HudPanelTab>("table");
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [mockMode, setMockMode] = useState<boolean>(isUsingMockBackend());
  const [offlineMode, setOfflineMode] = useState<boolean>(true);
  const [pendingPermission, setPendingPermission] =
    useState<PendingInternetPermission | null>(null);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaModelsStatus | null>(null);
  const [ollamaChecking, setOllamaChecking] = useState<boolean>(true);
  const [modelsOpen, setModelsOpen] = useState<boolean>(false);

  const refreshOllama = async () => {
    setOllamaChecking(true);
    try {
      const s = await listOllamaModels();
      setOllamaStatus(s);
    } finally {
      setOllamaChecking(false);
    }
  };

  useEffect(() => {
    void listCases().then((loaded) => {
      setCases(loaded);
      if (loaded.length > 0) {
        setActiveCaseId((prev) => prev ?? loaded[0].id);
      }
      setMockMode(isUsingMockBackend());
    });
    void getNetworkMode()
      .then((mode) => setOfflineMode(mode))
      .catch(() => {});
    void refreshOllama();
    const timer = setTimeout(() => {
      void getNetworkMode()
      .then((mode) => setOfflineMode(mode))
      .catch(() => {});
    void refreshOllama();
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  const filteredCases = useMemo(() => {
    const results = searchCases(cases, query);
    if (riskFilter === "All") return results;
    if (riskFilter === "Partial") return results.filter(c => !hasCapture(c));
    return results.filter(c => c.website_risk.risk_level === riskFilter && (riskFilter !== "Low" || hasCapture(c)));
  }, [cases, riskFilter, query]);
  const pageCount = Math.max(1, Math.ceil(filteredCases.length / 25));
  const currentPage = Math.min(page, pageCount - 1);
  const pageCases = useMemo(() => filteredCases.slice(currentPage * 25, currentPage * 25 + 25),
    [filteredCases, currentPage]);

  const selected = useMemo(
    () => cases.find(c => c.id === activeCaseId) ?? cases[0] ?? null,
    [cases, activeCaseId]
  );
  const matches = useMemo(() => selected ? relatedCases(selected, cases) : [], [selected, cases]);
  const activeCase = useMemo(() => selected ? {
    ...selected, related_domains: graphLinks(selected, matches),
  } : null, [selected, matches]);

  const handleSelectCase = (
    caseItem: CaseRecord,
    nextViewpoint: RoomViewpoint = "board"
  ) => {
    setActiveCaseId(caseItem.id);
    setViewpoint(nextViewpoint);
    setActiveTab(nextViewpoint === "table" ? "table" : "board");
  };

  const handleSelectTab = (tab: HudPanelTab) => {
    setActiveTab(tab);
    setExportStatus(null);
    if (tab === "table") {
      setViewpoint("table");
    } else if (tab === "board") {
      setViewpoint("board");
    }
  };

  const handleChangeViewpoint = (vp: RoomViewpoint) => {
    setViewpoint(vp);
    if (vp === "table" || vp === "room") {
      setActiveTab("table");
    } else if (vp === "board" || vp === "evidence") {
      setActiveTab("board");
    }
  };

  const requestInternetPermission = (
    title: string,
    detail: string
  ): Promise<InternetPermissionDecision> =>
    new Promise((resolve) => {
      setPendingPermission({ title, detail, resolve });
    });

  const handlePermissionChoice = async (decision: InternetPermissionDecision) => {
    const current = pendingPermission;
    setPendingPermission(null);
    if (!current) return;
    if (decision === "online") {
      setOfflineMode(false);
      try {
        const confirmed = await setNetworkMode(false);
        setOfflineMode(confirmed);
      } catch {
        // Keep UI choice if backend rejects
      }
    }
    current.resolve(decision);
  };

  const runAnalyzeUrl = async (url: string, allowOnlineOnce: boolean): Promise<CaseRecord> => {
    const created = await analyzeSingleUrl(url, undefined, allowOnlineOnce);
    const refreshed = await listCases();
    setCases(refreshed.length > 0 ? refreshed : [created, ...cases]);
    setQuery(""); setPage(0); setRiskFilter("All");
    setActiveCaseId(created.id);
    setViewpoint("board");
    setActiveTab("board");
    setMockMode(isUsingMockBackend());
    return created;
  };

  const handleIngest = async (filePathOrName: string, fileBytes?: number[]) => {
    let allowOnlineOnce = false;
    if (offlineMode) {
      const decision = await requestInternetPermission(
        "Internet Access Requested — NCRP File Ingest",
        `Kavalan is in Offline (Air-Gapped) Mode. Ingesting "${filePathOrName}" can run purely offline (local ML + local blacklist) or use the internet for passive DNS/WHOIS/TLS/browser capture.`
      );
      if (decision === "cancel") return;
      allowOnlineOnce = decision === "allow_once" || decision === "online";
    }
    const updated = fileBytes
      ? await ingestNcrpUpload(filePathOrName, fileBytes, allowOnlineOnce)
      : await ingestNcrpFile(filePathOrName, allowOnlineOnce);
    const all = await listCases();
    setCases(all);
    if (updated.length > 0) {
      setQuery("");
      setRiskFilter("All");
      setPage(Math.floor(Math.max(0, all.findIndex(c => c.id === updated[0].id)) / 25));
      setActiveCaseId(updated[0].id);
    }
    setMockMode(isUsingMockBackend());
  };

  const handleAnalyzeUrl = async (url: string) => {
    let allowOnlineOnce = false;
    if (offlineMode) {
      const decision = await requestInternetPermission(
        "Internet Access Requested — URL Scan",
        `Kavalan is in Offline (Air-Gapped) Mode. Allow passive internet access to capture screenshot, DNS, WHOIS, TLS, and payment intel for "${url}"?`
      );
      if (decision === "cancel") return;
      allowOnlineOnce = decision === "allow_once" || decision === "online";
    }
    await runAnalyzeUrl(url, allowOnlineOnce);
  };

  const handleVerifyCase = async (
    caseId: string,
    status: VerificationStatus,
    category: string,
    remarks: string,
    action: RecommendedAction,
    hitl?: VerifyCaseHitlOptions
  ) => {
    await verifyCase(caseId, status, category, remarks, action, hitl);
    setCases(await listCases());
  };

  const handleUpdateWeights = async (
    weights: Record<RedFlagCategory, number>, thresholds: number[]
  ) => {
    if (isUsingMockBackend()) {
      await updateScoringWeights(JSON.stringify(weights));
      setCases(await listCases());
      return;
    }
    await updateScoringWeights(JSON.stringify({
      thresholds,
      weight_domain_age: weights.Domain,
      weight_content_red_flags: weights.Content,
      weight_payment_gateway: weights.Payment,
      weight_anonymous_indicator: weights.Payment,
      weight_suspicious_indicator: weights.Payment,
      weight_illegal_gateway: weights.Payment,
      weight_blacklist_match: weights.Correlation,
      weight_lookalike: weights.Correlation,
    }));
  };

  const handleToggleOfflineMode = () => {
    const next = !offlineMode;
    setOfflineMode(next);
    void setNetworkMode(next)
      .then((confirmed) => setOfflineMode(confirmed))
      .catch(() => setOfflineMode(!next));
  };

  const handleExport = async (format: "csv" | "xlsx") => {
    const path = await exportCasesReport(format);
    setExportStatus(`Exported ${format.toUpperCase()} report: ${path}`);
  };

  return (
    <div className="kavalan-shell">
      {/* Dynamic 3D Police Investigation Room, Wooden Table & Green Board */}
      <div className="scene-layer">
        <InvestigationScene
          cases={pageCases}
          activeCase={activeCase}
          viewMode={viewpoint}
          onChangeViewpoint={handleChangeViewpoint}
          onSelectCase={handleSelectCase}
          onScanUrl={(url) => void handleAnalyzeUrl(url)}
        />
      </div>

      {/* Top Translucent Dark-Glass Bar */}
      <TopBar
        activeCase={activeCase}
        activeTab={activeTab}
        isMockBackend={mockMode}
        offlineMode={offlineMode}
        onToggleOfflineMode={handleToggleOfflineMode}
        ollamaStatus={ollamaStatus}
        ollamaChecking={ollamaChecking}
        onOpenModels={() => setModelsOpen(true)}
        onSelectTab={handleSelectTab}
      />

      <LocalModelsModal
        isOpen={modelsOpen}
        status={ollamaStatus}
        checking={ollamaChecking}
        onRefresh={refreshOllama}
        onClose={() => setModelsOpen(false)}
      />

      {/* Left Dock: Case Ingestion & Queue */}
      <TableEdgeControls
        cases={pageCases}
        activeCaseId={activeCase?.id ?? null}
        activeFilter={riskFilter}
        query={query}
        onQuery={value => { setQuery(value); setPage(0); }}
        total={filteredCases.length}
        page={currentPage}
        pageCount={pageCount}
        onPage={setPage}
        onFilterChange={value => { setRiskFilter(value); setPage(0); }}
        onSelectCase={handleSelectCase}
        onIngestFile={handleIngest}
        onAnalyzeUrl={handleAnalyzeUrl}
      />

      {/* Right Dock: Evidence Gallery, Correlation Graph & Legal Action */}
      {activeCase && (
        <BoardPinboard
          offline={offlineMode}
          onRefresh={async () => setCases(await listCases())}
          key={activeCase.id + (activeCase.capture.screenshot_sha256 ?? "")}
          caseItem={activeCase}
          matches={matches}
          onSelectCase={record => {
            setQuery("");
            setRiskFilter("All");
            setPage(Math.floor(cases.indexOf(record) / 25));
            handleSelectCase(record);
          }}
          onVerifyCase={handleVerifyCase}
          onUpdateWeights={handleUpdateWeights}
          onGenerateNotice={(id, fmt, officerRank) => generateNotice(id, fmt, officerRank)}
        />
      )}

      {/* Optional Center Modal for Network Graph / Timeline / Export Reports */}
      {(activeTab === "network" ||
        activeTab === "timeline" ||
        activeTab === "export") &&
        activeCase && (
          <div className="center-glass-modal" role="dialog" aria-modal="false">
            <div className="modal-head">
              <h3>
                {activeTab === "network" &&
                  `Infrastructure Network Graph — ${activeCase.domain}`}
                {activeTab === "timeline" &&
                  `Case Investigation Timeline — ${activeCase.complaint_id}`}
                {activeTab === "export" && "Export Case Reports (CSV / XLSX)"}
              </h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() =>
                  setActiveTab(
                    viewpoint === "board" || viewpoint === "evidence"
                      ? "board"
                      : "table"
                  )
                }
              >
                <X size={15} />
              </button>
            </div>

            {activeTab === "network" && (
              <div className="modal-body">
                <CorrelationGraph
                  key={activeCase.id}
                  rootDomain={activeCase.domain}
                  relatedDomains={activeCase.related_domains}
                />
                <div className="modal-sub-grid">
                  <div>
                    <span className="intel-k">Resolved IPs</span>
                    <span className="intel-v mono">
                      {activeCase.domain_intel.resolved_ips.join(", ") || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">Nameservers</span>
                    <span className="intel-v mono">
                      {activeCase.domain_intel.nameservers.join(", ") || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">Hosting / ASN</span>
                    <span className="intel-v">
                      {activeCase.domain_intel.hosting_org ?? "—"} (
                      {activeCase.domain_intel.asn ?? "—"})
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">SSL Issuer</span>
                    <span className="intel-v">
                      {activeCase.domain_intel.ssl_issuer ?? "—"}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "timeline" && (
              <div className="modal-body">
                <ul className="timeline-list">
                  <li>
                    <span className="tl-time">
                      {activeCase.domain_intel.created_at ?? "Unknown"}
                    </span>
                    <div>
                      <strong>Domain Registered</strong>
                      <p>
                        Registrar: {activeCase.domain_intel.registrar ?? "Unknown"}{" "}
                        ({activeCase.domain_intel.domain_age_days ?? "?"} days old)
                      </p>
                    </div>
                  </li>
                  <li>
                    <span className="tl-time">
                      {activeCase.capture.captured_at}
                    </span>
                    <div>
                      <strong>Passive Capture ({captureLabel(activeCase)})</strong>
                      <p className="mono">
                        SHA-256: {activeCase.capture.screenshot_sha256 ?? "N/A"}
                      </p>
                    </div>
                  </li>
                  <li>
                    <span className="tl-time">Current</span>
                    <div>
                      <strong>
                        Officer Verification: {activeCase.verification.status}
                      </strong>
                      <p>
                        Recommended Action:{" "}
                        {activeCase.verification.action_recommended}
                      </p>
                    </div>
                  </li>
                </ul>
              </div>
            )}

            {activeTab === "export" && (
              <div className="modal-body">
                <p className="export-desc">
                  Export all {cases.length} investigated cases, extracted
                  indicators, risk scores, and officer verification statuses.
                </p>
                <div className="export-btn-row">
                  <button
                    type="button"
                    className="btn-export-lg"
                    onClick={() => void handleExport("csv")}
                  >
                    <Download size={15} />
                    Export All Cases (CSV)
                  </button>
                  <button
                    type="button"
                    className="btn-export-lg"
                    onClick={() => void handleExport("xlsx")}
                  >
                    <Download size={15} />
                    Export All Cases (XLSX)
                  </button>
                </div>
                {exportStatus && (
                  <div className="dock-toast">{exportStatus}</div>
                )}
              </div>
            )}
          </div>
        )}

      {/* Bottom-Right White Spiral-Bound Investigator Notepad HUD */}
      <NotepadHud
        activeCase={activeCase}
        offlineMode={offlineMode}
        onRequestInternetForPrompt={async (prompt, extractedUrl) =>
          requestInternetPermission(
            "Internet Access Requested — Investigator Chat",
            extractedUrl
              ? `Kavalan is in Offline (Air-Gapped) Mode. Your message references "${extractedUrl}". Allow passive internet access to scan it and retrieve live evidence before answering?`
              : `Kavalan is in Offline (Air-Gapped) Mode. Your query ("${prompt.slice(0, 90)}") may require live internet lookup. Allow internet access?`
          )
        }
        onAnalyzeUrlFromChat={(url, allowOnlineOnce) =>
          runAnalyzeUrl(url, allowOnlineOnce)
        }
      />

      {/* Offline -> Online Internet Access Permission Gate Modal */}
      {pendingPermission && (
        <div
          className="perm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="perm-modal-title"
        >
          <div className="perm-modal-card">
            <div className="perm-modal-head">
              <div className="perm-modal-title-row">
                <ShieldAlert size={18} className="perm-modal-icon" />
                <h3 id="perm-modal-title">{pendingPermission.title}</h3>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Cancel request"
                onClick={() => void handlePermissionChoice("cancel")}
              >
                <X size={15} />
              </button>
            </div>
            <p className="perm-modal-body">{pendingPermission.detail}</p>
            <div className="perm-modal-actions">
              <button
                type="button"
                className="perm-btn perm-btn-once"
                onClick={() => void handlePermissionChoice("allow_once")}
              >
                <Wifi size={14} />
                Allow Once
              </button>
              <button
                type="button"
                className="perm-btn perm-btn-online"
                onClick={() => void handlePermissionChoice("online")}
              >
                <Wifi size={14} />
                Switch to Online Mode
              </button>
              <button
                type="button"
                className="perm-btn perm-btn-offline"
                onClick={() => void handlePermissionChoice("offline")}
              >
                <WifiOff size={14} />
                Stay Offline (Local ML)
              </button>
              <button
                type="button"
                className="perm-btn perm-btn-cancel"
                onClick={() => void handlePermissionChoice("cancel")}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
