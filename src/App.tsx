import { useEffect, useMemo, useState } from "react";
import type {
  CaseRecord,
  RecommendedAction,
  RedFlagCategory,
  VerificationStatus,
} from "./types/kavalan";
import {
  exportCasesReport,
  generateNotice,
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
import {
  TableEdgeControls,
  type RiskFilter,
} from "./components/TableEdgeControls";
import { BoardPinboard } from "./components/BoardPinboard";
import { NotepadHud } from "./components/NotepadHud";
import "./App.css";

export function App() {
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("All");
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [mockMode, setMockMode] = useState<boolean>(isUsingMockBackend());

  useEffect(() => {
    void listCases().then((loaded) => {
      setCases(loaded);
      setMockMode(isUsingMockBackend());
    });
  }, []);

  const filteredCases = useMemo(() => {
    if (riskFilter === "All") return cases;
    return cases.filter((c) => c.website_risk.risk_level === riskFilter);
  }, [cases, riskFilter]);

  const activeCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) ?? null,
    [cases, activeCaseId]
  );

  const monitoringCount = useMemo(
    () => cases.filter((c) => c.intel_status === "Under Monitoring").length,
    [cases]
  );

  const handleSelectCase = (caseItem: CaseRecord) => {
    setActiveCaseId(caseItem.id);
    setViewMode("board");
  };

  const handleBackToDesk = () => {
    setViewMode("table");
  };

  const handleIngest = async (filePath: string) => {
    const updated = await ingestNcrpFile(filePath);
    setCases(updated);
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

  return (
    <div className="kavalan-shell">
      <div className="scene-layer">
        <InvestigationScene
          cases={filteredCases}
          activeCaseId={activeCaseId}
          viewMode={viewMode}
          onSelectCase={handleSelectCase}
        />
      </div>

      {viewMode === "table" && (
        <TableEdgeControls
          activeFilter={riskFilter}
          onFilterChange={setRiskFilter}
          totalCount={filteredCases.length}
          monitoringCount={monitoringCount}
          isMockBackend={mockMode}
          onIngestFile={handleIngest}
        />
      )}

      {viewMode === "board" && activeCase && (
        <BoardPinboard
          caseItem={activeCase}
          onBackToDesk={handleBackToDesk}
          onVerifyCase={handleVerifyCase}
          onUpdateWeights={handleUpdateWeights}
          onGenerateNotice={generateNotice}
          onExportReport={exportCasesReport}
        />
      )}

      <NotepadHud activeCase={activeCase} />
    </div>
  );
}

export default App;
