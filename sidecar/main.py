"""Kavalan sidecar API. Run: python main.py (binds 127.0.0.1:8765 only)."""
from __future__ import annotations

import asyncio
import hmac
import json
import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

import uvicorn
from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

import board_agent
import capture as cap
import exporter
import notice_gen
import tls_probe

CONTRACT_VERSION = "1.1.0"
_FALLBACK_RUNTIME_TOKEN = secrets.token_hex(32)

app = FastAPI(title="Kavalan Sidecar", version=CONTRACT_VERSION)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


def _allowed_roots() -> list[Path]:
    roots = [cap.DATA_DIR.resolve()]
    appdata = os.getenv("APPDATA")
    if appdata:
        roots.append((Path(appdata) / "Kavalan").resolve())
    extra = os.getenv("KAVALAN_EXTRA_ALLOWED_DIR")
    if extra:
        roots.append(Path(extra).resolve())
    return roots


def _ensure_confined_path(raw_path: str | Path, *, must_have_suffix: str | None = None) -> Path:
    p = Path(raw_path).resolve()
    if not any(p == root or p.is_relative_to(root) for root in _allowed_roots()):
        raise HTTPException(403, "Path outside allowed Kavalan data directories")
    if must_have_suffix and p.suffix.lower() != must_have_suffix.lower():
        raise HTTPException(422, f"File path must end with {must_have_suffix}")
    return p


@app.middleware("http")
async def verify_kavalan_token(request: Request, call_next):
    expected = os.getenv("KAVALAN_SIDECAR_TOKEN") or _FALLBACK_RUNTIME_TOKEN
    provided = request.headers.get("X-Kavalan-Token", "")
    if not hmac.compare_digest(provided, expected):
        return JSONResponse(status_code=401, content={"detail": "Invalid or missing X-Kavalan-Token"})
    return await call_next(request)


slots = asyncio.Semaphore(2)

Rank = Literal[
    "Deputy Inspector General of Police",
    "Inspector General of Police",
    "Additional Director General of Police",
    "Director General of Police",
]


class CaptureRequest(BaseModel):
    raw: bool = False
    url: str = Field(min_length=4, max_length=2048)


class AnalyzeUrlRequest(BaseModel):
    url: str = Field(min_length=4, max_length=2048)
    prior_indicators: list[dict[str, Any]] | None = None
    use_llm: bool = True


class ScoreUrlRequest(BaseModel):
    url: str = Field(min_length=4, max_length=2048)


class TlsRequest(BaseModel):
    domain: str = Field(min_length=1, max_length=255)
    port: int = Field(default=443, ge=1, le=65535)


class XlsxExportRequest(BaseModel):
    file_path: str = Field(min_length=5, max_length=1000)
    sheet_name: str = Field(default="KavalanReport", max_length=31)
    headers: list[str]
    rows: list[list[Any]]


class IssuingOfficerInfo(BaseModel):
    name: str
    rank_code: str
    designation: str = "CYBER CRIME WING"


class ContractNoticeRequest(BaseModel):
    case: dict[str, Any]
    format: Literal["docx", "pdf"] = "docx"
    output_dir: str | None = None
    issuing_officer: IssuingOfficerInfo | None = None
    compliance_window_hours: int | None = None


class SectionONoticeRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    capture_id: str | None = None
    case_id: str | None = None
    verified_record: dict | None = None
    complaint_id: str
    human_verified: Literal[True]
    classification: str = Field(min_length=2, max_length=120)
    website_type: str | None = None
    unlawful_act: str = Field(min_length=5, max_length=1500)
    legal_provision: str = ""
    reviewer_remarks: str = Field(min_length=3, max_length=1500)
    reviewer_name: str = Field(min_length=2, max_length=120)
    domain_intel: str = ""
    intermediary_name: str = ""
    intermediary_type: str = "Intermediary"
    intermediary_address: str = ""
    intermediary_email: str = ""
    intermediary_portal_url: str = ""
    officer_name: str = Field(min_length=2, max_length=120)
    officer_rank: Rank
    officer_designation: str = Field(min_length=2, max_length=160)
    officer_unit: str = "Tamil Nadu Police — Cyber Crime Wing"
    officer_badge: str = ""
    officer_email: str = ""
    officer_phone: str = ""
    prepared_name: str = ""
    prepared_rank: str = "Inspector of Police"
    prepared_designation: str = "Investigating Officer"
    prepared_badge: str = ""
    prepared_email: str = ""
    prepared_phone: str = ""
    compliance_window_hours: str | int = ""
    preservation_days: str | int = "180"
    reference_no: str = ""
    place: str = "Chennai"
    letterhead_address: str = "Cyber Crime Wing, Office of the DGP, Tamil Nadu Police"
    confirmed_red_flags: list[str] = []
    supporting_evidence: list[str] = []
    template_body: str | None = None
    output_dir: str | None = None


def _check_playwright() -> bool:
    try:
        import playwright.async_api  # noqa: F401
        return True
    except Exception:
        return False


def _check_template_loaded() -> bool:
    tpl = Path(__file__).resolve().parent.parent / "docs" / "SECTION_79_TEMPLATE.md"
    return tpl.is_file()


def _map_capture_to_contract(rec: dict[str, Any]) -> dict[str, Any]:
    outcome = rec.get("outcome") or "Capture unavailable"
    valid_statuses = {
        "Success",
        "Login Required",
        "CAPTCHA",
        "Geo-blocked",
        "Timeout",
        "DNS Failure",
        "Suspended",
        "Access Denied",
    }
    cap_status = outcome if outcome in valid_statuses else "Access Denied"
    pay = rec.get("payment") or {}
    methods = pay.get("methods") or []
    gateway_domain = pay.get("gateway_domain")
    upi_ids = pay.get("upi_ids") or []
    raw_flags = pay.get("red_flags") or []
    payment_red_flags = pay.get("payment_flags") or [
        {
            "code": f"PAY_{idx + 1}",
            "label": str(label),
            "weight": 15.0,
            "reason": str(label),
        }
        for idx, label in enumerate(raw_flags)
    ]
    suspicious = bool(payment_red_flags)
    illegal_ind = "Requires Verification" if methods or suspicious or outcome != "Success" else "No"
    return {
        "capture": {
            "status": cap_status,
            "failure_reason": rec.get("error_detail") or (outcome if outcome != "Success" else None),
            "redirect_chain": rec.get("redirect_chain", []),
            "html_sha256": rec.get("html_sha256"),
            "error_detail": rec.get("error_detail"),
            "file_hashes": rec.get("file_hashes", []),
            "page_signals": rec.get("signals") or {},
            "html_metadata": rec.get("html_metadata") or {},
            "qr_image_sha256": rec.get("qr_image_sha256"),
            "http_status": rec.get("http_status"),
            "screenshot_path": rec.get("screenshot_path"),
            "screenshot_sha256": rec.get("screenshot_sha256"),
            "page_title": rec.get("page_title"),
            "visible_text_excerpt": rec.get("text_excerpt"),
            "captured_at": rec.get("captured_at"),
        },
        "payment_intel": {
            "modes": methods,
            "gateway": gateway_domain,
            "gateway_domain": gateway_domain,
            "beneficiary_visible": bool(pay.get("beneficiary_visible")),
            "anonymous_indicator": bool("Crypto" in methods or "Gift Card" in methods or any(f["code"] == "P01" for f in payment_red_flags)),
            "suspicious_indicator": suspicious,
            "illegal_gateway_indicator": illegal_ind,
            "upi_ids": upi_ids,
            "candidate_payment_links": pay.get("candidate_payment_links") or [],
            "qr_image_path": rec.get("qr_image_path"),
            "qr_payloads": rec.get("qr_payloads") or [],
            "payment_evidence": pay.get("evidence") or [],
            "payment_red_flags": payment_red_flags,
            "payment_risk_score": min(100.0, sum(f["weight"] for f in payment_red_flags)),
        },
        "visible_text_excerpt": rec.get("text_excerpt"),
    }


def _format_captured_at_ist(captured_at: str | None, ist: timezone) -> str:
    if not captured_at:
        return "Not available"
    try:
        dt = datetime.fromisoformat(str(captured_at).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(ist).strftime("%d-%m-%Y %H:%M:%S IST")
    except ValueError:
        return str(captured_at)


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "contract_version": CONTRACT_VERSION,
        "playwright": _check_playwright(),
        "template_loaded": _check_template_loaded(),
    }


@app.post("/capture")
async def capture_endpoint(body: CaptureRequest):
    async with slots:
        try:
            rec = await cap.capture(body.url)
            return rec if body.raw else _map_capture_to_contract(rec)
        except ValueError as e:
            raise HTTPException(422, str(e))


@app.post("/analyze-url")
async def analyze_url_endpoint(body: AnalyzeUrlRequest):
    async with slots:
        try:
            analysis = await cap.analyze(body.url)
        except ValueError as e:
            raise HTTPException(422, str(e))
        board = await board_agent.build_board(
            analysis, prior_indicators=body.prior_indicators, use_llm=False
        )
        return {
            **board,
            "analysis": analysis,
            "contract_capture": _map_capture_to_contract((analysis or {}).get("capture") or {}),
        }


@app.post("/score-url")
def score_url_offline_endpoint(body: ScoreUrlRequest):
    """Offline air-gapped lexical ML scoring — zero outbound network requests."""
    from urllib.parse import urlsplit
    import url_scorer

    raw = body.url.strip()
    if not raw.startswith(("http://", "https://")):
        raw = f"https://{raw}"
    host = (urlsplit(raw).hostname or "").strip().lower()
    if not host:
        raise HTTPException(422, "Invalid URL host")

    ml_raw = url_scorer.score_url(raw)
    ml_score = float(ml_raw.get("ml_risk_score") or 0.0) if isinstance(ml_raw, dict) else 0.0
    ml_prob = ml_raw.get("ml_prob") if isinstance(ml_raw, dict) else None
    ml_available = bool(ml_raw.get("available")) if isinstance(ml_raw, dict) else False

    feats = cap.domain_features(host)
    brands = cap.match_brands(host)
    red_flags: list[dict[str, Any]] = []
    if feats.get("tld_risk") == "high":
        red_flags.append({
            "flag": "SUSPICIOUS_TLD",
            "weight": 15.0,
            "evidence": f"High-risk TLD .{feats.get('tld')}",
            "source": "OFFLINE_RULE",
        })
    if feats.get("lure_keywords"):
        red_flags.append({
            "flag": "LURE_KEYWORDS",
            "weight": 12.0,
            "evidence": f"Lure keywords in host: {', '.join(feats['lure_keywords'][:5])}",
            "source": "OFFLINE_RULE",
        })
    for m in (brands.get("matches") or [])[:2]:
        red_flags.append({
            "flag": "BRAND_IMPERSONATION",
            "weight": 25.0,
            "evidence": f"Lookalike of {m.get('brand')} ({', '.join(m.get('signals') or [])})",
            "source": "OFFLINE_RULE",
        })

    rule_score = min(100.0, sum(f["weight"] for f in red_flags))
    combined = max(ml_score, rule_score) if ml_available else rule_score
    risk_level = (
        "Critical" if combined >= 75 else
        "High" if combined >= 50 else
        "Medium" if combined >= 25 else
        "Low"
    )
    return {
        "source": "OFFLINE_ML",
        "case_summary": (
            f"Offline air-gapped lexical assessment for {host}: ML score {ml_score:.0f}/100, "
            f"{len(red_flags)} rule signals. No outbound DNS/WHOIS/TLS/browser requests were made."
        ),
        "risk_score": round(combined, 1),
        "risk_level": risk_level,
        "confidence": 0.78 if ml_available else 0.5,
        "ml_risk_score": ml_score,
        "ml_assessment": {
            "available": ml_available,
            "ml_prob": ml_prob,
            "ml_risk_score": ml_score,
            "model_name": (ml_raw or {}).get("model_name") if isinstance(ml_raw, dict) else None,
            "calibration": (ml_raw or {}).get("calibration") if isinstance(ml_raw, dict) else None,
        },
        "risk_components": [{"key": key, "available": available} for key, available in
                            [("TLD", True), ("LURE", True), ("BRAND", True), ("BLACKLIST", False)]],
        "red_flags": red_flags,
        "analysis": None,
        "contract_capture": None,
    }


@app.post("/tls")
async def tls_endpoint(body: TlsRequest):
    try:
        return await tls_probe.inspect_tls(body.domain, body.port)
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.post("/export/xlsx")
def export_xlsx_endpoint(body: XlsxExportRequest):
    safe_out = _ensure_confined_path(body.file_path, must_have_suffix=".xlsx")
    out = exporter.write_xlsx(safe_out, body.sheet_name, body.headers, body.rows)
    return {"file_path": str(out), "row_count": len(body.rows)}


def _render_contract_notice(body: ContractNoticeRequest) -> dict[str, Any]:
    case = body.case
    verification = case.get("verification") or {}
    if verification.get("status") != "Confirmed":
        raise notice_gen.NoticeError(
            "H1_NOT_VERIFIED",
            "H1: generate_notice requires Confirmed verification",
            {"gate": "H1"},
            400,
        )

    capture = case.get("capture") or {}
    domain_intel = case.get("domain_intel") or {}
    sha = (capture.get("screenshot_sha256") or "").strip()
    raw_shot_path = (capture.get("screenshot_path") or "").strip() or None
    shot_path = str(_ensure_confined_path(raw_shot_path)) if raw_shot_path else None

    echoed = (verification.get("screenshot_sha256_echo") or "").strip()
    category = (verification.get("verified_category") or "").strip()
    if not category or category.lower().startswith(("benign", "undetermined")):
        raise notice_gen.NoticeError("VALIDATION_ERROR", "A verified fraud category is required", {"gate": "H1"}, 400)
    if (verification.get("screenshot_viewed") is not True or not verification.get("capture_id")
            or not shot_path or not sha or not echoed or capture.get("status") != "Success"):
        raise notice_gen.NoticeError("VALIDATION_ERROR", "Reviewed capture and hash required", {"gate": "H2"}, 400)
    iss = body.issuing_officer
    if not iss or not iss.name.strip() or iss.rank_code.upper() not in {"DIG", "IG", "ADGP", "DGP"}:
        raise notice_gen.NoticeError("VALIDATION_ERROR", "Authorised issuer required", {"gate": "H5"}, 400)
    if echoed.lower() != sha.lower():
        raise notice_gen.NoticeError(
            "EVIDENCE_HASH_MISMATCH",
            "H2: echoed screenshot_sha256 does not match capture hash",
            {"gate": "H2"},
            400,
        )

    ist = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist)
    ref = notice_gen.next_reference()
    complaint_id = str(case.get("complaint_id") or "NCRP-UNKNOWN")
    case_id = str(case.get("id") or f"CASE-{complaint_id}")
    na = "Not available"

    default_hours = int(os.getenv("KAVALAN_COMPLIANCE_WINDOW_HOURS", "3"))
    hours = body.compliance_window_hours if body.compliance_window_hours is not None else default_hours

    iss_name = iss.name
    iss_rank = notice_gen.RANK_LABELS[iss.rank_code.upper()]
    iss_desig = iss.designation

    captured_at_raw = capture.get("captured_at")
    ph = {
        "notice.reference_no": ref,
        "notice.date": now_ist.strftime("%d-%m-%Y"),
        "notice.place": "Chennai",
        "notice.letterhead_address": "Cyber Crime Wing, Tamil Nadu Police",
        "notice.compliance_window_hours": str(hours),
        "notice.preservation_days": "90",
        "complaint.id": complaint_id,
        "complaint.date": na,
        "case.id": case_id,
        "target.url": str(case.get("raw_url") or na),
        "target.final_url": str(case.get("final_url") or case.get("raw_url") or na),
        "target.domain": str(case.get("domain") or na),
        "target.ip": ", ".join(domain_intel.get("resolved_ips") or []) or na,
        "target.registrar": str(domain_intel.get("registrar") or na),
        "target.registered_on": str(domain_intel.get("created_at") or na),
        "target.asn_org": str(domain_intel.get("hosting_org") or domain_intel.get("asn") or na),
        "target.ssl_issuer": str(domain_intel.get("ssl_issuer") or na),
        "evidence.sha256": sha or na,
        "evidence.captured_at_utc": str(captured_at_raw or na),
        "evidence.captured_at_ist": _format_captured_at_ist(captured_at_raw, ist),
        "evidence.screenshot_filename": Path(shot_path).name if shot_path else na,
        "evidence.http_status": str(capture.get("http_status") or na),
        "evidence.page_title": str(capture.get("page_title") or na),
        "evidence.tool_versions": f"Kavalan Sidecar {CONTRACT_VERSION}",
        "evidence.screenshot_image": Path(shot_path).name if shot_path else "",
        "fraud.category": str(category),
        "fraud.subcategory": na,
        "fraud.summary": str(verification.get("reviewer_remarks") or f"Verified {category} indicator."),
        "fraud.legal_provisions": "Section 79(3)(b), Information Technology Act, 2000",
        "verification.id": verification.get("verification_id") or case_id,
        "verification.date": _format_captured_at_ist(verification.get("verified_at"), ist).split(" ")[0] if verification.get("verified_at") else na,
        "intermediary.name": "Designated Intermediary / Registrar",
        "intermediary.type": "Intermediary",
        "intermediary.address": na,
        "intermediary.email": "nodal@intermediary.invalid",
        "intermediary.portal_url": na,
        "officer.issuing.name": iss_name,
        "officer.issuing.rank": iss_rank,
        "officer.issuing.designation": iss_desig,
        "officer.issuing.email": "ccw@tnpolice.gov.in",
        "officer.issuing.phone": na,
        "officer.issuing.badge_no": na,
        "officer.issuing.unit": "Tamil Nadu Police Cyber Crime Wing",
        "officer.prepared.name": "Investigating Officer",
        "officer.prepared.rank": "Inspector of Police",
        "officer.prepared.designation": "IO, Cyber Crime Wing",
        "officer.prepared.email": "io.ccw@tnpolice.gov.in",
        "officer.prepared.phone": na,
        "officer.prepared.badge_no": na,
    }
    out_dir = _ensure_confined_path(body.output_dir) if body.output_dir else (cap.DATA_DIR / "notices").resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    safe_base = f"notice_{case_id}_{ref}".replace("/", "_").replace("\\", "_")
    res = notice_gen.render_notice(
        template_path=notice_gen.TEMPLATE_PATH,
        template_version=None,
        formats=[body.format],
        output_dir=out_dir,
        base_filename=safe_base,
        include_annexures=False,
        placeholders=ph,
        screenshot_path=shot_path or "",
        screenshot_sha256=sha,
    )
    fmt_info = res.get(body.format) or {}
    file_path = fmt_info.get("path", "") if isinstance(fmt_info, dict) else str(fmt_info)
    return {"file_path": file_path, **res}


def _render_section_o_notice(body: SectionONoticeRequest) -> dict[str, Any]:
    if body.verified_record is not None:
        rec = dict(body.verified_record)
    elif body.capture_id:
        safe_cid = Path(body.capture_id).name
        p = _ensure_confined_path(cap.DATA_DIR / "captures" / safe_cid / "record.json")
        if not p.is_file():
            raise HTTPException(404, "Capture record not found")
        rec = json.loads(p.read_text(encoding="utf-8"))
    else:
        raise HTTPException(422, "Provide capture_id or verified_record")

    if rec.get("screenshot_path"):
        rec["screenshot_path"] = str(_ensure_confined_path(rec["screenshot_path"]))
    out_dir = _ensure_confined_path(body.output_dir) if body.output_dir else (cap.DATA_DIR / "notices").resolve()
    return notice_gen.generate(rec, body.model_dump(), output_dir=out_dir)


@app.post("/notice")
def notice_endpoint(payload: dict[str, Any] = Body(...)):
    try:
        if "case" in payload:
            req = ContractNoticeRequest.model_validate(payload)
            return _render_contract_notice(req)
        req_o = SectionONoticeRequest.model_validate(payload)
        return _render_section_o_notice(req_o)
    except notice_gen.NoticeError as e:
        return JSONResponse(
            status_code=e.status,
            content={"error": {"code": e.code, "message": e.message, "details": e.details}},
        )
    except HTTPException:
        raise
    except FileNotFoundError as e:
        return JSONResponse(
            status_code=404,
            content={"error": {"code": "EVIDENCE_FILE_MISSING", "message": str(e), "details": {}}},
        )
    except Exception as e:
        if e.__class__.__name__ == "ValidationError":
            return JSONResponse(
                status_code=422,
                content={"error": {"code": "VALIDATION_ERROR", "message": str(e), "details": {}}},
            )
        if isinstance(e, ValueError):
            return JSONResponse(
                status_code=422,
                content={"error": {"code": "VALIDATION_ERROR", "message": str(e), "details": {}}},
            )
        raise


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765)
