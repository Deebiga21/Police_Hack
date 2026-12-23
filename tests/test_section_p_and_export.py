"""Section P & Expected Output tests: SQLite monitoring/template tables and genuine 24-column OOXML XLSX export."""
import re
import sqlite3
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
SIDECAR_DIR = ROOT / "sidecar"
sys.path.insert(0, str(SIDECAR_DIR))

import main as sidecar_main  # noqa: E402

EXPECTED_24_HEADERS = [
    "Complaint ID",
    "URL",
    "Final URL",
    "Domain",
    "Website Type",
    "Fraud Type",
    "Blacklist Status",
    "Blacklist Source",
    "Domain Age (days)",
    "Hosting / IP",
    "Payment Mode",
    "Gateway",
    "Anonymous Transfer",
    "Suspicious Payment",
    "Payment Red Flags",
    "Website Red Flags",
    "Red-Flag %",
    "Risk Level",
    "AI Confidence",
    "Evidence Available",
    "Human Verification",
    "Remarks",
    "Recommended Action",
    "Capture Timestamp",
]


def test_schema_creates_monitoring_and_template_tables():
    schema_rs = (ROOT / "src-tauri" / "src" / "db" / "schema.rs").read_text(encoding="utf-8")
    match = re.search(r'execute_batch\(\s*r#"([\s\S]*?)"#,?\s*\)', schema_rs)
    assert match is not None
    conn = sqlite3.connect(":memory:")
    conn.executescript(match.group(1))

    tables = {
        row[0]
        for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    assert {
        "cases",
        "evidence_files",
        "audit_log",
        "notice_templates",
        "monitoring_approvals",
        "monitoring_alerts",
        "monitoring_history",
    } <= tables

    conn.execute(
        "INSERT INTO cases (id, complaint_id, raw_url, final_url, domain, indicators, capture, domain_intel, payment_intel, website_risk, verification) "
        "VALUES ('c-mon', 'TN-MON-1', 'https://mon.test', 'https://mon.test', 'mon.test', '{}', '{}', '{}', '{}', '{}', '{}')"
    )
    conn.execute(
        "INSERT INTO monitoring_approvals (id, case_id, url, domain, interval_minutes, approved_by) "
        "VALUES ('ap-1', 'c-mon', 'https://mon.test', 'mon.test', 30, 'officer-io')"
    )
    conn.execute(
        "INSERT INTO monitoring_alerts (id, approval_id, case_id, domain, url, dimension, previous_value, new_value, severity) "
        "VALUES ('al-1', 'ap-1', 'c-mon', 'mon.test', 'https://mon.test', 'IP', '198.51.100.1', '198.51.100.2', 'High')"
    )
    conn.execute(
        "INSERT INTO monitoring_history (id, approval_id, case_id, domain, url, availability, http_status, changes_detected, snapshot_json) "
        "VALUES ('h-1', 'ap-1', 'c-mon', 'mon.test', 'https://mon.test', 'Success', 200, 1, '{}')"
    )
    conn.close()


def test_sidecar_exports_valid_24_column_xlsx(tmp_path, monkeypatch):
    out_xlsx = tmp_path / "expected_output.xlsx"
    row = [
        "NCRP-2026-9001",
        "https://bill-scam.test/pay",
        "https://bill-scam.test/upi",
        "bill-scam.test",
        "Service Provider",
        "Phishing",
        "Reported",
        "I4C Local Feed",
        "4",
        "Synthetic Host / 198.51.100.42",
        "UPI, UPI QR",
        "Unverified Direct VPA",
        "Yes",
        "Yes",
        "Mismatched UPI IDs",
        "New Domain (<30d)",
        84.5,
        "Critical",
        91.0,
        "Screenshot+QR+Hashed Vault (SHA256: 9f86d081884c)",
        "Confirmed",
        "Verified fake utility portal",
        "Notice",
        "2026-12-18T06:30:00Z",
    ]
    assert len(row) == len(EXPECTED_24_HEADERS) == 24

    monkeypatch.setenv("KAVALAN_SIDECAR_TOKEN", "fixture-local-only")
    monkeypatch.setattr(sidecar_main.cap, "DATA_DIR", tmp_path)
    client = TestClient(sidecar_main.app, headers={"X-Kavalan-Token":"fixture-local-only"}, base_url="http://127.0.0.1")
    resp = client.post(
        "/export/xlsx",
        json={
            "file_path": str(out_xlsx),
            "sheet_name": "ExpectedOutput",
            "headers": EXPECTED_24_HEADERS,
            "rows": [row],
        },
    )
    assert resp.status_code == 200
    assert out_xlsx.is_file()

    with zipfile.ZipFile(out_xlsx, "r") as zf:
        names = set(zf.namelist())
        assert "[Content_Types].xml" in names
        assert "xl/workbook.xml" in names
        assert "xl/worksheets/sheet1.xml" in names
        sheet_xml = zf.read("xl/worksheets/sheet1.xml")

    root = ET.fromstring(sheet_xml)
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    rows_el = root.findall(".//s:sheetData/s:row", ns)
    assert len(rows_el) == 2
    header_cells = rows_el[0].findall("s:c", ns)
    data_cells = rows_el[1].findall("s:c", ns)
    assert len(header_cells) == 24
    assert len(data_cells) == 24
    assert header_cells[0].findtext(".//s:t", namespaces=ns) == "Complaint ID"
    assert header_cells[23].findtext(".//s:t", namespaces=ns) == "Capture Timestamp"
    assert data_cells[0].findtext(".//s:t", namespaces=ns) == "NCRP-2026-9001"
