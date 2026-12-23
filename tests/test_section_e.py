"""Section E verification tests (mocked TLS cert metadata & local SSRF checks, no real external lookups)."""
import asyncio
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

SIDECAR_DIR = Path(__file__).resolve().parent.parent / "sidecar"
sys.path.insert(0, str(SIDECAR_DIR))

import main as sidecar_main  # noqa: E402
import tls_probe  # noqa: E402


def test_tls_endpoint_blocks_private_ip_and_localhost(monkeypatch):
    monkeypatch.delenv("KAVALAN_ALLOW_PRIVATE", raising=False)
    monkeypatch.delenv("KAVALAN_TEST_ALLOW_LOOPBACK", raising=False)
    monkeypatch.setenv("KAVALAN_SIDECAR_TOKEN", "fixture-local-only")
    client = TestClient(sidecar_main.app, headers={"X-Kavalan-Token":"fixture-local-only"}, base_url="http://127.0.0.1")

    for target in ("127.0.0.1", "localhost", "192.168.1.1", "10.0.0.1", "169.254.169.254"):
        resp = client.post("/tls", json={"domain": target})
        assert resp.status_code == 422


def test_tls_cert_metadata_extraction_and_missing_fields():
    result = {
        "domain": "suspect.test",
        "ssl_issuer": None,
        "ssl_subject": None,
        "ssl_valid_from": None,
        "ssl_valid_to": None,
        "ssl_san": [],
        "verified": False,
        "error": None,
    }
    mock_cert = {
        "issuer": ((("countryName", "US"),), (("organizationName", "Let's Encrypt"),), (("commonName", "R10"),)),
        "subject": ((("commonName", "suspect.test"),),),
        "notBefore": "Dec  1 00:00:00 2026 GMT",
        "notAfter": "Mar  1 23:59:59 2027 GMT",
        "subjectAltName": (("DNS", "suspect.test"), ("DNS", "www.suspect.test")),
    }
    tls_probe._populate_from_cert_dict(result, mock_cert)
    assert "Let's Encrypt" in result["ssl_issuer"]
    assert result["ssl_subject"] == "commonName=suspect.test"
    assert result["ssl_valid_from"] == "Dec  1 00:00:00 2026 GMT"
    assert result["ssl_valid_to"] == "Mar  1 23:59:59 2027 GMT"
    assert result["ssl_san"] == ["suspect.test", "www.suspect.test"]

    # Missing cert never guesses
    empty_res = {
        "ssl_issuer": None,
        "ssl_subject": None,
        "ssl_valid_from": None,
        "ssl_valid_to": None,
        "ssl_san": [],
    }
    tls_probe._populate_from_cert_dict(empty_res, None)
    assert empty_res["ssl_issuer"] is None
    assert empty_res["ssl_valid_to"] is None


def test_tls_unreachable_domain_returns_none_without_guessing(monkeypatch):
    monkeypatch.delenv("KAVALAN_ALLOW_PRIVATE", raising=False)
    res = asyncio.run(tls_probe.inspect_tls("nonexistent-kavalan-tls.invalid"))
    assert res["ssl_issuer"] is None
    assert res["ssl_valid_to"] is None
    assert res["error"]
