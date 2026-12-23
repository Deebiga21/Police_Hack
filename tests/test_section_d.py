"""Section D verification tests against local fake pages (never live fraud URLs)."""
import asyncio
import hashlib
import http.server
import sys
import threading
import time
from pathlib import Path

import pytest

SIDECAR_DIR = Path(__file__).resolve().parent.parent / "sidecar"
sys.path.insert(0, str(SIDECAR_DIR))

import capture as cap  # noqa: E402


class _FakePagesHandler(http.server.BaseHTTPRequestHandler):
    post_hits: list[str] = []

    def log_message(self, format, *args):
        return

    def _html(self, status: int, html: str):
        body = html.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        port = self.server.server_address[1]
        if self.path == "/hop1":
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{port}/full-scam")
            self.end_headers()
            return

        if self.path == "/full-scam":
            self._html(
                200,
                "<!doctype html><html><head><title>Quick KYC Bonus</title></head><body>"
                "<h1>Act now! Guaranteed returns 200% daily</h1>"
                "<p>Contact support: help@scam-portal.example or +91 9876543210</p>"
                "<a href='https://t.me/quick_bonus_help'>Telegram</a> "
                "<a href='https://wa.me/919876543210'>WhatsApp</a>"
                "<form method='POST' action='/submit-login'>"
                "<input type='text' name='user'><input type='password' name='pass'>"
                "<button type='submit'>Sign In</button></form>"
                "<form method='POST' action='/submit-reg'>"
                "<input type='text' name='fullname'><input type='email' name='email'>"
                "<input type='password' name='pw1'><input type='password' name='confirm_pw'>"
                "<button type='submit'>Register</button></form>"
                "<form method='POST' action='/submit-pay'>"
                "<input autocomplete='cc-number' name='cardnum'>"
                "<p>Pay to scammer@okaxis</p>"
                "<button type='submit'>Pay Now</button></form>"
                "</body></html>",
            )
            return

        if self.path == "/not-found":
            self._html(404, "<html><body><h1>404 Page Not Found</h1></body></html>")
            return
        if self.path == "/login-wall":
            self._html(401, "<html><body><p>Authentication required. Log in to continue.</p></body></html>")
            return
        if self.path == "/private-profile":
            self._html(200, "<html><body><p>This account is private. Followers only.</p></body></html>")
            return
        if self.path == "/suspended":
            self._html(200, "<html><body><p>This account has been suspended for policy violations.</p></body></html>")
            return
        if self.path == "/forbidden":
            self._html(403, "<html><body><p>403 Forbidden - Access Denied</p></body></html>")
            return
        if self.path == "/captcha":
            self._html(200, "<html><body><p>Verify that you are a human. Complete the CAPTCHA.</p></body></html>")
            return
        if self.path == "/geo-blocked":
            self._html(451, "<html><body><p>This content is not available in your country.</p></body></html>")
            return
        if self.path == "/domain-expired":
            self._html(200, "<html><body><p>This domain has expired on 2026-01-01. Pending renewal.</p></body></html>")
            return
        if self.path == "/slow":
            time.sleep(3.5)
            self._html(200, "<html><body><p>Too slow</p></body></html>")
            return

        self._html(404, "<html><body>Not found</body></html>")

    def do_POST(self):
        self.__class__.post_hits.append(self.path)
        self._html(200, "ok")


@pytest.fixture()
def fake_site():
    _FakePagesHandler.post_hits.clear()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _FakePagesHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{port}", _FakePagesHandler.post_hits
    finally:
        server.shutdown()
        server.server_close()


def test_section_d_evidence_redirect_forms_contacts_and_claims(monkeypatch, tmp_path, fake_site):
    base_url, post_hits = fake_site
    monkeypatch.setenv("KAVALAN_TEST_ALLOW_LOOPBACK", "1")
    monkeypatch.setattr(cap, "DATA_DIR", tmp_path)

    rec = asyncio.run(cap.capture(f"{base_url}/hop1"))
    assert rec["outcome"] == "Success"
    assert rec["initial_url"] == f"{base_url}/hop1"
    assert rec["final_url"] == f"{base_url}/full-scam"
    assert f"{base_url}/hop1" in rec["redirect_chain"]
    assert f"{base_url}/full-scam" in rec["redirect_chain"]
    assert rec["http_status"] == 200
    assert rec["timestamp_utc"]
    assert rec["page_title"] == "Quick KYC Bonus"

    shot_path = Path(rec["screenshot_path"])
    assert shot_path.is_file()
    assert hashlib.sha256(shot_path.read_bytes()).hexdigest() == rec["screenshot_sha256"]

    signals = rec["signals"]
    assert signals["has_login_form"] is True
    assert signals["has_registration_form"] is True
    assert signals["has_payment_page"] is True
    assert "help@scam-portal.example" in signals["contacts"]["emails"]
    assert any("9876543210" in p for p in signals["contacts"]["phones"])
    assert "quick_bonus_help" in signals["contacts"]["telegram"]
    assert "919876543210" in signals["contacts"]["whatsapp"]
    assert len(signals["suspicious_claims"]) >= 2

    # Passive rule: no form submissions or POSTs allowed
    assert post_hits == []


@pytest.mark.parametrize(
    ("path", "expected_outcome"),
    [
        ("/not-found", "Page Unavailable"),
        ("/login-wall", "Login Required"),
        ("/private-profile", "Private Profile"),
        ("/suspended", "Suspended"),
        ("/forbidden", "Access Denied"),
        ("/captcha", "CAPTCHA"),
        ("/geo-blocked", "Geo-blocked"),
        ("/domain-expired", "Domain Expired"),
    ],
)
def test_section_d_failure_taxonomy(monkeypatch, tmp_path, fake_site, path, expected_outcome):
    base_url, _ = fake_site
    monkeypatch.setenv("KAVALAN_TEST_ALLOW_LOOPBACK", "1")
    monkeypatch.setattr(cap, "DATA_DIR", tmp_path)

    rec = asyncio.run(cap.capture(f"{base_url}{path}"))
    assert rec["outcome"] == expected_outcome


def test_section_d_timeout_and_dns_failure(monkeypatch, tmp_path, fake_site):
    base_url, _ = fake_site
    monkeypatch.setenv("KAVALAN_TEST_ALLOW_LOOPBACK", "1")
    monkeypatch.setattr(cap, "DATA_DIR", tmp_path)

    timeout_rec = asyncio.run(cap.capture(f"{base_url}/slow", timeout_ms=1200))
    assert timeout_rec["outcome"] == "Timeout"

    dns_rec = asyncio.run(cap.capture("http://nonexistent-kavalan-section-d.invalid/"))
    assert dns_rec["outcome"] == "DNS Failure"
