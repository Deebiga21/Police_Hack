"""Section N verification tests: HTML metadata, multi-file SHA-256 hashing, manifest, and SQLite immutability."""
import asyncio
import hashlib
import http.server
import re
import sqlite3
import sys
import threading
from pathlib import Path

import pytest
from reportlab.graphics import renderSVG
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing

ROOT = Path(__file__).resolve().parent.parent
SIDECAR_DIR = ROOT / "sidecar"
sys.path.insert(0, str(SIDECAR_DIR))

import capture as cap  # noqa: E402


def _qr_svg(payload: str, size: int = 180) -> str:
    widget = QrCodeWidget(payload)
    bounds = widget.getBounds()
    w = bounds[2] - bounds[0]
    h = bounds[3] - bounds[1]
    d = Drawing(size, size, transform=[size / w, 0, 0, size / h, 0, 0])
    d.add(widget)
    return renderSVG.drawToString(d)


class _EvidenceHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def do_GET(self):
        if self.path == "/evidence-site":
            qr_svg = _qr_svg("upi://pay?pa=evidence@ybl&pn=VerifyDesk")
            html = (
                "<!doctype html><html lang='en-IN'><head>"
                "<title>Synthetic Evidence Portal</title>"
                "<meta name='description' content='Synthetic utility payment fixture'/>"
                "<meta name='keywords' content='bill,upi,synthetic'/>"
                "<meta name='generator' content='TestGen 2.0'/>"
                "<meta property='og:title' content='OG Synthetic Portal'/>"
                "<meta property='og:site_name' content='SyntheticPay'/>"
                "<link rel='canonical' href='http://127.0.0.1/canonical-portal'/>"
                "</head><body style='background:#fff;color:#111;'>"
                "<h1>Evidence Verification Page</h1>"
                "<p>Send Rs. 1500 to evidence@ybl</p>"
                f"{qr_svg}"
                "<form action='/submit-claim' method='post'><input name='user'/></form>"
                "</body></html>"
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)
        else:
            self.send_response(404)
            self.end_headers()


@pytest.fixture()
def evidence_server():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _EvidenceHandler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        srv.shutdown()
        srv.server_close()


def test_capture_extracts_html_metadata_and_hashes_all_files(evidence_server, monkeypatch, tmp_path):
    monkeypatch.setenv("KAVALAN_TEST_ALLOW_LOOPBACK", "1")
    monkeypatch.setattr(cap, "DATA_DIR", tmp_path)

    rec = asyncio.run(cap.capture(f"{evidence_server}/evidence-site"))

    assert rec["outcome"] == "Success"
    assert rec["intelligence_source"]
    meta = rec["html_metadata"]
    assert meta["lang"] == "en-IN"
    assert meta["meta_description"] == "Synthetic utility payment fixture"
    assert meta["meta_keywords"] == "bill,upi,synthetic"
    assert meta["generator"] == "TestGen 2.0"
    assert meta["og_title"] == "OG Synthetic Portal"
    assert meta["og_site_name"] == "SyntheticPay"
    assert meta["canonical_url"] == "http://127.0.0.1/canonical-portal"
    assert "/submit-claim" in meta["form_actions"]

    assert rec["screenshot_path"]
    assert rec["qr_image_path"]
    assert rec["qr_image_sha256"]

    kinds = {f["file_kind"]: f for f in rec["file_hashes"]}
    assert set(kinds.keys()) >= {"screenshot", "qr_image", "capture_record"}

    for kind, item in kinds.items():
        p = Path(item["file_path"])
        assert p.is_file(), f"Missing file for {kind}: {p}"
        actual = hashlib.sha256(p.read_bytes()).hexdigest()
        assert actual == item["sha256"], f"SHA-256 mismatch for {kind}"
        assert item["size_bytes"] == p.stat().st_size

    folder = Path(rec["screenshot_path"]).parent
    manifest = folder / "manifest.sha256"
    assert manifest.is_file()
    manifest_text = manifest.read_text(encoding="utf-8")
    assert f"{kinds['screenshot']['sha256']}  page.png" in manifest_text
    assert f"{kinds['qr_image']['sha256']}  qr.png" in manifest_text
    assert f"{kinds['capture_record']['sha256']}  record.json" in manifest_text


def test_schema_evidence_files_and_audit_log_are_immutable():
    schema_rs = (ROOT / "src-tauri" / "src" / "db" / "schema.rs").read_text(encoding="utf-8")
    match = re.search(r'execute_batch\(\s*r#"([\s\S]*?)"#,?\s*\)', schema_rs)
    assert match is not None, "Could not locate SQL batch in schema.rs"
    ddl = match.group(1)

    conn = sqlite3.connect(":memory:")
    conn.executescript(ddl)

    conn.execute(
        "INSERT INTO cases (id, complaint_id, raw_url, final_url, domain, indicators, capture, domain_intel, payment_intel, website_risk, verification) "
        "VALUES (?, ?, ?, ?, ?, '{}', '{}', '{}', '{}', '{}', '{}')",
        ("c1", "TN-1", "https://a.test", "https://a.test", "a.test"),
    )
    conn.execute(
        "INSERT INTO evidence_files (id, case_id, file_kind, file_path, sha256, size_bytes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
        ("ef1", "c1", "screenshot", "page.png", "abc123", 1024, "officer-io"),
    )
    conn.execute(
        "INSERT INTO audit_log (case_id, action, previous_hash, row_hash, payload) VALUES (?, ?, ?, ?, ?)",
        ("c1", "capture_evidence", None, "hash1", "{}"),
    )

    with pytest.raises(sqlite3.DatabaseError, match="write-once"):
        conn.execute("UPDATE evidence_files SET sha256 = 'tampered' WHERE id = 'ef1'")

    with pytest.raises(sqlite3.DatabaseError, match="write-once"):
        conn.execute("DELETE FROM evidence_files WHERE id = 'ef1'")

    with pytest.raises(sqlite3.DatabaseError, match="append-only"):
        conn.execute("UPDATE audit_log SET payload = '{}' WHERE id = 1")

    with pytest.raises(sqlite3.DatabaseError, match="append-only"):
        conn.execute("DELETE FROM audit_log WHERE id = 1")

    conn.close()
