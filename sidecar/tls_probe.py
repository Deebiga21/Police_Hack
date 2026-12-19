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


def _connect_pinned_public(pinned_ip: str, port: int, timeout: float) -> socket.socket:
    sock = socket.create_connection((pinned_ip, port), timeout=timeout)
    try:
        peer_ip = sock.getpeername()[0]
        if not cap._is_ip_allowed(peer_ip):
            sock.close()
            raise ValueError("Non-public peer IP refused")
    except Exception:
        sock.close()
        raise
    return sock


def _inspect_tls_sync(domain: str, port: int = 443, timeout: float = 8.0) -> dict[str, Any]:
    clean = (domain or "").strip().rstrip(".")
    if not clean:
        raise ValueError("Empty domain")
    pinned_ip = cap.resolve_pinned_public_ip(clean)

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

    if pinned_ip is None:
        result["error"] = "DNS resolution failed"
        return result

    # Try verified handshake first using pinned IP (no second DNS lookup) + SNI server_hostname
    try:
        ctx = ssl.create_default_context()
        with _connect_pinned_public(pinned_ip, port, timeout) as sock:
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
        with _connect_pinned_public(pinned_ip, port, timeout) as sock:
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
