"""Retur penjualan dari REST API Zahir (GET /api/v2/sales_returns). Bentuk respons dari contoh nyata (data demo Zahir)."""
import core
from test_app import DEMO, client  # noqa: F401
from test_pembelian import F, Resp, pages


def srt(n, date, status, dpp, ppn, asal="202611000001", asal_tgl="2026-11-02"):
    return {"id": f"rt-{n}", "type": "sales_returns", "status": status, "date": date, "number": f"SRT{n:06d}",
            "customer": {"id": "c", "code": "SC0-087", "name": "Adi Hidayat"}, "currency": {"code": "IDR"}, "exchange_rate": 1,
            "parent_memo": {"id": "inv-1", "date": asal_tgl, "number": asal, "description": "Sales Invoice, General Customer"},
            "subtotal_before_tax": dpp, "total_tax": ppn, "total_amount": dpp + ppn}


def test_baris_retur_membawa_faktur_asal():
    r = core.return_row(srt(1, "2026-12-14", "approved", 499000, 54890))
    assert (r["nomor"], r["tanggal"], r["dpp"], r["ppn"], r["total"]) == ("SRT000001", "2026-12-14", 499000.0, 54890.0, 553890.0)
    assert (r["asal_nomor"], r["asal_tanggal"], r["asal_id"]) == ("202611000001", "2026-11-02", "inv-1")
    assert r["kode"] == "SC0-087" and r["nama"] == "Adi Hidayat"


def test_baris_retur_tanpa_faktur_asal_tidak_error():
    r = core.return_row({"id": "x", "number": "R1", "date": "2026-12-01", "status": "approved", "subtotal_before_tax": 1, "total_tax": 0, "total_amount": 1})
    assert r["asal_nomor"] == "" and r["asal_id"] == "" and r["nama"] == ""


def test_hanya_approved_dalam_periode_dan_endpoint_sales_returns(monkeypatch):
    # tiga data seperti contoh: approved Des, draft Des (nomor sama), approved Agustus
    fake, calls = pages([srt(1, "2026-12-14", "approved", 499000, 54890), srt(1, "2026-12-02", "draft", 920000, 0),
                         srt(2, "2026-08-26", "approved", 23000, 2530, asal="26-0001T", asal_tgl="2026-08-26")])
    monkeypatch.setattr(core.requests, "get", fake)
    r = core.fetch_sales_returns(F, "2026-12-01", "2026-12-31")
    assert [x["nomor"] for x in r["rows"]] == ["SRT000001"] and r["rows"][0]["ppn"] == 54890.0
    assert r["skipped"] == {"belum_approved": 1, "di_luar_periode": 1}
    assert calls[0][0].endswith("/api/v2/sales_returns") and calls[0][2]["Slug"] == "x.y"


def test_pesan_galat_menyebut_retur(monkeypatch):
    monkeypatch.setattr(core.requests, "get", lambda *a, **k: Resp(ValueError("x")))
    try: core.fetch_sales_returns(F, "2026-12-01", "2026-12-31")
    except RuntimeError as ex: assert "retur penjualan" in str(ex)
    else: raise AssertionError("harus gagal")


def test_endpoint_retur_demo(client):
    r = client.post("/api/retur", json={"slug": "contoh.demo", "d1": "2026-12-01", "d2": "2026-12-31"}, headers=DEMO)
    assert r.status_code == 200 and len(r.json["rows"]) == 3 and r.json["rows"][0]["asal_nomor"] == "INV-003"


def test_endpoint_retur_tanggal_tidak_valid(client):
    assert client.post("/api/retur", json={"slug": "a.b", "d1": "x", "d2": "2026-12-31"}, headers=DEMO).status_code == 400
    assert client.post("/api/retur", json={"slug": "a.b", "d1": "2026-12-31", "d2": "2026-12-01"}, headers=DEMO).status_code == 400
