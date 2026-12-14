"""Passive, read-only evidence capture. Never clicks, types or submits; only GET/HEAD/OPTIONS leave."""
import asyncio, hashlib, ipaddress, json, os, re, socket, uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import cv2
import numpy as np
from playwright.async_api import Error as PWError, TimeoutError as PWTimeout, async_playwright

DATA_DIR = Path(os.getenv("KAVALAN_DATA_DIR", Path(__file__).resolve().parent / "data"))
ALLOW_PRIVATE = os.getenv("KAVALAN_ALLOW_PRIVATE") == "1"  # tests only
TIMEOUT_MS = 30_000

UPI_RE = re.compile(r"\b[\w.\-]{2,64}@(?:ok(?:axis|hdfcbank|icici|sbi)|ybl|ibl|axl|paytm|pt(?:yes|sbi|hdfc|axis)|apl|yapl|upi|sbi|icici|hdfcbank|axisbank|kotak|ikwik|freecharge|fbl|indus|barodampay|wa(?:axis|hdfcbank|icici|sbi)|jupiteraxis|naviaxis|slc)(?![\w.\-]*\w)", re.I)
GATEWAYS = ("razorpay.com", "payu.in", "cashfree.com", "ccavenue.com", "instamojo.com", "billdesk.com",
            "stripe.com", "paypal.com", "phonepe.com", "paytm.in", "securegw.paytm.in")
CRYPTO_RE = re.compile(r"\b(?:bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\b")


def is_public(host: str) -> bool:
    """True unless the host resolves to a non-public address. Unresolvable hosts pass (Chromium reports DNS failure)."""
    if ALLOW_PRIVATE:
        return True
    try:
        infos = socket.getaddrinfo(host, None)
    except (socket.gaierror, UnicodeError):
        return True
    return all(ipaddress.ip_address(i[4][0].split("%")[0]).is_global for i in infos)


def classify(status, url, text, has_password, has_captcha_frame, redirected):
    t = " ".join(text.lower().split())
    short = len(t) < 1500
    if status == 451 or (short and re.search(r"not available in your (country|region)|geo.?restricted|blocked in your (country|region)", t)):
        return "Geo-blocked"
    if (has_captcha_frame and short) or (short and re.search(r"verify (that )?you are (a )?human|checking your browser|complete the captcha|i.?m not a robot", t)):
        return "CAPTCHA"
    if short and re.search(r"(account|website|site|domain) (has been |is )?suspended", t):
        return "Suspended"
    # A password box alone is NOT "Login Required": phishing pages are login forms.
    if status == 401 or (redirected and has_password and re.search(r"/(log-?in|sign-?in|auth)\b", urlsplit(url).path, re.I)):
        return "Login Required"
    if status and status >= 400:
        return "Access Denied"
    return "Success"


def decode_qr(png: bytes) -> list[str]:
    img = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE)
    if img is None:
        return []
    img = cv2.copyMakeBorder(img, 40, 40, 40, 40, cv2.BORDER_CONSTANT, value=255)
    try:
        ok, values, _, _ = cv2.QRCodeDetector().detectAndDecodeMulti(img)
    except cv2.error:
        return []
    return [v for v in values if v] if ok else []


def payment_intel(text, hosts, has_card_field, qr_payloads, links, url):
    upi_links = [u for u in [*links, *qr_payloads] if u.lower().startswith("upi://")]
    payees = [p for u in upi_links for p in parse_qs(urlsplit(u).query).get("pa", [])]
    upi_ids = sorted({m.group(0).lower() for m in UPI_RE.finditer(text)} | {p.lower() for p in payees})
    gateway = next((g for g in GATEWAYS for h in sorted(hosts) if h == g or h.endswith("." + g)), None)
    low = text.lower()
    qr_upi = any(q.lower().startswith("upi://") for q in qr_payloads)
    found = {
        "UPI": bool(upi_ids or upi_links),
        "UPI QR": qr_upi,
        "Bank Transfer": bool(re.search(r"\b[A-Z]{4}0[A-Z0-9]{6}\b", text) or re.search(r"(account (number|no\.?)|ifsc)\b", low)),
        "Card": has_card_field or bool(re.search(r"(credit|debit) card", low)),
        "Gateway": bool(gateway),
        "Crypto": bool(CRYPTO_RE.search(text) or re.search(r"\b(usdt|bitcoin)\b", low)),
        "Gift Card": bool(re.search(r"gift ?(card|voucher)", low)),
    }
    checks = [
        (found["UPI"] and not gateway, "Direct UPI collection with no recognised payment gateway"),
        (qr_upi, "UPI QR code displayed on page"),
        (found["Crypto"], "Cryptocurrency payment referenced"),
        (found["Gift Card"], "Gift card or voucher referenced"),
        (re.search(r"(send|share|upload).{0,30}(screenshot|utr)", low), "Asks payer to send a screenshot or UTR"),
        (re.search(r"guaranteed (returns?|profit|income)|double your money", low), "Guaranteed-return claim"),
        (re.search(r"offer (ends|expires)|only \d+ (left|slots)|act now|within \d+ minutes", low), "Urgency pressure"),
        (has_card_field and not gateway, "Card fields with no recognised payment gateway"),
        (any(found.values()) and url.startswith("http://"), "Payment content served without HTTPS"),
    ]
    return {"methods": [k for k, v in found.items() if v], "gateway_domain": gateway,
            "upi_ids": upi_ids, "red_flags": [msg for cond, msg in checks if cond]}


async def capture(url: str) -> dict:
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username:
        raise ValueError("Only http(s) URLs without embedded credentials are accepted")
    if not await asyncio.to_thread(is_public, parts.hostname):
        raise ValueError("Private, loopback and reserved addresses are refused")

    cid = uuid.uuid4().hex
    folder = DATA_DIR / "captures" / cid
    folder.mkdir(parents=True)
    rec = {"capture_id": cid, "initial_url": url, "final_url": url, "redirect_chain": [url],
           "http_status": None, "timestamp_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "outcome": "Success", "error_detail": None, "screenshot_path": None, "screenshot_sha256": None,
           "text_excerpt": "", "domain": parts.hostname, "ip_addresses": [], "qr_image_path": None,
           "qr_payloads": [], "payment": {"methods": [], "gateway_domain": None, "upi_ids": [], "red_flags": []}}
    hosts, chain, private_hit = set(), [], []

    async def guard(route):
        req = route.request
        u = urlsplit(req.url)
        if req.method not in ("GET", "HEAD", "OPTIONS") or not await asyncio.to_thread(is_public, u.hostname or ""):
            return await route.abort()
        await route.continue_()

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        try:
            ctx = await browser.new_context(accept_downloads=False, service_workers="block",
                                            ignore_https_errors=True, locale="en-IN",
                                            timezone_id="Asia/Kolkata", viewport={"width": 1366, "height": 900})
            await ctx.route("**/*", guard)
            await ctx.route_web_socket("**/*", lambda ws: ws.close())
            page = await ctx.new_page()
            page.on("dialog", lambda d: asyncio.ensure_future(d.dismiss()))
            last = {}

            def on_request(req):
                hosts.add(urlsplit(req.url).hostname or "")
                if req.is_navigation_request() and req.frame == page.main_frame:
                    chain.append(req.url)

            def on_response(res):
                if res.request.is_navigation_request() and res.frame == page.main_frame:
                    last["res"] = res

            page.on("request", on_request)
            page.on("response", on_response)
            failed = None
            try:
                await page.goto(url, wait_until="domcontentloaded", timeout=TIMEOUT_MS)
                try:
                    await page.wait_for_load_state("networkidle", timeout=8000)
                except PWTimeout:
                    pass
            except PWTimeout:
                failed = ("Timeout", "Navigation timed out")
            except PWError as e:
                msg = e.message.splitlines()[0]
                kind = ("DNS Failure" if "ERR_NAME_NOT_RESOLVED" in msg else
                        "Timeout" if "TIMED_OUT" in msg else "Access Denied")
                failed = (kind, msg)

            # Redirect hops bypass route handlers, so re-check every hop and discard private content.
            for hop in chain:
                if not await asyncio.to_thread(is_public, urlsplit(hop).hostname or ""):
                    private_hit.append(hop)
            if private_hit:
                raise ValueError("Redirected to a private address; capture discarded")

            res = last.get("res")
            if res:
                rec["http_status"] = res.status
                addr = await res.server_addr()
                if addr:
                    rec["ip_addresses"] = [addr["ipAddress"]]
            if page.url.startswith(("http://", "https://")):
                rec["final_url"] = page.url
            rec["redirect_chain"] = list(dict.fromkeys([url, *chain, rec["final_url"]]))
            rec["domain"] = urlsplit(rec["final_url"]).hostname

            text, links, qr_payloads, has_pw, has_card, has_captcha = "", [], [], False, False, False
            if not failed or failed[0] == "Timeout":
                try:
                    shot = await page.screenshot(full_page=True, type="png", timeout=20_000)
                    (folder / "page.png").write_bytes(shot)
                    rec["screenshot_path"] = str(folder / "page.png")
                    rec["screenshot_sha256"] = hashlib.sha256(shot).hexdigest()
                    text = await page.inner_text("body", timeout=5000)
                    links = await page.eval_on_selector_all("a[href^='upi:' i]", "e => e.map(a => a.href)")
                    has_pw = await page.locator("input[type=password]").count() > 0
                    has_card = await page.locator("input[autocomplete^='cc-'], input[name*='cardnum' i], input[name*='card_num' i]").count() > 0
                    has_captcha = any(re.search(r"recaptcha/api2|hcaptcha\.com|challenges\.cloudflare", f.url) for f in page.frames)
                    for el in (await page.query_selector_all("img, canvas, svg"))[:40]:
                        try:
                            box = await el.bounding_box()
                            if not box or min(box["width"], box["height"]) < 80:
                                continue
                            png = await el.screenshot(timeout=3000)
                        except PWError:
                            continue
                        values = decode_qr(png)
                        if values:
                            qr_payloads += values
                            if not rec["qr_image_path"] or values[0].lower().startswith("upi://"):
                                (folder / "qr.png").write_bytes(png)
                                rec["qr_image_path"] = str(folder / "qr.png")
                except PWError as e:
                    rec["error_detail"] = f"Partial capture: {e.message.splitlines()[0]}"

            if failed:
                rec["outcome"], rec["error_detail"] = failed
            else:
                rec["outcome"] = classify(rec["http_status"], rec["final_url"], text, has_pw, has_captcha,
                                          rec["final_url"] != url)
            rec["text_excerpt"] = " ".join(text.split())[:2000]
            rec["qr_payloads"] = qr_payloads
            rec["payment"] = payment_intel(text, hosts, has_card, qr_payloads, links, rec["final_url"])
        finally:
            await browser.close()

    (folder / "record.json").write_text(json.dumps(rec, indent=2, ensure_ascii=False), encoding="utf-8")
    return rec
