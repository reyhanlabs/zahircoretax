"use strict";
/* Riwayat versi. Entri paling atas = versi yang sedang berjalan (tampil di menu samping dan halaman login).
   Setiap kali ada perubahan: tambah entri baru DI ATAS, naikkan angka versinya (x.y.z: fitur baru = y, perbaikan kecil = z). */
const CHANGELOG = [
  {v: "1.8.0", date: "2026-12-21", items: [
    "Laporan baru: Retur Pembelian. Menarik retur pembelian approved dari Zahir (REST API purchases_returns, hanya dibaca) dengan faktur asal dan status nota retur per retur.",
    "Ringkasan SPT mengurangi pajak masukan dengan retur pembelian yang disetujui penjual di Coretax, dan memeriksa retur yang belum diproses. Kalender Pajak ikut memeriksa langkah ini.",
    "Retur tanpa PPN otomatis berstatus Tidak perlu. Retur bernilai negatif di Zahir diberi peringatan.",
    "Belum ada XML retur pembelian: menunggu contoh Retur Faktur Masukan dari Coretax."]},
  {v: "1.7.0", date: "2026-12-21", items: [
    "Laporan baru: Retur Penjualan. Menarik retur penjualan approved dari Zahir (REST API sales_returns, hanya dibaca) lengkap dengan faktur asal dan nomor faktur pajaknya, untuk memantau nota retur dari pembeli dan persetujuan di Retur Pajak Keluaran.",
    "Ringkasan SPT mengurangi PPN keluaran dengan retur yang ditandai disetujui di Coretax, dan memeriksa retur yang belum diproses. Kalender Pajak ikut memeriksa langkah retur.",
    "Catatan: nota retur dibuat pembeli, jadi tidak ada file XML retur penjualan. Unduh CSV kini membaca pilihan status dengan benar."]},
  {v: "1.6.0", date: "2026-12-21", items: [
    "Menu baru: Kalender Pajak. Batas waktu terdekat (unggah faktur, setor dan lapor PPh, setor dan lapor PPN, SPT Tahunan) lengkap dengan sisa hari, dan pergeseran bila jatuh pada Sabtu, Minggu, atau hari libur yang Anda isi.",
    "Checklist per masa pajak: faktur lengkap, diunduh, bernomor, rekonsiliasi Coretax, Pajak Masukan, dan pembelian dicek otomatis dari data aplikasi; setor dan lapor ditandai manual. Tanda tersimpan di browser per perusahaan.",
    "Panduan, FAQ, dan Daftar fitur per menu dilengkapi."]},
  {v: "1.5.1", date: "2026-12-21", items: [
    "Cetak diperbaiki: isi halaman dicetak dari salinan terpisah, jadi preview cetak tidak lagi kosong dan tidak ada halaman kosong di akhir. Laporan memakai A4 landscape, Panduan A4 portrait.",
    "Diagnosa selisih jumlah faktur dengan Zahir: penjualan memberi catatan bila ada transaksi jenis lain atau faktur tanpa baris barang/jasa yang tidak ikut; pembelian menampilkan jumlah dibaca, status, dan rentang tanggal.",
    "Batas halaman penarikan faktur pembelian dinaikkan (sebelumnya 6.000 faktur); yang membatasi kini waktu server.",
    "Permintaan dengan isi JSON yang bukan objek kini ditolak dengan pesan jelas (400)."]},
  {v: "1.5.0", date: "2026-12-21", items: [
    "Laporan baru: Pembelian Zahir vs Pajak Masukan Coretax. Faktur pembelian approved ditarik dari Zahir (hanya dibaca) dan dicocokkan dengan file Pajak Masukan.",
    "Penarikan faktur pembelian kini berhenti sebelum batas waktu server dan memberi catatan, tidak lagi gagal tanpa hasil pada data yang banyak.",
    "Cetak laporan diperbaiki: kertas A4 landscape dengan huruf lebih kecil, sehingga tabel lebar (misalnya Lampiran A-2) tidak lagi kebesaran dan kepotong di sisi kanan.",
    "Panduan dilengkapi: semua laporan, Pembelian vs Pajak Masukan, Kirim nomor ke Zahir, dan tips cetak."]},
  {v: "1.4.0", date: "2026-12-20", items: [
    "Laporan → NSFP: tombol Kirim nomor ke Zahir. Nomor diperiksa dulu (17 digit, tidak ganda), ditampilkan sebagai preview, lalu dikirim per faktur setelah dikonfirmasi; hasilnya bisa diunduh (CSV).",
    "Pengiriman ke Zahir masih nonaktif sampai server diatur (ZAHIR_NSFP_FIELD)."]},
  {v: "1.3.5", date: "2026-12-20", items: [
    "Faktur valas: kolom Kurs di Pilih Transaksi dan catatan kurs di Cek & Lengkapi, supaya kurs bisa dicocokkan dengan kurs pajak KMK sebelum export."]},
  {v: "1.3.4", date: "2026-12-16", items: [
    "Data pembeli lewat Excel: setelah memilih file ada tombol Proses & terapkan data dan Batal. Data tidak lagi langsung diterapkan saat file dipilih."]},
  {v: "1.3.3", date: "2026-12-16", items: [
    "Default & Mapping: tab Data pembeli dan Cadangan dirapikan menjadi dua langkah (unduh, lalu unggah/pulihkan) dengan tombol pilih file yang rapi.",
    "Tombol Simpan pengaturan hanya tampil di tab yang memang memakainya."]},
  {v: "1.3.2", date: "2026-12-16", items: [
    "Panduan dirapikan: header satu baris, langkah bernomor, isi lebih lega, dan Daftar fitur per menu tampil sebagai kartu dua kolom."]},
  {v: "1.3.1", date: "2026-12-16", items: [
    "Panduan: tambahan langkah pecah XML (ZIP) dan isi pembeli lewat Excel.",
    "Panduan: bagian baru Daftar fitur per menu."]},
  {v: "1.3.0", date: "2026-12-16", items: [
    "Laporan baru: Rekonsiliasi dengan Coretax (cocokkan faktur Zahir dengan ekspor Coretax: belum ada, nilai PPN beda, belum bernomor, dibatalkan).",
    "Laporan baru: Ringkasan per masa pajak, lengkap dengan batas lapor SPT Masa PPN.",
    "Generate XML: bila faktur lebih banyak dari batas per file (bawaan 1.000), hasilnya dipecah otomatis ke beberapa file XML dalam satu ZIP. Batasnya bisa diubah di Default & Mapping.",
    "Default & Mapping → Data pembeli: unduh daftar pelanggan, isi di Excel, unggah kembali.",
    "Default & Mapping → Cadangan: unduh dan pulihkan semua isian perusahaan (tanpa kata sandi atau token).",
    "FAQ: kategori baru Pesan error Coretax, dan pertanyaan tambahan (total kini 75)."]},
  {v: "1.2.1", date: "2026-12-16", items: [
    "Perusahaan contoh (demo) langsung berisi NPWP, ID TKU, dan nilai default lengkap, jadi bisa langsung dicoba dari Pilih Transaksi."]},
  {v: "1.2.0", date: "2026-12-16", items: [
    "Panduan: bagian FAQ baru, 60 pertanyaan dalam 7 kategori.",
    "Data contoh (tombol demo) menjadi 50 faktur dengan 15 pelanggan, sebagian berbaris banyak, berdiskon, atau tanpa NPWP.",
    "Nomor versi tampil di menu samping dan halaman login, lengkap dengan riwayat perubahan."]},
  {v: "1.1.0", items: [
    "Login hanya server, email, dan kata sandi: client dibaca otomatis. Ada saran server yang pernah dipakai dan ikon lihat kata sandi.",
    "Daftar perusahaan: tanpa halaman, filter status, klik dua kali untuk membuka.",
    "Daftar Generate XML, Laporan, dan Simulasi Upload menampilkan semua baris dengan gulir di dalam kotak.",
    "Kolom Status ringkas di Pilih Transaksi, pencarian transaksi, dan label merah jumlah faktur siap/perlu dilengkapi.",
    "Latar belakang animasi atom."]},
  {v: "1.0.0", items: [
    "Rilis awal: login Zahir, Pilih Transaksi, Cek & Lengkapi, Default & Mapping, Generate XML dan Excel, Laporan, impor nomor faktur pajak.",
    "Simulasi Upload Coretax untuk mencoba file XML sebelum benar-benar diimpor.",
    "Panduan penggunaan dan Keterangan Faktur PK; NPWP/ID TKU default nol untuk pembeli tanpa identitas; deskripsi baris tanpa ZSQL."]}];
const VERSION = CHANGELOG[0].v;
