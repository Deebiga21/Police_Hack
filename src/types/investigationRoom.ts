export type RoomViewpoint = "room" | "table" | "board" | "evidence";

export type EvidenceCardKind =
  | "complaint"
  | "screenshot"
  | "domain"
  | "ip"
  | "tls"
  | "upi"
  | "risk"
  | "notes"
  | "related";

export type PinColor = "red" | "amber" | "blue" | "green";

export type EdgeVerificationStyle = "verified" | "potential" | "unverified";

export interface EvidenceField {
  label: string;
  value: string;
  mono?: boolean;
}

export interface EvidenceNode {
  id: string;
  caseId: string;
  kind: EvidenceCardKind;
  title: string;
  subtitle: string;
  /** Normalized percentage (0-100) within the board coordinate space */
  xPct: number;
  /** Normalized percentage (0-100) within the board coordinate space */
  yPct: number;
  widthPx: number;
  rotationDeg: number;
  pinColor: PinColor;
  badgeText?: string;
  imageUrl?: string | null;
  summary: string;
  sourceRef: string;
  fields: EvidenceField[];
}

export interface EvidenceEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  explanation: string;
  source: string;
  status: EdgeVerificationStyle;
}

export interface BoardSection {
  id: string;
  label: string;
  xPct: number;
}

export interface CaseBoardGraph {
  caseId: string;
  nodes: EvidenceNode[];
  edges: EvidenceEdge[];
  boardWidthUnits?: number;
  sections?: BoardSection[];
}
