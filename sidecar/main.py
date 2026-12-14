"""Kavalan sidecar API. Run: python main.py (binds 127.0.0.1:8765 only)."""
import asyncio, json
from typing import Literal

import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

import capture as cap
import notice_gen

app = FastAPI(title="Kavalan Sidecar", version="1.0.0")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])  # blocks DNS rebinding
slots = asyncio.Semaphore(2)

Classification = Literal["Phishing", "Investment Scam", "Fake Shopping", "Loan App Fraud", "Job Scam",
                         "Impersonation", "Payment Fraud", "Other Cyber Fraud"]
Rank = Literal["Deputy Inspector General of Police", "Inspector General of Police",
               "Additional Director General of Police", "Director General of Police"]


class CaptureRequest(BaseModel):
    url: str = Field(min_length=8, max_length=2048)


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
    domain_intel: str = Field(default="", max_length=2000)  # registrar, host, ASN from WHOIS lookups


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


@app.post("/notice")
def notice_endpoint(body: NoticeRequest):
    # Evidence is read from disk by ID, so a client cannot substitute URLs or hashes.
    record = cap.DATA_DIR / "captures" / body.capture_id / "record.json"
    if not record.is_file():
        raise HTTPException(404, "Unknown capture_id")
    try:
        return notice_gen.generate(json.loads(record.read_text(encoding="utf-8")), body.model_dump())
    except ValueError as e:
        raise HTTPException(422, str(e))


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765)
