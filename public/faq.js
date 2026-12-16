"use strict";
/* Tanya jawab (FAQ) pengguna. [id, judul, [[pertanyaan, jawaban HTML], ...]]. Ubah teks di sini bila aplikasi berubah. */
const FAQ = [
  ["umum", "Umum & login", [
    ["Aplikasi ini untuk apa?", "<p>Membuat file <b>XML (atau Excel)</b> Faktur Pajak Keluaran sesuai format Coretax dari transaksi penjualan di Zahir ERP. Alurnya: pilih transaksi, cek dan lengkapi data, preview, lalu unduh file untuk diimpor ke Coretax.</p>"],
    ["Apakah aplikasi ini mengubah data di Zahir?", "<p><b>Tidak.</b> Data hanya dibaca. Semua koreksi hanya berlaku di aplikasi ini dan tidak dikirim balik ke Zahir.</p>"],
    ["Apakah aplikasi ini terhubung langsung ke Coretax atau DJP?", "<p>Tidak. Aplikasi ini hanya membuat file. Anda sendiri yang mengimpornya di Coretax (<b>e-Faktur → Pajak Keluaran → Impor Data</b>) dan menandatanganinya secara elektronik di sana.</p>"],
    ["Server mana yang bisa dipakai?", "<p>Server Zahir ERP dengan alamat berakhiran <b>zahirerp.com</b> atau <b>zahironline.com</b>, misalnya go.zahirerp.com. Server dengan alamat lain perlu didaftarkan oleh pengelola aplikasi.</p>"],
    ["Bagaimana cara login?", "<p>Isi <b>Server</b>, <b>Email</b>, dan <b>Kata sandi</b> akun Zahir Anda, lalu pilih perusahaan. Tidak ada isian lain. Nama server yang pernah dipakai muncul sebagai saran di kolom Server. Ikon mata di kolom kata sandi untuk melihat apa yang Anda ketik.</p>"],
    ["Apakah kata sandi saya disimpan?", "<p><b>Tidak pernah.</b> Yang diingat browser hanya alamat server dan email supaya tidak mengetik ulang.</p>"],
    ["Login ditolak padahal email dan kata sandi benar.", "<p>Cek penulisan alamat server (tanpa https:// juga bisa). Aplikasi membaca kunci akses (client) dari web server itu secara otomatis. Bila tetap ditolak, hubungi pengembang aplikasi dengan menyebut <b>nama servernya</b>. Jangan kirim kata sandi.</p>"],
    ["Sesi berakhir sendiri.", "<p>Itu normal bila token login Zahir sudah kedaluwarsa atau tab ditutup. Login ulang. Isian dan pengaturan Anda tetap ada.</p>"],
    ["Bagaimana cara membuka perusahaan dengan cepat?", "<p>Di daftar perusahaan, <b>klik dua kali</b> barisnya. Kotak cari dan filter status membantu bila perusahaannya banyak.</p>"]]],

  ["data", "Data yang diambil", [
    ["Transaksi apa saja yang diambil?", "<p>Semua <b>faktur penjualan yang sudah disetujui</b> pada periode yang Anda pilih. Aplikasi <b>tidak menyaring berdasarkan PPN</b>, jadi faktur tanpa PPN pun ikut tampil.</p>"],
    ["Kenapa ada faktur di Zahir yang tidak muncul?", "<p>Faktur <b>draft atau belum disetujui</b> tidak diambil karena belum boleh menjadi faktur pajak. Jumlahnya tertulis di bawah daftar. Setujui dulu di Zahir, lalu klik <b>Tampilkan</b> lagi.</p>"],
    ["Faktur terakhir di periode tidak muncul.", "<p>Seharusnya muncul: penyaringan tanggal memperhitungkan jam transaksi pada hari terakhir. Cek status persetujuannya dan pilihan <b>Status export</b> (Belum diexport / Sudah diexport / Semua).</p>"],
    ["Daftar kosong.", "<p>Cek tiga hal: periode, pilihan <b>Status export</b> (fakturnya mungkin sudah ditandai diexport), dan status persetujuan faktur di Zahir.</p>"],
    ["Data di Zahir sudah saya ubah, tetapi di sini belum berubah.", "<p>Klik <b>Tampilkan</b> untuk menarik data terbaru. Server aplikasi hanya menahan data sekitar 3 menit supaya penarikan ulang cepat.</p>"],
    ["Penarikan data lama.", "<p>Waktu tarik bergantung jumlah faktur dan kecepatan server Zahir. Tombol <b>Batal</b> tersedia selama menunggu. Perkecil periode (misalnya per minggu) bila terlalu lama.</p>"],
    ["Uraian di baris faktur (misalnya deskripsi jasa) tidak ikut.", "<p>Buka <b>Default &amp; Mapping → Deskripsi baris di Zahir</b> dan pastikan tidak memilih “Jangan dipakai”. Teks di baris faktur akan digabung ke nama barang/jasa. Aplikasi membacanya tanpa memerlukan akses ZSQL dari Anda.</p>"],
    ["Saya mengganti perusahaan, apakah pengaturan ikut?", "<p>Tidak. Setiap perusahaan punya pengaturan, koreksi, dan riwayat sendiri, jadi tidak tercampur.</p>"]]],

  ["pembeli", "Pembeli & identitas", [
    ["Data pembeli yang sudah saya lengkapi, apakah hilang di generate berikutnya?", "<p><b>Tidak.</b> Data pembeli disimpan <b>per pelanggan</b> di browser Anda, jadi semua faktur pelanggan itu, termasuk periode berikutnya, otomatis terisi. Yang disimpan: NPWP/NIK, jenis ID, nomor dokumen, IDTKU, nama, alamat, email, dan negara.</p>"],
    ["Data master pelanggan di Zahir sudah berisi NPWP dan alamat. Apakah otomatis terisi?", "<p>Ya. Isian dari Zahir dipakai lebih dulu, dan koreksi Anda di aplikasi ini menimpanya hanya untuk aplikasi ini. Aplikasi tidak mengosongkan data yang sudah ada di master.</p>"],
    ["Pembeli tidak punya NPWP. Apa yang diisi?", "<p>Pilih jenis identitas <b>NIK</b> lalu isi NIK-nya. Untuk paspor atau identitas lain, pilih jenisnya dan isi <b>Nomor dokumen</b>. Coretax tetap mewajibkan nomor dokumen untuk pembeli selain NPWP.</p>"],
    ["Apa itu NPWP 16 digit nol dan IDTKU 000000?", "<p>Itu aturan format Coretax untuk pembeli <b>selain NPWP</b>: kolom NPWP diisi 16 angka nol dan ID TKU pembeli diisi 000000. Aplikasi mengisinya otomatis. Pembeli ber-NPWP memakai NPWP 16 digit dan ID TKU 22 digit.</p>"],
    ["NPWP pembeli lama masih 15 digit.", "<p>Aplikasi menambahkan angka 0 di depan menjadi 16 digit. ID TKU 22 digit dibentuk dari NPWP ditambah 6 digit tempat usaha (000000 untuk pusat).</p>"],
    ["Kode negara apa yang dipakai?", "<p>3 huruf. Indonesia = <b>IDN</b> (IND adalah India).</p>"],
    ["Apakah aplikasi memeriksa NPWP atau NIK itu benar-benar terdaftar?", "<p>Tidak. Aplikasi hanya memeriksa <b>format</b> (jumlah digit, kolom wajib). Kebenaran data wajib pajak hanya bisa diperiksa DJP saat impor.</p>"],
    ["Bagaimana menghapus data pembeli yang salah isi?", "<p>Di Cek &amp; Lengkapi klik <b>Hapus koreksi</b>. Data kembali ke data Zahir.</p>"],
    ["Nama dan alamat pembeli ber-NPWP perlu diisi?", "<p>Coretax mengambilnya dari data NPWP, tetapi aplikasi ini tetap memintanya supaya file lengkap dan mudah dicek.</p>"]]],

  ["pajak", "Barang/jasa & PPN", [
    ["Kenapa tarif PPN default 12%, padahal yang dibayar pembeli 11%?", "<p>Untuk kode transaksi <b>04</b> (DPP nilai lain), PPN = 12% × (11/12 × DPP) = <b>11% efektif</b>. Karena itu tarif di file ditulis 12 dan jangan diubah. Lihat tab <b>Hitung PPN</b> di Keterangan Faktur PK.</p>"],
    ["Apa bedanya kode transaksi 04 dan 01?", "<p>04: DPP nilai lain, untuk barang bukan mewah dan jasa pada umumnya. 01: penyerahan lain yang PPN-nya dipungut penjual dengan DPP harga jual. Daftar kode 01 sampai 10 ada di <b>Panduan → Keterangan Faktur PK</b>.</p>"],
    ["Kode transaksi 07 atau 08 meminta keterangan tambahan dan cap fasilitas.", "<p>Wajib dipilih untuk dua kode itu (kode TD.005xx untuk keterangan tambahan, TD.011xx untuk cap fasilitas). Fakturnya baru berstatus siap setelah keduanya diisi.</p>"],
    ["Ada baris tanpa PPN di Zahir. Bagaimana?", "<p>Pilih di <b>Default &amp; Mapping → Baris tanpa PPN di Zahir</b>: <b>Tahan fakturnya</b>, <b>Jangan ikutkan barisnya</b>, atau <b>Tetap dikenai PPN</b>. Cukup diatur sekali.</p>"],
    ["Harga di faktur Zahir sudah termasuk PPN.", "<p>Di Default &amp; Mapping pilih <b>Harga jual di Zahir: Sudah termasuk PPN</b>. Aplikasi lalu menghitung harga sebelum PPN.</p>"],
    ["Angka diskon tidak sama dengan cetakan Zahir.", "<p>Cek <b>Cara hitung diskon</b> (persen atau nominal) di Default &amp; Mapping. Cocokkan satu faktur berdiskon dengan cetakan di Zahir sebelum export banyak.</p>"],
    ["Diskon total faktur, biaya lain, uang muka, dan retur bagaimana?", "<p>Hal-hal itu <b>belum dihitung</b> oleh aplikasi. Cocokkan angka DPP dan PPN dengan Zahir untuk faktur yang memakainya.</p>"],
    ["Jumlah barang punya banyak desimal.", "<p>Coretax membatasi jumlah maksimal 2 angka desimal. Ubah satuan atau jumlahnya di Zahir, lalu tarik ulang.</p>"],
    ["Bagaimana cara mengisi kode barang/jasa dan satuan?", "<p>Jenis (barang/jasa), kode, dan satuan diisi di Cek &amp; Lengkapi dan <b>diingat per nama barang/jasa</b>. Tab <b>Mapping satuan</b> di Default &amp; Mapping mengubah semua satuan sekaligus; pilihan “Otomatis” memakai kode dalam kurung. Kode barang/jasa 6 digit mengikuti daftar DJP; bila tidak ada yang cocok, 000000. Cocokkan dengan template resmi DJP.</p>"],
    ["Mata uang asing.", "<p>Kurs dari transaksi ikut dibaca dan ditampilkan di baris barang. Cocokkan nilai rupiahnya dengan Zahir untuk faktur valuta asing.</p>"]]],

  ["xml", "XML, impor & nomor seri", [
    ["Faktur apa yang ikut di file XML?", "<p>Faktur yang <b>tercentang dan sudah lengkap</b>. Yang belum lengkap tidak ikut. Label merah “Terpilih N: x siap, y perlu dilengkapi” menunjukkan jumlahnya.</p>"],
    ["Perbedaan Unduh XML dan Unduh Excel?", "<p><b>XML</b> diimpor langsung ke Coretax. <b>Excel</b> adalah template untuk converter Coretax.</p>"],
    ["Apa itu Preview XML?", "<p>Menampilkan isi file sebelum diunduh, supaya Anda bisa memeriksa tanpa membuka file.</p>"],
    ["Di mana nomor seri faktur pajak (NSFP)?", "<p>Tidak ada di file XML. Alurnya: <b>impor dulu, upload, lalu Coretax memberi nomor</b>. Bukan minta nomor lebih dulu.</p>"],
    ["Bagaimana membawa NSFP kembali ke aplikasi?", "<p>Di Coretax ekspor daftar Faktur Pajak Keluaran ke Excel atau CSV, lalu di <b>Laporan → Nomor faktur pajak (Coretax)</b> pilih file itu. Jangan mengubah dan menyimpan ulang file di Excel, karena nomor 17 digit bisa terpotong.</p>"],
    ["Kenapa faktur otomatis berstatus “Sudah diexport”?", "<p>Setiap unduhan menandai fakturnya, walaupun belum diimpor ke Coretax. Faktur yang sudah bernomor NSFP juga dianggap sudah diexport.</p>"],
    ["Impor di Coretax gagal. Apa yang dilakukan?", "<p>Perbaiki datanya sesuai pesan di Coretax, pilih <b>Status export: Semua</b>, centang faktur itu, lalu unduh lagi.</p>"],
    ["Apa gunanya Simulasi Upload?", "<p>Latihan: file XML diperiksa dengan aturan format Coretax dan Anda bisa mencoba alurnya (Monitoring XML, Upload Faktur, Konfirmasi Tanda Tangan) <b>tanpa mengirim apa pun ke DJP</b>. Cocok bila belum punya akses Coretax perusahaan.</p>"],
    ["Lolos simulasi berarti pasti diterima Coretax?", "<p><b>Tidak.</b> Simulasi memeriksa aturan format dan kolom wajib. Kebenaran NPWP/NIK dan data lain hanya bisa diperiksa DJP. Sebelum export banyak, impor 1–2 faktur dulu.</p>"],
    ["Nomor “SIM-…” di simulasi itu apa?", "<p>Nomor contoh dari simulasi. Itu <b>bukan</b> nomor faktur pajak.</p>"],
    ["Apakah format XML sudah sesuai DJP?", "<p>File disusun mengikuti template XML Faktur Pajak Keluaran DJP yang dipakai saat aplikasi dibuat. Bila DJP memperbarui template, hubungi pengembang. Uji impor 1–2 faktur dulu sebelum banyak.</p>"],
    ["Laporan apa saja yang ada?", "<p>Rekap PPN Keluaran, Detail per barang/jasa, Faktur belum siap, Riwayat export, dan Rekonsiliasi ERP vs export. Semua bisa <b>Unduh CSV</b> atau <b>Cetak / PDF</b>.</p>"],
    ["Apa itu Rekonsiliasi ERP vs export?", "<p>Membandingkan PPN sekarang di Zahir dengan PPN saat file diunduh, untuk menemukan faktur yang berubah setelah diexport.</p>"]]],

  ["simpan", "Penyimpanan & keamanan", [
    ["Apa yang disimpan aplikasi?", "<p>Hanya di <b>browser Anda</b>, per perusahaan: pengaturan Default &amp; Mapping, koreksi, riwayat export (50 terakhir), penanda sudah diexport, nomor faktur pajak hasil impor, alamat server dan email. Tidak ada database di aplikasi ini.</p>"],
    ["Apa yang hilang saat Keluar atau refresh?", "<p>Token login, daftar faktur yang ditarik beserta centangnya, dan hasil Simulasi Upload. Tarik ulang lewat <b>Tampilkan</b>. Pengaturan dan koreksi tetap ada.</p>"],
    ["Kapan pengaturan dan koreksi bisa hilang?", "<p>Saat Anda menghapus data situs browser, memakai jendela incognito, atau pindah browser/komputer. Tombol <b>Hapus koreksi</b> hanya menghapus koreksi satu faktur atau pelanggan.</p>"],
    ["Bisakah pengguna lain memakai pengaturan saya?", "<p>Tidak otomatis. Setiap orang atau komputer mengisi Default &amp; Mapping sendiri, dan riwayat export tidak dibagi. Hati-hati export ganda bila lebih dari satu orang memproses perusahaan yang sama.</p>"],
    ["Aman dipakai di komputer bersama?", "<p>Sebaiknya tidak menyimpan data perusahaan di sana. Klik <b>Keluar</b> dan bersihkan data situs setelah selesai.</p>"],
    ["Apakah data faktur disimpan di server aplikasi?", "<p>Hanya singgah di memori sekitar 3 menit untuk mempercepat penarikan ulang, tidak ditulis ke disk.</p>"],
    ["Apakah ada cara memindahkan isian ke komputer lain?", "<p>Belum ada fitur ekspor/impor pengaturan. Hubungi pengembang bila Anda membutuhkannya.</p>"]]],

  ["tips", "Tips tampilan", [
    ["Bagaimana mencari faktur tertentu?", "<p>Di Pilih Transaksi ketik di kotak <b>Cari</b> (nomor, pelanggan, barang, tanggal, atau nilai). <b>Pilih hanya hasil ini</b> mengosongkan pilihan faktur lain.</p>"],
    ["Bagaimana menampilkan lebih dari 100 baris?", "<p>Daftar transaksi memakai pilihan <b>Baris per halaman</b> (100 atau 200). Daftar lain (Generate XML, Laporan, Simulasi) menampilkan semua baris dan bisa digulir di dalam kotaknya.</p>"],
    ["Bagaimana mencetak panduan atau laporan?", "<p>Klik <b>Cetak / PDF</b>. Seluruh baris ikut tercetak.</p>"],
    ["Latar belakang bergerak mengganggu.", "<p>Animasi berhenti otomatis bila tab tidak aktif, dan menjadi diam bila perangkat Anda memakai pengaturan “kurangi gerakan”.</p>"]]],
];
