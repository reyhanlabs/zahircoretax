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
4. Client dibaca otomatis dari javascript web server itu sendiri (hanya dikirim balik ke server yang sama), jadi URL apa pun biasanya langsung bisa login. Bila gagal dibaca, atau server klien memakai client sendiri: user bisa mengisi **Client header** di halaman login (tanpa env, tanpa redeploy).
   Bila ingin diisi terpusat, pakai satu env `ZAHIR_CLIENTS`, satu baris per server, lalu redeploy.

       demo.zahirerp.com=<client header server itu>
       erp.nama-klien.com=<client header server itu>

   Domain di luar `ALLOWED_SERVERS` bisa dipakai bila user mengisi Client header (atau host-nya ada di `ZAHIR_CLIENTS`);
   client bawaan dari env tidak pernah dikirim ke sana. Server harus HTTPS, memakai nama domain, dan beralamat publik.
5. Pemakaian komersial memerlukan paket Pro; paket Hobby hanya untuk non-komersial.

## Struktur


| File | Isi |
|---|---|
| `core.py` | Login, query zsql, pembuat XML/Excel (diturunkan dari CoreBridge) |
| `rules.py` | Koreksi user, hitung DPP/PPN, validasi per faktur |
| `simulate.py` | Pemeriksa XML untuk menu Simulasi Upload |
| `app.py` | API Flask |
| `public/` | Tampilan |
| `tests/` | `python -m pytest -q` (server Zahir ditiru) |

## Wajib dicek sebelum dipakai untuk pelaporan

- XML belum dicoba diimpor ke Coretax.
- Cocokkan beberapa faktur dengan cetakan Zahir: biasa, berdiskon, dari surat jalan, satuan bertingkat, valas, dan tanpa pajak.
- Query mengikuti struktur tabel Zahir Online (`g_jurnal.status`, `sales.nilaikurs`, `itemsale.parent_id/jumlahf1/hargaf1`,
  `items_taxes`, `tax.persentase`) dan sudah diuji di PostgreSQL dengan tabel tiruan, belum dengan database asli.
- Diskon dianggap persen (bisa diubah di Default & Mapping). Harga dianggap belum termasuk PPN (bisa diubah).
- Belum dihitung: diskon atas total faktur, biaya lain, uang muka, retur.
- Barang atau jasa ditentukan dari ada tidaknya `product_id`.

## Batasan versi ini

- Hanya Faktur Penjualan (Keluaran). Retur belum ada.
- Data tarikan ditahan maksimal 3 menit di memori function supaya menyimpan koreksi tidak menarik ulang.
- Default, koreksi, mapping, dan riwayat export tersimpan di browser (localStorage), belum dibagi antar komputer.
  Firebase belum dipakai.
- Diagnosa data, filter pelanggan, dan unggah kode referensi dari CoreBridge belum dipindahkan.

## Versi

Nomor versi tampil di pojok kiri bawah menu dan di halaman login. Daftar perubahan ada di **Panduan → Riwayat versi**. Sumbernya satu file, `public/changelog.js`: setiap rilis, tambahkan entri baru di paling atas (fitur baru menaikkan angka tengah, perbaikan kecil angka terakhir).

## Fitur tambahan (1.3.0)

- `nsfp.py` kini juga membaca kolom DPP/PPN dan semua baris ekspor Coretax (untuk Laporan → Rekonsiliasi dengan Coretax).
- `buyers.py`: daftar pembeli ke/dari Excel (`/api/buyers/xlsx`, `/api/buyers/read`).
- `/api/export/xml` menerima `max` (faktur per file); bila faktur lebih banyak, hasilnya ZIP berisi beberapa XML.
- Cadangan pengaturan dibuat di browser (tanpa server), isinya hanya data perusahaan yang dibuka.
