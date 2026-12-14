#!/usr/bin/env python3
"""Create a deterministic, synthetic 12-row NCRP-style demo dataset.

All domains use the reserved .test suffix and all identifiers are fabricated.
The workbook and CSV are written beside this script.
"""

from __future__ import annotations

import csv
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


OUTPUT_DIR = Path(__file__).resolve().parent
FIELDS = [
    "complaint_id",
    "complaint_date",
    "incident_date",
    "category",
    "sub_category",
    "state",
    "district",
    "amount_lost",
    "payment_mode",
    "transaction_id",
    "narration",
    "suspect_url",
    "suspect_phone",
    "suspect_upi_id",
    "suspect_bank_account",
    "suspect_ifsc",
    "suspect_email",
    "suspect_social_handle",
    "suspect_app_name",
]

# Every value is synthetic. No victim-identifying fields are present.
ROWS = [
    ["SYN31612260000101", "2026-12-01", "2026-11-30", "Online Financial Fraud", "Phishing", "Tamil Nadu", "Chennai", 24999, "UPI", "SYN-TXN-001", "வங்கி KYC புதுப்பிக்க வேண்டும் என்று SBI பெயரில் வந்த குறுஞ்செய்தியில் உள்ள இணைப்பைத் திறந்தேன். போலி உள்நுழைவு பக்கம் மற்றும் UPI கோரிக்கை காட்டப்பட்டது.", "https://sbi-kyc-update.test/login", None, "helpdesk.demo@upi.invalid", None, None, None, None, None],
    ["SYN31612260000102", "2026-12-02", "2026-12-01", "Online Financial Fraud", "Phishing", "Tamil Nadu", "Coimbatore", 18450, "UPI", "SYN-TXN-002", "SBI கணக்கு முடக்கப்படும் எனக் கூறி sbi-support பெயரில் அழைத்து, அதே போலி KYC தளத்துக்கு அனுப்பினர். பரிவர்த்தனை விவரத்தில் shared UPI காணப்பட்டது.", "https://sbi-support-check.test/verify", None, "helpdesk.demo@upi.invalid", None, None, None, None, None],
    ["SYN31612260000103", "2026-12-03", "2026-12-02", "Online Financial Fraud", "Government Scheme Impersonation", "Tamil Nadu", "Madurai", 5999, "UPI", "SYN-TXN-003", "அரசு நலத்திட்ட உதவி கிடைக்கும் என்று சமூக ஊடக விளம்பரம் கூறியது. போலி பதிவு தளம் செயலாக்கக் கட்டணம் கேட்டது; அரசு தளத்துடன் தொடர்பு இல்லை.", "https://tn-gov-benefit.test/apply", None, "scheme.apply.demo@upi.invalid", None, None, None, "@demo_scheme_notice", None],
    ["SYN31612260000104", "2026-12-04", "2026-12-03", "Online Financial Fraud", "Investment Scam", "Tamil Nadu", "Tiruchirappalli", 75000, "CRYPTO", "SYN-TXN-004", "Telegram முதலீட்டு குழு தினசரி உறுதியான லாபம் எனக் கூறி crypto அனுப்பச் சொன்னது. குழு மற்றும் wallet விவரங்கள் விசாரணைக்காக மட்டும் பதிவு செய்யப்பட்டன.", "https://tamil-coin-growth.test/", None, None, None, None, None, "@tn_coin_demo", "Telegram"],
    ["SYN31612260000105", "2026-12-05", "2026-12-04", "Online Financial Fraud", "Customer Care Impersonation", "Tamil Nadu", "Salem", 3200, "UPI", "SYN-TXN-005", "வாடிக்கையாளர் சேவை தேடலில் கிடைத்த போலி எண் refund பெற UPI collect கோரிக்கையை ஏற்கச் சொன்னது. இந்தப் பதிவு பணம் செலுத்தவோ கோரிக்கையை ஏற்கவோ செய்யாது.", "https://upi-refund-care.test/refund", "+919000000105", "refund.demo@upi.invalid", None, None, None, None, None],
    ["SYN31612260000106", "2026-12-06", "2026-12-05", "Online Financial Fraud", "Phishing", "Tamil Nadu", "Erode", 12800, "UPI", "SYN-TXN-006", "பிரபல வங்கியை ஒத்த எழுத்துப்பிழை domain மூலம் card/KYC புதுப்பிப்பு கேட்டது. தளத்தின் UPI மற்றும் hosting IP மற்றொரு பதிவுடனும் பொருந்தின.", "https://sbi-kyc-help.test/secure", None, "helpdesk.demo@upi.invalid", None, None, None, None, None],
    ["SYN31612260000107", "2026-12-07", "2026-12-06", "Online Financial Fraud", "Investment Scam", "Tamil Nadu", "Tiruppur", 42000, "CRYPTO", "SYN-TXN-007", "Telegram மூலம் அறிமுகமான முதலீட்டு dashboard withdrawal திறக்க கூடுதல் fee கேட்டது. பகிரப்பட்ட test hosting IP மற்றும் nameserver குறியீடுகள் blacklist seed-இல் உள்ளன.", "https://tn-coin-growth.test/dashboard", None, None, None, None, None, "@tn_coin_demo", "Telegram"],
    ["SYN31612260000108", "2026-12-08", "2026-12-07", "Online Financial Fraud", "Fake E-commerce", "Tamil Nadu", "Vellore", 8990, "UPI", "SYN-TXN-008", "அதிக தள்ளுபடி மொபைல் விற்பனை தளம் COD இல்லை எனக் காட்டி தனிப்பட்ட VPA-க்கு முன்பணம் கேட்டது. URL மற்றொரு சந்தேகத் தளத்துடன் IP பகிர்கிறது.", "https://mega-mobile-deals.test/item", None, "quickcollect.demo@upi.invalid", None, None, None, None, None],
    ["SYN31612260000109", "2026-12-09", "2026-12-08", "Online Financial Fraud", "Customer Care Impersonation", "Tamil Nadu", "Thanjavur", 2100, "UPI", "SYN-TXN-009", "வங்கி refund உதவி எனக் கூறிய தளம் payment/UPI விவரங்களைப் பெற முயன்றது. seed தரவுடன் பொருந்தும் VPA மற்றும் nameserver உள்ளன.", "https://bank-refund-assist.test/help", "+919000000109", "refund.demo@upi.invalid", None, None, None, None, None],
    ["SYN31612260000110", "2026-12-10", "2026-12-09", "Online Financial Fraud", "Phishing", "Tamil Nadu", "Tirunelveli", 9850, "UPI", "SYN-TXN-010", "வங்கி ஆதரவு போல உருவாக்கப்பட்ட login page-இல் password புலம் இருந்தது. URL typosquat ஆகவும், shared hosting மற்றும் UPI indicator-களுடன் தொடர்புடையதாகவும் தெரிகிறது.", "https://sbi-account-verify.test/signin", None, "helpdesk.demo@upi.invalid", None, None, None, None, None],
    ["SYN31612260000111", "2026-12-11", "2026-12-10", "Other", "Benign Public Information", "Tamil Nadu", "Chennai", 0, "NONE_OBSERVED", None, "மாநகராட்சி பொதுத் தகவல் portal-இல் தொடர்பு மற்றும் அலுவலக நேரம் மட்டும் பார்க்கப்பட்டது. பணம் அல்லது login கோரிக்கை இல்லை.", "https://chennai-public-info.test/", None, None, None, None, None, None, None],
    ["SYN31612260000112", "2026-12-12", "2026-12-11", "Other", "Benign Education Portal", "Tamil Nadu", "Kanchipuram", 0, "NONE_OBSERVED", None, "கல்லூரியின் பொதுவான பாடநெறி மற்றும் தேர்வு அட்டவணை பக்கம். பரிவர்த்தனை, UPI அல்லது credential கோரிக்கை காணப்படவில்லை.", "https://tn-open-learning.test/", None, None, None, None, None, None, None],
]


def write_csv(path: Path) -> None:
    with path.open("w", newline="", encoding="utf-8-sig") as stream:
        writer = csv.writer(stream)
        writer.writerow(FIELDS)
        writer.writerows(ROWS)


def write_xlsx(path: Path) -> None:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "NCRP Synthetic"
    sheet.append(FIELDS)
    for row in ROWS:
        sheet.append(row)
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="17365D")
        cell.alignment = Alignment(wrap_text=True, vertical="top")
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=cell.column == 11)
    for index, field in enumerate(FIELDS, start=1):
        values = [str(sheet.cell(row=row, column=index).value or "") for row in range(1, sheet.max_row + 1)]
        sheet.column_dimensions[get_column_letter(index)].width = min(max(max(map(len, values)) + 2, 14), 52)
    sheet.row_dimensions[1].height = 30
    workbook.save(path)


def main() -> None:
    xlsx_path = OUTPUT_DIR / "sample_ncrp_daily.xlsx"
    csv_path = OUTPUT_DIR / "sample_ncrp_daily.csv"
    write_xlsx(xlsx_path)
    write_csv(csv_path)
    print(f"Wrote {len(ROWS)} synthetic complaints to:")
    print(f"  {xlsx_path}")
    print(f"  {csv_path}")


if __name__ == "__main__":
    main()
