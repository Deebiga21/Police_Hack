# CONTRACTS.md — Kavalan Interface Contracts (Single Source of Truth)

| | |
|---|---|
| **Contract version** | `1.0.0` |
| **Applies to** | `main` (React/R3F) · `feat/backend` (Rust/Tauri) · `feat/sidecar` (Python) · `feat/scripts` (data/tests) |
| **Change process** | `AGENTS.md` §4.3 — contract-only PR, SemVer bump, maintainer merge |
| **Precedence** | If code and this document disagree, **this document is right** and the code is a bug. |

Keywords **MUST**, **MUST NOT**, **SHOULD**, **MAY** follow RFC 2119.

---

## 0. Global conventions

| Topic | Convention |
|---|---|
| Timestamps | RFC 3339 **UTC** with `Z`, millisecond precision: `2026-12-14T09:30:15.123Z`. UI converts to IST for display; the notice shows both. |
| JSON keys | `snake_case`. Enum values `UPPER_SNAKE_CASE`. |
| Nullability | Every documented key is **always present**; "not applicable" is `null` (never omitted, never `""`). Arrays are `[]` when empty. |
| IDs | `case_id` = `CASE-{complaint_id}-{seq:02d}` (e.g. `CASE-SYN31612260000123-01`). `capture_id`, `run_id`, `verification_id`, `notice_id`, `alert_id`, `cluster_id` = prefixed ULID (`CAP-…`, `RUN-…`, `VER-…`, `NTC-…`, `ALR-…`, `CLU-…`). |
| **Case definition** | One **case** = one complaint × one suspect URL. A complaint with *N* URLs yields *N* cases (`seq` 1…N). A complaint with no URL yields one case with `target.url = null` (capture stage is `SKIPPED`). |
| Hashes | Lower-case hex SHA-256 (64 chars). |
| Paths | Absolute Windows paths in IPC/HTTP; stored in SQLite as given. Evidence root: `%APPDATA%\Kavalan\evidence\{case_id}\{capture_id}\`. Notices: `%APPDATA%\Kavalan\notices\{case_id}\`. |
| Scores | Integers 0–100. Confidence: float 0.0–1.0. |
| Currency | `amount_lost_inr`: INR, decimal number. |
| Normalisation | URL: lower-case scheme+host, punycode (IDNA) host, strip fragment and default ports, keep path/query. Domain: lower-case, punycode, no trailing dot. Phone: E.164 (`+91…`). UPI VPA: lower-case. Bank account: digits only. |
| Error envelope | See §5.9. |
| Evidence integrity | **Evidence hash** = SHA-256 of the screenshot PNG bytes exactly as stored on disk. |

---

## 1. Requirements traceability (R01–R16)

> Numbering below is the **project's internal numbering** of the 16 capabilities. If the official hackathon problem-statement numbering differs, add a mapping column here via a contract PR; do not renumber IDs used in code.

| ID | Requirement | Primary owner | Schema (§3) | IPC (§5) | Sidecar (§6) |
|---|---|---|---|---|---|
| **R01** | NCRP XLSX/CSV ingestion | BACKEND | `ingest_batches`, `complaints`, `cases` | `ingest_ncrp_file` | — |
| **R02** | Indicator extraction (URL, domain, IP, phone, UPI, bank a/c, email, handle, app, wallet) | BACKEND (+LLM) | `indicators` | `ingest_ncrp_file`, `analyze_case[EXTRACT]` | — |
| **R03** | Local intelligence correlation (against previously ingested cases) | BACKEND | `intel_matches` | `analyze_case[CORRELATE]` | — |
| **R04** | Passive screenshot capture | SIDECAR | `captures` | `analyze_case[CAPTURE]` | `POST /capture` |
| **R05** | SHA-256 evidence hashing & integrity verification | SIDECAR + BACKEND | `captures` (+immutability triggers) | `verify_case`, `generate_notice` | `POST /capture`, `POST /notice` |
| **R06** | Capture failure taxonomy | SIDECAR | `captures.failure_code` | `get_case` | `POST /capture` |
| **R07** | DNS / WHOIS / SSL intelligence | BACKEND | `dns_intel`, `whois_intel`, `ssl_intel` | `analyze_case[DNS,WHOIS,SSL]` | — |
| **R08** | Blacklist checks (local feeds) | BACKEND | `blacklist_*` | `analyze_case[BLACKLIST]` | — |
| **R09** | Payment-mode detection | BACKEND | `payment_findings` | `analyze_case[PAYMENT]` | `POST /capture` (hints) |
| **R10** | Red-flag scoring | BACKEND | `red_flags` | `analyze_case[PAYMENT]` | `POST /capture` (hints) |
| **R11** | Overall risk scoring | BACKEND | `risk_assessments` | `analyze_case[RISK]` | — |
| **R12** | Fraud classification | BACKEND (+LLM) | `classifications` | `analyze_case[CLASSIFY]` | — |
| **R13** | Human verification (HITL) | BACKEND + FRONTEND | `verifications` | `verify_case` | — |
| **R14** | Infrastructure clustering | BACKEND | `clusters`, `cluster_members`, `cluster_edges` | `get_clusters` | — |
| **R15** | Section 79(3)(b) DOCX/PDF notice generation | SIDECAR + BACKEND | `notices` | `generate_notice` | `POST /notice` |
| **R16** | Periodic monitoring & alerts | BACKEND | `monitoring_*`, `alerts` | `monitor_control` | `POST /capture` |

---

## 2. Shared enumerations

```text
CaseStatus          INGESTED | ANALYZING | ANALYZED | VERIFIED_CONFIRMED | VERIFIED_REJECTED
                    | NEEDS_MORE_INFO | NOTICE_DRAFTED | CLOSED
AnalysisState       NOT_STARTED | RUNNING | COMPLETE | PARTIAL | FAILED
Stage               EXTRACT | CORRELATE | CAPTURE | DNS | WHOIS | SSL | BLACKLIST
                    | PAYMENT | RISK | CLASSIFY | CLUSTER
StageStatus         PENDING | RUNNING | OK | FAILED | SKIPPED
IndicatorType       URL | DOMAIN | IP | PHONE | UPI_VPA | BANK_ACCOUNT | IFSC | EMAIL
                    | SOCIAL_HANDLE | APP_NAME | CRYPTO_WALLET | TRANSACTION_ID
IndicatorSource     NCRP_FIELD | REGEX | LLM | CAPTURE | DNS
RiskBand            LOW(0-24) | MEDIUM(25-49) | HIGH(50-74) | CRITICAL(75-100)
FraudCategory       FAKE_ECOMMERCE | PHISHING_CREDENTIAL | FAKE_INVESTMENT_PLATFORM
                    | FAKE_LOAN_APP_SITE | FAKE_JOB_OR_TASK | GOVT_UTILITY_IMPERSONATION
                    | FAKE_CUSTOMER_CARE | LOTTERY_PRIZE | FAKE_CHARITY
                    | APK_MALWARE_DISTRIBUTION | OTHER_FRAUD | NOT_FRAUD | UNDETERMINED
PaymentMode         UPI_VPA | UPI_QR | BANK_TRANSFER | CARD | NET_BANKING | WALLET
                    | CRYPTO | GIFT_CARD | COD | OTHER | NONE_OBSERVED
ClassificationSource RULE | LLM | HUMAN
VerificationDecision CONFIRMED | REJECTED | NEEDS_MORE_INFO
AlertType           WENT_OFFLINE | CAME_ONLINE | CONTENT_CHANGED | REDIRECT_CHANGED
                    | DNS_CHANGED | SSL_CHANGED | NEW_BLACKLIST_HIT | PAYMENT_DETAILS_CHANGED
Severity            INFO | WARNING | CRITICAL
IntermediaryType    HOSTING_PROVIDER | REGISTRAR | CDN | SOCIAL_PLATFORM | MARKETPLACE
                    | APP_STORE | ISP | OTHER
RankCode (ordered)  CONSTABLE < HEAD_CONSTABLE < SI < INSPECTOR < DSP < ASP < SP
                    < DIG < IG < ADGP < DGP
```

### 2.1 Failure taxonomy (R06) — `FailureCode`

| Code | Meaning | Typical Chromium signal | Retryable |
|---|---|---|---|
| `INVALID_URL` | Malformed / disallowed URL (userinfo, bad scheme, > 2048 chars) | pre-flight | no |
| `UNSUPPORTED_SCHEME` | Non-http(s) scheme or redirect to one (`upi://`, `intent://`) | pre-flight / redirect | no |
| `BLOCKED_BY_POLICY` | SSRF guard / passive guard refused the target | pre-flight | no |
| `DNS_NXDOMAIN` | Domain does not exist | `ERR_NAME_NOT_RESOLVED` | no |
| `DNS_TIMEOUT` | Resolver timeout / SERVFAIL | `ERR_NAME_RESOLUTION_FAILED` | yes |
| `TCP_CONNECT_REFUSED` | Connection refused / reset | `ERR_CONNECTION_REFUSED/RESET` | yes |
| `TCP_TIMEOUT` | Connect timeout / host unreachable | `ERR_CONNECTION_TIMED_OUT`, `ERR_ADDRESS_UNREACHABLE` | yes |
| `TLS_HANDSHAKE_FAILED` | Protocol / handshake error | `ERR_SSL_PROTOCOL_ERROR` | yes |
| `TLS_CERT_INVALID` | Certificate invalid **and** page could not be rendered (when render succeeds with warnings the capture is `SUCCESS` and `tls_warnings` is populated) | `ERR_CERT_*` | no |
| `HTTP_4XX` | Final status 400–499 (page body still captured when renderable; see note) | status | no |
| `HTTP_5XX` | Final status 500–599 | status | yes |
| `NAV_TIMEOUT` | Navigation exceeded `nav_timeout_ms` | Playwright `TimeoutError` | yes |
| `REDIRECT_LOOP` | Redirects exceeded `max_redirects` or looped | `ERR_TOO_MANY_REDIRECTS` | no |
| `BOT_CHALLENGE` | CAPTCHA / JS challenge / WAF interstitial detected (not bypassed) | heuristics | no |
| `GEO_BLOCKED` | Access-denied page indicating geo/IP restriction | heuristics | no |
| `SUSPENDED_PAGE` | Host/registrar/"account suspended"/takedown parking page | heuristics | no |
| `CONTENT_EMPTY` | Blank/near-empty render (< 200 visible chars and no images) | heuristics | yes |
| `DOWNLOAD_BLOCKED` | Main navigation was a file download (blocked per P7) | download event | no |
| `PAGE_TOO_LARGE` | Exceeded `max_page_bytes` | guard | no |
| `RENDER_CRASH` | Browser/page crash | Playwright | yes |
| `SIDECAR_UNAVAILABLE` | *(Backend-synthesised)* sidecar unreachable/timeout | transport | yes |
| `UNKNOWN` | Anything else (detail populated) | — | yes |

> **Note (HTTP_4XX/5XX, SUSPENDED_PAGE, BOT_CHALLENGE, GEO_BLOCKED, CONTENT_EMPTY):** when a screenshot **was** taken, the capture still has `status = "FAILED"` with the code, **and** `screenshot` is populated (evidence of the error page). A `FAILED` capture with a screenshot is **not** eligible for `CONFIRMED` verification unless the officer explicitly acknowledges it (`acknowledge_failed_capture = true`, §5.5).

---

## 3. SQLite schema (R01–R16)

File: `src-tauri/migrations/0001_init.sql`. Applied by BACKEND. Database file: `%APPDATA%\Kavalan\kavalan.db`.

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA user_version = 1;               -- = contract major version

------------------------------------------------------------------
-- Meta & settings
------------------------------------------------------------------
CREATE TABLE schema_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);                                      -- contract_version, created_at

CREATE TABLE app_settings (             -- see §3.1 for keys
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE officers (                 -- upserted from OfficerProfile on use
  officer_id   TEXT PRIMARY KEY,        -- = badge_no
  name         TEXT NOT NULL,
  rank_code    TEXT NOT NULL CHECK (rank_code IN
                 ('CONSTABLE','HEAD_CONSTABLE','SI','INSPECTOR','DSP','ASP','SP','DIG','IG','ADGP','DGP')),
  designation  TEXT NOT NULL,
  unit         TEXT NOT NULL,
  email        TEXT NOT NULL,
  phone        TEXT NOT NULL,
  is_issuing_authority INTEGER NOT NULL DEFAULT 0 CHECK (is_issuing_authority IN (0,1)),
  updated_at   TEXT NOT NULL
);

------------------------------------------------------------------
-- R01 Ingestion
------------------------------------------------------------------
CREATE TABLE ingest_batches (
  batch_id        TEXT PRIMARY KEY,
  source_filename TEXT NOT NULL,
  source_format   TEXT NOT NULL CHECK (source_format IN ('xlsx','csv')),
  source_sha256   TEXT NOT NULL,
  sheet_name      TEXT,
  rows_total      INTEGER NOT NULL,
  rows_accepted   INTEGER NOT NULL,
  rows_rejected   INTEGER NOT NULL,
  duplicates_skipped INTEGER NOT NULL DEFAULT 0,
  cases_created   INTEGER NOT NULL,
  errors_json     TEXT NOT NULL DEFAULT '[]',
  started_at      TEXT NOT NULL,
  finished_at     TEXT NOT NULL
);

CREATE TABLE complaints (               -- one row per NCRP acknowledgement number
  complaint_id           TEXT PRIMARY KEY,
  batch_id               TEXT NOT NULL REFERENCES ingest_batches(batch_id),
  row_number             INTEGER NOT NULL,
  complaint_date         TEXT,          -- ISO date
  incident_date          TEXT,
  category_reported      TEXT,
  sub_category           TEXT,
  state                  TEXT,
  district               TEXT,
  amount_lost_inr        REAL CHECK (amount_lost_inr IS NULL OR amount_lost_inr >= 0),
  payment_mode_reported  TEXT,
  transaction_id         TEXT,
  narration              TEXT,
  raw_row_json           TEXT NOT NULL, -- victim-identifying columns already dropped
  ingested_at            TEXT NOT NULL
);

CREATE TABLE cases (
  case_id        TEXT PRIMARY KEY,
  complaint_id   TEXT NOT NULL REFERENCES complaints(complaint_id) ON DELETE CASCADE,
  seq            INTEGER NOT NULL CHECK (seq >= 1),
  target_url     TEXT,                  -- normalised; NULL if complaint had no URL
  target_domain  TEXT,
  status         TEXT NOT NULL DEFAULT 'INGESTED' CHECK (status IN
                   ('INGESTED','ANALYZING','ANALYZED','VERIFIED_CONFIRMED','VERIFIED_REJECTED',
                    'NEEDS_MORE_INFO','NOTICE_DRAFTED','CLOSED')),
  analysis_state TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (analysis_state IN
                   ('NOT_STARTED','RUNNING','COMPLETE','PARTIAL','FAILED')),
  current_stage  TEXT,
  monitoring_enabled INTEGER NOT NULL DEFAULT 0 CHECK (monitoring_enabled IN (0,1)),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  UNIQUE (complaint_id, seq)
);
CREATE INDEX idx_cases_status ON cases(status);
CREATE INDEX idx_cases_domain ON cases(target_domain);

------------------------------------------------------------------
-- R02 Indicators / R03 Correlation
------------------------------------------------------------------
CREATE TABLE indicators (
  indicator_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id          TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  type             TEXT NOT NULL CHECK (type IN
                     ('URL','DOMAIN','IP','PHONE','UPI_VPA','BANK_ACCOUNT','IFSC','EMAIL',
                      'SOCIAL_HANDLE','APP_NAME','CRYPTO_WALLET','TRANSACTION_ID')),
  value            TEXT NOT NULL,       -- as found
  normalized_value TEXT NOT NULL,
  source           TEXT NOT NULL CHECK (source IN ('NCRP_FIELD','REGEX','LLM','CAPTURE','DNS')),
  confidence       REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  evidence_span    TEXT,                -- snippet of narration/page where found
  created_at       TEXT NOT NULL,
  UNIQUE (case_id, type, normalized_value)
);
CREATE INDEX idx_ind_lookup ON indicators(type, normalized_value);

CREATE TABLE intel_matches (
  match_id         INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id          TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  matched_case_id  TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  indicator_type   TEXT NOT NULL,
  normalized_value TEXT NOT NULL,
  match_kind       TEXT NOT NULL CHECK (match_kind IN ('EXACT','NORMALIZED','FUZZY')),
  similarity       REAL NOT NULL CHECK (similarity BETWEEN 0 AND 1),
  created_at       TEXT NOT NULL,
  CHECK (case_id <> matched_case_id),
  UNIQUE (case_id, matched_case_id, indicator_type, normalized_value)
);

------------------------------------------------------------------
-- Analysis runs
------------------------------------------------------------------
CREATE TABLE analysis_runs (
  run_id       TEXT PRIMARY KEY,
  case_id      TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  trigger      TEXT NOT NULL CHECK (trigger IN ('USER','MONITOR','INGEST')),
  stages_json  TEXT NOT NULL,           -- [{stage,status,started_at,finished_at,error_code}]
  ollama_state TEXT NOT NULL CHECK (ollama_state IN ('up','down','model_missing')),
  ollama_model TEXT,
  state        TEXT NOT NULL CHECK (state IN ('RUNNING','COMPLETE','PARTIAL','FAILED')),
  started_at   TEXT NOT NULL,
  finished_at  TEXT
);

------------------------------------------------------------------
-- R04–R06 Captures (immutable evidence)
------------------------------------------------------------------
CREATE TABLE captures (
  capture_id          TEXT PRIMARY KEY,
  case_id             TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  run_id              TEXT REFERENCES analysis_runs(run_id),
  is_monitoring       INTEGER NOT NULL DEFAULT 0 CHECK (is_monitoring IN (0,1)),
  requested_url       TEXT NOT NULL,
  final_url           TEXT,
  redirect_chain_json TEXT NOT NULL DEFAULT '[]',
  http_status         INTEGER,
  server_ip           TEXT,
  page_title          TEXT,
  status              TEXT NOT NULL CHECK (status IN ('SUCCESS','FAILED')),
  failure_code        TEXT CHECK (failure_code IN
                        ('INVALID_URL','UNSUPPORTED_SCHEME','BLOCKED_BY_POLICY','DNS_NXDOMAIN','DNS_TIMEOUT',
                         'TCP_CONNECT_REFUSED','TCP_TIMEOUT','TLS_HANDSHAKE_FAILED','TLS_CERT_INVALID',
                         'HTTP_4XX','HTTP_5XX','NAV_TIMEOUT','REDIRECT_LOOP','BOT_CHALLENGE','GEO_BLOCKED',
                         'SUSPENDED_PAGE','CONTENT_EMPTY','DOWNLOAD_BLOCKED','PAGE_TOO_LARGE','RENDER_CRASH',
                         'SIDECAR_UNAVAILABLE','UNKNOWN')),
  failure_detail      TEXT,
  retryable           INTEGER CHECK (retryable IN (0,1)),
  screenshot_path     TEXT,
  screenshot_sha256   TEXT,
  screenshot_bytes    INTEGER,
  screenshot_width    INTEGER,
  screenshot_height   INTEGER,
  html_path           TEXT,
  html_sha256         TEXT,
  text_excerpt        TEXT,
  text_simhash        TEXT,             -- 64-bit hex, for monitoring change detection
  forms_json          TEXT NOT NULL DEFAULT '[]',
  payment_hints_json  TEXT NOT NULL DEFAULT '[]',
  contact_hints_json  TEXT NOT NULL DEFAULT '{}',
  tls_warnings_json   TEXT NOT NULL DEFAULT '[]',
  passive_guard_json  TEXT NOT NULL DEFAULT '{}',
  tooling_json        TEXT NOT NULL DEFAULT '{}',
  captured_at         TEXT NOT NULL,
  duration_ms         INTEGER NOT NULL,
  integrity_checked_at TEXT,            -- last successful re-hash by BACKEND
  CHECK ( (status = 'SUCCESS' AND screenshot_sha256 IS NOT NULL AND screenshot_path IS NOT NULL
           AND failure_code IS NULL)
       OR (status = 'FAILED'  AND failure_code IS NOT NULL) )
);
CREATE INDEX idx_captures_case ON captures(case_id, captured_at);

-- P14: evidence is write-once
CREATE TRIGGER captures_evidence_immutable
BEFORE UPDATE OF screenshot_path, screenshot_sha256, screenshot_bytes, html_path, html_sha256,
                 captured_at, final_url, requested_url, status ON captures
BEGIN SELECT RAISE(ABORT, 'EVIDENCE_IMMUTABLE'); END;
-- (captures_no_delete trigger is created after `notices`, see R15 block)

------------------------------------------------------------------
-- R07 DNS / WHOIS / SSL
------------------------------------------------------------------
CREATE TABLE dns_intel (
  dns_id          INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id         TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  run_id          TEXT REFERENCES analysis_runs(run_id),
  domain          TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('OK','NXDOMAIN','TIMEOUT','ERROR')),
  a_json          TEXT NOT NULL DEFAULT '[]',
  aaaa_json       TEXT NOT NULL DEFAULT '[]',
  cname_json      TEXT NOT NULL DEFAULT '[]',
  mx_json         TEXT NOT NULL DEFAULT '[]',
  ns_json         TEXT NOT NULL DEFAULT '[]',
  txt_json        TEXT NOT NULL DEFAULT '[]',
  min_ttl         INTEGER,
  reverse_dns_json TEXT NOT NULL DEFAULT '{}',   -- {ip: ptr}
  asn_json        TEXT NOT NULL DEFAULT '[]',    -- [{ip, asn, org, country}]
  error_detail    TEXT,
  queried_at      TEXT NOT NULL
);

CREATE TABLE whois_intel (
  whois_id           INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id            TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  run_id             TEXT REFERENCES analysis_runs(run_id),
  domain             TEXT NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('OK','NOT_FOUND','RATE_LIMITED','ERROR')),
  source             TEXT CHECK (source IN ('WHOIS','RDAP')),
  registrar          TEXT,
  registrar_iana_id  TEXT,
  domain_created_at  TEXT,
  domain_updated_at  TEXT,
  domain_expires_at  TEXT,
  domain_age_days    INTEGER,
  registrant_org     TEXT,
  registrant_country TEXT,
  registrant_email   TEXT,              -- only if publicly visible (not redacted)
  privacy_redacted   INTEGER CHECK (privacy_redacted IN (0,1)),
  name_servers_json  TEXT NOT NULL DEFAULT '[]',
  status_flags_json  TEXT NOT NULL DEFAULT '[]',
  raw_text           TEXT,
  error_detail       TEXT,
  queried_at         TEXT NOT NULL
);

CREATE TABLE ssl_intel (
  ssl_id            INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id           TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  run_id            TEXT REFERENCES analysis_runs(run_id),
  host              TEXT NOT NULL,
  port              INTEGER NOT NULL DEFAULT 443,
  status            TEXT NOT NULL CHECK (status IN ('OK','NO_TLS','HANDSHAKE_FAILED','TIMEOUT','ERROR')),
  tls_version       TEXT,
  subject_cn        TEXT,
  issuer_org        TEXT,
  issuer_cn         TEXT,
  serial            TEXT,
  not_before        TEXT,
  not_after         TEXT,
  cert_age_days     INTEGER,
  san_json          TEXT NOT NULL DEFAULT '[]',
  fingerprint_sha256 TEXT,
  is_self_signed    INTEGER CHECK (is_self_signed IN (0,1)),
  is_expired        INTEGER CHECK (is_expired IN (0,1)),
  hostname_match    INTEGER CHECK (hostname_match IN (0,1)),
  chain_valid       INTEGER CHECK (chain_valid IN (0,1)),
  error_detail      TEXT,
  queried_at        TEXT NOT NULL
);

------------------------------------------------------------------
-- R08 Blacklists (local feeds loaded from data/blacklists/*.csv)
------------------------------------------------------------------
CREATE TABLE blacklist_sources (
  source_id   TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  version     TEXT NOT NULL,
  sha256      TEXT NOT NULL,
  entry_count INTEGER NOT NULL,
  loaded_at   TEXT NOT NULL
);
CREATE TABLE blacklist_entries (
  source_id        TEXT NOT NULL REFERENCES blacklist_sources(source_id) ON DELETE CASCADE,
  entry_type       TEXT NOT NULL CHECK (entry_type IN
                     ('URL','DOMAIN','IP','PHONE','UPI_VPA','BANK_ACCOUNT','EMAIL')),
  value_normalized TEXT NOT NULL,
  added_at         TEXT,
  PRIMARY KEY (source_id, entry_type, value_normalized)
);
CREATE TABLE blacklist_hits (
  hit_id        INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id       TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  indicator_id  INTEGER NOT NULL REFERENCES indicators(indicator_id) ON DELETE CASCADE,
  source_id     TEXT NOT NULL REFERENCES blacklist_sources(source_id),
  entry_type    TEXT NOT NULL,
  matched_value TEXT NOT NULL,
  checked_at    TEXT NOT NULL,
  UNIQUE (case_id, indicator_id, source_id)
);

------------------------------------------------------------------
-- R09/R10 Payment & red flags
------------------------------------------------------------------
CREATE TABLE payment_findings (
  finding_id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id    TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  mode       TEXT NOT NULL CHECK (mode IN ('UPI_VPA','UPI_QR','BANK_TRANSFER','CARD','NET_BANKING',
                                           'WALLET','CRYPTO','GIFT_CARD','COD','OTHER','NONE_OBSERVED')),
  identifier TEXT NOT NULL DEFAULT '',  -- VPA / account / wallet; '' if none
  source     TEXT NOT NULL CHECK (source IN ('NCRP','CAPTURE','LLM')),
  context    TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (case_id, mode, identifier)
);
CREATE TABLE red_flags (
  flag_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id    TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  code       TEXT NOT NULL,             -- see §8.2
  domain     TEXT NOT NULL CHECK (domain IN ('PAYMENT','PAGE','INFRA','INTEL')),
  weight     INTEGER NOT NULL CHECK (weight BETWEEN 0 AND 100),
  evidence   TEXT,
  source     TEXT NOT NULL CHECK (source IN ('RULE','LLM')),
  created_at TEXT NOT NULL,
  UNIQUE (case_id, code)
);

------------------------------------------------------------------
-- R11 Risk / R12 Classification
------------------------------------------------------------------
CREATE TABLE risk_assessments (
  risk_id         INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id         TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  run_id          TEXT REFERENCES analysis_runs(run_id),
  score           INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  band            TEXT NOT NULL CHECK (band IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  confidence      REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  partial         INTEGER NOT NULL CHECK (partial IN (0,1)),
  components_json TEXT NOT NULL,
  engine_version  TEXT NOT NULL,
  is_current      INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0,1)),
  computed_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_risk_current ON risk_assessments(case_id) WHERE is_current = 1;

CREATE TABLE classifications (
  class_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id      TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  run_id       TEXT REFERENCES analysis_runs(run_id),
  category     TEXT NOT NULL CHECK (category IN
                 ('FAKE_ECOMMERCE','PHISHING_CREDENTIAL','FAKE_INVESTMENT_PLATFORM','FAKE_LOAN_APP_SITE',
                  'FAKE_JOB_OR_TASK','GOVT_UTILITY_IMPERSONATION','FAKE_CUSTOMER_CARE','LOTTERY_PRIZE',
                  'FAKE_CHARITY','APK_MALWARE_DISTRIBUTION','OTHER_FRAUD','NOT_FRAUD','UNDETERMINED')),
  subcategory  TEXT,
  confidence   REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  rationale    TEXT NOT NULL,
  source       TEXT NOT NULL CHECK (source IN ('RULE','LLM','HUMAN')),
  model        TEXT,
  prompt_hash  TEXT,
  is_current   INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0,1)),
  created_at   TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_class_current ON classifications(case_id) WHERE is_current = 1;

------------------------------------------------------------------
-- R13 Human verification (append-only)
------------------------------------------------------------------
CREATE TABLE verifications (
  verification_id              TEXT PRIMARY KEY,
  case_id                      TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  officer_id                   TEXT NOT NULL REFERENCES officers(officer_id),
  decision                     TEXT NOT NULL CHECK (decision IN ('CONFIRMED','REJECTED','NEEDS_MORE_INFO')),
  final_category               TEXT,
  final_subcategory            TEXT,
  fraud_summary                TEXT,    -- officer-confirmed text printed on notice
  legal_provisions             TEXT,    -- officer-confirmed text printed on notice
  overrode_system              INTEGER NOT NULL DEFAULT 0 CHECK (overrode_system IN (0,1)),
  remarks                      TEXT,
  capture_id                   TEXT REFERENCES captures(capture_id),
  screenshot_viewed            INTEGER NOT NULL DEFAULT 0 CHECK (screenshot_viewed IN (0,1)),
  evidence_sha256_acknowledged TEXT,
  acknowledged_failed_capture  INTEGER NOT NULL DEFAULT 0 CHECK (acknowledged_failed_capture IN (0,1)),
  supersedes_id                TEXT REFERENCES verifications(verification_id),
  verified_at                  TEXT NOT NULL,
  CHECK (decision <> 'CONFIRMED' OR
         (final_category IS NOT NULL AND final_category NOT IN ('NOT_FRAUD','UNDETERMINED')
          AND fraud_summary IS NOT NULL AND legal_provisions IS NOT NULL
          AND capture_id IS NOT NULL AND screenshot_viewed = 1
          AND evidence_sha256_acknowledged IS NOT NULL)),
  CHECK (overrode_system = 0 OR (remarks IS NOT NULL AND length(remarks) > 0))
);
CREATE TRIGGER verifications_no_update BEFORE UPDATE ON verifications
BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER verifications_no_delete BEFORE DELETE ON verifications
BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;

------------------------------------------------------------------
-- R14 Infrastructure clustering
------------------------------------------------------------------
CREATE TABLE clusters (
  cluster_id  TEXT PRIMARY KEY,
  label       TEXT NOT NULL,
  confidence  REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  basis_json  TEXT NOT NULL,            -- ["SHARED_IP","SHARED_UPI_VPA",...]
  size        INTEGER NOT NULL CHECK (size >= 2),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE TABLE cluster_members (
  cluster_id TEXT NOT NULL REFERENCES clusters(cluster_id) ON DELETE CASCADE,
  case_id    TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  PRIMARY KEY (cluster_id, case_id)
);
CREATE TABLE cluster_edges (
  edge_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  cluster_id   TEXT NOT NULL REFERENCES clusters(cluster_id) ON DELETE CASCADE,
  case_a       TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  case_b       TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  shared_type  TEXT NOT NULL,           -- see §10
  shared_value TEXT NOT NULL,
  strength     TEXT NOT NULL CHECK (strength IN ('STRONG','WEAK')),
  CHECK (case_a < case_b),
  UNIQUE (case_a, case_b, shared_type, shared_value)
);

------------------------------------------------------------------
-- R15 Notices
------------------------------------------------------------------
CREATE TABLE notices (
  notice_id               TEXT PRIMARY KEY,
  reference_no            TEXT NOT NULL UNIQUE,
  case_id                 TEXT NOT NULL REFERENCES cases(case_id),
  verification_id         TEXT NOT NULL REFERENCES verifications(verification_id),
  capture_id              TEXT NOT NULL REFERENCES captures(capture_id),
  issuing_officer_id      TEXT NOT NULL REFERENCES officers(officer_id),
  prepared_by_officer_id  TEXT NOT NULL REFERENCES officers(officer_id),
  intermediary_json       TEXT NOT NULL,
  template_version        TEXT NOT NULL,
  template_sha256         TEXT NOT NULL,
  compliance_window_hours INTEGER NOT NULL CHECK (compliance_window_hours > 0),
  docx_path               TEXT,
  docx_sha256             TEXT,
  pdf_path                TEXT,
  pdf_sha256              TEXT,
  status                  TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUPERSEDED')),
  generated_at            TEXT NOT NULL,
  CHECK (docx_path IS NOT NULL OR pdf_path IS NOT NULL)
);
-- H1 defence in depth
CREATE TRIGGER notices_require_confirmed BEFORE INSERT ON notices
WHEN NOT EXISTS (SELECT 1 FROM verifications v
                 WHERE v.verification_id = NEW.verification_id
                   AND v.case_id = NEW.case_id AND v.decision = 'CONFIRMED'
                   AND v.capture_id = NEW.capture_id)
BEGIN SELECT RAISE(ABORT, 'NOT_VERIFIED'); END;

-- P14: evidence referenced by a verification or notice can never be deleted
CREATE TRIGGER captures_no_delete BEFORE DELETE ON captures
WHEN EXISTS (SELECT 1 FROM verifications v WHERE v.capture_id = OLD.capture_id)
  OR EXISTS (SELECT 1 FROM notices n WHERE n.capture_id = OLD.capture_id)
BEGIN SELECT RAISE(ABORT, 'EVIDENCE_IMMUTABLE'); END;

------------------------------------------------------------------
-- R16 Monitoring & alerts
------------------------------------------------------------------
CREATE TABLE monitoring_targets (
  target_id           TEXT PRIMARY KEY,
  case_id             TEXT NOT NULL UNIQUE REFERENCES cases(case_id) ON DELETE CASCADE,
  url                 TEXT NOT NULL,
  enabled             INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  interval_minutes    INTEGER NOT NULL CHECK (interval_minutes >= 60),
  baseline_capture_id TEXT REFERENCES captures(capture_id),
  last_capture_id     TEXT REFERENCES captures(capture_id),
  last_state          TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (last_state IN ('UP','DOWN','UNKNOWN')),
  last_run_at         TEXT,
  next_run_at         TEXT,
  created_at          TEXT NOT NULL
);
CREATE TABLE monitoring_runs (
  mrun_id      TEXT PRIMARY KEY,
  target_id    TEXT NOT NULL REFERENCES monitoring_targets(target_id) ON DELETE CASCADE,
  capture_id   TEXT REFERENCES captures(capture_id),
  outcome      TEXT NOT NULL CHECK (outcome IN ('OK','FAILED','SKIPPED')),
  changes_json TEXT NOT NULL DEFAULT '[]',
  started_at   TEXT NOT NULL,
  finished_at  TEXT NOT NULL
);
CREATE TABLE alerts (
  alert_id   TEXT PRIMARY KEY,
  target_id  TEXT NOT NULL REFERENCES monitoring_targets(target_id) ON DELETE CASCADE,
  case_id    TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN ('WENT_OFFLINE','CAME_ONLINE','CONTENT_CHANGED','REDIRECT_CHANGED',
                                           'DNS_CHANGED','SSL_CHANGED','NEW_BLACKLIST_HIT','PAYMENT_DETAILS_CHANGED')),
  severity   TEXT NOT NULL CHECK (severity IN ('INFO','WARNING','CRITICAL')),
  summary    TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  dedup_key  TEXT NOT NULL,
  created_at TEXT NOT NULL,
  acked_at   TEXT,
  acked_by   TEXT REFERENCES officers(officer_id)
);
CREATE INDEX idx_alerts_open ON alerts(acked_at, created_at);
CREATE INDEX idx_alerts_dedup ON alerts(dedup_key, created_at);

------------------------------------------------------------------
-- H9 Audit (hash-chained, append-only)
------------------------------------------------------------------
CREATE TABLE audit_log (
  seq          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts           TEXT NOT NULL,
  actor_type   TEXT NOT NULL CHECK (actor_type IN ('SYSTEM','OFFICER','PIPELINE')),
  actor_id     TEXT NOT NULL,
  action       TEXT NOT NULL,           -- e.g. INGEST_BATCH, STAGE_DONE, VERIFY, NOTICE_GENERATED
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  prev_hash    TEXT NOT NULL,           -- entry_hash of previous row ('0'*64 for first)
  entry_hash   TEXT NOT NULL            -- sha256(prev_hash || ts || actor_id || action || entity_id || payload_json)
);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT,'APPEND_ONLY'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT,'APPEND_ONLY'); END;
```

### 3.1 `app_settings` keys

| Key | Default | Notes |
|---|---|---|
| `contract_version` | `1.0.0` | |
| `issuing_authority_min_rank` | `DIG` | Rank gate (H5). Officers at/above this rank get `is_issuing_authority = 1`. |
| `compliance_window_hours` | *(unset)* | **No trusted default.** The maintainer sets it from the currently gazetted Rule 3(1)(d). If unset, `generate_notice` fails with `SETTINGS_INCOMPLETE`. (Public sources report 36 h under the Oct 2025 amendment and a later reduction reported in 2026 — **verify before release**.) |
| `preservation_days` | `180` | Evidence-preservation period printed in the notice. Verify against current rules. |
| `place` | `Chennai` | Place of issue. |
| `letterhead_address` | *(unset)* | Required for notice generation. |
| `notice_reference_prefix` | `TNCCW` | Reference number: `{prefix}/{YYYY}/{seq:05d}`. |
| `monitor_default_interval_minutes` | `360` | Minimum 60. |
| `ollama_model` | `gemma4:e4b` | |
| `capture_user_agent_profile` | `desktop_chrome` | `desktop_chrome` \| `mobile_android`. |

---

## 4. `CaseRecord` — canonical JSON payload

`CaseRecord` is the aggregate returned by `get_case`, `analyze_case`, `verify_case` (embedded) and `generate_notice` (embedded). It is assembled by BACKEND from the tables above. **Every key is always present** (§0).

### 4.1 TypeScript definition (normative shape)

```ts
type ISO = string;            // RFC 3339 UTC, e.g. "2026-12-14T09:30:15.123Z"
type Sha256 = string;         // 64 lower-case hex chars

interface CaseRecord {
  schema_version: "1.0.0";
  case_id: string;
  complaint_id: string;
  status: CaseStatus;
  analysis_state: AnalysisState;
  current_stage: Stage | null;
  created_at: ISO;
  updated_at: ISO;

  complaint: {
    complaint_date: string | null;           // YYYY-MM-DD
    incident_date: string | null;
    category_reported: string | null;
    sub_category: string | null;
    state: string | null;
    district: string | null;
    amount_lost_inr: number | null;
    payment_mode_reported: string | null;
    transaction_id: string | null;
    narration: string | null;
    ingest_batch_id: string;
  };

  target: {
    url: string | null;                      // normalised
    domain: string | null;
    final_url: string | null;                // from latest capture
    final_domain: string | null;
  };

  indicators: Array<{
    indicator_id: number;
    type: IndicatorType;
    value: string;
    normalized_value: string;
    source: IndicatorSource;
    confidence: number;
    evidence_span: string | null;
  }>;

  correlation: {
    related_cases: Array<{
      case_id: string;
      complaint_id: string;
      match_kind: "EXACT" | "NORMALIZED" | "FUZZY";
      shared: Array<{ type: IndicatorType; value: string }>;
    }>;
    distinct_complaints_sharing_indicators: number;
  };

  capture: CaptureSummary | null;            // latest non-monitoring capture; null if never attempted

  intel: {
    dns: {
      status: "OK" | "NXDOMAIN" | "TIMEOUT" | "ERROR";
      a: string[]; aaaa: string[]; cname: string[]; mx: string[]; ns: string[]; txt: string[];
      min_ttl: number | null;
      reverse_dns: Record<string, string>;
      asn: Array<{ ip: string; asn: number | null; org: string | null; country: string | null }>;
      queried_at: ISO;
    } | null;
    whois: {
      status: "OK" | "NOT_FOUND" | "RATE_LIMITED" | "ERROR";
      source: "WHOIS" | "RDAP" | null;
      registrar: string | null;
      domain_created_at: ISO | null;
      domain_updated_at: ISO | null;
      domain_expires_at: ISO | null;
      domain_age_days: number | null;
      registrant_org: string | null;
      registrant_country: string | null;
      privacy_redacted: boolean | null;
      name_servers: string[];
      queried_at: ISO;
    } | null;
    ssl: {
      status: "OK" | "NO_TLS" | "HANDSHAKE_FAILED" | "TIMEOUT" | "ERROR";
      tls_version: string | null;
      subject_cn: string | null;
      issuer_org: string | null;
      not_before: ISO | null;
      not_after: ISO | null;
      cert_age_days: number | null;
      san: string[];
      fingerprint_sha256: Sha256 | null;
      is_self_signed: boolean | null;
      is_expired: boolean | null;
      hostname_match: boolean | null;
      chain_valid: boolean | null;
      queried_at: ISO;
    } | null;
  };

  blacklist: {
    sources_checked: Array<{ source_id: string; name: string; version: string }>;
    hits: Array<{ source_id: string; entry_type: string; matched_value: string; indicator_id: number }>;
  };

  payment: {
    modes: Array<{ mode: PaymentMode; identifier: string | null; source: "NCRP" | "CAPTURE" | "LLM" }>;
    red_flags: Array<{
      code: string; domain: "PAYMENT" | "PAGE" | "INFRA" | "INTEL";
      weight: number; evidence: string | null; source: "RULE" | "LLM";
    }>;
    payment_score: number | null;            // 0-100, see §8.3
  };

  risk: {
    score: number;                           // 0-100
    band: RiskBand;
    confidence: number;
    partial: boolean;                        // true if any component unavailable
    components: Array<{
      key: "DOMAIN_AGE" | "BLACKLIST" | "SSL" | "DNS_HOSTING" | "PAGE_BEHAVIOUR" | "PAYMENT" | "CORRELATION";
      max_points: number; points: number; available: boolean; reasons: string[];
    }>;
    engine_version: string;
    computed_at: ISO;
  } | null;

  classification: {
    category: FraudCategory;
    subcategory: string | null;
    confidence: number;
    rationale: string;
    source: "RULE" | "LLM" | "HUMAN";
    model: string | null;                    // e.g. "gemma4:e4b"
    prompt_hash: Sha256 | null;
  } | null;

  verification: {
    verification_id: string;
    officer: OfficerProfile;
    decision: "CONFIRMED" | "REJECTED" | "NEEDS_MORE_INFO";
    final_category: FraudCategory | null;
    final_subcategory: string | null;
    fraud_summary: string | null;
    legal_provisions: string | null;
    overrode_system: boolean;
    remarks: string | null;
    capture_id: string | null;
    evidence_sha256_acknowledged: Sha256 | null;
    verified_at: ISO;
  } | null;                                  // latest verification only

  cluster: {
    cluster_id: string;
    label: string;
    confidence: number;
    size: number;
    basis: string[];
    member_case_ids: string[];
  } | null;

  notice: {
    notice_id: string;
    reference_no: string;
    docx_path: string | null;
    pdf_path: string | null;
    generated_at: ISO;
  } | null;                                  // latest non-superseded notice

  monitoring: {
    enabled: boolean;
    interval_minutes: number | null;
    last_state: "UP" | "DOWN" | "UNKNOWN";
    last_run_at: ISO | null;
    next_run_at: ISO | null;
    open_alerts: number;
  };

  runs: Array<{                              // last 5 analysis runs, newest first
    run_id: string;
    trigger: "USER" | "MONITOR" | "INGEST";
    state: "RUNNING" | "COMPLETE" | "PARTIAL" | "FAILED";
    ollama_state: "up" | "down" | "model_missing";
    stages: Array<{ stage: Stage; status: StageStatus; error_code: string | null }>;
    started_at: ISO;
    finished_at: ISO | null;
  }>;
}

interface CaptureSummary {
  capture_id: string;
  status: "SUCCESS" | "FAILED";
  requested_url: string;
  final_url: string | null;
  redirect_chain: Array<{ url: string; status: number | null; kind: "HTTP" | "META" | "JS" }>;
  http_status: number | null;
  server_ip: string | null;
  page_title: string | null;
  captured_at: ISO;
  duration_ms: number;
  screenshot: { path: string; sha256: Sha256; bytes: number; width: number; height: number } | null;
  html: { path: string; sha256: Sha256 } | null;
  failure: { code: FailureCode; detail: string | null; retryable: boolean } | null;
  forms: FormObservation[];
  payment_hints: PaymentHint[];
  tls_warnings: string[];
  integrity_checked_at: ISO | null;
}

interface OfficerProfile {
  badge_no: string;           // becomes officers.officer_id
  name: string;
  rank_code: RankCode;
  designation: string;        // e.g. "Deputy Inspector General of Police"
  unit: string;               // e.g. "Cyber Crime Wing, Tamil Nadu Police"
  email: string;
  phone: string;
}
```

### 4.2 Example (synthetic; abbreviated arrays)

```json
{
  "schema_version": "1.0.0",
  "case_id": "CASE-SYN31612260000123-01",
  "complaint_id": "SYN31612260000123",
  "status": "ANALYZED",
  "analysis_state": "COMPLETE",
  "current_stage": null,
  "created_at": "2026-12-14T08:00:00.000Z",
  "updated_at": "2026-12-14T08:03:41.512Z",
  "complaint": {
    "complaint_date": "2026-12-10", "incident_date": "2026-12-09",
    "category_reported": "Online Financial Fraud", "sub_category": "E-Commerce Fraud",
    "state": "Tamil Nadu", "district": "Chennai", "amount_lost_inr": 4999.0,
    "payment_mode_reported": "UPI", "transaction_id": "SYNTXN0001",
    "narration": "Ordered shoes from fastkart-offers.example, paid to shoplink@fakebank, never delivered.",
    "ingest_batch_id": "BATCH-01JABC"
  },
  "target": {
    "url": "https://fastkart-offers.example/", "domain": "fastkart-offers.example",
    "final_url": "https://fastkart-offers.example/checkout", "final_domain": "fastkart-offers.example"
  },
  "indicators": [
    { "indicator_id": 1, "type": "URL", "value": "fastkart-offers.example", "normalized_value": "https://fastkart-offers.example/",
      "source": "NCRP_FIELD", "confidence": 1.0, "evidence_span": null },
    { "indicator_id": 2, "type": "UPI_VPA", "value": "ShopLink@fakebank", "normalized_value": "shoplink@fakebank",
      "source": "REGEX", "confidence": 0.95, "evidence_span": "paid to shoplink@fakebank" }
  ],
  "correlation": {
    "related_cases": [
      { "case_id": "CASE-SYN31612260000077-01", "complaint_id": "SYN31612260000077", "match_kind": "EXACT",
        "shared": [{ "type": "UPI_VPA", "value": "shoplink@fakebank" }] }
    ],
    "distinct_complaints_sharing_indicators": 1
  },
  "capture": {
    "capture_id": "CAP-01JABD", "status": "SUCCESS",
    "requested_url": "https://fastkart-offers.example/", "final_url": "https://fastkart-offers.example/checkout",
    "redirect_chain": [{ "url": "https://fastkart-offers.example/", "status": 302, "kind": "HTTP" }],
    "http_status": 200, "server_ip": "203.0.113.10", "page_title": "FastKart – 90% OFF",
    "captured_at": "2026-12-14T08:01:10.004Z", "duration_ms": 6120,
    "screenshot": { "path": "C:\\Users\\officer\\AppData\\Roaming\\Kavalan\\evidence\\CASE-SYN31612260000123-01\\CAP-01JABD\\screenshot.png",
                    "sha256": "9f2c1b7a5d3e4f60718293a4b5c6d7e8f90123456789abcdef0123456789abcd", "bytes": 482113, "width": 1366, "height": 3120 },
    "html": { "path": "C:\\Users\\officer\\AppData\\Roaming\\Kavalan\\evidence\\CASE-SYN31612260000123-01\\CAP-01JABD\\page.html",
              "sha256": "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff" },
    "failure": null,
    "forms": [{ "action": "https://fastkart-offers.example/pay", "method": "POST", "has_password_field": false,
                "has_payment_field": true, "field_names": ["name", "phone", "upi_id"], "submitted": false }],
    "payment_hints": [{ "mode": "UPI_VPA", "value": "shoplink@fakebank", "context": "Pay now to…" }],
    "tls_warnings": [], "integrity_checked_at": "2026-12-14T08:01:11.000Z"
  },
  "intel": { "dns": null, "whois": null, "ssl": null },
  "blacklist": { "sources_checked": [], "hits": [] },
  "payment": { "modes": [], "red_flags": [], "payment_score": null },
  "risk": null,
  "classification": null,
  "verification": null,
  "cluster": null,
  "notice": null,
  "monitoring": { "enabled": false, "interval_minutes": null, "last_state": "UNKNOWN",
                  "last_run_at": null, "next_run_at": null, "open_alerts": 0 },
  "runs": []
}
```

*(The example is mid-pipeline for brevity; a fully analysed case has `intel`, `blacklist`, `payment`, `risk`, `classification` populated.)*

---

## 5. Tauri IPC contract — the 8 `invoke` commands

### 5.1 Calling convention

- Every command takes **one** argument named `request` containing a JSON object (snake_case fields):
  `invoke("analyze_case", { request: { case_id: "…" } })`.
- Success → the documented response object. Failure → rejected promise with a `KavalanError` (§5.9).
- Long-running commands (`ingest_ncrp_file`, `analyze_case`, `generate_notice`, `monitor_control: run_now`) report progress through events (§5.10); the promise resolves when the work finishes.
- Rust signatures: `async fn <command>(state, request: <Req>) -> Result<<Res>, KavalanError>`.

| # | Command | Purpose | Requirements |
|---|---|---|---|
| 1 | `ingest_ncrp_file` | Import NCRP XLSX/CSV, create complaints, cases, indicators | R01, R02 |
| 2 | `list_cases` | Filter/sort/page case summaries | all (read) |
| 3 | `get_case` | Full `CaseRecord` | all (read) |
| 4 | `analyze_case` | Run (or re-run) pipeline stages | R02–R12 |
| 5 | `verify_case` | Record officer's decision | R05, R13 |
| 6 | `get_clusters` | Infrastructure clusters and graph | R14 |
| 7 | `generate_notice` | Produce Section 79(3)(b) DOCX/PDF | R05, R15 |
| 8 | `monitor_control` | Configure/run/inspect monitoring and alerts | R16 |

### 5.2 `ingest_ncrp_file` (R01, R02)

```ts
interface IngestRequest {
  file_path: string;                       // absolute path to .xlsx or .csv
  format: "auto" | "xlsx" | "csv";         // "auto" = by extension then magic bytes
  sheet_name: string | null;               // xlsx only; null = first non-empty sheet
  dry_run: boolean;                        // validate/parse, write nothing
  auto_analyze: boolean;                   // queue analyze_case(trigger="INGEST") for each new case
}
interface IngestSummary {
  batch_id: string | null;                 // null when dry_run
  source_sha256: Sha256;
  source_format: "xlsx" | "csv";
  rows_total: number;
  rows_accepted: number;
  rows_rejected: number;
  duplicates_skipped: number;              // complaint_id already present
  cases_created: number;
  indicators_extracted: number;
  dropped_columns: string[];               // victim-identifying columns discarded (names only)
  rejected_rows: Array<{ row_number: number; reason: IngestRejectReason; detail: string | null }>;
  warnings: string[];
  case_ids: string[];                      // first 5,000
}
type IngestRejectReason = "MISSING_COMPLAINT_ID" | "BAD_DATE" | "BAD_AMOUNT" | "EMPTY_ROW" | "ROW_TOO_LARGE";
```

**Behaviour**
- Accepted formats: `.xlsx` (Office Open XML) and `.csv` (UTF-8 / UTF-8-BOM / UTF-16; delimiter auto-detected `,` `;` `\t`). Max file 100 MB.
- Header matching is case-/space-/underscore-insensitive via canonical names + aliases (§12). Unknown columns are ignored (listed in `warnings`). Victim-identifying columns are dropped before storage.
- Required column: a complaint identifier. Everything else optional.
- Deterministic extraction (regex + normalisation) runs at ingest from structured columns and the narration (URL, domain, IP, phone, UPI VPA, bank a/c, IFSC, email, handle, crypto wallet, transaction id). LLM augmentation happens later in `analyze_case[EXTRACT]`.
- One case per (complaint, URL); multiple URLs split on whitespace, `,`, `;`, newline, `|`.
- Idempotent per `complaint_id`: re-ingesting an existing complaint increments `duplicates_skipped`; it never overwrites.
- Whole batch is one SQLite transaction; failure rolls back (`DB_ERROR`).
- Errors: `FILE_UNREADABLE`, `UNSUPPORTED_FORMAT`, `MISSING_REQUIRED_COLUMNS`, `INVALID_ARGUMENT`, `DB_ERROR`.

### 5.3 `list_cases`

```ts
interface ListCasesRequest {
  filter: {
    statuses: CaseStatus[];                // [] = any
    risk_bands: RiskBand[];
    categories: FraudCategory[];           // system classification OR verified final category
    cluster_id: string | null;
    batch_id: string | null;
    has_open_alerts: boolean | null;
    text: string | null;                   // substring on case_id, complaint_id, domain, indicator values
  };
  sort: { field: "created_at" | "updated_at" | "risk_score" | "complaint_date"; dir: "ASC" | "DESC" };
  page: { offset: number; limit: number }; // limit 1..200
}
interface CaseSummary {
  case_id: string; complaint_id: string; target_url: string | null; target_domain: string | null;
  status: CaseStatus; analysis_state: AnalysisState;
  risk_score: number | null; risk_band: RiskBand | null;
  category: FraudCategory | null;          // verified final category if any, else system
  category_verified: boolean;
  cluster_id: string | null;
  monitoring_enabled: boolean; open_alerts: number;
  amount_lost_inr: number | null;
  updated_at: ISO;
}
interface ListCasesResponse { total: number; items: CaseSummary[] }
```
Errors: `INVALID_ARGUMENT`, `DB_ERROR`.

### 5.4 `get_case`

```ts
interface GetCaseRequest { case_id: string }
type GetCaseResponse = CaseRecord;
```
Errors: `CASE_NOT_FOUND`, `DB_ERROR`.

### 5.5 `analyze_case` (R02–R12, pipeline §7)

```ts
interface AnalyzeCaseRequest {
  case_id: string;
  stages: Stage[] | null;                  // null = all stages in canonical order (§7); subset re-runs only those
  force: boolean;                          // true = ignore cached stage results (new capture, new intel)
  capture_options: {                       // null = defaults
    user_agent_profile: "desktop_chrome" | "mobile_android";
    nav_timeout_ms: number;                // 5000..30000
    settle_ms: number;                     // 0..10000
  } | null;
}
interface AnalyzeCaseResponse { run_id: string; case: CaseRecord }
```

**Behaviour**
- Stages run in the canonical order; each is idempotent. A failing stage records `FAILED` and the run continues → `analysis_state = PARTIAL`. Only infrastructure faults (DB) fail the run.
- `CAPTURE` calls sidecar `POST /capture` (§6.3). `DNS`, `WHOIS`, `SSL` run for the domain regardless of capture success. If the case has no URL/domain, `CAPTURE`, `DNS`, `WHOIS`, `SSL` are `SKIPPED`.
- Backend re-hashes the screenshot after the sidecar returns; mismatch → capture stored as `FAILED/UNKNOWN` with detail `HASH_MISMATCH` and `EVIDENCE_TAMPERED` raised in audit.
- At most **one** active run per case (`ANALYSIS_IN_PROGRESS`). Global concurrency: 2 captures, 1 LLM call.
- Case `status` → `ANALYZED` on completion (awaiting human verification). It never auto-advances beyond `ANALYZED`.
- `CLUSTER` stage updates cluster membership using all cases (§10).
- Errors: `CASE_NOT_FOUND`, `ANALYSIS_IN_PROGRESS`, `INVALID_ARGUMENT`, `DB_ERROR`. Sidecar/Ollama outages are **not** errors: they degrade (§7.2).

### 5.6 `verify_case` (R05, R13; rules H1–H4, H8)

```ts
interface VerifyCaseRequest {
  case_id: string;
  officer: OfficerProfile;
  decision: "CONFIRMED" | "REJECTED" | "NEEDS_MORE_INFO";
  capture_id: string | null;                       // required when CONFIRMED
  screenshot_viewed: boolean;                      // MUST be true when CONFIRMED
  evidence_sha256_acknowledged: Sha256 | null;     // officer's UI action echoes the displayed hash; required when CONFIRMED
  acknowledge_failed_capture: boolean;             // required true if the capture has status FAILED
  final_category: FraudCategory | null;            // required when CONFIRMED (not NOT_FRAUD/UNDETERMINED)
  final_subcategory: string | null;
  fraud_summary: string | null;                    // required when CONFIRMED; 20–2000 chars; officer-edited text
  legal_provisions: string | null;                 // required when CONFIRMED; e.g. "Sec 318(4), 319(2) BNS, 2023; Sec 66C, 66D IT Act, 2000"
  remarks: string | null;                          // required if final_category differs from system category (override) or decision is REJECTED
}
interface VerifyCaseResponse { verification_id: string; case: CaseRecord }
```

**Server-side validation (all MUST pass, else error):**
1. The referenced `capture_id` exists and belongs to the case (required for `CONFIRMED`).
2. `CONFIRMED` ⇒ `screenshot_viewed = true`; `evidence_sha256_acknowledged` equals the stored `screenshot_sha256` **and** equals the SHA-256 recomputed from the file now on disk (else `EVIDENCE_TAMPERED`). Capture `FAILED` ⇒ requires `acknowledge_failed_capture = true`.
3. Override detection: `overrode_system = (final_category ≠ current system classification.category)`; if true, `remarks` is mandatory.
4. Officer upserted into `officers`; `is_issuing_authority` computed from `issuing_authority_min_rank`.
5. Writes a new `verifications` row (`supersedes_id` = previous latest), sets `classifications` row with `source = HUMAN` as current, updates `cases.status` (`VERIFIED_CONFIRMED` | `VERIFIED_REJECTED` | `NEEDS_MORE_INFO`), writes audit entry.

Errors: `CASE_NOT_FOUND`, `INVALID_ARGUMENT`, `EVIDENCE_MISSING`, `EVIDENCE_TAMPERED`, `DB_ERROR`.

### 5.7 `get_clusters` (R14)

```ts
interface GetClustersRequest {
  cluster_id: string | null;               // null = all
  min_size: number;                        // >= 2
  recompute: boolean;                      // true = rebuild from all cases now
}
interface Cluster {
  cluster_id: string;
  label: string;                           // e.g. "UPI shoplink@fakebank · 3 domains"
  confidence: number;
  size: number;
  basis: string[];                         // ClusterLinkType values (§10)
  members: Array<{ case_id: string; complaint_id: string; target_domain: string | null;
                   risk_score: number | null; status: CaseStatus }>;
  edges: Array<{ case_a: string; case_b: string; shared_type: string; shared_value: string; strength: "STRONG" | "WEAK" }>;
  shared_infrastructure: {
    ips: string[]; asns: string[]; registrars: string[]; name_servers: string[];
    cert_fingerprints: string[]; upi_vpas: string[]; bank_accounts: string[]; phones: string[]; emails: string[];
  };
}
interface GetClustersResponse { clusters: Cluster[]; computed_at: ISO }
```
Errors: `INVALID_ARGUMENT`, `DB_ERROR`.

### 5.8 `generate_notice` (R05, R15; rules H1, H5, H6)

```ts
interface GenerateNoticeRequest {
  case_id: string;
  issuing_officer: OfficerProfile;         // signatory; rank gate H5
  prepared_by: OfficerProfile;             // investigating officer preparing the draft
  intermediary: {
    name: string;
    type: IntermediaryType;
    address: string;
    grievance_email: string;
    portal_url: string | null;
  };
  formats: Array<"docx" | "pdf">;          // at least one
  language: "en";                          // reserved: "ta" bilingual in a later minor version
  include_annexures: boolean;
}
interface GenerateNoticeResponse {
  notice_id: string;
  reference_no: string;
  docx: { path: string; sha256: Sha256; bytes: number } | null;
  pdf: { path: string; sha256: Sha256; bytes: number; pages: number } | null;
  template_version: string;
  generated_at: ISO;
  case: CaseRecord;
}
```

**Preconditions (checked in this order):**
1. `app_settings` complete (`compliance_window_hours`, `letterhead_address`, `place`) else `SETTINGS_INCOMPLETE`.
2. Latest verification for the case is `CONFIRMED` else `NOT_VERIFIED`.
3. `issuing_officer` rank ≥ `issuing_authority_min_rank` else `ISSUING_AUTHORITY_RANK_INSUFFICIENT`.
4. Verified capture exists and file hash re-computed equals stored hash else `EVIDENCE_MISSING` / `EVIDENCE_TAMPERED`.
5. Build the placeholder map (§13) → sidecar `POST /notice` (§6.4); missing placeholders → `TEMPLATE_PLACEHOLDER_MISSING`.
6. Insert `notices` row (DB trigger re-checks H1); previous notice for the case → `SUPERSEDED`; `cases.status = NOTICE_DRAFTED`; audit entry.

Errors: `CASE_NOT_FOUND`, `SETTINGS_INCOMPLETE`, `NOT_VERIFIED`, `ISSUING_AUTHORITY_RANK_INSUFFICIENT`, `EVIDENCE_MISSING`, `EVIDENCE_TAMPERED`, `SIDECAR_UNAVAILABLE`, `SIDECAR_ERROR`, `TEMPLATE_PLACEHOLDER_MISSING`, `INVALID_ARGUMENT`, `DB_ERROR`.

### 5.9 `monitor_control` (R16)

```ts
type MonitorRequest =
  | { action: "status" }
  | { action: "enable";       case_id: string; interval_minutes: number | null }   // null = default; min 60
  | { action: "disable";      case_id: string }
  | { action: "set_interval"; case_id: string; interval_minutes: number }
  | { action: "run_now";      case_id: string }
  | { action: "list_alerts";  filter: { case_id: string | null; unacked_only: boolean;
                                        severity: Severity | null; types: AlertType[] };
                              page: { offset: number; limit: number } }
  | { action: "ack_alert";    alert_id: string; officer: OfficerProfile };

interface MonitorTarget {
  target_id: string; case_id: string; url: string; enabled: boolean; interval_minutes: number;
  last_state: "UP" | "DOWN" | "UNKNOWN"; last_run_at: ISO | null; next_run_at: ISO | null;
  baseline_capture_id: string | null; open_alerts: number;
}
interface Alert {
  alert_id: string; target_id: string; case_id: string; type: AlertType; severity: Severity;
  summary: string; detail: Record<string, unknown>; created_at: ISO;
  acked_at: ISO | null; acked_by: string | null;
}
interface MonitorResponse {                // all keys always present
  action: MonitorRequest["action"];
  scheduler: { running: boolean; targets_enabled: number; next_wake_at: ISO | null };
  targets: MonitorTarget[];                // "status": all; enable/disable/set_interval/run_now: the one affected
  alerts: Alert[];                         // "list_alerts": page; "run_now": alerts raised by this run; else []
  alerts_total: number;                    // matching total for list_alerts; else 0
}
```
**Behaviour:** see §11. `enable` requires the case to have a URL and ideally a `SUCCESS` capture (it becomes the **baseline**); if none, the first monitoring capture becomes the baseline. Errors: `CASE_NOT_FOUND`, `INVALID_ARGUMENT`, `ALERT_NOT_FOUND`, `SIDECAR_UNAVAILABLE`, `DB_ERROR`.

### 5.10 Error envelope

```ts
interface KavalanError {
  code: ErrorCode;
  message: string;                          // human-readable, English, no secrets
  retryable: boolean;
  details: Record<string, unknown>;         // e.g. { field: "interval_minutes", min: 60 }
}
type ErrorCode =
  | "INVALID_ARGUMENT" | "CASE_NOT_FOUND" | "ALERT_NOT_FOUND" | "FILE_UNREADABLE"
  | "UNSUPPORTED_FORMAT" | "MISSING_REQUIRED_COLUMNS" | "ANALYSIS_IN_PROGRESS"
  | "NOT_VERIFIED" | "EVIDENCE_MISSING" | "EVIDENCE_TAMPERED"
  | "ISSUING_AUTHORITY_RANK_INSUFFICIENT" | "SETTINGS_INCOMPLETE"
  | "TEMPLATE_PLACEHOLDER_MISSING" | "SIDECAR_UNAVAILABLE" | "SIDECAR_ERROR"
  | "OLLAMA_UNAVAILABLE" | "DB_ERROR" | "INTERNAL";
```

### 5.11 Events (backend → frontend; not `invoke` commands)

| Event | Payload |
|---|---|
| `kavalan://analysis-progress` | `{ case_id, run_id, stage: Stage, status: StageStatus, pct: number /*0-100 run progress*/, message: string \| null }` |
| `kavalan://ingest-progress` | `{ file_path, rows_done: number, rows_total: number \| null }` |
| `kavalan://monitor-alert` | `Alert` |
| `kavalan://system-status` | `{ sidecar: "up"\|"down", ollama: "up"\|"down"\|"model_missing", db: "ok"\|"error", contract_version: string }` (on change and every 30 s) |

---

## 6. Python sidecar HTTP contract

### 6.1 Transport & security

- Base URL: `http://127.0.0.1:{port}` (port ephemeral, chosen by BACKEND and passed as `--port`).
- Every request MUST carry header `X-Kavalan-Token: <token>` (random per launch, given via env `KAVALAN_SIDECAR_TOKEN`). Missing/wrong → `401`.
- Content type `application/json; charset=utf-8`. Request body ≤ 2 MB.
- Startup handshake: sidecar prints one stdout line `KAVALAN_SIDECAR_READY port=<n> contract=1.0.0`.
- Timeouts (backend side): `/capture` 90 s, `/notice` 60 s. Sidecar processes at most 2 concurrent captures (`429 BUSY` beyond that).
- Protocol errors (never used for capture *outcomes*):

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "…", "details": {} } }
```
| HTTP | `error.code` | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body fails schema |
| 401 | `UNAUTHORIZED` | Bad/missing token |
| 409 | `CONTRACT_MISMATCH` | `contract_version` major differs |
| 422 | `TEMPLATE_PLACEHOLDER_MISSING` / `TEMPLATE_NOT_FOUND` / `EVIDENCE_FILE_MISSING` / `EVIDENCE_HASH_MISMATCH` | `/notice` input problems (`details.missing` lists placeholders) |
| 429 | `BUSY` | Concurrency limit; retry |
| 500 | `INTERNAL` | Unexpected fault |

### 6.2 `GET /health` (operational; not a functional requirement)

```json
{ "status": "ok", "contract_version": "1.0.0", "sidecar_version": "0.1.0",
  "playwright_version": "1.49.0", "chromium_version": "131.0.6778.33",
  "active_captures": 0, "uptime_s": 42 }
```

### 6.3 `POST /capture` (R04, R05, R06, R09/R10 hints, R16)

**Request**
```ts
interface CaptureRequest {
  contract_version: "1.0.0";
  request_id: string;                      // echoed back
  case_id: string;
  capture_id: string;                      // allocated by BACKEND (CAP-…)
  url: string;                             // normalised http(s) URL
  evidence_dir: string;                    // absolute; sidecar creates it; MUST NOT already contain files
  options: {
    user_agent_profile: "desktop_chrome" | "mobile_android";
    viewport: { width: number; height: number };   // default 1366x768 (desktop) / 412x915 (mobile)
    full_page: boolean;                    // default true
    nav_timeout_ms: number;                // 5000..30000, default 30000
    settle_ms: number;                     // 0..10000, default 2500
    max_redirects: number;                 // 1..10, default 10
    max_page_bytes: number;                // default 15000000
    ignore_https_errors: boolean;          // default true (observe broken certs; recorded in tls_warnings)
    capture_html: boolean;                 // default true
    locale: string;                        // default "en-IN"
    timezone: string;                      // default "Asia/Kolkata"
  };
}
```

**Passive-guard behaviour (normative, ties to AGENTS.md P1–P14):** fresh incognito context; only `GET`/`HEAD` allowed (other methods aborted + logged); no clicks/typing; permissions denied; dialogs dismissed; downloads blocked; non-http(s) schemes blocked; SSRF guard re-evaluated on every redirect/sub-request host; WebSocket/WebRTC blocked.

**Response — always `200 OK` for an attempted capture**
```ts
interface CaptureResponse {
  contract_version: "1.0.0";
  request_id: string;
  case_id: string;
  capture_id: string;
  status: "SUCCESS" | "FAILED";
  captured_at: ISO;                        // when navigation began
  duration_ms: number;
  requested_url: string;
  final_url: string | null;
  redirect_chain: Array<{ url: string; status: number | null; kind: "HTTP" | "META" | "JS" }>;
  http_status: number | null;
  server_ip: string | null;                // remote address actually connected to
  page_title: string | null;
  screenshot: {                            // non-null when a screenshot file was written (SUCCESS, or FAILED with rendered error page)
    path: string;                          // {evidence_dir}\screenshot.png
    sha256: Sha256;                        // of the exact bytes on disk  ← EVIDENCE HASH
    bytes: number; width: number; height: number;
  } | null;
  html: { path: string; sha256: Sha256; bytes: number } | null;   // {evidence_dir}\page.html (rendered DOM, scripts inert)
  text_excerpt: string | null;             // first 2,000 visible chars, control chars stripped
  text_simhash: string | null;             // 64-bit hex SimHash of visible text (monitoring)
  extracted: {
    forms: FormObservation[];
    payment_hints: PaymentHint[];
    contact_hints: { phones: string[]; emails: string[]; upi_vpas: string[]; social_handles: string[] };
    outbound_domains: string[];            // third-party hosts referenced (scripts, images, links) – max 50
    favicon_sha256: Sha256 | null;
    meta: { lang: string | null; description: string | null; generator: string | null };
  };
  tls_warnings: string[];                  // e.g. ["CERT_EXPIRED","CERT_HOSTNAME_MISMATCH","SELF_SIGNED"]
  passive_guard: {
    blocked_requests: Array<{ method: string; url: string; reason: "NON_GET_METHOD" | "SCHEME_BLOCKED" | "SSRF_GUARD" | "WEBSOCKET" | "PAGE_WEIGHT" }>;
    dialogs_dismissed: number;
    downloads_blocked: Array<{ url: string; suggested_filename: string | null; content_type: string | null }>;
    permissions_denied: string[];
  };
  failure: { code: FailureCode; detail: string | null; retryable: boolean } | null;   // non-null iff status == "FAILED"
  tooling: { sidecar_version: string; playwright_version: string; chromium_version: string };
}

interface FormObservation {                // observation only – Kavalan NEVER fills or submits (P1–P3)
  action: string | null;                   // absolute URL
  method: "GET" | "POST" | null;
  field_names: string[];                   // input name/id/label only, never values
  has_password_field: boolean;
  has_payment_field: boolean;              // card number/CVV/UPI/OTP style fields by name/autocomplete/type
  submitted: false;                        // literal false, always
}
interface PaymentHint {
  mode: PaymentMode;
  value: string | null;                    // e.g. VPA, bank a/c, wallet address seen as text
  context: string | null;                  // ≤ 160 chars around the hint
}
```

**Rules**
1. `status = "SUCCESS"` ⇒ `screenshot` and `failure = null`. `status = "FAILED"` ⇒ `failure` non-null; `screenshot` may still be present (error page evidence).
2. `screenshot.sha256` MUST be computed over the file bytes after the file is fully flushed and renamed into place; files are made read-only.
3. `evidence_dir` contains exactly: `screenshot.png`, optional `page.html`, and `manifest.json` (a copy of this response minus `passive_guard`, written last; its SHA-256 is **not** the evidence hash).
4. Failure mapping follows §2.1. Heuristic codes (`BOT_CHALLENGE`, `GEO_BLOCKED`, `SUSPENDED_PAGE`, `CONTENT_EMPTY`) MUST include a `detail` describing the matched signal.
5. `captured_at` and `duration_ms` come from the sidecar's clock; BACKEND stores them verbatim.
6. A request for a URL that fails pre-flight (`INVALID_URL`, `UNSUPPORTED_SCHEME`, `BLOCKED_BY_POLICY`) returns `200` with `status = "FAILED"` and no network traffic was sent.

**Example (failure)**
```json
{ "contract_version": "1.0.0", "request_id": "REQ-01JAB", "case_id": "CASE-SYN31612260000123-01",
  "capture_id": "CAP-01JABE", "status": "FAILED", "captured_at": "2026-12-14T08:05:00.000Z", "duration_ms": 1032,
  "requested_url": "https://dead-shop.example/", "final_url": null, "redirect_chain": [], "http_status": null,
  "server_ip": null, "page_title": null, "screenshot": null, "html": null, "text_excerpt": null, "text_simhash": null,
  "extracted": { "forms": [], "payment_hints": [], "contact_hints": { "phones": [], "emails": [], "upi_vpas": [], "social_handles": [] },
                 "outbound_domains": [], "favicon_sha256": null, "meta": { "lang": null, "description": null, "generator": null } },
  "tls_warnings": [], "passive_guard": { "blocked_requests": [], "dialogs_dismissed": 0, "downloads_blocked": [], "permissions_denied": [] },
  "failure": { "code": "DNS_NXDOMAIN", "detail": "net::ERR_NAME_NOT_RESOLVED", "retryable": false },
  "tooling": { "sidecar_version": "0.1.0", "playwright_version": "1.49.0", "chromium_version": "131.0.6778.33" } }
```

### 6.4 `POST /notice` (R15)

The sidecar renders `docs/SECTION_79_TEMPLATE.md` (shipped as an app resource; path supplied by BACKEND) into DOCX and/or PDF. It does **not** decide any content: all values come from `placeholders`.

**Request**
```ts
interface NoticeRequest {
  contract_version: "1.0.0";
  request_id: string;
  notice_id: string;
  case_id: string;
  template_path: string;                   // absolute path to SECTION_79_TEMPLATE.md
  template_version: string;                // from template front-matter; MUST match file
  formats: Array<"docx" | "pdf">;
  output_dir: string;                      // absolute; created if missing
  base_filename: string;                   // no extension, e.g. "TNCCW-2026-00017_CASE-SYN3161..."
  include_annexures: boolean;
  placeholders: Record<string, string>;    // complete registry from §13; every value a non-empty string
  evidence: {                              // image embedded for {{evidence.screenshot_image}}
    screenshot_path: string;
    screenshot_sha256: Sha256;             // sidecar re-hashes the file and rejects on mismatch
  };
}
```

**Response `200`**
```ts
interface NoticeResponse {
  contract_version: "1.0.0";
  request_id: string;
  notice_id: string;
  template_version: string;
  template_sha256: Sha256;                 // of the template file bytes
  generated_at: ISO;
  docx: { path: string; sha256: Sha256; bytes: number } | null;     // null if not requested
  pdf:  { path: string; sha256: Sha256; bytes: number; pages: number } | null;
  resolved_placeholders: number;           // count of placeholders substituted
  warnings: string[];
}
```

**Rules**
1. Unresolved placeholder (key missing in `placeholders`, or value empty) ⇒ `422 TEMPLATE_PLACEHOLDER_MISSING` with `details.missing = [...]`; **no files are written**.
2. Extra keys in `placeholders` are ignored. Placeholders are plain text; the sidecar MUST escape them (no markup injection, no field codes, no macros).
3. HTML comments `<!-- … -->` in the template (drafting notes) are stripped from output.
4. `evidence.screenshot_sha256` MUST equal the file's recomputed hash. If the file is absent the sidecar returns `422 EVIDENCE_FILE_MISSING`; if the hash differs it returns `422 EVIDENCE_HASH_MISMATCH`. BACKEND maps both to `EVIDENCE_MISSING` / `EVIDENCE_TAMPERED` respectively.
5. Output files are written atomically; `sha256` fields cover the final bytes.
6. PDF is produced without requiring Microsoft Word or LibreOffice on the host. DOCX and PDF MUST contain identical text content.
7. The DOCX document properties carry: title = notice reference, author = issuing officer name, comments = `Evidence SHA-256: <hash>`.

---

## 7. Analysis pipeline (what "agentic" means in Kavalan)

The "agent" is a **fixed, audited, bounded pipeline** — not an LLM with free tool use.

### 7.1 Canonical stage order

| # | Stage | Inputs | Outputs | Req |
|---|---|---|---|---|
| 1 | `EXTRACT` | complaint, narration | `indicators` (regex + LLM augmentation, de-duplicated by normalised value) | R02 |
| 2 | `CORRELATE` | indicators | `intel_matches` against all other cases (exact on normalised value; fuzzy on domains by Damerau–Levenshtein ≤ 2 + same TLD/length class) | R03 |
| 3 | `CAPTURE` | target URL | `captures` (sidecar) | R04–R06 |
| 4 | `DNS` | domain (+ final domain if different) | `dns_intel` | R07 |
| 5 | `WHOIS` | registrable domain | `whois_intel` | R07 |
| 6 | `SSL` | host | `ssl_intel` | R07 |
| 7 | `BLACKLIST` | all indicators + resolved IPs + final URL/domain + capture hints | `blacklist_hits`, new `indicators` (source `CAPTURE`/`DNS`) | R08 |
| 8 | `PAYMENT` | NCRP payment fields, capture hints/forms, LLM page signals | `payment_findings`, `red_flags` | R09, R10 |
| 9 | `RISK` | all of the above | `risk_assessments` | R11 |
| 10 | `CLASSIFY` | indicators, capture text/forms, red flags, narration | `classifications` | R12 |
| 11 | `CLUSTER` | indicators, intel | `clusters*` | R14 |

After `CLUSTER` → `cases.status = ANALYZED`. **Human verification (R13) is intentionally outside the automated pipeline.**

New indicators discovered at stages 3–6 (e.g. UPI VPA on the page, resolved IPs, final domain) are inserted with `source = CAPTURE | DNS` **before** `BLACKLIST`, and trigger an incremental `CORRELATE` pass.

### 7.2 Degradation rules

| Fault | Behaviour |
|---|---|
| Sidecar down | `CAPTURE` → synthetic `FAILED/SIDECAR_UNAVAILABLE` capture row (no screenshot); pipeline continues; `PARTIAL`. |
| Ollama down / model missing | `EXTRACT` regex-only; `PAYMENT` rule-only; `CLASSIFY` keyword/rule classifier (`source = RULE`); `PARTIAL`; UI banner. |
| DNS/WHOIS/SSL error | Record status; dependent risk components `available = false`. |
| Everything unavailable | Risk computed only from available components with reduced `confidence`; never defaults to LOW silently (`partial = true`). |

---

## 8. Payment & red-flag scoring (R09, R10) and risk scoring (R11)

### 8.1 Payment-mode detection

Sources (in order of trust): NCRP `payment_mode_reported`/transaction fields → structured hints from sidecar (`payment_hints`, `forms.has_payment_field`) → regex over `text_excerpt` → LLM page signals (validated). Each distinct `(mode, identifier)` becomes a `payment_findings` row. If nothing is found: one row `NONE_OBSERVED`.

### 8.2 Red-flag catalogue (fixed codes & weights)

Weights are *points toward `payment_score` / component totals*; the **LLM may only emit codes from this list**, never weights.

| Code | Domain | Weight | Rule |
|---|---|---|---|
| `PAY_UPI_ONLY` | PAYMENT | 12 | Only UPI/QR offered; no card/net-banking/COD |
| `PAY_PERSONAL_VPA_FOR_MERCHANT` | PAYMENT | 18 | Merchant site collects to a person-style VPA (`name123@bank`) |
| `PAY_BANK_TRANSFER_TO_INDIVIDUAL` | PAYMENT | 18 | Direct bank transfer instructions |
| `PAY_CRYPTO_ONLY` | PAYMENT | 20 | Crypto wallet payment |
| `PAY_GIFT_CARD` | PAYMENT | 20 | Gift-card payment demanded |
| `PAY_NO_COD` | PAYMENT | 6 | No cash-on-delivery on e-commerce site |
| `PAY_NO_RECOGNISED_GATEWAY` | PAYMENT | 12 | Checkout lacks recognised gateway domains |
| `PAY_ADVANCE_FEE` | PAYMENT | 15 | Upfront "registration/processing/refund" fee |
| `PAY_INSECURE_CHECKOUT` | PAYMENT | 12 | Payment form over HTTP or mixed content |
| `PAY_IDENTIFIER_REUSED` | INTEL | 20 | Same VPA/account seen in ≥ 1 other complaint |
| `PAGE_PASSWORD_FORM` | PAGE | 10 | Credential form on non-brand domain |
| `PAGE_BRAND_IMPERSONATION` | PAGE | 15 | Title/text/favicon impersonates a known brand/bank/govt body |
| `PAGE_URGENCY_LANGUAGE` | PAGE | 6 | Countdown/limited-time/“last stock” |
| `PAGE_UNREALISTIC_DISCOUNT` | PAGE | 8 | ≥ 70% discounts etc. |
| `PAGE_CROSS_DOMAIN_REDIRECT` | PAGE | 8 | Final domain ≠ requested domain |
| `PAGE_LONG_REDIRECT_CHAIN` | PAGE | 6 | > 2 redirects |
| `PAGE_APK_DOWNLOAD` | PAGE | 15 | Download attempt for `.apk` |
| `INFRA_NEW_DOMAIN` | INFRA | 15 | Domain age < 30 days (10 for < 90, 5 for < 365; mutually exclusive) |
| `INFRA_PRIVACY_REDACTED_NEW` | INFRA | 5 | Redacted WHOIS and age < 180 days |
| `INFRA_SELF_SIGNED_OR_MISMATCH` | INFRA | 8 | Self-signed / hostname mismatch / expired cert |
| `INFRA_FRESH_CERT` | INFRA | 4 | Cert age < 14 days |
| `INFRA_LOW_TTL_MULTI_A` | INFRA | 7 | min TTL < 300 s and ≥ 4 A records |
| `INFRA_SHARED_WITH_CLUSTER` | INTEL | 10 | Member of cluster of size ≥ 3 |

### 8.3 `payment_score`

`payment_score = min(100, Σ weights of red_flags where domain = PAYMENT or code = PAY_IDENTIFIER_REUSED)`; `null` if no payment evidence at all.

### 8.4 Overall risk score (deterministic Rust, `engine_version = "1.0.0"`)

| Component key | Max points | Computation |
|---|---|---|
| `DOMAIN_AGE` | 15 | `INFRA_NEW_DOMAIN` (15/10/5) + `INFRA_PRIVACY_REDACTED_NEW` (cap 15) |
| `BLACKLIST` | 20 | Any exact hit on URL/domain/IP = 14; any hit on payment/phone identifier = 10; +3 per additional distinct source; cap 20 |
| `SSL` | 8 | `INFRA_SELF_SIGNED_OR_MISMATCH` + `INFRA_FRESH_CERT` (cap 8); missing TLS on a credential/payment page = 8 |
| `DNS_HOSTING` | 7 | `INFRA_LOW_TTL_MULTI_A` |
| `PAGE_BEHAVIOUR` | 15 | Σ page red-flag weights (cap 15) |
| `PAYMENT` | 20 | `round(payment_score × 0.20)` |
| `CORRELATION` | 15 | `min(10, 4 × distinct other complaints sharing a strong indicator)` + `INFRA_SHARED_WITH_CLUSTER` (cap 15) |
| **Total** | **100** | |

**Availability & partial scores:** a component whose inputs are unavailable (e.g. WHOIS error, capture failed) is `available = false` and excluded from both numerator and denominator; `score = round(100 × Σ points / Σ max_points of available components)`. `partial = true` if any component is unavailable. `confidence = Σ max_points(available) / 100`. If `confidence < 0.4` the UI MUST show "insufficient data" beside the score (H10).

**Bands:** `0–24 LOW`, `25–49 MEDIUM`, `50–74 HIGH`, `75–100 CRITICAL`.

---

## 9. Fraud classification (R12)

- Output: `category ∈ FraudCategory`, optional free-text `subcategory`, `confidence`, `rationale` (≤ 600 chars), `source`.
- **Rule classifier (always runs, baseline):** keyword/feature rules over narration, capture text, forms and red flags, e.g.: password form + bank brand → `PHISHING_CREDENTIAL`; product grid + payment-to-VPA → `FAKE_ECOMMERCE`; returns/"task"/"commission" language → `FAKE_JOB_OR_TASK`; APK download → `APK_MALWARE_DISTRIBUTION`; "KYC/PAN/Aadhaar update" + govt/utility brand → `GOVT_UTILITY_IMPERSONATION`.
- **LLM classifier (when Ollama up):** returns category from the enum with rationale; if it disagrees with the rule classifier, the higher-confidence result is stored as current (`source` reflects the winner) and the other is logged in `audit_log`.
- `UNDETERMINED` is a legitimate output; it is never silently mapped to a fraud category.
- **Human classification supersedes** both (`source = HUMAN` after `verify_case`).

---

## 10. Infrastructure clustering (R14)

Union-find over cases using these links (`ClusterLinkType`):

| Link type | Strength | Rule |
|---|---|---|
| `SHARED_IP` | STRONG | Same resolved/observed IP (excluding known shared CDN ranges in `resources/shared_infra.json`) |
| `SHARED_UPI_VPA` | STRONG | Same UPI VPA |
| `SHARED_BANK_ACCOUNT` | STRONG | Same bank account (+IFSC) |
| `SHARED_PHONE` | STRONG | Same phone (E.164) |
| `SHARED_EMAIL` | STRONG | Same contact/registrant email (not redacted/privacy proxy) |
| `SHARED_CERT` | STRONG | Same TLS certificate SHA-256 fingerprint |
| `SHARED_FAVICON` | STRONG | Same favicon SHA-256 (non-default icons) |
| `SHARED_NS_REGISTRAR_WINDOW` | WEAK | Same NS set + same registrar + creation within 72 h |
| `SHARED_ASN_SUBNET` | WEAK | Same /24 and same ASN |
| `SHARED_HTML_STRUCTURE` | WEAK | Equal `text_simhash` Hamming distance ≤ 3 |
| `LOOKALIKE_DOMAIN` | WEAK | Fuzzy domain match from R03 |

**Cluster rule:** two cases are linked if they share ≥ 1 STRONG link **or** ≥ 2 distinct WEAK links. Connected components of size ≥ 2 become clusters. `confidence = min(1, 0.5 + 0.15·strong_link_types + 0.05·weak_link_types)`. `label` is generated deterministically from the most common strong link (not by LLM). Clusters are recomputed incrementally after each `CLUSTER` stage and fully on `recompute: true`. Cluster IDs are stable: a cluster inherits the ID of its largest predecessor.

---

## 11. Periodic monitoring & alerts (R16)

- **Scheduler** (BACKEND): tokio interval loop; wakes at the earliest `next_run_at`; at most 1 monitoring capture at a time; respects per-host spacing (P9); default interval `monitor_default_interval_minutes` (360); minimum 60. Skips runs when the sidecar is down (outcome `SKIPPED`).
- **Baseline:** the first `SUCCESS` capture after `enable` (or the case's verified capture).
- **Each run:** passive capture (`is_monitoring = 1`) + DNS + SSL + blacklist re-check; compare with the *previous* run (state) and the *baseline* (content).

| Alert type | Trigger | Severity |
|---|---|---|
| `WENT_OFFLINE` | `last_state` UP → capture FAILED with a *site-down* code (`DNS_NXDOMAIN`, `TCP_*`, `HTTP_5XX`, `SUSPENDED_PAGE`, `HTTP_4XX` 404/410) — **2 consecutive** failures required | INFO |
| `CAME_ONLINE` | DOWN → SUCCESS | CRITICAL |
| `CONTENT_CHANGED` | Screenshot SHA differs **and** `text_simhash` Hamming distance > 8 from baseline | WARNING |
| `REDIRECT_CHANGED` | `final_url` registrable domain changed | WARNING |
| `DNS_CHANGED` | A/AAAA/NS set changed | WARNING |
| `SSL_CHANGED` | Cert fingerprint changed | INFO |
| `NEW_BLACKLIST_HIT` | A new blacklist hit appears | CRITICAL |
| `PAYMENT_DETAILS_CHANGED` | New payment identifier (VPA/account/wallet) in `payment_hints` | CRITICAL |

- **Dedup:** `dedup_key = {case_id}:{type}:{digest of detail}`; same key within 24 h is suppressed.
- Alerts are **advisory** (H7): they never change `cases.status`, never auto-generate notices, never disable monitoring. `WENT_OFFLINE` is informational — a takedown must be confirmed by the officer.
- Every monitoring capture is stored as normal evidence (new `capture_id`); baseline and earlier captures are never overwritten.

---

## 12. NCRP ingestion mapping (R01)

> The synthetic datasets follow these canonical columns. **Confirm the real NCRP export headers with the Cyber Crime Wing before deployment** and extend the alias list through a contract PR.

| Canonical column | Required | Example aliases (case/space/underscore-insensitive) | Stored in |
|---|---|---|---|
| `complaint_id` | **yes** | `acknowledgement_no`, `ack_no`, `acknowledgement number`, `complaint no` | `complaints.complaint_id` |
| `complaint_date` | no | `date of complaint`, `reported_on` | `complaints.complaint_date` |
| `incident_date` | no | `date of incident`, `fraud_date` | `complaints.incident_date` |
| `category` | no | `crime category`, `category_of_complaint` | `category_reported` |
| `sub_category` | no | `sub category`, `subcategory` | `sub_category` |
| `state`, `district` | no | `state_name`, `district_name` | `state`, `district` |
| `amount_lost` | no | `total fraudulent amount`, `amount`, `amount_inr` | `amount_lost_inr` |
| `payment_mode` | no | `mode of payment`, `payment_method` | `payment_mode_reported` |
| `transaction_id` | no | `txn id`, `utr`, `reference_no` | `transaction_id` + indicator |
| `narration` | no | `description`, `incident details`, `complaint_text` | `narration` |
| `suspect_url` | no | `url`, `website`, `suspect website`, `fraud_url` (multi-value allowed) | `cases.target_url`, `URL` indicator |
| `suspect_phone` | no | `mobile`, `suspect mobile no` | `PHONE` indicator |
| `suspect_upi_id` | no | `upi`, `vpa`, `upi_id` | `UPI_VPA` indicator |
| `suspect_bank_account` | no | `account_no`, `beneficiary account` | `BANK_ACCOUNT` indicator |
| `suspect_ifsc` | no | `ifsc`, `ifsc code` | `IFSC` indicator |
| `suspect_email` | no | `email`, `suspect email` | `EMAIL` indicator |
| `suspect_social_handle` | no | `handle`, `social media id` | `SOCIAL_HANDLE` indicator |
| `suspect_app_name` | no | `app`, `application name` | `APP_NAME` indicator |

**Dropped on ingest (never stored):** victim name, victim phone, victim email, victim address/pincode, Aadhaar/PAN/ID numbers, victim bank account/card numbers, any column whose normalised header matches `victim*`, `complainant*`, `aadhaar*`, `pan*`. Their header names are returned in `dropped_columns`.

**Parsing rules:** dates accept ISO, `DD/MM/YYYY`, `DD-MM-YYYY`, Excel serials; amounts strip `₹`, `Rs.`, commas; text trimmed and NFC-normalised; Tamil and other Unicode preserved; formulas in XLSX are read as values and **never evaluated**; cells starting `=`, `+`, `-`, `@` are stored as-is but must be neutralised on any future CSV export.

---

## 13. Notice placeholder registry (used by `docs/SECTION_79_TEMPLATE.md`)

Syntax: `{{key}}`. BACKEND supplies **every** key below as a non-empty string (use `"Not available"` for unknown optional data — never `""`).

| Key | Source | Notes |
|---|---|---|
| `notice.reference_no` | settings prefix + sequence | `TNCCW/2026/00017` |
| `notice.date` | issue date, `DD-MM-YYYY` | |
| `notice.place` | `app_settings.place` | |
| `notice.letterhead_address` | `app_settings.letterhead_address` | |
| `notice.compliance_window_hours` | `app_settings.compliance_window_hours` | Must be set by maintainer |
| `notice.preservation_days` | `app_settings.preservation_days` | |
| `complaint.id` | `cases.complaint_id` | **Complaint ID** |
| `complaint.date` | `complaints.complaint_date` | `DD-MM-YYYY` or "Not available" |
| `case.id` | `cases.case_id` | |
| `target.url` | `cases.target_url` | **URL** |
| `target.final_url` | capture `final_url` | **Final Redirected URL** (equals `target.url` if no redirect) |
| `target.domain` | final registrable domain | **Domain** |
| `target.ip` | capture `server_ip` or DNS A (comma-joined) | **IP** |
| `target.registrar` | WHOIS | **Registrar** |
| `target.registered_on` | WHOIS creation date | |
| `target.asn_org` | DNS ASN org | hosting provider/ASN |
| `target.ssl_issuer` | SSL issuer org | |
| `evidence.sha256` | `screenshot_sha256` | **SHA-256 Evidence Hash** |
| `evidence.captured_at_utc` | capture `captured_at` | |
| `evidence.captured_at_ist` | converted | `DD-MM-YYYY HH:MM:SS IST` |
| `evidence.screenshot_filename` | file name | |
| `evidence.http_status` | capture | |
| `evidence.page_title` | capture | |
| `evidence.tool_versions` | `tooling` joined | |
| `evidence.screenshot_image` | **special** | Sidecar embeds the image from `evidence.screenshot_path`; the value passed in `placeholders` is the filename (non-empty) |
| `fraud.category` | verified `final_category`, human-readable | **Verified Fraud Category** |
| `fraud.subcategory` | verified `final_subcategory` | |
| `fraud.summary` | verified `fraud_summary` | officer-confirmed |
| `fraud.legal_provisions` | verified `legal_provisions` | officer-confirmed |
| `verification.id` | `verification_id` | |
| `verification.date` | `verified_at` (IST) | |
| `officer.issuing.name` / `.rank` / `.designation` / `.unit` / `.email` / `.phone` / `.badge_no` | `issuing_officer` | **Officer Details** (signatory) |
| `officer.prepared.name` / `.rank` / `.designation` / `.email` / `.phone` / `.badge_no` | `prepared_by` | **Officer Details** (preparer) |
| `intermediary.name` / `.type` / `.address` / `.email` / `.portal_url` | request | |

---

## 14. Compatibility & versioning

- Contract SemVer. **Major** = breaking (renamed/removed field, changed meaning, new required request field). **Minor** = additive (new optional response field, new enum value, new error code). **Patch** = clarifications.
- Consumers MUST tolerate unknown enum values by treating them as `OTHER`/unknown in UI (never crash).
- Database: `PRAGMA user_version` = contract **major**; migrations are additive and numbered (`0002_*.sql`…).

## 15. Change log

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-14 | Initial contract: schema, `CaseRecord`, 8 IPC commands, sidecar `/capture` `/notice` (+ `/health`), R01–R16 |
