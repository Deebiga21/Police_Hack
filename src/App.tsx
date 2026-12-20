import { useEffect, useMemo, useState } from "react";
import { Download, X } from "lucide-react";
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
  ingestNcrpFile,
  ingestNcrpUpload,
  isUsingMockBackend,
  listCases,
  listOllamaModels,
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
import { NotepadHud } from "./components/NotepadHud";
import "./App.css";

export function App() {
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("All");
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [viewpoint, setViewpoint] = useState<RoomViewpoint>("room");
  const [activeTab, setActiveTab] = useState<HudPanelTab>("table");
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [mockMode, setMockMode] = useState<boolean>(isUsingMockBackend());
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
    void refreshOllama();
    const timer = setTimeout(() => {
      void refreshOllama();
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  const filteredCases = useMemo(() => {
    if (riskFilter === "All") return cases;
    return cases.filter((c) => c.website_risk.risk_level === riskFilter);
  }, [cases, riskFilter]);

  const activeCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) ?? cases[0] ?? null,
    [cases, activeCaseId]
  );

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

  const handleIngest = async (filePathOrName: string, fileBytes?: number[]) => {
    const updated = fileBytes
      ? await ingestNcrpUpload(filePathOrName, fileBytes)
      : await ingestNcrpFile(filePathOrName);
    setCases(updated);
    if (updated.length > 0) {
      setActiveCaseId(updated[0].id);
    }
    setMockMode(isUsingMockBackend());
  };

  const handleAnalyzeUrl = async (url: string) => {
    const created = await analyzeSingleUrl(url);
    const refreshed = await listCases();
    setCases(refreshed.length > 0 ? refreshed : [created, ...cases]);
    setActiveCaseId(created.id);
    setViewpoint("board");
    setActiveTab("board");
    setMockMode(isUsingMockBackend());
  };

  const handleVerifyCase = async (
    caseId: string,
    status: VerificationStatus,
    category: string,
    remarks: string,
    action: RecommendedAction,
    hitl?: VerifyCaseHitlOptions
  ) => {
    const updated = await verifyCase(caseId, status, category, remarks, action, hitl);
    setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleUpdateWeights = async (
    weights: Record<RedFlagCategory, number>
  ) => {
    await updateScoringWeights(JSON.stringify(weights));
    const refreshed = await listCases();
    setCases(refreshed);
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
          cases={filteredCases}
          activeCase={activeCase}
          viewMode={viewpoint}
          onChangeViewpoint={handleChangeViewpoint}
          onSelectCase={handleSelectCase}
        />
      </div>

      {/* Top Translucent Dark-Glass Bar */}
      <TopBar
        activeCase={activeCase}
        activeTab={activeTab}
        isMockBackend={mockMode}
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
        cases={filteredCases}
        activeCaseId={activeCase?.id ?? null}
        activeFilter={riskFilter}
        onFilterChange={setRiskFilter}
        onSelectCase={handleSelectCase}
        onIngestFile={handleIngest}
        onAnalyzeUrl={handleAnalyzeUrl}
      />

      {/* Right Dock: Evidence Gallery, Correlation Graph & Legal Action */}
      {activeCase && (
        <BoardPinboard
          caseItem={activeCase}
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
                      <strong>Passive Capture ({activeCase.capture.status})</strong>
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
      <NotepadHud activeCase={activeCase} />
    </div>
  );
}

export default App;
