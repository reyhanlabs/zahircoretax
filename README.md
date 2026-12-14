# Zahir ERP - Coretax

Aplikasi web untuk membuat file Faktur Pajak Keluaran (XML dan Excel template) dari data penjualan Zahir Online.
Alur: login → pilih perusahaan → pilih data → cek & lengkapi → preview XML → unduh.

## Jalankan di komputer sendiri

    pip install -r requirements.txt
    python app.py            # buka http://127.0.0.1:5000

Tombol "Coba dengan data contoh" bisa dipakai tanpa akun Zahir (data fiktif).
Untuk login ke Zahir, set environment variable `ZAHIR_CLIENT_B64` lebih dulu (lihat `.env.example`).
File `.env` tidak dibaca otomatis; set variabelnya di terminal atau di dashboard Vercel.

## Deploy ke Vercel

1. Buat repo GitHub **private**, push folder ini.
2. Vercel → Add New Project → pilih repo.
3. Isi Environment Variables: `ZAHIR_CLIENT_B64`, `ZAHIR_GO_CLIENT_B64` (bila perlu), `DEMO_MODE=0` untuk produksi.
4. Pemakaian komersial memerlukan paket Pro; paket Hobby hanya untuk non-komersial.

## Struktur

| File | Isi |
|---|---|
| `core.py` | Login, query zsql, pembuat XML/Excel (diturunkan dari CoreBridge) |
| `rules.py` | Koreksi user, hitung DPP/PPN, validasi per faktur |
| `app.py` | API Flask |
| `public/` | Tampilan |
| `tests/` | `python -m pytest -q` (server Zahir ditiru) |

## Wajib dicek sebelum dipakai untuk pelaporan

- Belum pernah dicoba dengan akun Zahir asli.
- XML belum dicoba diimpor ke Coretax.
- **Diskon:** belum dipastikan apakah angka diskon di Zahir berupa persen, rupiah per baris, atau per satuan.
  Cocokkan satu faktur berdiskon dengan Zahir, lalu pilih di Default & Mapping.
  Selama belum dipilih, faktur berdiskon tidak bisa diexport.
- Satuan diambil dari tabel `unit` Zahir (`itemsale.unit_id`) lalu dipetakan di Default & Mapping; yang tidak dikenali jadi `UM.0033`. Belum diuji ke database asli.
- Barang atau jasa ditentukan dari ada tidaknya `product_id`.

## Batasan versi ini

- Hanya Faktur Penjualan (Keluaran). Retur belum ada.
- Data tarikan ditahan maksimal 3 menit di memori function supaya menyimpan koreksi tidak menarik ulang.
- Default, koreksi, mapping, dan riwayat export tersimpan di browser (localStorage), belum dibagi antar komputer.
  Firebase belum dipakai.
- Diagnosa data, filter pelanggan, dan unggah kode referensi dari CoreBridge belum dipindahkan.
