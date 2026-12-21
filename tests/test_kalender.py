"""Aturan batas waktu di public/kalender.js dijalankan dengan Node (dilewati bila Node tidak terpasang)."""
import json, pathlib, shutil, subprocess
import pytest

JS = pathlib.Path(__file__).resolve().parent.parent / "public" / "kalender.js"
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="Node tidak terpasang")


def run(expr):
    code = f"const K = require({json.dumps(str(JS))}); process.stdout.write(JSON.stringify({expr}));"
    out = subprocess.run(["node", "-e", code], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def tanggal(masa_y, masa_m, libur=""):
    r = run(f"K.batas({masa_y}, {masa_m}, K.parseLibur({json.dumps(libur)})).map(t => [t.id, t.asli, t.tanggal])")
    return {i: (a, t) for i, a, t in r}


def test_batas_masa_november_2026_bergeser_dari_hari_minggu():
    b = tanggal(2026, 11)
    assert b["pph_setor"] == ("2026-12-15", "2026-12-15")        # Selasa
    assert b["fp_upload"] == ("2026-12-20", "2026-12-21")        # Minggu -> Senin
    assert b["pph_lapor"] == ("2026-12-20", "2026-12-21")
    assert b["ppn_lapor"] == ("2026-12-31", "2026-12-31") and b["ppn_setor"] == b["ppn_lapor"]


def test_masa_desember_melewati_tahun_dan_akhir_bulan_hari_minggu():
    b = tanggal(2026, 12)
    assert b["ppn_lapor"] == ("2027-01-31", "2027-02-01")        # Minggu -> Senin
    assert b["pph_setor"] == ("2027-01-15", "2027-01-15")


def test_akhir_februari_dan_hari_libur_tambahan():
    assert tanggal(2027, 1)["ppn_lapor"] == ("2027-02-28", "2027-03-01")
    assert tanggal(2026, 12, "2027-02-01")["ppn_lapor"] == ("2027-01-31", "2027-02-02")     # Senin 1 Feb libur -> Selasa
    assert tanggal(2026, 12, "2027-01-15, 2027-01-16")["pph_setor"] == ("2027-01-15", "2027-01-18")   # libur + Sabtu + Minggu


def test_hari_libur_tidak_valid_diabaikan():
    assert run('[...K.parseLibur("2027-02-30, abc\\n2027-1-1; 2027-02-01  2027-02-01")]') == ["2027-02-01"]


def test_spt_tahunan():
    r = run("K.tahunan(2026, new Set()).map(t => [t.id, t.tanggal])")
    assert r == [["spt_op", "2027-03-31"], ["spt_badan", "2027-04-30"]]


def test_terdekat_urut_dan_dalam_jendela():
    r = run('K.terdekat("2026-12-21", new Set()).map(t => [t.id, t.masa, t.tanggal])')
    assert r == sorted(r, key=lambda x: (x[2], x[0]))
    assert ["ppn_lapor", "2026-11", "2026-12-31"] in r and ["fp_upload", "2026-11", "2026-12-21"] in r
    assert ["pph_setor", "2026-12", "2027-01-15"] in r
    assert all("2026-11-06" <= t <= "2027-03-06" for _, _, t in r)


def test_label_sisa_hari():
    assert run('K.label("2026-12-21", "2026-12-21")') == {"tone": "bad", "text": "Hari ini"}
    assert run('K.label("2026-12-18", "2026-12-21")') == {"tone": "bad", "text": "Terlambat 3 hari"}
    assert run('K.label("2026-12-31", "2026-12-21")') == {"tone": "info", "text": "10 hari lagi"}
    assert run('K.label("2027-01-31", "2026-12-21")') == {"tone": "ok", "text": "41 hari lagi"}
