"""Section O verification tests: Draft Sec 79(3)(b) DOCX/PDF generation, verified-only evidence, missing markers, and DRAFT watermark."""
import hashlib
import io
import sys
from pathlib import Path

import pytest
from docx import Document
from fastapi.testclient import TestClient
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SIDECAR_DIR = ROOT / "sidecar"
sys.path.insert(0, str(SIDECAR_DIR))

import main as sidecar_main  # noqa: E402
import notice_gen  # noqa: E402


def _make_sample_png(path: Path) -> str:
    img = Image.new("RGB", (320, 180), color=(24, 34, 56))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    raw = buf.getvalue()
    path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()


def test_section_o_renders_docx_and_pdf_with_draft_watermark_and_missing_markers(tmp_path):
    shot_path = tmp_path / "page.png"
    shot_sha = _make_sample_png(shot_path)

    rec = {
        "capture_id": "a" * 32,
        "case_id": "case-o-1",
        "initial_url": "http://fake-ebill.test/pay",
        "final_url": "http://fake-ebill.test/checkout",
        "redirect_chain": ["http://fake-ebill.test/pay", "http://fake-ebill.test/checkout"],
        "http_status": 200,
        "timestamp_utc": "2026-12-18T06:00:00+00:00",
        "outcome": "Success",
        "page_title": "Synthetic Utility Bill",
        "screenshot_path": str(shot_path),
        "screenshot_sha256": shot_sha,
        "domain": "fake-ebill.test",
        "ip_addresses": [],
        "payment": {"methods": ["UPI"], "upi_ids": ["pay@okaxis"]},
    }

    req = {
        "case_id": "case-o-1",
        "complaint_id": "TN-NCRP-2026-7901",
        "human_verified": True,
        "classification": "Impersonation",
        "website_type": "Fake Government",
        "reviewer_name": "Investigating Officer",
        "reviewer_remarks": "Confirmed electricity utility impersonation on captured screenshot",
        "unlawful_act": "Confirmed electricity utility impersonation collecting unauthorised UPI fees",
        "legal_provision": "",  # Intentionally blank: must NOT invent sections
        "intermediary_name": "",
        "intermediary_email": "",
        "compliance_window_hours": "",
        "officer_name": "Cyber Wing Supervisor",
        "officer_rank": "Deputy Inspector General of Police",
        "officer_designation": "Supervisor — Cyber Crime Wing",
        "confirmed_red_flags": ["[Payment] Mismatched UPI ID"],
        "supporting_evidence": ["page.png SHA-256 verified"],
    }

    res = notice_gen.generate(rec, req, output_dir=tmp_path / "notices")

    assert res["status"] == "DRAFT_UNSIGNED"
    assert res["watermarked_draft"] is True
    assert res["auto_sent"] is False
    assert res["template_used"] == "SECTION_79_TEMPLATE.md"
    assert "fraud.legal_provisions" in res["missing_fields"]
    assert "intermediary.name" in res["missing_fields"]
    assert "notice.compliance_window_hours" in res["missing_fields"]

    pdf_path = Path(res["pdf_path"])
    docx_path = Path(res["docx_path"])
    assert pdf_path.is_file()
    assert docx_path.is_file()
    assert hashlib.sha256(pdf_path.read_bytes()).hexdigest() == res["pdf_sha256"]
    assert hashlib.sha256(docx_path.read_bytes()).hexdigest() == res["docx_sha256"]
    assert "DRAFT_" in docx_path.name and "DRAFT_" in pdf_path.name

    doc = Document(str(docx_path))
    header_txt = doc.sections[0].header.paragraphs[0].text
    body_txt = "\n".join(p.text for p in doc.paragraphs)
    assert "DRAFT" in header_txt
    assert "DRAFT ONLY" in body_txt
    assert "[MISSING: fraud.legal_provisions]" in body_txt
    assert "[MISSING: intermediary.name]" in body_txt
    assert "[Payment] Mismatched UPI ID" in body_txt
    assert "66D" not in body_txt  # zero invented statutory citations


def test_section_o_gates_and_category_template_endpoint(tmp_path, monkeypatch):
    monkeypatch.setenv("KAVALAN_SIDECAR_TOKEN", "fixture-local-only")
    monkeypatch.setattr(sidecar_main.cap, "DATA_DIR", tmp_path)
    client = TestClient(sidecar_main.app, headers={"X-Kavalan-Token":"fixture-local-only"}, base_url="http://127.0.0.1")

    base_payload = {
        "complaint_id": "TN-NCRP-2026-7902",
        "human_verified": True,
        "classification": "Crypto Scam",
        "reviewer_name": "Cyber Wing Supervisor",
        "reviewer_remarks": "Verified synthetic crypto scam site",
        "unlawful_act": "Verified synthetic crypto investment lure",
        "officer_name": "Cyber Wing Supervisor",
        "officer_rank": "Deputy Inspector General of Police",
        "officer_designation": "DIG Cyber Crime Wing",
        "confirmed_red_flags": ["[Payment] Crypto-only settlement"],
        "template_body": "# CATEGORY TEMPLATE: CRYPTO\nRef {{complaint.id}} | Domain {{target.domain}} | Act {{fraud.category}} | Sec {{fraud.legal_provisions}}",
        "verified_record": {
            "capture_id": "b" * 32,
            "initial_url": "https://crypto-lure.test",
            "final_url": "https://crypto-lure.test",
            "redirect_chain": ["https://crypto-lure.test"],
            "timestamp_utc": "2026-12-18T06:00:00+00:00",
            "outcome": "Success",
            "domain": "crypto-lure.test",
            "ip_addresses": ["198.51.100.88"],
            "payment": {"methods": ["Crypto"], "upi_ids": []},
        },
    }

    # Unverified must be rejected (H1)
    bad_unverified = {**base_payload, "human_verified": False}
    r1 = client.post("/notice", json=bad_unverified)
    assert r1.status_code == 422

    # Insufficient rank must be rejected (H5)
    bad_rank = {**base_payload, "officer_rank": "Inspector of Police"}
    r2 = client.post("/notice", json=bad_rank)
    assert r2.status_code == 422

    # Approved custom category template succeeds
    r3 = client.post("/notice", json=base_payload)
    assert r3.status_code == 200
    data = r3.json()
    assert data["template_used"] == "user_approved_category_template"
    assert data["auto_sent"] is False
    assert data["watermarked_draft"] is True
    assert "fraud.legal_provisions" in data["missing_fields"]
