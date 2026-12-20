"""Baca daftar Faktur Pajak Masukan hasil ekspor Coretax (XLSX/CSV) untuk laporan Pajak Masukan (Lampiran B-2).
Nama kolom ekspor Coretax belum dipastikan, jadi dikenali dari polanya. File tidak disimpan di server."""
import datetime as dt
import re

from nsfp import _DPP, _GONE, _NUM, _OTHER, _PPN, _STATUS, _find, _text, number, read_rows

MAX_ROWS = 20000
_PPN_COL = re.compile(r"\bppn\b|pajak\s*pertambahan|\bvat\b", re.I)
_PPNBM = re.compile(r"ppnbm|barang\s*mewah", re.I)
_TGL_FP = re.compile(r"(tanggal|tgl|date).*faktur|faktur.*(tanggal|tgl|date)", re.I)
_TGL = re.compile(r"tanggal|tgl|date", re.I)
_TGL_NOT = re.compile(r"lapor|kredit|masa|retur|batal|rekam|unggah|upload", re.I)
_NPWP_SELLER = re.compile(r"(npwp|nik).*(penjual|supplier|pemasok)|(penjual|supplier|pemasok).*(npwp|nik)", re.I)
_NPWP = re.compile(r"npwp|nik", re.I)
_NAMA_SELLER = re.compile(r"nama.*(penjual|supplier|pemasok)|(penjual|supplier|pemasok).*nama", re.I)
_NAMA = re.compile(r"^\s*nama", re.I)


def date_iso(v):
    """Tanggal dari sel (tanggal Excel atau teks dd/mm/yyyy, dd-mm-yyyy, yyyy-mm-dd) -> 'yyyy-mm-dd'; tidak terbaca -> ''."""
    if isinstance(v, dt.datetime): return v.date().isoformat()
    if isinstance(v, dt.date): return v.isoformat()
    t = _text(v)[:10]
    m = re.fullmatch(r"(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})", t)
    if m: d, mo, y = map(int, m.groups())
    else:
        m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", t)
        if not m: return ""
        y, mo, d = map(int, m.groups())
    try: return dt.date(y, mo, d).isoformat()
    except ValueError: return ""


def parse(name, data):
    """-> {headers, cols, rows: [[nomor, tanggal, npwp, nama, dpp, ppn, ppnbm, status, batal, nomor_ok]], skipped}; cols None = kolom wajib tidak dikenali."""
    rows = read_rows(name, data)
    head_at = next((i for i, r in enumerate(rows[:30]) if _find([_text(c) for c in r], _NUM) is not None
                    and _find([_text(c) for c in r], _PPN_COL, _OTHER) is not None), None)
    if head_at is None:
        first = next((i for i, r in enumerate(rows[:30]) if sum(1 for c in r if _text(c)) >= 2), None)
        return {"headers": [_text(c) for c in rows[first]] if first is not None else [], "cols": None, "rows": [], "skipped": {}}
    h = [_text(c) for c in rows[head_at]]
    pick = lambda *rxs: next((i for i in (_find(h, rx) for rx in rxs) if i is not None), None)
    cols = {"nomor": _find(h, _NUM), "tanggal": next((i for i in (_find(h, _TGL_FP), _find(h, _TGL, _TGL_NOT)) if i is not None), None),
            "npwp": pick(_NPWP_SELLER, _NPWP), "nama": pick(_NAMA_SELLER, _NAMA),
            "dpp": _find(h, _DPP, _OTHER), "ppn": _find(h, _PPN_COL, _OTHER), "ppnbm": _find(h, _PPNBM), "status": _find(h, _STATUS)}
    if cols["dpp"] is None or cols["ppn"] is None: return {"headers": h, "cols": None, "rows": [], "skipped": {}}
    cell = lambda r, k: r[cols[k]] if cols[k] is not None and cols[k] < len(r) else None
    out, skip = [], {"tanpa_nomor": 0, "batal": 0, "nomor_rusak": 0, "tanggal_rusak": 0}
    for r in rows[head_at + 1:]:
        if not any(_text(c) for c in r): continue
        raw = cell(r, "nomor")
        if raw is None or not _text(raw): skip["tanpa_nomor"] += 1; continue
        n17 = "" if isinstance(raw, (int, float)) else re.sub(r"[\s.\-']", "", _text(raw))     # sel angka sudah kehilangan digit di Excel
        ok = bool(re.fullmatch(r"\d{17}", n17))
        status = _text(cell(r, "status")); gone = bool(_GONE.search(status))
        tgl = date_iso(cell(r, "tanggal"))
        if gone: skip["batal"] += 1
        else:
            if not ok: skip["nomor_rusak"] += 1
            if not tgl: skip["tanggal_rusak"] += 1
        out.append([n17 if ok else _text(raw), tgl, _text(cell(r, "npwp")), _text(cell(r, "nama")), number(cell(r, "dpp")) or 0.0,
                    number(cell(r, "ppn")) or 0.0, number(cell(r, "ppnbm")) or 0.0, status, gone, ok])
        if len(out) >= MAX_ROWS: break
    return {"headers": h, "cols": cols, "rows": out, "skipped": skip}
