"""Unit and integration tests for Kavalan Python sidecar."""
from __future__ import annotations

import asyncio
import os
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

os.environ.setdefault("KAVALAN_SIDECAR_TOKEN", "pytest-test-token")

SIDECAR_DIR = Path(__file__).resolve().parent.parent
if str(SIDECAR_DIR) not in sys.path:
    sys.path.insert(0, str(SIDECAR_DIR))

import board_agent  # noqa: E402
import main  # noqa: E402
from url_scorer import score_url  # noqa: E402

TEST_TOKEN = os.environ["KAVALAN_SIDECAR_TOKEN"]
client = TestClient(
    main.app,
    base_url="http://127.0.0.1:8765",
    headers={"X-Kavalan-Token": TEST_TOKEN},
)


def test_url_scorer_benign_vs_phishing():
    legit_urls = [
        "https://onlinesbi.sbi",
        "https://tnesevai.tn.gov.in/Citizen/PortalLogin.aspx",
        "https://cybercrime.gov.in",
        "https://www.hdfcbank.com",
        "https://www.hdfcbank.com/personal/ways-to-bank",
        "https://www.google.com",
        "https://en.wikipedia.org/wiki/Tamil_Nadu_Police",
        "https://www.bbc.com/news/world-asia-india",
    ]
    phish_urls = [
        "https://onlinesbi-india.com/",
        "https://tneb-ebill.in/",
        "http://sbi-kyc-update-verify.xyz/login?otp=1",
        "http://pm-kisan-yojana-claim.top/PMKisan_Update.apk",
        "http://45.142.212.99/hdfc/netbanking/verify",
        "https://onlinesbi.sbi.verify-account-now.icu/auth",
    ]

    for u in legit_urls:
        res = score_url(u)
        assert res["available"] is True
        assert res["ml_risk_score"] <= 25, f"False positive on legit URL {u}: {res}"

    for u in phish_urls:
        res = score_url(u)
        assert res["available"] is True
        assert res["ml_risk_score"] >= 75, f"Missed phishing URL {u}: {res}"

    # Verify strict scheme invariance (no Kaggle http(s):// leakage)
    assert score_url("https://en.wikipedia.org/wiki/Tamil_Nadu_Police") == score_url(
        "en.wikipedia.org/wiki/Tamil_Nadu_Police"
    )


def test_url_scorer_empty_input():
    res = score_url("")
    assert res["available"] is False
    assert res["ml_risk_score"] is None


def test_board_agent_config_and_rule_fallback():
    assert board_agent.OLLAMA_MODEL == "qwen3:8b-8k"
    sample_analysis = {
        "initial_url": "http://sbi-kyc-update-verify.xyz/login?otp=1",
        "input": {
            "normalized_url": "http://sbi-kyc-update-verify.xyz/login?otp=1",
            "defanged": "hxxp://sbi-kyc-update-verify[.]xyz/login?otp=1",
        },
        "capture": {
            "status": "FAILED",
            "http_status": None,
            "text_excerpt": "Verify SBI KYC immediately via OTP",
        },
        "dns": {"a": []},
        "whois": {},
        "tls": {},
        "payment_intel": {"upi_ids": []},
    }
    board = asyncio.run(board_agent.build_board(sample_analysis, use_llm=False))
    assert board["assessment_status"] == "SYSTEM_ASSESSMENT_NOT_VERIFIED"
    assert board["source"] == "RULE"
    assert board["ml_assessment"]["available"] is True
    assert board["ml_risk_score"] >= 80


def test_health_endpoint():
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["contract_version"] == main.CONTRACT_VERSION
    assert data["template_loaded"] is True


def test_analyze_url_endpoint_with_mocked_capture():
    fake_analysis = {
        "initial_url": "http://sbi-kyc-update-verify.xyz/login?otp=1",
        "input": {
            "normalized_url": "http://sbi-kyc-update-verify.xyz/login?otp=1",
            "defanged": "hxxp://sbi-kyc-update-verify[.]xyz/login?otp=1",
        },
        "capture": {
            "status": "Success",
            "http_status": 200,
            "text_excerpt": "Update SBI KYC and enter OTP",
        },
        "dns": {"a": ["203.0.113.10"]},
        "whois": {"domain_age_days": 3, "registrar": "TestReg"},
        "tls": {},
        "payment_intel": {"upi_ids": ["scam@upi"]},
    }
    with patch.object(main.cap, "analyze", new=AsyncMock(return_value=fake_analysis)):
        resp = client.post(
            "/analyze-url",
            json={"url": "http://sbi-kyc-update-verify.xyz/login?otp=1", "use_llm": False},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["schema_version"] == "board-1.0"
    assert data["ml_assessment"]["available"] is True
    assert data["ml_risk_score"] >= 80
    assert "analysis" in data


def test_notice_contract_enforces_h1_and_renders_docx(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("KAVALAN_EXTRA_ALLOWED_DIR", str(tmp_path))
    unconfirmed_case = {
        "id": "case-test-1",
        "complaint_id": "TN-NCRP-2026-00001",
        "raw_url": "http://sbi-kyc-update-verify.xyz/login?otp=1",
        "final_url": "http://sbi-kyc-update-verify.xyz/login?otp=1",
        "domain": "sbi-kyc-update-verify.xyz",
        "capture": {"http_status": 200, "page_title": "SBI KYC"},
        "domain_intel": {"resolved_ips": ["203.0.113.10"]},
        "website_risk": {"fraud_type": "Phishing"},
        "verification": {"status": "Pending", "reviewer_remarks": "Not yet"},
    }
    r1 = client.post(
        "/notice",
        json={"case": unconfirmed_case, "format": "docx", "output_dir": str(tmp_path)},
    )
    assert r1.status_code == 400

    confirmed_case = {
        **unconfirmed_case,
        "verification": {
            "status": "Confirmed",
            "verified_category": "Phishing",
            "reviewer_remarks": "Confirmed phishing impersonation.",
        },
    }
    r2 = client.post(
        "/notice",
        json={"case": confirmed_case, "format": "docx", "output_dir": str(tmp_path)},
    )
    assert r2.status_code == 200
    out = r2.json()
    assert out["file_path"]
    assert Path(out["file_path"]).is_file()


def test_sidecar_token_auth_is_fail_closed(monkeypatch):
    unauth_client = TestClient(main.app, base_url="http://127.0.0.1:8765")

    monkeypatch.setenv("KAVALAN_SIDECAR_TOKEN", "secret-demo-token")
    assert unauth_client.get("/health").status_code == 401
    assert unauth_client.get("/health", headers={"X-Kavalan-Token": "wrong"}).status_code == 401
    assert unauth_client.get("/health", headers={"X-Kavalan-Token": "secret-demo-token"}).status_code == 200

    # Even when KAVALAN_SIDECAR_TOKEN is unset, sidecar must fail closed using runtime token
    monkeypatch.delenv("KAVALAN_SIDECAR_TOKEN", raising=False)
    assert unauth_client.get("/health").status_code == 401


def test_post_notice_tampered_screenshot_returns_error(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("KAVALAN_EXTRA_ALLOWED_DIR", str(tmp_path))
    shot = tmp_path / "evidence.png"
    shot.write_bytes(b"original-screenshot-bytes")
    bad_hash = "0" * 64

    tampered_case = {
        "id": "case-tamper-1",
        "complaint_id": "TN-NCRP-2026-00099",
        "raw_url": "http://sbi-kyc-update-verify.xyz/login?otp=1",
        "final_url": "http://sbi-kyc-update-verify.xyz/login?otp=1",
        "domain": "sbi-kyc-update-verify.xyz",
        "capture": {
            "http_status": 200,
            "page_title": "SBI KYC",
            "screenshot_path": str(shot),
            "screenshot_sha256": bad_hash,
            "captured_at": "2026-12-18T07:00:00Z",
        },
        "domain_intel": {"resolved_ips": ["203.0.113.10"]},
        "website_risk": {"fraud_type": "Phishing"},
        "verification": {
            "status": "Confirmed",
            "verified_category": "Phishing",
            "reviewer_remarks": "Confirmed phishing.",
            "screenshot_sha256_echo": bad_hash,
        },
    }
    resp = client.post(
        "/notice",
        json={"case": tampered_case, "format": "docx", "output_dir": str(tmp_path)},
    )
    assert resp.status_code == 422
    body = resp.json()
    assert body["error"]["code"] == "EVIDENCE_HASH_MISMATCH"


def test_capture_endpoint_contract_shape():
    fake_rec = {
        "outcome": "Success",
        "http_status": 200,
        "screenshot_path": None,
        "screenshot_sha256": None,
        "page_title": "Fake Bank",
        "text_excerpt": "Enter UPI PIN",
        "captured_at": "2026-12-18T07:00:00Z",
        "qr_image_path": None,
        "payment": {
            "methods": ["UPI"],
            "gateway_domain": None,
            "upi_ids": ["scam@upi"],
            "red_flags": ["Direct UPI collection with no recognised payment gateway"],
        },
    }
    with patch.object(main.cap, "capture", new=AsyncMock(return_value=fake_rec)):
        resp = client.post("/capture", json={"url": "https://example.com"})
    assert resp.status_code == 200
    data = resp.json()
    assert set(data.keys()) == {"capture", "payment_intel", "visible_text_excerpt"}
    assert data["capture"]["status"] == "Success"
    assert data["payment_intel"]["upi_ids"] == ["scam@upi"]


def test_export_xlsx_creates_valid_ooxml_workbook_and_neutralizes_formulas(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("KAVALAN_EXTRA_ALLOWED_DIR", str(tmp_path))
    out_file = tmp_path / "report.xlsx"
    headers = ["Complaint ID", "URL", "Risk Level", "Red-Flag %"]
    rows = [["=CMD|' /C calc'!A0", "http://phish.test", "High", 75.0]]
    resp = client.post(
        "/export/xlsx",
        json={
            "file_path": str(out_file),
            "sheet_name": "KavalanReport",
            "headers": headers,
            "rows": rows,
        },
    )
    assert resp.status_code == 200
    assert out_file.is_file()
    with zipfile.ZipFile(out_file, "r") as zf:
        assert "xl/workbook.xml" in zf.namelist()
        assert "xl/worksheets/sheet1.xml" in zf.namelist()
        xml_root = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
        text_nodes = [el.text for el in xml_root.iter() if el.text]
        assert "Complaint ID" in text_nodes
        assert "'=CMD|' /C calc'!A0" in text_nodes


def test_export_xlsx_blocks_path_outside_allowed_roots(tmp_path: Path):
    forbidden_file = tmp_path / "escape.xlsx"
    resp = client.post(
        "/export/xlsx",
        json={
            "file_path": str(forbidden_file),
            "sheet_name": "KavalanReport",
            "headers": ["A"],
            "rows": [["B"]],
        },
    )
    assert resp.status_code == 403


def test_tls_endpoint_rejects_loopback():
    resp = client.post("/tls", json={"domain": "127.0.0.1", "port": 443})
    assert resp.status_code == 422
