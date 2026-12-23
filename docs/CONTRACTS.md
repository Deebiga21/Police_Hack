# Kavalan — Shared Data & IPC Contracts

## 1. Folder Ownership (Zero-Clash Rule)
- `src/` (React + Three.js 3D Desk/Green Board/White Notepad) → **Antigravity (`main`)**
- `src-tauri/src/` (Rust Core, SQLite, DNS/WHOIS/SSL, Risk Scoring, Ollama IPC) → **OpenCode (`feat/backend`)**
- `sidecar/` (Python Playwright passive capture, SHA-256 evidence, Section 79(3)(b) DOCX/PDF) → **Claude (`feat/sidecar`)**
- `scripts/` & `tests/` (Synthetic NCRP XLSX/CSV generators, mock phishing HTML, unit tests) → **Codex (`feat/scripts`)**

## 2. Core Case Record (`CaseRecord` JSON / SQLite Schema)
Every website/indicator extracted from NCRP produces one `CaseRecord`:
- `id`: string (UUID)
- `complaint_id`: string (from NCRP CSV/XLSX)
- `raw_url`: string
- `final_url`: string
- `domain`: string
- `indicators`: `{ urls: string[], social_handles: string[], telegram: string[], whatsapp: string[], emails: string[], phones: string[], upi_ids: string[] }`
- `intel_status`: `"New" | "Previously Reported" | "Blacklisted" | "Under Monitoring" | "Previously Actioned" | "Whitelisted"`
- `blacklist_status`: `"Confirmed Blacklisted" | "Reported" | "Suspected" | "Not Found" | "Unknown"`
- `blacklist_source`: string | null
- `capture`: `{ status: "Success" | "Login Required" | "CAPTCHA" | "Geo-blocked" | "Timeout" | "DNS Failure" | "Suspended" | "Access Denied", http_status: number | null, screenshot_path: string | null, screenshot_sha256: string | null, page_title: string | null, visible_text_excerpt: string | null, captured_at: string }`
- `domain_intel`: `{ registrar: string | null, created_at: string | null, expires_at: string | null, domain_age_days: number | null, nameservers: string[], mx_records: string[], resolved_ips: string[], hosting_org: string | null, asn: string | null, ssl_issuer: string | null, ssl_valid_to: string | null }`
- `payment_intel`: `{ modes: string[], gateway: string | null, gateway_domain: string | null, beneficiary_visible: boolean, anonymous_indicator: boolean, suspicious_indicator: boolean, illegal_gateway_indicator: "Yes" | "No" | "Requires Verification", upi_ids: string[], qr_image_path: string | null, payment_red_flags: Array<{ code: string, label: string, weight: number, reason: string }>, payment_risk_score: number }`
- `website_risk`: `{ website_type: string, fraud_type: string, ai_confidence: number, website_red_flags: Array<{ category: "Domain" | "Content" | "Payment" | "Correlation", label: string, weight: number, reason: string }>, red_flag_percentage: number, risk_level: "Low" | "Medium" | "High" | "Critical" }`
- `related_domains`: Array<{ domain: string, relation_type: "Shared IP" | "Shared NS" | "Shared SSL" | "Redirect" | "Shared UPI" | "Look-alike" }>
- `verification`: `{ status: "Pending" | "Confirmed" | "Rejected" | "Further Examination" | "Benign", verified_category: string | null, reviewer_remarks: string, action_recommended: "Monitor" | "Verify" | "Block" | "Notice" | "Other" }`

## 3. Tauri IPC Commands (`invoke(...)`)
- `ingest_ncrp_file(file_path: string) -> CaseRecord[]`
- `list_cases() -> CaseRecord[]`
- `get_case_detail(case_id: string) -> CaseRecord`
- `verify_case(case_id: string, status: string, category: string, remarks: string, action: string) -> CaseRecord`
- `update_scoring_weights(weights_json: string) -> void`
- `generate_notice(case_id: string, format: "docx" | "pdf") -> string` (returns saved file path)
- `export_cases_report(format: "csv" | "xlsx") -> string`
- `ask_notepad_agent(case_id: string | null, prompt: string) -> { reply: string, action_taken: string | null }`

## 4. Python Sidecar Local HTTP API (`http://127.0.0.1:8765`)
All sidecar requests support the optional `X-Kavalan-Token` shared-secret header (enforced when `KAVALAN_SIDECAR_TOKEN` is set).

- `GET /health` -> returns `{ "status": "ok", "contract_version": "1.0.0", "playwright": boolean, "template_loaded": boolean }`
- `POST /capture` `{ "url": "..." }` -> returns `capture` + `payment_intel` + `visible_text_excerpt`
- `POST /analyze-url` `{ "url": "...", "prior_indicators": object[] | null, "use_llm": boolean }` -> returns:
  - `schema_version`: `"board-1.0"`
  - `generated_at`: string (ISO-8601 UTC)
  - `source`: `"LLM" | "RULE"`
  - `assessment_status`: `"SYSTEM_ASSESSMENT_NOT_VERIFIED"`
  - `case_summary`: string
  - `investigator_brief`: string
  - `risk_score`: number (`0..100`)
  - `risk_level`: `"Low" | "Medium" | "High" | "Critical"`
  - `risk_band`: `"LOW" | "MEDIUM" | "HIGH" | "CRITICAL"`
  - `confidence`: number (`0.0..1.0`)
  - `partial`: boolean
  - `insufficient_data`: boolean
  - `risk_components`: Array<{ component: string, score: number, detail: string }>
  - `red_flags`: Array<{ flag: string, weight: number, evidence: string, source: string }>
  - `ml_assessment`: `{ "available": boolean, "ml_prob": number | null, "ml_risk_score": number | null, "model_name"?: string, "calibration"?: string }`
  - `ml_risk_score`: number | null (`0..100`)
  - `ollama`: `{ "state": "up" | "down" | "model_missing" | "disabled", "model": string, "prompt_hash": string | null, "error": string | null }`
  - `board_nodes`: object[]
  - `board_edges`: object[]
  - `analysis`: object (full passive capture + DNS/WHOIS/TLS/payment analysis)
- `POST /notice` `{ "case": CaseRecord, "format": "docx" | "pdf", "output_dir": "..." }` -> returns `{ "file_path": "..." }` (enforces H1/H2/H5 gates)

## 5. Investigation extensions (1.1.0)

Additive version. Existing 1.x records stay readable. list_ollama_models includes configured_model, the tag used by the Rust client. The optional analyze-url risk_components array reports key, available, points and max_points per criterion group. Monitoring marks repeated non-empty payment ID replacements as P15 in the alert history. All timestamps below are UTC. Commands use the existing snake_case Tauri arguments. Mutations are local, audited and never authorise enforcement.

* `investigation(case_id)` returns `{job: {minutes:number, due:string} | null, history: Entry[], reviews: Entry[], alerts: Entry[], intelligence: object[], thresholds:number[]}`. Entry is `{id:number,case_id:string,at:string,data:object}`. History contains the latest 50 immutable website snapshots (observed fields and changed keys), reviews the latest 50 decisions and flag reviews. Alerts are the latest 50 changes across jobs with a boolean acknowledged field. Intelligence includes domain, source, reason, status, confidence (0–100) and observed_at.
* `configure_monitor(case_id, minutes)` stores a schedule (15–43200 minutes, 0 pauses). Only explicit opt-in and online mode permit a check while the desktop process is running. No follow-up navigation, enforcement or changes to the original verification. `acknowledge_alert(id)` records advisory alert acknowledgement. `export_monitoring(format)` returns a local CSV/XLSX file path. Emit `kavalan://monitor-alert` with case_id and changed on changes.
* `import_intelligence(csv_text)` accepts local UTF-8 CSV with domain,source,reason,status,confidence,observed_at and returns the number imported. Status is Confirmed Blacklisted, Reported, Suspected or Whitelisted. Only an explicit confirmed source can set a blacklist hit. Existing intelligence is retained by source.
* `review_flags(case_id, decisions)` stores an append-only object of website:N or payment:N (zero-based index within the immutable assessment) to Confirmed or Rejected. Unreviewed flags are omitted. This never confirms a case. Existing verify_case includes screenshot_viewed, capture_id and screenshot_sha256_echo, and records the preceding decision ID. Each new verification includes verification_id (UUID) and verified_at (RFC3339 UTC). Draft notices use this recorded timestamp, never the export time. Legacy missing dates display as unavailable.
* `update_scoring_weights(weights_json)` accepts optional thresholds [medium,high,critical] in strictly increasing order within 1–100. Scoring changes affect new assessments only. Risk and payment scores are advisory. `website_risk` may include evaluated, applicable, weighted_score, source, rationale and prompt_hash. Local classification returns a category from the officer category list, integer confidence (0–100), a short rationale and literal suspect social handles. No model-selected destinations. The narration is transient and never part of a serialized case. Domain intelligence may include status, abuse_email, contact_email, ssl_valid_from, certificate_sha256 and cdn. Capture may include failure_reason, redirect_chain and html_sha256. Missing fields mean unknown. Never infer a shared certificate from issuer alone.
* SQLite adds monitor_jobs(case_id,minutes,due), investigation_log(id,case_id,at,kind,data), alert_receipts(id,at), intelligence_feed(domain,source,reason,status,confidence,observed_at) and risk_limits(id,medium,high,critical). Snapshots, reviews and alerts append to investigation_log. Existing captures are never replaced.
* Payment codes P01–P16 follow the numbered payment indicators in section B(g) of the brief. Unavailable authorisation and identity data require manual review. No external payment validation is permitted.

## Change log

| Version | Change |
|---|---|
| 1.1.0 | Add local intelligence, risk configuration, evidence history, review and monitoring interfaces across desktop, Rust, sidecar and tests. |

### Integrated desktop interfaces

The desktop uses the authorised scoring profile and its threshold_medium, threshold_high and threshold_critical fields for new assessments. The evidence workspace offers scheduled checks per case and the monitoring workspace offers batch approval. Both use the same revocable schedule for each original URL and pause offline. The authenticated POST /capture accepts optional raw (default false). With raw true it returns the preserved collector record including capture_id, final_url, redirect_chain, outcome, timestamp_utc, file_hashes, signals, contacts, html_metadata and payment evidence. With raw false it returns the capture and payment_intel envelope. No second navigation is needed.
