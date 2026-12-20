"""Pembaca Faktur Pajak Masukan hasil ekspor Coretax (untuk laporan Pajak Masukan / Lampiran B-2)."""
import base64
import datetime as dt

import masukan
from test_app import DEMO, client  # noqa: F401  (fixture client dipakai pytest)

CSV = ("No;Nomor Faktur Pajak;Tanggal Faktur Pajak;Status Faktur;NPWP Penjual;Nama Penjual;Harga Jual/Penggantian/DPP;DPP Nilai Lain;PPN;PPnBM\r\n"
       "1;01002600000000101;03/11/2026;Faktur Diterima;0112345678901000;PT A;15.000.000;13.750.000;1.650.000;0\r\n"
       "2;01002600000000102;2026-11-05;Dibatalkan;0223456789012000;PT B;8000000;7333333;880000;0\r\n"
       "3;0100260000000;12-11-2026;Faktur Diterima;0334567890123000;PT C;2500000;2291667;275000;0\r\n"
       "4;01002600000000104;bukan tanggal;Faktur Diterima;0445678901234000;PT D;1200000;1100000;132000;0\r\n")


def test_kolom_dikenali_dan_nilai_terbaca():
    r = masukan.parse("m.csv", CSV.encode())
    assert r["cols"] and r["cols"]["nomor"] == 1 and r["cols"]["tanggal"] == 2 and r["cols"]["npwp"] == 4 and r["cols"]["nama"] == 5
    assert r["cols"]["dpp"] == 6 and r["cols"]["ppn"] == 8               # kolom 'DPP Nilai Lain' bukan DPP
    a = r["rows"][0]
    assert a[:4] == ["01002600000000101", "2026-11-03", "0112345678901000", "PT A"] and a[4] == 15000000.0 and a[5] == 1650000.0 and a[9] is True


def test_batal_nomor_rusak_dan_tanggal_rusak_ditandai():
    r = masukan.parse("m.csv", CSV.encode())
    assert r["skipped"] == {"tanpa_nomor": 0, "batal": 1, "nomor_rusak": 1, "tanggal_rusak": 1}
    assert [x[8] for x in r["rows"]] == [False, True, False, False]           # kolom batal
    assert [x[9] for x in r["rows"]] == [True, True, False, True]             # nomor utuh 17 digit
    assert [x[1] for x in r["rows"]] == ["2026-11-03", "2026-11-05", "2026-11-12", ""]


def test_nomor_bertipe_angka_dianggap_rusak():
    """Excel hanya menyimpan 15 digit; nomor bertipe angka tidak boleh dianggap utuh."""
    import io
    from openpyxl import Workbook
    wb = Workbook(); ws = wb.active
    ws.append(["Nomor Faktur Pajak", "Tanggal Faktur", "DPP", "PPN"]); ws.append([1002600000000101, dt.datetime(2026, 11, 3), 100, 11])
    buf = io.BytesIO(); wb.save(buf)
    r = masukan.parse("m.xlsx", buf.getvalue())
    assert r["rows"][0][9] is False and r["rows"][0][1] == "2026-11-03"


def test_kolom_tidak_dikenali_tidak_error():
    r = masukan.parse("m.csv", b"Kolom A;Kolom B\r\n1;2\r\n")
    assert r["cols"] is None and r["rows"] == [] and r["headers"] == ["Kolom A", "Kolom B"]


def test_endpoint_masukan(client):
    ok = client.post("/api/masukan", json={"name": "m.csv", "data": base64.b64encode(CSV.encode()).decode()}, headers=DEMO)
    assert ok.status_code == 200 and len(ok.get_json()["rows"]) == 4
    assert client.post("/api/masukan", json={"name": "m.csv", "data": ""}, headers=DEMO).status_code == 400
    assert client.post("/api/masukan", json={"name": "m.csv", "data": "x"}).status_code == 401
