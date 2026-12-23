"""Unit and integration tests for Kavalan Python sidecar."""
from __future__ import annotations

import asyncio
import hashlib
from PIL import Image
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


def test_notice_contract_enforces_gates_and_renders_docx_and_pdf(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("KAVALAN_EXTRA_ALLOWED_DIR", str(tmp_path))
    unconfirmed_case = {
        "id": "case-test-1",
        "complaint_id": "TN-NCRP-2026-00001",
        "raw_url": "http://fixture.test/",
        "final_url": "http://fixture.test/",
        "domain": "fixture.test",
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

    shot = tmp_path / "test.png"
    Image.new("RGB", (24, 24), "white").save(shot)
    sha = hashlib.sha256(shot.read_bytes()).hexdigest()
    confirmed_case = {
        **unconfirmed_case,
        "verification": {
            "status": "Confirmed",
            "verified_category": "Phishing",
            "reviewer_remarks": "Confirmed phishing impersonation.",
        },
    }
    payload = {"case": confirmed_case, "format": "docx", "output_dir": str(tmp_path)}
    assert client.post("/notice", json=payload).status_code == 400
    confirmed_case["capture"].update(status="Success", screenshot_path=str(shot), screenshot_sha256=sha)
    confirmed_case["verification"].update(screenshot_viewed=True, capture_id="test", screenshot_sha256_echo=sha)
    assert client.post("/notice", json=payload).status_code == 400
    payload["issuing_officer"] = {"name": "Synthetic issuer", "rank_code": "SP"}
    assert client.post("/notice", json=payload).status_code == 400
    payload["issuing_officer"]["rank_code"] = "DIG"
    for fmt in ("docx", "pdf"):
        payload["format"] = fmt
        result = client.post("/notice", json=payload)
        assert result.status_code == 200, result.text
        path = Path(result.json()["file_path"])
        if fmt == "pdf":
            assert path.read_bytes().startswith(b"%PDF-")
        else:
            with zipfile.ZipFile(path) as doc:
                xml = doc.read("word/document.xml")
                assert b"Phishing" in xml and b"{{" not in xml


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
        "raw_url": "http://fixture.test/",
        "final_url": "http://fixture.test/",
        "domain": "fixture.test",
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
    tampered_case["capture"]["status"] = "Success"
    tampered_case["verification"].update(screenshot_viewed=True, capture_id="test")
    resp = client.post(
        "/notice",
        json={"issuing_officer": {"name": "Synthetic issuer", "rank_code": "DIG"}, "case": tampered_case, "format": "docx", "output_dir": str(tmp_path)},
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


def test_payment_intel_discovers_gateways_and_candidate_links_passively():
    import capture as cap

    res = cap.payment_intel(
        text="Upgrade to premium today.",
        hosts={"example.test", "checkout.razorpay.com"},
        has_card_field=False,
        qr_payloads=[],
        links=[
            "https://example.test/",
            "https://example.test/pricing",
            "https://pay.google.com/payments/home",
            "https://example.test/about",
        ],
        url="https://example.test/",
    )
    assert res["gateway_domain"] in ("checkout.razorpay.com", "razorpay.com", "pay.google.com")
    assert "Gateway" in res["methods"]
    assert "https://example.test/pricing" in res["candidate_payment_links"]
    assert "https://pay.google.com/payments/home" in res["candidate_payment_links"]
    assert "https://example.test/about" not in res["candidate_payment_links"]

def test_local_capture_evidence_and_passive_guard(tmp_path: Path, monkeypatch):
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from threading import Thread

    received = []

    class Fixture(BaseHTTPRequestHandler):
        def do_GET(self):
            received.append(self.command)
            if self.path == "/start":
                self.send_response(302)
                self.send_header("Location", "/evidence")
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b"""<title>Synthetic shop</title>Pay via UPI qa@upi
                <script>fetch('/blocked', {method:'POST'}).catch(()=>{})</script>""")

        def do_POST(self):
            received.append(self.command)
            self.send_error(405)

    monkeypatch.setattr(main.cap, "DATA_DIR", tmp_path)
    monkeypatch.setenv("KAVALAN_TEST_ALLOW_LOOPBACK", "1")
    with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            url = f"http://127.0.0.1:{server.server_port}/start"
            # Local browser, deterministic infrastructure responses. Never query public resolvers.
            monkeypatch.setattr(main.cap, "resolve_dns", lambda _: {"a": ["192.0.2.4"], "ns": ["ns.test"]})
            monkeypatch.setattr(main.cap, "lookup_whois", lambda _: {"registrar": "Synthetic Registrar", "domain_age_days": 2})
            monkeypatch.setattr(main.cap, "inspect_tls", lambda *_: {"issuer_org": "Synthetic issuer"})
            response = client.post("/analyze-url", json={"url": url, "use_llm": False})
            assert response.status_code == 200, response.text
            result = response.json()
            assert result["analysis"]["dns"]["a"] == ["192.0.2.4"]
            assert result["analysis"]["whois"]["domain_age_days"] == 2
            assert result["analysis"]["tls"]["issuer_org"] == "Synthetic issuer"
            rec = result["analysis"]["capture"]
            assert result["contract_capture"]["capture"]["screenshot_sha256"] == rec["screenshot_sha256"]
        finally:
            server.shutdown()
            worker.join()
    assert rec["http_status"] == 200 and rec["final_url"].endswith("/evidence")
    assert rec["page_title"] == "Synthetic shop"
    assert "UPI" in rec["payment"]["methods"]
    assert "POST" not in received
    assert any(item["method"] == "POST" for item in rec["passive_guard"]["blocked_requests"])
    shot = Path(rec["screenshot_path"])
    assert hashlib.sha256(shot.read_bytes()).hexdigest() == rec["screenshot_sha256"]
    assert hashlib.sha256(shot.with_name("page.html").read_bytes()).hexdigest() == rec["html_sha256"]

def test_payment_review_distinguishes_handles_from_display_names():
    import capture as cap
    from main import _map_capture_to_contract
    def analyse(qr):
        pay = cap.payment_intel("NEFT net banking wallet", [], False, [qr], ["http://other.test/pay"], "https://shop.test")
        return _map_capture_to_contract({"payment": pay})["payment_intel"]
    result = analyse("upi://pay?pa=sample@upi")
    assert not result["beneficiary_visible"]
    assert {"NEFT", "Wallet", "Net Banking"} <= set(result["modes"])
    flags = result["payment_red_flags"]
    assert {"P13", "P16"} <= {f["code"] for f in flags}
    assert result["payment_risk_score"] == min(100, sum(f["weight"] for f in flags))
    assert result["illegal_gateway_indicator"] == "Requires Verification"
    named = analyse("upi://pay?pa=sample@upi&pn=Test")
    assert named["beneficiary_visible"]
    assert "P13" not in [f["code"] for f in named["payment_red_flags"]]
