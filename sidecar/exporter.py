"""Pure-stdlib OOXML (.xlsx) workbook writer for 24-column Expected Output and Monitoring exports."""
import io
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape


def _col_letter(idx: int) -> str:
    """1-based column index -> Excel column letters (1 -> A, 27 -> AA)."""
    out = ""
    n = idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def sanitize_cell_text(txt: str) -> str:
    """Neutralize spreadsheet formula/DDE injection for text cells."""
    if txt and txt[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + txt
    return txt


def _cell_xml(col_idx: int, row_idx: int, val: object) -> str:
    ref = f"{_col_letter(col_idx)}{row_idx}"
    if isinstance(val, bool):
        return f'<c r="{ref}" t="inlineStr"><is><t>{"Yes" if val else "No"}</t></is></c>'
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        return f'<c r="{ref}"><v>{val}</v></c>'
    txt = "" if val is None else str(val)
    # Strip ASCII control characters invalid in XML 1.0
    txt = "".join(ch for ch in txt if ch in ("\t", "\n", "\r") or ord(ch) >= 0x20)
    txt = sanitize_cell_text(txt)
    return f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{escape(txt)}</t></is></c>'


def _sheet_xml(headers: list[str], rows: list[list[object]]) -> bytes:
    row_xmls: list[str] = []
    header_cells = "".join(_cell_xml(ci, 1, h) for ci, h in enumerate(headers, start=1))
    row_xmls.append(f'<row r="1">{header_cells}</row>')
    for ri, row in enumerate(rows, start=2):
        cells = "".join(_cell_xml(ci, ri, v) for ci, v in enumerate(row, start=1))
        row_xmls.append(f'<row r="{ri}">{cells}</row>')
    xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheetData>{"".join(row_xmls)}</sheetData>'
        "</worksheet>"
    )
    return xml.encode("utf-8")


def build_xlsx_bytes(sheet_name: str, headers: list[str], rows: list[list[object]]) -> bytes:
    safe_name = (sheet_name or "KavalanReport")[:31]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f'<sheets><sheet name="{escape(safe_name)}" sheetId="1" r:id="rId1"/></sheets>'
            "</workbook>",
        )
        zf.writestr("xl/worksheets/sheet1.xml", _sheet_xml(headers, rows))
    return buf.getvalue()


def write_xlsx(path: str | Path, sheet_name: str, headers: list[str], rows: list[list[object]]) -> Path:
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(build_xlsx_bytes(sheet_name, headers, rows))
    return out
