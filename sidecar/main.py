"""Kavalan sidecar API. Run: python main.py (binds 127.0.0.1:8765 only)."""
from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, Literal

import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

import board_agent
import capture as cap
import notice_gen

CONTRACT_VERSION = "1.0.0"

app = FastAPI(title="Kavalan Sidecar", version=CONTRACT_VERSION)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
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


@app.post("/notice")
def notice_endpoint(body: NoticeRequest):
    try:
        return notice_gen.generate_from_capture(body.model_dump())
    except FileNotFoundError:
        raise HTTPException(404, "Unknown capture_id")
    except ValueError as e:
        raise HTTPException(422, str(e))


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765)
