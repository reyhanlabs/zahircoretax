"""Data contoh (fiktif) untuk mencoba aplikasi tanpa akun Zahir."""
TOKEN = "demo"
SLUG = "contoh.demo"
COMPANIES = [{"name": "PT Contoh Sejahtera", "slug": SLUG, "version": "Demo", "edition": "", "expired": "2027-12-31", "status": "Active"}]
_BUYERS = [("PT Pelanggan Satu", "0012345678901000", 10, 1200000, 0, "A", "Kertas A4"),
           ("CV Pelanggan Dua", "0023456789012000", 5, 1200000, 0, "A", "Toner printer"),
           ("PT Pelanggan Tiga", "0000000000000000", 2, 1200000, 0, "A", "Map arsip"),
           ("Toko Pelanggan Empat", "0034567890123000", 1, 1200000, 10, "B", "Jasa pemasangan"),
           ("PT Pelanggan Lima", "0045678901234000", 15, 1200000, 0, "A", "Kursi kantor")]


def fetch(f):
    fak, det = [], []
    month = f["d1"][:7]
    for i, (name, npwp, qty, price, disc, opt, item) in enumerate(_BUYERS, 1):
        day = f"{month[5:]}/{10 + i:02d}/{month[:4]}"
        ok = set(npwp) != {"0"}
        fak.append({"BARIS": i, "_id": f"demo-{month}-{i}", "_cust": f"demo-cust-{i}", "Tanggal Faktur": day, "Jenis Faktur": "Normal",
                    "Kode Transaksi": (f.get("kode_trx") or "04"), "Keterangan Tambahan": f.get("ket_tambahan") or "",
                    "Dokumen Pendukung": "", "Period Dok Pendukung": "", "Referensi": f"INV-{i:03d}", "Cap Fasilitas": f.get("cap_fasilitas") or "",
                    "ID TKU Penjual": "", "NPWP/NIK Pembeli": npwp, "Jenis ID Pembeli": "TIN" if ok else "Other ID",
                    "Negara Pembeli": "IDN", "Nomor Dokumen": "", "Nama Pembeli": name, "Alamat Pembeli": f"Jl. Contoh No. {i}, Jakarta",
                    "Email Pembeli": "", "ID TKU Pembeli": npwp + "000000"})
        unit = {"Kertas A4": "Rim", "Toner printer": "Pcs", "Map arsip": "Pcs", "Jasa pemasangan": "Kegiatan", "Kursi kantor": "Unit"}[item]
        det.append({"Baris": i, "Satuan Zahir": unit, "Barang/Jasa": opt, "Kode Barang Jasa": f.get("kode_a" if opt == "A" else "kode_b") or "000000",
                    "Nama Barang Jasa": item, "Nama Satuan Ukur": "UM.0033", "Harga Satuan": price, "Jumlah Barang Jasa": qty,
                    "Total Diskon": disc, "Tarif PPnBM": 0, "PPnBM": 0, "_teks": ""})
    return fak, det
