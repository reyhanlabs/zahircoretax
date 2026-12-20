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
