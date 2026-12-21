"""Jalankan: python -m pytest -q  (tidak perlu akun Zahir; server Zahir ditiru)."""
import json
import os
import sys
from xml.etree import ElementTree as ET

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app as web
import core
import rules

SETTINGS = {"npwp": "0099887766554000", "discount_mode": "persen"}
DEMO = {"Authorization": "Bearer demo"}


@pytest.fixture
def client():
    return web.app.test_client()


def body(**kw):
    return {"slug": "contoh.demo", "d1": "2026-11-01", "d2": "2026-11-30", "settings": SETTINGS, **kw}


def preview(client, **kw):
    r = client.post("/api/preview", json=body(**kw), headers=DEMO)
    assert r.status_code == 200, r.get_json()
    return r.get_json()


def test_hitung_dpp_nilai_lain_dan_diskon(client):
    f = {x["Referensi"]: x for x in preview(client)["faktur"]}
    assert (f["INV-001"]["dpp"], f["INV-001"]["other"], f["INV-001"]["ppn"]) == (12000000, 11000000, 1320000)
    assert f["INV-004"]["dpp"] == 1080000 and f["INV-004"]["ppn"] == 118800          # diskon 10 persen


@pytest.mark.parametrize("mode,dpp", [("baris", 1199990), ("satuan", 1199990), ("persen", 1080000)])
def test_cara_diskon(client, mode, dpp):
    f = preview(client, settings={**SETTINGS, "discount_mode": mode})["faktur"][3]
    assert f["dpp"] == dpp


def test_diskon_belum_dipilih_menahan_export(client):
    f = preview(client, settings={"npwp": SETTINGS["npwp"]})["faktur"]
    assert any("diskon" in i for i in f[3]["issues"]) and not f[0]["issues"]


def test_kode_01_tanpa_dpp_nilai_lain(client):
    f = preview(client, invoice_edits={"demo-2026-11-1": {"trx": "01"}})["faktur"][0]
    assert f["other"] == f["dpp"] and f["ppn"] == 1440000


def test_npwp_kosong_lalu_dilengkapi(client):
    kosong = preview(client)["faktur"][2]            # tanpa NPWP: NPWP/TKU nol otomatis, nomor dokumen tetap wajib
    assert kosong["NPWP/NIK Pembeli"] == "0" * 16 and kosong["ID TKU Pembeli"] == "0" * 22
    assert any("Nomor dokumen" in i for i in kosong["issues"])
    fixed = preview(client, invoice_edits={"demo-2026-11-3": {"npwp": "0011223344556000", "idtype": "TIN", "tku": "0011223344556000000000"}})
    assert fixed["faktur"][2]["issues"] == []


def test_export_xml_hanya_yang_dipilih_dan_lengkap(client):
    r = client.post("/api/export/xml", json=body(ids=["demo-2026-11-1", "demo-2026-11-4"],
                    item_edits={"kertas a4": {"unit": "UM.0018"}}), headers=DEMO)
    assert r.status_code == 200
    root = ET.fromstring(r.data)
    inv = root.findall("./ListOfTaxInvoice/TaxInvoice")
    assert [i.findtext("RefDesc") for i in inv] == ["INV-001", "INV-004"]
    assert root.findtext("TIN") == SETTINGS["npwp"]
    assert inv[0].findtext("TaxInvoiceDate") == "2026-11-11"
    g = inv[0].find("./ListOfGoodService/GoodService")
    assert (g.findtext("Unit"), g.findtext("OtherTaxBase"), g.findtext("VAT")) == ("UM.0018", "11000000", "1320000")
    assert inv[1].findtext(".//TotalDiscount") == "120000"
    bad = client.post("/api/export/xml", json=body(ids=["demo-2026-11-3"], invoice_edits={"demo-2026-11-3": {"name": ""}}), headers=DEMO)
    assert bad.status_code == 400 and "INV-003" in bad.get_json()["error"]
    assert client.post("/api/export/xml", json=body(ids=[]), headers=DEMO).status_code == 400


def test_export_excel(client):
    r = client.post("/api/export/xlsx", json=body(ids=["demo-2026-11-1"]), headers=DEMO)
    assert r.status_code == 200 and r.data[:2] == b"PK"


def test_token_demo_tidak_berlaku_untuk_data_asli(client):
    r = client.post("/api/preview", json={**body(), "slug": "asli.zahironline.com", "server": "evil.example.com"}, headers=DEMO)
    assert r.status_code == 400


class Fake:
    def __init__(self, data, status=200):
        self.status_code, self.text, self.encoding = status, json.dumps(data), "utf-8"
        self._data = data

    def json(self):
        return self._data


def test_alur_zahir_tiruan(client, monkeypatch):
    """login -> daftar perusahaan -> preview, dengan respons Zahir ditiru."""
    monkeypatch.setattr(core, "CLIENT_B64", "dGVzOnRlcw==")
    core._COL_CACHE.clear()

    def get(url, **kw):
        if url.endswith("/api/v2/me"):
            return Fake({"access_token": "tok", "email": "u@x.id"})
        return Fake([{"company": {"name": "PT Uji", "membership": {"status": "active"}}, "slug": "uji.zahironline.com"}])

    def post(url, **kw):
        q = kw["files"]["query"][1]
        if "itemsale i" in q:
            return Fake([{"Baris": 1, "Barang/Jasa": "A", "Kode Barang Jasa": "", "Nama Barang Jasa": "Kursi", "Nama Satuan Ukur": "UM.0033",
                          "Harga Satuan": "100000", "Jumlah Barang Jasa": "3", "Total Diskon": "0", "DPP": "300000", "DPP Nilai Lain": "275000",
                          "Tarif PPN": "12", "PPN": "33000", "Tarif PPnBM": "0", "PPnBM": "0"}])
        if "FROM header h" in q:
            return Fake([{"BARIS": 1, "_id": "abc", "Tanggal Faktur": "11/05/2026", "Jenis Faktur": "Normal", "Kode Transaksi": None,
                          "Keterangan Tambahan": "", "Dokumen Pendukung": "", "Period Dok Pendukung": "", "Referensi": "SJ1", "Cap Fasilitas": "",
                          "ID TKU Penjual": "", "NPWP/NIK Pembeli": "001234567890100", "Jenis ID Pembeli": "TIN", "Negara Pembeli": "ID",
                          "Nomor Dokumen": "", "Nama Pembeli": "PT Beli", "Alamat Pembeli": "Jakarta", "Email Pembeli": "", "ID TKU Pembeli": ""}])
        return Fake([{"ok": 0, "ok2": 0}])

    monkeypatch.setattr(web.requests, "get", get)
    monkeypatch.setattr(core.requests, "get", get)
    monkeypatch.setattr(core.requests, "post", post)

    r = client.post("/api/login", json={"server": "go.zahironline.com", "email": "u@x.id", "password": "x"}).get_json()
    assert r["companies"][0]["slug"] == "uji.zahironline.com"
    p = client.post("/api/preview", headers={"Authorization": "Bearer tok"}, json={
        "server": r["server"], "slug": "uji.zahironline.com", "d1": "2026-11-01", "d2": "2026-11-30", "settings": SETTINGS})
    f = p.get_json()["faktur"][0]
    assert f["id"] == "abc" and f["ppn"] == 33000 and f["issues"] == []


def test_server_di_luar_daftar_ditolak(client):
    r = client.post("/api/login", json={"server": "127.0.0.1", "email": "a", "password": "b"})
    assert r.status_code == 400


def test_diskon_tanpa_mode_tidak_dipotong():
    assert rules.discount_amount(rules.D(2), rules.D(100), rules.D(10), "") == 0


def test_login_kirim_slug_dan_coba_semua_client(client, monkeypatch):
    monkeypatch.setattr(core, "CLIENT_B64", "Yjpi")
    monkeypatch.setattr(web, "GO_CLIENT_B64", "YTph")
    seen = []

    def get(url, **kw):
        if url.endswith("/api/v2/me"):
            seen.append((kw["headers"]["client"], kw["headers"].get("slug")))
            if kw["headers"]["client"] == "YTph": return Fake({"message": "client tidak dikenal"}, 500)
            return Fake({"access_token": "tok"})
        return Fake([])

    monkeypatch.setattr(web.requests, "get", get)
    monkeypatch.setattr(core.requests, "get", get)
    body = {"server": "demo.zahirerp.com", "slug": "uji.zahironline.com", "email": "u@x.id", "password": "x"}
    r = client.post("/api/login", json=body).get_json()
    assert seen == [("YTph", "uji.zahironline.com"), ("Yjpi", "uji.zahironline.com")]
    assert r["companies"][0]["slug"] == "uji.zahironline.com"
    monkeypatch.setattr(core.requests, "get", lambda url, **kw: Fake({"message": "Akun terkunci"}, 401))
    bad = client.post("/api/login", json=body)
    assert bad.status_code == 401 and "HTTP 401, Akun terkunci" in bad.get_json()["error"]


@pytest.mark.parametrize("accepted", ["data", "json", "files"])
def test_zsql_pindah_bentuk_kiriman_bila_415(monkeypatch, accepted):
    tried = []

    def post(url, **kw):
        kind = next(k for k in ("files", "data", "json") if k in kw)
        tried.append(kind)
        if kind != accepted: return Fake({"code": 415, "message": "multipart/form-data dinonaktifkan"}, 415)
        return Fake([{"ok": 1}])

    monkeypatch.setattr(core.requests, "post", post)
    assert core.run("SELECT 1 AS ok", {"token": "t", "slug": "s", "url": "https://x/api/v2/zsql"}) == [{"ok": 1}]
    assert tried[-1] == accepted


def test_mapping_satuan(client):
    lines = {d["Nama Barang Jasa"]: d["Nama Satuan Ukur"] for d in preview(client)["detail"]}
    assert {"Kertas A4": "UM.0033", "Toner printer": "UM.0021", "Map arsip": "UM.0021",
            "Jasa pemasangan": "UM.0030", "Kursi kantor": "UM.0018"}.items() <= lines.items()
    p = preview(client, settings={**SETTINGS, "unit_map": {"rim": "UM.0019", "pcs": "UM.0018"}},
                item_edits={"map arsip": {"unit": "UM.0020"}})
    lines = {d["Nama Barang Jasa"]: d["Nama Satuan Ukur"] for d in p["detail"]}
    assert (lines["Kertas A4"], lines["Toner printer"], lines["Map arsip"]) == ("UM.0019", "UM.0018", "UM.0020")


@pytest.mark.parametrize("has_unit_table", [True, False])
def test_query_satuan_punya_cadangan(monkeypatch, has_unit_table):
    seen = []

    def run(q, f):
        seen.append(q)
        if "LEFT JOIN unit u" in q and not has_unit_table: raise RuntimeError('relation "unit" does not exist')
        return [{"Baris": 1, "Satuan Zahir": "pcs" if has_unit_table else ""}]

    monkeypatch.setattr(core, "run", run)
    det = core.fetch_detail(lambda q: q, {}, set())
    assert det[0]["Satuan Zahir"] == ("pcs" if has_unit_table else "") and "{UNIT" not in "".join(seen)


def test_bentuk_kiriman_diingat(monkeypatch):
    core._BODY_KIND.clear()
    tried = []

    def post(url, **kw):
        kind = next(k for k in ("files", "data", "json") if k in kw)
        tried.append(kind)
        return Fake([{"ok": 1}]) if kind == "data" else Fake({}, 415)

    monkeypatch.setattr(core.requests, "post", post)
    f = {"token": "t", "slug": "s", "url": "https://y/api/v2/zsql"}
    core.run("SELECT 1", f)
    core.run("SELECT 1", f)
    assert tried == ["files", "data", "data"]


def test_data_mentah_disimpan_sebentar(client, monkeypatch):
    web.RAW.clear()
    calls = []

    def fetch(f):
        calls.append(f["d1"])
        return [], []

    monkeypatch.setattr(core, "fetch", fetch)
    body = {"server": "demo.zahirerp.com", "slug": "uji.zahironline.com", "d1": "2026-11-01", "d2": "2026-11-30", "settings": SETTINGS}
    send = lambda token="a", **kw: client.post("/api/preview", json={**body, **kw}, headers={"Authorization": "Bearer " + token})
    send(fresh=True); send(); assert len(calls) == 1
    send(fresh=True); assert len(calls) == 2
    send(token="b"); assert len(calls) == 3          # token lain tidak memakai data orang pertama


def test_identitas_pembeli_berlaku_per_pelanggan():
    row = {"Kode Transaksi": "04", "Jenis ID Pembeli": "TIN", "NPWP/NIK Pembeli": "", "Nama Pembeli": "PT A", "_cust": "c1"}
    fak = [{**row, "BARIS": 1, "_id": "1"}, {**row, "BARIS": 2, "_id": "2"}]
    out, _ = rules.apply(fak, [], SETTINGS, customer_edits={"c1": {"npwp": "0012345678901000"}})
    assert [r["NPWP/NIK Pembeli"] for r in out] == ["0012345678901000"] * 2


def test_isian_manual_dirapikan():
    base = {"Kode Transaksi": "04", "BARIS": 1, "_id": "1", "Nama Pembeli": "PT A", "ID TKU Pembeli": ""}
    out, _ = rules.apply([{**base, "Jenis ID Pembeli": "TIN", "NPWP/NIK Pembeli": "01.234.567.8-901.000"}], [], SETTINGS)
    assert out[0]["NPWP/NIK Pembeli"] == "0012345678901000" and out[0]["ID TKU Pembeli"] == "0012345678901000000000"
    out, _ = rules.apply([{**base, "Jenis ID Pembeli": "Passport", "NPWP/NIK Pembeli": "", "Nomor Dokumen": "X123"}], [], SETTINGS)
    assert out[0]["NPWP/NIK Pembeli"] == "0" * 16 and len(out[0]["ID TKU Pembeli"]) == 22


def test_pembeli_nik_di_file_impor():
    r = rules.coretax_buyer({"Jenis ID Pembeli": "National ID", "NPWP/NIK Pembeli": "3171010101010001", "Nomor Dokumen": "", "ID TKU Pembeli": "3171010101010001000000"})
    assert (r["NPWP/NIK Pembeli"], r["Nomor Dokumen"], r["ID TKU Pembeli"]) == ("0" * 16, "3171010101010001", "000000")
    tin = {"Jenis ID Pembeli": "TIN", "NPWP/NIK Pembeli": "0012345678901000"}
    assert rules.coretax_buyer(tin) == tin


def test_pesan_login_menyebut_client_dan_alamat(client, monkeypatch):
    def salah(*a, **k): raise ValueError("bukan json")
    monkeypatch.setattr(web, "client_list", lambda host, given="": ["x"])
    monkeypatch.setattr(core, "login", salah)
    r = client.post("/api/login", json={"server": "go.zahirerp.com", "email": "a@b.co", "password": "x"})
    msg = r.get_json()["error"]
    assert "tidak membalas seperti API Zahir" in msg and "ZAHIR_CLIENTS" in msg


def test_alamat_server_nakal_ditolak(client):
    for bad in ("zahirerp.com:1@evil.com", "evil.com#.zahirerp.com", "evil.com?x=.zahirerp.com", "evil.com\\@a.zahirerp.com", "a b.zahirerp.com"):
        r = client.post("/api/login", json={"server": bad, "email": "a@b.co", "password": "x"})
        assert r.status_code == 400, (bad, r.get_json())


def test_baris_tanpa_pajak(client):
    fak = [{"BARIS": 1, "_id": "x", "Referensi": "F1", "Kode Transaksi": "04", "Nama Pembeli": "A", "Alamat Pembeli": "B",
            "NPWP/NIK Pembeli": "0012345678901000", "Jenis ID Pembeli": "TIN", "ID TKU Pembeli": ""}]
    line = lambda pajak, nama: {"Baris": 1, "_pajak": pajak, "_line": nama, "Nama Barang Jasa": nama, "Kode Barang Jasa": "000000",
                                "Nama Satuan Ukur": "UM.0021", "Harga Satuan": 1000, "Jumlah Barang Jasa": 1, "Total Diskon": 0}
    det = [line("11.00", "kena"), line(None, "bebas")]
    f, d = rules.apply(fak, det, SETTINGS)
    assert any("tanpa PPN" in i for i in f[0]["issues"])
    f, d = rules.apply(fak, det, {**SETTINGS, "nontax": "lewati"})
    assert len(d) == 1 and f[0]["dpp"] == 1000 and not f[0]["issues"]
    f, d = rules.apply(fak, det, {**SETTINGS, "nontax": "kena"})
    assert len(d) == 2 and f[0]["dpp"] == 2000 and not f[0]["issues"]


def test_harga_termasuk_ppn_dan_kurs():
    fak = [{"BARIS": 1, "_id": "x", "Referensi": "F1", "Kode Transaksi": "04", "Nama Pembeli": "A", "Alamat Pembeli": "B",
            "NPWP/NIK Pembeli": "0012345678901000", "Jenis ID Pembeli": "TIN", "ID TKU Pembeli": ""}]
    det = [{"Baris": 1, "Nama Barang Jasa": "a", "Kode Barang Jasa": "000000", "Nama Satuan Ukur": "UM.0021",
            "Harga Satuan": 111000, "Jumlah Barang Jasa": 2, "Total Diskon": 0}]
    f, d = rules.apply(fak, det, {**SETTINGS, "price_incl_tax": True})
    assert d[0]["Harga Satuan"] == 100000 and f[0]["dpp"] == 200000 and f[0]["ppn"] == 22000
    det[0].update({"_kurs": 15000, "Total Diskon": 1})
    f, d = rules.apply(fak, det, {**SETTINGS, "discount_mode": "satuan"})
    assert d[0]["Total Diskon"] == 30000


def test_nama_kosong_dikoreksi_per_baris():
    fak = [{"BARIS": 1, "_id": "x", "Referensi": "F1", "Kode Transaksi": "04", "Nama Pembeli": "A", "Alamat Pembeli": "B"}]
    det = [{"Baris": 1, "_line": n, "Nama Barang Jasa": None, "Harga Satuan": 1, "Jumlah Barang Jasa": 1} for n in ("l1", "l2")]
    _, d = rules.apply(fak, det, SETTINGS, item_edits={"line:l2": {"name": "Jasa kirim"}})
    assert [x["Nama Barang Jasa"] for x in d] == [None, "Jasa kirim"]


def test_file_aman_dari_karakter_rusak_dan_rumus():
    from openpyxl import load_workbook
    fak = [{c: "" for c in core.FAKTUR_COLS}]
    fak[0].update({"BARIS": 1, "Tanggal Faktur": "11/01/2026", "Nama Pembeli": "=1+1", "Alamat Pembeli": "Jl\x0bA\x00\r\nB"})
    det = [{c: 0 for c in core.DETAIL_COLS}]
    det[0].update({"Baris": 1, "Jumlah Barang Jasa": 0.125, "Nama Barang Jasa": "a<&>b"})
    root = ET.fromstring(core.build_xml(fak, det, "0099887766554000").getvalue())
    assert root.find(".//BuyerAdress").text == "Jl A B" and root.find(".//Qty").text == "0.125"
    cell = load_workbook(core.build_xlsx(fak, det, "1"))["Faktur"]["O4"]
    assert cell.value == "=1+1" and cell.data_type == "s"


def test_probe_gangguan_tidak_dianggap_kolom_hilang(monkeypatch):
    def down(q, f): raise RuntimeError("HTTP 503: sibuk")
    monkeypatch.setattr(core, "run", down); core._COL_CACHE.clear()
    with pytest.raises(RuntimeError): core.detect_cols({"url": "u", "slug": "s"})
    def missing(q, f): raise RuntimeError("HTTP 500: column x does not exist")
    monkeypatch.setattr(core, "run", missing)
    assert core.detect_cols({"url": "u", "slug": "s"}) == set()
    core._COL_CACHE.clear()


def test_data_besar_dikompres(client, monkeypatch):
    import gzip
    fak = [{"BARIS": i, "_id": str(i), "Referensi": f"F{i}", "Kode Transaksi": "04", "Tanggal Faktur": "11/01/2026",
            "Alamat Pembeli": "x" * 200} for i in range(3000)]
    monkeypatch.setattr(web.demo, "fetch", lambda f: (fak, []))
    r = client.post("/api/preview", json=body(), headers={**DEMO, "Accept-Encoding": "gzip"})
    assert r.headers["Content-Encoding"] == "gzip" and len(json.loads(gzip.decompress(r.data))["faktur"]) == 3000


def test_baca_ekspor_coretax(client):
    import base64, io
    from openpyxl import Workbook
    n = lambda bb, x: f"04{bb}26{x:011d}"
    wb = Workbook(); ws = wb.active
    ws.append(["Daftar Faktur"]); ws.append(["NPWP Pembeli", "Nomor Faktur Pajak", "Referensi", "Status Faktur"])
    for row in [["1", n("00", 1), "INV-001", "APPROVED"], ["1", n("01", 1), "INV-001", "APPROVED"], ["1", n("00", 2), "INV-002", "CANCELED"],
                ["1", 4002600000000000, "INV-003", "APPROVED"], ["1", "", "INV-004", "CREATED"], ["1", n("00", 5), "", "APPROVED"],
                ["1", n("00", 6), "INV-006", "APPROVED"], ["1", n("00", 7), "INV-006", "APPROVED"]]:
        ws.append(row)
    buf = io.BytesIO(); wb.save(buf)
    send = lambda name, raw, **kw: client.post("/api/nsfp", json={"name": name, "data": base64.b64encode(raw).decode(), **kw}, headers=DEMO)
    r = send("a.xlsx", buf.getvalue()).get_json()
    assert r["found"] == {"inv-001": {"nsfp": n("01", 1), "status": "APPROVED"}}
    assert r["skipped"] == {"tanpa_referensi": 1, "tanpa_nomor": 1, "batal": 1, "nomor_rusak": 1, "ganda": 1}
    csv = f"Kolom A;Kolom B\nINV-009;{n('00', 9)}\n".encode()
    r = send("a.csv", csv).get_json()
    assert r["num_col"] is None and r["headers"] == ["Kolom A", "Kolom B"]
    r = send("a.csv", csv, ref_col=0, num_col=1).get_json()
    assert r["found"]["inv-009"]["nsfp"] == n("00", 9)
    assert send("a.pdf", b"abc").status_code == 400 and send("a.xlsx", b"PKrusak").status_code == 400


# ---------------------------------------------------------------- simulasi upload
import datetime as _dt

import app as _app
import demo as _demo
import simulate


def _sim_xml():
    client = _app.app.test_client()
    body = {"server": _demo.SLUG, "slug": _demo.SLUG, "d1": "2026-12-01", "d2": "2026-12-31",
            "settings": {"npwp": "0987654321098000", "discount_mode": "persen"}, "ids": ["demo-2026-12-1", "demo-2026-12-4"]}
    r = client.post("/api/export/xml", json=body, headers={"Authorization": "Bearer demo"})
    assert r.status_code == 200
    return r.get_data(as_text=True)


def test_simulasi_menerima_xml_aplikasi():
    res = simulate.check(_sim_xml(), "0987654321098000", _dt.date(2026, 12, 15))
    assert res["ok"], res
    assert [i["ref"] for i in res["invoices"]] == ["INV-001", "INV-004"]
    assert not res["invoices"][0]["warnings"]


def test_simulasi_menolak_data_salah():
    xml = _sim_xml()
    for old, new, expect in [("<VAT>", "<VAT>9", "PPN"), ("<BuyerTin>0012345678901000", "<BuyerTin>123", "NPWP pembeli"),
                             ("<Unit>UM.", "<Unit>XX.", "kode satuan"), ("<TrxCode>04", "<TrxCode>99", "Kode transaksi"),
                             ("<TaxInvoiceDate>2026-12-11", "<TaxInvoiceDate>12/11/2026", "Tanggal")]:
        res = simulate.check(xml.replace(old, new, 1), "", _dt.date(2026, 12, 15))
        assert not res["ok"] and any(expect in e for e in res["invoices"][0]["errors"]), (expect, res)


def test_simulasi_menolak_file_salah():
    for text in ["", "bukan xml", "<a/>", '<!DOCTYPE x [<!ENTITY a "a">]><TaxInvoiceBulk/>']:
        res = simulate.check(text)
        assert not res["ok"] and res["errors"]


def test_simulasi_peringatan_batas_upload():
    res = simulate.check(_sim_xml(), "", _dt.date(2027, 1, 25))
    assert res["ok"] and any("tanggal 20" in w for w in res["invoices"][0]["warnings"])


def test_simulasi_butuh_login():
    assert _app.app.test_client().post("/api/simulate", json={"xml": "<a/>"}).status_code == 401


def test_simulasi_aturan_templat():
    xml, day = _sim_xml(), _dt.date(2026, 12, 15)
    bad = lambda old, new: simulate.check(xml.replace(old, new, 1), "", day)
    for old, new, expect in [("<Qty>10</Qty>", "<Qty>10.125</Qty>", "desimal"), ("<TaxInvoiceOpt>Normal", "<TaxInvoiceOpt>Pengganti", "Normal"),
                             ("<TotalDiscount>0<", "<TotalDiscount>99999999<", "diskon melebihi")]:
        res = bad(old, new)
        assert any(expect in e for e in res["invoices"][0]["errors"]), (expect, res["invoices"][0])
    res = bad("<BuyerAdress>Jl. Contoh No. 1, Jakarta</BuyerAdress>", "<BuyerAdress />")   # pembeli ber-NPWP: peringatan saja
    assert res["ok"] and "Alamat pembeli kosong" in res["invoices"][0]["warnings"]
    res = bad("<TaxBase>12000000<", "<TaxBase>12000500<")
    assert res["ok"] and any("DPP" in w for w in res["invoices"][0]["warnings"])


def test_isian_user_divalidasi():
    base = {"server": _demo.SLUG, "slug": _demo.SLUG, "d1": "2026-12-01", "d2": "2026-12-31",
            "settings": {"npwp": "0987654321098000", "discount_mode": "persen"},
            "customer_edits": {"demo-cust-1": {"country": "id1", "tku": "1" * 22}}}
    r = _app.app.test_client().post("/api/preview", json=base, headers={"Authorization": "Bearer demo"}).get_json()
    text = " | ".join(r["faktur"][0]["issues"])
    assert "negara" in text and "diawali NPWP pembeli" in text


def test_read_clients():
    env = {"ZAHIR_CLIENT_B64": "umum", "ZAHIR_CLIENT_DEMO_ZAHIRERP_COM": "lama", "ZAHIR_CLIENT_GO_ZAHIRERP_COM": "go",
           "ZAHIR_CLIENTS": "demo.zahirerp.com=YWJj==\r\nhttps://ERP.nama-klien.com:8443/ = ZGVm= ; rusak,kosong.com=\n"}
    assert web.read_clients(env) == {"demo.zahirerp.com": "YWJj==", "go.zahirerp.com": "go", "erp.nama-klien.com": "ZGVm="}


def test_user_client_header(monkeypatch):
    monkeypatch.setattr(web, "ALLOWED", ["zahirerp.com"]); monkeypatch.setattr(web, "CLIENTS", {})
    monkeypatch.setattr(web, "GO_CLIENT_B64", ""); monkeypatch.setattr(core, "CLIENT_B64", "UkFIQVNJQQ==")
    ip = {"erp.klien.co.id": "93.184.216.34", "dalam.klien.co.id": "10.0.0.5", "meta.klien.co.id": "169.254.169.254"}
    monkeypatch.setattr(web.socket, "getaddrinfo", lambda name, port: [(2, 1, 6, "", (ip[name], 0))])
    sent = []
    def login(email, pw, base, client, slug=""):
        sent.append(client); raise RuntimeError("Login gagal (HTTP 401): {}")
    monkeypatch.setattr(core, "login", login)
    c = web.app.test_client()
    def go(server, client=""):
        return c.post("/api/login", json={"server": server, "email": "a@b.co", "password": "x", "client": client}).get_json()["error"]
    assert "tidak ditemukan otomatis" in go("erp.klien.co.id") and sent == []           # tanpa isian: tidak ada yang dikirim
    go("erp.klien.co.id", "client: S0xJRU4xMjM0"); assert sent == ["S0xJRU4xMjM0"]  # hanya isian user
    sent.clear(); go("demo.zahirerp.com", "S0xJRU4xMjM0"); assert sent == ["S0xJRU4xMjM0", "UkFIQVNJQQ=="]
    for bad in ("dalam.klien.co.id", "meta.klien.co.id"):
        assert "jaringan internal" in go(bad, "S0xJRU4xMjM0")
    assert "tidak valid" in go("demo.zahirerp.com", "abc def\r\nX: 1")


def test_deskripsi_baris_masuk_ke_nama():
    fak = [{"BARIS": 1, "_id": "x", "Referensi": "F1", "Kode Transaksi": "04", "Nama Pembeli": "A", "Alamat Pembeli": "B"}]
    base = {"Baris": 1, "Harga Satuan": 1, "Jumlah Barang Jasa": 1}
    det = [{**base, "_line": "l1", "Nama Barang Jasa": "Jasa Konsultasi", "_teks": "note=~=Implementasi\nbulan Desember|~|created_by=~=admin"},
           {**base, "_line": "l2", "Nama Barang Jasa": None, "_teks": "", "_teks_induk": "description=~=Jasa pemasangan"},
           {**base, "_line": "l3", "Nama Barang Jasa": "Kertas", "_teks": "kolom_lain=~=abc"}]
    _, d = rules.apply([dict(r) for r in fak], [dict(x) for x in det], SETTINGS)
    assert [x["Nama Barang Jasa"] for x in d] == ["Jasa Konsultasi - Implementasi bulan Desember", "Jasa pemasangan", "Kertas"]
    assert d[0]["key"] == "jasa konsultasi" and d[1]["key"] == "line:l2"          # ingatan jenis/kode tetap per nama master
    assert d[2]["Teks Zahir"] == "kolom_lain: abc" and "created_by" not in d[0]["Teks Zahir"]
    _, d = rules.apply([dict(r) for r in fak], [dict(x) for x in det], {**SETTINGS, "line_note": "abaikan"})
    assert d[0]["Nama Barang Jasa"] == "Jasa Konsultasi"


def test_pembeli_tanpa_identitas_diisi_nol():
    r = {"Jenis ID Pembeli": "TIN", "NPWP/NIK Pembeli": "", "ID TKU Pembeli": "", "Nomor Dokumen": ""}
    rules.tidy_buyer(r)
    assert (r["Jenis ID Pembeli"], r["NPWP/NIK Pembeli"], r["ID TKU Pembeli"]) == ("Other ID", "0" * 16, "0" * 22)
    r = {"Jenis ID Pembeli": "TIN", "NPWP/NIK Pembeli": "0012345678901000", "ID TKU Pembeli": ""}
    rules.tidy_buyer(r)
    assert r["Jenis ID Pembeli"] == "TIN" and r["ID TKU Pembeli"] == "0012345678901000000000"


def test_client_temuan_dari_javascript_server(monkeypatch):
    import base64 as b64
    import app as appmod
    good = b64.b64encode(b"web-client-1:abcdef123456").decode()
    pages = {
        "https://erp.contoh.id/": '<html><script src="/static/main.abc.js"></script><script src="https://evil.test/x.js"></script></html>',
        "https://erp.contoh.id/static/main.abc.js": 'var a={baseURL:"/api",headers:{client:"%s"}};' % good,
    }
    calls = []

    class R:
        def __init__(s, t): s.status_code, s.t = (200 if t is not None else 404), (t or "")
        def iter_content(s, n): yield s.t.encode()
        def close(s): pass

    def fake_get(url, **kw):
        calls.append(url); return R(pages.get(url))
    monkeypatch.setattr(appmod.requests, "get", fake_get)
    appmod.FOUND.clear()
    assert appmod.discover_clients("erp.contoh.id") == [good]
    assert all(not u.startswith("https://evil.test") for u in calls)          # hanya file dari host yang sama
    assert appmod.discover_clients("erp.contoh.id") == [good]                 # kedua kali dari cache
    n = len(calls); appmod.discover_clients("erp.contoh.id"); assert len(calls) == n


def test_client_palsu_diabaikan(monkeypatch):
    import app as appmod
    class R:
        status_code = 200
        def iter_content(s, n): yield b'x={client:"AAAAAAAAAAAAAAAAAAAA"};y={client:"not base64 at all!!"}'
        def close(s): pass
    monkeypatch.setattr(appmod.requests, "get", lambda *a, **k: R())
    appmod.FOUND.clear()
    assert appmod.discover_clients("kosong.example.org") == []


def test_client_list_pakai_hasil_temuan(monkeypatch):
    import app as appmod
    monkeypatch.setattr(appmod, "discover_clients", lambda h: ["TEMUAN"])
    assert "TEMUAN" in appmod.client_list("ptmakmurjaya.com")
    assert appmod.client_list("ptmakmurjaya.com", "ISIAN")[0] == "ISIAN"


REAL_DISCOVER = None


@pytest.fixture(autouse=True)
def _tanpa_pencarian_client(monkeypatch, request):
    """Tes lama tidak boleh ikut menjalankan pencarian client lewat jaringan."""
    import app as appmod
    global REAL_DISCOVER
    REAL_DISCOVER = REAL_DISCOVER or appmod.discover_clients
    appmod.FOUND.clear()
    if "temuan" not in request.node.name and "client_palsu" not in request.node.name:
        monkeypatch.setattr(appmod, "discover_clients", lambda h: [])


def test_client_temuan_dari_id_dan_secret_di_chunk(monkeypatch):
    import base64 as b64
    import app as appmod
    pages = {
        "https://erp.contoh.id/": '<script defer src="/runtime.aa.js"></script><script defer src="/main.bb.js"></script>',
        "https://erp.contoh.id/runtime.aa.js": 'x=({20430:"153027e51bd967d4",11111:"aaaaaaaaaaaaaaaa"})[e]+".chunk.js"',
        "https://erp.contoh.id/main.bb.js": 'Promise.all([t.e(11111),t.e(20430)])',
        "https://erp.contoh.id/11111.aaaaaaaaaaaaaaaa.chunk.js": 'nothing here',
        "https://erp.contoh.id/20430.153027e51bd967d4.chunk.js":
            'a={Ep:()=>localStorage.getItem("onpremise-host"),L2:()=>localStorage.getItem("onpremise-client-id")||"myid123",i$:()=>localStorage.getItem("onpremise-client-secret")||"mysecret9"}',
    }

    class R:
        def __init__(s, t): s.status_code, s.t = (200 if t is not None else 404), (t or "")
        def iter_content(s, n): yield s.t.encode()
        def close(s): pass
    monkeypatch.setattr(appmod.requests, "get", lambda url, **kw: R(pages.get(url)))
    appmod.FOUND.clear()
    assert [appmod.resolve_client(v) for v in appmod.discover_clients("erp.contoh.id")] == [b64.b64encode(b"myid123:mysecret9").decode()]


def test_client_bulanan_dihitung_saat_dipakai(monkeypatch):
    import base64 as b64
    import datetime as dtm
    import app as appmod
    js = 'r=btoa(`abc12345abc12345:${(0,m.default)().utcOffset(420).format("MMYY")}SECRET1234`),o=1'
    assert appmod._scan(js) == [("mmyy", "abc12345abc12345", "SECRET1234", 7)]
    class FakeDT(dtm.datetime):
        @classmethod
        def utcnow(cls): return cls(2026, 12, 15, 14, 0, 0)
    monkeypatch.setattr(appmod.dt, "datetime", FakeDT)
    got = appmod.resolve_client(("mmyy", "abc12345abc12345", "SECRET1234", 7))
    assert b64.b64decode(got).decode() == "abc12345abc12345:1226SECRET1234"
    # lewat tengah malam WIB (17:00 UTC) pindah ke bulan berikutnya
    class FakeDT2(dtm.datetime):
        @classmethod
        def utcnow(cls): return cls(2026, 12, 31, 17, 30, 0)
    monkeypatch.setattr(appmod.dt, "datetime", FakeDT2)
    assert b64.b64decode(appmod.resolve_client(("mmyy", "i", "S", 7))).decode() == "i:0127S"


def test_client_go2_id_secret_dan_bulan_utc():
    import app as appmod
    js = ('n=(0,x.L2)(),r=(0,x.i$)(),o=a.encode("".concat(n,":").concat((0,m.default)().utc().format("MMYY")).concat(r)),'
          'L2:()=>localStorage.getItem("onpremise-client-id")||"myid1234",i$:()=>localStorage.getItem("onpremise-client-secret")||"sec9999999"')
    assert appmod._scan(js) == [("mmyy", "myid1234", "sec9999999", 0)]


def test_nsfp_baca_dpp_ppn_dan_semua_baris(client):
    import base64
    n = lambda k, i: f"010{k}00000000{i:04d}"[:17].ljust(17, "0")
    csv = ("Referensi;Nomor Faktur Pajak;Status;DPP;PPN;PPnBM\n"
           "INV-001;" + n("1", 1) + ";APPROVED;12.000.000;1.320.000;0\n"
           "INV-002;;DRAFT;6.000.000,00;660.000,00;0\n"
           "INV-003;" + n("2", 3) + ";CANCELED;1.000;110;0\n").encode()
    r = client.post("/api/nsfp", json={"name": "x.csv", "data": base64.b64encode(csv).decode()}, headers=DEMO).get_json()
    assert (r["dpp_col"], r["ppn_col"]) == (3, 4)
    by = {a[0]: a for a in r["all"]}
    assert by["inv-001"][3:5] == [12000000.0, 1320000.0] and by["inv-001"][5] is False
    assert by["inv-002"][1] == "" and by["inv-002"][3:5] == [6000000.0, 660000.0] and by["inv-002"][5] is False   # draft = belum terbit
    assert by["inv-003"][5] is True          # dibatalkan tetap tercatat untuk rekonsiliasi


def test_xml_dipecah_per_file(client):
    import io, zipfile
    ids = [f["id"] for f in preview(client)["faktur"] if not f["issues"]]
    assert len(ids) >= 30
    r = client.post("/api/export/xml", json=body(ids=ids, max=15), headers=DEMO)
    assert r.status_code == 200 and r.mimetype == "application/zip"
    z = zipfile.ZipFile(io.BytesIO(r.data))
    names = sorted(z.namelist())
    assert names[0].endswith("bagian_01_dari_%02d.xml" % -(-len(ids) // 15))
    counts = [len(ET.fromstring(z.read(n)).findall(".//TaxInvoice")) for n in names]
    assert sum(counts) == len(ids) and max(counts) <= 15
    whole = client.post("/api/export/xml", json=body(ids=ids), headers=DEMO)      # tanpa max = satu file seperti biasa
    assert whole.mimetype == "application/xml"


def test_pembeli_excel_bolak_balik(client):
    import base64, io
    from openpyxl import load_workbook
    rows = [{"cust": "c1", "name": "PT Satu", "idtype": "TIN", "npwp": "0012345678901000", "docno": "", "tku": "", "address": "Jl. A", "email": "", "country": "IDN", "count": 3, "todo": "Alamat"},
            {"cust": "c2", "name": "Budi", "idtype": "Other ID", "npwp": "0000000000000000", "count": 1, "todo": ""}]
    r = client.post("/api/buyers/xlsx", json={"rows": rows}, headers=DEMO)
    assert r.status_code == 200
    ws = load_workbook(io.BytesIO(r.data)).active
    assert ws["D2"].value == "0012345678901000" and ws["D2"].number_format == "@"      # NPWP tetap teks 16 digit
    assert ws["C3"].value == "Lainnya"
    ws["C3"].value, ws["D3"].value, ws["E3"].value, ws["B3"].value = "nik", "3201010101010001", "'3201010101010001", ""
    ws["C2"].value = "salah"
    buf = io.BytesIO(); ws.parent.save(buf)
    out = client.post("/api/buyers/read", json={"data": base64.b64encode(buf.getvalue()).decode()}, headers=DEMO).get_json()
    by = {x["cust"]: x for x in out["rows"]}
    assert by["c2"] == {"cust": "c2", "idtype": "National ID", "npwp": "3201010101010001", "docno": "3201010101010001"}   # sel kosong tidak mengubah apa pun
    assert "idtype" not in by["c1"] and by["c1"]["name"] == "PT Satu"
    assert any("Jenis ID" in w for w in out["warnings"])
    assert client.post("/api/buyers/read", json={"data": base64.b64encode(b"bukan excel").decode()}, headers=DEMO).status_code == 400


# ---- kirim nomor faktur pajak ke Zahir (kerangka) ----
def test_periksa_nomor_faktur_pajak():
    rows = core.check_nsfp([{"id": "1", "ref": "A", "nsfp": "04002600000000001"}, {"id": "2", "ref": "B", "nsfp": "123"},
                            {"id": "3", "ref": "C", "nsfp": "04002600000000009"}, {"id": "4", "ref": "D", "nsfp": "04002600000000009"}])
    assert [r["status"] for r in rows] == ["siap", "format", "ganda", "ganda"]
    with pytest.raises(ValueError): core.check_nsfp([])


def test_preview_nomor_tidak_menulis(client, monkeypatch):
    monkeypatch.setattr(core, "push_nsfp", lambda *a: pytest.fail("preview tidak boleh menulis"))
    r = client.post("/api/nsfp/preview", json={"items": [{"id": "1", "ref": "A", "nsfp": "04002600000000001"}]}, headers=DEMO)
    assert r.status_code == 200 and r.get_json()["rows"][0]["status"] == "siap"


def test_kirim_nomor_ditolak_bila_belum_diaktifkan(client, monkeypatch):
    monkeypatch.setattr(core, "NSFP_FIELD", "")
    r = client.post("/api/nsfp/push", json=body(items=[{"id": "1", "ref": "A", "nsfp": "04002600000000001"}]), headers=DEMO)
    assert r.status_code == 409


def test_kirim_nomor_demo_dan_gagal_sebagian(client, monkeypatch):
    monkeypatch.setattr(core, "NSFP_FIELD", "nomor_faktur_pajak")
    items = [{"id": "1", "ref": "A", "nsfp": "04002600000000001"}, {"id": "2", "ref": "B", "nsfp": "12"}]
    r = client.post("/api/nsfp/push", json=body(slug="contoh.demo", items=items), headers=DEMO)
    assert r.status_code == 200 and [x["status"] for x in r.get_json()["rows"]] == ["simulasi", "format"]


def test_kirim_nomor_satu_gagal_tidak_menghentikan_yang_lain(client, monkeypatch):
    monkeypatch.setattr(core, "NSFP_FIELD", "nomor_faktur_pajak")
    monkeypatch.setattr(web.time, "sleep", lambda s: None)
    sent = []
    def fake(f, trx_id, nomor):
        if trx_id == "1": raise RuntimeError("HTTP 422: periode terkunci")
        sent.append((trx_id, nomor))
    monkeypatch.setattr(core, "push_nsfp", fake)
    monkeypatch.setattr(web, "is_demo", lambda b: False)
    monkeypatch.setattr(web, "conn", lambda b: {"token": "t", "slug": "x.y", "url": "https://x/api/v2/zsql"})
    items = [{"id": "1", "ref": "A", "nsfp": "04002600000000001"}, {"id": "2", "ref": "B", "nsfp": "04002600000000002"}]
    rows = client.post("/api/nsfp/push", json={"items": items}, headers=DEMO).get_json()["rows"]
    assert [x["status"] for x in rows] == ["gagal", "terkirim"] and "422" in rows[0]["pesan"] and sent == [("2", "04002600000000002")]



def test_isi_permintaan_bukan_objek_ditolak_400(client):
    for ep in ["/api/login", "/api/preview", "/api/pembelian"]:
        for raw in ['"x"', "5", "[1]"]:
            r = client.post(ep, data=raw, content_type="application/json")
            assert r.status_code == 400 and "tidak valid" in r.get_json()["error"], (ep, raw)
