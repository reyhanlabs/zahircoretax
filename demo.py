"""Data contoh (fiktif) untuk mencoba aplikasi tanpa akun Zahir."""
TOKEN = "demo"
SLUG = "contoh.demo"
COMPANIES = [{"name": "PT Contoh Sejahtera", "slug": SLUG, "version": "Demo", "edition": "", "expired": "2027-12-31", "status": "Active"}]
_BUYERS = [("PT Pelanggan Satu", "0012345678901000", 10, 1200000, 0, "A", "Kertas A4"),
           ("CV Pelanggan Dua", "0023456789012000", 5, 1200000, 0, "A", "Toner printer"),
           ("PT Pelanggan Tiga", "0000000000000000", 2, 1200000, 0, "A", "Map arsip"),
           ("Toko Pelanggan Empat", "0034567890123000", 1, 1200000, 10, "B", "Jasa pemasangan"),
           ("PT Pelanggan Lima", "0045678901234000", 15, 1200000, 0, "A", "Kursi kantor")]
# pelanggan tambahan (nomor 6 dst); NPWP nol = pembeli tanpa NPWP, sengaja ada supaya status "perlu dilengkapi" terlihat
_MORE = [("CV Mitra Abadi", "0056789012345000"), ("PT Sinar Makmur", "0067890123456000"), ("Koperasi Maju Bersama", "0000000000000000"),
         ("UD Sumber Rejeki", "0078901234567000"), ("PT Nusantara Teknik", "0089012345678000"), ("Toko Budi Santoso", "0000000000000000"),
         ("CV Karya Mandiri", "0090123456789000"), ("PT Bintang Logistik", "0101234567890000"), ("Yayasan Pendidikan Harapan", "0112345678901000"),
         ("PT Cakrawala Digital", "0123456789012000")]
# barang/jasa: (nama, A=barang B=jasa, satuan Zahir, harga)
_ITEMS = [("Kertas A4", "A", "Rim", 55000), ("Toner printer", "A", "Pcs", 850000), ("Map arsip", "A", "Pcs", 12000), ("Kursi kantor", "A", "Unit", 1200000),
          ("Meja kerja", "A", "Unit", 2400000), ("Tinta printer", "A", "Botol", 95000), ("Jasa pemasangan", "B", "Kegiatan", 1200000),
          ("Jasa konsultasi", "B", "Jam", 750000), ("Jasa perawatan AC", "B", "Kegiatan", 450000), ("Lisensi aplikasi", "B", "Bulan", 3000000)]
_UNIT = {n: u for n, _, u, _ in _ITEMS}





def fetch(f):
    fak, det = [], []
    month = f["d1"][:7]
    buyers = [(b[0], b[1]) for b in _BUYERS] + _MORE
    for i in range(1, 51):
        if i <= len(_BUYERS):       # 5 faktur pertama tetap seperti semula
            name, npwp, qty, price, disc, opt, item = _BUYERS[i - 1]
            lines, cust, day_no = [(item, opt, qty, price, disc)], i, 10 + i
        else:                       # sisanya bervariasi: 1 sampai 3 baris, sebagian berdiskon, hari berurutan 16..28
            cust = (i - 1) % len(buyers) + 1
            name, npwp = buyers[cust - 1]
            day_no = 16 + (i - 6) * 13 // 45
            lines = []
            for k in range(1 + i % 3):
                it, opt, _u, price = _ITEMS[(i * 3 + k * 4) % len(_ITEMS)]
                lines.append((it, opt, 1 + (i * 7 + k * 5) % 12, price, 10 if (i + k) % 7 == 0 else 0))
        day = f"{month[5:]}/{day_no:02d}/{month[:4]}"
        ok = set(npwp) != {"0"}
        fak.append({"BARIS": i, "_id": f"demo-{month}-{i}", "_cust": f"demo-cust-{cust}", "Tanggal Faktur": day, "Jenis Faktur": "Normal",
                    "Kode Transaksi": (f.get("kode_trx") or "04"), "Keterangan Tambahan": f.get("ket_tambahan") or "",
                    "Dokumen Pendukung": "", "Period Dok Pendukung": "", "Referensi": f"INV-{i:03d}", "Cap Fasilitas": f.get("cap_fasilitas") or "",
                    "ID TKU Penjual": "", "NPWP/NIK Pembeli": npwp, "Jenis ID Pembeli": "TIN" if ok else "Other ID",
                    "Negara Pembeli": "IDN", "Nomor Dokumen": "", "Nama Pembeli": name, "Alamat Pembeli": f"Jl. Contoh No. {cust}, Jakarta",
                    "Email Pembeli": "", "ID TKU Pembeli": npwp + "000000"})
        for item, opt, qty, price, disc in lines:
            det.append({"Baris": i, "Satuan Zahir": _UNIT.get(item, "Pcs"), "Barang/Jasa": opt, "Kode Barang Jasa": f.get("kode_a" if opt == "A" else "kode_b") or "000000",
                        "Nama Barang Jasa": item, "Nama Satuan Ukur": "UM.0033", "Harga Satuan": price, "Jumlah Barang Jasa": qty,
                        "Total Diskon": disc, "Tarif PPnBM": 0, "PPnBM": 0, "_teks": ""})
    return fak, det


# faktur pembelian contoh (untuk laporan Pembelian Zahir vs Pajak Masukan Coretax): (hari, pemasok, DPP, PPN)
_PURCHASES = [(3, "PT Sumber Kertas Utama", 15000000, 1650000), (5, "CV Mitra Alat Tulis", 8000000, 880000), (9, "PT Logistik Cepat", 6000000, 660000),
              (12, "UD Percetakan Jaya", 2500000, 275000), (18, "Toko Komputer Nusa", 7000000, 770000), (27, "CV Listrik Mandiri", 4000000, 440000),
              (30, "PT Jasa Konsultan Pajak", 11000000, 1320000),          # PPN sama dengan Coretax, DPP beda
              (20, "PT Konsultan Kantor Prima", 3000000, 330000),          # tidak ada di Coretax
              (15, "General Vendor", 2500000, 0)]                          # tanpa PPN

_RETURNS = [(8, "PT Maju Bersama", 3, 499000, 54890), (15, "CV Sinar Abadi", 7, 1200000, 132000), (22, "Toko Sumber Rejeki", 12, 350000, 38500)]


def returns(d1, d2):
    """Retur penjualan demo: faktur asal memakai nomor Referensi demo (INV-xxx), jadi nomor faktur pajaknya bisa ditelusuri."""
    month = d1[:7]
    rows = [{"id": f"demo-rt-{i}", "nomor": f"SRT{i:06d}", "tanggal": f"{month}-{day:02d}", "kode": "DEMO", "nama": nama, "status": "approved",
             "mata_uang": "IDR", "kurs": 1.0, "dpp": float(dpp), "ppn": float(ppn), "total": float(dpp + ppn),
             "asal_id": f"demo-asal-{inv}", "asal_nomor": f"INV-{inv:03d}", "asal_tanggal": f"{month}-{max(1, day - 7):02d}", "asal_ket": "Sales Invoice"}
            for i, (day, nama, inv, dpp, ppn) in enumerate(_RETURNS, 1)]
    rows = [r for r in rows if d1 <= r["tanggal"] <= d2]
    return {"rows": rows, "skipped": {"belum_approved": 1, "di_luar_periode": 0}, "notes": [], "pages": 1,
            "diag": {"dibaca": len(rows) + 1, "per_halaman": len(rows) + 1, "total_server": len(rows) + 1, "status": {"approved": len(rows), "draft": 1},
                     "tanggal_awal": f"{month}-02", "tanggal_akhir": f"{month}-28"}}


_PURCHASE_RETURNS = [(6, "PT Sumber Bahan", 250000, 27500), (19, "CV Logam Jaya", 80000, 0)]


def purchase_returns(d1, d2):
    """Retur pembelian demo: satu ber-PPN dan satu tanpa PPN (otomatis 'Tidak perlu')."""
    month = d1[:7]
    rows = [{"id": f"demo-prt-{i}", "nomor": f"PRT{i:06d}", "tanggal": f"{month}-{day:02d}", "kode": "VNDR", "nama": nama, "status": "approved",
             "mata_uang": "IDR", "kurs": 1.0, "dpp": float(dpp), "ppn": float(ppn), "total": float(dpp + ppn),
             "asal_id": f"demo-pasal-{i}", "asal_nomor": f"PJ{i:06d}", "asal_tanggal": f"{month}-{max(1, day - 4):02d}", "asal_ket": "Purchase Invoice"}
            for i, (day, nama, dpp, ppn) in enumerate(_PURCHASE_RETURNS, 1)]
    rows = [r for r in rows if d1 <= r["tanggal"] <= d2]
    return {"rows": rows, "skipped": {"belum_approved": 0, "di_luar_periode": 0}, "notes": [], "pages": 1,
            "diag": {"dibaca": len(rows), "per_halaman": len(rows), "total_server": len(rows), "status": {"approved": len(rows)},
                     "tanggal_awal": f"{month}-02", "tanggal_akhir": f"{month}-28"}}


def purchases(d1, d2):
    month = d1[:7]
    rows = [{"id": f"demo-pj-{i}", "nomor": f"PJ{i:06d}", "tanggal": f"{month}-{day:02d}", "kode": "VNDR", "nama": nama, "status": "approved",
             "mata_uang": "IDR", "kurs": 1.0, "dpp": float(dpp), "ppn": float(ppn), "total": float(dpp + ppn)}
            for i, (day, nama, dpp, ppn) in enumerate(_PURCHASES, 1)]
    rows = [r for r in rows if d1 <= r["tanggal"] <= d2]
    return {"rows": rows, "skipped": {"belum_approved": 1, "di_luar_periode": 0}, "notes": [], "pages": 1,
            "diag": {"dibaca": 10, "per_halaman": 10, "total_server": 10, "status": {"approved": 9, "draft": 1}, "tanggal_awal": f"{month}-02", "tanggal_akhir": f"{month}-28"}}
