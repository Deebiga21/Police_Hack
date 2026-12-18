"""Section H-J verification tests: all 10 payment red-flag categories and structured reasons."""
import sys
from pathlib import Path

SIDECAR_DIR = Path(__file__).resolve().parent.parent / "sidecar"
sys.path.insert(0, str(SIDECAR_DIR))

import capture as cap  # noqa: E402


def test_section_hj_payment_red_flags_cover_all_rules():
    # 1. Mixed UPI + payment link + card without gateway + image-embedded hints + unidentified QR + gift card
    res = cap.payment_intel(
        text="Pay via UPI first@okaxis or second@ybl. Or send Gift Card / redeem code. "
        "Scan the image QR to pay. Personal account transfer.",
        hosts=set(),
        has_card_field=True,
        qr_payloads=["00020101021126360014com.example.qr"],
        upi_links=["upi://pay?pa=first@okaxis&pn=UnrelatedPerson"],
        payment_links=[{"href": "https://other-collector.invalid/pay", "text": "Pay Now"}],
        card_selectors=["<input name='cardnum'>"],
        qr_image_path="qr.png",
        url="https://tn-portal-help.test/checkout",
        image_payment_hints=["upi-qr.png pay now scan"],
        unreadable_qr_count=1,
    )
    codes = {f["code"] for f in res["structured_flags"]}
    for expected in [
        "PAY_ANON",
        "PAY_PERSONAL",
        "PAY_MULTI_UPI",
        "PAY_UNAUTH_GW",
        "PAY_DOMAIN_MISMATCH",
        "PAY_GIFT_CARD",
        "PAY_UNIDENT_QR",
        "PAY_IMG_EMBEDDED",
        "PAY_CHANGING_ID",
    ]:
        assert expected in codes, f"Missing flag {expected}; got {codes}"
    for f in res["structured_flags"]:
        assert f["reason"]

    # 2. Crypto-only flag
    crypto_only = cap.payment_intel(
        text="Pay using USDT TRC20 address T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb only.",
        hosts=set(),
        has_card_field=False,
        qr_payloads=[],
        upi_links=[],
        payment_links=[],
        card_selectors=[],
        qr_image_path=None,
        url="https://crypto-scam.test/pay",
    )
    crypto_codes = {f["code"] for f in crypto_only["structured_flags"]}
    assert "PAY_CRYPTO_ONLY" in crypto_codes
    assert "PAY_ANON" in crypto_codes
