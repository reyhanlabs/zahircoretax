"use strict";
/* Riwayat versi. Entri paling atas = versi yang sedang berjalan (tampil di menu samping dan halaman login).
   Setiap kali ada perubahan: tambah entri baru DI ATAS, naikkan angka versinya (x.y.z: fitur baru = y, perbaikan kecil = z). */
const CHANGELOG = [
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
