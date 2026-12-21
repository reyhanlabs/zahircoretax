"""Faktur pembelian dari REST API Zahir (GET /api/v2/purchases_invoices) untuk pencocokan dengan Pajak Masukan Coretax."""
import pytest

import core
from test_app import DEMO, client  # noqa: F401  (fixture client dipakai pytest)

F = {"protocol": "HTTPS", "server": "demo.zahirerp.com", "token": "t", "slug": "x.y"}


def invoice(n, date, status="approved", ppn=0, dpp=1000000, supplier="General Vendor"):
    return {"id": f"id-{n}", "type": "purchases_invoices", "status": status, "date": date, "number": f"PJ{n:06d}",
            "supplier": {"id": "s", "code": "VNDR", "name": supplier}, "currency": {"code": "IDR"}, "exchange_rate": 1,
            "subtotal_before_tax": dpp, "total_tax": ppn, "total_amount": dpp + ppn}


class Resp:
    def __init__(self, data, code=200): self.data, self.status_code, self.text = data, code, str(data)[:100]
    def json(self):
        if isinstance(self.data, Exception): raise self.data
        return self.data


def pages(*pgs, total=None):
    """Tiruan requests.get: tiap halaman berisi daftar faktur; mencatat parameter yang dikirim."""
    calls = []
    def fake(url, headers=None, params=None, **kw):
        calls.append((url, dict(params), dict(headers)))
        i = params["page"] - 1
        return Resp({"count": 0, "page_context": {"page": params["page"], "per_page": params["per_page"], "total_pages": total or len(pgs)},
                     "results": pgs[i] if i < len(pgs) else []})
    return fake, calls


def test_baris_dibaca_dari_bentuk_respons_asli():
    r = core.purchase_row({"id": "941e", "status": "approved", "date": "2026-12-15", "number": "PJ000001",
                           "supplier": {"id": "57", "code": "VNDR", "name": "General Vendor"}, "currency": {"code": "IDR"}, "exchange_rate": 1,
                           "subtotal_before_tax": 2500000, "total_tax": 0, "total_amount": 2500000})
    assert r == {"id": "941e", "nomor": "PJ000001", "tanggal": "2026-12-15", "kode": "VNDR", "nama": "General Vendor", "status": "approved",
                 "mata_uang": "IDR", "kurs": 1.0, "dpp": 2500000.0, "ppn": 0.0, "total": 2500000.0}


def test_baris_tahan_data_kosong():
    r = core.purchase_row({})
    assert r["nomor"] == "" and r["dpp"] == 0.0 and r["kurs"] == 1.0 and r["nama"] == ""


def test_semua_halaman_dibaca_dan_disaring_periode_dan_status(monkeypatch):
    fake, calls = pages([invoice(1, "2026-12-03", ppn=110000), invoice(2, "2026-11-30"), invoice(3, "2026-12-09", status="draft")],
                        [invoice(4, "2026-12-31", ppn=220000), invoice(5, "2027-01-01")])
    monkeypatch.setattr(core.requests, "get", fake)
    out = core.fetch_purchases(F, "2026-12-01", "2026-12-31")
    assert [r["nomor"] for r in out["rows"]] == ["PJ000001", "PJ000004"]
    assert out["skipped"] == {"belum_approved": 1, "di_luar_periode": 2}
    assert [c[1]["page"] for c in calls] == [1, 2] and calls[0][0] == "https://demo.zahirerp.com/api/v2/purchases_invoices"
    assert calls[0][2]["Authorization"] == "Bearer t" and calls[0][2]["Slug"] == "x.y"


def test_batas_halaman_diberi_catatan(monkeypatch):
    fake, calls = pages(*[[invoice(i, "2026-12-05")] for i in range(1, 4)], total=999)
    monkeypatch.setattr(core.requests, "get", fake); monkeypatch.setattr(core, "PURCHASE_MAX_PAGES", 3)
    out = core.fetch_purchases(F, "2026-12-01", "2026-12-31")
    assert len(calls) == 3 and len(out["rows"]) == 3 and out["notes"]


def test_penarikan_berhenti_bila_melewati_batas_waktu(monkeypatch):
    fake, calls = pages(*[[invoice(i, "2026-12-05")] for i in range(1, 6)], total=5)
    monkeypatch.setattr(core.requests, "get", fake); monkeypatch.setattr(core, "PURCHASE_BUDGET", -1)
    out = core.fetch_purchases(F, "2026-12-01", "2026-12-31")
    assert len(calls) == 1 and len(out["rows"]) == 1 and "terlalu lama" in out["notes"][0] and out["pages"] == 1


def test_timeout_permintaan_dibatasi_sisa_waktu(monkeypatch):
    seen = []
    def fake(url, headers=None, params=None, **kw):
        seen.append(kw["timeout"]); return Resp({"page_context": {"total_pages": 2}, "results": [invoice(params["page"], "2026-12-05")]})
    clock = iter([0.0, 0.0, 50.0, 50.0, 50.0]); monkeypatch.setattr(core.time, "monotonic", lambda: next(clock))
    monkeypatch.setattr(core.requests, "get", fake); monkeypatch.setattr(core, "PURCHASE_BUDGET", 60)
    core.fetch_purchases(F, "2026-12-01", "2026-12-31")
    assert seen == [30, 5]                  # halaman 1: 30 detik; halaman 2 dimulai di detik 50 -> sisa 5 detik


def test_error_http_dan_bukan_json(monkeypatch):
    monkeypatch.setattr(core.requests, "get", lambda *a, **k: Resp("nope", 403))
    with pytest.raises(RuntimeError, match="HTTP 403"): core.fetch_purchases(F, "2026-12-01", "2026-12-31")
    monkeypatch.setattr(core.requests, "get", lambda *a, **k: Resp(ValueError("x")))
    with pytest.raises(RuntimeError, match="bukan JSON"): core.fetch_purchases(F, "2026-12-01", "2026-12-31")


def test_endpoint_demo_dan_validasi(client):
    ok = client.post("/api/pembelian", json={"slug": "contoh.demo", "d1": "2026-12-01", "d2": "2026-12-31"}, headers=DEMO)
    d = ok.get_json()
    assert ok.status_code == 200 and len(d["rows"]) == 9 and sum(r["ppn"] for r in d["rows"]) == 6325000
    assert client.post("/api/pembelian", json={"slug": "contoh.demo", "d1": "2026-12-31", "d2": "2026-12-01"}, headers=DEMO).status_code == 400
    assert client.post("/api/pembelian", json={"slug": "a.b", "d1": "x", "d2": "2026-12-01"}, headers=DEMO).status_code == 400


def test_endpoint_error_server_zahir_jadi_502(client, monkeypatch):
    def boom(*a, **k): raise RuntimeError("HTTP 500: gagal")
    monkeypatch.setattr(core, "fetch_purchases", boom)
    import app as web
    monkeypatch.setattr(web, "conn", lambda b: F)
    r = client.post("/api/pembelian", json={"slug": "x.y", "d1": "2026-12-01", "d2": "2026-12-31"}, headers={"Authorization": "Bearer real"})
    assert r.status_code == 502 and "gagal dibaca" in r.get_json()["error"]


def test_diagnosa_tarikan_memuat_jumlah_status_dan_rentang_tanggal(monkeypatch):
    fake, calls = pages([invoice(1, "2026-12-05"), invoice(2, "2026-11-20")], total=2)
    monkeypatch.setattr(core.requests, "get", fake)
    d = core.fetch_purchases(F, "2026-12-01", "2026-12-31")["diag"]
    assert d["dibaca"] == 2 and d["per_halaman"] == 2 and d["status"] == {"approved": 2}
    assert d["tanggal_awal"] == "2026-11-20" and d["tanggal_akhir"] == "2026-12-05"
