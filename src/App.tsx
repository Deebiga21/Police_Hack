import { useEffect, useMemo, useState } from "react";
import { Download, X } from "lucide-react";
import type {
  CaseRecord,
  RecommendedAction,
  RedFlagCategory,
  VerificationStatus,
} from "./types/kavalan";
import {
  addCaseByUrl,
  exportCasesReport,
  generateNotice,
  getCaseDetail,
  ingestNcrpFile,
  isUsingMockBackend,
  listCases,
  updateScoringWeights,
  verifyCase,
} from "./services/kavalanApi";
import {
  InvestigationScene,
  type ViewMode,
} from "./three/InvestigationScene";
import { PhotoInvestigationRoom } from "./components/PhotoInvestigationRoom";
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
  const [viewMode, setViewMode] = useState<ViewMode>("room");
  const [use3DScene, setUse3DScene] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<HudPanelTab>("table");
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [mockMode, setMockMode] = useState<boolean>(isUsingMockBackend());

  useEffect(() => {
    void listCases().then((loaded) => {
      setCases(loaded);
      if (loaded.length > 0) {
        setActiveCaseId((prev) => prev ?? loaded[0].id);
      }
      setMockMode(isUsingMockBackend());
    });
  }, []);

  const filteredCases = useMemo(() => {
    if (riskFilter === "All") return cases;
    return cases.filter((c) => c.website_risk.risk_level === riskFilter);
  }, [cases, riskFilter]);

  const activeCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) ?? cases[0] ?? null,
    [cases, activeCaseId]
  );

  const handleSelectCase = async (caseItem: CaseRecord) => {
    setActiveCaseId(caseItem.id);
    setViewMode("board");
    setActiveTab("board");
    try {
      const fresh = await getCaseDetail(caseItem.id);
      setCases((prev) => prev.map((c) => (c.id === fresh.id ? fresh : c)));
      setMockMode(isUsingMockBackend());
    } catch {
      // Keep existing caseItem if detail fetch fails
    }
  };

  const handleSelectTab = (tab: HudPanelTab) => {
    setActiveTab(tab);
    setExportStatus(null);
    if (tab === "table") {
      setViewMode("table");
    } else if (tab === "board") {
      setViewMode("board");
    }
  };

  const handleIngest = async (filePath: string) => {
    const updated = await ingestNcrpFile(filePath);
    setCases(updated);
    if (updated.length > 0) {
      setActiveCaseId(updated[0].id);
    }
    setMockMode(isUsingMockBackend());
  };

  const handleAddCaseUrl = async (url: string, complaintId?: string) => {
    const updated = await addCaseByUrl(url, complaintId);
    setCases(updated);
    if (updated.length > 0) {
      setActiveCaseId(updated[0].id);
    }
    setMockMode(isUsingMockBackend());
  };

  const handleVerifyCase = async (
    caseId: string,
    status: VerificationStatus,
    category: string,
    remarks: string,
    action: RecommendedAction
  ) => {
    const updated = await verifyCase(caseId, status, category, remarks, action);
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
      {/* Reference Photograph Investigation Room (default) or 3D Three.js Scene */}
      <div className="scene-layer">
        {use3DScene ? (
          <InvestigationScene
            cases={filteredCases}
            activeCase={activeCase}
            viewMode={viewMode}
            onSelectCase={handleSelectCase}
            onChangeViewMode={setViewMode}
          />
        ) : (
          <PhotoInvestigationRoom
            cases={filteredCases}
            activeCase={activeCase}
            onSelectCase={handleSelectCase}
            onSwitchTo3D={() => setUse3DScene(true)}
          />
        )}
      </div>

      {/* Top Translucent Dark-Glass Bar */}
      <TopBar
        activeCase={activeCase}
        activeTab={activeTab}
        isMockBackend={mockMode}
        onSelectTab={handleSelectTab}
      />

      {/* Left Dock: Case Ingestion & Queue */}
      <TableEdgeControls
        cases={filteredCases}
        activeCaseId={activeCase?.id ?? null}
        activeFilter={riskFilter}
        onFilterChange={setRiskFilter}
        onSelectCase={handleSelectCase}
        onIngestFile={handleIngest}
        onAddCaseUrl={handleAddCaseUrl}
      />

      {/* Right Dock: Evidence Gallery, Correlation Graph & Legal Action */}
      {activeCase && (
        <BoardPinboard
          caseItem={activeCase}
          onVerifyCase={handleVerifyCase}
          onUpdateWeights={handleUpdateWeights}
          onGenerateNotice={generateNotice}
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
                  setActiveTab(viewMode === "board" ? "board" : "table")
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
