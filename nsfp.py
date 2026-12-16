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
_GONE = re.compile(r"cancel|batal|reject|tolak|amended|diganti", re.I)          # draft/konsep = belum terbit, bukan batal
_OTHER = re.compile(r"nilai\s*lain|ppnbm|barang\s*mewah|penjualan", re.I)         # kolom yang bukan DPP/PPN biasa
_DPP = re.compile(r"\bdpp\b|dasar\s*pengenaan|harga\s*jual|tax\s*base", re.I)
_PPN = re.compile(r"\bppn\b|pajak\s*pertambahan|\bvat\b", re.I)
MAX_ALL = 20000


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


def _find(cells, rx, skip=None):
    return next((i for i, c in enumerate(cells) if rx.search(c) and not (skip and skip.search(c))), None)


def number(v):
    """Angka dari sel: 1.234.567,89 / 1,234,567.89 / 'Rp 1.000' / 1000.0 -> float; tidak terbaca -> None."""
    if isinstance(v, (int, float)): return float(v)
    t = re.sub(r"[^\d.,\-]", "", _text(v))
    if not re.search(r"\d", t): return None
    neg = t.startswith("-"); t = t.lstrip("-")
    if "," in t and "." in t:
        dec = "," if t.rfind(",") > t.rfind(".") else "."
        t = t.replace("." if dec == "," else ",", "").replace(dec, ".")
    elif "," in t or "." in t:
        sep = "," if "," in t else "."
        parts = t.split(sep)
        if len(parts) > 2 or (len(parts) == 2 and len(parts[1]) == 3): t = "".join(parts)       # pemisah ribuan
        else: t = ".".join(parts)
    try: x = float(t)
    except ValueError: return None
    return -x if neg else x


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
    dpp_col, ppn_col = _find(headers, _DPP, _OTHER), _find(headers, _PPN, _OTHER)
    out = {"headers": headers, "ref_col": ref_col, "num_col": num_col, "dpp_col": dpp_col, "ppn_col": ppn_col, "found": {}, "all": [],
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
        if ref and len(out["all"]) < MAX_ALL:       # seluruh baris, untuk rekonsiliasi: [ref, nomor, status, dpp, ppn, batal?]
            n17 = "" if raw is None or isinstance(raw, (int, float)) else re.sub(r"[\s.\-']", "", _text(raw))
            out["all"].append([ref, n17 if re.fullmatch(r"\d{17}", n17) else "", status, number(cell(row, dpp_col)) if dpp_col is not None else None,
                               number(cell(row, ppn_col)) if ppn_col is not None else None, bool(_GONE.search(status))])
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
