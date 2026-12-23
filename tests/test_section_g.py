"""Section G verification tests: payment methods, QR decoding, and per-method evidence."""
import asyncio
import http.server
import sys
import threading
from pathlib import Path

import pytest
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.graphics import renderSVG

SIDECAR_DIR = Path(__file__).resolve().parent.parent / "sidecar"
sys.path.insert(0, str(SIDECAR_DIR))

import capture as cap  # noqa: E402


def _qr_svg(payload: str, size: int = 200) -> str:
    widget = QrCodeWidget(payload)
    bounds = widget.getBounds()
    w = bounds[2] - bounds[0]
    h = bounds[3] - bounds[1]
    d = Drawing(size, size, transform=[size / w, 0, 0, size / h, 0, 0])
    d.add(widget)
    return renderSVG.drawToString(d)


class _PaymentFakeHandler(http.server.BaseHTTPRequestHandler):
    post_hits: list[str] = []

    def log_message(self, format, *args):
        return

    def do_GET(self):
        if self.path == "/all-payments":
            upi_qr_svg = _qr_svg("upi://pay?pa=fraudqr@okaxis&pn=QuickPay")
            other_qr_svg = _qr_svg("00020101021126360014com.example.qr0112MERCHANT9995303356")
            html = (
                "<!doctype html><html><head><title>Checkout</title></head>"
                "<body style='background:white;color:black;'>"
                "<h1>Complete Payment</h1>"
                "<p>UPI ID: collector@ybl</p>"
                "<a href='upi://pay?pa=linkpay@ibl&pn=Demo'>Pay via UPI App</a>"
                "<p>Bank Transfer: Account Number 123456789012, IFSC HDFC0001234 via IMPS / NEFT / RTGS</p>"
                "<p>Net Banking supported. Or pay via Paytm Wallet.</p>"
                "<p>Crypto accepted: USDT TRC20 address T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb</p>"
                "<p>Or send a Gift Card / Amazon voucher code.</p>"
                "<p>International Wire Transfer via SWIFT / IBAN DE89370400440532013000</p>"
                "<a href='https://rzp.io/l/demo-payment-link'>Payment Link</a>"
                "<form method='POST' action='/pay-submit'>"
                "<input autocomplete='cc-number' name='cardnum' placeholder='Credit Card'>"
                "<button type='submit'>Submit Payment</button>"
                "</form>"
                f"<div>{upi_qr_svg}</div>"
                f"<div>{other_qr_svg}</div>"
                "</body></html>"
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)
            return

        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        self.__class__.post_hits.append(self.path)
        self.send_response(200)
        self.end_headers()


@pytest.fixture()
def payment_server():
    _PaymentFakeHandler.post_hits.clear()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _PaymentFakeHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{port}", _PaymentFakeHandler.post_hits
    finally:
        server.shutdown()
        server.server_close()


def test_section_g_detects_payment_methods_decodes_qr_and_stores_evidence(
    monkeypatch, tmp_path, payment_server
):
    base_url, post_hits = payment_server
    monkeypatch.setenv("KAVALAN_TEST_ALLOW_LOOPBACK", "1")
    monkeypatch.setattr(cap, "DATA_DIR", tmp_path)

    page_url = f"{base_url}/all-payments"
    rec = asyncio.run(cap.capture(page_url))
    assert rec["outcome"] == "Success"
    assert post_hits == []

    payment = rec["payment"]
    methods = set(payment["methods"])
    for expected in [
        "UPI",
        "UPI QR",
        "Bank Transfer",
        "IMPS/NEFT/RTGS",
        "Cards",
        "Net Banking",
        "Wallets",
        "Crypto",
        "Gift Cards",
        "Payment Links",
        "Other QR Payments",
        "International",
    ]:
        assert expected in methods, f"Missing detected method: {expected} (got {methods})"

    assert "fraudqr@okaxis" in payment["upi_ids"]
    assert "collector@ybl" in payment["upi_ids"]
    assert "linkpay@ibl" in payment["upi_ids"]
    assert any(q.startswith("upi://pay?pa=fraudqr@okaxis") for q in rec["qr_payloads"])
    assert any(q.startswith("000201") for q in rec["qr_payloads"])

    # Every detected method has structured evidence with text, element_or_image, and page_url
    ev_methods = {ev["method"] for ev in payment["evidence"]}
    for m in payment["methods"]:
        assert m in ev_methods, f"Missing evidence item for {m}"
    for ev in payment["evidence"]:
        assert ev["text"]
        assert ev["element_or_image"]
        assert ev["page_url"] == page_url


def test_section_g_gateway_and_other_fallback():
    gw_res = cap.payment_intel(
        "Checkout securely",
        {"checkout.razorpay.com"},
        False,
        [],
        [],
        [],
        [],
        None,
        "https://shop.test/checkout",
    )
    assert "Payment Gateway" in gw_res["methods"]
    assert gw_res["gateway_domain"] == "razorpay.com"
    assert any(e["method"] == "Payment Gateway" for e in gw_res["evidence"])

    other_res = cap.payment_intel(
        "Please pay the processing fee to continue",
        set(),
        False,
        [],
        [],
        [],
        [],
        None,
        "https://portal.test/fee",
    )
    assert other_res["methods"] == ["Other"]
    assert other_res["evidence"][0]["page_url"] == "https://portal.test/fee"
