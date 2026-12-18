"""Passive TLS certificate inspection (read-only handshake, never sends application data)."""
import asyncio
import socket
import ssl
from typing import Any

import capture as cap


def _flatten_name(name_tuple: Any) -> str | None:
    if not name_tuple:
        return None
    parts = []
    for rdn in name_tuple:
        for k, v in rdn:
            parts.append(f"{k}={v}")
    return ", ".join(parts) if parts else None


def _inspect_tls_sync(domain: str, port: int = 443, timeout: float = 8.0) -> dict[str, Any]:
    clean = (domain or "").strip().rstrip(".")
    if not clean:
        raise ValueError("Empty domain")
    if not cap.is_public(clean):
        raise ValueError("Private, loopback and reserved addresses are refused")

    result: dict[str, Any] = {
        "domain": clean,
        "ssl_issuer": None,
        "ssl_subject": None,
        "ssl_valid_from": None,
        "ssl_valid_to": None,
        "ssl_san": [],
        "verified": False,
        "error": None,
    }

    # Try verified handshake first; if cert is expired/self-signed, fall back to unverified metadata read
    # using a temporary DER/PEM fetch so we still record accurate issuer and validity dates.
    try:
        ctx = ssl.create_default_context()
        with socket.create_connection((clean, port), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=clean) as ssock:
                cert = ssock.getpeercert()
                result["verified"] = True
                _populate_from_cert_dict(result, cert)
                return result
    except ssl.SSLCertVerificationError as e:
        result["error"] = str(e)
    except Exception as e:
        result["error"] = str(e)
        return result

    # Fallback: read peer cert metadata even when chain verification failed (e.g., expired/self-signed)
    try:
        ctx_unverified = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx_unverified.check_hostname = False
        ctx_unverified.verify_mode = ssl.CERT_NONE
        with socket.create_connection((clean, port), timeout=timeout) as sock:
            with ctx_unverified.wrap_socket(sock, server_hostname=clean) as ssock:
                der_bytes = ssock.getpeercert(binary_form=True)
                if der_bytes:
                    pem = ssl.DER_cert_to_PEM_cert(der_bytes)
                    import tempfile
                    from pathlib import Path
                    with tempfile.NamedTemporaryFile("w", suffix=".pem", delete=False, encoding="utf-8") as tmp:
                        tmp.write(pem)
                        tmp_path = tmp.name
                    try:
                        decoded = ssl._ssl._test_decode_cert(tmp_path)  # type: ignore[attr-defined]
                        _populate_from_cert_dict(result, decoded)
                    finally:
                        Path(tmp_path).unlink(missing_ok=True)
    except Exception as e:
        if not result["error"]:
            result["error"] = str(e)

    return result


def _populate_from_cert_dict(result: dict[str, Any], cert: dict[str, Any] | None) -> None:
    if not cert:
        return
    result["ssl_issuer"] = _flatten_name(cert.get("issuer"))
    result["ssl_subject"] = _flatten_name(cert.get("subject"))
    result["ssl_valid_from"] = cert.get("notBefore")
    result["ssl_valid_to"] = cert.get("notAfter")
    sans = [val for kind, val in cert.get("subjectAltName", ()) if kind == "DNS"]
    result["ssl_san"] = sans


async def inspect_tls(domain: str, port: int = 443) -> dict[str, Any]:
    return await asyncio.to_thread(_inspect_tls_sync, domain, port)
