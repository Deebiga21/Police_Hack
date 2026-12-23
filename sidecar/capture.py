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
from urllib.parse import parse_qs, urljoin, urlsplit, urlunsplit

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
PHONE_RE = re.compile(r"(?:\+91[\-\s]?|0)?[6-9]\d{4}[\-\s]?\d{5}\b|\+\d{1,3}[\s\-]?\d{6,12}\b")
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


def _allow_private() -> bool:
    return False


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
    if re.match(r"^[a-z][a-z0-9+.-]*:", cleaned, re.I) and "://" not in cleaned and not re.match(r"^[\w.-]+:\d+(?:/|$)", cleaned):
        raise ValueError("Only http(s) URLs are accepted")
    if "://" not in cleaned:
        cleaned = f"https://{cleaned}"
    parts = urlsplit(cleaned)
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname or parts.username:
        raise ValueError("Only http(s) URLs without embedded credentials are accepted")

    ascii_host = parts.hostname.encode("idna").decode("ascii").lower()
    if ":" in ascii_host:
        ascii_host = f"[{ascii_host}]"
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


def _is_ip_allowed(ip_str: str | ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip_str, (ipaddress.IPv4Address, ipaddress.IPv6Address)):
        ip = ip_str
    else:
        ip = ipaddress.ip_address(str(ip_str).split("%")[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if _allow_private():
        return True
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
    clean = host.split("%")[0].strip().rstrip(".").lower()
    if not clean:
        return None
    if clean == "metadata.google.internal" and not _allow_private():
        raise ValueError("Private, loopback and reserved addresses are refused")
    if (clean in ("localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback") or clean.endswith(".localhost")) and not _allow_loopback():
        raise ValueError("Private, loopback and reserved addresses are refused")
    try:
        ip = ipaddress.ip_address(clean.strip("[]"))
        if _is_ip_allowed(ip):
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
    clean = (host or "").strip().rstrip(".").lower()
    if not clean:
        return False
    if _allow_private():
        return True
    if clean in ("localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback") or clean.endswith(".localhost"):
        return _allow_loopback()
    if clean == "metadata.google.internal":
        return False
    try:
        ip = ipaddress.ip_address(clean.strip("[]"))
        return _is_ip_allowed(ip)
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(clean, None)
    except UnicodeError:
        return False
    except socket.gaierror:
        return True  # Unresolvable hosts fail cleanly in Chromium; post-connect server_addr() still enforces P8
    if not infos:
        return True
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
        pinned_ip = resolve_pinned_public_ip(host)
        if not pinned_ip:
            return out
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with socket.create_connection((pinned_ip, port), timeout=5) as sock:
            if not _is_ip_allowed(sock.getpeername()[0]):
                return out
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
    short = len(t) < 2000
    if status == 451 or (short and re.search(r"not available in your (country|region)|geo.?restricted|blocked in your (country|region)", t)):
        return "Geo-blocked"
    if (has_captcha_frame and short) or (short and re.search(r"verify (that )?you are (a )?human|checking your browser|complete the captcha|i.?m not a robot|ddos protection by", t)):
        return "CAPTCHA"
    if short and re.search(r"this (account|profile) is private|private (account|profile)|followers only|only approved followers", t):
        return "Private Profile"
    if short and re.search(r"domain (has )?expired|this domain expired|domain is pending renewal|redemption period|expired on \d", t):
        return "Domain Expired"
    if short and re.search(r"(account|website|site|domain) (has been |is )?suspended", t):
        return "Suspended"
    # A password box alone is NOT "Login Required": phishing pages are login forms.
    if status == 401 or (
        (redirected and has_password and re.search(r"/(log-?in|sign-?in|auth)\b", urlsplit(url).path, re.I))
        or (short and re.search(r"log ?in to continue|sign ?in to view|authentication required", t))
    ):
        return "Login Required"
    if status in (404, 410) or (status is not None and status >= 500) or (short and re.search(r"\b404\b|page not found|page (is )?unavailable|this site can.?t be reached", t)):
        return "Page Unavailable"
    if status == 403 or (status is not None and status >= 400) or (short and re.search(r"access denied|403 forbidden|you don.?t have permission", t)):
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


def extract_contacts(text: str, contact_hrefs: list[str] | None = None) -> dict:
    contact_hrefs = contact_hrefs or []
    emails = set(EMAIL_RE.findall(text))
    phones = set(PHONE_RE.findall(text))
    telegram = set()
    whatsapp = set()

    for href in contact_hrefs:
        low = href.lower()
        if low.startswith("mailto:"):
            addr = href[7:].split("?")[0].strip()
            if addr:
                emails.add(addr)
        elif low.startswith("tel:"):
            num = href[4:].split("?")[0].strip()
            if num:
                phones.add(num)
        elif "t.me/" in low or "telegram.me/" in low:
            handle = href.rstrip("/").split("/")[-1].split("?")[0]
            if handle:
                telegram.add(handle)
        elif "wa.me/" in low or "whatsapp.com/" in low:
            handle = href.rstrip("/").split("/")[-1].split("?")[0]
            if handle:
                whatsapp.add(handle)

    for m in re.finditer(r"(?:t\.me|telegram\.me)/([A-Za-z0-9_]{3,})", text, re.I):
        telegram.add(m.group(1))
    for m in re.finditer(r"(?:wa\.me)/([0-9]{6,15})", text, re.I):
        whatsapp.add(m.group(1))

    clean_emails = sorted(e for e in emails if "." in e.split("@")[-1])
    return {
        "emails": clean_emails,
        "phones": sorted(phones),
        "telegram": sorted(telegram),
        "whatsapp": sorted(whatsapp),
    }


def detect_suspicious_claims(text: str, url: str) -> list[str]:
    low = text.lower()
    claims = []
    patterns = [
        (r"guaranteed (returns?|profit|income)|double your money|\b\d{2,3}%\s*(daily|weekly|guaranteed)", "Guaranteed-return / unrealistic profit claim"),
        (r"offer (ends|expires)|only \d+ (left|slots)|act now|within \d+ (minutes|hours)|urgent action", "Urgency / countdown pressure claim"),
        (r"(account|kyc|sim|pan|card).{0,30}(blocked|suspended|deactivated|expire)|verify kyc immediately", "Account/KYC suspension threat"),
        (r"(send|share|upload).{0,30}(screenshot|utr|transaction id)", "Requests payment screenshot or UTR proof"),
        (r"(government|rbi|income tax|cyber police|customs|trai).{0,40}(penalty|arrest|clearance|refund|subsidy)", "Authority/government impersonation claim"),
    ]
    for pat, label in patterns:
        if re.search(pat, low):
            claims.append(label)
    if url.startswith("http://"):
        claims.append("Served over unencrypted HTTP")
    return claims


def payment_intel(
    text,
    hosts,
    has_card_field,
    qr_payloads,
    upi_links=None,
    payment_links=None,
    card_selectors=None,
    qr_image_path=None,
    url="",
    image_payment_hints=None,
    unreadable_qr_count=0,
    links=None,
):
    upi_links = upi_links or []
    if isinstance(payment_links, str):
        url, payment_links = payment_links, []
    payment_links = payment_links or []
    payment_links = [p if isinstance(p, dict) else {"href":p,"text":""} for p in payment_links]
    links = [*(links or []), *upi_links, *(p.get("href","") for p in payment_links)]
    upi_links = [link for link in upi_links if link.lower().startswith("upi://")]
    card_selectors = card_selectors or []
    image_payment_hints = image_payment_hints or []

    payees = [p for u in [*upi_links, *qr_payloads] if u.lower().startswith("upi://") for p in parse_qs(urlsplit(u).query).get("pa", [])]
    payee_names = [n for u in [*upi_links, *qr_payloads] if u.lower().startswith("upi://") for n in parse_qs(urlsplit(u).query).get("pn", [])]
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
    page_host = (urlsplit(url).hostname or "").lower()

    upi_qrs = [q for q in qr_payloads if q.lower().startswith("upi://")]
    other_qrs = [q for q in qr_payloads if not q.lower().startswith("upi://")]
    qr_upi = len(upi_qrs) > 0

    imps_neft_rtgs = re.search(r"\b(imps|neft|rtgs)\b", low)
    ifsc_or_acct = re.search(r"\b[A-Z]{4}0[A-Z0-9]{6}\b", text) or re.search(r"(account (number|no\.?)|bank transfer|ifsc|beneficiary account)\b", low)
    net_banking = re.search(r"\b(net\s*banking|internet\s*banking|e-?banking)\b", low)
    wallets = re.search(r"\b(paytm wallet|phonepe wallet|mobikwik|amazon pay|freecharge|airtel money|ola money|jiomoney|wallet balance)\b", low)
    crypto_match = CRYPTO_RE.search(text) or re.search(r"\b(usdt|trc20|erc20|bitcoin|btc|ethereum|eth|binance pay|metamask|crypto wallet)\b", low)
    gift_card = re.search(r"\b(gift\s*(card|voucher)|amazon voucher|google play (card|code)|itunes card|steam card|redeem code)\b", low)
    intl_match = re.search(r"\b(swift|iban|bic|wire transfer|western union|moneygram|remitly|wise|ach transfer|routing number)\b", low)
    card_text = re.search(r"\b(credit card|debit card|cvv|card number|expiry date)\b", low)

    found = {
        "UPI": bool(upi_ids or upi_links),
        "UPI QR": qr_upi,
        "Bank Transfer": bool(ifsc_or_acct),
        "IMPS/NEFT/RTGS": bool(imps_neft_rtgs),
        "Cards": bool(has_card_field or card_text),
        "Net Banking": bool(net_banking),
        "Payment Gateway": bool(gateway),
        "Gateway": bool(gateway),
        "Wallets": bool(wallets),
        "Crypto": bool(crypto_match),
        "Gift Cards": bool(gift_card),
        "Payment Links": bool(payment_links),
        "Other QR Payments": bool(other_qrs),
        "International": bool(intl_match),
    }

    evidence = []

    def add_ev(method: str, matched_text: str, element_or_image: str):
        evidence.append({
            "method": method,
            "text": (matched_text or "")[:300],
            "element_or_image": element_or_image,
            "page_url": url,
        })

    for upi_id in upi_ids:
        add_ev("UPI", upi_id, "visible_text / upi_link")
    for link in upi_links:
        if link.lower().startswith("upi:") and not any(e["method"] == "UPI" and e["text"] in link for e in evidence):
            add_ev("UPI", link, "<a href='upi:...'>")
    for q in upi_qrs:
        add_ev("UPI QR", q, qr_image_path or "qr_element")
    if ifsc_or_acct:
        add_ev("Bank Transfer", ifsc_or_acct.group(0), "visible_text")
    if imps_neft_rtgs:
        add_ev("IMPS/NEFT/RTGS", imps_neft_rtgs.group(0).upper(), "visible_text")
    if has_card_field or card_text:
        elem = ", ".join(card_selectors[:3]) if card_selectors else "visible_text"
        txt = card_text.group(0) if card_text else "card input fields"
        add_ev("Cards", txt, elem)
    if net_banking:
        add_ev("Net Banking", net_banking.group(0), "visible_text")
    if gateway:
        add_ev("Payment Gateway", gateway, "subresource_host")
    if wallets:
        add_ev("Wallets", wallets.group(0), "visible_text")
    if crypto_match:
        add_ev("Crypto", crypto_match.group(0), "visible_text")
    if gift_card:
        add_ev("Gift Cards", gift_card.group(0), "visible_text")
    for plink in payment_links[:10]:
        add_ev("Payment Links", plink.get("text") or plink.get("href", ""), f"<a href='{plink.get('href', '')}'>")
    for q in other_qrs:
        add_ev("Other QR Payments", q, qr_image_path or "qr_element")
    if intl_match:
        add_ev("International", intl_match.group(0), "visible_text")

    other_match = re.search(r"\b(processing fee|registration fee|escrow payment|advance deposit|challan payment)\b", low)
    if not any(found.values()) and other_match:
        found["Other"] = True
        add_ev("Other", other_match.group(0), "visible_text")
    else:
        found["Other"] = False

    domain_root = page_host.split(".")[0] if page_host else ""
    personal_vpa_handles = ("@okaxis", "@okhdfcbank", "@okicici", "@oksbi", "@ybl", "@ibl", "@axl", "@paytm", "@upi")
    has_personal_account = (
        any(u.endswith(personal_vpa_handles) for u in upi_ids)
        or bool(re.search(r"\b(personal account|savings account|individual account|beneficiary name)\b", low))
    )
    has_mismatched_upi = len(upi_ids) >= 2 or (
        bool(domain_root)
        and any(domain_root not in u and not any(domain_root in pn.lower() for pn in payee_names) for u in upi_ids)
        and bool(upi_ids)
    )
    external_pay_links = [
        pl for pl in payment_links
        if urlsplit(pl.get("href", "")).hostname
        and urlsplit(pl.get("href", "")).hostname.lower() != page_host
        and not any(urlsplit(pl.get("href", "")).hostname.lower().endswith(g) for g in GATEWAYS)
    ]
    has_payment_domain_mismatch = bool(external_pay_links) or (
        bool(domain_root) and bool(payee_names) and all(domain_root not in pn.lower() for pn in payee_names)
    )
    crypto_only = found["Crypto"] and not (found["Payment Gateway"] or found["Cards"] or found["Net Banking"] or found["Bank Transfer"] or found["UPI"])
    unidentified_qr = bool(other_qrs) or unreadable_qr_count > 0
    details_in_images = bool(image_payment_hints) or bool(re.search(r"(scan|see) (the )?(image|qr|poster|screenshot).{0,30}(pay|upi|account|details)", low))

    structured_checks = [
        ((found["UPI"] or found["Crypto"] or found["Gift Cards"] or found["Wallets"]) and not gateway,
         "PAY_ANON", "Anonymous transfer method", "Payment requested via direct UPI/wallet/crypto/gift-card without verified merchant gateway"),
        (has_personal_account,
         "PAY_PERSONAL", "Personal or unrelated account", "Uses personal consumer UPI handle or individual/savings account cues instead of verified merchant account"),
        (has_mismatched_upi,
         "PAY_MULTI_UPI", "Mismatched or multiple UPI IDs", f"Observed {len(upi_ids)} UPI ID(s) or payee identifier mismatching site domain"),
        ((has_card_field or found["Payment Links"]) and not gateway,
         "PAY_UNAUTH_GW", "Suspicious or unauthorised gateway", "Card fields or external payment links present without a recognised regulated payment gateway"),
        (has_payment_domain_mismatch,
         "PAY_DOMAIN_MISMATCH", "Payment-domain mismatch", "Payment link host or UPI payee name does not match the page domain"),
        (crypto_only,
         "PAY_CRYPTO_ONLY", "Crypto-only payment", "Only cryptocurrency settlement is offered with no regulated fiat option"),
        (found["Gift Cards"],
         "PAY_GIFT_CARD", "Gift card payment requested", "Requests gift cards or redeemable vouchers as payment"),
        (unidentified_qr,
         "PAY_UNIDENT_QR", "Unidentified QR code", "Page contains unreadable QR code or non-UPI QR payload"),
        (details_in_images,
         "PAY_IMG_EMBEDDED", "Payment details embedded in images", "Payment instructions/identifiers appear embedded in images rather than verifiable text"),
        (len(upi_ids) > 1 or len(external_pay_links) > 1,
         "PAY_CHANGING_ID", "Multiple/rotating payment identifiers", "Multiple distinct payment handles or external payment links appear on the page"),
        (re.search(r"(send|share|upload).{0,30}(screenshot|utr)", low),
         "PAY_UTR_PROOF", "Requests payment screenshot or UTR", "Asks payer to upload a payment screenshot or UTR"),
        (any(found.values()) and url.startswith("http://"),
         "PAY_NO_HTTPS", "Payment content served without HTTPS", "Payment collection page is served over unencrypted HTTP"),
    ]

    structured_flags = [
        {"code": code, "label": label, "reason": reason}
        for cond, code, label, reason in structured_checks
        if cond
    ]

    for mode in ("IMPS", "NEFT", "RTGS"):
        if re.search(r"\b" + mode.lower() + r"\b", low):
            found[mode] = found["Bank Transfer"] = True
            add_ev(mode, mode, "visible_text")
            if not ifsc_or_acct:
                add_ev("Bank Transfer", mode, "visible_text")
    found.update({
        "Net Banking": bool(re.search(r"\b(net|internet)[ -]?banking\b", low)),
        "Wallet": bool(re.search(r"\b(?:e-?)?wallets?\b", low)),
        "Payment Link": bool(candidate_payment_links),
        "International": bool(re.search(r"\b(swift|iban|international wire|international payment)\b", low)),
    })
    if gateway:
        add_ev("Gateway", gateway, "payment_host")
    if found["Wallet"]:
        add_ev("Wallet", "wallet", "visible_text")
    if candidate_payment_links:
        add_ev("Payment Link", candidate_payment_links[0], "anchor")
    if found["International"] and not intl_match:
        add_ev("International", "International transfer", "visible_text")
    if found["Net Banking"] and not net_banking:
        add_ev("Net Banking", "Net banking", "visible_text")
    names = [n.strip() for n in payee_names if n.strip()]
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
    check("P12", found["Gift Cards"], 15, "Gift card or voucher", "Page references gift cards or vouchers as a possible payment method.")
    check("P13", any(q.lower().startswith("upi://") and not any(v.strip() for v in parse_qs(urlsplit(q).query).get("pn", [])) for q in qr_payloads), 14, "Unnamed QR beneficiary", "A payment QR lacks a payee name.")
    check("P14", (found["Gift Cards"] or found["Crypto"]) and re.search(r"government fee|income tax|police fine", low), 18, "Unusual payment method", "Official fees appear alongside virtual assets or vouchers.")
    check("P16", (upi_ids or found["Bank Transfer"]) and not gateway, 10, "Embedded transfer details", "Direct transfer details appear without a recognised gateway.")
    return {
        "beneficiary_visible": beneficiary,
        "candidate_payment_links": candidate_payment_links,
        "payment_flags": flags,
        "methods": [k for k, v in found.items() if v],
        "gateway_domain": gateway,
        "upi_ids": upi_ids,
        "red_flags": [f["label"] for f in structured_flags],
        "structured_flags": structured_flags,
        "evidence": evidence,
    }


async def capture(url: str, timeout_ms: int = TIMEOUT_MS) -> dict:
    """Perform passive headless Chromium capture obeying AGENTS.md §5 rules P1-P14."""
    norm = normalize_url(url)
    target_url = norm["normalized_url"]
    parts = urlsplit(target_url)
    host_for_pin = (parts.hostname or "").strip().rstrip(".")
    pinned_ip = await asyncio.to_thread(resolve_pinned_public_ip, host_for_pin)

    cid = uuid.uuid4().hex
    folder = DATA_DIR / "captures" / cid
    folder.mkdir(parents=True, exist_ok=False)
    ts_iso = now_iso()

    rec: dict = {
        "capture_id": cid,
        "initial_url": target_url,
        "final_url": target_url,
        "redirect_chain": [target_url],
        "http_status": None,
        "timestamp_utc": ts_iso,
        "captured_at": ts_iso,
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
        "qr_image_sha256": None,
        "qr_payloads": [],
        "forms": [],
        "passive_guard": {
            "blocked_requests": [],
            "downloads_blocked": [],
            "dialogs_dismissed": [],
        },
        "contacts": {"phones": [], "emails": [], "apk_links": [], "telegram": [], "whatsapp": []},
        "html_metadata": {
            "lang": None,
            "meta_description": None,
            "meta_keywords": None,
            "canonical_url": None,
            "generator": None,
            "og_title": None,
            "og_site_name": None,
            "external_script_domains": [],
            "form_actions": [],
            "meta_tags": [],
        },
        "intelligence_source": "Playwright Passive Collector (sidecar/capture.py)",
        "file_hashes": [],
        "signals": {
            "has_login_form": False,
            "has_registration_form": False,
            "has_payment_page": False,
            "contacts": {"emails": [], "phones": [], "telegram": [], "whatsapp": []},
            "suspicious_claims": [],
        },
        "payment": {
            "methods": [],
            "gateway_domain": None,
            "upi_ids": [],
            "red_flags": [],
            "structured_flags": [],
            "evidence": [],
        },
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
            ipaddress.ip_address(host_for_pin.strip("[]"))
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
                    loc = res.headers.get("location")
                    if loc:
                        chain.append(urljoin(res.url, loc))

            page.on("request", on_request)
            page.on("response", on_response)
            failed = None
            try:
                await page.goto(target_url, wait_until="domcontentloaded", timeout=timeout_ms)
                try:
                    await page.wait_for_load_state("networkidle", timeout=min(8000, timeout_ms))
                except PWTimeout:
                    pass
                await asyncio.sleep(2.0)
            except PWTimeout:
                failed = ("Timeout", "Navigation timed out")
            except PWError as e:
                msg = e.message.splitlines()[0]
                if "ERR_NAME_NOT_RESOLVED" in msg or "ERR_NAME_RESOLUTION_FAILED" in msg:
                    kind = "DNS Failure"
                elif "TIMED_OUT" in msg:
                    kind = "Timeout"
                elif "ERR_CONNECTION_REFUSED" in msg or "ERR_CONNECTION_RESET" in msg or "ERR_ADDRESS_UNREACHABLE" in msg:
                    kind = "Page Unavailable"
                else:
                    kind = "Access Denied"
                failed = (kind, msg)

            for hop in chain:
                hop_parts = urlsplit(hop)
                if hop_parts.scheme not in ("http", "https") or not await asyncio.to_thread(is_public, hop_parts.hostname or ""):
                    private_hit.append(hop)
            if page.url.startswith(("http://", "https://")):
                final_host = urlsplit(page.url).hostname or ""
                if not await asyncio.to_thread(is_public, final_host):
                    private_hit.append(page.url)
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

            text, links, upi_links, contact_hrefs, payment_links, card_selectors, qr_payloads, image_payment_hints = (
                "", [], [], [], [], [], [], []
            )
            has_pw, has_card, has_captcha, has_reg, unreadable_qr_count = False, False, False, False, 0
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

                    title = await page.title()
                    rec["page_title"] = title.strip()[:200] if title and title.strip() else None
                    text = await page.inner_text("body", timeout=5000)
                    links = await page.eval_on_selector_all("a[href]", "e => e.map(a => a.href)")
                    upi_links = [u for u in links if u.lower().startswith("upi:")]
                    payment_links = await page.evaluate(
                        """() => {
                            const hosts = ['rzp.io', 'pages.razorpay.com', 'paytm.me', 'phon.pe', 'gpay.app.goo.gl', 'buy.stripe.com', 'paypal.me', 'instamojo.com', 'cashfree.com'];
                            return Array.from(document.querySelectorAll('a[href]'))
                                .filter(a => {
                                    const h = (a.getAttribute('href') || '').toLowerCase();
                                    const t = (a.innerText || '').toLowerCase();
                                    return hosts.some(d => h.includes(d)) || /payment\\s*link|pay\\s*now/.test(t);
                                })
                                .map(a => ({ href: a.href, text: (a.innerText || '').trim().slice(0, 120) }));
                        }"""
                    )
                    contact_hrefs = await page.eval_on_selector_all(
                        "a[href^='mailto:' i], a[href^='tel:' i], a[href*='t.me/'], a[href*='wa.me/'], a[href*='whatsapp.com/']",
                        "e => e.map(a => a.href)",
                    )
                    has_pw = await page.locator("input[type=password]").count() > 0
                    card_selectors = await page.eval_on_selector_all(
                        "input[autocomplete^='cc-'], input[name*='cardnum' i], input[name*='card_num' i], input[name*='cvv' i]",
                        "els => els.map(el => `<${el.tagName.toLowerCase()} name='${el.name || ''}' autocomplete='${el.autocomplete || ''}'>`)",
                    )
                    has_card = len(card_selectors) > 0
                    has_captcha = any(
                        re.search(r"recaptcha/api2|hcaptcha\.com|challenges\.cloudflare", f.url)
                        for f in page.frames
                    )
                    has_reg = await page.evaluate(
                        """() => {
                            const forms = Array.from(document.querySelectorAll('form'));
                            return forms.some(f => {
                                const txt = (f.innerText || '').toLowerCase();
                                const inputs = f.querySelectorAll('input').length;
                                const hasConfirm = !!f.querySelector('input[name*="confirm" i], input[name*="repeat" i]');
                                return (inputs >= 3 && (hasConfirm || /register|sign\\s*up|create\\s*account|enroll/.test(txt)))
                                    || (f.querySelectorAll('input[type="password"]').length >= 2);
                            });
                        }"""
                    )
                    image_payment_hints = await page.evaluate(
                        """() => Array.from(document.querySelectorAll('img'))
                            .map(img => `${img.alt || ''} ${img.title || ''} ${img.getAttribute('src') || ''}`.trim())
                            .filter(s => /upi|ifsc|account|bank|pay|gpay|phonepe|qr|scan/i.test(s))
                            .slice(0, 10)"""
                    )
                    html_metadata = await page.evaluate(
                        """() => {
                            const getMeta = (key) => {
                                const el = document.querySelector(`meta[name="${key}" i], meta[property="${key}" i]`);
                                return el ? (el.getAttribute('content') || '').trim().slice(0, 300) || null : null;
                            };
                            const canonicalEl = document.querySelector('link[rel="canonical" i]');
                            const scripts = Array.from(document.querySelectorAll('script[src]'))
                                .map(s => {
                                    try { return new URL(s.src, location.href).hostname; } catch { return ''; }
                                })
                                .filter(h => h && h !== location.hostname);
                            const formActions = Array.from(document.querySelectorAll('form'))
                                .map(f => (f.getAttribute('action') || '').trim().slice(0, 200))
                                .filter(Boolean);
                            const metaTags = Array.from(document.querySelectorAll('meta'))
                                .map(m => ({
                                    name: (m.getAttribute('name') || m.getAttribute('property') || m.getAttribute('http-equiv') || '').trim().slice(0, 80),
                                    content: (m.getAttribute('content') || '').trim().slice(0, 240),
                                }))
                                .filter(x => x.name && x.content)
                                .slice(0, 15);
                            return {
                                lang: (document.documentElement.getAttribute('lang') || '').trim() || null,
                                meta_description: getMeta('description'),
                                meta_keywords: getMeta('keywords'),
                                canonical_url: canonicalEl ? (canonicalEl.getAttribute('href') || '').trim().slice(0, 300) || null : null,
                                generator: getMeta('generator'),
                                og_title: getMeta('og:title'),
                                og_site_name: getMeta('og:site_name'),
                                external_script_domains: Array.from(new Set(scripts)).slice(0, 20),
                                form_actions: Array.from(new Set(formActions)).slice(0, 15),
                                meta_tags: metaTags,
                            };
                        }"""
                    )
                    if isinstance(html_metadata, dict):
                        rec["html_metadata"] = html_metadata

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
                                rec["qr_image_sha256"] = hashlib.sha256(qr_file.read_bytes()).hexdigest()
                        else:
                            alt_txt = (await el.get_attribute("alt") or "").lower()
                            if "qr" in alt_txt:
                                unreadable_qr_count += 1
                except PWError as e:
                    rec["error_detail"] = f"Partial capture: {e.message.splitlines()[0]}"

            if failed:
                rec["outcome"], rec["error_detail"] = failed
            else:
                rec["outcome"] = classify(
                    rec["http_status"], rec["final_url"], text, has_pw, has_captcha, rec["final_url"] != target_url
                )
            rec["text_excerpt"] = " ".join(text.split())[:4000]
            rec["qr_payloads"] = qr_payloads
            rec["forms"] = [{"has_password_field": has_pw, "has_payment_field": has_card}] if (has_pw or has_card) else []
            apk_links = sorted({u for u in [*links, *APK_RE.findall(text)] if u.lower().split("?")[0].endswith(".apk")})
            extracted_contacts = extract_contacts(text, contact_hrefs)
            rec["contacts"] = {
                "phones": extracted_contacts["phones"][:10],
                "emails": extracted_contacts["emails"][:10],
                "apk_links": apk_links[:10],
                "telegram": extracted_contacts["telegram"][:10],
                "whatsapp": extracted_contacts["whatsapp"][:10],
            }
            rec["payment"] = payment_intel(
                text,
                hosts,
                has_card,
                qr_payloads,
                upi_links,
                payment_links,
                card_selectors,
                rec["qr_image_path"],
                rec["final_url"],
                image_payment_hints,
                unreadable_qr_count,
            )
            rec["signals"] = {
                "has_login_form": bool(has_pw),
                "has_registration_form": bool(has_reg),
                "has_payment_page": bool(has_card or rec["payment"]["methods"]),
                "contacts": extracted_contacts,
                "suspicious_claims": detect_suspicious_claims(text, rec["final_url"]),
            }
        finally:
            await browser.close()

    file_hashes = []
    if rec.get("screenshot_path") and (folder / "page.png").exists():
        b = (folder / "page.png").read_bytes()
        file_hashes.append({
            "file_kind": "screenshot",
            "file_path": rec["screenshot_path"],
            "sha256": rec["screenshot_sha256"] or hashlib.sha256(b).hexdigest(),
            "size_bytes": len(b),
        })
    if rec.get("html_sha256") and (folder / "page.html").exists():
        b = (folder / "page.html").read_bytes()
        file_hashes.append({
            "file_kind": "html",
            "file_path": str(folder / "page.html"),
            "sha256": rec["html_sha256"],
            "size_bytes": len(b),
        })
    if rec.get("qr_image_path") and (folder / "qr.png").exists():
        b = (folder / "qr.png").read_bytes()
        qr_hash = rec.get("qr_image_sha256") or hashlib.sha256(b).hexdigest()
        rec["qr_image_sha256"] = qr_hash
        file_hashes.append({
            "file_kind": "qr_image",
            "file_path": rec["qr_image_path"],
            "sha256": qr_hash,
            "size_bytes": len(b),
        })

    record_path = folder / "record.json"
    rec["file_hashes"] = file_hashes
    record_bytes = json.dumps(rec, indent=2, ensure_ascii=False).encode("utf-8")
    record_hash = hashlib.sha256(record_bytes).hexdigest()
    file_hashes.append({
        "file_kind": "capture_record",
        "file_path": str(record_path),
        "sha256": record_hash,
        "size_bytes": len(record_bytes),
    })
    rec["file_hashes"] = file_hashes
    with record_path.open("xb") as stream:
        stream.write(record_bytes)
    final_record_hash = hashlib.sha256(record_path.read_bytes()).hexdigest()
    rec["file_hashes"][-1]["sha256"] = final_record_hash
    rec["file_hashes"][-1]["size_bytes"] = record_path.stat().st_size

    manifest_lines = [
        f"{item['sha256']}  {Path(item['file_path']).name}"
        for item in rec["file_hashes"]
    ]
    if manifest_lines:
        (folder / "manifest.sha256").write_text("\n".join(manifest_lines) + "\n", encoding="utf-8")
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
