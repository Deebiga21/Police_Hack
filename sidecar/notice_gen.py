"""Draft Section 79(3)(b) notices (.docx + .pdf) from verified evidence and user-approved templates."""
import hashlib
import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from xml.sax.saxutils import escape

from docx import Document
from docx.shared import Inches, Pt
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.lib.utils import ImageReader
from reportlab.platypus import Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate

from capture import DATA_DIR

TEMPLATE_PATH = Path(
    os.getenv(
        "KAVALAN_TEMPLATE",
        Path(__file__).resolve().parent.parent / "docs" / "SECTION_79_TEMPLATE.md",
    )
)
IST = timezone(timedelta(hours=5, minutes=30))
DRAFT = "DRAFT — NOT VALID UNTIL SIGNED BY AN AUTHORISED OFFICER (DO NOT AUTO-SEND)"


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
        clean = [str(x).strip() for x in (items or []) if str(x).strip()]
        if clean:
            return ", ".join(clean)
        if empty_msg is not None:
            return empty_msg
        if field not in missing:
            missing.append(field)
        return f"[MISSING: {field}]"

    raw_ts = rec.get("timestamp_utc") or ""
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
        # Flat legacy keys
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
        # Dotted registry keys (docs/SECTION_79_TEMPLATE.md)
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


def write_docx(blocks: list[tuple[str, str]], image: Path | None, out: Path) -> None:
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Inches(8.27), Inches(11.69)
    sec.left_margin = sec.right_margin = Inches(1)
    doc.styles["Normal"].font.size = Pt(11)
    sec.header.paragraphs[0].text = DRAFT
    sec.footer.paragraphs[0].text = DRAFT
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


def write_pdf(blocks: list[tuple[str, str]], image: Path | None, out: Path) -> None:
    s = getSampleStyleSheet()
    styles = {"h1": s["Title"], "h2": s["Heading2"], "h3": s["Heading3"], "p": s["BodyText"], "li": s["BodyText"]}

    def para(kind: str, text: str) -> Paragraph:
        text = text.replace("₹", "Rs.").replace("—", "-")
        text = text.encode("cp1252", errors="replace").decode("cp1252")
        return Paragraph(escape(text), styles[kind], bulletText="•" if kind == "li" else None)

    def draw_draft_watermark(c, _doc):
        c.saveState()
        c.setFont("Helvetica-Bold", 8)
        c.drawCentredString(A4[0] / 2, A4[1] - 28, DRAFT.replace("—", "-"))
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
    folder = output_dir or (DATA_DIR / "notices")
    folder.mkdir(parents=True, exist_ok=True)
    safe_cid = re.sub(r"[^A-Za-z0-9._-]+", "_", req["complaint_id"])
    stem = f"DRAFT_{safe_cid}_{datetime.now(IST):%Y%m%dT%H%M%S%f}"
    pdf, docx = folder / f"{stem}.pdf", folder / f"{stem}.docx"
    write_pdf(blocks, image, pdf)
    write_docx(blocks, image, docx)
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
