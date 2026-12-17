"""Kavalan sidecar API. Run: python main.py (binds 127.0.0.1:8765 only)."""
from __future__ import annotations

import asyncio
import hmac
import os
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
import notice_gen

CONTRACT_VERSION = "1.0.0"

app = FastAPI(title="Kavalan Sidecar", version=CONTRACT_VERSION)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.middleware("http")
async def verify_kavalan_token(request: Request, call_next):
    expected = os.getenv("KAVALAN_SIDECAR_TOKEN", "")
    if expected:
        provided = request.headers.get("X-Kavalan-Token", "")
        if not hmac.compare_digest(provided, expected):
            return JSONResponse(status_code=401, content={"detail": "Invalid or missing X-Kavalan-Token"})
    return await call_next(request)


slots = asyncio.Semaphore(2)

Classification = Literal[
    "Phishing",
    "Investment Scam",
    "Fake Shopping",
    "Loan App Fraud",
    "Job Scam",
    "Impersonation",
    "Payment Fraud",
    "Other Cyber Fraud",
]
Rank = Literal[
    "Deputy Inspector General of Police",
    "Inspector General of Police",
    "Additional Director General of Police",
    "Director General of Police",
]


class CaptureRequest(BaseModel):
    url: str = Field(min_length=4, max_length=2048)


class AnalyzeUrlRequest(BaseModel):
    url: str = Field(min_length=4, max_length=2048)
    prior_indicators: list[dict[str, Any]] | None = None
    use_llm: bool = True


class NoticeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    capture_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    complaint_id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._/-]{2,63}$")
    human_verified: Literal[True]
    classification: Classification
    reviewer_name: str = Field(min_length=2, max_length=100)
    reviewer_remarks: str = Field(min_length=10, max_length=3000)
    unlawful_act: str = Field(min_length=10, max_length=2000)
    legal_provision: str = Field(min_length=3, max_length=500)
    intermediary_name: str = Field(min_length=2, max_length=200)
    intermediary_email: str = Field(max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    officer_name: str = Field(min_length=2, max_length=100)
    officer_rank: Rank
    officer_designation: str = Field(min_length=2, max_length=200)
    domain_intel: str = Field(default="", max_length=2000)


def _check_playwright() -> bool:
    try:
        import playwright.async_api  # noqa: F401
        return True
    except Exception:
        return False


def _check_template_loaded() -> bool:
    tpl = Path(__file__).resolve().parent.parent / "docs" / "SECTION_79_TEMPLATE.md"
    return tpl.is_file()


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
            return await cap.capture(body.url)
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
            analysis, prior_indicators=body.prior_indicators, use_llm=body.use_llm
        )
        return {**board, "analysis": analysis}


class ContractNoticeRequest(BaseModel):
    case: dict[str, Any]
    format: Literal["docx", "pdf"] = "docx"
    output_dir: str | None = None


def _render_contract_notice(body: ContractNoticeRequest) -> dict[str, Any]:
    case = body.case
    verification = case.get("verification") or {}
    if verification.get("status") != "Confirmed":
        raise HTTPException(400, "H1: generate_notice requires Confirmed verification")

    capture = case.get("capture") or {}
    domain_intel = case.get("domain_intel") or {}
    risk = case.get("website_risk") or {}
    sha = capture.get("screenshot_sha256") or ""
    shot_path = capture.get("screenshot_path")

    # H2: if a screenshot hash exists on the case, require echoed hash when provided
    echoed = verification.get("screenshot_sha256_echo")
    if sha and echoed and echoed.lower() != sha.lower():
        raise HTTPException(400, "H2: echoed screenshot_sha256 does not match capture hash")

    ist = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist)
    ref = notice_gen.next_reference()
    complaint_id = str(case.get("complaint_id") or "NCRP-UNKNOWN")
    case_id = str(case.get("id") or f"CASE-{complaint_id}")
    na = "Not available"
    category = verification.get("verified_category") or risk.get("fraud_type") or "Cyber Fraud"

    ph = {
        "notice.reference_no": ref,
        "notice.date": now_ist.strftime("%d-%m-%Y"),
        "notice.place": "Chennai",
        "notice.letterhead_address": "Cyber Crime Wing, Tamil Nadu Police",
        "notice.compliance_window_hours": "24",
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
        "evidence.captured_at_utc": str(capture.get("captured_at") or na),
        "evidence.captured_at_ist": now_ist.strftime("%d-%m-%Y %H:%M:%S IST"),
        "evidence.screenshot_filename": Path(shot_path).name if shot_path else na,
        "evidence.http_status": str(capture.get("http_status") or na),
        "evidence.page_title": str(capture.get("page_title") or na),
        "evidence.tool_versions": "Kavalan Sidecar 1.0.0",
        "evidence.screenshot_image": Path(shot_path).name if shot_path else "",
        "fraud.category": str(category),
        "fraud.subcategory": na,
        "fraud.summary": str(verification.get("reviewer_remarks") or f"Verified {category} indicator."),
        "fraud.legal_provisions": "Section 79(3)(b), Information Technology Act, 2000",
        "verification.id": case_id,
        "verification.date": now_ist.strftime("%d-%m-%Y"),
        "intermediary.name": "Designated Intermediary / Registrar",
        "intermediary.type": "Intermediary",
        "intermediary.address": na,
        "intermediary.email": "nodal@intermediary.invalid",
        "intermediary.portal_url": na,
        "officer.issuing.name": "Authorised Issuing Officer",
        "officer.issuing.rank": "Deputy Inspector General of Police",
        "officer.issuing.designation": "DIG, Cyber Crime Wing",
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
    out_dir = Path(body.output_dir) if body.output_dir else (cap.DATA_DIR / "notices")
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
        screenshot_path=shot_path if (shot_path and Path(shot_path).is_file()) else None,
        screenshot_sha256=sha or None,
    )
    fmt_info = res.get(body.format) or {}
    file_path = fmt_info.get("path", "") if isinstance(fmt_info, dict) else str(fmt_info)
    return {"file_path": file_path, **res}


@app.post("/notice")
def notice_endpoint(payload: dict[str, Any] = Body(...)):
    try:
        if "case" in payload:
            req = ContractNoticeRequest.model_validate(payload)
            return _render_contract_notice(req)
        req = NoticeRequest.model_validate(payload)
        return notice_gen.generate_from_capture(req.model_dump())
    except HTTPException:
        raise
    except FileNotFoundError:
        raise HTTPException(404, "Unknown capture_id")
    except ValueError as e:
        raise HTTPException(422, str(e))


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765)
