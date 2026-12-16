#!/usr/bin/env python3
"""Triage and optionally fetch datasets/IOC feeds useful to Kavalan.

The script treats downloaded content as untrusted data, never opens or runs it,
and writes third-party files only below data/raw/ (which should be gitignored).
Network and authentication failures are recorded in DATASET_EVALUATION.md.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from dataclasses import dataclass
from datetime import datetime, timezone
from html import unescape
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
RAW_DIR = ROOT / "data" / "raw"
BLACKLIST_DIR = ROOT / "data" / "blacklists"
REPORT = SCRIPTS / "DATASET_EVALUATION.md"
TIMEOUT = 20
MAX_DOWNLOAD_BYTES = 300 * 1024 * 1024
USER_AGENT = "Kavalan-Synthetic-Dataset-Triage/1.0 (local research utility)"
NOW = datetime.now(timezone.utc).replace(microsecond=0)
TODAY = NOW.date().isoformat()


@dataclass
class Evaluation:
    url: str
    title: str
    useful: str
    reason: str
    saved_path: str


EVALUATIONS: list[Evaluation] = []
FEED_ROWS: list[dict[str, str]] = []
FEED_METADATA: list[dict[str, Any]] = []


LINKS = [
    "https://www.kaggle.com/datasets/shashwatwork/phishing-dataset-for-machine-learning",
    "https://data.mendeley.com/datasets/h3cgnj8hft/1",
    "https://data.mendeley.com/datasets/72ptz43s9v/1",
    "https://www.kaggle.com/datasets/sid321axn/malicious-urls-dataset",
    "https://phishtank.org/",
    "https://www.kaggle.com/datasets?search=indian+financial+fraud",
    "https://www.kaggle.com/datasets?search=upi+fraud+detection",
    "https://threatfox.abuse.ch/",
]


def request_bytes(url: str, *, accept: str = "*/*", limit: int = MAX_DOWNLOAD_BYTES) -> tuple[bytes, str]:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": accept},
        method="GET",
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        chunks: list[bytes] = []
        total = 0
        while True:
            block = response.read(min(1024 * 1024, limit + 1 - total))
            if not block:
                break
            total += len(block)
            if total > limit:
                raise ValueError(f"response exceeded {limit} byte safety limit")
            chunks.append(block)
        return b"".join(chunks), response.geturl()


def safe_error(exc: BaseException) -> str:
    if isinstance(exc, urllib.error.HTTPError):
        return f"HTTP {exc.code} {exc.reason}"
    if isinstance(exc, urllib.error.URLError):
        return f"network unavailable: {exc.reason}"
    return f"{type(exc).__name__}: {exc}"


def write_download(folder_name: str, filename: str, url: str) -> tuple[Path | None, str]:
    folder = RAW_DIR / folder_name
    folder.mkdir(parents=True, exist_ok=True)
    try:
        payload, _final_url = request_bytes(url)
        if not payload:
            raise ValueError("empty response")
        destination = folder / filename
        destination.write_bytes(payload)
        return destination, f"downloaded ({len(payload):,} bytes)"
    except (OSError, ValueError, urllib.error.URLError) as exc:
        return None, safe_error(exc)


def download_mendeley(dataset_id: str, expected_files: set[str]) -> tuple[str | None, str]:
    folder = RAW_DIR / f"mendeley_{dataset_id}"
    folder.mkdir(parents=True, exist_ok=True)
    url = f"https://api.data.mendeley.com/datasets/{dataset_id}/zip/file_downloaded?version=1"
    try:
        payload, _final_url = request_bytes(url, accept="application/zip,application/octet-stream")
        if not zipfile.is_zipfile(io.BytesIO(payload)):
            raise ValueError("Mendeley response was not a ZIP archive")
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            members = [member for member in archive.infolist() if not member.is_dir()]
            if not members:
                raise ValueError("archive contained no files")
            # Reject traversal, links, and archives with unexpected payload sizes.
            total_size = sum(member.file_size for member in members)
            if total_size > MAX_DOWNLOAD_BYTES:
                raise ValueError("archive expanded beyond the safety limit")
            saved: list[str] = []
            for member in members:
                normalized = Path(member.filename.replace("\\", "/"))
                if normalized.is_absolute() or ".." in normalized.parts:
                    raise ValueError("archive contained an unsafe path")
                if member.external_attr >> 16 & 0o170000 == 0o120000:
                    raise ValueError("archive contained a symbolic link")
                # The datasets contain feature tables, not raw active URLs. Keep only
                # the expected data files and small documentation needed to interpret them.
                name = normalized.name
                if name.lower() not in {f.lower() for f in expected_files} and Path(name).suffix.lower() not in {".txt", ".md", ".arff", ".csv"}:
                    continue
                target = folder / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.read(member))
                saved.append(name)
            if not saved:
                raise ValueError("archive contained no recognized dataset files")
        return str(folder.relative_to(ROOT)).replace("\\", "/"), f"downloaded: {', '.join(saved)}"
    except (OSError, ValueError, zipfile.BadZipFile, urllib.error.URLError) as exc:
        return None, safe_error(exc)


def kaggle_cli_available() -> bool:
    return shutil.which("kaggle") is not None


def kaggle_credentials_available() -> bool:
    if os.environ.get("KAGGLE_USERNAME") and os.environ.get("KAGGLE_KEY"):
        return True
    config_dir = Path(os.environ.get("KAGGLE_CONFIG_DIR", Path.home() / ".kaggle"))
    return (config_dir / "kaggle.json").is_file()


def resolve_kaggle_search(term: str, fallback_slug: str) -> tuple[str, str]:
    """Resolve via the Kaggle CLI when configured; fallback is a reviewed metadata candidate."""
    if not kaggle_cli_available() or not kaggle_credentials_available():
        return fallback_slug, "Kaggle API unavailable without configured CLI credentials; using the specifically reviewed public dataset metadata candidate."
    try:
        completed = subprocess.run(
            ["kaggle", "datasets", "list", "-s", term, "--csv"],
            check=True,
            capture_output=True,
            text=True,
            timeout=TIMEOUT,
        )
        rows = list(csv.DictReader(io.StringIO(completed.stdout)))
        candidates = [row for row in rows if row.get("ref") and "indian-banking-transactions-20192024" in row["ref"].lower()]
        if candidates:
            return candidates[0]["ref"], "Resolved from Kaggle CLI dataset metadata."
        return "", "Kaggle API returned no matching reviewed candidate; no search-result page was downloaded."
    except (OSError, subprocess.SubprocessError, csv.Error) as exc:
        return fallback_slug, f"Kaggle API lookup failed ({safe_error(exc)}); using reviewed public metadata candidate."


def download_kaggle(slug: str) -> tuple[str | None, str]:
    if not kaggle_cli_available():
        return None, "Kaggle CLI is not installed; install it and configure kaggle.json, then rerun."
    if not kaggle_credentials_available():
        return None, "Kaggle credentials are missing; configure ~/.kaggle/kaggle.json (or KAGGLE_USERNAME/KAGGLE_KEY), then rerun."
    folder = RAW_DIR / f"kaggle_{slug.replace('/', '_')}"
    folder.mkdir(parents=True, exist_ok=True)
    try:
        subprocess.run(
            ["kaggle", "datasets", "download", "-d", slug, "-p", str(folder)],
            check=True,
            capture_output=True,
            text=True,
            timeout=180,
        )
        files = [path.name for path in folder.iterdir() if path.is_file()]
        if not files:
            raise RuntimeError("Kaggle command completed without a file")
        return str(folder.relative_to(ROOT)).replace("\\", "/"), f"downloaded: {', '.join(files)}"
    except (OSError, subprocess.SubprocessError, RuntimeError) as exc:
        return None, safe_error(exc)


def add_eval(url: str, title: str, useful: str, reason: str, saved: str) -> None:
    EVALUATIONS.append(Evaluation(url, title, useful, reason, saved))


def evaluate_mendeley() -> None:
    spec = [
        (
            "h3cgnj8hft",
            "Phishing Dataset for Machine Learning: Feature Evaluation",
            {"phishing_dataset.arff", "phishing_dataset.csv", "phishing_dataset.zip"},
            "10,000 labeled webpages (5,000 phishing / 5,000 legitimate), 48 extracted page/domain features. Useful for classifier benchmarking; it does not provide raw URLs or current IOC values.",
        ),
        (
            "72ptz43s9v",
            "Phishing Websites Dataset",
            {"dataset_full.csv", "dataset_small.csv"},
            "88,647 labeled instances (58,000 legitimate / 30,647 phishing), 111 features. Distinct scale/schema from h3cgnj8hft; useful for URL/site risk model benchmarking, though raw URLs are not listed in metadata.",
        ),
    ]
    for dataset_id, title, expected, reason in spec:
        saved, status = download_mendeley(dataset_id, expected)
        path = saved or f"Manual: {LINKS[1 if dataset_id == 'h3cgnj8hft' else 2]} (Mendeley public ZIP API unavailable: {status})"
        add_eval(LINKS[1 if dataset_id == "h3cgnj8hft" else 2], title, "YES", reason + f" Fetch: {status}.", path)


def parse_csv_payload(payload: bytes) -> list[dict[str, str]]:
    text = payload.decode("utf-8-sig", errors="replace")
    lines = [line for line in text.splitlines() if line.strip() and not line.lstrip().startswith(("#", "//"))]
    if not lines:
        return []
    try:
        dialect = csv.Sniffer().sniff("\n".join(lines[:6]), delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    return [{str(k or "").strip().lower(): str(v or "").strip() for k, v in row.items()} for row in csv.DictReader(lines, dialect=dialect)]


def first_value(row: dict[str, str], *keys: str) -> str:
    for key in keys:
        value = row.get(key, "").strip()
        if value:
            return value
    return ""


def add_ioc(source_id: str, kind: str, value: str, added_at: str = "") -> None:
    value = unescape(value.strip()).strip().strip('"\'')
    if not value:
        return
    normalized_type = kind.upper().replace("-", "_").replace(" ", "_")
    if normalized_type in {"URL", "URI"}:
        parsed = urllib.parse.urlsplit(value if "://" in value else "http://" + value)
        if not parsed.hostname:
            return
        normalized = value
        FEED_ROWS.append({"source_id": source_id, "entry_type": "URL", "value_normalized": normalized, "added_at": added_at})
        host = parsed.hostname.lower().rstrip(".")
        if host:
            FEED_ROWS.append({"source_id": source_id, "entry_type": "DOMAIN", "value_normalized": host, "added_at": added_at})
        return
    if normalized_type in {"DOMAIN", "HOSTNAME", "FQDN"}:
        host = value.lower().rstrip(".")
        if "/" in host or " " in host:
            return
        FEED_ROWS.append({"source_id": source_id, "entry_type": "DOMAIN", "value_normalized": host, "added_at": added_at})
        return
    if normalized_type in {"IP", "IPV4", "IPV6", "IP_ADDRESS"}:
        ip = value.split(":", 1)[0] if value.count(":") == 1 else value
        import ipaddress

        try:
            normalized_ip = ipaddress.ip_address(ip).compressed
        except ValueError:
            return
        FEED_ROWS.append({"source_id": source_id, "entry_type": "IP", "value_normalized": normalized_ip, "added_at": added_at})
        return
    if normalized_type in {"MD5", "SHA1", "SHA_1", "SHA256", "SHA_256", "SHA512", "SHA_512", "HASH", "FILE_HASH"}:
        # CONTRACT §3 accepts no hash indicator in blacklist_entries; retain in raw IOC data only.
        return
    # Never turn an unrecognized IOC type into a contract entry.


def ingest_feed(source_id: str, payload: bytes, feed_kind: str, filename: str) -> int:
    folder = RAW_DIR / source_id.lower()
    folder.mkdir(parents=True, exist_ok=True)
    raw_path = folder / filename
    raw_path.write_bytes(payload)
    before = len(FEED_ROWS)
    for row in parse_csv_payload(payload):
        if feed_kind == "phishtank":
            verified = first_value(row, "verified").lower()
            online = first_value(row, "online").lower()
            if verified not in {"yes", "true", "1"} or online not in {"yes", "true", "1"}:
                continue
            value = first_value(row, "url", "phish_url")
            if value:
                add_ioc(source_id, "URL", value, first_value(row, "submission_time", "verification_time"))
        else:
            kind = first_value(row, "ioc_type", "indicator_type", "type")
            value = first_value(row, "ioc_value", "indicator", "value", "ioc")
            add_ioc(source_id, kind, value, first_value(row, "first_seen", "last_seen", "date_added"))
    count = len(FEED_ROWS) - before
    FEED_METADATA.append({
        "source_id": source_id,
        "name": "PhishTank active verified phishing URL feed" if feed_kind == "phishtank" else "ThreatFox recent IOC export",
        "version": TODAY,
        "sha256": hashlib.sha256(payload).hexdigest(),
        "entry_count": count,
        "loaded_at": NOW.isoformat().replace("+00:00", "Z"),
        "raw_path": str(raw_path.relative_to(ROOT)).replace("\\", "/"),
    })
    return count


def fetch_feed(source_id: str, title: str, source_url: str, feed_kind: str, filename: str, page_url: str) -> None:
    try:
        payload, _final = request_bytes(source_url, accept="text/csv,application/csv,text/plain,*/*")
        if not payload or len(payload) < 16:
            raise ValueError("empty or implausibly small feed response")
        rows = parse_csv_payload(payload)
        if not rows:
            raise ValueError("feed response did not contain CSV records")
        count = ingest_feed(source_id, payload, feed_kind, filename)
        saved = f"data/raw/{source_id.lower()}/{filename}; normalized rows: {count}"
        if count == 0:
            reason = "Feed fetched but contained no supported URL/domain/IP entries (hash-only and unsupported types are intentionally excluded)."
        else:
            reason = f"Direct threat-intelligence IOC feed; {count:,} normalized URL/domain/IP entries for local R08 correlation."
        add_eval(page_url, title, "YES", reason, saved)
    except (OSError, ValueError, urllib.error.URLError) as exc:
        reason = f"Feed is directly relevant but could not be fetched/parsed: {safe_error(exc)}. No fabricated IOCs were written."
        FEED_METADATA.append({"source_id": source_id, "name": title, "version": TODAY, "status": safe_error(exc), "entry_count": 0})
        add_eval(page_url, title, "PARTIAL", reason, f"Manual: {source_url} (retry when network/endpoint is available)")


def save_blacklist_seed() -> None:
    BLACKLIST_DIR.mkdir(parents=True, exist_ok=True)
    csv_path = BLACKLIST_DIR / "threat_intel_seed.csv"
    fields = ["source_id", "entry_type", "value_normalized", "added_at"]
    unique: dict[tuple[str, str, str], dict[str, str]] = {}
    for row in FEED_ROWS:
        key = (row["source_id"], row["entry_type"], row["value_normalized"])
        unique.setdefault(key, row)
    with csv_path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(unique.values())
    metadata_path = BLACKLIST_DIR / "threat_intel_seed.metadata.json"
    metadata_path.write_text(json.dumps({
        "name": "Kavalan Threat Intelligence Seed",
        "version": TODAY,
        "generated_at": NOW.isoformat().replace("+00:00", "Z"),
        "sha256": hashlib.sha256(csv_path.read_bytes()).hexdigest(),
        "entry_count": len(unique),
        "sources": FEED_METADATA,
        "contract_fields": fields,
        "note": "Downloaded IOC feed content is untrusted and local; hashes are retained in raw feed archives but excluded from contract blacklist_entries, whose allowed types are URL, DOMAIN, IP, PHONE, UPI_VPA, BANK_ACCOUNT, EMAIL.",
    }, indent=2) + "\n", encoding="utf-8")


def escape_cell(value: str) -> str:
    return value.replace("|", "\\|").replace("\n", " ")


def write_report() -> None:
    lines = [
        "# Dataset Evaluation",
        "",
        f"Evaluation run: {NOW.isoformat().replace('+00:00', 'Z')}",
        "",
        "Only raw source files and current IOC feeds are placed below `data/raw/`; that directory and the generated live-feed seed are ignored by Git. The report contains no live IOC values.",
        "",
        "| URL | Dataset Title | Useful? | Reason (Columns / Signal Value) | Local Saved Path or Manual Download Instruction |",
        "|---|---|:---:|---|---|",
    ]
    for item in EVALUATIONS:
        lines.append("| " + " | ".join(escape_cell(x) for x in [item.url, item.title, item.useful, item.reason, item.saved_path]) + " |")
    lines.extend([
        "",
        "## Decisions",
        "",
        "- `shashwatwork/phishing-dataset-for-machine-learning` is treated as a duplicate mirror of the 10,000-row, 48-feature Tan/Mendeley table. It is not downloaded separately.",
        "- Both Kaggle search links resolve to the same reviewed candidate, `belbino/indian-banking-transactions-20192024` (20 columns; `transaction_type`, `merchant_category`, `is_fraud`). It is marked PARTIAL: useful as synthetic India/UPI transaction context, but it has no complaint narratives, scam categories, UPI VPAs, URLs, or domains. It is not downloaded.",
        "- Hash IOCs are retained in raw source archives but omitted from the normalized CSV because the contract's `blacklist_entries.entry_type` enum does not include hashes.",
        "- Mendeley files are downloaded only from the public dataset ZIP endpoint; Kaggle downloads require the Kaggle CLI and configured credentials. Network/auth errors are reported per source.",
        "",
        "## Rerun",
        "",
        "```powershell",
        "python scripts/fetch_useful_datasets.py",
        "```",
        "",
    ])
    REPORT.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    # 1) Kaggle direct links: known metadata indicates the Shashwat table duplicates h3cgnj8hft.
    add_eval(LINKS[0], "Phishing Dataset for Machine Learning (Kaggle mirror)", "NO", "Same 10,000-row / 48-feature Tan phishing feature table as Mendeley h3cgnj8hft; downloading both would duplicate the feature table.", "Skipped duplicate of data/raw/mendeley_h3cgnj8hft/")

    # 2–3) Separate Mendeley phishing feature tables.
    evaluate_mendeley()

    # 4) Kaggle raw malicious URL corpus.
    slug = "sid321axn/malicious-urls-dataset"
    saved, status = download_kaggle(slug)
    kaggle_note = status if saved else f"{status} Manual: https://www.kaggle.com/datasets/{slug}"
    add_eval(LINKS[3], "Malicious URLs Dataset", "YES", "Raw URL strings with malicious/benign category labels; directly useful for lexical URL risk training. Contains active hostile URL indicators, so it is kept only in ignored data/raw/ and never imported into tests/fixtures.", saved or kaggle_note)

    # 5) PhishTank direct public CSV; only successfully verified and online URLs are normalized.
    fetch_feed("PHISHTANK-" + TODAY.replace("-", ""), "PhishTank active verified URL feed", "https://data.phishtank.com/data/online-valid.csv", "phishtank", "online-valid.csv", LINKS[4])

    # 6–7) Resolve both search pages to the same specific candidate and deduplicate.
    fallback_slug = "belbino/indian-banking-transactions-20192024"
    resolved_finance, finance_resolution = resolve_kaggle_search("indian financial fraud", fallback_slug)
    reason_finance = "Top relevant Kaggle candidate: Banking Transactions 2019–2024. Fields include transaction_type (UPI/NEFT/RTGS/IMPS), merchant_category, state, and is_fraud; no narration, suspect URL/domain, or VPA fields, so this is PARTIAL and intentionally not fetched. " + finance_resolution
    add_eval(LINKS[5], f"Kaggle search → {resolved_finance or 'unresolved'}", "PARTIAL", reason_finance, "Skipped: lacks narrative/URL/UPI VPA signals required for Kavalan ingestion.")
    resolved_upi, upi_resolution = resolve_kaggle_search("upi fraud detection", fallback_slug)
    reason_upi = "Top matching specific candidate resolves to the same 20-column Banking Transactions 2019–2024 feature table as link 6; UPI transaction type and merchant category only, no text narratives or UPI VPA. Duplicate and partial signal, so no second download. " + upi_resolution
    add_eval(LINKS[6], f"Kaggle search → {resolved_upi or 'unresolved'}", "PARTIAL", reason_upi, "Skipped duplicate of search result 6; no download.")

    # 8) ThreatFox recent CSV export.
    fetch_feed("THREATFOX-" + TODAY.replace("-", ""), "ThreatFox recent IOC export", "https://threatfox.abuse.ch/export/csv/recent/", "threatfox", "recent.csv", LINKS[7])

    save_blacklist_seed()
    write_report()
    print(f"Wrote evaluation report: {REPORT}")
    print(f"Rows evaluated: {len(EVALUATIONS)}")
    print(f"Normalized feed entries: {len(FEED_ROWS)}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print("Interrupted; writing a partial report.", file=sys.stderr)
        write_report()
        raise SystemExit(130)
