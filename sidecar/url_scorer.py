"""Local ML URL lexical risk scorer for Kavalan sidecar.

Lazily loads ``sidecar/models/url_lexical_model.joblib`` and computes the
exact 23 lexical features used during training in ``scripts/train_url_classifier.py``.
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

# Exact lists from scripts/train_url_classifier.py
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
    "axisbank.com", "npci.org.in", "rbi.org.in", "cybercrime.gov.in",
}
TRUSTED_TLDS_OR_SUFFIXES = (".gov.in", ".nic.in", ".ac.in", ".edu.in", ".sbi")
IPV4_RE = re.compile(r"^\d{1,3}(\.\d{1,3}){3}$")

_model: Any = None
_model_load_attempted = False


def _shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def extract_features(url: str) -> np.ndarray:
    """Extract the 23 lexical features matching training order as a (1, 23) float32 array."""
    raw = str(url).strip().lower()
    raw_for_parse = "http://" + raw if "://" not in raw else raw

    try:
        parsed = urlparse(raw_for_parse)
        host = parsed.hostname or ""
        path = parsed.path or ""
        query = parsed.query or ""
    except ValueError:
        host, path, query = "", "", ""

    parts = [p for p in host.split(".") if p]
    tld = parts[-1] if parts else ""
    subdomain_depth = max(0, len(parts) - 2)

    digits = sum(ch.isdigit() for ch in raw)
    specials = sum(ch in "-_@?=&#%" for ch in raw)
    kw_hits = sum(kw in raw for kw in LURE_KEYWORDS)
    brand_hits = sum(br in host for br in INDIAN_BRANDS)

    features = [
        len(raw),                           # url_len
        len(host),                          # host_len
        len(path),                          # path_len
        len(query),                         # query_len
        raw.count("."),                     # dot_count
        raw.count("-"),                     # dash_count
        raw.count("_"),                     # underscore_count
        raw.count("/"),                     # slash_count
        raw.count("@"),                     # at_count
        raw.count("?"),                     # question_count
        raw.count("="),                     # equal_count
        digits,                             # digit_count
        digits / max(len(raw), 1),          # digit_ratio
        specials,                           # special_count
        subdomain_depth,                    # subdomain_depth
        float(bool(IPV4_RE.match(host))),   # is_ip_host
        float(tld in SUSPICIOUS_TLDS),      # suspicious_tld
        float(raw.startswith("https://")),  # is_https
        float(".apk" in raw),               # has_apk
        kw_hits,                            # lure_keyword_hits
        brand_hits,                         # indian_brand_hits
        _shannon_entropy(host),             # host_entropy
        _shannon_entropy(path),             # path_entropy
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
    """Score a URL with the local lexical HistGradientBoosting model."""
    model = _get_model()
    if model is None or not str(url or "").strip():
        return {"available": False, "ml_risk_score": None, "ml_prob": None}

    try:
        X = extract_features(url)
        raw_prob = float(model.predict_proba(X)[0][1])
        prob = raw_prob
        calibration = None

        parsed = urlparse("http://" + str(url).strip().lower() if "://" not in str(url) else str(url).strip().lower())
        host = (parsed.hostname or "").rstrip(".")
        bare_host = host[4:] if host.startswith("www.") else host
        path = parsed.path or ""
        feats = X[0]
        # Indices from extract_features(): dash_count=5, at_count=8, subdomain_depth=14,
        # is_ip_host=15, suspicious_tld=16, has_apk=18, lure_keyword_hits=19
        has_suspicious_lexical = bool(
            feats[8] > 0 or feats[15] > 0 or feats[16] > 0 or feats[18] > 0 or feats[19] > 0
        )

        if not has_suspicious_lexical and (
            bare_host in TRUSTED_EXACT_DOMAINS or any(bare_host.endswith(suf) for suf in TRUSTED_TLDS_OR_SUFFIXES)
        ):
            prob = min(raw_prob, 0.08)
            calibration = "trusted_domain_allowlist"
        elif (
            not has_suspicious_lexical
            and feats[20] == 0
            and feats[5] <= 1
            and (feats[14] == 0 or host.startswith("www."))
            and len(path) <= 1
        ):
            prob = min(raw_prob, 0.25)
            calibration = "clean_root_damping"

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
