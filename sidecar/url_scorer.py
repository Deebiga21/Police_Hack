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
        prob = float(model.predict_proba(X)[0][1])
        return {
            "available": True,
            "ml_prob": round(prob, 4),
            "ml_risk_score": int(round(prob * 100)),
            "model_name": MODEL_NAME,
        }
    except Exception:
        return {"available": False, "ml_risk_score": None, "ml_prob": None}
