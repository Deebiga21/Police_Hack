# Dataset Evaluation

Evaluation run: 2026-12-16T08:56:07Z

Only raw source files and current IOC feeds are placed below `data/raw/`; that directory and the generated live-feed seed are ignored by Git. The report contains no live IOC values.

| URL | Dataset Title | Useful? | Reason (Columns / Signal Value) | Local Saved Path or Manual Download Instruction |
|---|---|:---:|---|---|
| https://www.kaggle.com/datasets/shashwatwork/phishing-dataset-for-machine-learning | Phishing Dataset for Machine Learning (Kaggle mirror) | NO | Same 10,000-row / 48-feature Tan phishing feature table as Mendeley h3cgnj8hft; downloading both would duplicate the feature table. | Skipped duplicate of data/raw/mendeley_h3cgnj8hft/ |
| https://data.mendeley.com/datasets/h3cgnj8hft/1 | Phishing Dataset for Machine Learning: Feature Evaluation | YES | 10,000 labeled webpages (5,000 phishing / 5,000 legitimate), 48 extracted page/domain features. Useful for classifier benchmarking; it does not provide raw URLs or current IOC values. Fetch: network unavailable: [Errno 11001] getaddrinfo failed. | Manual: https://data.mendeley.com/datasets/h3cgnj8hft/1 (Mendeley public ZIP API unavailable: network unavailable: [Errno 11001] getaddrinfo failed) |
| https://data.mendeley.com/datasets/72ptz43s9v/1 | Phishing Websites Dataset | YES | 88,647 labeled instances (58,000 legitimate / 30,647 phishing), 111 features. Distinct scale/schema from h3cgnj8hft; useful for URL/site risk model benchmarking, though raw URLs are not listed in metadata. Fetch: network unavailable: [Errno 11001] getaddrinfo failed. | Manual: https://data.mendeley.com/datasets/72ptz43s9v/1 (Mendeley public ZIP API unavailable: network unavailable: [Errno 11001] getaddrinfo failed) |
| https://www.kaggle.com/datasets/sid321axn/malicious-urls-dataset | Malicious URLs Dataset | YES | Raw URL strings with malicious/benign category labels; directly useful for lexical URL risk training. Contains active hostile URL indicators, so it is kept only in ignored data/raw/ and never imported into tests/fixtures. | Kaggle CLI is not installed; install it and configure kaggle.json, then rerun. Manual: https://www.kaggle.com/datasets/sid321axn/malicious-urls-dataset |
| https://phishtank.org/ | PhishTank active verified URL feed | PARTIAL | Feed is directly relevant but could not be fetched/parsed: network unavailable: [Errno 11001] getaddrinfo failed. No fabricated IOCs were written. | Manual: https://data.phishtank.com/data/online-valid.csv (retry when network/endpoint is available) |
| https://www.kaggle.com/datasets?search=indian+financial+fraud | Kaggle search → belbino/indian-banking-transactions-20192024 | PARTIAL | Top relevant Kaggle candidate: Banking Transactions 2019–2024. Fields include transaction_type (UPI/NEFT/RTGS/IMPS), merchant_category, state, and is_fraud; no narration, suspect URL/domain, or VPA fields, so this is PARTIAL and intentionally not fetched. Kaggle API unavailable without configured CLI credentials; using the specifically reviewed public dataset metadata candidate. | Skipped: lacks narrative/URL/UPI VPA signals required for Kavalan ingestion. |
| https://www.kaggle.com/datasets?search=upi+fraud+detection | Kaggle search → belbino/indian-banking-transactions-20192024 | PARTIAL | Top matching specific candidate resolves to the same 20-column Banking Transactions 2019–2024 feature table as link 6; UPI transaction type and merchant category only, no text narratives or UPI VPA. Duplicate and partial signal, so no second download. Kaggle API unavailable without configured CLI credentials; using the specifically reviewed public dataset metadata candidate. | Skipped duplicate of search result 6; no download. |
| https://threatfox.abuse.ch/ | ThreatFox recent IOC export | PARTIAL | Feed is directly relevant but could not be fetched/parsed: network unavailable: [Errno 11001] getaddrinfo failed. No fabricated IOCs were written. | Manual: https://threatfox.abuse.ch/export/csv/recent/ (retry when network/endpoint is available) |

## Decisions

- `shashwatwork/phishing-dataset-for-machine-learning` is treated as a duplicate mirror of the 10,000-row, 48-feature Tan/Mendeley table. It is not downloaded separately.
- Both Kaggle search links resolve to the same reviewed candidate, `belbino/indian-banking-transactions-20192024` (20 columns; `transaction_type`, `merchant_category`, `is_fraud`). It is marked PARTIAL: useful as synthetic India/UPI transaction context, but it has no complaint narratives, scam categories, UPI VPAs, URLs, or domains. It is not downloaded.
- Hash IOCs are retained in raw source archives but omitted from the normalized CSV because the contract's `blacklist_entries.entry_type` enum does not include hashes.
- Mendeley files are downloaded only from the public dataset ZIP endpoint; Kaggle downloads require the Kaggle CLI and configured credentials. Network/auth errors are reported per source.

## Rerun

```powershell
python scripts/fetch_useful_datasets.py
```
