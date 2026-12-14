"""Draft Section 79(3)(b) notices (.docx + .pdf) from a stored capture and human-verified inputs."""
import hashlib, os, re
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

TEMPLATE_PATH = Path(os.getenv("KAVALAN_TEMPLATE",
                               Path(__file__).resolve().parent.parent / "docs" / "SECTION_79_TEMPLATE.md"))
IST = timezone(timedelta(hours=5, minutes=30))
DRAFT = "DRAFT - NOT VALID UNTIL SIGNED BY AN AUTHORISED OFFICER"

# Used only when docs/SECTION_79_TEMPLATE.md is absent. Have it legally vetted.
DEFAULT_TEMPLATE = """# TAMIL NADU POLICE - CYBER CRIME WING
## Intimation under Section 79(3)(b) of the Information Technology Act, 2000
Complaint ID: {{complaint_id}}
Date of draft: {{notice_date}}

To: The Grievance / Nodal Officer, {{intermediary_name}} ({{intermediary_email}})

Subject: Removal of or disabling access to unlawful information at {{final_url}}

This reasoned intimation is issued under Section 79(3)(b) of the Information Technology Act, 2000 read with Rule 3(1)(d) of the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, as amended.

## Unlawful act and legal basis
Verified classification: {{classification}}
Nature of the unlawful act: {{unlawful_act}}
Provision(s) contravened: {{legal_provision}}
Reviewer remarks: {{reviewer_remarks}}

## Specific identifiers
- URL as reported: {{initial_url}}
- Final URL: {{final_url}}
- Redirect chain: {{redirect_chain}}
- Domain: {{domain}}
- Observed IP address(es): {{ip_addresses}}
- Additional domain/IP intelligence: {{domain_intel}}

## Evidence
- Captured: {{captured_at}}
- Capture outcome: {{outcome}} (HTTP {{http_status}})
- Screenshot SHA-256: {{sha256}}
- Payment methods observed: {{payment_methods}}
- UPI IDs observed: {{upi_ids}}

## Action required
Remove or disable access to the information at the URL(s) above within three (3) hours of receipt of this intimation. Preserve associated records, logs and subscriber information without altering them. Failure to act may result in loss of the protection under Section 79(1) of the Act. Please report the action taken, quoting the Complaint ID.

Verified by: {{reviewer_name}}

Signature and seal: ______________________
Name: {{officer_name}}
Rank: {{officer_rank}}
Designation: {{officer_designation}}
"""


def build_context(rec: dict, req: dict) -> dict:
    pay = rec["payment"]
    join = lambda items: ", ".join(items) or "None observed"
    captured = datetime.fromisoformat(rec["timestamp_utc"]).astimezone(IST)
    values = {
        **req,
        "notice_date": datetime.now(IST).strftime("%d-%m-%Y"),
        "captured_at": captured.strftime("%d-%m-%Y %H:%M:%S IST"),
        "initial_url": rec["initial_url"], "final_url": rec["final_url"],
        "redirect_chain": " -> ".join(rec["redirect_chain"]), "domain": rec["domain"],
        "ip_addresses": join(rec["ip_addresses"]), "outcome": rec["outcome"],
        "http_status": rec["http_status"] or "not received",
        "sha256": rec["screenshot_sha256"] or "No screenshot obtained",
        "payment_methods": join(pay["methods"]), "upi_ids": join(pay["upi_ids"]),
    }
    return {k: " ".join(str(v).split()) if v else "Not provided" for k, v in values.items()}


def render_blocks(ctx: dict) -> list[tuple[str, str]]:
    template = TEMPLATE_PATH.read_text(encoding="utf-8") if TEMPLATE_PATH.is_file() else DEFAULT_TEMPLATE
    unknown = set(re.findall(r"\{\{\s*(\w+)\s*\}\}", template)) - ctx.keys()
    if unknown:
        raise ValueError(f"Template has unknown placeholders: {sorted(unknown)}")
    blocks = []
    for line in template.splitlines():
        line = line.strip()
        if not line:
            continue
        m = re.match(r"(#{1,3}|[-*])\s+(.*)", line)
        kind, body = ("p", line) if not m else ("li" if m[1] in "-*" else f"h{len(m[1])}", m[2])
        body = body.replace("**", "")  # strip template bold markers before inserting values
        # single pass: braces inside a value are never re-expanded
        blocks.append((kind, re.sub(r"\{\{\s*(\w+)\s*\}\}", lambda g: ctx[g[1]], body)))
    return blocks


def evidence_image(rec: dict) -> Path | None:
    if not rec["screenshot_path"]:
        return None
    path = Path(rec["screenshot_path"])
    if hashlib.sha256(path.read_bytes()).hexdigest() != rec["screenshot_sha256"]:
        raise ValueError("Evidence integrity check failed: screenshot no longer matches its SHA-256")
    return path


def fit(path: Path, max_w=6.0, max_h=8.5) -> tuple[float, float]:
    w, h = ImageReader(str(path)).getSize()
    scale = min(max_w / w, max_h / h)
    return w * scale, h * scale  # inches


def write_docx(blocks, image, out: Path):
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Inches(8.27), Inches(11.69)
    sec.left_margin = sec.right_margin = Inches(1)
    doc.styles["Normal"].font.size = Pt(11)
    sec.header.paragraphs[0].text = DRAFT
    for kind, text in blocks:
        if kind.startswith("h"):
            doc.add_heading(text, level=int(kind[1]))
        else:
            doc.add_paragraph(text, style="List Bullet" if kind == "li" else "Normal")
    for p in doc.paragraphs[-5:-1]:  # keep the signature block on one page
        p.paragraph_format.keep_with_next = True
    if image:
        doc.add_page_break()
        doc.add_heading("Annexure: Full-page screenshot", level=2)
        w, h = fit(image)
        doc.add_picture(str(image), width=Inches(w), height=Inches(h))
    doc.save(out)


def write_pdf(blocks, image, out: Path):
    s = getSampleStyleSheet()
    styles = {"h1": s["Title"], "h2": s["Heading2"], "h3": s["Heading3"], "p": s["BodyText"], "li": s["BodyText"]}

    def para(kind, text):
        text = text.replace("₹", "Rs.")
        try:
            text.encode("cp1252")  # built-in PDF fonts cannot render Tamil and similar scripts
        except UnicodeEncodeError:
            raise ValueError("Notice text must be in English/Latin characters for the PDF") from None
        return Paragraph(escape(text), styles[kind], bulletText="•" if kind == "li" else None)

    def header(c, _):
        c.setFont("Helvetica-Bold", 8)
        c.drawCentredString(A4[0] / 2, A4[1] - 30, DRAFT)

    story = [para(k, t) for k, t in blocks]
    story[-5:] = [KeepTogether(story[-5:])]  # signature block stays on one page
    if image:
        w, h = fit(image)
        story += [PageBreak(), para("h2", "Annexure: Full-page screenshot"), Image(str(image), w * inch, h * inch)]
    SimpleDocTemplate(str(out), pagesize=A4, leftMargin=inch, rightMargin=inch).build(
        story, onFirstPage=header, onLaterPages=header)


def generate(rec: dict, req: dict) -> dict:
    image = evidence_image(rec)
    blocks = render_blocks(build_context(rec, req))
    folder = DATA_DIR / "notices"
    folder.mkdir(parents=True, exist_ok=True)
    stem = f"{req['complaint_id'].replace('/', '_')}_{datetime.now(IST):%Y%m%dT%H%M%S%f}"
    pdf, docx = folder / f"{stem}.pdf", folder / f"{stem}.docx"
    write_pdf(blocks, image, pdf)  # first: it validates the character set
    write_docx(blocks, image, docx)
    return {"docx_path": str(docx), "pdf_path": str(pdf), "status": "DRAFT_UNSIGNED"}
