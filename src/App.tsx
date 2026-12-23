import { relatedCases, graphLinks, searchCases } from "./services/relationships";
import { captureLabel, hasCapture } from "./services/evidence";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Download, FolderOpen, Scale, Sparkles, X } from "lucide-react";
import type {
  CaseRecord,
  RecommendedAction,
  VerificationStatus,
} from "./types/kavalan";
import {
  analyzeSingleUrl,
  EXPECTED_OUTPUT_HEADERS,
  addAndLoadThreatFeed,
  addClassificationType,
  approveMonitoringBatch,
  buildExpectedOutputRow,
  classifyCase,
  deleteHistoricalSource,
  deleteThreatFeed,
  exportCasesReport,
  exportMonitoringReport,
  generateNotice,
  getActiveOfficer,
  getNetworkMode,
  getPendingBatchUrls,
  getScoringWeights,
  setNetworkMode,
  ingestNcrpFile,
  ingestNcrpUpload,
  isUsingMockBackend,
  listCases,
  listOllamaModels,
  type OllamaModelsStatus,
  listClassificationTypes,
  listHistoricalSources,
  listMonitoringAlerts,
  listMonitoringHistory,
  listMonitoringTargets,
  listOfficers,
  listThreatFeeds,
  recheckCaseBlacklist,
  resolveBatchInspection,
  revokeMonitoringBatch,
  runMonitoringCheck,
  saveHistoricalSource,
  switchActiveOfficer,
  toggleClassificationType,
  toggleHistoricalSource,
  toggleThreatFeed,
  updateScoringWeights,
  verifyCase,
  type AuthorisedHistoricalSource,
  type ClassificationTypeConfig,
  type ConfiguredThreatFeed,
  type MonitoringAlert,
  type MonitoringApproval,
  type MonitoringHistoryEntry,
  type OfficerProfile,
  type PendingBatchApproval,
  type ScoringWeightsConfig,
  type VerifyCaseOptions,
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
import { NotepadEvidenceBoard } from "./components/NotepadEvidenceBoard";

interface PendingInternetPermission {
  title: string;
  detail: string;
  resolve: (decision: InternetPermissionDecision) => void;
}
import "./App.css";
import "./components/EvidenceLocker.css";
import "./components/RoomGlass.css";

export function App() {
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("All");
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [viewpoint, setViewpoint] = useState<RoomViewpoint>("room");
  const [activeTab, setActiveTab] = useState<HudPanelTab>("table");
  const [workspaceMode, setWorkspaceMode] = useState<"room" | "queue" | "evidence" | "notepad">("room");
  const [isBoardFlipped, setIsBoardFlipped] = useState(false);
  const [showNetworkDetails, setShowNetworkDetails] = useState(false);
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
  const [pendingBatch, setPendingBatch] =
    useState<PendingBatchApproval | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [historicalSources, setHistoricalSources] = useState<
    AuthorisedHistoricalSource[]
  >([]);
  const [newHistName, setNewHistName] = useState("");
  const [newHistEndpoint, setNewHistEndpoint] = useState("");
  const [histError, setHistError] = useState<string | null>(null);
  const [threatFeeds, setThreatFeeds] = useState<ConfiguredThreatFeed[]>([]);
  const [newFeedName, setNewFeedName] = useState("");
  const [newFeedPath, setNewFeedPath] = useState("");
  const [newFeedRel, setNewFeedRel] = useState<"High" | "Medium" | "Low">(
    "Medium"
  );
  const [feedError, setFeedError] = useState<string | null>(null);
  const [officers, setOfficers] = useState<OfficerProfile[]>([]);
  const [activeOfficer, setActiveOfficer] = useState<OfficerProfile | null>(
    null
  );
  const [classificationTypes, setClassificationTypes] = useState<
    ClassificationTypeConfig[]
  >([]);
  const [newTypeLabel, setNewTypeLabel] = useState("");
  const [typeError, setTypeError] = useState<string | null>(null);
  const [monApprovals, setMonApprovals] = useState<MonitoringApproval[]>([]);
  const [monAlerts, setMonAlerts] = useState<MonitoringAlert[]>([]);
  const [monHistory, setMonHistory] = useState<MonitoringHistoryEntry[]>([]);
  const [selectedMonIds, setSelectedMonIds] = useState<string[]>([]);
  const [monInterval, setMonInterval] = useState<number>(60);
  const [monStatusMsg, setMonStatusMsg] = useState<string | null>(null);
  const [weightsConfig, setWeightsConfig] = useState<ScoringWeightsConfig>({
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
  });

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
    void listHistoricalSources()
      .then((sources) => setHistoricalSources(sources))
      .catch(() => setHistoricalSources([]));
    void listThreatFeeds()
      .then((feeds) => setThreatFeeds(feeds))
      .catch(() => setThreatFeeds([]));
    void listOfficers()
      .then((list) => setOfficers(list))
      .catch(() => setOfficers([]));
    void getActiveOfficer()
      .then((off) => setActiveOfficer(off))
      .catch(() => setActiveOfficer(null));
    void getScoringWeights()
      .then((cfg) => setWeightsConfig(cfg))
      .catch(() => {});
    void listClassificationTypes()
      .then((types) => setClassificationTypes(types))
      .catch(() => setClassificationTypes([]));
    void refreshMonitoringState();
  }, []);

  const refreshMonitoringState = async () => {
    try {
      const [targets, alerts, hist] = await Promise.all([
        listMonitoringTargets(),
        listMonitoringAlerts(null, 50),
        listMonitoringHistory(null, 50),
      ]);
      setMonApprovals(targets);
      setMonAlerts(alerts);
      setMonHistory(hist);
    } catch {
      // keep existing state when offline
    }
  };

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
    setWorkspaceMode("room");
  };

  const handleSelectTab = (tab: HudPanelTab) => {
    setActiveTab(tab);
    setExportStatus(null);
    if (tab === "table") {
      setWorkspaceMode("room");
      setIsBoardFlipped(false);
      setViewpoint("table");
    } else if (tab === "board") {
      setWorkspaceMode("room");
      setIsBoardFlipped(false);
      setViewpoint("board");
    } else if (tab === "network") {
      // Rotate the 3D board to its opposite side to reveal the Network Graph
      setWorkspaceMode("room");
      setShowNetworkDetails(false);
      setViewpoint("board");
      setIsBoardFlipped(true);
    }
  };

  const handleChangeViewpoint = (vp: RoomViewpoint) => {
    setViewpoint(vp);
    if (vp === "table" || vp === "room") {
      setIsBoardFlipped(false);
      setActiveTab("table");
    } else if (vp === "board" || vp === "evidence") {
      setActiveTab(isBoardFlipped ? "network" : "board");
    }
  };

  const requestInternetPermission = (
    title: string,
    detail: string
  ): Promise<InternetPermissionDecision> =>
    new Promise((resolve) => {
      setPendingPermission({ title, detail, resolve });
    });
  void requestInternetPermission;

  const handleToggleOfflineMode = async () => {
    const next = !offlineMode;
    setOfflineMode(next);
    try {
      const confirmed = await setNetworkMode(next);
      setOfflineMode(confirmed);
    } catch {
      // Keep optimistic toggle if backend rejects
    }
  };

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
  void handlePermissionChoice;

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
    const allowOnlineOnce = !offlineMode;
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
    const batch = await getPendingBatchUrls();
    setPendingBatch(batch && batch.items.length > 0 ? batch : null);
    setMockMode(isUsingMockBackend());
  };

  const handleAnalyzeUrl = async (url: string) => {
    const allowOnlineOnce = !offlineMode;
    await runAnalyzeUrl(url, allowOnlineOnce);
  };

  const handleResolveBatch = async (allow: boolean) => {
    if (!pendingBatch || batchBusy) return;
    setBatchBusy(true);
    try {
      const updated = await resolveBatchInspection(pendingBatch.batch_id, allow);
      setCases(updated);
      if (updated.length > 0) {
        setActiveCaseId((prev) => prev ?? updated[0].id);
      }
      setPendingBatch(null);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleVerifyCase = async (
    caseId: string,
    status: VerificationStatus,
    category: string,
    remarks: string,
    action: RecommendedAction,
    options?: VerifyCaseOptions
  ) => {
    const updated = await verifyCase(
      caseId,
      status,
      category,
      remarks,
      action,
      options
    );
    setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleUpdateWeights = async (weights: ScoringWeightsConfig) => {
    await updateScoringWeights(JSON.stringify(weights));
    setWeightsConfig(weights);
    const refreshed = await listCases();
    setCases(refreshed);
  };

  const handleSwitchOfficer = async (officerId: string) => {
    const next = await switchActiveOfficer(officerId);
    setActiveOfficer(next);
  };

  const handleClassifyCase = async (caseId: string) => {
    const updated = await classifyCase(caseId);
    setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleAddType = async (e: React.FormEvent) => {
    e.preventDefault();
    setTypeError(null);
    if (!newTypeLabel.trim()) return;
    try {
      const created = await addClassificationType(newTypeLabel, "both");
      setClassificationTypes((prev) => [...prev, created]);
      setNewTypeLabel("");
    } catch (err) {
      setTypeError(
        err instanceof Error ? err.message : "Failed to add classification type."
      );
    }
  };

  const handleToggleType = async (id: string, enabled: boolean) => {
    setTypeError(null);
    try {
      await toggleClassificationType(id, enabled);
      setClassificationTypes((prev) =>
        prev.map((t) => (t.id === id ? { ...t, enabled } : t))
      );
    } catch (err) {
      setTypeError(
        err instanceof Error ? err.message : "Failed to toggle type."
      );
    }
  };

  const handleExport = async (format: "csv" | "xlsx") => {
    try {
      const path = await exportCasesReport(format);
      setExportStatus(`Exported Expected Output (${format.toUpperCase()}): ${path}`);
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : "Export failed");
    }
  };

  const handleToggleMonSelect = (cid: string) => {
    setSelectedMonIds((prev) =>
      prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]
    );
  };

  const handleApproveMonBatch = async () => {
    setMonStatusMsg(null);
    try {
      const targets = selectedMonIds.length > 0 ? selectedMonIds : activeCase ? [activeCase.id] : [];
      await approveMonitoringBatch(targets, monInterval);
      await refreshMonitoringState();
      setCases(await listCases());
      setMonStatusMsg(`Approved scheduled monitoring (${monInterval}m) for ${targets.length} listed URL(s).`);
    } catch (err) {
      setMonStatusMsg(err instanceof Error ? err.message : "Monitoring approval failed");
    }
  };

  const handleRevokeMonBatch = async () => {
    setMonStatusMsg(null);
    try {
      const targets =
        selectedMonIds.length > 0
          ? selectedMonIds
          : monApprovals.filter((a) => a.is_active).map((a) => a.case_id);
      await revokeMonitoringBatch(targets);
      await refreshMonitoringState();
      setCases(await listCases());
      setMonStatusMsg(`Revoked monitoring approval for ${targets.length} URL(s).`);
    } catch (err) {
      setMonStatusMsg(err instanceof Error ? err.message : "Revocation failed");
    }
  };

  const handleRunMonCheck = async () => {
    setMonStatusMsg(null);
    try {
      const summary = await runMonitoringCheck(null);
      await refreshMonitoringState();
      setCases(await listCases());
      setMonStatusMsg(
        `Passive monitoring check completed: ${summary.checked_count} approved URL(s), ${summary.alert_count} change alert(s) raised (advisory only).`
      );
    } catch (err) {
      setMonStatusMsg(err instanceof Error ? err.message : "Monitoring check failed");
    }
  };

  const handleExportMonitoring = async (format: "csv" | "xlsx") => {
    setMonStatusMsg(null);
    try {
      const path = await exportMonitoringReport(format);
      setMonStatusMsg(`Exported monitoring report (${format.toUpperCase()}): ${path}`);
    } catch (err) {
      setMonStatusMsg(err instanceof Error ? err.message : "Monitoring export failed");
    }
  };

  const handleAddHistoricalSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setHistError(null);
    if (!newHistName.trim() || !newHistEndpoint.trim()) return;
    try {
      const saved = await saveHistoricalSource(
        newHistName,
        newHistEndpoint,
        null,
        null,
        true
      );
      setHistoricalSources((prev) => [...prev, saved]);
      setNewHistName("");
      setNewHistEndpoint("");
    } catch (err) {
      setHistError(
        err instanceof Error ? err.message : "Failed to save source."
      );
    }
  };

  const handleToggleHistSource = async (id: string, enabled: boolean) => {
    await toggleHistoricalSource(id, enabled);
    setHistoricalSources((prev) =>
      prev.map((s) => (s.id === id ? { ...s, enabled } : s))
    );
  };

  const handleDeleteHistSource = async (id: string) => {
    await deleteHistoricalSource(id);
    setHistoricalSources((prev) => prev.filter((s) => s.id !== id));
  };

  const handleRecheckBlacklist = async (caseId: string) => {
    const updated = await recheckCaseBlacklist(caseId);
    setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleAddThreatFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedError(null);
    if (!newFeedName.trim() || !newFeedPath.trim()) return;
    try {
      const feed = await addAndLoadThreatFeed(
        newFeedName,
        newFeedPath,
        newFeedRel
      );
      setThreatFeeds((prev) => [...prev, feed]);
      setNewFeedName("");
      setNewFeedPath("");
    } catch (err) {
      setFeedError(
        err instanceof Error ? err.message : "Failed to load local threat feed."
      );
    }
  };

  const handleToggleThreatFeed = async (id: string, enabled: boolean) => {
    await toggleThreatFeed(id, enabled);
    setThreatFeeds((prev) =>
      prev.map((f) => (f.id === id ? { ...f, enabled } : f))
    );
  };

  const handleDeleteThreatFeed = async (id: string) => {
    await deleteThreatFeed(id);
    setThreatFeeds((prev) => prev.filter((f) => f.id !== id));
  };

  const panelOpen = !!activeCase && workspaceMode === "room" &&
    (activeTab === "timeline" || activeTab === "monitor" || activeTab === "export" ||
      (activeTab === "network" && showNetworkDetails));

  return (
    <div className="kavalan-shell">
      {/* Dynamic 3D Police Investigation Room, Wooden Table & Green Board */}
      <div className="scene-layer" data-panel={panelOpen} inert={panelOpen || workspaceMode === "evidence"}>
        <InvestigationScene
          panelOpen={panelOpen}
          cases={pageCases}
          activeCase={activeCase}
          viewMode={workspaceMode === "evidence" ? "board" : viewpoint}
          isBoardFlipped={workspaceMode === "evidence" ? false : isBoardFlipped}
          onBoardFlippedChange={(flipped) => {
            setIsBoardFlipped(flipped);
            setActiveTab(flipped ? "network" : "board");
          }}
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
        officers={officers}
        activeOfficer={activeOfficer}
        onSwitchOfficer={(id) => void handleSwitchOfficer(id)}
        onSelectTab={handleSelectTab}
      />

      <LocalModelsModal
        isOpen={modelsOpen}
        status={ollamaStatus}
        checking={ollamaChecking}
        onRefresh={refreshOllama}
        onClose={() => setModelsOpen(false)}
      />

      {/* Bottom Floating Workspace Control Bar (replaces fixed side panels) */}
      {workspaceMode === "room" && (
        <div
          className="workspace-floating-dock"
          role="toolbar"
          aria-label="Investigation Workspaces"
        >
          <button
            type="button"
            className="wfd-btn"
            onClick={() => setWorkspaceMode("queue")}
          >
            <FolderOpen size={15} />
            <span>CASE QUEUE</span>
            <span className="wfd-badge">{cases.length}</span>
          </button>
          <span className="wfd-sep" aria-hidden="true" />
          <button
            type="button"
            className="wfd-btn"
            disabled={!activeCase}
            onClick={() => setWorkspaceMode("evidence")}
          >
            <Scale size={15} />
            <span>EVIDENCE &amp; ACTIONS</span>
          </button>
          <span className="wfd-sep" aria-hidden="true" />
          <button
            type="button"
            className="wfd-btn"
            onClick={() => setWorkspaceMode("notepad")}
          >
            <Sparkles size={15} />
            <span>INVESTIGATOR NOTEPAD</span>
          </button>
        </div>
      )}

      {/* Full-Screen Workspace: CASE QUEUE (state preserved when hidden) */}
      <section
        className={`full-workspace-shell ws-queue ${workspaceMode === "queue" ? "is-open" : "is-hidden"}`}
        aria-label="Case Queue Workspace"
        aria-hidden={workspaceMode !== "queue"}
      >
        <div className="fws-header">
          <button
            type="button"
            className="fws-back-btn"
            onClick={() => setWorkspaceMode("room")}
          >
            <ArrowLeft size={15} />
            <span>Back to Investigation Room</span>
          </button>
          <div className="fws-title-group">
            <span className="fws-eyebrow">KAVALAN WORKSPACE</span>
            <h2 className="fws-title">
              <FolderOpen size={18} />
              <span>Case Queue &amp; Ingestion</span>
              <span className="fws-count-pill">{cases.length} cases</span>
            </h2>
          </div>
        </div>
        <div className="queue-search">
          <input aria-label="Search cases and indicators" placeholder="Search complaint, URL, IP or UPI" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>
          <button disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>Previous</button>
          {currentPage+1} / {pageCount} · {filteredCases.length} cases
          <button disabled={currentPage+1>=pageCount} onClick={()=>setPage(currentPage+1)}>Next</button>
        </div>
        <div className="fws-body fws-body-queue">
          <TableEdgeControls
            cases={pageCases}
            allCases={cases}
            activeCaseId={activeCase?.id ?? null}
            activeFilter={riskFilter}
            onFilterChange={f=>{setRiskFilter(f);setPage(0)}}
            onSelectCase={handleSelectCase}
            onViewEvidence={(caseItem) => {
              setActiveCaseId(caseItem.id);
              setWorkspaceMode("evidence");
            }}
            onIngestFile={handleIngest}
            onAnalyzeUrl={handleAnalyzeUrl}
          />
        </div>
      </section>

      {/* Full-Screen Workspace: EVIDENCE & ACTIONS (state preserved when hidden) */}
      <section
        className={`full-workspace-shell ws-evidence ${workspaceMode === "evidence" ? "is-open" : "is-hidden"}`}
        aria-label="Evidence and Actions Workspace"
        aria-hidden={workspaceMode !== "evidence"}
        inert={workspaceMode !== "evidence"}
      >
        <div className="fws-header">
          <button
            type="button"
            className="fws-back-btn"
            onClick={() => setWorkspaceMode("room")}
          >
            <ArrowLeft size={15} />
            <span>Back to Investigation Room</span>
          </button>
          <div className="fws-title-group">
            <span className="fws-eyebrow">KAVALAN WORKSPACE</span>
            <h2 className="fws-title">
              <Scale size={18} />
              <span>Evidence &amp; Legal Actions</span>
              {activeCase && (
                <span className="fws-case-pill mono">
                  {activeCase.complaint_id} · {activeCase.domain}
                </span>
              )}
            </h2>
          </div>
        </div>
        <div className="fws-body fws-body-evidence">
          {activeCase ? (
            <BoardPinboard
              visible={workspaceMode === "evidence"}
              demo={mockMode}
              key={activeCase.id + (activeCase.capture.screenshot_sha256 ?? "")}
              caseItem={activeCase}
              matches={matches} offline={offlineMode}
              onRefresh={async()=>setCases(await listCases())}
              onSelectCase={c=>setActiveCaseId(c.id)}
              activeOfficer={activeOfficer}
              weightsConfig={weightsConfig}
              classificationTypes={classificationTypes}
              onVerifyCase={handleVerifyCase}
              onUpdateWeights={handleUpdateWeights}
              onGenerateNotice={generateNotice}
              onRecheckBlacklist={handleRecheckBlacklist}
              onClassifyCase={handleClassifyCase}
            />
          ) : (
            <div className="fws-empty">Select a case from Case Queue first.</div>
          )}
        </div>
      </section>

      {/* Optional Center Modal for Timeline / Monitoring / Expected Output (and optional Network details) */}
      {panelOpen && activeCase && (
          <div className="center-glass-modal wide-modal" role="dialog" aria-modal="false" aria-labelledby="workspace-panel-title">
            <div className="modal-head">
              <h3 id="workspace-panel-title">
                {activeTab === "network" &&
                  `Infrastructure Network Graph — ${activeCase.domain}`}
                {activeTab === "timeline" &&
                  `Case Investigation Timeline — ${activeCase.complaint_id}`}
                {activeTab === "monitor" &&
                  "Scheduled Passive Monitoring (Revocable Approval & Change Alerts)"}
                {activeTab === "export" &&
                  "Expected Output (24 Columns) & CSV / XLSX Export"}
              </h3>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close panel"
                onClick={() =>
                  setActiveTab(
                    isBoardFlipped && activeTab !== "network" ? "network" :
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
                    <span className="intel-k">Registrar</span>
                    <span className="intel-v">
                      {activeCase.domain_intel.registrar || "Not available"}
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">Created / Expires</span>
                    <span className="intel-v mono">
                      {activeCase.domain_intel.created_at || "Not available"} /{" "}
                      {activeCase.domain_intel.expires_at || "Not available"}
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">Domain Status</span>
                    <span className="intel-v mono">
                      {activeCase.domain_intel.domain_status?.length
                        ? activeCase.domain_intel.domain_status.join(", ")
                        : "Not available"}
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">Abuse / Legal Emails</span>
                    <span className="intel-v mono">
                      {[
                        ...(activeCase.domain_intel.abuse_emails ?? []),
                        ...(activeCase.domain_intel.legal_contact_emails ?? []),
                      ].join(", ") || "Not available"}
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">Resolved IPs (A / AAAA)</span>
                    <span className="intel-v mono">
                      {[
                        ...activeCase.domain_intel.resolved_ips,
                        ...(activeCase.domain_intel.aaaa_records ?? []),
                      ].join(", ") || "Not available"}
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">Nameservers &amp; MX</span>
                    <span className="intel-v mono">
                      NS:{" "}
                      {activeCase.domain_intel.nameservers.join(", ") ||
                        "Not available"}{" "}
                      | MX:{" "}
                      {activeCase.domain_intel.mx_records.join(", ") ||
                        "Not available"}
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">Hosting / ASN / CDN</span>
                    <span className="intel-v">
                      {activeCase.domain_intel.hosting_org || "Not available"} (
                      {activeCase.domain_intel.asn || "Not available"}) • CDN:{" "}
                      {activeCase.domain_intel.cdn_proxy || "Not available"}
                    </span>
                  </div>
                  <div>
                    <span className="intel-k">SSL Certificate</span>
                    <span className="intel-v">
                      {activeCase.domain_intel.ssl_issuer || "Not available"}{" "}
                      (From:{" "}
                      {activeCase.domain_intel.ssl_valid_from ||
                        "Not available"}{" "}
                      → To:{" "}
                      {activeCase.domain_intel.ssl_valid_to || "Not available"})
                    </span>
                  </div>
                </div>

                <div className="hist-sources-box">
                  <h5>
                    Historical DNS/IP Snapshots &amp; Authorised Sources
                  </h5>
                  <p className="hist-note">
                    External historical DNS/IP lookups only run against sources
                    you explicitly configure and enable below.
                  </p>
                  {activeCase.domain_intel.historical_snapshots?.length ? (
                    <ul className="hist-snap-list">
                      {activeCase.domain_intel.historical_snapshots.map(
                        (snap, idx) => (
                          <li key={`${snap.source}-${idx}`} className="mono">
                            [{snap.source}] {snap.captured_at} — IPs:{" "}
                            {snap.resolved_ips.join(", ") || "Not available"}
                          </li>
                        )
                      )}
                    </ul>
                  ) : (
                    <div className="hist-empty">
                      Historical snapshots: Not available
                    </div>
                  )}

                  <form
                    className="hist-add-form"
                    onSubmit={(e) => void handleAddHistoricalSource(e)}
                  >
                    <input
                      type="text"
                      value={newHistName}
                      onChange={(e) => setNewHistName(e.target.value)}
                      placeholder="Source name (e.g. Internal PDNS)"
                    />
                    <input
                      type="text"
                      value={newHistEndpoint}
                      onChange={(e) => setNewHistEndpoint(e.target.value)}
                      placeholder="https://feed.example/dns/{domain}"
                    />
                    <button type="submit" className="btn-hist-add">
                      Add Source
                    </button>
                  </form>
                  {histError && <div className="evidence-err-note">{histError}</div>}
                  {historicalSources.length > 0 && (
                    <ul className="hist-source-list">
                      {historicalSources.map((src) => (
                        <li key={src.id} className="hist-source-row">
                          <label>
                            <input
                              type="checkbox"
                              checked={src.enabled}
                              onChange={(e) =>
                                void handleToggleHistSource(
                                  src.id,
                                  e.target.checked
                                )
                              }
                            />
                            <span>
                              {src.name} (
                              <span className="mono">
                                {src.endpoint_template}
                              </span>
                              )
                            </span>
                          </label>
                          <button
                            type="button"
                            className="btn-hist-del"
                            onClick={() => void handleDeleteHistSource(src.id)}
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="hist-sources-box">
                  <h5>Configured Local Threat Feeds (Offline Copies)</h5>
                  <p className="hist-note">
                    Load local JSON/CSV threat feeds into the SQLite blacklist.
                    Matches are indicators only, never a verdict of fraud.
                  </p>
                  <form
                    className="hist-add-form"
                    onSubmit={(e) => void handleAddThreatFeed(e)}
                  >
                    <input
                      type="text"
                      value={newFeedName}
                      onChange={(e) => setNewFeedName(e.target.value)}
                      placeholder="Feed name (e.g. CERT-In Local)"
                    />
                    <input
                      type="text"
                      value={newFeedPath}
                      onChange={(e) => setNewFeedPath(e.target.value)}
                      placeholder="scripts/seed_blacklist.json"
                    />
                    <select
                      value={newFeedRel}
                      onChange={(e) =>
                        setNewFeedRel(
                          e.target.value as "High" | "Medium" | "Low"
                        )
                      }
                      aria-label="Feed reliability"
                    >
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                    <button type="submit" className="btn-hist-add">
                      Load Local Feed
                    </button>
                  </form>
                  {feedError && (
                    <div className="evidence-err-note">{feedError}</div>
                  )}
                  {threatFeeds.length > 0 && (
                    <ul className="hist-source-list">
                      {threatFeeds.map((feed) => (
                        <li key={feed.id} className="hist-source-row">
                          <label>
                            <input
                              type="checkbox"
                              checked={feed.enabled}
                              onChange={(e) =>
                                void handleToggleThreatFeed(
                                  feed.id,
                                  e.target.checked
                                )
                              }
                            />
                            <span>
                              {feed.name} [{feed.reliability}] (
                              {feed.entry_count} entries)
                            </span>
                          </label>
                          <button
                            type="button"
                            className="btn-hist-del"
                            onClick={() => void handleDeleteThreatFeed(feed.id)}
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="hist-sources-box">
                  <h5>
                    Configurable Classification Types ({classificationTypes.length})
                  </h5>
                  <p className="hist-note">
                    Used by the local LLM classifier and officer verification
                    (Supervisor role required to modify).
                  </p>
                  <form
                    className="hist-add-form"
                    onSubmit={(e) => void handleAddType(e)}
                  >
                    <input
                      type="text"
                      value={newTypeLabel}
                      disabled={!activeOfficer?.is_authorised_config}
                      onChange={(e) => setNewTypeLabel(e.target.value)}
                      placeholder="Add custom type (e.g. Sextortion)"
                    />
                    <button
                      type="submit"
                      className="btn-hist-add"
                      disabled={!activeOfficer?.is_authorised_config}
                    >
                      Add Type
                    </button>
                  </form>
                  {typeError && (
                    <div className="evidence-err-note">{typeError}</div>
                  )}
                  <div className="types-pill-grid">
                    {classificationTypes.map((t) => (
                      <label key={t.id} className="type-toggle-chip">
                        <input
                          type="checkbox"
                          checked={t.enabled}
                          disabled={!activeOfficer?.is_authorised_config}
                          onChange={(e) =>
                            void handleToggleType(t.id, e.target.checked)
                          }
                        />
                        <span>{t.label}</span>
                      </label>
                    ))}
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

            {activeTab === "monitor" && (
              <div className="modal-body monitor-modal-body">
                <p className="export-desc">
                  Scheduled monitoring requires a separate, revocable officer
                  approval for an explicit list of URLs. Checks cover IP, DNS,
                  hosting, registrar, SSL, content, gateway, payment IDs,
                  related domains, blacklist status, and availability. Alerts
                  are advisory only (H7).
                </p>

                <div className="monitor-batch-box">
                  <div className="monitor-controls-row">
                    <label>
                      Interval (min):
                      <input
                        type="number"
                        min={5}
                        max={10080}
                        value={monInterval}
                        onChange={(e) => setMonInterval(Number(e.target.value) || 60)}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn-export-lg"
                      onClick={() => void handleApproveMonBatch()}
                    >
                      Approve Selected URLs
                    </button>
                    <button
                      type="button"
                      className="btn-deny-batch"
                      onClick={() => void handleRevokeMonBatch()}
                    >
                      Revoke Approval
                    </button>
                    <button
                      type="button"
                      className="btn-hist-add"
                      onClick={() => void handleRunMonCheck()}
                    >
                      Check Approved Now
                    </button>
                    <button
                      type="button"
                      className="btn-copy-mini"
                      onClick={() => void handleExportMonitoring("csv")}
                    >
                      Export CSV
                    </button>
                    <button
                      type="button"
                      className="btn-copy-mini"
                      onClick={() => void handleExportMonitoring("xlsx")}
                    >
                      Export XLSX
                    </button>
                  </div>

                  <ul className="monitor-url-picker">
                    {cases.map((c) => {
                      const ap = monApprovals.find((a) => a.case_id === c.id);
                      return (
                        <li key={c.id} className="monitor-url-row">
                          <label>
                            <input
                              type="checkbox"
                              checked={selectedMonIds.includes(c.id)}
                              onChange={() => handleToggleMonSelect(c.id)}
                            />
                            <span className="mono">{c.complaint_id}</span>
                            <span className="mono">{c.final_url || c.raw_url}</span>
                          </label>
                          <span
                            className={`mon-pill ${
                              ap?.is_active ? "mon-active" : "mon-revoked"
                            }`}
                          >
                            {ap?.is_active
                              ? `Approved (${ap.interval_minutes}m)`
                              : ap
                              ? "Revoked"
                              : "Not Approved"}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {monStatusMsg && <div className="dock-toast">{monStatusMsg}</div>}

                <div className="monitor-lists-grid">
                  <div>
                    <h5>Change Alerts ({monAlerts.length})</h5>
                    {monAlerts.length === 0 ? (
                      <div className="hist-empty">No infrastructure/content changes detected yet.</div>
                    ) : (
                      <ul className="monitor-feed-list">
                        {monAlerts.slice(0, 20).map((a) => (
                          <li key={a.id} className="mono">
                            [{a.severity}] {a.domain} — {a.dimension}:{" "}
                            {a.previous_value} → {a.new_value} ({a.checked_at})
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h5>Check History ({monHistory.length})</h5>
                    {monHistory.length === 0 ? (
                      <div className="hist-empty">No scheduled checks executed yet.</div>
                    ) : (
                      <ul className="monitor-feed-list">
                        {monHistory.slice(0, 20).map((h) => (
                          <li key={h.id} className="mono">
                            [{h.checked_at}] {h.domain}: {h.availability} (HTTP{" "}
                            {h.http_status ?? "N/A"}) — {h.changes_detected} change(s)
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === "export" && (
              <div className="modal-body">
                <p className="export-desc">
                  24-column Expected Output across {cases.length} website
                  record(s). Export as CSV or genuine OpenXML XLSX.
                </p>
                <div className="export-btn-row">
                  <button
                    type="button"
                    className="btn-export-lg"
                    onClick={() => void handleExport("csv")}
                  >
                    <Download size={15} />
                    Export 24-Column Report (CSV)
                  </button>
                  <button
                    type="button"
                    className="btn-export-lg"
                    onClick={() => void handleExport("xlsx")}
                  >
                    <Download size={15} />
                    Export 24-Column Report (XLSX)
                  </button>
                </div>
                {exportStatus && (
                  <div className="dock-toast">{exportStatus}</div>
                )}

                <div className="expected-output-table-wrap">
                  <table className="expected-output-table">
                    <thead>
                      <tr>
                        {EXPECTED_OUTPUT_HEADERS.map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {cases.map((c) => {
                        const row = buildExpectedOutputRow(c);
                        return (
                          <tr
                            key={c.id}
                            className={c.id === activeCase.id ? "active-row" : ""}
                            onClick={() => setActiveCaseId(c.id)}
                          >
                            <td>{row.complaint_id}</td>
                            <td className="mono">{row.url}</td>
                            <td className="mono">{row.final_url}</td>
                            <td className="mono">{row.domain}</td>
                            <td>{row.website_type}</td>
                            <td>{row.fraud_type}</td>
                            <td>{row.blacklist_status}</td>
                            <td>{row.blacklist_source}</td>
                            <td>{row.domain_age}</td>
                            <td>{row.hosting_ip}</td>
                            <td>{row.payment_mode}</td>
                            <td>{row.gateway}</td>
                            <td>{row.anonymous_transfer}</td>
                            <td>{row.suspicious_payment}</td>
                            <td>{row.payment_red_flags}</td>
                            <td>{row.website_red_flags}</td>
                            <td>{row.red_flag_percentage}%</td>
                            <td>{row.risk_level}</td>
                            <td>{row.ai_confidence}%</td>
                            <td className="mono">{row.evidence_available}</td>
                            <td>{row.human_verification}</td>
                            <td>{row.remarks}</td>
                            <td>{row.recommended_action}</td>
                            <td className="mono">{row.capture_timestamp}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

      {/* Full-Screen Workspace: INVESTIGATOR NOTEPAD (conversation state preserved when hidden) */}
      <section
        className={`full-workspace-shell ws-notepad ${workspaceMode === "notepad" ? "is-open" : "is-hidden"}`}
        aria-label="Investigator Notepad Workspace"
        aria-hidden={workspaceMode !== "notepad"}
      >
        <div className="fws-header">
          <button
            type="button"
            className="fws-back-btn"
            onClick={() => setWorkspaceMode("room")}
          >
            <ArrowLeft size={15} />
            <span>Back to Investigation Room</span>
          </button>
          <div className="fws-title-group">
            <span className="fws-eyebrow">KAVALAN AI ASSISTANT</span>
            <h2 className="fws-title">
              <Sparkles size={18} />
              <span>Investigator Notepad</span>
              {activeCase && (
                <span className="fws-case-pill mono">{activeCase.complaint_id}</span>
              )}
            </h2>
          </div>
        </div>
        <div className="fws-body fws-body-notepad">
          <NotepadEvidenceBoard activeCase={activeCase} />
          <div className="neb-chat-overlay">
            <NotepadHud
              activeCase={activeCase}
              offlineMode={offlineMode}
            />
          </div>
        </div>
      </section>

      {/* Batch Internet Permission Gate Modal */}
      {pendingBatch && (
        <div
          className="center-glass-modal batch-gate-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Batch Internet Permission Approval"
        >
          <div className="modal-head">
            <h3>
              Batch Internet Permission ({pendingBatch.items.length} URLs)
            </h3>
            <button
              type="button"
              className="modal-close-btn"
              disabled={batchBusy}
              onClick={() => void handleResolveBatch(false)}
              aria-label="Deny batch network access"
            >
              <X size={15} />
            </button>
          </div>
          <div className="modal-body">
            <p className="export-desc">
              Internet access is off by default. Review the full list of
              extracted URLs/domains below. Only URLs/domains will be sent
              externally; complaint text and personal data remain local.
            </p>
            <ul className="batch-url-list">
              {pendingBatch.items.map((item) => (
                <li key={item.case_id} className="batch-url-item">
                  <div className="batch-url-top">
                    <span className="mono">{item.complaint_id}</span>
                    <span className="mono batch-url-str">{item.url}</span>
                  </div>
                  {item.pii_warning && (
                    <div className="batch-warn-pill">{item.pii_warning}</div>
                  )}
                  {item.blocked_reason && (
                    <div className="batch-block-pill">
                      Blocked: {item.blocked_reason}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <div className="export-btn-row">
              <button
                type="button"
                className="btn-export-lg"
                disabled={batchBusy}
                onClick={() => void handleResolveBatch(true)}
              >
                {batchBusy ? "Inspecting Batch..." : "Approve Batch Once"}
              </button>
              <button
                type="button"
                className="btn-deny-batch"
                disabled={batchBusy}
                onClick={() => void handleResolveBatch(false)}
              >
                Deny / Stay Offline
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
