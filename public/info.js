"use strict";
/* Keterangan Faktur Pajak Keluaran: ringkasan untuk pengguna. Bukan salinan dokumen DJP. */
const INFO_TRX = [
  ["01", "Penyerahan yang PPN-nya dipungut penjual dan tidak masuk kode 02 sampai 10. Contoh: barang mewah dengan DPP harga jual."],
  ["02", "Penyerahan ke instansi pemerintah sebagai pemungut PPN."],
  ["03", "Penyerahan ke pemungut PPN selain instansi pemerintah."],
  ["04", "DPP nilai lain, untuk barang bukan mewah dan jasa pada umumnya. PPN = 12% x (11/12 x harga setelah diskon), sama dengan 11% efektif."],
  ["05", "PPN dengan besaran tertentu."],
  ["06", "Penjualan ke turis asing oleh toko retail peserta pengembalian PPN."],
  ["07", "PPN tidak dipungut atau ditanggung pemerintah. Wajib keterangan tambahan dan cap fasilitas."],
  ["08", "PPN dibebaskan. Wajib keterangan tambahan dan cap fasilitas."],
  ["09", "Penjualan aktiva yang semula tidak untuk diperjualbelikan (Pasal 16D)."],
  ["10", "Penyerahan lain di luar 01 sampai 09, misalnya dengan tarif selain tarif umum."]];
// [kolom, elemen XML, wajib, cara mengisi]
const INFO_HEADER = [
  ["Tanggal faktur", "TaxInvoiceDate", "Ya", "Tanggal transaksi. Di file XML ditulis TTTT-BB-HH."],
  ["Jenis faktur", "TaxInvoiceOpt", "Ya", "Normal."],
  ["Kode transaksi", "TrxCode", "Ya", "01 sampai 10, lihat daftar kode."],
  ["Keterangan tambahan", "AddInfo", "Kode 07/08", "Kode TD.005xx. Kosong untuk kode lain."],
  ["Cap fasilitas", "FacilityStamp", "Kode 07/08", "Kode TD.011xx. Kosong untuk kode lain."],
  ["Dokumen pendukung", "CustomDoc", "Tidak", "Nomor dokumen fasilitas, misalnya nomor aju Bea Cukai."],
  ["Periode dokumen", "CustomDocMonthYear", "Tidak", "Bulan dan tahun dokumen pendukung, format BBTTTT."],
  ["Referensi", "RefDesc", "Tidak", "Nomor faktur penjualan di Zahir."],
  ["NPWP penjual", "TIN", "Ya", "16 digit."],
  ["ID TKU penjual", "SellerIDTKU", "Ya", "22 digit: NPWP + 6 digit tempat usaha. Pusat memakai 000000."],
  ["Jenis identitas pembeli", "BuyerDocument", "Ya", "TIN (NPWP), National ID (NIK), Passport, atau Other ID."],
  ["NPWP pembeli", "BuyerTin", "Ya", "16 digit. Untuk identitas selain TIN diisi 16 angka nol."],
  ["Nomor dokumen pembeli", "BuyerDocumentNumber", "Selain TIN", "NIK, nomor paspor, atau nomor identitas lain."],
  ["ID TKU pembeli", "BuyerIDTKU", "Ya", "22 digit untuk TIN. Selain TIN diisi 000000."],
  ["Kode negara", "BuyerCountry", "Ya", "3 huruf. Indonesia = IDN."],
  ["Nama pembeli", "BuyerName", "Selain TIN/Paspor", "Untuk pembeli ber-NPWP, Coretax mengambilnya dari data NPWP. Aplikasi ini tetap memintanya."],
  ["Alamat pembeli", "BuyerAdress", "Selain TIN", "Sama seperti nama pembeli."],
  ["Email pembeli", "BuyerEmail", "Tidak", "Alamat email pembeli."]];
const INFO_ITEM = [
  ["Barang/jasa", "Opt", "Ya", "A = barang, B = jasa."],
  ["Kode barang/jasa", "Code", "Ya", "6 digit sesuai daftar DJP. Pakai 000000 bila tidak ada yang mendekati."],
  ["Nama barang/jasa", "Name", "Ya", "Nama yang diserahkan."],
  ["Satuan ukur", "Unit", "Ya", "Kode UM.xxxx."],
  ["Harga satuan", "Price", "Ya", "Harga sebelum PPN, maksimal 2 desimal."],
  ["Jumlah", "Qty", "Ya", "Maksimal 2 desimal."],
  ["Diskon", "TotalDiscount", "Ya", "Total diskon baris. Isi 0 bila tidak ada."],
  ["DPP", "TaxBase", "Ya", "Harga sebelum PPN x jumlah - diskon."],
  ["DPP nilai lain", "OtherTaxBase", "Ya", "Kode 04: 11/12 x DPP. Selain nilai lain: sama dengan DPP."],
  ["Tarif PPN", "VATRate", "Ya", "Ditulis 12. Pada kode 04 yang dibayar pembeli efektifnya 11%, lihat tab Hitung PPN."],
  ["PPN", "VAT", "Ya", "Tarif x DPP nilai lain."],
  ["Tarif PPnBM", "STLGRate", "Ya", "Hanya barang mewah. Selain itu 0."],
  ["PPnBM", "STLG", "Ya", "Hanya barang mewah. Selain itu 0."]];

function infoView() {
  const refs = (map, trx) => table([["Kode"], ["Keterangan"]], (map[trx] || []).map(([c, n]) => [esc(c), esc(n)]));
  const fields = rows => table([["Kolom"], ["Elemen XML"], ["Wajib"], ["Cara mengisi"]], rows.map(r => r.map(esc)));
  const cards = [
    ["isi", "Isi &amp; nomor faktur", `<p>Menurut PER-11/PJ/2025, faktur pajak memuat paling sedikit:</p><ul>
      <li>Nama, alamat, dan NPWP penjual.</li><li>Identitas pembeli.</li>
      <li>Jenis barang atau jasa, harga jual atau penggantian, dan potongan harga.</li>
      <li>PPN dan PPnBM yang dipungut.</li><li>Kode, nomor seri, dan tanggal faktur.</li><li>Nama dan tanda tangan yang berhak.</li></ul>
      <p>Nomor faktur pajak 17 digit diberikan Coretax: <b>2 digit kode transaksi</b>, <b>2 digit status</b> (00 normal, 01 dan seterusnya pengganti), <b>2 digit tahun</b>, <b>11 digit nomor urut</b>.</p>
      <p>Faktur wajib di-upload dan disetujui DJP paling lambat <b>tanggal 20 bulan berikutnya</b>. Impor XML baru menghasilkan draft.</p>`],
    ["hitung", "Hitung PPN", `<p>Tarif resmi PPN <b>12%</b>. Untuk barang dan jasa yang bukan barang mewah, pajaknya dikenakan atas <b>DPP nilai lain</b> (11/12 dari harga), sehingga yang dibayar pembeli <b>efektif 11%</b> (PMK 131/2024).</p>
      <p>Contoh harga Rp1.000.000, belum termasuk PPN:</p>
      ${table([["Kolom"], ["Barang/jasa biasa (kode 04)", "r"], ["Barang mewah (kode 01)", "r"]], [["DPP", "1.000.000", "1.000.000"], ["DPP nilai lain", "916.667", "1.000.000"], ["Tarif PPN di faktur", "12%", "12%"], ["PPN", "110.000", "120.000"]])}
      <p><b>Tarif di Default &amp; Mapping biarkan 12.</b> Bila diganti 11 pada kode 04, PPN menjadi terlalu kecil.</p>`],
    ["kode", "Kode transaksi", `${table([["Kode"], ["Dipakai untuk"]], INFO_TRX.map(([c, n]) => [c, esc(n)]))}
      <p><b>Bila lebih dari satu kode cocok</b>, periksa berurutan: fasilitas (07/08), pembeli pemungut PPN (02/03), turis asing atau tarif lain (06/10), aktiva Pasal 16D (09), baru 04, 05, atau 01.</p>`],
    ["fasilitas", "Kode 07 &amp; 08", ["07", "08"].map(t => `
      <details><summary>Keterangan tambahan kode ${t}</summary>${refs(S.cfg.ket, t)}</details>
      <details><summary>Cap fasilitas kode ${t}</summary>${refs(S.cfg.cap, t)}</details>`).join("")],
    ["faktur", "Kolom faktur", fields(INFO_HEADER.slice(0, 10))],
    ["pembeli", "Kolom pembeli", fields(INFO_HEADER.slice(10))],
    ["barang", "Kolom barang/jasa", fields(INFO_ITEM)]];
  return `<div class="stack guide">
    <div class="card stack"><div class="between"><h1>Keterangan Faktur Pajak Keluaran</h1><button class="btn o s noprint" id="print">Cetak / PDF</button></div>
      <div class="note">Ringkasan, bukan salinan dokumen resmi (disusun dari PER-11/PJ/2025, PMK 131/2024, dan format XML DJP). Untuk kepastian, lihat
        <a href="https://pajak.go.id/id/kenali-coretax/spt-tahunan/template-xml" target="_blank" rel="noopener">halaman template DJP</a> atau hubungi Kring Pajak 1500200.</div></div>
    ${tabs("info", cards.map(([id, title, body]) => [id, title, `<div class="card stack"><h2>${title}</h2>${body}</div>`]))}</div>`;
}
