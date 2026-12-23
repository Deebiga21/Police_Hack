"""Track 1: URL Normalization, Passive Forensic Capture, and Infrastructure Intelligence.

Obeys AGENTS.md §5 Passive-Only Ethical Analysis Constraints (P1-P14):
- Never fills forms, submits credentials/OTPs, clicks buttons, or triggers payments.
- Allows only GET/HEAD over http/https; blocks and logs POST/PUT/DELETE, downloads, and non-HTTP schemes.
- SSRF Guard (P8) blocks loopback, RFC1918, link-local, CGNAT, multicast, and cloud-metadata IPs on
  initial request and every redirect hop (unless KAVALAN_TEST_ALLOW_LOOPBACK=1 is set for tests).
"""
from __future__ import annotations

import asyncio
import difflib
import hashlib
import ipaddress
import json
import math
import os
import re
import socket
import ssl
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit, urlunsplit

import cv2
import dns.exception
import dns.resolver
import numpy as np
import tldextract
import whois as python_whois
from cryptography import x509
from cryptography.hazmat.backends import default_backend
from playwright.async_api import Error as PWError, TimeoutError as PWTimeout, async_playwright

DATA_DIR = Path(os.getenv("KAVALAN_DATA_DIR", Path(__file__).resolve().parent / "data"))
TIMEOUT_MS = 30_000

UPI_RE = re.compile(
    r"\b[\w.\-]{2,64}@(?:ok(?:axis|hdfcbank|icici|sbi)|ybl|ibl|axl|paytm|pt(?:yes|sbi|hdfc|axis)|"
    r"apl|yapl|upi|sbi|icici|hdfcbank|axisbank|kotak|ikwik|freecharge|fbl|indus|barodampay|"
    r"wa(?:axis|hdfcbank|icici|sbi)|jupiteraxis|naviaxis|slc)(?![\w.\-]*\w)",
    re.I,
)
GATEWAYS = (
    "razorpay.com",
    "checkout.razorpay.com",
    "payu.in",
    "secure.payu.in",
    "cashfree.com",
    "ccavenue.com",
    "instamojo.com",
    "billdesk.com",
    "stripe.com",
    "js.stripe.com",
    "paypal.com",
    "paypalobjects.com",
    "phonepe.com",
    "mercury.phonepe.com",
    "paytm.in",
    "securegw.paytm.in",
    "pay.google.com",
    "payments.google.com",
    "juspay.in",
    "api.juspay.in",
    "easebuzz.in",
    "bharatpe.com",
)
PAYMENT_LINK_RE = re.compile(
    r"/(?:pay|payment|payments|checkout|subscribe|subscription|premium|pricing|plans?|billing|donate|recharge|upi|order|cart|buy)\b",
    re.I,
)
CRYPTO_RE = re.compile(
    r"\b(?:bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\b"
)
PHONE_RE = re.compile(r"(?:\+91[\-\s]?|0)?[6-9]\d{4}[\-\s]?\d{5}\b")
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
APK_RE = re.compile(r"https?://[^\s\"'<>]+\.apk(?:\?[^\s\"'<>]*)?", re.I)

HIGH_RISK_TLDS = {"tk", "ml", "ga", "cf", "gq", "xyz", "top", "buzz", "click", "loan", "work", "vip", "icu", "cfd"}
LURE_KEYWORDS = (
    "kyc", "verify", "update", "ebill", "challan", "rto", "refund", "claim", "reward",
    "bonus", "login", "secure", "account", "suspend", "blocked", "urgent", "customs", "parcel",
)

INDIAN_BRANDS: list[dict] = [
    {"brand": "SBI", "official": ["onlinesbi.sbi", "sbi.co.in"], "tokens": ["sbi", "onlinesbi", "yono"]},
    {"brand": "HDFC Bank", "official": ["hdfcbank.com"], "tokens": ["hdfc", "hdfcbank"]},
    {"brand": "ICICI Bank", "official": ["icicibank.com"], "tokens": ["icici", "icicibank"]},
    {"brand": "TNEB / TANGEDCO", "official": ["tangedco.org", "tnebnet.org"], "tokens": ["tneb", "tangedco", "ebill"]},
    {"brand": "TN e-Sevai", "official": ["tnesevai.tn.gov.in"], "tokens": ["esevai", "tnesevai"]},
    {"brand": "India Post", "official": ["indiapost.gov.in"], "tokens": ["indiapost", "dak", "parcel"]},
    {"brand": "TRAI", "official": ["trai.gov.in"], "tokens": ["trai", "telecom"]},
    {"brand": "Cyber Crime / I4C", "official": ["cybercrime.gov.in"], "tokens": ["cybercrime", "ncrp", "i4c"]},
]

_TLD_EXTRACT = tldextract.TLDExtract(suffix_list_urls=None)
_CLOUD_METADATA_NET = ipaddress.ip_network("169.254.0.0/16")
_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")


def _allow_loopback() -> bool:
    import sys
    return not getattr(sys, "frozen", False) and "pytest" in sys.modules and os.getenv("KAVALAN_TEST_ALLOW_LOOPBACK") == "1"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def defang(url: str) -> str:
    """Return a safely defanged representation of a URL for UI/notice display."""
    s = str(url or "").strip()
    s = re.sub(r"^https://", "hxxps://", s, flags=re.I)
    s = re.sub(r"^http://", "hxxp://", s, flags=re.I)
    parts = urlsplit(s)
    if parts.netloc:
        s = s.replace(parts.netloc, parts.netloc.replace(".", "[.]"), 1)
    return s


def normalize_url(raw_url: str) -> dict:
    """Refang hxxp/[:] URLs, add missing scheme, and normalize punycode host."""
    raw = str(raw_url or "").strip()
    if not raw:
        raise ValueError("Empty URL provided")
    cleaned = raw.replace("[.]", ".").replace("(.)", ".")
    was_refanged = cleaned != raw
    cleaned = re.sub(r"^hxxps://", "https://", cleaned, flags=re.I)
    cleaned = re.sub(r"^hxxp://", "http://", cleaned, flags=re.I)
    if "://" not in cleaned:
        cleaned = f"https://{cleaned}"
    parts = urlsplit(cleaned)
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname or parts.username:
        raise ValueError("Only http(s) URLs without embedded credentials are accepted")

    ascii_host = parts.hostname.encode("idna").decode("ascii").lower()
    netloc = ascii_host if parts.port is None else f"{ascii_host}:{parts.port}"
    normalized = urlunsplit((parts.scheme.lower(), netloc, parts.path or "/", parts.query, ""))
    return {
        "raw_url": raw,
        "normalized_url": normalized,
        "defanged": defang(normalized),
        "scheme": parts.scheme.lower(),
        "host": ascii_host,
        "was_refanged": was_refanged or raw != normalized,
    }


def _shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    freq = {ch: s.count(ch) for ch in set(s)}
    n = len(s)
    return round(-sum((c / n) * math.log2(c / n) for c in freq.values()), 3)


def domain_features(host: str | None) -> dict:
    """Extract registrable domain, subdomain depth, TLD risk, entropy, and lure keywords."""
    h = str(host or "").strip().lower().rstrip(".")
    if not h:
        return {
            "registrable_domain": "",
            "subdomain_depth": 0,
            "tld": "",
            "tld_risk": "low",
            "label_entropy": 0.0,
            "lure_keywords": [],
            "is_punycode": False,
        }
    ext = _TLD_EXTRACT(h)
    reg = f"{ext.domain}.{ext.suffix}".strip(".") if ext.suffix else ext.domain or h
    sub_depth = len([p for p in ext.subdomain.split(".") if p]) if ext.subdomain else 0
    tld = ext.suffix.lower()
    lures = [kw for kw in LURE_KEYWORDS if kw in h]
    return {
        "registrable_domain": reg,
        "subdomain_depth": sub_depth,
        "tld": tld,
        "tld_risk": "high" if tld in HIGH_RISK_TLDS else "standard",
        "label_entropy": _shannon_entropy(ext.domain or h),
        "lure_keywords": lures,
        "is_punycode": "xn--" in h,
    }


def match_brands(host: str, title: str = "", text: str = "") -> dict:
    """Detect typo-squatting / look-alike impersonation against Indian public/banking brands."""
    h = (host or "").lower()
    reg = domain_features(h)["registrable_domain"]
    combined = f"{h} {title.lower()} {text[:1000].lower()}"
    matches: list[dict] = []
    official_brand: str | None = None

    for b in INDIAN_BRANDS:
        if reg in b["official"]:
            official_brand = b["brand"]
            continue
        signals: list[str] = []
        sim = 0.0
        for tok in b["tokens"]:
            if tok in h:
                signals.append(f"domain_token:{tok}")
                sim = max(sim, 0.85)
            elif tok in combined:
                signals.append(f"content_mention:{tok}")
                sim = max(sim, 0.65)
            else:
                ratio = difflib.SequenceMatcher(None, tok, reg.split(".")[0]).ratio()
                if ratio >= 0.78:
                    signals.append(f"lookalike:{tok}")
                    sim = max(sim, round(ratio, 2))
        if signals:
            matches.append({
                "brand": b["brand"],
                "official_domains": b["official"],
                "signals": signals,
                "similarity": round(sim, 2),
            })

    matches.sort(key=lambda m: -m["similarity"])
    return {"official_brand": official_brand, "matches": matches}


def _is_ip_allowed(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str.split("%")[0])
    if _allow_loopback() and ip.is_loopback:
        return True
    if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
        return False
    if ip in _CLOUD_METADATA_NET or ip in _CGNAT_NET:
        return False
    return ip.is_global


def resolve_pinned_public_ip(host: str) -> str | None:
    """Resolve `host` once and verify all IPs are public; return pinned IP or None on NXDOMAIN."""
    if not host:
        return None
    clean = host.split("%")[0].strip().rstrip(".")
    if not clean:
        return None
    try:
        ip = ipaddress.ip_address(clean)
        if _is_ip_allowed(str(ip)):
            return str(ip)
        raise ValueError("Private, loopback and reserved addresses are refused")
    except ValueError as e:
        if "refused" in str(e):
            raise
    try:
        infos = socket.getaddrinfo(clean, None, type=socket.SOCK_STREAM)
    except UnicodeError as e:
        raise ValueError("Invalid hostname") from e
    except socket.gaierror:
        return None
    ips = list(dict.fromkeys(i[4][0] for i in infos if i[4]))
    if not ips or not all(_is_ip_allowed(ip) for ip in ips):
        raise ValueError("Private, loopback and reserved addresses are refused")
    return ips[0]


def is_public(host: str) -> bool:
    """SSRF Guard (P8): True iff all resolved IPs are public (or loopback when test env flag is set)."""
    if not host:
        return False
    try:
        ip = ipaddress.ip_address(host.split("%")[0])
        return _is_ip_allowed(str(ip))
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, None)
    except UnicodeError:
        return False
    except socket.gaierror:
        return True  # Unresolvable hosts fail cleanly in Chromium; post-connect server_addr() still enforces P8
    return all(_is_ip_allowed(i[4][0]) for i in infos)


def resolve_dns(host: str) -> dict:
    """Resolve A, AAAA, NS, MX records, minimum TTL, ASN, and Hosting Org via dnspython + OS fallback."""
    out: dict = {
        "status": "ERROR",
        "a": [],
        "aaaa": [],
        "ns": [],
        "mx": [],
        "min_ttl": None,
        "asn": None,
        "hosting_org": None,
    }
    if not host:
        return out
    res = dns.resolver.Resolver()
    res.lifetime = 4.0
    ttls: list[int] = []
    any_ok = False
    for rtype, key in (("A", "a"), ("AAAA", "aaaa"), ("NS", "ns"), ("MX", "mx")):
        try:
            ans = res.resolve(host, rtype)
            any_ok = True
            if ans.rrset is not None:
                ttls.append(int(ans.rrset.ttl))
            vals = [str(r.exchange if rtype == "MX" else r).rstrip(".") for r in ans]
            out[key] = sorted(set(vals))
        except (dns.exception.DNSException, ValueError):
            continue

    # OS resolver fallback if dnspython returned no A/AAAA records
    if not out["a"] and not out["aaaa"]:
        try:
            infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
            v4, v6 = set(), set()
            for info in infos:
                ip_str = info[4][0].split("%")[0]
                if ":" in ip_str:
                    v6.add(ip_str)
                else:
                    v4.add(ip_str)
            if v4:
                out["a"] = sorted(v4)
                any_ok = True
            if v6:
                out["aaaa"] = sorted(v6)
                any_ok = True
        except OSError:
            pass

    # Passive ASN & Hosting Org lookup via Team Cymru DNS TXT (no extra HTTP/API keys)
    first_ip = out["a"][0] if out["a"] else None
    if first_ip:
        try:
            parts = first_ip.split(".")
            if len(parts) == 4:
                rev_ip = ".".join(reversed(parts))
                origin_ans = res.resolve(f"{rev_ip}.origin.asn.cymru.com", "TXT")
                for r in origin_ans:
                    txt = str(r).strip('"')
                    asn_num = txt.split("|")[0].strip().split()[0]
                    if asn_num.isdigit():
                        out["asn"] = f"AS{asn_num}"
                        try:
                            as_ans = res.resolve(f"AS{asn_num}.asn.cymru.com", "TXT")
                            for ar in as_ans:
                                atxt = str(ar).strip('"')
                                fields = [f.strip() for f in atxt.split("|")]
                                if len(fields) >= 5 and fields[4]:
                                    out["hosting_org"] = fields[4]
                                    break
                        except (dns.exception.DNSException, ValueError):
                            pass
                        break
        except (dns.exception.DNSException, ValueError):
            pass

        if not out["hosting_org"]:
            try:
                rdns, _, _ = socket.gethostbyaddr(first_ip)
                if rdns:
                    out["hosting_org"] = rdns
            except OSError:
                pass

    if any_ok:
        out["status"] = "OK"
        out["min_ttl"] = min(ttls) if ttls else None
    return out


def lookup_whois(domain: str) -> dict:
    """Query WHOIS for registrar, dates, age, and privacy redaction."""
    out = {
        "status": "ERROR",
        "registrar": None,
        "domain_created_at": None,
        "domain_expires_at": None,
        "domain_age_days": None,
        "privacy_redacted": False,
    }
    if not domain or domain in ("localhost", "127.0.0.1"):
        return out
    try:
        w = python_whois.whois(domain)
        created = w.creation_date[0] if isinstance(w.creation_date, list) else w.creation_date
        expires = w.expiration_date[0] if isinstance(w.expiration_date, list) else w.expiration_date
        now = datetime.now(timezone.utc)
        if isinstance(created, datetime):
            if created.tzinfo is None:
                created = created.replace(tzinfo=timezone.utc)
            out["domain_created_at"] = created.isoformat()
            out["domain_age_days"] = max(0, (now - created).days)
        if isinstance(expires, datetime):
            if expires.tzinfo is None:
                expires = expires.replace(tzinfo=timezone.utc)
            out["domain_expires_at"] = expires.isoformat()
        out["registrar"] = str(w.registrar) if w.registrar else None
        raw_text = str(w.text or w).lower()
        out["domain_status"] = str(w.get("status") or "")[:256] or None
        for kind, label in (("abuse_email", "abuse"), ("contact_email", "legal")):
            match = re.search(r"(?im)^.*\b" + label + r"\b.*?([\w.+-]+@[\w.-]+\.[a-z]{2,})", raw_text)
            out[kind] = match.group(1) if match else None
        out["privacy_redacted"] = any(tok in raw_text for tok in ("redacted", "privacy", "whoisguard", "proxy"))
        out["status"] = "OK"
    except Exception:
        pass
    return out


def inspect_tls(host: str, port: int = 443, scheme: str = "https") -> dict:
    """Inspect live TLS/SSL certificate metadata without modifying anything."""
    out = {
        "status": "NO_TLS" if scheme == "http" else "ERROR",
        "issuer_org": None,
        "issuer_cn": None,
        "not_after": None,
        "cert_age_days": None,
        "hostname_match": None,
        "is_self_signed": False,
        "is_expired": False,
    }
    if scheme == "http" or not host or not is_public(host):
        return out
    try:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with socket.create_connection((host, port), timeout=5) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                der = ssock.getpeercert(binary_form=True)
        cert = x509.load_der_x509_certificate(der, default_backend())
        issuer_attrs = {a.oid._name: a.value for a in cert.issuer}
        out["issuer_org"] = issuer_attrs.get("organizationName")
        out["issuer_cn"] = issuer_attrs.get("commonName")
        now = datetime.now(timezone.utc)
        nb = cert.not_valid_before_utc
        na = cert.not_valid_after_utc
        out["not_before"] = nb.isoformat()
        out["certificate_sha256"] = hashlib.sha256(der).hexdigest()
        out["not_after"] = na.isoformat()
        out["cert_age_days"] = max(0, (now - nb).days)
        out["is_expired"] = now > na
        out["is_self_signed"] = cert.issuer == cert.subject
        try:
            san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName)
            names = [n.lower() for n in san.value.get_values_for_type(x509.DNSName)]
        except x509.ExtensionNotFound:
            names = [a.value.lower() for a in cert.subject if a.oid._name == "commonName"]
        h_low = host.lower()
        out["hostname_match"] = any(
            n == h_low or (n.startswith("*.") and h_low.endswith(n[1:]))
            for n in names
        )
        out["status"] = "OK"
    except Exception:
        pass
    return out


def classify(status, url, text, has_password, has_captcha_frame, redirected):
    t = " ".join(text.lower().split())
    short = len(t) < 1500
    if status == 451 or (short and re.search(r"not available in your (country|region)|geo.?restricted|blocked in your (country|region)", t)):
        return "Geo-blocked"
    if (has_captcha_frame and short) or (short and re.search(r"verify (that )?you are (a )?human|checking your browser|complete the captcha|i.?m not a robot", t)):
        return "CAPTCHA"
    if short and re.search(r"(account|website|site|domain) (has been |is )?suspended", t):
        return "Suspended"
    if status == 401 or (redirected and has_password and re.search(r"/(log-?in|sign-?in|auth)\b", urlsplit(url).path, re.I)):
        return "Login Required"
    if status and status >= 400:
        return "Access Denied"
    return "Success"


def decode_qr(png: bytes) -> list[str]:
    img = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE)
    if img is None:
        return []
    img = cv2.copyMakeBorder(img, 40, 40, 40, 40, cv2.BORDER_CONSTANT, value=255)
    try:
        ok, values, _, _ = cv2.QRCodeDetector().detectAndDecodeMulti(img)
    except cv2.error:
        return []
    return [v for v in values if v] if ok else []


def payment_intel(text, hosts, has_card_field, qr_payloads, links, url):
    upi_links = [u for u in [*links, *qr_payloads] if u.lower().startswith("upi://")]
    payees = [p for u in upi_links for p in parse_qs(urlsplit(u).query).get("pa", [])]
    upi_ids = sorted({m.group(0).lower() for m in UPI_RE.finditer(text)} | {p.lower() for p in payees})
    link_hosts = {urlsplit(u).hostname or "" for u in links if u.lower().startswith(("http://", "https://"))}
    all_hosts = {h.lower() for h in (*hosts, *link_hosts) if h}
    gateway = next((g for g in GATEWAYS for h in sorted(all_hosts) if h == g or h.endswith("." + g)), None)

    norm_self = (url or "").strip().rstrip("/").lower()
    candidate_payment_links: list[str] = []
    seen_candidates: set[str] = set()
    for raw_link in links:
        if not isinstance(raw_link, str) or not raw_link.lower().startswith(("http://", "https://")):
            continue
        clean_link = raw_link.strip()
        if clean_link.rstrip("/").lower() == norm_self or clean_link in seen_candidates:
            continue
        parsed_link = urlsplit(clean_link)
        lhost = (parsed_link.hostname or "").lower()
        is_gw = any(lhost == g or lhost.endswith("." + g) for g in GATEWAYS)
        if is_gw or PAYMENT_LINK_RE.search(parsed_link.path or ""):
            seen_candidates.add(clean_link)
            candidate_payment_links.append(clean_link)
            if len(candidate_payment_links) >= 5:
                break

    low = text.lower()
    qr_upi = any(q.lower().startswith("upi://") for q in qr_payloads)
    found = {
        "UPI": bool(upi_ids or upi_links),
        "UPI QR": qr_upi,
        "Bank Transfer": bool(re.search(r"\b[A-Z]{4}0[A-Z0-9]{6}\b", text) or re.search(r"(account (number|no\.?)|ifsc)\b", low)),
        "Card": has_card_field or bool(re.search(r"(credit|debit) card", low)),
        "Gateway": bool(gateway),
        "Crypto": bool(CRYPTO_RE.search(text) or re.search(r"\b(usdt|bitcoin)\b", low)),
        "Gift Card": bool(re.search(r"gift ?(card|voucher)", low)),
    }
    for mode in ("IMPS", "NEFT", "RTGS"):
        if re.search(r"\b" + mode.lower() + r"\b", low):
            found[mode] = found["Bank Transfer"] = True
    found.update({
        "Net Banking": bool(re.search(r"\b(net|internet)[ -]?banking\b", low)),
        "Wallet": bool(re.search(r"\b(?:e-?)?wallets?\b", low)),
        "Payment Link": bool(candidate_payment_links),
        "International": bool(re.search(r"\b(swift|iban|international wire|international payment)\b", low)),
    })
    names = [n.strip() for u in upi_links for n in parse_qs(urlsplit(u).query).get("pn", []) if n.strip()]
    beneficiary = bool(names or re.search(r"(?:beneficiary|account holder|payee) name\s*[:=-]\s*\w+", low))
    external = [u for u in candidate_payment_links if urlsplit(u).hostname != urlsplit(url).hostname
                and not any((urlsplit(u).hostname or "").lower() == g or
                            (urlsplit(u).hostname or "").lower().endswith("." + g) for g in GATEWAYS)]
    flags = []
    def check(code, condition, weight, label, reason):
        if condition:
            flags.append(dict(code=code, label=label, weight=weight, reason=reason))

    check("P01", re.search(r"anonymous (payment|transfer)|no kyc required", low), 18, "Anonymous transfer", "Page advertises anonymity or no identity checks.")
    check("P02", re.search(r"(pay|transfer|deposit|send).{0,45}(personal|individual) (bank )?account", low), 16, "Personal account", "Instructions direct funds to a personal account.")
    check("P03", re.search(r"(pay|transfer|send).{0,45}third.party account", low), 16, "Third-party account", "Page refers to forwarding funds to a third party. Verify affiliation.")
    check("P04", upi_ids and re.search(r"(upi|payee).{0,35}(different name|name mismatch)", low), 12, "Payee discrepancy", "Page mentions a name mismatch. Check the trading name.")
    check("P05", len(upi_ids)>1, 10, "Multiple payment IDs", "Multiple payees or handles appear. Check their relationship.")
    check("P06", external, 10, "External payment link", "An unrecognised external host appears in a payment link. Destination was not followed.")
    check("P07", has_card_field and not gateway, 15, "Unidentified processor", "Card fields appear without a recognised gateway.")
    check("P08", re.search(r"(unlicensed|unauthori[sz]ed|unregistered) payment gateway", low), 12, "Gateway authorisation review", "Page mentions an unlicensed gateway. Verify with an authorised source.")
    check("P09", gateway and external, 8, "Multiple processor domains", "A recognised gateway and another payment host appear together. Check the relationship.")
    check("P10", any(u.lower().startswith("http://") for u in external), 18, "Insecure external payment page", "An external payment link uses plain HTTP.")
    check("P11", found["Crypto"], 20, "Virtual assets", "Page references cryptocurrency. Review the payment instructions.")
    check("P12", found["Gift Card"], 15, "Gift card or voucher", "Page references gift cards or vouchers as a possible payment method.")
    check("P13", any(q.lower().startswith("upi://") and not any(v.strip() for v in parse_qs(urlsplit(q).query).get("pn", [])) for q in qr_payloads), 14, "Unnamed QR beneficiary", "A payment QR lacks a payee name.")
    check("P14", (found["Gift Card"] or found["Crypto"]) and re.search(r"government fee|income tax|police fine", low), 18, "Unusual payment method", "Official fees appear alongside virtual assets or vouchers.")
    check("P16", (upi_ids or found["Bank Transfer"]) and not gateway, 10, "Embedded transfer details", "Direct transfer details appear without a recognised gateway.")
    return {
        "methods": [k for k, v in found.items() if v],
        "gateway_domain": gateway,
        "upi_ids": upi_ids,
        "beneficiary_visible": beneficiary,
        "candidate_payment_links": candidate_payment_links,
        "red_flags": [f["label"] for f in flags],
        "payment_flags": flags,
    }


async def capture(url: str) -> dict:
    """Perform passive headless Chromium capture obeying AGENTS.md §5 rules P1-P14."""
    norm = normalize_url(url)
    target_url = norm["normalized_url"]
    parts = urlsplit(target_url)
    host_for_pin = (parts.hostname or "").strip().rstrip(".")
    pinned_ip = await asyncio.to_thread(resolve_pinned_public_ip, host_for_pin)

    cid = uuid.uuid4().hex
    folder = DATA_DIR / "captures" / cid
    folder.mkdir(parents=True, exist_ok=False)
    now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")

    rec: dict = {
        "capture_id": cid,
        "initial_url": target_url,
        "final_url": target_url,
        "redirect_chain": [target_url],
        "http_status": None,
        "timestamp_utc": now_iso,
        "captured_at": now_iso,
        "outcome": "Success",
        "error_detail": None,
        "page_title": None,
        "screenshot_path": None,
        "screenshot_sha256": None,
        "html_sha256": None,
        "text_excerpt": "",
        "domain": parts.hostname,
        "ip_addresses": [],
        "qr_image_path": None,
        "qr_payloads": [],
        "forms": [],
        "passive_guard": {
            "blocked_requests": [],
            "downloads_blocked": [],
            "dialogs_dismissed": [],
        },
        "contacts": {"phones": [], "emails": [], "apk_links": []},
        "payment": {"methods": [], "gateway_domain": None, "upi_ids": [], "red_flags": []},
    }
    hosts: set[str] = set()
    chain: list[str] = []
    private_hit: list[str] = []

    async def guard(route):
        req = route.request
        u = urlsplit(req.url)
        if u.scheme not in ("http", "https"):
            rec["passive_guard"]["blocked_requests"].append({"url": req.url, "method": req.method, "reason": "disallowed_scheme"})
            return await route.abort()
        if req.method not in ("GET", "HEAD"):
            rec["passive_guard"]["blocked_requests"].append({"url": req.url, "method": req.method, "reason": "state_changing_method"})
            return await route.abort()
        if u.path.lower().endswith(".apk"):
            rec["passive_guard"]["downloads_blocked"].append({
                "url": req.url,
                "suggested_filename": Path(u.path).name,
                "content_type": "application/vnd.android.package-archive",
            })
            return await route.abort()
        if not await asyncio.to_thread(is_public, u.hostname or ""):
            rec["passive_guard"]["blocked_requests"].append({"url": req.url, "method": req.method, "reason": "ssrf_guard"})
            return await route.abort()
        await route.continue_()

    launch_args: list[str] = []
    if pinned_ip is not None and host_for_pin:
        try:
            ipaddress.ip_address(host_for_pin)
        except ValueError:
            launch_args.append(f"--host-resolver-rules=MAP {host_for_pin} {pinned_ip}")

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=launch_args)
        try:
            ctx = await browser.new_context(
                accept_downloads=False,
                service_workers="block",
                ignore_https_errors=True,
                locale="en-IN",
                timezone_id="Asia/Kolkata",
                viewport={"width": 1366, "height": 900},
            )
            await ctx.route("**/*", guard)
            await ctx.route_web_socket("**/*", lambda ws: ws.close())
            page = await ctx.new_page()

            def on_dialog(d):
                rec["passive_guard"]["dialogs_dismissed"].append({"type": d.type, "message": d.message[:200]})
                asyncio.ensure_future(d.dismiss())

            def on_download(dl):
                rec["passive_guard"]["downloads_blocked"].append({
                    "url": dl.url,
                    "suggested_filename": dl.suggested_filename,
                    "content_type": "download_blocked",
                })
                asyncio.ensure_future(dl.cancel())

            page.on("dialog", on_dialog)
            page.on("download", on_download)
            last: dict = {}
            observed_responses: list = []

            def on_request(req):
                hosts.add(urlsplit(req.url).hostname or "")
                if req.is_navigation_request() and req.frame == page.main_frame:
                    chain.append(req.url)

            def on_response(res):
                observed_responses.append(res)
                if res.request.is_navigation_request() and res.frame == page.main_frame:
                    last["res"] = res

            page.on("request", on_request)
            page.on("response", on_response)
            failed = None
            try:
                await page.goto(target_url, wait_until="load", timeout=TIMEOUT_MS)
                try:
                    await page.wait_for_load_state("networkidle", timeout=8000)
                except PWTimeout:
                    pass
                await asyncio.sleep(2.0)
            except PWTimeout:
                failed = ("Timeout", "Navigation timed out")
            except PWError as e:
                msg = e.message.splitlines()[0]
                kind = (
                    "DNS Failure"
                    if "ERR_NAME_NOT_RESOLVED" in msg
                    else "Timeout"
                    if "TIMED_OUT" in msg
                    else "Access Denied"
                )
                failed = (kind, msg)

            for hop in chain:
                if not await asyncio.to_thread(is_public, urlsplit(hop).hostname or ""):
                    private_hit.append(hop)
            if private_hit:
                raise ValueError("Redirected to a private address; capture discarded")

            # Post-connect DNS rebinding guard: verify actual connected peer IP on every response
            for resp_item in observed_responses:
                try:
                    peer = await resp_item.server_addr()
                except Exception:
                    peer = None
                peer_ip = (peer or {}).get("ipAddress")
                if peer_ip and not _is_ip_allowed(peer_ip):
                    raise ValueError("DNS rebinding / non-public peer IP detected; capture discarded")

            res = last.get("res")
            if res:
                rec["http_status"] = res.status
                addr = await res.server_addr()
                if addr and addr.get("ipAddress"):
                    rec["ip_addresses"] = [addr["ipAddress"]]
            if page.url.startswith(("http://", "https://")):
                rec["final_url"] = page.url
            rec["redirect_chain"] = list(dict.fromkeys([target_url, *chain, rec["final_url"]]))
            rec["domain"] = urlsplit(rec["final_url"]).hostname

            text, links, qr_payloads, has_pw, has_card, has_captcha = "", [], [], False, False, False
            if not failed or failed[0] == "Timeout":
                try:
                    shot = await page.screenshot(full_page=True, type="png", timeout=20_000)
                    shot_file = folder / "page.png"
                    with shot_file.open("xb") as out:
                        out.write(shot)
                    rec["screenshot_path"] = str(shot_file)
                    rec["screenshot_sha256"] = hashlib.sha256(shot).hexdigest()

                    raw_html = await page.content()
                    html_bytes = raw_html.encode("utf-8", errors="replace")
                    html_file = folder / "page.html"
                    with html_file.open("xb") as out:
                        out.write(html_bytes)
                    rec["html_sha256"] = hashlib.sha256(html_bytes).hexdigest()

                    rec["page_title"] = (await page.title())[:200]
                    text = await page.inner_text("body", timeout=5000)
                    links = await page.eval_on_selector_all("a[href]", "e => e.map(a => a.href)")
                    embed_srcs = await page.eval_on_selector_all(
                        "script[src], iframe[src]", "els => els.map(e => e.src).filter(Boolean)"
                    )
                    for esrc in embed_srcs:
                        ehost = urlsplit(esrc).hostname
                        if ehost:
                            hosts.add(ehost.lower())
                    has_pw = await page.locator("input[type=password]").count() > 0
                    has_card = (
                        await page.locator(
                            "input[autocomplete^='cc-'], input[name*='cardnum' i], input[name*='card_num' i]"
                        ).count()
                        > 0
                    )
                    has_captcha = any(
                        re.search(r"recaptcha/api2|hcaptcha\.com|challenges\.cloudflare", f.url)
                        for f in page.frames
                    )
                    for el in (await page.query_selector_all("img, canvas, svg"))[:40]:
                        try:
                            box = await el.bounding_box()
                            if not box or min(box["width"], box["height"]) < 80:
                                continue
                            png = await el.screenshot(timeout=3000)
                        except PWError:
                            continue
                        values = decode_qr(png)
                        if values:
                            qr_payloads += values
                            if not rec["qr_image_path"] or values[0].lower().startswith("upi://"):
                                qr_file = folder / "qr.png"
                                with qr_file.open("xb") as out:
                                    out.write(png)
                                rec["qr_image_path"] = str(qr_file)
                except PWError as e:
                    rec["error_detail"] = f"Partial capture: {e.message.splitlines()[0]}"

            if failed:
                rec["outcome"], rec["error_detail"] = failed
            else:
                rec["outcome"] = classify(
                    rec["http_status"], rec["final_url"], text, has_pw, has_captcha, rec["final_url"] != target_url
                )
            rec["text_excerpt"] = " ".join(text.split())[:2000]
            rec["qr_payloads"] = qr_payloads
            rec["forms"] = [{"has_password_field": has_pw, "has_payment_field": has_card}] if (has_pw or has_card) else []
            apk_links = sorted({u for u in [*links, *APK_RE.findall(text)] if u.lower().split("?")[0].endswith(".apk")})
            rec["contacts"] = {
                "phones": sorted(set(PHONE_RE.findall(text)))[:10],
                "emails": sorted(set(EMAIL_RE.findall(text)))[:10],
                "apk_links": apk_links[:10],
            }
            rec["payment"] = payment_intel(text, hosts, has_card, qr_payloads, links, rec["final_url"])
        finally:
            await browser.close()

    with (folder / "record.json").open("x", encoding="utf-8") as out:
        json.dump(rec, out, indent=2, ensure_ascii=False)
    return rec


async def analyze(url: str) -> dict:
    """Run full Track 1 passive URL intelligence + headless capture for board_agent.build_board."""
    norm = normalize_url(url)
    host = norm["host"]
    dom_feat = domain_features(host)

    dns_task = asyncio.to_thread(resolve_dns, host)
    whois_task = asyncio.to_thread(lookup_whois, dom_feat["registrable_domain"])
    tls_task = asyncio.to_thread(inspect_tls, host, 443, norm["scheme"])
    cap_task = capture(norm["normalized_url"])

    dns_res, whois_res, tls_res, cap_res = await asyncio.gather(
        dns_task, whois_task, tls_task, cap_task
    )
    brand_res = match_brands(
        cap_res.get("domain") or host,
        cap_res.get("page_title") or "",
        cap_res.get("text_excerpt") or "",
    )

    return {
        "input": norm,
        "domain": {"host": host, **dom_feat},
        "brand": brand_res,
        "dns": dns_res,
        "whois": whois_res,
        "tls": tls_res,
        "capture": cap_res,
        "contacts": cap_res.get("contacts") or {"phones": [], "emails": [], "apk_links": []},
    }
