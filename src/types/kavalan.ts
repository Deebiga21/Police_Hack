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
  | "Access Denied";

export interface CaptureResult {
  redirect_chain?: string[] | null;
  html_sha256?: string | null;
  failure_reason?: string | null;
  status: CaptureStatus;
  http_status: number | null;
  screenshot_path: string | null;
  screenshot_sha256: string | null;
  page_title: string | null;
  visible_text_excerpt: string | null;
  captured_at: string;
}

export interface DomainIntel {
  status?: string | null;
  abuse_email?: string | null;
  contact_email?: string | null;
  certificate_sha256?: string | null;
  ssl_valid_from?: string | null;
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
}

export interface PaymentRedFlag {
  code: string;
  label: string;
  weight: number;
  reason: string;
}

export type IllegalGatewayIndicator = "Yes" | "No" | "Requires Verification";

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
  weighted_score?: number | null;
  source?: string | null;
  prompt_hash?: string | null;
  rationale?: string | null;
  website_type: string;
  fraud_type: string;
  ai_confidence: number;
  website_red_flags: WebsiteRedFlag[];
  red_flag_percentage: number;
  risk_level: RiskLevel;
}

export type DomainRelationType =
  | "Shared IP"
  | "Shared NS"
  | "Shared SSL"
  | "Redirect"
  | "Shared UPI"
  | "Look-alike";

export interface RelatedDomain {
  domain: string;
  relation_type: DomainRelationType;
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

export interface VerificationState {
  status: VerificationStatus;
  verified_category: string | null;
  reviewer_remarks: string;
  verification_id?: string | null;
  verified_at?: string | null;
  supersedes_id?: string | null;
  action_recommended: RecommendedAction;
  screenshot_viewed?: boolean;
  capture_id?: string | null;
  screenshot_sha256_echo?: string | null;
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
  capture: CaptureResult;
  domain_intel: DomainIntel;
  payment_intel: PaymentIntel;
  website_risk: WebsiteRisk;
  related_domains: RelatedDomain[];
  verification: VerificationState;
}
