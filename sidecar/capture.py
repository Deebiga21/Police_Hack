"""Passive, read-only evidence capture. Never clicks, types or submits; only GET/HEAD/OPTIONS leave."""
import asyncio, hashlib, ipaddress, json, os, re, socket, uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urljoin, urlsplit

import cv2
import numpy as np
from playwright.async_api import Error as PWError, TimeoutError as PWTimeout, async_playwright

DATA_DIR = Path(os.getenv("KAVALAN_DATA_DIR", Path(__file__).resolve().parent / "data"))
TIMEOUT_MS = 30_000


def _allow_private() -> bool:
    return os.getenv("KAVALAN_ALLOW_PRIVATE") == "1"


def _allow_loopback_only() -> bool:
    return os.getenv("KAVALAN_TEST_ALLOW_LOOPBACK") == "1"


UPI_RE = re.compile(r"\b[\w.\-]{2,64}@(?:ok(?:axis|hdfcbank|icici|sbi)|ybl|ibl|axl|paytm|pt(?:yes|sbi|hdfc|axis)|apl|yapl|upi|sbi|icici|hdfcbank|axisbank|kotak|ikwik|freecharge|fbl|indus|barodampay|wa(?:axis|hdfcbank|icici|sbi)|jupiteraxis|naviaxis|slc)(?![\w.\-]*\w)", re.I)
GATEWAYS = ("razorpay.com", "payu.in", "cashfree.com", "ccavenue.com", "instamojo.com", "billdesk.com",
            "stripe.com", "paypal.com", "phonepe.com", "paytm.in", "securegw.paytm.in")
CRYPTO_RE = re.compile(r"\b(?:bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\b")
EMAIL_RE = re.compile(r"\b[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}\b")
PHONE_RE = re.compile(r"(?:\+91[\s\-]?)?[6-9]\d{9}\b|\+\d{1,3}[\s\-]?\d{6,12}\b")


def _is_ip_allowed(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if _allow_private():
        return True
    if _allow_loopback_only() and ip.is_loopback:
        return True
    return (
        ip.is_global
        and not ip.is_private
        and not ip.is_loopback
        and not ip.is_link_local
        and not ip.is_multicast
        and not ip.is_reserved
        and not ip.is_unspecified
    )


def is_public(host: str) -> bool:
    """True unless the host resolves to a non-public address. Unresolvable hosts pass (Chromium reports DNS failure)."""
    clean = (host or "").strip().rstrip(".").lower()
    if not clean:
        return False
    if _allow_private():
        return True
    if clean in ("localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback") or clean.endswith(".localhost"):
        return _allow_loopback_only()
    if clean == "metadata.google.internal":
        return False
    try:
        literal = ipaddress.ip_address(clean.strip("[]"))
        return _is_ip_allowed(literal)
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(clean, None)
    except (socket.gaierror, UnicodeError):
        return True
    if not infos:
        return True
    return all(_is_ip_allowed(ipaddress.ip_address(i[4][0].split("%")[0])) for i in infos)


def classify(status, url, text, has_password, has_captcha_frame, redirected):
    t = " ".join(text.lower().split())
    short = len(t) < 2000
    if status == 451 or (short and re.search(r"not available in your (country|region)|geo.?restricted|blocked in your (country|region)", t)):
        return "Geo-blocked"
    if (has_captcha_frame and short) or (short and re.search(r"verify (that )?you are (a )?human|checking your browser|complete the captcha|i.?m not a robot|ddos protection by", t)):
        return "CAPTCHA"
    if short and re.search(r"this (account|profile) is private|private (account|profile)|followers only|only approved followers", t):
        return "Private Profile"
    if short and re.search(r"domain (has )?expired|this domain expired|domain is pending renewal|redemption period|expired on \d", t):
        return "Domain Expired"
    if short and re.search(r"(account|website|site|domain) (has been |is )?suspended", t):
        return "Suspended"
    # A password box alone is NOT "Login Required": phishing pages are login forms.
    if status == 401 or (
        (redirected and has_password and re.search(r"/(log-?in|sign-?in|auth)\b", urlsplit(url).path, re.I))
        or (short and re.search(r"log ?in to continue|sign ?in to view|authentication required", t))
    ):
        return "Login Required"
    if status in (404, 410) or (status is not None and status >= 500) or (short and re.search(r"\b404\b|page not found|page (is )?unavailable|this site can.?t be reached", t)):
        return "Page Unavailable"
    if status == 403 or (status is not None and status >= 400) or (short and re.search(r"access denied|403 forbidden|you don.?t have permission", t)):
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


def extract_contacts(text: str, contact_hrefs: list[str]) -> dict:
    emails = set(EMAIL_RE.findall(text))
    phones = set(PHONE_RE.findall(text))
    telegram = set()
    whatsapp = set()

    for href in contact_hrefs:
        low = href.lower()
        if low.startswith("mailto:"):
            addr = href[7:].split("?")[0].strip()
            if addr:
                emails.add(addr)
        elif low.startswith("tel:"):
            num = href[4:].split("?")[0].strip()
            if num:
                phones.add(num)
        elif "t.me/" in low or "telegram.me/" in low:
            handle = href.rstrip("/").split("/")[-1].split("?")[0]
            if handle:
                telegram.add(handle)
        elif "wa.me/" in low or "whatsapp.com/" in low:
            handle = href.rstrip("/").split("/")[-1].split("?")[0]
            if handle:
                whatsapp.add(handle)

    for m in re.finditer(r"(?:t\.me|telegram\.me)/([A-Za-z0-9_]{3,})", text, re.I):
        telegram.add(m.group(1))
    for m in re.finditer(r"(?:wa\.me)/([0-9]{6,15})", text, re.I):
        whatsapp.add(m.group(1))

    # Exclude UPI handles that look like emails unless they have a dot TLD
    clean_emails = sorted(e for e in emails if "." in e.split("@")[-1])
    return {
        "emails": clean_emails,
        "phones": sorted(phones),
        "telegram": sorted(telegram),
        "whatsapp": sorted(whatsapp),
    }


def detect_suspicious_claims(text: str, url: str) -> list[str]:
    low = text.lower()
    claims = []
    patterns = [
        (r"guaranteed (returns?|profit|income)|double your money|\b\d{2,3}%\s*(daily|weekly|guaranteed)", "Guaranteed-return / unrealistic profit claim"),
        (r"offer (ends|expires)|only \d+ (left|slots)|act now|within \d+ (minutes|hours)|urgent action", "Urgency / countdown pressure claim"),
        (r"(account|kyc|sim|pan|card).{0,30}(blocked|suspended|deactivated|expire)|verify kyc immediately", "Account/KYC suspension threat"),
        (r"(send|share|upload).{0,30}(screenshot|utr|transaction id)", "Requests payment screenshot or UTR proof"),
        (r"(government|rbi|income tax|cyber police|customs|trai).{0,40}(penalty|arrest|clearance|refund|subsidy)", "Authority/government impersonation claim"),
    ]
    for pat, label in patterns:
        if re.search(pat, low):
            claims.append(label)
    if url.startswith("http://"):
        claims.append("Served over unencrypted HTTP")
    return claims


def payment_intel(
    text,
    hosts,
    has_card_field,
    qr_payloads,
    upi_links,
    payment_links,
    card_selectors,
    qr_image_path,
    url,
    image_payment_hints=None,
    unreadable_qr_count=0,
):
    image_payment_hints = image_payment_hints or []
    payees = [p for u in [*upi_links, *qr_payloads] if u.lower().startswith("upi://") for p in parse_qs(urlsplit(u).query).get("pa", [])]
    payee_names = [n for u in [*upi_links, *qr_payloads] if u.lower().startswith("upi://") for n in parse_qs(urlsplit(u).query).get("pn", [])]
    upi_ids = sorted({m.group(0).lower() for m in UPI_RE.finditer(text)} | {p.lower() for p in payees})
    gateway = next((g for g in GATEWAYS for h in sorted(hosts) if h == g or h.endswith("." + g)), None)
    low = text.lower()
    page_host = (urlsplit(url).hostname or "").lower()

    upi_qrs = [q for q in qr_payloads if q.lower().startswith("upi://")]
    other_qrs = [q for q in qr_payloads if not q.lower().startswith("upi://")]
    qr_upi = len(upi_qrs) > 0

    imps_neft_rtgs = re.search(r"\b(imps|neft|rtgs)\b", low)
    ifsc_or_acct = re.search(r"\b[A-Z]{4}0[A-Z0-9]{6}\b", text) or re.search(r"(account (number|no\.?)|bank transfer|ifsc|beneficiary account)\b", low)
    net_banking = re.search(r"\b(net\s*banking|internet\s*banking|e-?banking)\b", low)
    wallets = re.search(r"\b(paytm wallet|phonepe wallet|mobikwik|amazon pay|freecharge|airtel money|ola money|jiomoney|wallet balance)\b", low)
    crypto_match = CRYPTO_RE.search(text) or re.search(r"\b(usdt|trc20|erc20|bitcoin|btc|ethereum|eth|binance pay|metamask|crypto wallet)\b", low)
    gift_card = re.search(r"\b(gift\s*(card|voucher)|amazon voucher|google play (card|code)|itunes card|steam card|redeem code)\b", low)
    intl_match = re.search(r"\b(swift|iban|bic|wire transfer|western union|moneygram|remitly|wise|ach transfer|routing number)\b", low)
    card_text = re.search(r"\b(credit card|debit card|cvv|card number|expiry date)\b", low)

    found = {
        "UPI": bool(upi_ids or upi_links),
        "UPI QR": qr_upi,
        "Bank Transfer": bool(ifsc_or_acct),
        "IMPS/NEFT/RTGS": bool(imps_neft_rtgs),
        "Cards": bool(has_card_field or card_text),
        "Net Banking": bool(net_banking),
        "Payment Gateway": bool(gateway),
        "Wallets": bool(wallets),
        "Crypto": bool(crypto_match),
        "Gift Cards": bool(gift_card),
        "Payment Links": bool(payment_links),
        "Other QR Payments": bool(other_qrs),
        "International": bool(intl_match),
    }

    evidence = []

    def add_ev(method: str, matched_text: str, element_or_image: str):
        evidence.append({
            "method": method,
            "text": (matched_text or "")[:300],
            "element_or_image": element_or_image,
            "page_url": url,
        })

    for upi_id in upi_ids:
        add_ev("UPI", upi_id, "visible_text / upi_link")
    for link in upi_links:
        if not any(e["method"] == "UPI" and e["text"] in link for e in evidence):
            add_ev("UPI", link, "<a href='upi:...'>")
    for q in upi_qrs:
        add_ev("UPI QR", q, qr_image_path or "qr_element")
    if ifsc_or_acct:
        add_ev("Bank Transfer", ifsc_or_acct.group(0), "visible_text")
    if imps_neft_rtgs:
        add_ev("IMPS/NEFT/RTGS", imps_neft_rtgs.group(0).upper(), "visible_text")
    if has_card_field or card_text:
        elem = ", ".join(card_selectors[:3]) if card_selectors else "visible_text"
        txt = card_text.group(0) if card_text else "card input fields"
        add_ev("Cards", txt, elem)
    if net_banking:
        add_ev("Net Banking", net_banking.group(0), "visible_text")
    if gateway:
        add_ev("Payment Gateway", gateway, "subresource_host")
    if wallets:
        add_ev("Wallets", wallets.group(0), "visible_text")
    if crypto_match:
        add_ev("Crypto", crypto_match.group(0), "visible_text")
    if gift_card:
        add_ev("Gift Cards", gift_card.group(0), "visible_text")
    for plink in payment_links[:10]:
        add_ev("Payment Links", plink.get("text") or plink.get("href", ""), f"<a href='{plink.get('href', '')}'>")
    for q in other_qrs:
        add_ev("Other QR Payments", q, qr_image_path or "qr_element")
    if intl_match:
        add_ev("International", intl_match.group(0), "visible_text")

    other_match = re.search(r"\b(processing fee|registration fee|escrow payment|advance deposit|challan payment)\b", low)
    if not any(found.values()) and other_match:
        found["Other"] = True
        add_ev("Other", other_match.group(0), "visible_text")
    else:
        found["Other"] = False

    # Section H-J comprehensive payment red-flag rules
    domain_root = page_host.split(".")[0] if page_host else ""
    personal_vpa_handles = ("@okaxis", "@okhdfcbank", "@okicici", "@oksbi", "@ybl", "@ibl", "@axl", "@paytm", "@upi")
    has_personal_account = (
        any(u.endswith(personal_vpa_handles) for u in upi_ids)
        or bool(re.search(r"\b(personal account|savings account|individual account|beneficiary name)\b", low))
    )
    has_mismatched_upi = len(upi_ids) >= 2 or (
        bool(domain_root)
        and any(domain_root not in u and not any(domain_root in pn.lower() for pn in payee_names) for u in upi_ids)
        and bool(upi_ids)
    )
    external_pay_links = [
        pl for pl in payment_links
        if urlsplit(pl.get("href", "")).hostname
        and urlsplit(pl.get("href", "")).hostname.lower() != page_host
        and not any(urlsplit(pl.get("href", "")).hostname.lower().endswith(g) for g in GATEWAYS)
    ]
    has_payment_domain_mismatch = bool(external_pay_links) or (
        bool(domain_root) and bool(payee_names) and all(domain_root not in pn.lower() for pn in payee_names)
    )
    crypto_only = found["Crypto"] and not (found["Payment Gateway"] or found["Cards"] or found["Net Banking"] or found["Bank Transfer"] or found["UPI"])
    unidentified_qr = bool(other_qrs) or unreadable_qr_count > 0
    details_in_images = bool(image_payment_hints) or bool(re.search(r"(scan|see) (the )?(image|qr|poster|screenshot).{0,30}(pay|upi|account|details)", low))

    structured_checks = [
        ((found["UPI"] or found["Crypto"] or found["Gift Cards"] or found["Wallets"]) and not gateway,
         "PAY_ANON", "Anonymous transfer method", "Payment requested via direct UPI/wallet/crypto/gift-card without verified merchant gateway"),
        (has_personal_account,
         "PAY_PERSONAL", "Personal or unrelated account", "Uses personal consumer UPI handle or individual/savings account cues instead of verified merchant account"),
        (has_mismatched_upi,
         "PAY_MULTI_UPI", "Mismatched or multiple UPI IDs", f"Observed {len(upi_ids)} UPI ID(s) or payee identifier mismatching site domain"),
        ((has_card_field or found["Payment Links"]) and not gateway,
         "PAY_UNAUTH_GW", "Suspicious or unauthorised gateway", "Card fields or external payment links present without a recognised regulated payment gateway"),
        (has_payment_domain_mismatch,
         "PAY_DOMAIN_MISMATCH", "Payment-domain mismatch", "Payment link host or UPI payee name does not match the page domain"),
        (crypto_only,
         "PAY_CRYPTO_ONLY", "Crypto-only payment", "Only cryptocurrency settlement is offered with no regulated fiat option"),
        (found["Gift Cards"],
         "PAY_GIFT_CARD", "Gift card payment requested", "Requests gift cards or redeemable vouchers as payment"),
        (unidentified_qr,
         "PAY_UNIDENT_QR", "Unidentified QR code", "Page contains unreadable QR code or non-UPI QR payload"),
        (details_in_images,
         "PAY_IMG_EMBEDDED", "Payment details embedded in images", "Payment instructions/identifiers appear embedded in images rather than verifiable text"),
        (len(upi_ids) > 1 or len(external_pay_links) > 1,
         "PAY_CHANGING_ID", "Multiple/rotating payment identifiers", "Multiple distinct payment handles or external payment links appear on the page"),
        (re.search(r"(send|share|upload).{0,30}(screenshot|utr)", low),
         "PAY_UTR_PROOF", "Requests payment screenshot or UTR", "Asks payer to upload a payment screenshot or UTR"),
        (any(found.values()) and url.startswith("http://"),
         "PAY_NO_HTTPS", "Payment content served without HTTPS", "Payment collection page is served over unencrypted HTTP"),
    ]

    structured_flags = [
        {"code": code, "label": label, "reason": reason}
        for cond, code, label, reason in structured_checks
        if cond
    ]

    return {
        "methods": [k for k, v in found.items() if v],
        "gateway_domain": gateway,
        "upi_ids": upi_ids,
        "red_flags": [f["label"] for f in structured_flags],
        "structured_flags": structured_flags,
        "evidence": evidence,
    }


async def capture(url: str, timeout_ms: int = TIMEOUT_MS) -> dict:
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username:
        raise ValueError("Only http(s) URLs without embedded credentials are accepted")
    if not await asyncio.to_thread(is_public, parts.hostname):
        raise ValueError("Private, loopback and reserved addresses are refused")

    cid = uuid.uuid4().hex
    folder = DATA_DIR / "captures" / cid
    folder.mkdir(parents=True)
    rec = {
        "capture_id": cid,
        "initial_url": url,
        "final_url": url,
        "redirect_chain": [url],
        "http_status": None,
        "timestamp_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "outcome": "Success",
        "error_detail": None,
        "page_title": None,
        "screenshot_path": None,
        "screenshot_sha256": None,
        "text_excerpt": "",
        "domain": parts.hostname,
        "ip_addresses": [],
        "qr_image_path": None,
        "qr_image_sha256": None,
        "qr_payloads": [],
        "html_metadata": {
            "lang": None,
            "meta_description": None,
            "meta_keywords": None,
            "canonical_url": None,
            "generator": None,
            "og_title": None,
            "og_site_name": None,
            "external_script_domains": [],
            "form_actions": [],
            "meta_tags": [],
        },
        "intelligence_source": "Playwright Passive Collector (sidecar/capture.py)",
        "file_hashes": [],
        "signals": {
            "has_login_form": False,
            "has_registration_form": False,
            "has_payment_page": False,
            "contacts": {"emails": [], "phones": [], "telegram": [], "whatsapp": []},
            "suspicious_claims": [],
        },
        "payment": {"methods": [], "gateway_domain": None, "upi_ids": [], "red_flags": [], "evidence": []},
    }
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
            ctx = await browser.new_context(
                accept_downloads=False,
                service_workers="block",
                ignore_https_errors=True,
                locale="en-IN",
                timezone_id="Asia/Kolkata",
                viewport={"width": 1366, "height": 900},
            )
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
                    loc = res.headers.get("location")
                    if loc:
                        target = urljoin(res.url, loc)
                        chain.append(target)

            page.on("request", on_request)
            page.on("response", on_response)
            failed = None
            try:
                await page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
                try:
                    await page.wait_for_load_state("networkidle", timeout=min(8000, timeout_ms))
                except PWTimeout:
                    pass
            except PWTimeout:
                failed = ("Timeout", "Navigation timed out")
            except PWError as e:
                msg = e.message.splitlines()[0]
                if "ERR_NAME_NOT_RESOLVED" in msg or "ERR_NAME_RESOLUTION_FAILED" in msg:
                    kind = "DNS Failure"
                elif "TIMED_OUT" in msg:
                    kind = "Timeout"
                elif "ERR_CONNECTION_REFUSED" in msg or "ERR_CONNECTION_RESET" in msg or "ERR_ADDRESS_UNREACHABLE" in msg:
                    kind = "Page Unavailable"
                else:
                    kind = "Access Denied"
                failed = (kind, msg)

            # Redirect hops bypass route handlers, so re-check every hop and discard private content.
            for hop in chain:
                hop_parts = urlsplit(hop)
                if hop_parts.scheme not in ("http", "https") or not await asyncio.to_thread(is_public, hop_parts.hostname or ""):
                    private_hit.append(hop)
            if page.url.startswith(("http://", "https://")):
                final_host = urlsplit(page.url).hostname or ""
                if not await asyncio.to_thread(is_public, final_host):
                    private_hit.append(page.url)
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

            text, links, contact_hrefs, payment_links, card_selectors, qr_payloads, image_payment_hints = "", [], [], [], [], [], []
            has_pw, has_card, has_captcha, has_reg, unreadable_qr_count = False, False, False, False, 0
            if not failed or failed[0] == "Timeout":
                try:
                    shot = await page.screenshot(full_page=True, type="png", timeout=20_000)
                    (folder / "page.png").write_bytes(shot)
                    rec["screenshot_path"] = str(folder / "page.png")
                    rec["screenshot_sha256"] = hashlib.sha256(shot).hexdigest()
                    title = await page.title()
                    rec["page_title"] = title.strip() if title else None
                    text = await page.inner_text("body", timeout=5000)
                    links = await page.eval_on_selector_all("a[href^='upi:' i]", "e => e.map(a => a.href)")
                    payment_links = await page.evaluate(
                        """() => {
                            const hosts = ['rzp.io', 'pages.razorpay.com', 'paytm.me', 'phon.pe', 'gpay.app.goo.gl', 'buy.stripe.com', 'paypal.me', 'instamojo.com', 'cashfree.com'];
                            return Array.from(document.querySelectorAll('a[href]'))
                                .filter(a => {
                                    const h = (a.getAttribute('href') || '').toLowerCase();
                                    const t = (a.innerText || '').toLowerCase();
                                    return hosts.some(d => h.includes(d)) || /payment\\s*link|pay\\s*now/.test(t);
                                })
                                .map(a => ({ href: a.href, text: (a.innerText || '').trim().slice(0, 120) }));
                        }"""
                    )
                    contact_hrefs = await page.eval_on_selector_all(
                        "a[href^='mailto:' i], a[href^='tel:' i], a[href*='t.me/'], a[href*='wa.me/'], a[href*='whatsapp.com/']",
                        "e => e.map(a => a.href)",
                    )
                    has_pw = await page.locator("input[type=password]").count() > 0
                    card_selectors = await page.eval_on_selector_all(
                        "input[autocomplete^='cc-'], input[name*='cardnum' i], input[name*='card_num' i], input[name*='cvv' i]",
                        "els => els.map(el => `<${el.tagName.toLowerCase()} name='${el.name || ''}' autocomplete='${el.autocomplete || ''}'>`)",
                    )
                    has_card = len(card_selectors) > 0
                    has_captcha = any(re.search(r"recaptcha/api2|hcaptcha\.com|challenges\.cloudflare", f.url) for f in page.frames)
                    has_reg = await page.evaluate(
                        """() => {
                            const forms = Array.from(document.querySelectorAll('form'));
                            return forms.some(f => {
                                const txt = (f.innerText || '').toLowerCase();
                                const inputs = f.querySelectorAll('input').length;
                                const hasConfirm = !!f.querySelector('input[name*="confirm" i], input[name*="repeat" i]');
                                return (inputs >= 3 && (hasConfirm || /register|sign\\s*up|create\\s*account|enroll/.test(txt)))
                                    || (f.querySelectorAll('input[type="password"]').length >= 2);
                            });
                        }"""
                    )
                    image_payment_hints = await page.evaluate(
                        """() => Array.from(document.querySelectorAll('img'))
                            .map(img => `${img.alt || ''} ${img.title || ''} ${img.getAttribute('src') || ''}`.trim())
                            .filter(s => /upi|ifsc|account|bank|pay|gpay|phonepe|qr|scan/i.test(s))
                            .slice(0, 10)"""
                    )
                    html_metadata = await page.evaluate(
                        """() => {
                            const getMeta = (key) => {
                                const el = document.querySelector(`meta[name="${key}" i], meta[property="${key}" i]`);
                                return el ? (el.getAttribute('content') || '').trim().slice(0, 300) || null : null;
                            };
                            const canonicalEl = document.querySelector('link[rel="canonical" i]');
                            const scripts = Array.from(document.querySelectorAll('script[src]'))
                                .map(s => {
                                    try { return new URL(s.src, location.href).hostname; } catch { return ''; }
                                })
                                .filter(h => h && h !== location.hostname);
                            const formActions = Array.from(document.querySelectorAll('form'))
                                .map(f => (f.getAttribute('action') || '').trim().slice(0, 200))
                                .filter(Boolean);
                            const metaTags = Array.from(document.querySelectorAll('meta'))
                                .map(m => ({
                                    name: (m.getAttribute('name') || m.getAttribute('property') || m.getAttribute('http-equiv') || '').trim().slice(0, 80),
                                    content: (m.getAttribute('content') || '').trim().slice(0, 240),
                                }))
                                .filter(x => x.name && x.content)
                                .slice(0, 15);
                            return {
                                lang: (document.documentElement.getAttribute('lang') || '').trim() || null,
                                meta_description: getMeta('description'),
                                meta_keywords: getMeta('keywords'),
                                canonical_url: canonicalEl ? (canonicalEl.getAttribute('href') || '').trim().slice(0, 300) || null : null,
                                generator: getMeta('generator'),
                                og_title: getMeta('og:title'),
                                og_site_name: getMeta('og:site_name'),
                                external_script_domains: Array.from(new Set(scripts)).slice(0, 20),
                                form_actions: Array.from(new Set(formActions)).slice(0, 15),
                                meta_tags: metaTags,
                            };
                        }"""
                    )
                    if isinstance(html_metadata, dict):
                        rec["html_metadata"] = html_metadata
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
                                rec["qr_image_sha256"] = hashlib.sha256(png).hexdigest()
                        else:
                            alt_txt = (await el.get_attribute("alt") or "").lower()
                            if "qr" in alt_txt:
                                unreadable_qr_count += 1
                except PWError as e:
                    rec["error_detail"] = f"Partial capture: {e.message.splitlines()[0]}"

            if failed:
                rec["outcome"], rec["error_detail"] = failed
            else:
                rec["outcome"] = classify(
                    rec["http_status"],
                    rec["final_url"],
                    text,
                    has_pw,
                    has_captcha,
                    rec["final_url"] != url,
                )
            rec["text_excerpt"] = " ".join(text.split())[:4000]
            rec["qr_payloads"] = qr_payloads
            rec["payment"] = payment_intel(
                text,
                hosts,
                has_card,
                qr_payloads,
                links,
                payment_links,
                card_selectors,
                rec["qr_image_path"],
                rec["final_url"],
                image_payment_hints,
                unreadable_qr_count,
            )
            rec["signals"] = {
                "has_login_form": bool(has_pw),
                "has_registration_form": bool(has_reg),
                "has_payment_page": bool(has_card or rec["payment"]["methods"]),
                "contacts": extract_contacts(text, contact_hrefs),
                "suspicious_claims": detect_suspicious_claims(text, rec["final_url"]),
            }
        finally:
            await browser.close()

    file_hashes = []
    if rec.get("screenshot_path") and (folder / "page.png").exists():
        b = (folder / "page.png").read_bytes()
        file_hashes.append({
            "file_kind": "screenshot",
            "file_path": rec["screenshot_path"],
            "sha256": rec["screenshot_sha256"] or hashlib.sha256(b).hexdigest(),
            "size_bytes": len(b),
        })
    if rec.get("qr_image_path") and (folder / "qr.png").exists():
        b = (folder / "qr.png").read_bytes()
        qr_hash = rec.get("qr_image_sha256") or hashlib.sha256(b).hexdigest()
        rec["qr_image_sha256"] = qr_hash
        file_hashes.append({
            "file_kind": "qr_image",
            "file_path": rec["qr_image_path"],
            "sha256": qr_hash,
            "size_bytes": len(b),
        })

    record_path = folder / "record.json"
    rec["file_hashes"] = file_hashes
    record_bytes = json.dumps(rec, indent=2, ensure_ascii=False).encode("utf-8")
    record_hash = hashlib.sha256(record_bytes).hexdigest()
    file_hashes.append({
        "file_kind": "capture_record",
        "file_path": str(record_path),
        "sha256": record_hash,
        "size_bytes": len(record_bytes),
    })
    rec["file_hashes"] = file_hashes
    record_path.write_text(json.dumps(rec, indent=2, ensure_ascii=False), encoding="utf-8")
    final_record_hash = hashlib.sha256(record_path.read_bytes()).hexdigest()
    rec["file_hashes"][-1]["sha256"] = final_record_hash
    rec["file_hashes"][-1]["size_bytes"] = record_path.stat().st_size

    manifest_lines = [
        f"{item['sha256']}  {Path(item['file_path']).name}"
        for item in rec["file_hashes"]
    ]
    if manifest_lines:
        (folder / "manifest.sha256").write_text("\n".join(manifest_lines) + "\n", encoding="utf-8")
    return rec
