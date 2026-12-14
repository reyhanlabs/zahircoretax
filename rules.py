"""Aturan setelah data ditarik: koreksi user, hitung ulang DPP/PPN, dan validasi per faktur.
Modul murni (tanpa web/Zahir) supaya bisa dipakai ulang oleh aplikasi lain."""
import re
from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP

DISCOUNT_MODES = ("persen", "baris", "satuan")   # "" = belum dipilih
INVOICE_FIELDS = {"trx": "Kode Transaksi", "ket": "Keterangan Tambahan", "cap": "Cap Fasilitas",
                  "npwp": "NPWP/NIK Pembeli", "idtype": "Jenis ID Pembeli", "docno": "Nomor Dokumen",
                  "tku": "ID TKU Pembeli", "name": "Nama Pembeli", "address": "Alamat Pembeli", "email": "Email Pembeli"}
ITEM_FIELDS = {"opt": "Barang/Jasa", "code": "Kode Barang Jasa", "unit": "Nama Satuan Ukur"}


# Nama satuan yang lazim di Zahir -> kode Coretax. Mapping dari user selalu didahulukan.
AUTO_UNITS = {code: names.split() for code, names in {
    "UM.0001": "ton", "UM.0003": "kg kilogram kilo", "UM.0004": "gr gram", "UM.0007": "liter ltr l",
    "UM.0013": "meter mtr m", "UM.0015": "cm", "UM.0017": "lusin dzn", "UM.0018": "unit", "UM.0019": "set",
    "UM.0020": "lembar lbr", "UM.0021": "pcs pc piece buah bh", "UM.0022": "box boks", "UM.0023": "tahun",
    "UM.0024": "bulan bln", "UM.0026": "hari", "UM.0027": "jam", "UM.0030": "kegiatan", "UM.0036": "drum", "UM.0037": "karton ctn",
}.items()}
AUTO_UNITS = {name: code for code, names in AUTO_UNITS.items() for name in names}


def unit_code(name, mapping):
    key = item_key(name)
    return mapping.get(key) or AUTO_UNITS.get(key.rstrip("."))


def D(x):
    try: return Decimal(str(x if x not in (None, "") else 0))
    except ArithmeticError: return Decimal(0)


def money(x):
    return float(x.quantize(Decimal("0.01"), ROUND_HALF_UP))


def digits(x):
    return re.sub(r"\D", "", str(x or ""))


def discount_amount(qty, price, raw, mode):
    if mode == "persen": return qty * price * raw / 100
    if mode == "baris":  return raw
    if mode == "satuan": return raw * qty
    return Decimal(0)


def item_key(name):
    return str(name or "").strip().lower()


def tidy_buyer(r):
    """Buang titik/strip dari nomor; dokumen selain NPWP/NIK memakai 16 angka nol."""
    kind, number = r.get("Jenis ID Pembeli"), digits(r.get("NPWP/NIK Pembeli"))
    if kind in ("TIN", "National ID"):
        if len(number) in (15, 16): r["NPWP/NIK Pembeli"] = number.zfill(16)
    elif kind and not number:
        r["NPWP/NIK Pembeli"] = "0" * 16
    tku = digits(r.get("ID TKU Pembeli"))
    number = digits(r.get("NPWP/NIK Pembeli"))
    if len(tku) == 22: r["ID TKU Pembeli"] = tku
    elif not tku and len(number) == 16: r["ID TKU Pembeli"] = number + "000000"


def coretax_buyer(r):
    """Bentuk identitas pembeli di file impor: bila bukan TIN, kolom NPWP berisi nol dan nomornya pindah ke nomor dokumen."""
    r = dict(r)
    kind = r.get("Jenis ID Pembeli")
    if kind == "TIN": return r
    if kind == "National ID": r["Nomor Dokumen"] = digits(r.get("NPWP/NIK Pembeli")) or r.get("Nomor Dokumen")
    r["NPWP/NIK Pembeli"], r["ID TKU Pembeli"] = "0" * 16, "000000"
    return r


def apply(fak, det, settings=None, invoice_edits=None, item_edits=None, customer_edits=None):
    """Kembalikan (faktur, detail) baru; setiap faktur diberi 'id', 'issues' dan total."""
    s = settings or {}
    invoice_edits, item_edits = invoice_edits or {}, item_edits or {}
    mode = s.get("discount_mode") or ""
    rate = D(s.get("vat_rate") or 12)
    other_codes = set(s.get("dpp_lain_codes") if s.get("dpp_lain_codes") is not None else ["04"])
    seller = digits(s.get("npwp"))
    units = {item_key(k): v for k, v in (s.get("unit_map") or {}).items() if v}

    fak = [dict(r) for r in fak]
    lines = defaultdict(list)
    for d in det: lines[d["Baris"]].append(dict(d))

    out_det = []
    for r in fak:
        r["id"] = str(r.get("_id") or r.get("Referensi"))
        r["cust"] = str(r.get("_cust") or item_key(r.get("Nama Pembeli")))
        # identitas pembeli berlaku per pelanggan (semua fakturnya), kode transaksi dll. per faktur
        e = {**((customer_edits or {}).get(r["cust"]) or {}), **(invoice_edits.get(r["id"]) or {})}
        for k, col in INVOICE_FIELDS.items():
            if k in e: r[col] = str(e[k]).strip()
        tidy_buyer(r)
        if r["Kode Transaksi"] not in ("07", "08"):
            r["Keterangan Tambahan"] = r["Cap Fasilitas"] = ""
        r["ID TKU Penjual"] = digits(s.get("tku")) or (seller + "000000" if seller else "")

        raw_discount = False
        for d in lines[r["BARIS"]]:
            code = unit_code(d.get("Satuan Zahir"), units)
            if code: d["Nama Satuan Ukur"] = code
            for k, col in ITEM_FIELDS.items():
                v = (item_edits.get(item_key(d.get("Nama Barang Jasa"))) or {}).get(k)
                if v: d[col] = str(v).strip()
            qty, price, raw = D(d.get("Jumlah Barang Jasa")), D(d.get("Harga Satuan")), D(d.get("_diskon_asli", d.get("Total Diskon")))
            d["_diskon_asli"] = float(raw)
            raw_discount = raw_discount or raw != 0
            disc = discount_amount(qty, price, raw, mode)
            base = D(money(qty * price - disc))
            other = D(money(base * 11 / 12)) if r["Kode Transaksi"] in other_codes else base
            d["Total Diskon"], d["DPP"], d["DPP Nilai Lain"] = money(disc), money(base), money(other)
            d["Tarif PPN"], d["PPN"] = float(rate), money(other * rate / 100)
            out_det.append(d)

        g = lines[r["BARIS"]]
        for k, col in (("dpp", "DPP"), ("other", "DPP Nilai Lain"), ("ppn", "PPN")):
            r[k] = money(sum((D(d[col]) for d in g), Decimal(0)))
        r["issues"] = issues(r, g, seller, raw_discount and mode not in DISCOUNT_MODES)
    return fak, out_det


def issues(r, lines, seller, discount_unset):
    w = []
    if len(seller) != 16:
        w.append("NPWP penjual " + (f"baru {len(seller)} digit, harus 16" if seller else "belum diisi") + " (perbaiki di Default & Mapping, lalu klik Simpan)")
    if len(r.get("ID TKU Penjual") or "") != 22: w.append("ID TKU penjual belum 22 digit")
    if not str(r.get("Nama Pembeli") or "").strip(): w.append("Nama pembeli kosong")
    if not str(r.get("Alamat Pembeli") or "").strip(): w.append("Alamat pembeli kosong")
    kind, number = r.get("Jenis ID Pembeli"), digits(r.get("NPWP/NIK Pembeli"))
    if kind in ("TIN", "National ID"):
        if len(number) != 16 or set(number) == {"0"}: w.append("NPWP/NIK pembeli belum 16 digit")
    elif not str(r.get("Nomor Dokumen") or "").strip():
        w.append("NPWP/NIK kosong: isi NPWP, atau nomor dokumen identitas lain")
    if len(digits(r.get("ID TKU Pembeli"))) != 22: w.append("ID TKU pembeli belum 22 digit")
    if not re.fullmatch(r"0[1-9]|10", r.get("Kode Transaksi") or ""): w.append("Kode transaksi tidak dikenal")
    if r.get("Kode Transaksi") in ("07", "08") and not (r.get("Keterangan Tambahan") and r.get("Cap Fasilitas")):
        w.append("Kode 07/08 wajib keterangan tambahan dan cap fasilitas")
    if not lines: w.append("Faktur tanpa baris barang/jasa")
    if any(not str(d.get("Nama Barang Jasa") or "").strip() for d in lines): w.append("Ada baris tanpa nama barang/jasa")
    if any(not d.get("Kode Barang Jasa") for d in lines): w.append("Ada baris tanpa kode barang/jasa")
    if any(not re.fullmatch(r"UM\.\d{4}", d.get("Nama Satuan Ukur") or "") for d in lines): w.append("Kode satuan tidak valid")
    if any(D(d["DPP"]) < 0 for d in lines): w.append("DPP negatif: periksa cara hitung diskon")
    if discount_unset: w.append("Ada diskon: pilih cara hitung diskon di Default & Mapping")
    return w
