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