"""Preview tabel Coretax harus sama persis dengan isi sheet Faktur dan DetailFaktur di Excel."""
import io

from openpyxl import load_workbook

import core
from test_app import DEMO, body, client  # noqa: F401  (fixture client dipakai pytest)


def norm(v):
    if v is None: return ""
    try: return float(v)
    except (TypeError, ValueError): return str(v)


def sheet(wb, name, first):
    rows = [[norm(c) for c in r] for r in wb[name].iter_rows(min_row=first, values_only=True)]
    assert rows[-1][0] == "END"
    return rows[:-1]


def test_tabel_preview_sama_dengan_excel(client):
    ids = ["demo-2026-11-1"]
    t = client.post("/api/export-table", json=body(ids=ids), headers=DEMO)
    assert t.status_code == 200
    t = t.get_json()
    x = client.post("/api/export/xlsx", json=body(ids=ids), headers=DEMO)
    wb = load_workbook(io.BytesIO(x.data))
    assert t["faktur"]["cols"] == core.FAKTUR_COLS and t["detail"]["cols"] == core.DETAIL_COLS
    assert [[norm(v) for v in r] for r in t["faktur"]["rows"]] == sheet(wb, "Faktur", 4)
    assert [[norm(v) for v in r] for r in t["detail"]["rows"]] == sheet(wb, "DetailFaktur", 2)
    assert len(t["faktur"]["rows"]) == 1 and t["detail"]["rows"]


def test_tabel_preview_hanya_faktur_yang_dipilih(client):
    semua = client.post("/api/export-table", json=body(ids=["demo-2026-11-1", "demo-2026-11-2"]), headers=DEMO).get_json()
    satu = client.post("/api/export-table", json=body(ids=["demo-2026-11-2"]), headers=DEMO).get_json()
    assert len(semua["faktur"]["rows"]) == 2 and len(satu["faktur"]["rows"]) == 1
    assert len(satu["detail"]["rows"]) < len(semua["detail"]["rows"])


def test_nomor_baris_excel_berurutan_dari_1(client):
    """Faktur demo ke-4 dipilih sendirian: nomor aslinya 4, di Excel dan preview harus jadi 1 (kedua sheet)."""
    ids = ["demo-2026-11-4"]
    t = client.post("/api/export-table", json=body(ids=ids), headers=DEMO).get_json()
    assert [r[0] for r in t["faktur"]["rows"]] == [1] and {r[0] for r in t["detail"]["rows"]} == {1}
    wb = load_workbook(io.BytesIO(client.post("/api/export/xlsx", json=body(ids=ids), headers=DEMO).data))
    assert [r[0] for r in sheet(wb, "Faktur", 4)] == [1] and {r[0] for r in sheet(wb, "DetailFaktur", 2)} == {1.0}


def test_renumber_menutup_celah_dan_mengelompokkan_detail():
    fak = [{"BARIS": 28, "id": "a"}, {"BARIS": 30, "id": "b"}, {"BARIS": 45, "id": "c"}]
    det = [{"Baris": 45, "n": "c1"}, {"Baris": 28, "n": "a1"}, {"Baris": 30, "n": "b1"}, {"Baris": 28, "n": "a2"}, {"Baris": 99, "n": "bukan terpilih"}]
    f2, d2 = core.renumber(fak, det)
    assert [r["BARIS"] for r in f2] == [1, 2, 3] and [r["id"] for r in f2] == ["a", "b", "c"]
    assert [(d["Baris"], d["n"]) for d in d2] == [(1, "a1"), (1, "a2"), (2, "b1"), (3, "c1")]
    assert fak[0]["BARIS"] == 28 and det[0]["Baris"] == 45        # data asli tidak diubah

