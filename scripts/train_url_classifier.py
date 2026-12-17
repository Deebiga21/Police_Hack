"""
Kavalan — Fast Local URL Risk Classifier Trainer
Trains two LightGBM (with HistGradientBoosting fallback) classifiers:
  1. url_lexical_model.joblib   <- trained on malicious_phish.csv (~651k raw URLs)
  2. mendeley_full_model.joblib <- trained on dataset_full.csv (111 DNS/WHOIS/SSL features)

Saves artifacts + metrics into:
  ../sidecar/models/  (or ./data/models/ if sidecar/ isn't adjacent)
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import classification_report, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.ensemble import HistGradientBoostingClassifier

try:
    from lightgbm import LGBMClassifier
    HAS_LGBM = False
except ImportError:
    from sklearn.ensemble import HistGradientBoostingClassifier
    HAS_LGBM = False

# Paths (matching your local repo layout)
SCRIPTS_DIR = Path(__file__).resolve().parent
RAW_MENDELEY = SCRIPTS_DIR / "data" / "raw" / "mendeley_phishing" / "dataset_full.csv"
RAW_MALICIOUS = SCRIPTS_DIR / "data" / "raw" / "malicious_urls" / "malicious_phish.csv"
OUT_DIR = SCRIPTS_DIR / "data" / "models"
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Risk heuristics tailored to Indian cybercrime lures
SUSPICIOUS_TLDS = {
    "xyz", "top", "vip", "club", "shop", "live", "online", "site", "info",
    "click", "link", "work", "buzz", "tk", "ml", "ga", "cf", "gq", "apk", "cc", "icu"
}
LURE_KEYWORDS = (
    "login", "signin", "verify", "kyc", "update", "secure", "account", "bank",
    "upi", "pay", "refund", "bonus", "reward", "task", "job", "loan", "credit",
    "wallet", "otp", "pan", "aadhaar", "claim", "free", "gift", "support"
)
INDIAN_BRANDS = (
    "sbi", "hdfc", "icici", "axis", "kotak", "pnb", "canara", "tneb", "tnesevai",
    "indiapost", "trai", "paytm", "phonepe", "gpay", "bhim", "epfo", "incometax"
)
IPV4_RE = re.compile(r"^\d{1,3}(\.\d{1,3}){3}$")


def shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def extract_url_features(url: str) -> list[float]:
    raw = str(url).strip().lower()
    if "://" not in raw:
        raw_for_parse = "http://" + raw
    else:
        raw_for_parse = raw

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

    return [
        len(raw),                                  # url_len
        len(host),                                 # host_len
        len(path),                                 # path_len
        len(query),                                # query_len
        raw.count("."),                            # dot_count
        raw.count("-"),                            # dash_count
        raw.count("_"),                            # underscore_count
        raw.count("/"),                            # slash_count
        raw.count("@"),                            # at_count
        raw.count("?"),                            # question_count
        raw.count("="),                            # equal_count
        digits,                                    # digit_count
        digits / max(len(raw), 1),                 # digit_ratio
        specials,                                  # special_count
        subdomain_depth,                           # subdomain_depth
        float(bool(IPV4_RE.match(host))),          # is_ip_host
        float(tld in SUSPICIOUS_TLDS),             # suspicious_tld
        float(raw.startswith("https://")),         # is_https
        float(".apk" in raw),                      # has_apk
        kw_hits,                                   # lure_keyword_hits
        brand_hits,                                # indian_brand_hits
        shannon_entropy(host),                     # host_entropy
        shannon_entropy(path),                     # path_entropy
    ]


LEXICAL_FEATURE_NAMES = [
    "url_len", "host_len", "path_len", "query_len",
    "dot_count", "dash_count", "underscore_count", "slash_count",
    "at_count", "question_count", "equal_count",
    "digit_count", "digit_ratio", "special_count", "subdomain_depth",
    "is_ip_host", "suspicious_tld", "is_https", "has_apk",
    "lure_keyword_hits", "indian_brand_hits", "host_entropy", "path_entropy",
]


def make_classifier(binary: bool = True):
    if HAS_LGBM:
        return LGBMClassifier(
            n_estimators=300,
            learning_rate=0.06,
            num_leaves=63,
            subsample_for_bin=100_000,
            colsample_bytree=0.85,
            subsample=0.85,
            random_state=42,
            n_jobs=-1,
            objective="binary" if binary else "multiclass",
            verbose=-1,
        )
    return HistGradientBoostingClassifier(
        max_iter=250,
        learning_rate=0.07,
        max_leaf_nodes=63,
        random_state=42,
    )


def train_lexical_model() -> dict:
    print(f"\n[1/2] Loading {RAW_MALICIOUS} ...")
    df = pd.read_csv(RAW_MALICIOUS)
    df = df.dropna(subset=["url", "type"]).drop_duplicates(subset=["url"])
    print(f"      Rows after dedup: {len(df):,} | Classes: {df['type'].value_counts().to_dict()}")

    # Binary label: 0 = benign, 1 = malicious (phishing/defacement/malware)
    y = (df["type"].str.lower() != "benign").astype(int).to_numpy()

    print("      Extracting lexical features (this takes ~10-20s) ...")
    X = np.array([extract_url_features(u) for u in df["url"]], dtype=np.float32)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    clf = make_classifier(binary=True)
    clf.fit(X_train, y_train)

    y_pred = clf.predict(X_test)
    y_prob = clf.predict_proba(X_test)[:, 1]
    auc = roc_auc_score(y_test, y_prob)
    print(f"      [Malicious URLs] ROC-AUC: {auc:.4f}")
    print(classification_report(y_test, y_pred, target_names=["benign", "malicious"]))

    model_path = OUT_DIR / "url_lexical_model.joblib"
    joblib.dump(
        {"model": clf, "features": LEXICAL_FEATURE_NAMES, "task": "binary_url_risk"},
        model_path,
    )
    print(f"      Saved -> {model_path}")
    return {"dataset": "malicious_phish.csv", "rows": int(len(df)), "roc_auc": round(float(auc), 4)}


def train_mendeley_model() -> dict:
    print(f"\n[2/2] Loading {RAW_MENDELEY} ...")
    df = pd.read_csv(RAW_MENDELEY)
    target_col = "phishing" if "phishing" in df.columns else df.columns[-1]
    X = df.drop(columns=[target_col]).apply(pd.to_numeric, errors="coerce").fillna(-1)
    y = df[target_col].astype(int).to_numpy()
    print(f"      Rows: {len(df):,} | Features: {X.shape[1]} | Target: {target_col}")

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    clf = make_classifier(binary=True)
    clf.fit(X_train, y_train)

    y_pred = clf.predict(X_test)
    y_prob = clf.predict_proba(X_test)[:, 1]
    auc = roc_auc_score(y_test, y_prob)
    print(f"      [Mendeley Full] ROC-AUC: {auc:.4f}")
    print(classification_report(y_test, y_pred, target_names=["legitimate", "phishing"]))

    model_path = OUT_DIR / "mendeley_full_model.joblib"
    joblib.dump(
        {"model": clf, "features": list(X.columns), "task": "binary_phishing_telemetry"},
        model_path,
    )
    print(f"      Saved -> {model_path}")
    return {"dataset": "dataset_full.csv", "rows": int(len(df)), "features": int(X.shape[1]), "roc_auc": round(float(auc), 4)}


def main() -> None:
    print(f"Backend: {'LightGBM' if HAS_LGBM else 'sklearn HistGradientBoostingClassifier'}")
    metrics = {}
    if RAW_MALICIOUS.exists():
        metrics["url_lexical"] = train_lexical_model()
    else:
        print(f"SKIP: {RAW_MALICIOUS} not found.")

    if RAW_MENDELEY.exists():
        metrics["mendeley_full"] = train_mendeley_model()
    else:
        print(f"SKIP: {RAW_MENDELEY} not found.")

    meta_path = OUT_DIR / "training_metrics.json"
    meta_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"\nDone. Metrics saved -> {meta_path}")


if __name__ == "__main__":
    main()
