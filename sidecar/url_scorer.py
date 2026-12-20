"""Local ML URL lexical risk scorer for Kavalan sidecar.

Lazily loads ``sidecar/models/url_lexical_model.joblib`` and computes the
exact 23 scheme- and www.-invariant lexical features used during training
in ``scripts/train_url_classifier.py``.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import joblib
import numpy as np

MODEL_PATH = Path(__file__).resolve().parent / "models" / "url_lexical_model.joblib"
MODEL_NAME = "url_lexical_hist_gbdt"

# Exact lists mirrored from scripts/train_url_classifier.py
SUSPICIOUS_TLDS = {
    "xyz", "top", "vip", "club", "shop", "live", "online", "site", "info",
    "click", "link", "work", "buzz", "tk", "ml", "ga", "cf", "gq", "apk", "cc", "icu",
}
LURE_KEYWORDS = (
    "login", "signin", "verify", "kyc", "update", "secure", "account", "bank",
    "upi", "pay", "refund", "bonus", "reward", "task", "job", "loan", "credit",
    "wallet", "otp", "pan", "aadhaar", "claim", "free", "gift", "support",
)
INDIAN_BRANDS = (
    "sbi", "hdfc", "icici", "axis", "kotak", "pnb", "canara", "tneb", "tnesevai",
    "indiapost", "trai", "paytm", "phonepe", "gpay", "bhim", "epfo", "incometax",
)
TRUSTED_EXACT_DOMAINS = {
    "example.com", "example.org", "example.net",
    "onlinesbi.sbi", "sbi.co.in", "hdfcbank.com", "icicibank.com",
    "axisbank.com", "kotak.com", "pnbindia.in", "canarabank.com",
    "tangedco.org", "tnebnet.org", "npci.org.in", "rbi.org.in",
    "cybercrime.gov.in", "paytm.com", "phonepe.com",
}
TRUSTED_REGISTRABLE_DOMAINS = (
    "wikipedia.org", "wikimedia.org", "google.com", "google.co.in",
    "github.com", "microsoft.com", "apple.com", "mozilla.org",
    "hdfcbank.com", "icicibank.com", "axisbank.com", "sbi.co.in",
    "tangedco.org", "tnebnet.org", "npci.org.in", "rbi.org.in",
)
TRUSTED_TLDS_OR_SUFFIXES = (".gov.in", ".nic.in", ".ac.in", ".edu.in", ".res.in", ".sbi")
IPV4_RE = re.compile(r"^\d{1,3}(\.\d{1,3}){3}$")

_model: Any = None
_model_load_attempted = False


def is_trusted_official_host(bare_host: str) -> bool:
    h = bare_host.strip().lower().rstrip(".")
    if not h:
        return False
    if h in TRUSTED_EXACT_DOMAINS:
        return True
    if any(h.endswith(suf) for suf in TRUSTED_TLDS_OR_SUFFIXES):
        return True
    if any(h == d or h.endswith("." + d) for d in TRUSTED_REGISTRABLE_DOMAINS):
        return True
    return False


def _shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def extract_features(url: str) -> np.ndarray:
    """Extract the 23 scheme- and www.-invariant lexical features matching training order."""
    raw_in = str(url).strip().lower()
    raw_for_parse = "http://" + raw_in if "://" not in raw_in else raw_in

    try:
        parsed = urlparse(raw_for_parse)
        host = (parsed.hostname or "").rstrip(".")
        bare_host = host[4:] if host.startswith("www.") else host
        norm_path = (parsed.path or "").rstrip("/")
        query = parsed.query or ""
        netloc = parsed.netloc or ""
    except ValueError:
        bare_host, norm_path, query, netloc = "", "", "", ""

    has_at = 1.0 if "@" in (netloc or raw_in.split("/", 1)[0]) else 0.0
    canon = bare_host + norm_path + ("?" + query if query else "")

    parts = [p for p in bare_host.split(".") if p]
    tld = parts[-1] if parts else ""
    subdomain_depth = max(0, len(parts) - 2)

    digits = sum(ch.isdigit() for ch in canon)
    specials = sum(ch in "-_@?=&#%" for ch in canon)
    kw_hits = sum(kw in canon for kw in LURE_KEYWORDS)
    brand_hits = sum(br in bare_host for br in INDIAN_BRANDS)
    untrusted_brand_hit = float(brand_hits > 0 and not is_trusted_official_host(bare_host))

    features = [
        len(canon),                                # 0: url_len
        len(bare_host),                            # 1: host_len
        len(norm_path),                            # 2: path_len
        len(query),                                # 3: query_len
        canon.count("."),                          # 4: dot_count
        canon.count("-"),                          # 5: dash_count
        canon.count("_"),                          # 6: underscore_count
        canon.count("/"),                          # 7: slash_count
        max(float(canon.count("@")), has_at),      # 8: at_count
        canon.count("?"),                          # 9: question_count
        canon.count("="),                          # 10: equal_count
        digits,                                    # 11: digit_count
        digits / max(len(canon), 1),               # 12: digit_ratio
        specials,                                  # 13: special_count
        subdomain_depth,                           # 14: subdomain_depth
        float(bool(IPV4_RE.match(bare_host))),     # 15: is_ip_host
        float(tld in SUSPICIOUS_TLDS),             # 16: suspicious_tld
        untrusted_brand_hit,                       # 17: untrusted_brand_hit
        float(".apk" in canon),                    # 18: has_apk
        kw_hits,                                   # 19: lure_keyword_hits
        brand_hits,                                # 20: indian_brand_hits
        _shannon_entropy(bare_host),               # 21: host_entropy
        _shannon_entropy(norm_path),               # 22: path_entropy
    ]
    return np.array([features], dtype=np.float32)


def _get_model() -> Any:
    global _model, _model_load_attempted
    if not _model_load_attempted:
        _model_load_attempted = True
        try:
            if MODEL_PATH.is_file():
                loaded = joblib.load(MODEL_PATH)
                _model = loaded["model"] if isinstance(loaded, dict) and "model" in loaded else loaded
        except Exception:
            _model = None
    return _model


def score_url(url: str) -> dict[str, Any]:
    """Score a URL with the local scheme-invariant lexical HistGradientBoosting model."""
    model = _get_model()
    if model is None or not str(url or "").strip():
        return {"available": False, "ml_risk_score": None, "ml_prob": None}

    try:
        X = extract_features(url)
        raw_prob = float(model.predict_proba(X)[0][1])
        prob = raw_prob
        calibration = None

        raw_in = str(url).strip().lower()
        parsed = urlparse("http://" + raw_in if "://" not in raw_in else raw_in)
        host = (parsed.hostname or "").rstrip(".")
        bare_host = host[4:] if host.startswith("www.") else host
        feats = X[0]

        # Official domains & .gov.in/.nic.in/.sbi are trusted unless @ userinfo or .apk is present
        if is_trusted_official_host(bare_host) and feats[8] == 0 and feats[18] == 0:
            prob = min(raw_prob, 0.08)
            calibration = "trusted_domain_allowlist"

        out = {
            "available": True,
            "ml_prob": round(prob, 4),
            "ml_risk_score": int(round(prob * 100)),
            "model_name": MODEL_NAME,
        }
        if calibration:
            out["calibration"] = calibration
        return out
    except Exception:
        return {"available": False, "ml_risk_score": None, "ml_prob": None}
