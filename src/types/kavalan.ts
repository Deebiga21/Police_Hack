export interface CaseIndicators {
  urls: string[];
  social_handles: string[];
  telegram: string[];
  whatsapp: string[];
  emails: string[];
  phones: string[];
  upi_ids: string[];
}

export type IntelStatus =
  | "New"
  | "Previously Reported"
  | "Blacklisted"
  | "Under Monitoring"
  | "Previously Actioned"
  | "Whitelisted";

export type BlacklistStatus =
  | "Confirmed Blacklisted"
  | "Reported"
  | "Suspected"
  | "Not Found"
  | "Unknown";

export type CaptureStatus =
  | "Success"
  | "Login Required"
  | "CAPTCHA"
  | "Geo-blocked"
  | "Timeout"
  | "DNS Failure"
  | "Suspended"
  | "Access Denied"
  | "Page Unavailable"
  | "Private Profile"
  | "Domain Expired";

export interface PageContacts {
  emails: string[];
  phones: string[];
  telegram: string[];
  whatsapp: string[];
}

export interface PageSignals {
  has_login_form: boolean;
  has_registration_form: boolean;
  has_payment_page: boolean;
  contacts: PageContacts;
  suspicious_claims: string[];
}

export interface HtmlMetaTag {
  name: string;
  content: string;
}

export interface HtmlMetadata {
  lang?: string | null;
  meta_description?: string | null;
  meta_keywords?: string | null;
  canonical_url?: string | null;
  generator?: string | null;
  og_title?: string | null;
  og_site_name?: string | null;
  external_script_domains?: string[];
  form_actions?: string[];
  meta_tags?: HtmlMetaTag[];
}

export interface EvidenceFileHash {
  file_kind: string;
  file_path: string;
  sha256: string;
  size_bytes: number;
}

export interface CaptureResult {
  html_sha256?: string | null;
  failure_reason?: string | null;
  status: CaptureStatus;
  http_status: number | null;
  screenshot_path: string | null;
  screenshot_sha256: string | null;
  page_title: string | null;
  visible_text_excerpt: string | null;
  captured_at: string;
  redirect_chain?: string[];
  error_detail?: string | null;
  page_signals?: PageSignals;
  html_metadata?: HtmlMetadata;
  qr_image_sha256?: string | null;
  file_hashes?: EvidenceFileHash[];
  intelligence_source?: string;
}

export interface HistoricalSnapshotSummary {
  source: string;
  captured_at: string;
  resolved_ips: string[];
  registrar: string | null;
}

export interface DomainIntel {
  status?: string | null;
  abuse_email?: string | null;
  contact_email?: string | null;
  certificate_sha256?: string | null;
  cdn?: string | null;
  registrar: string | null;
  created_at: string | null;
  expires_at: string | null;
  domain_age_days: number | null;
  nameservers: string[];
  mx_records: string[];
  resolved_ips: string[];
  hosting_org: string | null;
  asn: string | null;
  ssl_issuer: string | null;
  ssl_valid_to: string | null;
  domain_status?: string[];
  abuse_emails?: string[];
  legal_contact_emails?: string[];
  registration_details?: string | null;
  aaaa_records?: string[];
  cname_records?: string[];
  txt_records?: string[];
  cdn_proxy?: string | null;
  ssl_subject?: string | null;
  ssl_valid_from?: string | null;
  ssl_san?: string[];
  historical_snapshots?: HistoricalSnapshotSummary[];
}

export interface PaymentRedFlag {
  code: string;
  label: string;
  weight: number;
  reason: string;
}

export type IllegalGatewayIndicator = "Yes" | "No" | "Requires Verification";

export interface PaymentEvidenceItem {
  method: string;
  text: string;
  element_or_image: string;
  page_url: string;
}

export interface PaymentIntel {
  modes: string[];
  gateway: string | null;
  gateway_domain: string | null;
  beneficiary_visible: boolean;
  anonymous_indicator: boolean;
  suspicious_indicator: boolean;
  illegal_gateway_indicator: IllegalGatewayIndicator;
  upi_ids: string[];
  qr_image_path: string | null;
  payment_red_flags: PaymentRedFlag[];
  payment_risk_score: number;
  qr_payloads?: string[];
  payment_evidence?: PaymentEvidenceItem[];
  payment_applicable_criteria?: string[];
  payment_excluded_criteria?: string[];
}

export type RedFlagCategory = "Domain" | "Content" | "Payment" | "Correlation";
export type RiskLevel = "Low" | "Medium" | "High" | "Critical";

export interface WebsiteRedFlag {
  category: RedFlagCategory;
  label: string;
  weight: number;
  reason: string;
}

export interface WebsiteRisk {
  evaluated?: number | null;
  applicable?: number | null;
  source?: string | null;
  prompt_hash?: string | null;
  rationale?: string | null;
  website_type: string;
  fraud_type: string;
  ai_confidence: number;
  website_red_flags: WebsiteRedFlag[];
  red_flag_percentage: number;
  risk_level: RiskLevel;
  flag_count?: number;
  applicable_criteria?: string[];
  excluded_criteria?: string[];
  weighted_score?: number;
  max_applicable_weight?: number;
  ai_reasons?: string[];
  classification_source?: string;
  ai_original_website_type?: string | null;
  ai_original_fraud_type?: string | null;
  ai_original_confidence?: number | null;
  ai_original_reasons?: string[];
}

export type DomainRelationType =
  | "Shared IP"
  | "Shared NS"
  | "Shared SSL"
  | "Registration Pattern"
  | "Redirect"
  | "Shared UPI"
  | "Page Reference"
  | "Historical Overlap"
  | "Look-alike";

export interface RelatedDomain {
  domain: string;
  relation_type: DomainRelationType;
  strength?: "Strong" | "Medium" | "Weak" | string;
  reason?: string;
  matched_value?: string | null;
}

export type VerificationStatus =
  | "Pending"
  | "Confirmed"
  | "Rejected"
  | "Further Examination"
  | "Benign";

export type RecommendedAction =
  | "Monitor"
  | "Verify"
  | "Block"
  | "Notice"
  | "Other";

export interface ConfirmedFlagDecision {
  flag_label: string;
  category: string;
  decision: "Confirmed" | "Rejected" | "Pending";
  note: string;
}

export interface VerificationState {
  status: VerificationStatus;
  verified_category: string | null;
  reviewer_remarks: string;
  action_recommended: RecommendedAction;
  screenshot_viewed?: boolean;
  capture_id?: string | null;
  screenshot_sha256_echo?: string | null;
  supersedes_id?: string | null;
  overrode_system?: boolean;
  verification_id?: string | null;
  verified_website_type?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
  supporting_evidence?: string[];
  confirmed_red_flags?: ConfirmedFlagDecision[];
}

export interface BlacklistHit {
  indicator: string;
  indicator_type: string;
  source: string;
  matched_at: string;
  reason: string;
  category: string;
  source_reliability: string;
  confidence: number;
}

export interface PriorComplaintMatch {
  case_id: string;
  complaint_id: string;
  domain: string;
  matched_on: string;
  verification_status: string;
}

export interface PriorActionMatch {
  case_id: string;
  complaint_id: string;
  action: string;
  status: string;
  recorded_at: string;
}

export interface BlacklistIntel {
  status: BlacklistStatus;
  is_indicator_only: boolean;
  checked_at: string | null;
  error_detail: string | null;
  matches: BlacklistHit[];
  previous_complaints: PriorComplaintMatch[];
  previous_actions: PriorActionMatch[];
}

export interface BackendBoardNode {
  id: string;
  label?: string;
  title?: string;
  type?: string;
  kind?: string;
  category?: string;
  value?: string;
  sublabel?: string;
  subtitle?: string;
  severity?: string;
  risk?: string;
  risk_level?: RiskLevel | string;
  case_id?: string;
  evidence?: string;
  source?: string;
  details?: Record<string, unknown> | Array<{ label: string; value: string; mono?: boolean }>;
  meta?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface BackendBoardEdge {
  id?: string;
  from?: string;
  to?: string;
  source?: string;
  target?: string;
  type?: string;
  relation?: string;
  relation_type?: string;
  label?: string;
  severity?: string;
  status?: string;
  strength?: string;
  evidence?: string;
  reason?: string;
  [key: string]: unknown;
}

export interface CaseRecord {
  id: string;
  complaint_id: string;
  raw_url: string;
  final_url: string;
  domain: string;
  indicators: CaseIndicators;
  intel_status: IntelStatus;
  blacklist_status: BlacklistStatus;
  blacklist_source: string | null;
  blacklist_intel?: BlacklistIntel;
  capture: CaptureResult;
  domain_intel: DomainIntel;
  payment_intel: PaymentIntel;
  website_risk: WebsiteRisk;
  related_domains: RelatedDomain[];
  verification: VerificationState;
  board_nodes?: BackendBoardNode[];
  board_edges?: BackendBoardEdge[];
}
