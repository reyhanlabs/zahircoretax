"""Daftar pelanggan (pembeli) dalam bentuk Excel: diunduh, diisi di Excel, lalu diunggah kembali.
Tidak menyentuh Zahir; hanya membuat dan membaca file. Kolom NPWP/NIK disimpan sebagai teks supaya digit tidak terpotong."""
import io
import re

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

MAX_ROWS = 5000
ID_LABEL = {"TIN": "TIN", "National ID": "NIK", "Passport": "Paspor", "Other ID": "Lainnya"}
ID_VALUE = {k.lower(): v for v, k in ID_LABEL.items()} | {v.lower(): v for v in ID_LABEL}
# (kunci, judul kolom, boleh diisi?)
COLS = [("cust", "Kode pelanggan (jangan diubah)", False), ("name", "Nama pembeli", True), ("idtype", "Jenis ID (TIN / NIK / Paspor / Lainnya)", True),
        ("npwp", "NPWP / NIK", True), ("docno", "Nomor dokumen", True), ("tku", "ID TKU", True), ("address", "Alamat", True), ("email", "Email", True),
        ("country", "Negara (3 huruf)", True), ("count", "Jumlah faktur", False), ("todo", "Yang perlu dilengkapi", False)]
TEXT = {"cust", "npwp", "docno", "tku"}


def build(rows):
    wb = Workbook(); ws = wb.active; ws.title = "Pembeli"
    ws.append([c[1] for c in COLS])
    fill_edit, fill_lock = PatternFill("solid", fgColor="E6F1FB"), PatternFill("solid", fgColor="EFEFEF")
    for i, (_, _, edit) in enumerate(COLS, 1):
        c = ws.cell(1, i); c.font = Font(bold=True); c.fill = fill_edit if edit else fill_lock
        c.alignment = Alignment(wrap_text=True, vertical="top")
    for r in rows[:MAX_ROWS]:
        vals = []
        for key, _, _ in COLS:
            v = r.get(key, "")
            if key == "idtype": v = ID_LABEL.get(v, v)
            vals.append("" if v is None else v if key == "count" else str(v))
        ws.append(vals)
    for i, (key, _, _) in enumerate(COLS, 1):
        if key in TEXT:
            for cell in ws.iter_cols(min_col=i, max_col=i, min_row=2, max_row=ws.max_row + 1).__next__():
                cell.number_format = "@"
    widths = [22, 34, 16, 22, 22, 26, 40, 26, 12, 10, 50]
    for i, w in enumerate(widths, 1): ws.column_dimensions[chr(64 + i)].width = w
    ws.freeze_panes = "C2"
    dv = DataValidation(type="list", formula1='"TIN,NIK,Paspor,Lainnya"', allow_blank=True)
    ws.add_data_validation(dv); dv.add(f"C2:C{max(ws.max_row, 2) + 500}")
    out = io.BytesIO(); wb.save(out); out.seek(0)
    return out


def _text(v):
    if v is None: return ""
    if isinstance(v, float) and v.is_integer(): v = int(v)
    return str(v).strip()


def read(data):
    """-> daftar {cust, name, idtype, npwp, ...}. Sel kosong dilewati (artinya tidak diubah)."""
    try: wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as ex: raise ValueError("File Excel tidak bisa dibaca. Pakai file hasil unduhan dari menu ini.") from ex
    rows = list(wb.worksheets[0].iter_rows(values_only=True, max_row=MAX_ROWS + 1)); wb.close()
    if not rows: raise ValueError("File kosong.")
    head = [_text(c).lower() for c in rows[0]]
    at = {key: next((i for i, h in enumerate(head) if h.startswith(title.lower()[:12])), None) for key, title, _ in COLS}
    if at["cust"] is None: raise ValueError("Kolom 'Kode pelanggan' tidak ada. Pakai file hasil unduhan dari menu ini dan jangan menghapus kolom itu.")
    out, warn = [], []
    for n, row in enumerate(rows[1:], 2):
        get = lambda k: _text(row[at[k]]) if at[k] is not None and at[k] < len(row) else ""
        cust = get("cust")
        if not cust: continue
        item = {"cust": cust}
        for key, _, edit in COLS:
            if not edit: continue
            v = get(key)
            if not v: continue
            if key == "idtype":
                v = ID_VALUE.get(v.lower())
                if not v: warn.append(f"Baris {n}: Jenis ID harus TIN, NIK, Paspor, atau Lainnya."); continue
            elif key in ("npwp", "docno", "tku"): v = re.sub(r"[\s.\-']", "", v)
            elif key == "country": v = v.upper()
            item[key] = v
        out.append(item)
    return out, warn
