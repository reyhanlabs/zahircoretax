"""Baca daftar Faktur Keluaran hasil ekspor Coretax (XLSX/CSV) dan ambil nomor seri faktur pajak per Referensi.
Nama kolom ekspor Coretax belum dipastikan, jadi dikenali dari polanya; bila gagal, user memilih kolomnya."""
import csv
import io
import re

from openpyxl import load_workbook

MAX_ROWS = 20000
_REF = re.compile(r"referensi|reference", re.I)
_NUM = re.compile(r"(nomor|no\.?)\s*(seri\s*)?faktur|faktur.*number|tax\s*invoice\s*(serial\s*)?number|nsfp", re.I)
_STATUS = re.compile(r"status", re.I)
_VOID = re.compile(r"cancel|batal|reject|tolak|draft|konsep|amended|diganti", re.I)


def _text(v):
    if v is None: return ""
    if isinstance(v, float) and v.is_integer(): v = int(v)
    return str(v).strip()


def read_rows(name, data):
    if data[:2] == b"PK":
        try: wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        except Exception as ex: raise ValueError("File Excel tidak bisa dibaca.") from ex
        rows = []
        for row in wb.worksheets[0].iter_rows(values_only=True):
            rows.append(list(row))
            if len(rows) > MAX_ROWS: break
        wb.close()
    elif name.lower().endswith((".csv", ".txt")):
        try: text = data.decode("utf-8-sig")
        except UnicodeDecodeError: text = data.decode("latin-1")
        delim = max(";,\t|", key=lambda d: text[:5000].count(d))
        rows = []
        for row in csv.reader(io.StringIO(text), delimiter=delim):
            rows.append(row)
            if len(rows) > MAX_ROWS: break
    else:
        raise ValueError("Pilih file .xlsx atau .csv hasil ekspor Coretax.")
    if len(rows) > MAX_ROWS: raise ValueError(f"File terlalu panjang (lebih dari {MAX_ROWS} baris). Ekspor per masa pajak.")
    return rows


def _find(cells, rx):
    return next((i for i, c in enumerate(cells) if rx.search(c)), None)


def parse(name, data, ref_col=None, num_col=None):
    """-> {"headers": [...], "ref_col", "num_col", "found": {ref: {...}}, "skipped": {...}}; kolom None = belum dikenali."""
    rows = read_rows(name, data)
    head_at, headers = None, []
    for i, row in enumerate(rows[:30]):
        cells = [_text(c) for c in row]
        if _find(cells, _REF) is not None and _find(cells, _NUM) is not None:
            head_at, headers = i, cells
            break
    if head_at is None:                                   # judul tidak dikenali: baris pertama yang punya >= 2 isian
        head_at = next((i for i, r in enumerate(rows[:30]) if sum(1 for c in r if _text(c)) >= 2), None)
        if head_at is None: raise ValueError("File kosong atau tidak punya baris judul.")
        headers = [_text(c) for c in rows[head_at]]
    ref_col = _find(headers, _REF) if ref_col is None else ref_col
    num_col = _find(headers, _NUM) if num_col is None else num_col
    out = {"headers": headers, "ref_col": ref_col, "num_col": num_col, "found": {},
           "skipped": {"tanpa_referensi": 0, "tanpa_nomor": 0, "batal": 0, "nomor_rusak": 0, "ganda": 0}}
    if ref_col is None or num_col is None: return out
    if not (0 <= ref_col < len(headers) and 0 <= num_col < len(headers)) or ref_col == num_col:
        raise ValueError("Pilihan kolom tidak valid.")
    status_col = _find(headers, _STATUS)
    cell = lambda row, i: row[i] if i is not None and i < len(row) else None
    best, clash, skip = {}, set(), out["skipped"]
    for row in rows[head_at + 1:]:
        if not any(_text(c) for c in row): continue
        ref = _text(cell(row, ref_col)).lower()
        raw = cell(row, num_col)
        status = _text(cell(row, status_col))
        if not ref: skip["tanpa_referensi"] += 1; continue
        if _VOID.search(status): skip["batal"] += 1; continue
        if raw is None or not _text(raw): skip["tanpa_nomor"] += 1; continue
        # sel bertipe angka sudah kehilangan digit (Excel hanya menyimpan 15 digit)
        num = "" if isinstance(raw, (int, float)) else re.sub(r"[\s.\-']", "", _text(raw))
        if not re.fullmatch(r"\d{17}", num): skip["nomor_rusak"] += 1; continue
        old = best.get(ref)
        if old and old["nsfp"] != num:
            # digit 3-4 = kode pengganti: yang lebih tinggi menggantikan yang lama
            if num[2:4] == old["nsfp"][2:4]: clash.add(ref)
            if num[2:4] < old["nsfp"][2:4]: continue
        best[ref] = {"nsfp": num, "status": status}
    for ref in clash: best.pop(ref, None)
    skip["ganda"] = len(clash)
    out["found"] = best
    return out
