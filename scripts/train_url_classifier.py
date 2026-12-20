"""
Kavalan — Fast Local URL Risk Classifier Trainer
Trains two HistGradientBoosting classifiers:
  1. url_lexical_model.joblib   <- trained on malicious_phish.csv (~651k URLs) + synthetic Indian cybercrime calibration
  2. mendeley_full_model.joblib <- trained on dataset_full.csv (111 DNS/WHOIS/SSL features)

Uses 100% scheme- and www.-invariant lexical features so Kaggle's http(s):// and www. dataset
artifacts do not cause false positives on legitimate HTTPS URLs.
"""

from __future__ import annotations

import json
import math
import random
import re
import shutil
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import classification_report, roc_auc_score
from sklearn.model_selection import train_test_split

SCRIPTS_DIR = Path(__file__).resolve().parent
RAW_MENDELEY = SCRIPTS_DIR / "data" / "raw" / "mendeley_phishing" / "dataset_full.csv"
RAW_MALICIOUS = SCRIPTS_DIR / "data" / "raw" / "malicious_urls" / "malicious_phish.csv"
OUT_DIR = SCRIPTS_DIR / "data" / "models"
SIDECAR_MODELS_DIR = SCRIPTS_DIR.parent / "sidecar" / "models"
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Risk heuristics tailored to Indian cybercrime lures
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


def shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def extract_url_features(url: str) -> list[float]:
    """Extract 23 scheme- and www.-invariant lexical features."""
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

    return [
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
        untrusted_brand_hit,                       # 17: untrusted_brand_hit (replaces leaky is_https)
        float(".apk" in canon),                    # 18: has_apk
        kw_hits,                                   # 19: lure_keyword_hits
        brand_hits,                                # 20: indian_brand_hits
        shannon_entropy(bare_host),                # 21: host_entropy
        shannon_entropy(norm_path),                # 22: path_entropy
    ]


LEXICAL_FEATURE_NAMES = [
    "url_len", "host_len", "path_len", "query_len",
    "dot_count", "dash_count", "underscore_count", "slash_count",
    "at_count", "question_count", "equal_count",
    "digit_count", "digit_ratio", "special_count", "subdomain_depth",
    "is_ip_host", "suspicious_tld", "untrusted_brand_hit", "has_apk",
    "lure_keyword_hits", "indian_brand_hits", "host_entropy", "path_entropy",
]


def generate_synthetic_calibration_rows(seed: int = 42) -> tuple[list[str], list[int]]:
    """Generate deterministic synthetic benign & Indian-cybercrime phishing URLs to counter
    Kaggle malicious_phish.csv's bare-root and Indian-brand sparsity (zero real PII)."""
    rng = random.Random(seed)
    urls: list[str] = []
    labels: list[int] = []

    benign_words = [
        "chennai", "madras", "tamil", "library", "science", "history", "museum",
        "weather", "transit", "railway", "metro", "archive", "journal", "college",
        "academy", "research", "health", "hospital", "clinic", "garden", "botany",
        "music", "cinema", "sports", "cricket", "news", "daily", "herald", "times",
        "portal", "campus", "studio", "design", "cloud", "devdocs", "opensource",
        "handbook", "manual", "reference", "culture", "heritage", "tourism", "forest",
    ]
    benign_tlds = ["com", "org", "net", "in", "co.in", "edu", "gov.in", "nic.in", "ac.in", "edu.in"]
    benign_paths = [
        "", "/", "/about", "/contact", "/services", "/docs/getting-started",
        "/wiki/Tamil_Nadu_Police", "/wiki/Chennai_Metropolitan", "/news/2026/update",
        "/personal/ways-to-bank", "/Citizen/PortalLogin.aspx", "/departments/home",
        "/en/guide/overview", "/articles/cyber-safety", "/academics/admissions",
    ]
    official_hosts = [
        "onlinesbi.sbi", "sbi.co.in", "hdfcbank.com", "icicibank.com", "axisbank.com",
        "tnesevai.tn.gov.in", "cybercrime.gov.in", "tangedco.org", "tnebnet.org",
        "en.wikipedia.org", "google.com", "github.com", "rbi.org.in", "npci.org.in",
    ]

    # ~20,000 synthetic benign URLs (balanced bare roots + deep paths + official portals)
    for i in range(20_000):
        scheme = rng.choice(["https://", "http://", ""])
        www = "www." if rng.random() < 0.35 else ""
        if i % 5 == 0:
            host = rng.choice(official_hosts)
            path = rng.choice(benign_paths)
        elif i % 2 == 0:
            w1 = rng.choice(benign_words)
            w2 = rng.choice(benign_words) if rng.random() < 0.55 else ""
            sep = "-" if (w2 and rng.random() < 0.3) else ""
            tld = rng.choice(benign_tlds)
            host = f"{w1}{sep}{w2}.{tld}"
            path = "" if rng.random() < 0.7 else "/"
        else:
            w1 = rng.choice(benign_words)
            w2 = rng.choice(benign_words)
            tld = rng.choice(benign_tlds)
            sub = rng.choice(["", "en.", "docs.", "portal.", "info."])
            host = f"{sub}{w1}.{tld}"
            path = f"/{rng.choice(['wiki', 'docs', 'news', 'guide', 'personal'])}/{w1}_{w2}"
        urls.append(f"{scheme}{www}{host}{path}")
        labels.append(0)

    phish_suffixes = ["india", "ebill", "portal", "care", "helpdesk", "kyc", "verify", "update", "online", "support", "reward", "netbanking", "login"]
    phish_tlds = ["xyz", "top", "icu", "vip", "online", "site", "click", "buzz", "cc", "work", "club", "shop", "live"]
    std_tlds = ["com", "in", "net", "org", "co"]
    phish_paths = [
        "", "/", "/login", "/login?otp=1", "/verify/kyc", "/auth", "/secure/account",
        "/claim/reward", "/pay/upi?ref=991", "/netbanking/verify", "/update-pan",
    ]
    apk_names = ["PMKisan_Update.apk", "SBI_Yono_KYC.apk", "TNEB_Bill.apk", "RTO_Challan.apk", "HDFC_Reward.apk"]

    # ~20,000 synthetic Indian cybercrime phishing URLs
    for i in range(20_000):
        scheme = rng.choice(["http://", "https://"])
        brand = rng.choice(INDIAN_BRANDS)
        suf = rng.choice(phish_suffixes)
        mode = i % 5
        if mode == 0:
            # Brand-impersonation look-alike on standard TLD (bare root or path)
            tld = rng.choice(std_tlds)
            sep = rng.choice(["-", ""])
            host = f"{brand}{sep}{suf}.{tld}"
            path = rng.choice(["", "/", rng.choice(phish_paths)])
        elif mode == 1:
            # Suspicious TLD + lure keywords
            tld = rng.choice(phish_tlds)
            host = f"{brand}-{suf}-{rng.choice(phish_suffixes)}.{tld}"
            path = rng.choice(phish_paths)
        elif mode == 2:
            # Malicious APK delivery URL
            tld = rng.choice(phish_tlds + std_tlds)
            host = f"{rng.choice(['pm-kisan', 'rto-challan', 'tneb-bill', brand])}-{suf}.{tld}"
            path = "/" + rng.choice(apk_names)
        elif mode == 3:
            # Raw IPv4 phishing host
            host = f"{rng.randint(11, 220)}.{rng.randint(1, 250)}.{rng.randint(1, 250)}.{rng.randint(1, 250)}"
            path = f"/{brand}{rng.choice(phish_paths)}"
        else:
            # Deep subdomain brand spoofing
            tld = rng.choice(phish_tlds)
            host = f"online{brand}.{brand}.{suf}-account-now.{tld}"
            path = rng.choice(phish_paths)
        urls.append(f"{scheme}{host}{path}")
        labels.append(1)

    return urls, labels


def make_classifier() -> HistGradientBoostingClassifier:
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
    print(f"      Kaggle rows after dedup: {len(df):,} | Classes: {df['type'].value_counts().to_dict()}")

    base_urls = df["url"].astype(str).tolist()
    base_y = (df["type"].str.lower() != "benign").astype(int).tolist()

    syn_urls, syn_y = generate_synthetic_calibration_rows(seed=42)
    all_urls = base_urls + syn_urls
    y = np.array(base_y + syn_y, dtype=np.int32)
    print(f"      Total rows with synthetic calibration: {len(all_urls):,}")

    print("      Extracting scheme-invariant lexical features ...")
    X = np.array([extract_url_features(u) for u in all_urls], dtype=np.float32)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    clf = make_classifier()
    clf.fit(X_train, y_train)

    y_pred = clf.predict(X_test)
    y_prob = clf.predict_proba(X_test)[:, 1]
    auc = roc_auc_score(y_test, y_prob)
    print(f"      [Malicious URLs + Calibration] ROC-AUC: {auc:.4f}")
    print(classification_report(y_test, y_pred, target_names=["benign", "malicious"]))

    model_path = OUT_DIR / "url_lexical_model.joblib"
    joblib.dump(
        {"model": clf, "features": LEXICAL_FEATURE_NAMES, "task": "binary_url_risk"},
        model_path,
    )
    print(f"      Saved -> {model_path}")
    if SIDECAR_MODELS_DIR.exists():
        dst = SIDECAR_MODELS_DIR / "url_lexical_model.joblib"
        shutil.copy2(model_path, dst)
        print(f"      Synced -> {dst}")

    return {
        "dataset": "malicious_phish.csv + synthetic_indian_calibration",
        "rows": int(len(all_urls)),
        "scheme_invariant": True,
        "roc_auc": round(float(auc), 4),
    }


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

    clf = make_classifier()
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
    if SIDECAR_MODELS_DIR.exists():
        dst = SIDECAR_MODELS_DIR / "mendeley_full_model.joblib"
        shutil.copy2(model_path, dst)
        print(f"      Synced -> {dst}")

    return {
        "dataset": "dataset_full.csv",
        "rows": int(len(df)),
        "features": int(X.shape[1]),
        "roc_auc": round(float(auc), 4),
    }


def main() -> None:
    print("Backend: sklearn HistGradientBoostingClassifier (scheme-invariant)")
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
    if SIDECAR_MODELS_DIR.exists():
        shutil.copy2(meta_path, SIDECAR_MODELS_DIR / "training_metrics.json")
    print(f"\nDone. Metrics saved -> {meta_path}")


if __name__ == "__main__":
    main()
