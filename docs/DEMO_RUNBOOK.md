# Kavalan — Judge Demo Runbook

**Application:** Kavalan — Tamil Nadu Police Cyber Crime Wing  
**Theme:** Agentic AI for Cyber Patrolling & Digital Intelligence  
**Architecture:** Tauri v2 Desktop (`kavalan.exe`) + React Three Fiber 3D Room + Python FastAPI/Playwright Sidecar (`127.0.0.1:8765`) + Local Ollama (`qwen3:8b-8k`) + SQLite.

---

## 1. One-Command / Zero-Terminal Launch

**Option A — Standalone Desktop App (Recommended):**
Double-click `src-tauri\target\release\kavalan.exe`. Kavalan automatically checks `127.0.0.1:11434` (starting its bundled `ollama.exe serve` silently if needed) and `127.0.0.1:8765` (starting the Python sidecar with a per-session `KAVALAN_SIDECAR_TOKEN` silently if needed), and cleanly stops any child processes it spawned on exit. Use the **"AI: ..."** button in the top bar to open the **Local AI Models** manager and download `qwen3:8b` (auto-creates `qwen3:8b-8k`), `qwen3:4b`, or `phi4-mini` with a live progress bar.

**Option B — PowerShell Launcher (Dev / Diagnostics):**
From the repository root (`Y:\programs folder\TN Police hack\main`):

```powershell
.\scripts\start_kavalan.ps1
```

What it does automatically:
1. Checks `http://127.0.0.1:11434/api/tags` for Ollama and `qwen3:8b-8k` (warns and falls back to deterministic `RULE` mode if offline).
2. Generates a per-session `KAVALAN_SIDECAR_TOKEN` (if not already set).
3. Starts the Python sidecar on `127.0.0.1:8765` and polls `GET /health` until ready.
4. Launches `src-tauri\target\release\kavalan.exe` (or `npm run tauri dev` if `-Dev` is passed or the `.exe` is not built).
5. Automatically stops the sidecar when the app closes (or run `.\scripts\stop_kavalan.ps1` manually).

---

## 2. Three-Minute Live Demo Script

### 0:00 – 0:45 | Passive Triage: Legit vs. Phishing URL
1. Open Kavalan on the **3D Investigation Room** and click a case folder to zoom into the **Green Board**.
2. Show the calibrated ML + deterministic risk assessment:
   - **Benign:** `https://onlinesbi.sbi` → `ml_risk_score: 8` (`trusted_domain_allowlist`), `risk_level: Low`.
   - **Phishing:** `http://sbi-kyc-update-verify.xyz/login?otp=1` → `ml_risk_score: 92`, deterministic `risk_score: 65 (High)`, red flags (`suspicious_tld`, `lure_keyword_hits`, `indian_brand_hits`).
3. Highlight the **"System assessment — not verified"** badge (Rule H3: machine output is advisory only).

### 0:45 – 1:45 | Human-in-the-Loop (HITL) Gates: H1, H2, H4, H5
1. **H1 (No Notice Without Confirmation):** Point out that `DOCX` / `PDF` buttons are disabled while status is `Pending`.
2. **H2 (Evidence & SHA-256 Verification):** Try clicking `Confirm` without checking *"Evidence & SHA-256 verified by officer"* — `Save Decision` is blocked. Check the box, enter remarks, and save (Rust re-hashes the screenshot on disk and rejects `EvidenceTampered` if modified).
3. **H4 (Override Audit):** Change the fraud category away from the system suggestion and note that remarks are mandatory.
4. **H5 (Authorised Issuer Rank — Rule 3(1)(d)):** Select `SP — Superintendent (Below DIG)` in the Issuing Officer Rank dropdown and click `DOCX`. Kavalan blocks it with a red `role="alert"` banner (`H5 Issuing Authority Gate Blocked`). Switch back to `DIG — Deputy Inspector General (Authorised)`.

### 1:45 – 2:30 | Section 79(3)(b) Notice Draft Export
1. Click `DOCX` (with `DIG` selected).
2. Rust `generate_notice` verifies H1 + H5, runs the `contract_version` + `X-Kavalan-Token` handshake, and calls `POST http://127.0.0.1:8765/notice`.
3. Show the generated draft path; note it is stamped **`DRAFT - NOT VALID UNTIL SIGNED BY AN AUTHORISED OFFICER`** and Kavalan never auto-transmits notices (H6).

### 2:30 – 3:00 | Local-Only & Air-Gapped Proof
- **Zero cloud LLMs / telemetry:** All inference runs locally on `127.0.0.1:11434` (`qwen3:8b-8k`, `think: False`, `num_ctx: 8192`).
- **Graceful degradation:** If Ollama is stopped, the pipeline continues seamlessly in deterministic `RULE` mode (`source: "RULE"`).
- **Passive-only capture:** Sidecar blocks `POST/PUT/DELETE`, downloads, and credential submission (P1–P14).

---

## 3. Quick Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `[WARNING] Ollama is not reachable` | Ollama service is not running | Start Ollama (`ollama serve`), or demo in deterministic `RULE` fallback mode. |
| `qwen3:8b-8k was not found` | Model not pulled locally | Run `ollama pull qwen3:8b-8k`. |
| `Sidecar did not pass /health` / port `8765` busy | Stale Python process on port `8765` | Run `.\scripts\stop_kavalan.ps1`, then re-run `.\scripts\start_kavalan.ps1`. |
| `401 Invalid or missing X-Kavalan-Token` | App and sidecar launched with different tokens | Always launch both via `.\scripts\start_kavalan.ps1` so both share `$env:KAVALAN_SIDECAR_TOKEN`. |
| `EVIDENCE_HASH_MISMATCH` / `EvidenceTampered` | Screenshot file on disk was altered or missing | Re-capture the URL; never edit files in `captures/`. |
