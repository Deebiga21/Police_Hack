"""Section 79(3)(b) IT Act takedown notice generator (DOCX + PDF).

The sidecar never decides notice wording: all legal text comes from docs/SECTION_79_TEMPLATE.md (path is
configurable) and every {{placeholder}} must be supplied, otherwise nothing is written (CONTRACTS.md 6.4).
DOCX and PDF are rendered from the same block list, so their text is identical. Notices are DRAFTS: the
tool never transmits them (H6) and they carry no effect until an authorised officer signs.

Entry points:
    render_notice(...)          contract mode - caller supplies the complete placeholder registry
    generate_from_capture(req)  convenience mode - builds the registry from a stored capture + analysis
    generate(rec, req)          Section O draft mode - supports custom category templates & [MISSING: ...] markers
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from xml.sax.saxutils import escape

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.lib.utils import ImageReader
from reportlab.platypus import HRFlowable, Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

import capture as cap

TEMPLATE_PATH = Path(os.getenv("KAVALAN_TEMPLATE", Path(__file__).resolve().parent.parent / "docs" / "SECTION_79_TEMPLATE.md"))
IST = timezone(timedelta(hours=5, minutes=30))
DRAFT = "DRAFT - NOT VALID UNTIL SIGNED BY AN AUTHORISED OFFICER"
DRAFT_WATERMARK = "DRAFT — NOT VALID UNTIL SIGNED BY AN AUTHORISED OFFICER (DO NOT AUTO-SEND)"
RANKS = ["CONSTABLE", "HEAD_CONSTABLE", "SI", "INSPECTOR", "DSP", "ASP", "SP", "DIG", "IG", "ADGP", "DGP"]
RANK_LABELS = {"CONSTABLE": "Constable", "HEAD_CONSTABLE": "Head Constable", "SI": "Sub-Inspector of Police", "INSPECTOR": "Inspector of Police",
               "DSP": "Deputy Superintendent of Police", "ASP": "Additional Superintendent of Police", "SP": "Superintendent of Police",
               "DIG": "Deputy Inspector General of Police", "IG": "Inspector General of Police",
               "ADGP": "Additional Director General of Police", "DGP": "Director General of Police"}
PLACEHOLDER = re.compile(r"\{\{\s*([\w.]+)\s*\}\}")
CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
IMAGE_KEY = "evidence.screenshot_image"
_seq_lock = threading.Lock()


class NoticeError(Exception):
    """Carries the contract error envelope for /notice (HTTP 422, or 400/404 for gate and lookup failures)."""

    def __init__(self, code: str, message: str, details: dict | None = None, status: int = 422):
        super().__init__(message)
        self.code, self.message, self.details, self.status = code, message, details or {}, status


# --------------------------------------------------------------------------- template -> blocks
def load_template(path: Path) -> tuple[str, dict]:
    if not path.is_file():
        raise NoticeError("TEMPLATE_NOT_FOUND", f"Template not found: {path.name}")
    raw = path.read_bytes()
    text = raw.decode("utf-8")
    meta: dict[str, str] = {}
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if m:
        meta = {k.strip(): v.strip().strip('"') for k, v in (ln.split(":", 1) for ln in m.group(1).splitlines() if ":" in ln)}
        text = text[m.end():]
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)  # drafting notes never reach the output
    meta["sha256"] = hashlib.sha256(raw).hexdigest()
    return text, meta


_BLOCK_START = re.compile(r"^(#{1,3}\s|---$|\||>|&nbsp;$)")


def parse_blocks(text: str) -> list[dict]:
    blocks: list[dict] = []
    lines = text.splitlines()
    i = 0
    img_line = "{{" + IMAGE_KEY + "}}"
    while i < len(lines):
        s = lines[i].strip()
        if not s:
            i += 1
        elif s == "&nbsp;":
            blocks.append({"t": "spacer"})
            i += 1
        elif s == "---":
            blocks.append({"t": "hr"})
            i += 1
        elif m := re.match(r"^(#{1,3})\s+(.*)$", s):
            blocks.append({"t": f"h{len(m.group(1))}", "lines": [m.group(2)]})
            i += 1
        elif s.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                if not all(re.fullmatch(r":?-{2,}:?", c) for c in cells):
                    rows.append(cells)
                i += 1
            blocks.append({"t": "table", "rows": rows})
        elif s.startswith(">"):
            q = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                q.append(lines[i].strip().lstrip(">").strip())
                i += 1
            blocks.append({"t": "quote", "lines": q})
        elif s == img_line:
            blocks.append({"t": "image"})
            i += 1
        else:
            para = []
            while i < len(lines) and lines[i].strip() and not _BLOCK_START.match(lines[i].strip()) and lines[i].strip() != img_line:
                para.append(lines[i].strip())
                i += 1
            blocks.append({"t": "p", "lines": para})
    return blocks


def runs(line: str, values: dict[str, str]) -> list[tuple[str, bool, bool, bool]]:
    """Inline markup -> (text, bold, italic, code). Substituted values are plain text: never parsed as markup."""
    bold = ital = code = False
    out: list[tuple[str, bool, bool, bool]] = []
    for part in re.split(r"(\{\{\s*[\w.]+\s*\}\})", line):
        m = PLACEHOLDER.fullmatch(part)
        if m:
            out.append((values[m.group(1)], bold, ital, code))
            continue
        buf, i = "", 0
        while i < len(part):
            tok = "**" if part.startswith("**", i) else part[i] if part[i] in "*`" else None
            if tok:
                if buf:
                    out.append((buf, bold, ital, code))
                    buf = ""
                if tok == "**":
                    bold = not bold
                elif tok == "*":
                    ital = not ital
                else:
                    code = not code
                i += len(tok)
            else:
                buf += part[i]
                i += 1
        if buf:
            out.append((buf, bold, ital, code))
    return out


def clean(v) -> str:
    return " ".join(CTRL.sub("", str(v)).replace("₹", "Rs.").split())[:4000]


def pdf_safe(text: str) -> None:
    try:
        text.encode("cp1252")  # built-in PDF fonts cannot render Tamil and other scripts
    except UnicodeEncodeError:
        raise NoticeError("VALIDATION_ERROR", "Notice text must be in English/Latin characters so DOCX and PDF stay identical", status=400) from None


def _texts(b: dict) -> list[str]:
    return list(b.get("lines", [])) + [c for r in b.get("rows", []) for c in r]


# --------------------------------------------------------------------------- writers
def _fit(path: Path, max_w=6.2, max_h=8.3) -> tuple[float, float]:
    w, h = ImageReader(str(path)).getSize()
    k = min(max_w / w, max_h / h)
    return w * k, h * k


def _atomic(path: Path, writer) -> dict:
    tmp = path.with_name(path.name + ".tmp")
    writer(tmp)
    os.replace(tmp, path)
    data = path.read_bytes()
    return {"path": str(path), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}


def write_docx(blocks, values, image: Path | None, out: Path, meta: dict) -> dict:
    def build(tmp: Path):
        doc = Document()
        sec = doc.sections[0]
        sec.page_width, sec.page_height = Inches(8.27), Inches(11.69)
        sec.left_margin = sec.right_margin = sec.top_margin = sec.bottom_margin = Inches(1)
        doc.styles["Normal"].font.size = Pt(11)
        hr_ = sec.header.paragraphs[0].add_run(DRAFT)
        hr_.bold, hr_.font.size = True, Pt(8)
        fr = sec.footer.paragraphs[0].add_run(f"Ref: {meta['reference_no']} | Evidence SHA-256: {meta['sha256_evidence']}")
        fr.font.size = Pt(7)

        def fill(par, line, force_bold=False):
            for text, b, it, cd in runs(line, values):
                r = par.add_run(text)
                r.bold, r.italic = b or force_bold, it
                if cd:
                    r.font.name, r.font.size = "Courier New", Pt(9)

        for b in blocks:
            t = b["t"]
            if t in ("h1", "h2", "h3"):
                p = doc.add_paragraph(style={"h1": "Title", "h2": "Heading 1", "h3": "Heading 2"}[t])
                fill(p, b["lines"][0])
                for r in p.runs:
                    r.font.color.rgb = RGBColor(0, 0, 0)
                    r.font.size = Pt({"h1": 18, "h2": 13, "h3": 12}[t])
            elif t == "p":
                p = doc.add_paragraph()
                for k, line in enumerate(b["lines"]):
                    fill(p, line)
                    if k < len(b["lines"]) - 1:
                        p.add_run().add_break()
            elif t == "quote":
                p = doc.add_paragraph()
                p.paragraph_format.left_indent = Inches(0.4)
                fill(p, " ".join(b["lines"]))
                for r in p.runs:
                    r.italic = True
            elif t == "spacer":
                doc.add_paragraph()
            elif t == "hr":
                p = doc.add_paragraph()
                pb, bt = OxmlElement("w:pBdr"), OxmlElement("w:bottom")
                for k, v in (("w:val", "single"), ("w:sz", "6"), ("w:space", "1"), ("w:color", "808080")):
                    bt.set(qn(k), v)
                pb.append(bt)
                p._p.get_or_add_pPr().append(pb)
            elif t == "table":
                ncol = max(len(r) for r in b["rows"])
                tbl = doc.add_table(rows=len(b["rows"]), cols=ncol)
                tbl.style = "Table Grid"
                for ri, row in enumerate(b["rows"]):
                    for ci in range(ncol):
                        fill(tbl.cell(ri, ci).paragraphs[0], row[ci] if ci < len(row) else "", force_bold=ri == 0)
                doc.add_paragraph()
            elif t == "image" and image:
                doc.add_picture(str(image), width=Inches(_fit(image)[0]))
        cp = doc.core_properties
        cp.title, cp.author, cp.comments = meta["reference_no"], meta["issuing_name"], f"Evidence SHA-256: {meta['sha256_evidence']}"
        doc.save(str(tmp))

    return _atomic(out, build)


def write_pdf(blocks, values, image: Path | None, out: Path, meta: dict) -> dict:
    ss = getSampleStyleSheet()
    body = ParagraphStyle("b", parent=ss["BodyText"], fontSize=10, leading=13)
    sty = {"h1": ParagraphStyle("h1", parent=ss["Title"], fontSize=15, leading=19),
           "h2": ParagraphStyle("h2", parent=ss["Heading2"], fontSize=12, leading=15),
           "h3": ParagraphStyle("h3", parent=ss["Heading3"], fontSize=11, leading=14),
           "quote": ParagraphStyle("q", parent=body, leftIndent=24, fontName="Helvetica-Oblique"),
           "cell": ParagraphStyle("c", parent=body, fontSize=9, leading=11)}

    def markup(line, force_bold=False) -> str:
        parts = []
        for text, b, it, cd in runs(line, values):
            s = escape(text)
            s = f'<font face="Courier" size="8">{s}</font>' if cd else s
            s = f"<b>{s}</b>" if (b or force_bold) else s
            parts.append(f"<i>{s}</i>" if it else s)
        return "".join(parts)

    story: list = []
    for b in blocks:
        t = b["t"]
        if t in ("h1", "h2", "h3"):
            story.append(Paragraph(markup(b["lines"][0]), sty[t]))
        elif t == "p":
            story += [Paragraph("<br/>".join(markup(x) for x in b["lines"]), body), Spacer(1, 4)]
        elif t == "quote":
            story.append(Paragraph(markup(" ".join(b["lines"])), sty["quote"]))
        elif t == "spacer":
            story.append(Spacer(1, 18))
        elif t == "hr":
            story.append(HRFlowable(width="100%", thickness=0.6, color=colors.grey, spaceBefore=4, spaceAfter=6))
        elif t == "table":
            ncol = max(len(r) for r in b["rows"])
            data = [[Paragraph(markup(r[c] if c < len(r) else "", force_bold=ri == 0), sty["cell"]) for c in range(ncol)] for ri, r in enumerate(b["rows"])]
            width = 6.27 * inch
            cols = [1.9 * inch, width - 1.9 * inch] if ncol == 2 else [width / ncol] * ncol
            tbl = Table(data, colWidths=cols, repeatRows=1)
            tbl.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, colors.grey), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                                     ("BACKGROUND", (0, 0), (-1, 0), colors.whitesmoke)]))
            story += [tbl, Spacer(1, 8)]
        elif t == "image" and image:
            w, h = _fit(image)
            story.append(Image(str(image), w * inch, h * inch))

    def decorate(c, d):
        c.setFont("Helvetica-Bold", 8)
        c.drawCentredString(A4[0] / 2, A4[1] - 30, DRAFT)
        c.setFont("Helvetica", 7)
        c.drawString(inch, 28, f"Ref: {meta['reference_no']} | Evidence SHA-256: {meta['sha256_evidence']}")
        c.drawRightString(A4[0] - inch, 28, f"Page {d.page}")

    pages = {"n": 0}

    def build(tmp: Path):
        doc = SimpleDocTemplate(str(tmp), pagesize=A4, leftMargin=inch, rightMargin=inch, topMargin=inch, bottomMargin=inch,
                                title=meta["reference_no"], author=meta["issuing_name"], subject=f"Evidence SHA-256: {meta['sha256_evidence']}")
        doc.build(story, onFirstPage=decorate, onLaterPages=decorate)
        pages["n"] = doc.page

    return {**_atomic(out, build), "pages": pages["n"]}


# --------------------------------------------------------------------------- contract mode
def render_notice(*, template_path: Path, template_version: str | None, formats: list[str], output_dir: Path, base_filename: str,
                  include_annexures: bool, placeholders: dict, screenshot_path: str, screenshot_sha256: str,
                  extra_blocks: list[dict] | None = None, notice_id: str | None = None) -> dict:
    text, tmeta = load_template(template_path)
    if template_version and tmeta.get("template_version") and tmeta["template_version"] != template_version:
        raise NoticeError("VALIDATION_ERROR", "template_version does not match the template file",
                          {"expected": template_version, "found": tmeta["template_version"]}, 400)
    blocks = parse_blocks(text)
    if not include_annexures:
        cut = next((i for i, b in enumerate(blocks) if b["t"] in ("h1", "h2", "h3") and "ANNEXURE" in b["lines"][0].upper()), None)
        if cut is not None:
            blocks = blocks[:cut] + blocks[-2:]  # keep the closing rule + draft footer
    elif extra_blocks:
        blocks = blocks[:-2] + extra_blocks + blocks[-2:]
    values = {k: clean(v) for k, v in placeholders.items()}
    wanted = {k for b in blocks for ln in _texts(b) for k in PLACEHOLDER.findall(ln)}
    missing = sorted(k for k in wanted if not values.get(k))
    if missing:
        raise NoticeError("TEMPLATE_PLACEHOLDER_MISSING", "Template placeholders are missing or empty", {"missing": missing})
    image = None
    if screenshot_path:
        image = Path(screenshot_path)
        if not image.is_file():
            raise NoticeError("EVIDENCE_FILE_MISSING", "Screenshot file not found")
        if screenshot_sha256 and hashlib.sha256(image.read_bytes()).hexdigest() != screenshot_sha256.lower():
            raise NoticeError("EVIDENCE_HASH_MISMATCH", "Screenshot no longer matches its SHA-256")
    elif any(b["t"] == "image" for b in blocks):
        raise NoticeError("EVIDENCE_FILE_MISSING", "Screenshot file not found")
    for b in blocks:  # validate characters up front so a failure writes no files
        for ln in _texts(b):
            for t_, *_ in runs(ln, values):
                pdf_safe(t_)
    meta = {"reference_no": values.get("notice.reference_no", "NOTICE"), "issuing_name": values.get("officer.issuing.name", "Issuing officer"),
            "sha256_evidence": (screenshot_sha256 or "").lower()}
    output_dir.mkdir(parents=True, exist_ok=True)
    res: dict = {"docx": None, "pdf": None}
    if "docx" in formats:
        res["docx"] = write_docx(blocks, values, image, output_dir / f"{base_filename}.docx", meta)
    if "pdf" in formats:
        res["pdf"] = write_pdf(blocks, values, image, output_dir / f"{base_filename}.pdf", meta)
    return {"notice_id": notice_id, "template_version": tmeta.get("template_version", "unknown"), "template_sha256": tmeta["sha256"],
            "generated_at": cap.now_iso(), **res, "resolved_placeholders": len(wanted), "warnings": []}


# --------------------------------------------------------------------------- convenience mode (from a stored capture)
def _dmy(iso: str | None) -> str:
    try:
        return datetime.fromisoformat((iso or "").replace("Z", "+00:00")).astimezone(IST).strftime("%d-%m-%Y")
    except ValueError:
        return "Not available"


def next_reference(prefix: str = "TNCCW") -> str:
    folder = cap.DATA_DIR / "notices"
    folder.mkdir(parents=True, exist_ok=True)
    seqf = folder / ".seq"
    with _seq_lock:
        n = int(seqf.read_text() or 0) + 1 if seqf.exists() else 1
        seqf.write_text(str(n))
    return f"{prefix}/{datetime.now(IST).year}/{n:05d}"


def load_capture(capture_id: str) -> tuple[dict, dict]:
    folder = cap.DATA_DIR / "captures" / capture_id
    rec_path = folder / "record.json"
    if not rec_path.is_file():
        raise NoticeError("EVIDENCE_FILE_MISSING", "Unknown capture_id", status=404)
    rec = json.loads(rec_path.read_text(encoding="utf-8"))
    ana_path = folder / "analysis.json"
    return rec, (json.loads(ana_path.read_text(encoding="utf-8")) if ana_path.is_file() else {})


def generate_from_capture(req: dict) -> dict:
    rec, ana = load_capture(req["capture_id"])
    v, iss, prep, im = req["verification"], req["issuing_officer"], req["prepared_by"], req["intermediary"]
    if v["decision"] != "CONFIRMED" or v["final_category"] in ("NOT_FRAUD", "UNDETERMINED"):
        raise NoticeError("VALIDATION_ERROR", "A CONFIRMED human verification with a fraud category is required", {"gate": "H1_NOT_VERIFIED"}, 400)
    if RANKS.index(iss["rank_code"]) < RANKS.index(req["issuing_authority_min_rank"]):
        raise NoticeError("VALIDATION_ERROR", "Issuing officer rank is below the prescribed minimum",
                          {"gate": "H5_ISSUING_AUTHORITY_RANK_INSUFFICIENT"}, 400)
    sha = rec.get("screenshot_sha256")
    if not sha or not rec.get("screenshot_path"):
        raise NoticeError("EVIDENCE_FILE_MISSING", "This capture has no screenshot; a notice needs evidence", {"outcome": rec.get("outcome")})
    if not v.get("screenshot_viewed"):
        raise NoticeError("VALIDATION_ERROR", "The officer must have viewed the screenshot before a notice is drafted", {"gate": "H2_SCREENSHOT_NOT_VIEWED"}, 400)
    if v["evidence_sha256_acknowledged"].lower() != sha:
        raise NoticeError("EVIDENCE_HASH_MISMATCH", "Officer-acknowledged hash differs from the stored evidence hash", {"gate": "H2"})
    if rec.get("outcome") != "Success" and not v.get("acknowledge_failed_capture"):
        raise NoticeError("VALIDATION_ERROR", "Capture was not a clean success; the officer must acknowledge it", {"gate": "H2_FAILED_CAPTURE"}, 400)

    whois, dns, tls = ana.get("whois") or {}, ana.get("dns") or {}, ana.get("tls") or {}
    ref = req.get("reference_no") or next_reference()
    now = datetime.now(IST)
    hours = req["compliance_window_hours"]
    final_host = rec.get("domain") or ""
    redirects = rec.get("redirect_chain") or [rec["initial_url"]]
    na = "Not available"
    pretty = lambda s: s.replace("_", " ").title()
    ph = {
        "notice.reference_no": ref, "notice.date": now.strftime("%d-%m-%Y"), "notice.place": req["place"],
        "notice.letterhead_address": req["letterhead_address"], "notice.compliance_window_hours": str(hours),
        "notice.preservation_days": str(req["preservation_days"]), "complaint.id": req["complaint_id"],
        "complaint.date": _dmy(req["complaint_date"]) if req.get("complaint_date") else na,
        "case.id": req.get("case_id") or f"CASE-{req['complaint_id']}-01",
        "target.url": rec["initial_url"], "target.final_url": rec["final_url"],
        "target.domain": cap.domain_features(final_host)["registrable_domain"] if final_host else na,
        "target.ip": ", ".join(rec.get("ip_addresses") or dns.get("a", [])) or na, "target.registrar": whois.get("registrar") or na,
        "target.registered_on": _dmy(whois["domain_created_at"]) if whois.get("domain_created_at") else na,
        "target.asn_org": na, "target.ssl_issuer": tls.get("issuer_org") or tls.get("issuer_cn") or na,
        "evidence.sha256": sha, "evidence.captured_at_utc": rec["captured_at"],
        "evidence.captured_at_ist": datetime.fromisoformat(rec["captured_at"].replace("Z", "+00:00")).astimezone(IST).strftime("%d-%m-%Y %H:%M:%S IST"),
        "evidence.screenshot_filename": Path(rec["screenshot_path"]).name, "evidence.http_status": str(rec.get("http_status") or na),
        "evidence.page_title": rec.get("page_title") or na,
        "evidence.tool_versions": ", ".join(f"{k} {x}" for k, x in (rec.get("tooling") or {}).items() if x) or na,
        IMAGE_KEY: Path(rec["screenshot_path"]).name,
        "fraud.category": pretty(v["final_category"]), "fraud.subcategory": v.get("final_subcategory") or na,
        "fraud.summary": v["fraud_summary"], "fraud.legal_provisions": v["legal_provisions"],
        "verification.id": v["verification_id"], "verification.date": _dmy(v["verified_at"]),
        "intermediary.name": im["name"], "intermediary.type": pretty(im["type"]), "intermediary.address": im["address"],
        "intermediary.email": im["grievance_email"], "intermediary.portal_url": im.get("portal_url") or na,
    }
    for who, o in (("issuing", iss), ("prepared", prep)):
        ph.update({f"officer.{who}.name": o["name"], f"officer.{who}.rank": RANK_LABELS[o["rank_code"]],
                   f"officer.{who}.designation": o["designation"], f"officer.{who}.email": o["email"],
                   f"officer.{who}.phone": o["phone"], f"officer.{who}.badge_no": o["badge_no"]})
    ph["officer.issuing.unit"] = iss["unit"]
    detail = {d["url"]: d for d in rec.get("redirect_chain_detail", [])}
    rows = [["Hop", "URL (exact)", "Status / type"]]
    for i, u in enumerate(redirects):
        d = detail.get(u)
        rows.append([str(i + 1), "{{x.hop%d}}" % i, f"{d['status']} / {d['kind']}" if d else "final destination" if i == len(redirects) - 1 else "observed"])
        ph[f"x.hop{i}"] = u
    ph["x.deadline"] = (now + timedelta(hours=hours)).strftime("%d-%m-%Y %H:%M IST")
    ph["x.hours"] = f"{hours} hours from receipt"
    extra = [{"t": "h2", "lines": ["ANNEXURE D — Observed redirect chain and compliance window"]}, {"t": "table", "rows": rows},
             {"t": "table", "rows": [["Item", "Particulars"], ["Compliance window", "{{x.hours}}"],
                                     ["Due by, if received at time of issue", "{{x.deadline}}"]]}]
    base = re.sub(r"[^\w.-]+", "_", f"{ref}_{ph['case.id']}")
    out = render_notice(template_path=Path(req.get("template_path") or TEMPLATE_PATH), template_version=None, formats=req["formats"],
                        output_dir=cap.DATA_DIR / "notices", base_filename=base, include_annexures=req["include_annexures"],
                        placeholders=ph, screenshot_path=rec["screenshot_path"], screenshot_sha256=sha, extra_blocks=extra)
    return {**out, "reference_no": ref, "status": "DRAFT_UNSIGNED", "compliance_window_hours": hours,
            "compliance_due_if_received_at_issue_ist": ph["x.deadline"], "evidence_sha256": sha,
            "note": "Draft only. Kavalan never transmits notices; an authorised officer must sign and send it."}


# --------------------------------------------------------------------------- Section O draft mode (custom category templates & missing markers)
def _mark(value: object, field_name: str, missing_fields: list[str]) -> str:
    if value is None:
        if field_name not in missing_fields:
            missing_fields.append(field_name)
        return f"[MISSING: {field_name}]"
    s = " ".join(str(value).split()).strip()
    if not s:
        if field_name not in missing_fields:
            missing_fields.append(field_name)
        return f"[MISSING: {field_name}]"
    return s


def _strip_frontmatter_and_comments(text: str) -> str:
    cleaned = re.sub(r"\A---[\s\S]*?---\s*", "", text)
    cleaned = re.sub(r"<!--[\s\S]*?-->", "", cleaned)
    return cleaned


def build_context(rec: dict, req: dict) -> tuple[dict[str, str], list[str]]:
    if not req.get("human_verified"):
        raise ValueError("H1: Notice generation requires human_verified=True")

    missing: list[str] = []
    pay = rec.get("payment") or {}
    verified_flags = req.get("confirmed_red_flags") or []
    verified_support = req.get("supporting_evidence") or []

    def join_or_missing(items: list[str], field: str, empty_msg: str | None = None) -> str:
        clean_items = [str(x).strip() for x in (items or []) if str(x).strip()]
        if clean_items:
            return ", ".join(clean_items)
        if empty_msg is not None:
            return empty_msg
        if field not in missing:
            missing.append(field)
        return f"[MISSING: {field}]"

    raw_ts = rec.get("timestamp_utc") or rec.get("captured_at") or ""
    if raw_ts:
        try:
            dt = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
            cap_utc = dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
            cap_ist = dt.astimezone(IST).strftime("%d-%m-%Y %H:%M:%S IST")
        except ValueError:
            cap_utc = raw_ts
            cap_ist = raw_ts
    else:
        cap_utc = _mark("", "evidence.captured_at_utc", missing)
        cap_ist = _mark("", "evidence.captured_at_ist", missing)

    now_ist = datetime.now(IST)
    sha256_val = _mark(rec.get("screenshot_sha256"), "evidence.sha256", missing)
    shot_name = Path(rec["screenshot_path"]).name if rec.get("screenshot_path") else _mark("", "evidence.screenshot_filename", missing)

    complaint_id = _mark(req.get("complaint_id"), "complaint.id", missing)
    case_id = _mark(req.get("case_id") or rec.get("case_id") or rec.get("capture_id"), "case.id", missing)
    initial_url = _mark(rec.get("initial_url"), "target.url", missing)
    final_url = _mark(rec.get("final_url") or rec.get("initial_url"), "target.final_url", missing)
    domain = _mark(rec.get("domain"), "target.domain", missing)
    ips = join_or_missing(rec.get("ip_addresses") or [], "target.ip")

    verified_cat = _mark(req.get("classification"), "fraud.category", missing)
    verified_sub = _mark(req.get("website_type") or req.get("classification"), "fraud.subcategory", missing)
    unlawful_act = _mark(req.get("unlawful_act"), "fraud.summary", missing)
    legal_prov = _mark(req.get("legal_provision"), "fraud.legal_provisions", missing)
    remarks = _mark(req.get("reviewer_remarks"), "verification.remarks", missing)

    interm_name = _mark(req.get("intermediary_name"), "intermediary.name", missing)
    interm_type = _mark(req.get("intermediary_type") or "Intermediary", "intermediary.type", missing)
    interm_addr = _mark(req.get("intermediary_address"), "intermediary.address", missing)
    interm_email = _mark(req.get("intermediary_email"), "intermediary.email", missing)
    interm_portal = _mark(req.get("intermediary_portal_url"), "intermediary.portal_url", missing)

    off_name = _mark(req.get("officer_name"), "officer.issuing.name", missing)
    off_rank = _mark(req.get("officer_rank"), "officer.issuing.rank", missing)
    off_desig = _mark(req.get("officer_designation"), "officer.issuing.designation", missing)
    off_unit = _mark(req.get("officer_unit") or "Tamil Nadu Police — Cyber Crime Wing", "officer.issuing.unit", missing)
    off_badge = _mark(req.get("officer_badge"), "officer.issuing.badge_no", missing)
    off_email = _mark(req.get("officer_email"), "officer.issuing.email", missing)
    off_phone = _mark(req.get("officer_phone"), "officer.issuing.phone", missing)

    prep_name = _mark(req.get("prepared_name") or req.get("reviewer_name"), "officer.prepared.name", missing)
    prep_rank = _mark(req.get("prepared_rank") or "Inspector of Police", "officer.prepared.rank", missing)
    prep_desig = _mark(req.get("prepared_designation") or "Investigating Officer", "officer.prepared.designation", missing)
    prep_badge = _mark(req.get("prepared_badge"), "officer.prepared.badge_no", missing)
    prep_email = _mark(req.get("prepared_email"), "officer.prepared.email", missing)
    prep_phone = _mark(req.get("prepared_phone"), "officer.prepared.phone", missing)

    comp_hours = _mark(req.get("compliance_window_hours"), "notice.compliance_window_hours", missing)
    pres_days = _mark(req.get("preservation_days") or "180", "notice.preservation_days", missing)
    ref_no = _mark(req.get("reference_no") or f"TNCCW/79(3)(b)/DRAFT/{complaint_id}", "notice.reference_no", missing)
    place = _mark(req.get("place") or "Chennai", "notice.place", missing)
    letterhead = _mark(
        req.get("letterhead_address") or "Cyber Crime Wing, Office of the DGP, Tamil Nadu Police",
        "notice.letterhead_address",
        missing,
    )

    confirmed_flags_text = (
        "; ".join(str(x) for x in verified_flags)
        if verified_flags
        else "[None explicitly confirmed by officer]"
    )
    support_text = (
        "; ".join(str(x) for x in verified_support)
        if verified_support
        else "[None listed]"
    )

    ctx: dict[str, str] = {
        "complaint_id": complaint_id,
        "notice_date": now_ist.strftime("%d-%m-%Y"),
        "captured_at": cap_ist,
        "initial_url": initial_url,
        "final_url": final_url,
        "redirect_chain": " -> ".join(rec.get("redirect_chain") or [initial_url]),
        "domain": domain,
        "ip_addresses": ips,
        "domain_intel": _mark(req.get("domain_intel"), "domain_intel", missing),
        "outcome": _mark(rec.get("outcome"), "evidence.outcome", missing),
        "http_status": str(rec.get("http_status") or "[MISSING: evidence.http_status]"),
        "sha256": sha256_val,
        "payment_methods": join_or_missing(pay.get("methods") or [], "payment.methods", "None verified"),
        "upi_ids": join_or_missing(pay.get("upi_ids") or [], "payment.upi_ids", "None verified"),
        "classification": verified_cat,
        "website_type": verified_sub,
        "unlawful_act": unlawful_act,
        "legal_provision": legal_prov,
        "reviewer_remarks": remarks,
        "reviewer_name": _mark(req.get("reviewer_name"), "reviewer_name", missing),
        "intermediary_name": interm_name,
        "intermediary_email": interm_email,
        "officer_name": off_name,
        "officer_rank": off_rank,
        "officer_designation": off_desig,
        "confirmed_red_flags": confirmed_flags_text,
        "supporting_evidence": support_text,
        "notice.letterhead_address": letterhead,
        "notice.reference_no": ref_no,
        "notice.date": now_ist.strftime("%d-%m-%Y"),
        "notice.place": place,
        "notice.compliance_window_hours": comp_hours,
        "notice.preservation_days": pres_days,
        "intermediary.name": interm_name,
        "intermediary.type": interm_type,
        "intermediary.address": interm_addr,
        "intermediary.email": interm_email,
        "intermediary.portal_url": interm_portal,
        "complaint.id": complaint_id,
        "complaint.date": _mark(req.get("complaint_date"), "complaint.date", missing),
        "case.id": case_id,
        "verification.id": _mark(req.get("verification_id"), "verification.id", missing),
        "verification.date": _mark(req.get("verification_date"), "verification.date", missing),
        "fraud.category": verified_cat,
        "fraud.subcategory": verified_sub,
        "fraud.summary": unlawful_act,
        "fraud.legal_provisions": legal_prov,
        "target.url": initial_url,
        "target.final_url": final_url,
        "target.domain": domain,
        "target.ip": ips,
        "target.asn_org": _mark(req.get("target_asn_org"), "target.asn_org", missing),
        "target.registrar": _mark(req.get("target_registrar"), "target.registrar", missing),
        "target.registered_on": _mark(req.get("target_registered_on"), "target.registered_on", missing),
        "target.ssl_issuer": _mark(req.get("target_ssl_issuer"), "target.ssl_issuer", missing),
        "evidence.captured_at_ist": cap_ist,
        "evidence.captured_at_utc": cap_utc,
        "evidence.sha256": sha256_val,
        "evidence.http_status": str(rec.get("http_status") or "[MISSING: evidence.http_status]"),
        "evidence.page_title": _mark(rec.get("page_title"), "evidence.page_title", missing),
        "evidence.tool_versions": "Kavalan Passive Sidecar v1.0",
        "evidence.screenshot_filename": shot_name,
        "evidence.screenshot_image": "[See Annexure C below]" if rec.get("screenshot_path") else "[MISSING: evidence.screenshot_image]",
        "officer.issuing.name": off_name,
        "officer.issuing.rank": off_rank,
        "officer.issuing.designation": off_desig,
        "officer.issuing.unit": off_unit,
        "officer.issuing.badge_no": off_badge,
        "officer.issuing.email": off_email,
        "officer.issuing.phone": off_phone,
        "officer.prepared.name": prep_name,
        "officer.prepared.rank": prep_rank,
        "officer.prepared.designation": prep_desig,
        "officer.prepared.badge_no": prep_badge,
        "officer.prepared.email": prep_email,
        "officer.prepared.phone": prep_phone,
        "verified.red_flags": confirmed_flags_text,
        "verified.supporting_evidence": support_text,
    }
    return ctx, missing


def render_blocks(
    ctx: dict[str, str],
    missing_fields: list[str],
    template_body: str | None = None,
) -> tuple[list[tuple[str, str]], str]:
    if template_body and template_body.strip():
        raw_tpl = template_body
        tpl_label = "user_approved_category_template"
    elif TEMPLATE_PATH.is_file():
        raw_tpl = TEMPLATE_PATH.read_text(encoding="utf-8")
        tpl_label = str(TEMPLATE_PATH.name)
    else:
        raise ValueError("No approved notice template supplied and base SECTION_79_TEMPLATE.md not found")

    cleaned = _strip_frontmatter_and_comments(raw_tpl)
    unknown = set(re.findall(r"\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}", cleaned)) - ctx.keys()
    if unknown:
        for u in sorted(unknown):
            ctx[u] = f"[MISSING: {u}]"
            if u not in missing_fields:
                missing_fields.append(u)

    blocks: list[tuple[str, str]] = [
        ("h3", "STATUS: DRAFT ONLY — NOT VALID UNTIL SIGNED — NEVER AUTO-TRANSMITTED"),
    ]
    for line in cleaned.splitlines():
        line = line.strip()
        if not line or line == "---" or line == "&nbsp;":
            continue
        if re.match(r"^\|\s*---", line):
            continue
        if line.startswith("|") and line.endswith("|"):
            cells = [c.strip() for c in line.strip("|").split("|")]
            line = " : ".join(cells)
            kind, body = ("li", line)
        else:
            m = re.match(r"(#{1,3}|[-*])\s+(.*)", line)
            kind, body = ("p", line) if not m else ("li" if m[1] in "-*" else f"h{len(m[1])}", m[2])
        body = body.replace("**", "").replace("`", "")
        rendered = re.sub(r"\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}", lambda g: ctx[g[1]], body)
        blocks.append((kind, rendered))

    blocks.append(("h3", "Verified Evidence Only (Human-Confirmed)"))
    blocks.append(("li", f"Officer-confirmed red flags: {ctx['verified.red_flags']}"))
    blocks.append(("li", f"Verified supporting evidence: {ctx['verified.supporting_evidence']}"))
    blocks.append(("li", f"Officer remarks: {ctx['reviewer_remarks']}"))
    if missing_fields:
        blocks.append(("h3", "Missing Fields Requiring Officer Completion Before Signing"))
        for mf in missing_fields:
            blocks.append(("li", f"[MISSING: {mf}]"))

    return blocks, tpl_label


def evidence_image(rec: dict) -> Path | None:
    shot_path = rec.get("screenshot_path")
    if not shot_path:
        return None
    path = Path(shot_path)
    if not path.is_file():
        return None
    expected = rec.get("screenshot_sha256")
    if expected and hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError("Evidence integrity check failed: screenshot no longer matches its SHA-256")
    return path


def fit(path: Path, max_w=6.0, max_h=8.5) -> tuple[float, float]:
    w, h = ImageReader(str(path)).getSize()
    scale = min(max_w / w, max_h / h)
    return w * scale, h * scale


def _write_section_o_docx(blocks: list[tuple[str, str]], image: Path | None, out: Path) -> None:
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Inches(8.27), Inches(11.69)
    sec.left_margin = sec.right_margin = Inches(1)
    doc.styles["Normal"].font.size = Pt(11)
    sec.header.paragraphs[0].text = DRAFT_WATERMARK
    sec.footer.paragraphs[0].text = DRAFT_WATERMARK
    for kind, text in blocks:
        if kind.startswith("h"):
            doc.add_heading(text, level=int(kind[1]))
        else:
            doc.add_paragraph(text, style="List Bullet" if kind == "li" else "Normal")
    if len(doc.paragraphs) >= 5:
        for p in doc.paragraphs[-5:-1]:
            p.paragraph_format.keep_with_next = True
    if image:
        doc.add_page_break()
        doc.add_heading("Annexure: Verified Full-page Screenshot", level=2)
        w, h = fit(image)
        doc.add_picture(str(image), width=Inches(w), height=Inches(h))
    doc.save(out)


def _write_section_o_pdf(blocks: list[tuple[str, str]], image: Path | None, out: Path) -> None:
    s = getSampleStyleSheet()
    styles = {"h1": s["Title"], "h2": s["Heading2"], "h3": s["Heading3"], "p": s["BodyText"], "li": s["BodyText"]}

    def para(kind: str, text: str) -> Paragraph:
        text = text.replace("₹", "Rs.").replace("—", "-")
        text = text.encode("cp1252", errors="replace").decode("cp1252")
        return Paragraph(escape(text), styles[kind], bulletText="•" if kind == "li" else None)

    def draw_draft_watermark(c, _doc):
        c.saveState()
        c.setFont("Helvetica-Bold", 8)
        c.drawCentredString(A4[0] / 2, A4[1] - 28, DRAFT_WATERMARK.replace("—", "-"))
        c.drawCentredString(A4[0] / 2, 24, "DRAFT - NEVER AUTO-TRANSMITTED")
        c.translate(A4[0] / 2, A4[1] / 2)
        c.rotate(42)
        c.setFillColorRGB(0.82, 0.18, 0.18, alpha=0.14)
        c.setFont("Helvetica-Bold", 62)
        c.drawCentredString(0, 0, "DRAFT")
        c.restoreState()

    story = [para(k, t) for k, t in blocks]
    if len(story) >= 5:
        story[-5:] = [KeepTogether(story[-5:])]
    if image:
        w, h = fit(image)
        story += [PageBreak(), para("h2", "Annexure: Verified Full-page Screenshot"), Image(str(image), w * inch, h * inch)]
    SimpleDocTemplate(str(out), pagesize=A4, leftMargin=inch, rightMargin=inch).build(
        story, onFirstPage=draw_draft_watermark, onLaterPages=draw_draft_watermark
    )


def generate(rec: dict, req: dict, output_dir: Path | None = None) -> dict:
    image = evidence_image(rec)
    ctx, missing = build_context(rec, req)
    blocks, tpl_label = render_blocks(ctx, missing, template_body=req.get("template_body"))
    folder = output_dir or (cap.DATA_DIR / "notices")
    folder.mkdir(parents=True, exist_ok=True)
    safe_cid = re.sub(r"[^A-Za-z0-9._-]+", "_", req["complaint_id"])
    stem = f"DRAFT_{safe_cid}_{datetime.now(IST):%Y%m%dT%H%M%S%f}"
    pdf, docx = folder / f"{stem}.pdf", folder / f"{stem}.docx"
    _write_section_o_pdf(blocks, image, pdf)
    _write_section_o_docx(blocks, image, docx)
    pdf_sha = hashlib.sha256(pdf.read_bytes()).hexdigest()
    docx_sha = hashlib.sha256(docx.read_bytes()).hexdigest()
    return {
        "docx_path": str(docx),
        "pdf_path": str(pdf),
        "docx_sha256": docx_sha,
        "pdf_sha256": pdf_sha,
        "missing_fields": missing,
        "template_used": tpl_label,
        "watermarked_draft": True,
        "auto_sent": False,
        "status": "DRAFT_UNSIGNED",
    }
