/* Kalender pajak: aturan batas waktu dan langkah per masa pajak. Murni perhitungan tanggal, tanpa akses jaringan.
   Dasar: PMK 81/2024 (setor PPh tgl 15, PPN akhir bulan berikutnya), batas lapor SPT Masa PPh tgl 20, PER-11/PJ/2025 (unggah faktur pajak tgl 20).
   Batas yang jatuh pada Sabtu, Minggu, atau hari libur nasional bergeser ke hari kerja berikutnya. Hari libur nasional tidak ditebak di sini:
   pengguna mengisinya sendiri di menu Kalender Pajak. Bila aturan berubah, ubah tabel TUGAS di bawah. */
const KAL = (() => {
  const pad = n => String(n).padStart(2, "0");
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;                 // m = 1..12
  const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const nextMonth = (y, m) => m === 12 ? [y + 1, 1] : [y, m + 1];
  const addMonths = (y, m, n) => { const t = y * 12 + (m - 1) + n; return [Math.floor(t / 12), t % 12 + 1]; };
  const parse = s => { const x = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(String(s || "")); return x ? [+x[1], +x[2], x[3] ? +x[3] : 1] : null; };
  const utc = s => { const [y, m, d] = parse(s); return Date.UTC(y, m - 1, d); };
  const DAY = 864e5;

  // hari libur tambahan: teks bebas berisi tanggal yyyy-mm-dd (dipisah koma, spasi, atau baris baru); yang tidak valid diabaikan
  const parseLibur = text => new Set(String(text || "").split(/[\s,;]+/).filter(t => /^\d{4}-\d{2}-\d{2}$/.test(t)
    && (d => d.getUTCFullYear() === +t.slice(0, 4) && d.getUTCMonth() + 1 === +t.slice(5, 7) && d.getUTCDate() === +t.slice(8))(new Date(utc(t)))));

  // majukan ke hari kerja berikutnya bila jatuh pada Sabtu, Minggu, atau hari libur
  function shift(dateIso, libur) {
    let t = utc(dateIso);
    const off = () => { const w = new Date(t).getUTCDay(); return w === 0 || w === 6 || (libur && libur.has(new Date(t).toISOString().slice(0, 10))); };
    while (off()) t += DAY;
    return new Date(t).toISOString().slice(0, 10);
  }

  // tugas per masa pajak. day: tanggal di bulan berikutnya, atau "akhir" = akhir bulan berikutnya. grup menentukan pengelompokan di tampilan.
  const TUGAS = [
    {id:"fp_upload", grup:"PPN Keluaran", label:"Unggah faktur pajak keluaran ke Coretax sampai disetujui", day:20, dasar:"PER-11/PJ/2025 Pasal 44"},
    {id:"ppn_setor", grup:"PPN", label:"Setor PPN kurang bayar (bila ada)", day:"akhir", dasar:"PMK 81/2024 Pasal 94"},
    {id:"ppn_lapor", grup:"PPN", label:"Lapor SPT Masa PPN", day:"akhir", dasar:"PMK 81/2024"},
    {id:"pph_setor", grup:"PPh", label:"Setor PPh masa (PPh 21/26, 22, 23, 4(2), 25)", day:15, dasar:"PMK 81/2024 Pasal 94"},
    {id:"pph_lapor", grup:"PPh", label:"Lapor SPT Masa PPh 21/26 dan PPh Unifikasi (e-Bupot)", day:20, dasar:"UU KUP: 20 hari setelah masa pajak berakhir"}
  ];

  // batas waktu semua tugas untuk satu masa pajak (y, m = bulan 1..12)
  function batas(y, m, libur) {
    const [ny, nm] = nextMonth(y, m), key = `${y}-${pad(m)}`;
    return TUGAS.map(t => {
      const asli = iso(ny, nm, t.day === "akhir" ? lastDay(ny, nm) : t.day);
      return {...t, masa: key, asli, tanggal: shift(asli, libur)};
    });
  }

  // SPT Tahunan PPh untuk tahun pajak y: OP paling lambat 31 Maret, Badan 30 April tahun berikutnya
  const tahunan = (y, libur) => [
    {id:"spt_op", grup:"SPT Tahunan", masa:String(y), label:`SPT Tahunan PPh Orang Pribadi TP ${y}`, asli:iso(y + 1, 3, 31), dasar:"UU KUP Pasal 3"},
    {id:"spt_badan", grup:"SPT Tahunan", masa:String(y), label:`SPT Tahunan PPh Badan TP ${y}`, asli:iso(y + 1, 4, 30), dasar:"UU KUP Pasal 3"}
  ].map(t => ({...t, tanggal: shift(t.asli, libur)}));

  // sisa hari dari today ke tanggal (negatif = lewat)
  const sisa = (tanggal, today) => Math.round((utc(tanggal) - utc(today)) / DAY);

  // batas yang dekat dengan hari ini: masa 5 bulan terakhir dan SPT Tahunan, dari 45 hari lalu sampai 75 hari ke depan, urut tanggal
  function terdekat(today, libur, lewat = 45, depan = 75) {
    const [y, m] = parse(today), out = [];
    for (let i = -5; i <= 0; i++) { const [yy, mm] = addMonths(y, m, i); out.push(...batas(yy, mm, libur)); }
    for (const yy of [y - 1, y]) out.push(...tahunan(yy, libur));
    return out.filter(t => sisa(t.tanggal, today) >= -lewat && sisa(t.tanggal, today) <= depan).sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.id.localeCompare(b.id));
  }

  // label status satu batas: {tone, text}
  function label(tanggal, today) {
    const d = sisa(tanggal, today);
    return d < 0 ? {tone:"bad", text:`Terlambat ${-d} hari`} : d === 0 ? {tone:"bad", text:"Hari ini"} : d <= 7 ? {tone:"bad", text:`${d} hari lagi`} : d <= 14 ? {tone:"info", text:`${d} hari lagi`} : {tone:"ok", text:`${d} hari lagi`};
  }

  return {TUGAS, batas, tahunan, terdekat, label, sisa, shift, parseLibur, nextMonth, addMonths, parse, pad};
})();
if (typeof module !== "undefined") module.exports = KAL;
