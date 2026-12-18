"""Kavalan sidecar API. Run: python main.py (binds 127.0.0.1:8765 only)."""
import asyncio, json
from typing import Literal, Optional

import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

import capture as cap
import exporter
import notice_gen
import tls_probe

app = FastAPI(title="Kavalan Sidecar", version="1.0.0")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])  # blocks DNS rebinding
slots = asyncio.Semaphore(2)

Rank = Literal[
    "Deputy Inspector General of Police",
    "Inspector General of Police",
    "Additional Director General of Police",
    "Director General of Police",
]


class CaptureRequest(BaseModel):
    url: str = Field(min_length=8, max_length=2048)


class TlsRequest(BaseModel):
    domain: str = Field(min_length=1, max_length=255)
    port: int = Field(default=443, ge=1, le=65535)


class NoticeRequest(BaseModel):
    model_config = ConfigDict(extra="allow", str_strip_whitespace=True)
    capture_id: Optional[str] = Field(default=None)
    case_id: Optional[str] = Field(default=None)
    complaint_id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._/-]{1,63}$")
    complaint_date: str = Field(default="")
    human_verified: Literal[True]
    classification: str = Field(min_length=2, max_length=120)
    website_type: str = Field(default="", max_length=120)
    verification_id: str = Field(default="")
    verification_date: str = Field(default="")
    reviewer_name: str = Field(min_length=2, max_length=120)
    reviewer_remarks: str = Field(default="", max_length=3000)
    unlawful_act: str = Field(default="", max_length=2000)
    legal_provision: str = Field(default="", max_length=500)
    intermediary_name: str = Field(default="", max_length=200)
    intermediary_type: str = Field(default="Intermediary", max_length=100)
    intermediary_address: str = Field(default="", max_length=500)
    intermediary_email: str = Field(default="", max_length=200)
    intermediary_portal_url: str = Field(default="", max_length=500)
    officer_name: str = Field(min_length=2, max_length=120)
    officer_rank: Rank
    officer_designation: str = Field(min_length=2, max_length=200)
    officer_unit: str = Field(default="", max_length=200)
    officer_badge: str = Field(default="", max_length=80)
    officer_email: str = Field(default="", max_length=200)
    officer_phone: str = Field(default="", max_length=40)
    prepared_name: str = Field(default="", max_length=120)
    prepared_rank: str = Field(default="", max_length=120)
    prepared_designation: str = Field(default="", max_length=200)
    prepared_badge: str = Field(default="", max_length=80)
    prepared_email: str = Field(default="", max_length=200)
    prepared_phone: str = Field(default="", max_length=40)
    compliance_window_hours: str = Field(default="", max_length=40)
    preservation_days: str = Field(default="180", max_length=40)
    reference_no: str = Field(default="", max_length=120)
    place: str = Field(default="Chennai", max_length=120)
    letterhead_address: str = Field(default="", max_length=300)
    domain_intel: str = Field(default="", max_length=2000)
    target_asn_org: str = Field(default="", max_length=300)
    target_registrar: str = Field(default="", max_length=200)
    target_registered_on: str = Field(default="", max_length=80)
    target_ssl_issuer: str = Field(default="", max_length=200)
    confirmed_red_flags: list[str] = Field(default_factory=list)
    supporting_evidence: list[str] = Field(default_factory=list)
    template_body: Optional[str] = Field(default=None)
    verified_record: Optional[dict] = Field(default=None)


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/capture")
async def capture_endpoint(body: CaptureRequest):
    async with slots:
        try:
            return await cap.capture(body.url)
        except ValueError as e:
            raise HTTPException(422, str(e))


@app.post("/tls")
async def tls_endpoint(body: TlsRequest):
    try:
        return await tls_probe.inspect_tls(body.domain, body.port)
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.post("/notice")
def notice_endpoint(body: NoticeRequest):
    rec = None
    if body.capture_id:
        record = cap.DATA_DIR / "captures" / body.capture_id / "record.json"
        if record.is_file():
            rec = json.loads(record.read_text(encoding="utf-8"))
    if rec is None and body.verified_record:
        rec = body.verified_record
    if rec is None:
        raise HTTPException(404, "No verified capture record found on disk or in verified_record")
    try:
        return notice_gen.generate(rec, body.model_dump())
    except ValueError as e:
        raise HTTPException(422, str(e))


class XlsxExportRequest(BaseModel):
    file_path: str = Field(min_length=5, max_length=1000)
    sheet_name: str = Field(default="KavalanReport", max_length=31)
    headers: list[str]
    rows: list[list[object]]


@app.post("/export/xlsx")
def export_xlsx_endpoint(body: XlsxExportRequest):
    out = exporter.write_xlsx(body.file_path, body.sheet_name, body.headers, body.rows)
    return {"file_path": str(out), "row_count": len(body.rows)}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765)
