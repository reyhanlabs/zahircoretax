"""Simulasi impor XML faktur pajak keluaran: memeriksa file seperti tahap validasi Coretax.

Aturannya disusun dari format file converter DJP dan ketentuan umum, BUKAN dari sistem DJP. Data yang hanya
diketahui DJP (NPWP/NIK terdaftar, status PKP, NITKU, sertifikat elektronik) tidak bisa diperiksa di sini.
"""
import datetime as dt
import re
import xml.etree.ElementTree as ET
from decimal import Decimal

import core

HEADER = ["TaxInvoiceDate", "TaxInvoiceOpt", "TrxCode", "AddInfo", "CustomDoc", "CustomDocMonthYear", "RefDesc",
          "FacilityStamp", "SellerIDTKU", "BuyerTin", "BuyerDocument", "BuyerCountry", "BuyerDocumentNumber",
          "BuyerName", "BuyerAdress", "BuyerEmail", "BuyerIDTKU", "ListOfGoodService"]
ITEM = ["Opt", "Code", "Name", "Unit", "Price", "Qty", "TotalDiscount", "TaxBase", "OtherTaxBase", "VATRate",
        "VAT", "STLGRate", "STLG"]
UNITS = {f"UM.{n:04d}" for n in range(1, 40)}             # tabel referensi template: UM.0001 - UM.0039
VAT_STRICT = ("01", "04", "09")               # PPN harus sama dengan tarif x DPP nilai lain
DOC_TYPES = ("TIN", "National ID", "Passport", "Other ID")
MAX_INVOICES = 1000
TOLERANCE = Decimal("1")                       # selisih pembulatan yang masih diterima (rupiah)


def _number(text):
    return Decimal(text) if re.fullmatch(r"-?\d{1,18}(\.\d{1,8})?", text or "") else None


def _text(el, tag):
    child = el.find(tag)
    return (child.text or "").strip() if child is not None else ""


def _structure(el, expected, where):
    got = [c.tag for c in el]
    if got == expected: return []
    out = [f"{where}: elemen {t} tidak ada" for t in expected if t not in got]
    out += [f"{where}: elemen {t} tidak dikenal" for t in dict.fromkeys(got) if t not in expected]
    out += [f"{where}: elemen {t} tertulis lebih dari sekali" for t in expected if got.count(t) > 1]
    return out or [f"{where}: urutan elemen tidak sesuai skema"]


def _item(x, n, trx):
    errors, warnings = [], []
    where = f"Baris barang {n}"
    errors += _structure(x, ITEM, where)
    v = {t: _text(x, t) for t in ITEM}
    if v["Opt"] not in ("A", "B"): errors.append(f"{where}: Opt harus A (barang) atau B (jasa)")
    if not re.fullmatch(r"\d{6}", v["Code"]): errors.append(f"{where}: kode barang/jasa harus 6 digit")
    if not v["Name"]: errors.append(f"{where}: nama barang/jasa kosong")
    if v["Unit"] not in UNITS: errors.append(f"{where}: kode satuan \"{v['Unit']}\" tidak dikenal")
    nums = {}
    for t in ITEM[4:]:
        nums[t] = _number(v[t])
        if nums[t] is None: errors.append(f"{where}: {t} harus angka dengan titik sebagai desimal")
        elif nums[t] < 0: errors.append(f"{where}: {t} tidak boleh negatif")
        elif nums[t] != nums[t].quantize(Decimal("0.01")): errors.append(f"{where}: {t} {nums[t]} lebih dari 2 angka desimal")
    if any(nums[t] is None for t in nums): return errors, warnings, nums
    if nums["Qty"] <= 0: errors.append(f"{where}: jumlah barang harus lebih dari 0")
    if nums["TotalDiscount"] > nums["Price"] * nums["Qty"] + TOLERANCE: errors.append(f"{where}: diskon melebihi harga x jumlah")
    base = nums["Price"] * nums["Qty"] - nums["TotalDiscount"]
    if abs(base - nums["TaxBase"]) > TOLERANCE:
        warnings.append(f"{where}: DPP {nums['TaxBase']} tidak sama dengan harga x jumlah - diskon ({base:.2f})")
    other = nums["TaxBase"] * 11 / 12 if trx == "04" else nums["TaxBase"]
    if abs(other - nums["OtherTaxBase"]) > TOLERANCE:
        warnings.append(f"{where}: DPP nilai lain {nums['OtherTaxBase']}, umumnya {other:.2f}")
    if nums["VATRate"] not in (11, 12): errors.append(f"{where}: tarif PPN harus 11 atau 12")
    vat = nums["OtherTaxBase"] * nums["VATRate"] / 100
    if abs(vat - nums["VAT"]) > TOLERANCE:
        (errors if trx in VAT_STRICT else warnings).append(f"{where}: PPN {nums['VAT']} tidak sama dengan tarif x DPP nilai lain ({vat:.2f})")
    if abs(nums["OtherTaxBase"] * nums["STLGRate"] / 100 - nums["STLG"]) > TOLERANCE:
        warnings.append(f"{where}: PPnBM tidak sesuai dengan tarif PPnBM")
    return errors, warnings, nums


def _invoice(t, seller, today):
    errors, warnings = [], []
    errors += _structure(t, HEADER, "Faktur")
    v = {tag: _text(t, tag) for tag in HEADER[:-1]}
    try:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v["TaxInvoiceDate"]): raise ValueError
        date = dt.date.fromisoformat(v["TaxInvoiceDate"])
        if date > today: warnings.append("Tanggal faktur melewati hari ini")
        deadline = dt.date(date.year + (date.month == 12), date.month % 12 + 1, 20)
        if today > deadline:
            warnings.append(f"Sudah lewat tanggal 20 bulan berikutnya ({deadline:%d/%m/%Y}), batas upload faktur")
    except ValueError:
        errors.append("Tanggal faktur harus berformat YYYY-MM-DD")
    if v["TaxInvoiceOpt"] != "Normal": errors.append("Jenis faktur di file impor harus Normal")
    if v["CustomDocMonthYear"] and not re.fullmatch(r"(0[1-9]|1[0-2])\d{4}", v["CustomDocMonthYear"]):
        errors.append("Periode dokumen pendukung harus MMYYYY")
    trx = v["TrxCode"]
    if not re.fullmatch(r"0[1-9]|10", trx): errors.append("Kode transaksi tidak dikenal")
    if trx in core.KODE_FASILITAS:
        if v["AddInfo"] not in {c for c, _ in core.KET_TAMBAHAN.get(trx, [])}:
            errors.append(f"Kode {trx} wajib keterangan tambahan yang sesuai")
        if v["FacilityStamp"] not in {c for c, _ in core.CAP_FASILITAS.get(trx, [])}:
            errors.append(f"Kode {trx} wajib cap fasilitas yang sesuai")
    elif v["AddInfo"] or v["FacilityStamp"]:
        errors.append("Keterangan tambahan dan cap fasilitas hanya untuk kode 07/08")
    if not re.fullmatch(r"\d{22}", v["SellerIDTKU"]): errors.append("ID TKU penjual harus 22 digit")
    elif len(seller) == 16 and not v["SellerIDTKU"].startswith(seller):
        errors.append("ID TKU penjual tidak diawali NPWP penjual")
    doc, tin, tku = v["BuyerDocument"], v["BuyerTin"], v["BuyerIDTKU"]
    if doc not in DOC_TYPES: errors.append("Jenis identitas pembeli tidak dikenal")
    elif doc == "TIN":
        if not re.fullmatch(r"\d{16}", tin) or set(tin) == {"0"}: errors.append("NPWP pembeli harus 16 digit")
        if not re.fullmatch(r"\d{22}", tku): errors.append("ID TKU pembeli harus 22 digit")
        elif not tku.startswith(tin): errors.append("ID TKU pembeli tidak diawali NPWP pembeli")
    else:
        if tin != "0" * 16: errors.append("Untuk identitas selain TIN, BuyerTin harus 16 angka nol")
        if not v["BuyerDocumentNumber"]: errors.append("Nomor dokumen pembeli kosong")
        elif doc == "National ID" and not re.fullmatch(r"\d{16}", v["BuyerDocumentNumber"]):
            errors.append("NIK pembeli harus 16 digit")
        if tku != "000000": errors.append("Untuk identitas selain TIN, ID TKU pembeli harus 000000")
    if not re.fullmatch(r"[A-Z]{3}", v["BuyerCountry"]): errors.append("Kode negara pembeli harus 3 huruf, mis. IDN")
    if doc == "TIN" and v["BuyerCountry"] not in ("", "IDN"):
        warnings.append(f"Pembeli ber-NPWP dengan negara {v['BuyerCountry']} (Indonesia = IDN; IND = India)")
    # untuk pembeli ber-NPWP, Coretax mengisi nama dan alamat dari data NPWP
    if not v["BuyerName"]: (warnings if doc in ("TIN", "Passport") else errors).append("Nama pembeli kosong")
    if not v["BuyerAdress"]: (warnings if doc == "TIN" else errors).append("Alamat pembeli kosong")
    if v["BuyerEmail"] and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", v["BuyerEmail"]):
        warnings.append("Format email pembeli tidak wajar")

    lines = t.findall("ListOfGoodService/GoodService")
    goods = t.find("ListOfGoodService")
    if not lines: errors.append("Faktur tanpa baris barang/jasa")
    if goods is not None and len(goods) != len(lines): errors.append("ListOfGoodService berisi elemen tidak dikenal")
    items, total = [], {"dpp": Decimal(0), "other": Decimal(0), "ppn": Decimal(0)}
    for n, x in enumerate(lines, 1):
        e, w, nums = _item(x, n, trx)
        errors += e; warnings += w
        for key, tag in (("dpp", "TaxBase"), ("other", "OtherTaxBase"), ("ppn", "VAT")):
            total[key] += nums.get(tag) or 0
        items.append({tag: _text(x, tag) for tag in ITEM})
    return {"date": v["TaxInvoiceDate"], "trx": trx, "ref": v["RefDesc"], "name": v["BuyerName"],
            "address": v["BuyerAdress"], "doc": doc, "number": tin if doc == "TIN" else v["BuyerDocumentNumber"],
            **{k: float(x) for k, x in total.items()}, "items": items, "errors": errors, "warnings": warnings}


def check(text, npwp="", today=None):
    """-> {ok, errors (tingkat file), invoices}. File ditolak bila ada satu saja kesalahan."""
    today = today or dt.date.today()
    fail = lambda msg: {"ok": False, "errors": [msg], "invoices": []}
    text = text.lstrip("﻿")
    if not text.strip(): return fail("File kosong.")
    if re.search(r"<!(DOCTYPE|ENTITY)", text, re.I): return fail("File XML tidak boleh berisi DOCTYPE atau ENTITY.")
    try: root = ET.fromstring(text.encode("utf-8"))
    except (ET.ParseError, ValueError, LookupError) as ex: return fail(f"XML tidak bisa dibaca: {ex}")
    if root.tag != "TaxInvoiceBulk": return fail("Bukan file faktur pajak keluaran (elemen utama harus TaxInvoiceBulk).")
    errors = _structure(root, ["TIN", "ListOfTaxInvoice"], "File")
    seller = _text(root, "TIN")
    if not re.fullmatch(r"\d{16}", seller): errors.append("TIN (NPWP penjual) harus 16 digit")
    elif npwp and npwp != seller: errors.append("NPWP penjual di file berbeda dengan NPWP di Default & Mapping")
    lst = root.find("ListOfTaxInvoice")
    nodes = root.findall("ListOfTaxInvoice/TaxInvoice")
    if not nodes: errors.append("Tidak ada faktur di dalam file")
    if lst is not None and len(lst) != len(nodes): errors.append("ListOfTaxInvoice berisi elemen tidak dikenal")
    if len(nodes) > MAX_INVOICES: errors.append(f"Lebih dari {MAX_INVOICES} faktur dalam satu file: pecah menjadi beberapa file")
    invoices = [_invoice(t, seller, today) for t in nodes[:MAX_INVOICES]]
    seen = set()
    for inv in invoices:
        if inv["ref"] and inv["ref"] in seen: inv["warnings"].append("Referensi ini dipakai lebih dari satu faktur di file")
        seen.add(inv["ref"])
    return {"ok": not errors and not any(i["errors"] for i in invoices), "errors": errors, "invoices": invoices}
