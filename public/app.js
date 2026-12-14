"use strict";
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const nf = new Intl.NumberFormat("id-ID", {maximumFractionDigits: 2});
const money = v => nf.format(v || 0);
const sum = (rows, k) => rows.reduce((a, r) => a + (+r[k] || 0), 0);
const store = {
  get(k, d) { try { const v = localStorage.getItem("zec_" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("zec_" + k, JSON.stringify(v)); } catch { toast("Browser menolak menyimpan data lokal.", true); } }
};
const UNITS = [["0018","Unit"],["0021","Piece"],["0019","Set"],["0022","Boks"],["0037","Karton"],["0017","Lusin"],["0020","Lembar"],["0003","Kilogram"],["0004","Gram"],["0001","Metrik Ton"],["0002","Wet Ton"],["0005","Karat"],["0007","Liter"],["0006","Kiloliter"],["0008","Barrel"],["0009","MMBTU"],["0010","Ampere"],["0011","Sentimeter Kubik"],["0012","Meter Persegi"],["0013","Meter"],["0014","Inci"],["0015","Sentimeter"],["0016","Yard"],["0036","Drum"],["0023","Tahun"],["0024","Bulan"],["0025","Minggu"],["0026","Hari"],["0027","Jam"],["0028","Menit"],["0030","Kegiatan"],["0033","Lainnya"]].map(([c, n]) => ["UM." + c, n]);
const DEFAULTS = {npwp:"", tku:"", kode_trx:"04", kode_a:"000000", kode_b:"000000", vat_rate:12, dpp_lain_codes:["04"], discount_mode:"", ket:"", cap:"", unit_map:{}};

const S = {cfg:null, token:"", server:"", user:{}, companies:[], slug:"", company:"", view:"data",
  settings:{...DEFAULTS}, invoiceEdits:{}, custEdits:{}, itemEdits:{}, history:[], data:null, sel:new Set(), current:"", report:"rekap",
  d1:"", d2:"", show:"pending", xml:null};

/* ---------- umum ---------- */
let toastTimer;
function toast(msg, err) {
  const t = $("toast"); t.textContent = msg; t.className = err ? "err" : ""; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, err ? 9000 : 3500);
}
async function api(path, body, raw) {
  const r = await fetch(path, {method: body ? "POST" : "GET",
    headers: {"Content-Type":"application/json", Authorization:"Bearer " + S.token}, body: body && JSON.stringify(body)});
  if (!r.ok) {
    let m = "HTTP " + r.status; try { m = (await r.json()).error || m; } catch {}
    if (r.status === 401 && S.slug) logout();
    throw new Error(m);
  }
  return raw ? r : r.json();
}
async function run(el, fn) {
  if (el) el.disabled = true;
  try { await fn(); } catch (e) { toast(e.message, true); }
  if (el) el.disabled = false;
}
const payload = extra => ({server:S.server, slug:S.slug, d1:S.d1, d2:S.d2, settings:S.settings,
  invoice_edits:S.invoiceEdits, customer_edits:S.custEdits, item_edits:S.itemEdits, ...extra});
function screen(id) { for (const s of ["login","companies","app"]) $(s).hidden = s !== id; }
const options = (list, cur) => list.map(([v, n]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(n)}</option>`).join("");
const field = (label, control) => `<label class="f">${label}${control}</label>`;
const input = (id, value, extra = "") => `<input id="${id}" value="${esc(value)}" ${extra}>`;
const select = (id, list, cur) => `<select id="${id}">${options(list, cur)}</select>`;
const trxList = () => S.cfg.kode_trx.map(([c, n]) => [c, `${c} - ${n}`]);
const refList = (map, trx) => [["", "Pilih (khusus 07/08)"], ...(map[trx] || []).map(([c, n]) => [c, `${c} - ${n}`])];
const lineKey = d => String(d["Nama Barang Jasa"] || "").trim().toLowerCase();
const linesOf = f => S.data.detail.filter(d => d.Baris === f.BARIS);
const exported = id => S.history.some(h => h.rows.some(r => r.id === id));
const table = (heads, rows, foot) => `<table><thead><tr>${heads.map(h => `<th class="${h[1] || ""}">${h[0]}</th>`).join("")}</tr></thead><tbody>${
  rows.map(r => `<tr>${r.map((c, i) => `<td class="${heads[i][1] || ""}">${c}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${heads.length}" class="muted">Belum ada data.</td></tr>`
  }</tbody>${foot ? `<tfoot><tr>${foot.map((c, i) => `<td class="${heads[i][1] || ""}">${c}</td>`).join("")}</tr></tfoot>` : ""}</table>`;

/* ---------- sesi: bertahan saat halaman di-refresh, hilang saat tab ditutup ---------- */
const SESSION = "zec_session";
function remember() {
  if (!S.token) return;
  try {
    sessionStorage.setItem(SESSION, JSON.stringify({token:S.token, server:S.server, user:S.user, companies:S.companies,
      slug:$("app").hidden ? "" : S.slug, view:S.view, d1:S.d1, d2:S.d2, loaded:!!S.data}));
  } catch { /* browser memblokir penyimpanan: cukup login ulang setelah refresh */ }
}
const forget = () => { try { sessionStorage.removeItem(SESSION); } catch {} };
async function restore() {
  let k; try { k = JSON.parse(sessionStorage.getItem(SESSION)); } catch {}
  if (!k || !k.token) return;
  await enter(k);
  if (!k.slug) return;
  try {
    await openCompany(k.slug);
    S.d1 = k.d1; S.d2 = k.d2;
    if (k.loaded) await load(false);
    go(VIEWS[k.view] ? k.view : "data");
  } catch (e) { logout(); toast("Sesi berakhir, silakan login ulang. " + e.message, true); }
}

/* ---------- login & perusahaan ---------- */
async function enter(r) {
  Object.assign(S, {token:r.token, server:r.server, user:r.user, companies:r.companies});
  $("password").value = ""; $("userName").textContent = r.user.email || r.user.name || "";
  renderCompanies(); screen("companies"); remember();
  if (r.note) toast("Daftar perusahaan tidak tersedia: " + r.note, true);
}
function renderCompanies() {
  const q = $("coQ").value.trim().toLowerCase();
  const list = S.companies.filter(c => (c.name + " " + c.slug).toLowerCase().includes(q));
  $("coCount").textContent = list.length + " perusahaan";
  $("coBody").innerHTML = list.map(c => `<tr><td><strong>${esc(c.name)}</strong><div class="muted">${esc(c.slug)}</div></td>
    <td>${c.status ? `<span class="badge ${c.status === "Active" ? "ok" : "info"}">${esc(c.status)}</span>` : ""}</td>
    <td>${esc((c.expired || "").slice(0, 10))}</td><td class="r"><button class="btn" data-open="${esc(c.slug)}">Buka Data ›</button></td></tr>`).join("")
    || `<tr><td colspan="4" class="muted">Tidak ada perusahaan yang cocok.</td></tr>`;
}
async function openCompany(slug) {
  await api("/api/connect", {server:S.server, slug});
  const c = S.companies.find(x => x.slug === slug);
  Object.assign(S, {slug, company: c ? c.name : slug, data:null, current:"", xml:null, sel:new Set(),
    settings:{...DEFAULTS, ...store.get(slug + "_settings", {})}, invoiceEdits:store.get(slug + "_invoices", {}),
    custEdits:store.get(slug + "_customers", {}), itemEdits:store.get(slug + "_items", {}), history:store.get(slug + "_history", [])});
  $("coName").textContent = S.company; screen("app");
  go(S.settings.npwp ? "data" : "defaults");
  if (!S.settings.npwp) toast("Isi NPWP penjual dan cek nilai default dulu.");
}
function logout() {
  forget();
  Object.assign(S, {token:"", slug:"", data:null, companies:[], sel:new Set()});
  $("view").innerHTML = ""; screen("login");
}

/* ---------- data ---------- */
async function load(keep, fresh) {
  let data = await api("/api/preview", payload({fresh}));
  if (moveBuyerEdits(data.faktur)) data = {...await api("/api/preview", payload({})), seconds:data.seconds};
  const old = S.sel;
  S.data = data; S.xml = null;
  S.sel = new Set(data.faktur.filter(f => keep ? old.has(f.id) : !exported(f.id)).map(f => f.id));
}
// identitas pembeli disimpan per pelanggan, supaya semua faktur pelanggan yang sama ikut terlengkapi
const BUYER = ["idtype", "npwp", "docno", "tku", "name", "address", "email"];
function moveBuyerEdits(faktur) {
  let moved = false;
  for (const f of faktur) {
    const e = S.invoiceEdits[f.id];
    for (const k of BUYER) if (e && k in e) { (S.custEdits[f.cust] ||= {})[k] = e[k]; delete e[k]; moved = true; }
  }
  if (moved) { store.set(S.slug + "_invoices", S.invoiceEdits); store.set(S.slug + "_customers", S.custEdits); }
  return moved;
}
const chosen = () => S.data ? S.data.faktur.filter(f => S.sel.has(f.id)) : [];
const SHORT = [[/^NPWP penjual/, "NPWP penjual"], [/^ID TKU penjual/, "ID TKU penjual"], [/^NPWP\/NIK/, "NPWP/NIK pembeli"], [/ID TKU pembeli/, "ID TKU pembeli"],
  [/Nama pembeli/, "Nama pembeli"], [/Alamat/, "Alamat pembeli"], [/07\/08/, "Keterangan 07/08"], [/Kode transaksi/, "Kode transaksi"], [/diskon/i, "Cara hitung diskon"],
  [/satuan/i, "Kode satuan"], [/kode barang/i, "Kode barang/jasa"], [/nama barang/i, "Nama barang/jasa"], [/tanpa baris/, "Tanpa barang/jasa"]];
const short = msg => (SHORT.find(([re]) => re.test(msg)) || [0, msg])[1];
const status = f => f.issues.length ? `<div class="status" title="${esc(f.issues.join(" · "))}"><span class="badge bad">${esc(short(f.issues[0]))}${f.issues.length > 1 ? ` +${f.issues.length - 1}` : ""}</span>
    <button class="link" data-fix="${esc(f.id)}">Lengkapi ›</button></div>`
  : `<span class="badge ${exported(f.id) ? "info" : "ok"}">${exported(f.id) ? "Sudah diexport" : "Siap"}</span>`;

const VIEWS = {
  data: ["Pilih Transaksi", () => {
    const rows = S.data ? S.data.faktur.filter(f => S.show === "all" || (S.show === "done") === exported(f.id)) : [];
    if (S.data) S.sel = new Set(rows.filter(f => S.sel.has(f.id)).map(f => f.id));   // yang terlihat = yang terpilih
    const ready = chosen().filter(f => !f.issues.length).length;
    return `<div class="stack"><form class="card row" id="filter">
      ${field("Dari tanggal", input("d1", S.d1, 'type="date" required'))}
      ${field("Sampai tanggal", input("d2", S.d2, 'type="date" required'))}
      ${field("Status export", select("show", [["pending","Belum diexport"],["done","Sudah diexport"],["all","Semua"]], S.show))}
      <button class="btn b">Tampilkan</button></form>
      <div class="card"><div class="between"><h1>Faktur Penjualan <span class="muted">${S.data ? rows.length : ""}</span></h1>
        <button class="btn" data-view="review" ${chosen().length ? "" : "disabled"}>Cek ${chosen().length} faktur terpilih</button></div>
      ${S.data ? table([[`<input type="checkbox" id="all" aria-label="Pilih semua" ${rows.length && rows.every(f => S.sel.has(f.id)) ? "checked" : ""}>`],["Faktur"],["Pelanggan"],["DPP (Rp)","r"],["PPN (Rp)","r"],["Status"]],
        rows.map(f => [`<input type="checkbox" data-sel="${esc(f.id)}" aria-label="Pilih ${esc(f.Referensi)}" ${S.sel.has(f.id) ? "checked" : ""}>`,
          `<button class="link" data-edit="${esc(f.id)}">${esc(f.Referensi)}</button><div class="muted nowrap">${esc(f["Tanggal Faktur"].replace(/(\d+)\/(\d+)\/(\d+)/, "$2/$1/$3"))}</div>`,
          esc(f["Nama Pembeli"]), money(f.dpp), money(f.ppn), status(f)])) + `<p class="muted">${ready} siap diexport, ${chosen().length - ready} perlu dilengkapi.</p>`
        : `<p class="muted">Pilih periode lalu klik Tampilkan.</p>`}</div></div>`;
  }],

  review: ["Cek & Lengkapi", () => {
    const list = chosen();
    if (!list.length) return `<div class="card">Pilih faktur di menu Pilih Transaksi dulu.</div>`;
    const f = list.find(x => x.id === S.current) || list.find(x => x.issues.length) || list[0];
    S.current = f.id;
    const lines = linesOf(f), trx = f["Kode Transaksi"];
    return `<div class="stack"><div class="card row">${field("Faktur", select("pick", list.map(x => [x.id, `${x.Referensi} · ${x["Nama Pembeli"]}${x.issues.length ? " (perlu dilengkapi)" : ""}`]), f.id))}</div>
      ${f.issues.length ? `<div class="note">${f.issues.map(esc).join("<br>")}</div>` : ""}
      <form id="invoice" class="stack">
      <div class="card stack"><h2>Transaksi</h2>
        <div class="grid">${field("Kode transaksi", select("trx", trxList(), trx))}
          ${field("Keterangan tambahan", select("ket", refList(S.cfg.ket, trx), f["Keterangan Tambahan"]))}
          ${field("Cap fasilitas", select("cap", refList(S.cfg.cap, trx), f["Cap Fasilitas"]))}</div></div>
      <div class="card stack"><h2>Pembeli</h2>
        <div class="grid">${field("Nama pembeli", input("name", f["Nama Pembeli"]))}${field("Email", input("email", f["Email Pembeli"]))}</div>
        ${field("Alamat", input("address", f["Alamat Pembeli"]))}
        <div class="grid">${field("Jenis identitas", select("idtype", [["TIN","TIN (NPWP)"],["National ID","NIK"],["Passport","Paspor"],["Other ID","Lainnya"]], f["Jenis ID Pembeli"]))}
          ${field("NPWP / NIK", input("npwp", f["NPWP/NIK Pembeli"]))}
          ${field("ID TKU pembeli", input("tku", f["ID TKU Pembeli"]))}
          ${field("Nomor dokumen (selain NPWP/NIK)", input("docno", f["Nomor Dokumen"]))}</div></div>
      <div class="card stack"><h2>Barang / jasa <span class="muted">${lines.length}</span></h2>
        ${lines.map((d, i) => `<div class="line"><div><strong>${esc(d["Nama Barang Jasa"] || "(tanpa nama)")}</strong>${d["Satuan Zahir"] ? ` <span class="muted">· Satuan Zahir: ${esc(d["Satuan Zahir"])}</span>` : ""}</div>
          <div class="grid">${field("Jenis", `<select data-line="${i}" data-k="opt">${options([["A","Barang"],["B","Jasa"]], d["Barang/Jasa"])}</select>`)}
            ${field("Kode barang/jasa", `<input data-line="${i}" data-k="code" value="${esc(d["Kode Barang Jasa"])}">`)}
            ${field("Satuan Coretax", `<select data-line="${i}" data-k="unit">${options(UNITS.map(([c, n]) => [c, `${c} ${n}`]), d["Nama Satuan Ukur"])}</select>`)}</div>
          <dl class="nums">${[["Qty", d["Jumlah Barang Jasa"]], ["Harga", d["Harga Satuan"]], ["Diskon", d["Total Diskon"]], ["DPP", d.DPP], ["DPP nilai lain", d["DPP Nilai Lain"]], ["PPN", d.PPN]]
            .map(([n, v]) => `<div><dt>${n}</dt><dd>${money(v)}</dd></div>`).join("")}</dl></div>`).join("")}
        <dl class="nums total">${[["Total DPP", f.dpp], ["Total DPP nilai lain", f.other], ["Total PPN", f.ppn]].map(([n, v]) => `<div><dt>${n}</dt><dd>${money(v)}</dd></div>`).join("")}</dl>
        <p class="muted">Jenis, kode, dan satuan diingat per nama barang/jasa untuk faktur berikutnya.</p></div>
      <div class="row"><button class="btn">Simpan</button><button type="button" class="btn o" id="reset">Kembalikan ke default</button>
        <button type="button" class="btn b" data-view="export">Lanjut ke Generate XML</button></div></form></div>`;
  }],

  export: ["Generate XML", () => {
    const list = chosen(), ready = list.filter(f => !f.issues.length), bad = list.length - ready.length;
    if (!list.length) return `<div class="card">Pilih faktur di menu Pilih Transaksi dulu.</div>`;
    const xml = S.xml ? (S.xml.length > 30000 ? S.xml.slice(0, 30000) + "\n… (preview dipotong, file unduhan tetap lengkap)" : S.xml) : "";
    return `<div class="stack"><div class="card"><div class="between"><h1>Ringkasan</h1></div>
      ${table([["Faktur siap"],["DPP (Rp)","r"],["DPP nilai lain (Rp)","r"],["PPN (Rp)","r"]], [[ready.length, money(sum(ready,"dpp")), money(sum(ready,"other")), money(sum(ready,"ppn"))]])}
      ${bad ? `<p class="note">${bad} faktur belum lengkap dan tidak ikut diexport. <button class="link" data-view="review">Lengkapi sekarang</button></p>` : ""}
      <div class="row"><button class="btn b" id="makeXml" ${ready.length ? "" : "disabled"}>Preview XML</button>
        <button class="btn o" id="xlsx" ${ready.length ? "" : "disabled"}>Unduh Excel template</button></div></div>
      ${S.xml ? `<div class="card"><div class="between"><h1>Preview XML</h1><button class="btn" id="download">Unduh file XML</button></div><pre>${esc(xml)}</pre>
        <p class="muted">Impor di Coretax: e-Faktur → Pajak Keluaran → Impor Data.</p></div>` : ""}</div>`;
  }],

  report: ["Laporan", () => {
    const all = S.data ? S.data.faktur : [];
    const pickers = `<div class="card row noprint">${field("Laporan", select("report", [["rekap","Rekap PPN Keluaran"],["item","Detail per barang/jasa"],["bad","Faktur belum siap"],["history","Riwayat export"],["recon","Rekonsiliasi ERP vs export"]], S.report))}
      <button class="btn o" id="csv">Unduh CSV</button><button class="btn" onclick="window.print()">Cetak / PDF</button></div>`;
    let body;
    if (S.report === "history") body = table([["Waktu"],["Periode"],["Format"],["Faktur","r"],["PPN (Rp)","r"]],
      S.history.map(h => [esc(new Date(h.at).toLocaleString("id-ID")), esc(h.period), esc(h.fmt.toUpperCase()), h.rows.length, money(sum(h.rows,"ppn"))]));
    else if (!S.data) body = `<p class="muted">Tampilkan data di menu Pilih Transaksi dulu.</p>`;
    else if (S.report === "item") {
      const m = new Map();
      for (const d of S.data.detail) { const k = d["Nama Barang Jasa"] || "(tanpa nama)", x = m.get(k) || {q:0, dpp:0, ppn:0};
        x.q += +d["Jumlah Barang Jasa"] || 0; x.dpp += d.DPP; x.ppn += d.PPN; m.set(k, x); }
      body = table([["Barang / jasa"],["Qty","r"],["DPP (Rp)","r"],["PPN (Rp)","r"]], [...m].map(([k, x]) => [esc(k), money(x.q), money(x.dpp), money(x.ppn)]),
        ["Total", "", money(sum(S.data.detail,"DPP")), money(sum(S.data.detail,"PPN"))]);
    } else if (S.report === "bad") body = table([["No. faktur"],["Pelanggan"],["Yang perlu dilengkapi"]],
      all.filter(f => f.issues.length).map(f => [esc(f.Referensi), esc(f["Nama Pembeli"]), f.issues.map(esc).join("<br>")]));
    else if (S.report === "recon") {
      const last = new Map(); for (const h of [...S.history].reverse()) for (const r of h.rows) last.set(r.id, r.ppn);
      body = table([["No. faktur"],["PPN di ERP","r"],["PPN saat diexport","r"],["Selisih","r"]], all.map(f => [esc(f.Referensi), money(f.ppn),
        last.has(f.id) ? money(last.get(f.id)) : "Belum diexport", last.has(f.id) ? money(f.ppn - last.get(f.id)) : "-"]));
    } else body = table([["No. faktur"],["Pelanggan"],["Kode"],["DPP (Rp)","r"],["DPP nilai lain","r"],["PPN (Rp)","r"]],
      all.map(f => [esc(f.Referensi), esc(f["Nama Pembeli"]), esc(f["Kode Transaksi"]), money(f.dpp), money(f.other), money(f.ppn)]),
      ["Total","","", money(sum(all,"dpp")), money(sum(all,"other")), money(sum(all,"ppn"))]);
    return `<div class="stack">${pickers}<div class="card" id="reportBody"><div class="between"><h1>${esc(S.company)} <span class="muted">${esc(S.d1)} s/d ${esc(S.d2)}</span></h1></div>${body}</div></div>`;
  }],

  defaults: ["Default & Mapping", () => {
    const s = S.settings;
    return `<div class="stack"><form class="card stack" id="settings"><h1>Nilai default perusahaan</h1>
      <div class="row">${field("NPWP penjual (16 digit)", input("npwp", s.npwp, "required"))}${field("ID TKU penjual (kosong = NPWP + 000000)", input("tku", s.tku))}</div>
      <div class="row">${field("Kode transaksi default", select("kode_trx", trxList(), s.kode_trx))}${field("Kode barang default", input("kode_a", s.kode_a))}
        ${field("Kode jasa default", input("kode_b", s.kode_b))}${field("Tarif PPN (%)", input("vat_rate", s.vat_rate, 'type="number" min="0" max="100" step="0.01"'))}</div>
      <div class="row">${field("Cara hitung diskon dari Zahir", select("discount_mode", [["","Belum dipilih"],["persen","Angka diskon = persen"],["baris","Angka diskon = rupiah per baris"],["satuan","Angka diskon = rupiah per satuan"]], s.discount_mode))}
        ${field("Kode transaksi dengan DPP nilai lain 11/12 (pisahkan koma)", input("dpp_lain", s.dpp_lain_codes.join(", ")))}</div>
      <div><button class="btn">Simpan</button></div></form>
      <form class="card stack" id="units"><h1>Mapping satuan</h1>
        <div class="muted">Satuan di Zahir → kode satuan Coretax. Berlaku untuk semua faktur.</div>
        ${table([["Satuan di Zahir"],["Kode satuan Coretax"]], unitNames().map(([key, name]) => [esc(name),
          `<select data-unit="${esc(key)}" aria-label="Kode Coretax untuk ${esc(name)}">${options([["", "Otomatis" + autoUnit(key)], ...UNITS.map(([c, n]) => [c, `${c} ${n}`])], s.unit_map[key] || "")}</select>`]))}
        ${unitNames().length ? `<div><button class="btn">Simpan mapping satuan</button></div>`
          : `<div class="muted">${S.data ? "Data tidak membawa nama satuan dari Zahir." : "Tampilkan data di menu Pilih Transaksi dulu, lalu kembali ke sini."}</div>`}</form>
      <div class="card"><h1>Koreksi per barang/jasa</h1><div class="muted">Terisi dari menu Cek &amp; Lengkapi, dan mengalahkan mapping satuan.</div>${table([["Nama"],["Jenis"],["Kode"],["Satuan"],[""]],
        Object.entries(S.itemEdits).map(([k, v]) => [esc(k), v.opt ? (v.opt === "B" ? "Jasa" : "Barang") : "-", esc(v.code || "-"), esc(v.unit || "-"), `<button class="link" data-forget="${esc(k)}">Hapus</button>`]))}</div></div>`;
  }]
};

function unitNames() {
  const m = new Map(Object.keys(S.settings.unit_map).map(k => [k, k]));
  for (const d of S.data ? S.data.detail : []) { const n = String(d["Satuan Zahir"] || "").trim(); if (n) m.set(n.toLowerCase(), n); }
  return [...m].sort((a, b) => a[0].localeCompare(b[0]));
}
// kode yang dipakai bila tidak diatur manual (hasil hitungan server pada data yang sedang tampil)
function autoUnit(key) {
  if (S.settings.unit_map[key] || !S.data) return "";
  const d = S.data.detail.find(x => String(x["Satuan Zahir"] || "").trim().toLowerCase() === key && !(S.itemEdits[lineKey(x)] || {}).unit);
  return d ? ` (${d["Nama Satuan Ukur"]}${d["Nama Satuan Ukur"] === "UM.0033" ? " Lainnya" : ""})` : "";
}

function go(view) {
  S.view = view;
  $("title").textContent = VIEWS[view][0];
  $("view").innerHTML = VIEWS[view][1]();
  for (const b of $("nav").children) b.setAttribute("aria-current", b.dataset.view === view ? "page" : "false");
  remember();
}

/* ---------- aksi ---------- */
async function download(fmt) {
  const ready = chosen().filter(f => !f.issues.length);
  let blob;
  if (fmt === "xml") blob = new Blob([S.xml], {type:"application/xml"});
  else blob = await (await api("/api/export/xlsx", payload({ids:ready.map(f => f.id)}), true)).blob();
  save(blob, `Faktur_Keluaran_${S.d1}_${S.d2}.${fmt}`);
  S.history.unshift({at:Date.now(), fmt, period:`${S.d1} s/d ${S.d2}`, rows:ready.map(f => ({id:f.id, ref:f.Referensi, ppn:f.ppn}))});
  S.history = S.history.slice(0, 50); store.set(S.slug + "_history", S.history);
}
function save(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// buka tempat yang perlu dilengkapi, lalu kursor langsung di isian pertama yang bermasalah
const FIELD_OF = [[/^NPWP\/NIK/, "npwp"], [/ID TKU pembeli/, "tku"], [/Nama pembeli/, "name"], [/Alamat/, "address"], [/07\/08/, "ket"], [/Kode transaksi/, "trx"]];
function fix(id) {
  const f = S.data.faktur.find(x => x.id === id);
  const first = f.issues[0];
  if (/penjual|diskon/i.test(first)) {
    go("defaults"); return $(/diskon/i.test(first) ? "discount_mode" : /TKU/.test(first) ? "tku" : "npwp").focus();
  }
  S.sel.add(id); S.current = id; S.back = "data"; go("review");
  const hit = FIELD_OF.find(([re]) => re.test(first));
  const el = hit ? document.querySelector("#invoice #" + hit[1]) : document.querySelector("#invoice [data-line]");
  if (el) el.focus();
}

document.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const d = b.dataset;
  if (d.act === "logout") return logout();
  if (d.act === "switch") { screen("companies"); return remember(); }
  if (d.open) return run(b, () => openCompany(d.open));
  if (d.fix) return fix(d.fix);
  if (d.view) { S.back = ""; return go(d.view); }
  if (d.edit) { S.back = ""; S.sel.add(d.edit); S.current = d.edit; return go("review"); }
  if (d.forget !== undefined) { delete S.itemEdits[d.forget]; store.set(S.slug + "_items", S.itemEdits); S.data = null; S.sel.clear(); return go("defaults"); }
  if (b.id === "reset") return run(b, async () => {
    const f = S.data.faktur.find(x => x.id === S.current);
    delete S.invoiceEdits[f.id]; delete S.custEdits[f.cust]; store.set(S.slug + "_customers", S.custEdits); for (const l of linesOf(f)) delete S.itemEdits[lineKey(l)];
    store.set(S.slug + "_invoices", S.invoiceEdits); store.set(S.slug + "_items", S.itemEdits);
    await load(true); go("review");
  });
  if (b.id === "makeXml") return run(b, async () => {
    const ids = chosen().filter(f => !f.issues.length).map(f => f.id);
    S.xml = await (await api("/api/export/xml", payload({ids}), true)).text(); go("export");
  });
  if (b.id === "download") return run(b, () => download("xml"));
  if (b.id === "xlsx") return run(b, () => download("xlsx"));
  if (b.id === "csv") {
    const rows = [...document.querySelectorAll("#reportBody tr")].map(tr => [...tr.cells].map(c => {
      let v = c.innerText.replace(/\n/g, " "); if (/^[=+\-@]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }).join(";"));
    save(new Blob(["﻿" + rows.join("\r\n")], {type:"text/csv"}), `laporan_${S.report}.csv`);
  }
});

document.addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.sel) { t.checked ? S.sel.add(t.dataset.sel) : S.sel.delete(t.dataset.sel); S.xml = null; return go("data"); }
  if (t.id === "all") { document.querySelectorAll("[data-sel]").forEach(c => t.checked ? S.sel.add(c.dataset.sel) : S.sel.delete(c.dataset.sel)); S.xml = null; return go("data"); }
  if (t.id === "show") { S.show = t.value; return go("data"); }
  if (t.id === "pick") { S.current = t.value; return go("review"); }
  if (t.id === "report") { S.report = t.value; return go("report"); }
  // NPWP/NIK 16 digit yang diisi manual: sesuaikan jenis identitas dan ID TKU-nya
  if (t.id === "npwp" && t.closest("#invoice")) {
    const n = t.value.replace(/\D/g, ""), tku = $("invoice").querySelector("#tku"), type = $("invoice").querySelector("#idtype");
    const full = n.length === 15 ? "0" + n : n;      // NPWP lama 15 digit -> 16 digit
    if (full.length === 16 && !/^0+$/.test(full)) {
      t.value = full;
      if (full !== n) toast(`NPWP 15 digit dilengkapi menjadi ${full}. Pastikan sesuai.`);
      if (type.value === "Other ID") type.value = "TIN";
      if (/^0*$/.test(tku.value) || tku.value.length !== 22) tku.value = full + "000000";
    }
  }
  if (t.id === "trx" && t.closest("#invoice")) {
    $("ket").innerHTML = options(refList(S.cfg.ket, t.value), ""); $("cap").innerHTML = options(refList(S.cfg.cap, t.value), "");
  }
});

$("coQ").addEventListener("input", renderCompanies);
$("loginForm").addEventListener("submit", e => { e.preventDefault(); run($("btnLogin"), async () => {
  const r = await api("/api/login", {server:$("server").value, slug:$("loginSlug").value, email:$("email").value, password:$("password").value});
  store.set("server", $("server").value); store.set("email", $("email").value); store.set("loginSlug", $("loginSlug").value); await enter(r);
}); });
$("btnDemo").addEventListener("click", e => run(e.target, async () => enter(await api("/api/demo", {}))));
$("manualForm").addEventListener("submit", e => { e.preventDefault(); run(null, () => openCompany($("manualSlug").value.trim().toLowerCase())); });

document.addEventListener("submit", e => {
  const id = e.target.id;
  if (!["filter","invoice","settings","units"].includes(id)) return;
  e.preventDefault();
  const btn = e.submitter;
  if (id === "filter") run(btn, async () => { S.d1 = $("d1").value; S.d2 = $("d2").value; await load(false, true); go("data"); toast(`Data ditarik dalam ${money(S.data.seconds)} detik.`); });
  if (id === "invoice") run(btn, async () => {
    const f = S.data.faktur.find(x => x.id === S.current), lines = linesOf(f);
    // simpan hanya yang benar-benar diubah, supaya data ERP yang diperbarui tetap terbaca
    const cols = {trx:"Kode Transaksi", ket:"Keterangan Tambahan", cap:"Cap Fasilitas", idtype:"Jenis ID Pembeli", npwp:"NPWP/NIK Pembeli",
      docno:"Nomor Dokumen", tku:"ID TKU Pembeli", name:"Nama Pembeli", address:"Alamat Pembeli", email:"Email Pembeli"};
    const form = e.target;
    for (const [k, col] of Object.entries(cols)) {
      const v = form.querySelector("#" + k).value.trim();
      if (v === String(f[col] ?? "")) continue;
      if (!BUYER.includes(k)) { (S.invoiceEdits[f.id] ||= {})[k] = v; continue; }
      (S.custEdits[f.cust] ||= {})[k] = v;
    }
    const orig = {opt:"Barang/Jasa", code:"Kode Barang Jasa", unit:"Nama Satuan Ukur"};
    form.querySelectorAll("[data-line]").forEach(c => {
      const line = lines[c.dataset.line];
      if (c.value.trim() === String(line[orig[c.dataset.k]] ?? "")) return;
      const key = lineKey(line);
      S.itemEdits[key] ||= {};
      S.itemEdits[key][c.dataset.k] = c.value.trim();
    });
    store.set(S.slug + "_invoices", S.invoiceEdits); store.set(S.slug + "_items", S.itemEdits);
    store.set(S.slug + "_customers", S.custEdits);
    await load(true);
    const left = S.data.faktur.find(x => x.id === f.id)?.issues || [];
    if (S.back === "data" && !left.length) { S.back = ""; go("data"); toast("Tersimpan, faktur siap diexport."); }
    else { go("review"); toast(left.length ? "Tersimpan. Masih ada yang perlu dilengkapi." : "Tersimpan."); }
  });
  // dua form di halaman ini disimpan sekaligus, tombol Simpan mana pun yang diklik (isian tidak hilang)
  if (id === "settings" || id === "units") run(btn, async () => {
    const v = k => $(k).value.trim();
    const map = {...S.settings.unit_map};
    document.querySelectorAll("#units [data-unit]").forEach(c => { if (c.value) map[c.dataset.unit] = c.value; else delete map[c.dataset.unit]; });
    let npwp = v("npwp").replace(/\D/g, ""), tku = v("tku").replace(/\D/g, "");
    const lama = npwp.length === 15;                 // NPWP badan format lama: 16 digit = 0 + 15 digit
    if (lama) { npwp = "0" + npwp; if (tku.length === 21) tku = "0" + tku; }
    S.settings = {...S.settings, unit_map:map, npwp, tku, kode_trx:v("kode_trx"), kode_a:v("kode_a"), kode_b:v("kode_b"),
      vat_rate:+v("vat_rate"), discount_mode:v("discount_mode"), dpp_lain_codes:v("dpp_lain").split(",").map(x => x.trim()).filter(Boolean).map(x => x.padStart(2, "0"))};
    store.set(S.slug + "_settings", S.settings);
    if (S.data) await load(true);
    if (npwp.length !== 16) { go("defaults"); toast(`NPWP penjual ${npwp ? "baru " + npwp.length + " digit" : "belum diisi"}, harus 16 digit.`, true); return; }
    go(id === "units" ? "defaults" : "data");
    toast(lama ? `NPWP 15 digit dilengkapi menjadi ${npwp} (ditambah 0 di depan). Pastikan sesuai.` : "Tersimpan di browser ini.");
  });
});

(async function init() {
  const t = new Date(), iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  S.d1 = iso(new Date(t.getFullYear(), t.getMonth(), 1)); S.d2 = iso(new Date(t.getFullYear(), t.getMonth() + 1, 0));
  try {
    S.cfg = await api("/api/config");
    $("server").value = store.get("server", S.cfg.default_server); $("email").value = store.get("email", ""); $("loginSlug").value = store.get("loginSlug", "");
    $("btnDemo").hidden = !S.cfg.demo;
    await restore();
  } catch (e) { toast("Server aplikasi tidak bisa dihubungi: " + e.message, true); }
})();
