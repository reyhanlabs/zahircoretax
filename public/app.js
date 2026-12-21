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
// perusahaan contoh langsung punya nilai default lengkap (fiktif), supaya bisa langsung dicoba tanpa mengisi apa pun
const DEMO_SETTINGS = {npwp:"0987654321098000", tku:"0987654321098000000000", ket:"", cap:""};
const DEFAULTS = {npwp:"", tku:"", kode_trx:"04", kode_a:"000000", kode_b:"000000", vat_rate:12, dpp_lain_codes:["04"], discount_mode:"persen", nontax:"", price_incl_tax:false, line_note:"", ket:"", cap:"", unit_map:{}, xml_max:1000};

const S = {tab:{}, page:{}, per:100, guide:"pakai", q:"", cfg:null, token:"", server:"", user:{}, companies:[], slug:"", company:"", view:"data",
  settings:{...DEFAULTS}, invoiceEdits:{}, custEdits:{}, itemEdits:{}, history:[], done:new Set(), nsfp:{}, push:null, ctx:[], sim:null, pick:null, data:null, sel:new Set(), current:"", report:"rekap",
  d1:"", d2:"", f1:"", f2:"", show:"pending", xml:null, dirty:false, back:""};

/* ---------- umum ---------- */
let toastTimer;
function toast(msg, err) {
  const t = $("toast"); t.textContent = msg; t.className = err ? "err" : ""; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, err ? 9000 : 3500);
}
async function api(path, body, raw, signal) {
  const r = await fetch(path, {signal, method: body ? "POST" : "GET",
    headers: {"Content-Type":"application/json", Authorization:"Bearer " + S.token}, body: body && JSON.stringify(body)});
  if (!r.ok) {
    let m = r.status === 504 ? "Server terlalu lama menjawab. Persempit periodenya lalu coba lagi."
      : r.status === 413 || r.status === 500 ? `Permintaan gagal (HTTP ${r.status}). Bila datanya banyak, persempit periodenya.` : "HTTP " + r.status;
    try { m = (await r.json()).error || m; } catch {}
    if (r.status === 401 && S.slug) logout();
    throw new Error(m);
  }
  return raw ? r : r.json();
}
async function run(el, fn) {
  const label = el && el.tagName === "BUTTON" ? el.innerHTML : null;
  if (el) el.disabled = true;
  if (label !== null) el.textContent = "Memproses…";
  try { await fn(); } catch (e) { toast(e.message, true); }
  if (el) el.disabled = false;
  if (label !== null) el.innerHTML = label;
}
const dmy = iso => String(iso || "").split("-").reverse().join("/");
// dialog konfirmasi milik aplikasi (pengganti confirm() bawaan browser). Esc atau Batal = tidak.
function ask(title, message, ok, danger) {
  const box = $("ask");
  if (box.open) return Promise.resolve(false);
  $("askTitle").textContent = title; $("askText").textContent = message;
  $("askOk").textContent = ok; $("askOk").className = "btn " + (danger ? "danger" : "b");
  box.returnValue = ""; box.showModal(); $("askNo").focus();              // Enter tidak langsung menghapus
  return new Promise(done => box.addEventListener("close", () => done(box.returnValue === "ok"), {once:true}));
}
// isian yang belum disimpan tidak boleh hilang diam-diam
async function leave() {
  if (S.dirty && !await ask("Perubahan belum disimpan", "Tinggalkan halaman ini tanpa menyimpan?", "Tinggalkan", true)) return false;
  S.dirty = false; return true;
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
const lineKey = d => d.key;
// baris barang per faktur, diindeks sekali per data: menyaring seluruh detail untuk tiap faktur (O(faktur x baris)) membuat browser macet pada data besar
let lineIdx = {src:null, n:-1, map:null};
const linesOf = f => {
  const d = S.data.detail;
  if (lineIdx.src !== d || lineIdx.n !== d.length) {
    const map = new Map();
    for (const x of d) { const a = map.get(x.Baris); if (a) a.push(x); else map.set(x.Baris, [x]); }
    lineIdx = {src:d, n:d.length, map};
  }
  return lineIdx.map.get(f.BARIS) || [];
};
// kurs faktur (1 = Rupiah); satu faktur = satu transaksi Zahir, jadi kursnya sama di semua barisnya
const kursOf = f => linesOf(f).map(d => +d.Kurs || 1).find(k => k !== 1) || 1;
// nomor seri faktur pajak disimpan per nomor faktur Zahir; yang sudah bernomor pasti sudah masuk Coretax
const nsfpOf = f => S.nsfp[String(f.Referensi || "").trim().toLowerCase()];
const exported = f => S.done.has(f.id) || !!nsfpOf(f);
const labelOf = h => h.startsWith("<") ? "" : h;                 // judul kolom, dipakai di layar HP
const notes = () => S.data && S.data.notes.length ? `<div class="note">${S.data.notes.map(esc).join("<br>")}</div>` : "";
const tblAll = (...a) => `<div class="scroller all">${table(...a)}</div>`;
const tbl = (...a) => `<div class="scroller all capped">${table(...a)}</div>`;   // tabel dengan batas tinggi, semua baris tampil
const table = (heads, rows, foot) => `<table><thead><tr>${heads.map(h => `<th class="${h[1] || ""}">${h[0]}</th>`).join("")}</tr></thead><tbody>${
  rows.map(r => `<tr>${r.map((c, i) => `<td class="${heads[i][1] || ""}" data-l="${esc(labelOf(heads[i][0]))}">${c}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${heads.length}" class="muted">Belum ada data.</td></tr>`
  }</tbody>${foot ? `<tfoot><tr>${foot.map((c, i) => `<td class="${heads[i][1] || ""}" data-l="${c === "" ? "" : esc(labelOf(heads[i][0]))}">${c}</td>`).join("")}</tr></tfoot>` : ""}</table>`;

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
  const q = $("coQ").value.trim().toLowerCase(), sel = $("coStatus"), keep = sel.value;
  const statuses = [...new Set(S.companies.map(c => c.status || "(tanpa status)"))].sort();
  sel.innerHTML = `<option value="">Semua status (${S.companies.length})</option>` + statuses.map(x =>
    `<option value="${esc(x)}">${esc(x)} (${S.companies.filter(c => (c.status || "(tanpa status)") === x).length})</option>`).join("");
  sel.value = statuses.includes(keep) ? keep : "";
  sel.hidden = false;                                                  // selalu tampil, walau hanya ada satu status
  const list = S.companies.filter(c => (c.name + " " + c.slug).toLowerCase().includes(q) && (!sel.value || (c.status || "(tanpa status)") === sel.value));
  $("coCount").textContent = list.length + (list.length === S.companies.length ? " perusahaan" : ` dari ${S.companies.length} perusahaan`);
  $("coBody").innerHTML = list.map(c => `<tr><td><strong>${esc(c.name)}</strong><div class="muted">${esc(c.slug)}</div></td>
    <td>${c.status ? `<span class="badge ${c.status === "Active" ? "ok" : "info"}">${esc(c.status)}</span>` : ""}</td>
    <td>${esc((c.expired || "").slice(0, 10))}</td><td class="r"><button class="btn" data-open="${esc(c.slug)}">Buka Data ›</button></td></tr>`).join("")
    || `<tr><td colspan="4" class="muted">Tidak ada perusahaan yang cocok.</td></tr>`;
  $("companies").querySelectorAll(".pager").forEach(x => x.remove()); paginate($("companies"), "co");
}
async function openCompany(slug) {
  await api("/api/connect", {server:S.server, slug});
  const c = S.companies.find(x => x.slug === slug);
  Object.assign(S, {slug, company: c ? c.name : slug, data:null, current:"", sim:null, xml:null, tab:{}, page:{}, sel:new Set(), back:"", f1:"", f2:"",
    settings:{...DEFAULTS, ...(slug === "contoh.demo" ? DEMO_SETTINGS : {}), ...store.get(slug + "_settings", {})}, invoiceEdits:store.get(slug + "_invoices", {}),
    nsfp:store.get(slug + "_nsfp", {}), push:null, ctx:store.get(slug + "_coretax", []), pick:null, q:"", custEdits:store.get(slug + "_customers", {}), itemEdits:store.get(slug + "_items", {}), history:store.get(slug + "_history", [])});
  S.settings.discount_mode ||= "persen";
  // daftar "sudah diexport" disimpan terpisah: riwayat dibatasi 50 unduhan, tandanya tidak boleh ikut hilang
  S.done = new Set([...store.get(slug + "_exported", []), ...S.history.flatMap(h => h.rows.map(r => r.id))]);
  $("coName").textContent = S.company; screen("app");
  go(S.settings.npwp ? "data" : "defaults");
  if (!S.settings.npwp) toast("Isi NPWP penjual dan cek nilai default dulu.");
}
function logout() {
  forget();
  S.dirty = false;
  Object.assign(S, {token:"", slug:"", sim:null, data:null, companies:[], sel:new Set()});
  $("view").innerHTML = ""; screen("login");
}

/* ---------- data ---------- */
async function load(keep, fresh, signal) {
  let data = await api("/api/preview", payload({fresh}), false, signal);
  if (moveBuyerEdits(data.faktur)) data = {...await api("/api/preview", payload({}), false, signal), seconds:data.seconds};
  const old = S.sel;
  S.data = data; S.xml = null;
  S.sel = new Set(data.faktur.filter(f => keep ? old.has(f.id) : !exported(f)).map(f => f.id));
}
// identitas pembeli disimpan per pelanggan, supaya semua faktur pelanggan yang sama ikut terlengkapi
const BUYER = ["idtype", "npwp", "docno", "tku", "name", "address", "email", "country"];
function moveBuyerEdits(faktur) {
  let moved = false;
  for (const f of faktur) {
    const e = S.invoiceEdits[f.id];
    for (const k of BUYER) if (e && k in e) { (S.custEdits[f.cust] ||= {})[k] = e[k]; delete e[k]; moved = true; }
  }
  if (moved) { store.set(S.slug + "_invoices", S.invoiceEdits); store.set(S.slug + "_customers", S.custEdits); }
  return moved;
}
// penanda tunggu saat menarik data: lamanya berjalan, tombol batal, dan batas waktu
const LOAD_LIMIT = 75;                                  // server memutus di 60 detik; lebih dari ini berarti jawabannya hilang
function showWaiting(stop) {
  const box = document.createElement("div"), start = Date.now();
  box.className = "note loading"; box.setAttribute("role", "status");
  box.innerHTML = `<span class="spin" aria-hidden="true"></span><span></span><button type="button" class="btn o s">Batalkan</button>`;
  box.querySelector("button").onclick = () => stop.abort("batal");
  const draw = () => {
    const sec = Math.round((Date.now() - start) / 1000);
    box.children[1].textContent = `Menarik data dari Zahir… ${sec} detik.` + (sec >= 15 ? " Penarikan pertama atau periode panjang bisa lebih lama. Jangan muat ulang halaman." : "");
    if (sec >= LOAD_LIMIT) stop.abort("lama");
  };
  draw(); $("filter").after(box);
  const timer = setInterval(draw, 1000);
  return {end() { clearInterval(timer); box.remove(); }};
}
const chosen = () => S.data ? S.data.faktur.filter(f => S.sel.has(f.id)) : [];
const SHORT = [[/^NPWP penjual/, "NPWP penjual"], [/^ID TKU penjual/, "ID TKU penjual"], [/^NPWP\/NIK/, "NPWP/NIK pembeli"], [/ID TKU pembeli/, "ID TKU pembeli"],
  [/Nama pembeli/, "Nama pembeli"], [/Alamat/, "Alamat pembeli"], [/negara/i, "Kode negara"], [/desimal/, "Jumlah > 2 desimal"], [/07\/08/, "Keterangan 07/08"], [/Kode transaksi/, "Kode transaksi"], [/diskon/i, "Cara hitung diskon"],
  [/tanpa PPN/, "Baris tanpa PPN"], [/satuan/i, "Kode satuan"], [/kode barang/i, "Kode barang/jasa"], [/nama barang/i, "Nama barang/jasa"], [/tanpa baris/, "Tanpa barang/jasa"]];
const short = msg => (SHORT.find(([re]) => re.test(msg)) || [0, msg])[1];
// status satu baris; tombol "Lengkapi" punya kolom sendiri
const status = (f, compact) => nsfpOf(f) ? `<span class="badge info" title="Nomor faktur pajak ${esc(nsfpOf(f).nsfp)}">Sudah ada NSFP</span>`
  : f.issues.length && compact ? `<span class="badge bad nowrap" title="${esc(f.issues.join(" · "))}">Perlu dilengkapi${f.issues.length > 1 ? ` (${f.issues.length})` : ""}</span>`
  : f.issues.length ? `<span class="status" title="${esc(f.issues.join(" · "))}"><span class="badge bad">${esc(short(f.issues[0]))}</span>${f.issues.length > 1 ? `<span class="muted">+${f.issues.length - 1} lagi</span>` : ""}</span>`
  : `<span class="badge ${exported(f) ? "info" : "ok"}">${exported(f) ? "Sudah diexport" : "Siap"}</span>`;
// pencarian di Pilih Transaksi: semua kata harus ada (nomor, pelanggan, tanggal, NPWP, nilai, status, atau nama barang/jasa)
let goodsOf = [null, null];                                       // nama barang per faktur, dihitung sekali per data
function found(rows) {
  const words = S.q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  if (goodsOf[0] !== S.data) {
    goodsOf = [S.data, new Map()];
    for (const d of S.data.detail) goodsOf[1].set(d.Baris, `${goodsOf[1].get(d.Baris) || ""} ${d["Nama Barang Jasa"] || ""}`);
  }
  return rows.filter(f => {
    const [m, d, y] = String(f["Tanggal Faktur"]).split("/");
    const text = [f.Referensi, f["Nama Pembeli"], `${d}/${m}/${y}`, f["NPWP/NIK Pembeli"], money(f.dpp), money(f.ppn), f.dpp, f.ppn, nsfpOf(f)?.nsfp,
      f.issues.length ? "perlu dilengkapi " + f.issues.join(" ") : exported(f) ? "sudah diexport" : "siap", goodsOf[1].get(f.BARIS)].join(" ").toLowerCase();
    return words.every(w => text.includes(w));
  });
}
// gambar ulang daftarnya saja, supaya kotak pencarian tidak kehilangan kursor
function search() {
  const next = document.createElement("div"); next.innerHTML = VIEWS.data[1]();
  for (const part of [".count", ".listbody", ".listfoot"]) $("view").querySelector(part).replaceWith(next.querySelector(part));
  delete S.page["data:0"];
  paginate($("view"), "data");
  $("view").querySelector(".scroller")?.scrollTo(0, 0);
}
const fixButton = f => f.issues.length && !nsfpOf(f) ? `<button class="btn o s" data-fix="${esc(f.id)}" aria-label="Lengkapi faktur ${esc(f.Referensi)}">Lengkapi</button>` : "";

// ---------- panduan pengguna: ubah teks di sini bila tampilan aplikasi berubah ----------
const GUIDE = [
  ["awal", "Pengaturan awal (sekali per perusahaan)", "defaults", `<ol>
    <li>Buka <b>Default &amp; Mapping</b>.</li>
    <li>Isi <b>NPWP penjual</b> 16 digit. NPWP badan lama 15 digit otomatis ditambah 0 di depan. Orang pribadi penduduk memakai NIK.</li>
    <li>Cek kode transaksi, kode barang, dan kode jasa. <b>Tarif PPN biarkan 12</b>: untuk kode 04 PPN efektifnya 11%.</li>
    <li><b>Cara hitung diskon</b> sudah diisi persen. Cocokkan satu faktur berdiskon dengan cetakan di Zahir.</li>
    <li><b>Deskripsi baris di Zahir</b>: teks yang diketik di baris faktur digabung ke nama barang/jasa, misalnya "Jasa Konsultasi - Implementasi". Pilih "Jangan dipakai" bila tidak perlu.</li>
    <li><b>Baris tanpa PPN di Zahir</b>: pilih apakah barisnya dikeluarkan dari file atau tetap dikenai PPN.</li>
    <li><b>Harga jual di Zahir</b>: pilih "Sudah termasuk PPN" bila harga di faktur sudah berikut pajak.</li>
    <li>Klik <b>Simpan pengaturan</b>.</li></ol>
    <p>Tab <b>Mapping satuan</b> terisi setelah data ditampilkan. Pilihan "Otomatis" memakai kode yang tertulis di dalam kurung.</p>`],
  ["pilih", "1. Pilih transaksi", "data", `<ol>
    <li>Isi <b>Dari tanggal</b> dan <b>Sampai tanggal</b>, lalu klik <b>Tampilkan</b>.</li>
    <li>Mencari faktur tertentu: ketik di kotak <b>Cari</b> (nomor, pelanggan, barang, tanggal, atau nilai). <b>Pilih hanya hasil ini</b> mengosongkan pilihan faktur lain.</li>
    <li>Centang faktur yang akan diproses. Faktur yang belum pernah diunduh otomatis tercentang.</li>
    <li>Lihat kolom <b>Status</b>. <b>Siap</b> bisa diexport. Label merah berarti ada yang harus dilengkapi.</li></ol>
    <p><b>Status export</b> mengatur daftar yang tampil: Belum diexport, Sudah diexport, atau Semua.</p>`],
  ["cek", "2. Cek & lengkapi", "review", `<ol>
    <li>Klik <b>Lengkapi</b> pada faktur bermasalah, atau klik nomor fakturnya.</li>
    <li>Perbaiki data transaksi, pembeli, atau barang/jasa.</li>
    <li>Banyak pembeli yang belum lengkap? Di <b>Default &amp; Mapping → Data pembeli</b> unduh daftar pelanggan sebagai Excel, isi NPWP/NIK dan alamatnya, unggah kembali, lalu klik <b>Proses &amp; terapkan data</b>. Faktur yang datanya sudah lengkap langsung berstatus Siap.</li>
    <li>Klik <b>Simpan</b>, atau <b>Simpan &amp; ke Generate XML</b>.</li></ol>
    <ul><li>Data <b>pembeli</b> berlaku untuk semua faktur pelanggan yang sama.</li>
    <li>Jenis, kode, dan satuan diingat per <b>nama barang/jasa</b>.</li>
    <li>Pembeli tanpa NPWP: pilih jenis identitas <b>NIK</b> lalu isi NIK. Untuk paspor atau lainnya, isi <b>Nomor dokumen</b>.</li>
    <li><b>Kode negara</b> 3 huruf. Indonesia memakai <b>IDN</b> (IND adalah India).</li>
    <li>Jumlah barang paling banyak 2 angka desimal. Bila lebih, ubah satuan atau jumlahnya di Zahir.</li>
    <li>Kode transaksi <b>07</b> dan <b>08</b> wajib memilih keterangan tambahan dan cap fasilitas.</li>
    <li><b>Hapus koreksi</b> mengembalikan data faktur ke data Zahir.</li></ul>`],
  ["xml", "3. Generate XML dan impor ke Coretax", "export", `<ol>
    <li>Buka <b>Generate XML</b>. Cek jumlah faktur, DPP, dan PPN.</li>
    <li>Klik <b>Preview XML</b> untuk memeriksa isi file.</li>
    <li>Klik <b>Unduh XML</b>. <b>Unduh Excel</b> menghasilkan template untuk converter Coretax.</li>
    <li>Bila faktur lebih banyak dari batas per file (bawaan <b>1.000</b>), hasilnya berupa <b>ZIP</b> berisi beberapa file XML bernomor urut. Ekstrak ZIP-nya, lalu impor file satu per satu di Coretax. Batasnya bisa diubah di <b>Default &amp; Mapping → Maksimal faktur per file XML</b>.</li>
    <li>Di Coretax buka <b>e-Faktur → Pajak Keluaran → Impor Data</b>, lalu pilih file XML.</li>
    <li>Setelah masuk, centang fakturnya, klik <b>Upload Faktur</b>, lalu tanda tangani secara elektronik.</li></ol>
    <p>Nomor seri faktur pajak (NSFP) tidak diisi di file XML. Coretax memberikannya setelah faktur diupload dan disetujui.</p>
    <ul><li>Faktur yang belum lengkap <b>tidak ikut</b> diexport.</li>
    <li>Setiap unduhan menandai faktur sebagai "Sudah diexport", walaupun belum diimpor ke Coretax.</li>
    <li>Bila impor gagal: perbaiki datanya, pilih <b>Status export: Semua</b>, centang faktur itu, lalu unduh lagi.</li></ul>`],
  ["simulasi", "Latihan dulu: Simulasi Upload", "sim", `<ol>
    <li>Di <b>Generate XML</b> klik <b>Coba di Simulasi</b>, atau buka <b>Simulasi Upload</b> lalu pilih file XML.</li>
    <li>Cek <b>Monitoring XML</b>. Bila validasi gagal, perbaiki datanya lalu impor ulang.</li>
    <li>Centang faktur draft, klik <b>Upload Faktur</b>, lalu <b>Konfirmasi Tanda Tangan</b>.</li></ol>
    <ul><li>Tidak ada yang dikirim ke DJP. Nomor berawalan <b>SIM-</b> bukan nomor faktur pajak.</li>
    <li>Lolos simulasi belum menjamin diterima Coretax, karena data wajib pajak hanya bisa diperiksa DJP.</li></ul>`],
  ["laporan", "4. Laporan", "report", `<ul>
    <li><b>Rekap PPN Keluaran</b>: DPP dan PPN per faktur.</li>
    <li><b>Ringkasan per masa pajak</b>: total per kode transaksi, kesiapan faktur, dan batas lapor SPT Masa PPN.</li>
    <li><b>Daftar Pajak Keluaran (Lampiran A-2)</b>, <b>Rekap per jenis penyerahan dan tarif</b>, dan <b>Rekap per pelanggan</b>: bahan memeriksa angka sebelum mengisi SPT.</li>
    <li><b>Pajak Masukan (Lampiran B-2)</b>: impor file Faktur Pajak Masukan dari Coretax.</li>
    <li><b>Pembelian Zahir vs Pajak Masukan Coretax</b>: tarik faktur pembelian yang sudah approved dari Zahir (hanya dibaca), lalu cocokkan dengan file Pajak Masukan. Pencocokan memakai DPP dan PPN yang sama persis. Bila penarikan terlalu lama, aplikasi berhenti dan memberi catatan: persempit periodenya lalu tarik lagi.</li>
    <li><b>Retur Penjualan</b>: tarik retur penjualan approved dari Zahir (hanya dibaca). Nota retur dibuat <b>pembeli</b> di Coretax; Anda menyetujuinya di <b>Retur Pajak Keluaran</b>, dan nilainya masuk SPT Masa PPN A.2 pada masa tanggal retur. Tidak ada XML yang dibuat di sini. Tandai status tiap retur (belum ada nota, dibuat pembeli, disetujui, tidak perlu); yang <b>disetujui</b> mengurangi PPN di Ringkasan SPT.</li>
    <li><b>Retur Pembelian</b>: tarik retur pembelian approved dari Zahir (hanya dibaca). Untuk retur pembelian, <b>Anda yang membuat nota retur</b> di Coretax (Retur Pajak Masukan), lalu penjual menyetujuinya. Tandai statusnya; yang <b>disetujui penjual</b> mengurangi pajak masukan di Ringkasan SPT. Retur tanpa PPN otomatis dianggap tidak perlu. Belum ada file XML retur pembelian.</li>
    <li><b>Ringkasan SPT Masa PPN (indikatif)</b>: perkiraan pajak keluaran dikurangi pajak masukan. Bukan hasil SPT.</li>
    <li><b>Detail per barang/jasa</b>: total qty, DPP, dan PPN per nama.</li>
    <li><b>Faktur belum siap</b>: daftar yang masih harus dilengkapi.</li>
    <li><b>Riwayat export</b>: semua unduhan dari browser ini.</li>
    <li><b>Rekonsiliasi dengan Coretax</b>: pilih file ekspor Faktur Pajak Keluaran dari Coretax, lalu lihat faktur yang belum ada di Coretax, nilai PPN yang beda, dan yang belum bernomor.</li>
    <li><b>Rekonsiliasi ERP vs export</b>: selisih PPN sekarang dengan saat diunduh.</li></ul>
    <p>Gunakan <b>Unduh CSV</b> atau <b>Cetak / PDF</b>. Laporan dicetak pada kertas A4 <b>landscape</b> dengan huruf yang lebih kecil supaya semua kolom muat. Di jendela cetak browser, biarkan skala <b>Default</b> atau <b>Sesuaikan</b> (Fit to page), dan pilih margin Default.</p>`],
  ["nsfp", "5. Ambil nomor faktur pajak", "report", `<ol>
    <li>Di Coretax, ekspor daftar <b>Faktur Pajak Keluaran</b> ke Excel atau CSV.</li>
    <li>Buka <b>Laporan</b>, pilih <b>Nomor faktur pajak (Coretax)</b>, lalu pilih file itu.</li>
    <li>Bila kolom tidak dikenali, pilih kolom <b>Referensi</b> dan <b>Nomor Faktur Pajak</b>.</li></ol>
    <ul><li>Tombol <b>Kirim nomor ke Zahir</b> memeriksa nomor dulu (17 digit, tidak ganda), menampilkan preview, lalu menulis nomor ke faktur penjualan di Zahir setelah Anda konfirmasi. Fitur ini baru aktif setelah administrator mengatur server (ZAHIR_NSFP_FIELD).</li>
    <li>Faktur yang sudah bernomor dianggap sudah diexport.</li>
    <li>Jangan mengubah dan menyimpan ulang file di Excel, karena nomor 17 digit bisa terpotong.</li></ul>`],
  ["kalender", "Kalender pajak dan checklist", "cal", `<ol>
    <li>Buka <b>Kalender Pajak</b>. Bagian atas memuat <b>batas waktu terdekat</b> yang belum selesai: unggah faktur pajak (tanggal 20), setor PPh (15), lapor SPT Masa PPh (20), setor dan lapor PPN (akhir bulan berikutnya).</li>
    <li>Pilih <b>Masa pajak</b> di checklist. Bila data masa itu sedang ditampilkan di Pilih Transaksi (periode satu bulan), langkah ini dicek otomatis: faktur lengkap, sudah diunduh, sudah bernomor, daftar Coretax diimpor, Pajak Masukan diimpor, retur penjualan dan pembelian diproses, pembelian dicocokkan.</li>
    <li>Langkah yang tidak bisa diketahui aplikasi (periksa ringkasan SPT, setor, dan lapor) ditandai manual: <b>Belum</b>, <b>Selesai</b>, atau <b>Tidak berlaku</b>. Tanda ini tersimpan di browser ini per perusahaan.</li>
    <li>Isi <b>Hari libur</b> (tanggal yyyy-mm-dd) bila ada libur nasional atau cuti bersama. Batas yang jatuh pada Sabtu, Minggu, atau tanggal itu bergeser ke hari kerja berikutnya.</li></ol>
    <ul><li>Ini pengingat, bukan pengganti Coretax. Aplikasi tidak melapor atau menyetor apa pun, dan DJP bisa memberi relaksasi, jadi cek pengumuman DJP untuk tanggal pastinya.</li>
    <li>Bukti potong PPh 21/26 dan PPh unifikasi belum dibuat di aplikasi ini, jadi statusnya diisi manual.</li></ul>`],
  ["fitur", "Daftar fitur per menu", "", `<p>Ringkasan semua menu dan fungsi di aplikasi ini.</p>
    <div class="fgrid"><section><h3>Halaman login</h3>
    <ul><li>Masuk dengan alamat server, email, dan kata sandi Zahir ERP. Server yang pernah dipakai disarankan otomatis, dan ikon mata menampilkan kata sandi.</li>
    <li>Data sesi login hilang saat tab ditutup. <b>Kata sandi tidak pernah disimpan.</b></li>
    <li>Tombol <b>Coba dengan data contoh</b> membuka perusahaan demo (50 faktur) tanpa akun, untuk berlatih.</li></ul></section>
    <section><h3>Daftar perusahaan</h3>
    <ul><li>Semua database yang bisa diakses akun Anda, dalam satu daftar yang bisa digulir.</li>
    <li>Kotak cari dan <b>filter status data</b> mempersempit daftar. Klik dua kali atau tombol <b>Buka</b> untuk masuk.</li>
    <li><b>Ganti perusahaan</b> dan <b>Keluar</b> selalu ada di kanan atas.</li></ul></section>
    <section><h3>Pilih Transaksi</h3>
    <ul><li>Mengambil faktur penjualan yang sudah disetujui di Zahir pada periode yang dipilih. Draft tidak ikut.</li>
    <li>Cari, filter <b>Status export</b>, pilih 100 atau 200 baris per halaman, centang untuk memilih.</li>
    <li>Status tiap faktur: Siap, atau label merah bila masih ada yang kurang.</li>
    <li>Tombol pintas ke Cek &amp; Lengkapi dan Generate XML.</li></ul></section>
    <section><h3>Cek &amp; Lengkapi</h3>
    <ul><li>Tab <b>Transaksi &amp; Pembeli</b> dan <b>Barang / jasa</b>: kode transaksi, data pembeli (NPWP/NIK/paspor, TKU, alamat, email, negara), jenis, kode, dan satuan barang.</li>
    <li>Isian lama otomatis terisi dari master pelanggan Zahir. NPWP atau TKU yang kosong diisi nol sesuai aturan.</li>
    <li>Tombol <b>Keterangan Faktur PK</b> membuka penjelasan kode transaksi.</li>
    <li>Hasil koreksi disimpan di browser dan dipakai lagi saat generate berikutnya. <b>Hapus koreksi</b> mengembalikan ke data Zahir.</li></ul></section>
    <section><h3>Generate XML</h3>
    <ul><li>Preview isi XML sebelum diunduh, unduh XML (otomatis ZIP bila melebihi batas per file), dan unduh template Excel.</li>
    <li>Tombol <b>Coba di Simulasi</b> membawa file langsung ke Simulasi Upload.</li>
    <li>Faktur yang belum lengkap tidak ikut diexport.</li></ul></section>
    <section><h3>Simulasi Upload</h3>
    <ul><li>Meniru alur impor Coretax: Impor Data, Monitoring XML, Upload Faktur, tanda tangan elektronik. Tidak ada yang dikirim ke DJP.</li>
    <li>Memeriksa file terhadap aturan format XML dan kelengkapan data. Keabsahan NPWP/NIK hanya bisa diperiksa DJP.</li>
    <li>Nomor hasil simulasi berawalan <b>SIM-</b>.</li></ul></section>
    <section><h3>Laporan</h3>
    <ul><li><b>Rekap PPN Keluaran</b>, <b>Ringkasan per masa pajak</b>, <b>Lampiran A-2</b>, rekap per jenis penyerahan/tarif dan per pelanggan, <b>Detail per barang/jasa</b>, <b>Faktur belum siap</b>, <b>Riwayat export</b>.</li>
    <li><b>Pajak Masukan (B-2)</b>, <b>Pembelian Zahir vs Pajak Masukan Coretax</b>, <b>Retur Penjualan</b> (pengurang pajak keluaran), <b>Retur Pembelian</b> (pengurang pajak masukan), dan <b>Ringkasan SPT Masa PPN</b> (indikatif).</li>
    <li><b>Nomor faktur pajak (Coretax)</b>: membawa NSFP dari ekspor Coretax ke aplikasi, dan bisa mengirimnya ke Zahir.</li>
    <li><b>Rekonsiliasi dengan Coretax</b> dan <b>Rekonsiliasi ERP vs export</b>.</li>
    <li>Semua laporan bisa <b>Unduh CSV</b> atau <b>Cetak / PDF</b> (A4 landscape, semua kolom muat).</li></ul></section>
    <section><h3>Kalender Pajak</h3>
    <ul><li><b>Batas waktu terdekat</b>: unggah faktur, setor dan lapor PPh, setor dan lapor PPN, SPT Tahunan, dengan sisa hari.</li>
    <li><b>Checklist masa pajak</b>: langkah yang dicek otomatis dari data aplikasi dan langkah yang ditandai manual, dengan persentase selesai.</li>
    <li><b>Hari libur</b>: tanggal tambahan untuk menggeser batas waktu.</li></ul></section>
    <section><h3>Default &amp; Mapping</h3>
    <ul><li><b>Nilai default</b>: NPWP dan TKU penjual, kode transaksi/barang/jasa, tarif PPN, cara hitung diskon, deskripsi baris, baris tanpa PPN, harga termasuk PPN, maksimal faktur per file XML.</li>
    <li><b>Mapping satuan</b>: satuan Zahir ke kode satuan Coretax.</li>
    <li><b>Data pembeli</b>: isi massal lewat Excel.</li>
    <li><b>Cadangan</b>: unduh dan pulihkan semua pengaturan dan koreksi perusahaan.</li></ul></section>
    <section><h3>Panduan</h3>
    <ul><li><b>Cara pakai aplikasi</b> (halaman ini), <b>FAQ</b> per kategori, <b>Keterangan Faktur PK</b>, dan <b>Riwayat versi</b>.</li>
    <li>Nomor versi tampil di bawah menu samping.</li></ul></section>
    <section><h3>Tata letak</h3>
    <ul><li>Menu samping tetap di tempat saat halaman digulir. Dialog konfirmasi tampil di dalam aplikasi.</li>
    <li>Latar animasi atom hanya hiasan dan tidak memengaruhi data.</li></ul></section></div>`],
  ["simpan", "Penyimpanan data", "", `<p>Aplikasi ini <b>tidak punya database sendiri</b> dan <b>tidak pernah mengubah data di Zahir</b>. Data faktur hanya dibaca (SELECT), lalu diolah di layar Anda.</p>
    <h3>Yang disimpan di browser Anda</h3>
    <p>Disimpan per perusahaan, di browser dan komputer yang dipakai:</p>
    <ul>
      <li><b>Default &amp; Mapping</b>: NPWP penjual, TKU, kode, tarif PPN, cara hitung diskon, mapping satuan.</li>
      <li><b>Koreksi</b>: isian di Cek &amp; Lengkapi (data pembeli, kode transaksi, jenis/kode/satuan barang).</li>
      <li><b>Riwayat export</b> (50 terakhir) dan penanda faktur yang sudah diexport.</li>
      <li><b>Nomor faktur pajak</b> hasil impor dari Coretax, dan baris ekspor Coretax untuk rekonsiliasi (bila tidak terlalu besar).</li>
      <li><b>Cadangan</b>: Default &amp; Mapping → Cadangan mengunduh semua isian di atas ke satu file untuk dipindah ke komputer lain.</li>
      <li>Di halaman login: alamat server (beserta daftar server yang pernah dipakai) dan email, supaya tidak mengetik ulang. <b>Kata sandi tidak pernah disimpan.</b></li>
      <li>Pilihan baris per halaman.</li>
    </ul>
    <p><b>Tetap ada</b> setelah refresh, <b>Keluar</b>, tutup browser, dan ganti perusahaan. Setiap perusahaan punya simpanan sendiri, jadi tidak tercampur.</p>
    <h3>Yang hanya ada selama sesi</h3>
    <ul>
      <li><b>Token login</b>: hilang saat tab ditutup atau Anda klik <b>Keluar</b>. Setelah itu login lagi.</li>
      <li><b>Daftar faktur yang ditarik</b> dan centang pilihan: hilang saat Keluar atau refresh, tarik lagi lewat <b>Tampilkan</b>.</li>
      <li><b>Simulasi Upload</b>: hilang saat refresh atau Keluar. Simpan file XML-nya bila perlu.</li>
      <li>Di server aplikasi, data faktur hanya singgah di memori sekitar 3 menit supaya penarikan ulang lebih cepat. Tidak ditulis ke disk.</li>
    </ul>
    <h3>Kapan data bisa hilang</h3>
    <ul>
      <li>Anda menghapus data browser (riwayat, cookie, "data situs").</li>
      <li>Memakai jendela <b>penyamaran/incognito</b>: semuanya hilang saat jendela ditutup.</li>
      <li>Berpindah browser atau komputer: isian tidak ikut, harus diisi lagi.</li>
      <li>Tombol <b>Hapus koreksi</b>: hanya menghapus koreksi faktur/barang itu.</li>
    </ul>
    <div class="note"><b>Konsekuensinya:</b> pengaturan tidak otomatis dibagi ke pengguna lain, walaupun perusahaannya sama. Setiap orang atau komputer mengisi Default &amp; Mapping sendiri. Komputer bersama sebaiknya tidak dipakai menyimpan data perusahaan: bersihkan data situs setelah selesai.</div>`],
  ["kendala", "Kendala yang sering muncul", "", `<dl class="faq">
    <dt>NPWP penjual belum 16 digit</dt><dd>Isi di Default &amp; Mapping, lalu klik Simpan pengaturan.</dd>
    <dt>Baris tanpa PPN di Zahir</dt><dd>Pilih perlakuannya di Default &amp; Mapping.</dd>
    <dt>Ada faktur yang tidak muncul</dt><dd>Faktur draft atau belum disetujui di Zahir tidak diambil. Jumlahnya tertulis di bawah daftar.</dd>
    <dt>Daftar faktur kosong</dt><dd>Cek periode dan pilihan Status export.</dd>
    <dt>Data di Zahir sudah diubah tetapi belum berubah di sini</dt><dd>Klik Tampilkan untuk menarik data terbaru.</dd>
    <dt>Sesi berakhir atau token ditolak</dt><dd>Login ulang.</dd>
    <dt>Email atau password salah</dt><dd>Cek nama server, email, dan kata sandi. Aplikasi membaca kunci akses (client) otomatis dari web server itu. Bila tetap ditolak padahal akun benar, hubungi pengembang aplikasi dengan menyebut nama servernya.</dd></dl>`],
  ["perhatian", "Hal yang perlu diperhatikan", "", `<ul>
    <li>Pengaturan, koreksi, dan riwayat export tersimpan <b>di browser ini saja</b>. Pengguna atau komputer lain tidak melihatnya, jadi hati-hati export ganda.</li>
    <li>Menghapus data browser ikut menghapus semuanya.</li>
    <li>Koreksi di aplikasi ini <b>tidak mengubah data di Zahir</b>.</li>
    <li>Diskon atas total faktur, biaya lain, uang muka, dan retur <b>belum dihitung</b>.</li>
    <li>Sebelum export banyak, coba impor 1–2 faktur dan cocokkan angkanya dengan faktur di Zahir.</li></ul>`],
];

// ---------- tab dan halaman bernomor: semua isian tetap ada di DOM, yang tidak aktif hanya disembunyikan ----------
// preview tabel Coretax: isinya diambil dari server, sama persis dengan sheet Faktur dan DetailFaktur di Excel
const TABLE_CAP = 500;
const tableFresh = ready => S.table && S.table.data === S.data && S.table.key === ready.map(f => f.id).join(",");
function sheetHtml(s) {
  const num = i => typeof s.rows[0]?.[i] === "number";
  const shown = S.tableAll ? s.rows : s.rows.slice(0, TABLE_CAP);
  const more = s.rows.length - shown.length;
  return `<div class="scroller all">${table(s.cols.map((c, i) => [esc(c), num(i) ? "r" : ""]),
    shown.map(r => r.map(v => typeof v === "number" ? esc(nf.format(v)) : esc(v))))}</div>
    ${more > 0 ? `<div class="note">Menampilkan ${shown.length} dari ${s.rows.length} baris. <button type="button" class="link" id="tableAll">Tampilkan semua</button> (file unduhan selalu lengkap).</div>` : ""}`;
}
function coretaxTable() {
  const t = S.table;
  return `<div class="card stack"><div class="muted">Isinya sama persis dengan Excel dan XML yang akan diunduh: ${t.faktur.rows.length} faktur dan ${t.detail.rows.length} baris barang/jasa. NPWP penjual: <b>${esc(t.npwp) || "belum diisi"}</b>. Bila sudah sesuai, lanjut Unduh XML atau Unduh Excel di atas.</div>
    ${tabs("coretax", [["faktur", `Faktur (${t.faktur.rows.length})`, sheetHtml(t.faktur)], ["detail", `DetailFaktur (${t.detail.rows.length})`, sheetHtml(t.detail)]])}</div>`;
}
function tabs(key, items) {
  const cur = items.some(t => t[0] === S.tab[key]) ? S.tab[key] : items[0][0];
  return `<div class="tabs noprint" role="tablist">${items.map(([id, label]) => `<button type="button" role="tab" aria-selected="${id === cur}" data-tab="${key}:${id}">${label}</button>`).join("")}</div>
    ${items.map(([id, , html]) => `<div class="panel stack" data-panel="${key}:${id}" ${id === cur ? "" : "data-off"}>${html}</div>`).join("")}`;
}
function showTab(name) {
  const [key, id] = name.split(":"); S.tab[key] = id;
  document.querySelectorAll(`[data-tab^="${key}:"]`).forEach(b => b.setAttribute("aria-selected", b.dataset.tab === name));
  document.querySelectorAll(`[data-panel^="${key}:"]`).forEach(p => p.toggleAttribute("data-off", p.dataset.panel !== name));
  if (key === "defaults") document.querySelector(".savebar")?.toggleAttribute("data-off", ["pembeli", "cadangan", "koreksi"].includes(id));
}
function paginate(root, prefix) {
  const phone = innerWidth <= 600, rowsPer = phone ? 4 : Math.min(10, Math.max(6, Math.floor((innerHeight - 360) / 50)));
  const groups = [...root.querySelectorAll("tbody")].filter(b => !b.closest(".all") && (phone || !b.closest(".guide"))).map(b => [b, rowsPer, b.closest("table")])
    .map(([box, size, table]) => [box, box.closest(".scroller") && !phone ? S.per : size, table.closest(".scroller") || table])
    .concat([...root.querySelectorAll("[data-pager]")].map(b => [b, +b.dataset.pager, b]));
  groups.forEach(([box, size, after], n) => {
    const items = [...box.children];
    if (items.length <= size) return;
    const key = `${prefix}:${n}`, last = Math.ceil(items.length / size) - 1, nav = document.createElement("div");
    nav.className = "pager noprint";
    const draw = to => {
      const p = S.page[key] = Math.max(0, Math.min(to, last));
      items.forEach((el, x) => el.classList.toggle("off", x < p * size || x >= (p + 1) * size));
      nav.innerHTML = `<span class="muted">${p * size + 1}–${Math.min((p + 1) * size, items.length)} dari ${items.length}</span>
        <button type="button" class="btn o s" ${p ? "" : "disabled"}>‹ Sebelumnya</button><span class="muted">Hal ${p + 1}/${last + 1}</span><button type="button" class="btn o s" ${p < last ? "" : "disabled"}>Berikutnya ›</button>`;
      const [prev, next] = nav.querySelectorAll("button");
      const turn = to => { draw(to); if (after.classList.contains("scroller")) after.scrollTop = 0; };
      prev.onclick = () => turn(p - 1); next.onclick = () => turn(p + 1);
    };
    box.reveal = el => draw(Math.floor(items.findIndex(x => x.contains(el)) / size));
    draw(S.page[key] || 0);
    const foot = after.parentElement.querySelector(":scope > .listfoot");   // satu baris dengan keterangan daftar
    foot ? foot.append(nav) : after.after(nav);
  });
}
// tampilkan tab dan halaman tempat sebuah isian berada
function reveal(el) {
  const panel = el.closest("[data-panel]"); if (panel) showTab(panel.dataset.panel);
  for (let x = el; x; x = x.parentElement) if (x.reveal) x.reveal(el);
}

// satu menu Panduan, dua bagian: cara pakai aplikasi dan keterangan faktur PK
function guideView() {
  const mode = ["pk", "faq", "log"].includes(S.guide) ? S.guide : "pakai", pk = mode === "pk";
  const part = (id, label) => `<button type="button" class="btn s ${id === mode ? "b" : "o"}" aria-pressed="${id === mode}" data-view="help" data-guide="${id}">${label}</button>`;
  const body = mode === "log"
    ? `<div class="card stack logbox"><h2>Riwayat versi</h2>${CHANGELOG.map((c, i) => `<div class="logv"><h3>Versi ${c.v}${i ? "" : ' <span class="badge-now">terbaru</span>'}${c.date ? ` <span class="muted">· ${new Date(c.date).toLocaleDateString("id-ID", {day:"numeric", month:"long", year:"numeric"})}</span>` : ""}</h3><ul>${c.items.map(t => `<li>${esc(t)}</li>`).join("")}</ul></div>`).join("")}</div>`
    : mode === "faq"
    ? tabs("faq", FAQ.map(([id, title, qa]) => [id, `${title} <span class="muted">(${qa.length})</span>`, `<div class="card stack"><h2>${title}</h2><div class="faqlist">${qa.map(([q, a]) => `<details><summary>${q}</summary>${a}</details>`).join("")}</div></div>`]))
    : pk
    ? tabs("info", infoCards().map(([id, title, html]) => [id, title, `<div class="card stack"><h2>${title}</h2>${html}</div>`]))
    : tabs("help", GUIDE.map(([id, title, view, html]) => [id, title, `<div class="card stack"><div class="gtitle"><h2>${title}</h2>${view ? `<button class="btn b s noprint" data-view="${view}">Buka menu ini ›</button>` : ""}</div><div class="gbody">${html}</div></div>`]));
  return `<div class="stack guide">
    <div class="card stack"><div class="guide-head"><h1>Panduan</h1>${part("pakai", "Cara pakai aplikasi")}${part("faq", "FAQ")}${part("pk", "Keterangan Faktur PK")}${part("log", "Riwayat versi")}
      <div class="note">${mode === "log" ? `Versi berjalan: <b>${VERSION}</b>. Bila angkanya belum berubah setelah update, tekan Ctrl+F5.` : mode === "faq" ? "Pertanyaan yang sering muncul, per kategori. Klik pertanyaan untuk membuka jawabannya." : pk
        ? `Ringkasan, bukan salinan dokumen resmi (PER-11/PJ/2025, PMK 131/2024, format XML DJP). Untuk kepastian, lihat <a href="https://pajak.go.id/id/kenali-coretax/spt-tahunan/template-xml" target="_blank" rel="noopener">halaman template DJP</a> atau hubungi Kring Pajak 1500200.`
        : "Urutan kerja: <b>Pilih Transaksi → Cek &amp; Lengkapi → Generate XML → Simulasi Upload → impor di Coretax</b>."}</div>
      <button type="button" class="btn o s noprint" id="print">Cetak / PDF</button></div></div>
    ${body}</div>`;
}

// satu baris barang/jasa di Cek & Lengkapi
function lineRow(d, i) {
  const name = d["Nama Barang Jasa"] || "";
  const info = [d["Satuan Zahir"] && `Satuan Zahir: ${d["Satuan Zahir"]}`, d["Pajak Zahir"] && `Pajak di Zahir: ${d["Pajak Zahir"]}`, d.Kurs && d.Kurs !== 1 && `Kurs: ${money(d.Kurs)}`].filter(Boolean).join(" · ");
  const other = String(d["Teks Zahir"] || "").split(" · ").filter(t => t && !name.includes(t.slice(t.indexOf(": ") + 2)));   // yang belum masuk ke nama
  const note = other.length ? `Teks di baris Zahir: ${other.join(" · ")}` : d["Teks Terbaca"] === false ? "Deskripsi baris tidak bisa dibaca dari database ini."
    : !name && !d["Teks Zahir"] ? "Baris ini tidak punya teks deskripsi di database." : "";
  return [`<div>${!name || (S.itemEdits[d.key] || {}).name ? `<input data-line="${i}" data-k="name" value="${esc(name)}" placeholder="Isi nama barang/jasa" aria-label="Nama barang/jasa">` : `<strong>${esc(name)}</strong>`}
      ${info || note ? `<small>${esc([info, note].filter(Boolean).join(" · "))}</small>` : ""}</div>`,
    `<select data-line="${i}" data-k="opt" aria-label="Jenis">${options([["A","Barang"],["B","Jasa"]], d["Barang/Jasa"])}</select>`,
    `<input data-line="${i}" data-k="code" value="${esc(d["Kode Barang Jasa"])}" aria-label="Kode barang/jasa">`,
    `<select data-line="${i}" data-k="unit" aria-label="Satuan Coretax">${options(UNITS.map(([c, n]) => [c, `${c} ${n}`]), d["Nama Satuan Ukur"])}</select>`,
    ...["Jumlah Barang Jasa", "Harga Satuan", "Total Diskon", "DPP", "DPP Nilai Lain", "PPN"].map(k => money(d[k]))];
}

const VIEWS = {
  help: ["Panduan", () => guideView()],

  data: ["Pilih Transaksi", () => {
    const rows = S.data ? S.data.faktur.filter(f => S.show === "all" || (S.show === "done") === exported(f)) : [];
    if (S.data) S.sel = new Set(rows.filter(f => S.sel.has(f.id)).map(f => f.id));   // yang terlihat = yang terpilih
    const ready = chosen().filter(f => !f.issues.length).length;
    const n = chosen().length;
    const shown = S.data ? found(rows) : [];
    const hidden = n - shown.filter(f => S.sel.has(f.id)).length;    // terpilih tetapi tidak tampil karena pencarian
    return `<div class="stack list-view"><form class="card filterbar" id="filter">
      ${field("Dari tanggal", input("d1", S.f1 || S.d1, 'type="date" required'))}
      ${field("Sampai tanggal", input("d2", S.f2 || S.d2, 'type="date" required'))}
      ${field("Status export", select("show", [["pending","Belum diexport"],["done","Sudah diexport"],["all","Semua"]], S.show))}
      <button class="btn b">Tampilkan</button></form>
      <div class="card list"><div class="between"><div class="count"><h1>Faktur Penjualan</h1>
          ${S.data ? `<span class="muted" title="Periode ${dmy(S.d1)} s/d ${dmy(S.d2)}">${S.q.trim() ? `${shown.length} dari ${rows.length}` : rows.length} faktur</span>` : ""}</div>
        ${S.data ? `<input type="search" id="q" class="find" value="${esc(S.q)}" placeholder="Cari nomor, pelanggan, barang, tanggal…" aria-label="Cari transaksi" autocomplete="off">` : ""}
        ${S.data ? `<div class="row"><label class="per">Baris per halaman <select id="per">${options([["100","100"],["200","200"]], String(S.per))}</select></label><button class="btn o s" data-view="review" ${n ? "" : "disabled"}>Cek &amp; Lengkapi (${n})</button>
          <button class="btn s" data-view="export" ${ready ? "" : "disabled"}>Generate XML (${ready}) ›</button></div>` : ""}</div>
      ${!S.data ? `<p class="muted listbody">Pilih periode lalu klik <b>Tampilkan</b>.</p>` : !rows.length ? `<p class="muted listbody">Tidak ada faktur untuk periode dan status export ini.</p>`
        : !shown.length ? `<p class="muted listbody">Tidak ada faktur yang cocok dengan "${esc(S.q.trim())}".</p>`
        : `<div class="scroller listbody">` + table([[`<input type="checkbox" id="all" aria-label="Pilih semua" title="Pilih semua yang tampil" ${shown.every(f => S.sel.has(f.id)) ? "checked" : ""}>`],["Faktur"],["Tanggal"],["Pelanggan"],["Kurs","r"],["DPP (Rp)","r"],["PPN (Rp)","r"],["Status"],["","r"]],
        shown.map(f => [`<input type="checkbox" data-sel="${esc(f.id)}" aria-label="Pilih ${esc(f.Referensi)}" ${S.sel.has(f.id) ? "checked" : ""}>`,
          `<button class="link nowrap" data-edit="${esc(f.id)}" title="Buka faktur">${esc(f.Referensi)}</button>`,
          `<span class="nowrap">${esc(f["Tanggal Faktur"].replace(/(\d+)\/(\d+)\/(\d+)/, "$2/$1/$3"))}</span>`,
          esc(f["Nama Pembeli"]), kursOf(f) !== 1 ? `<span class="badge">${money(kursOf(f))}</span>` : "1", money(f.dpp), money(f.ppn), status(f, true), fixButton(f)])) + `</div>`}
      <div class="listfoot">${S.data && rows.length ? `<span class="${n > ready ? "alert" : "muted"}">Terpilih ${n}: ${ready} siap, ${n - ready} perlu dilengkapi.${n > ready ? " Klik tombol Lengkapi pada faktur yang ditandai." : ""}</span>` : ""}
        ${S.q.trim() && shown.length && (hidden || n !== shown.length) ? `<span>${hidden ? `${hidden} di antaranya di luar hasil pencarian.` : ""} <button type="button" class="link" id="only">Pilih hanya ${shown.length} hasil ini</button></span>` : ""}
        ${S.data && S.data.notes.length ? `<span class="warn">${S.data.notes.map(esc).join(" ")}</span>` : ""}</div></div></div>`;
  }],

  review: ["Cek & Lengkapi", () => {
    const list = chosen();
    if (!list.length) return empty();
    const f = list.find(x => x.id === S.current) || list.find(x => x.issues.length) || list[0];
    S.current = f.id;
    const lines = linesOf(f), trx = f["Kode Transaksi"];
    const at = list.indexOf(f);
    return `<div class="stack review-view"><div class="card filterbar">${field(`Faktur ${at + 1} dari ${list.length}`, select("pick", list.map(x => [x.id, `${x.Referensi} · ${x["Nama Pembeli"]}${x.issues.length ? " (perlu dilengkapi)" : ""}`]), f.id))}
        <button type="button" class="btn o s" data-view="data">‹ Daftar transaksi</button>
        <button type="button" class="btn o s" data-go="${esc(list[at - 1]?.id || "")}" ${at ? "" : "disabled"}>‹ Sebelumnya</button>
        <button type="button" class="btn o s" data-go="${esc(list[at + 1]?.id || "")}" ${at < list.length - 1 ? "" : "disabled"}>Berikutnya ›</button>${f.issues.length ? "" : `<span class="badge ok">Sudah lengkap</span>`}</div>
      ${nsfpOf(f) ? `<div class="note good">Nomor faktur pajak: <b>${esc(nsfpOf(f).nsfp)}</b>. Faktur ini sudah ada di Coretax, jangan diimpor lagi.</div>` : ""}
      ${kursOf(f) !== 1 ? `<div class="note">Faktur valas: kurs <b>${money(kursOf(f))}</b> (kurs yang diinput di Zahir). Pastikan sama dengan kurs pajak KMK pada tanggal faktur.</div>` : ""}
      ${f.issues.length ? `<div class="note issues"><b>Perlu dilengkapi:</b> ${f.issues.map(esc).join(" · ")}</div>` : ""}
      <form id="invoice" class="stack">
      ${tabs("review", [["umum", "Transaksi &amp; Pembeli", `<div class="card stack"><div class="between"><h2>Transaksi</h2><button type="button" class="btn o s" data-view="help" data-guide="pk">Arti kolom dan kode ›</button></div>
        <div class="grid">${field("Kode transaksi", select("trx", trxList(), trx))}
          ${field("Keterangan tambahan", select("ket", refList(S.cfg.ket, trx), f["Keterangan Tambahan"]))}
          ${field("Cap fasilitas", select("cap", refList(S.cfg.cap, trx), f["Cap Fasilitas"]))}</div></div>
      <div class="card stack"><div><h2>Pembeli</h2><div class="muted">Berlaku untuk semua faktur pelanggan ini.</div></div>
        <div class="grid">${field("Nama pembeli", input("name", f["Nama Pembeli"]))}${field("Email", input("email", f["Email Pembeli"]))}<div class="wide">${field("Alamat", input("address", f["Alamat Pembeli"]))}</div></div>
        <div class="grid">${field("Jenis identitas", select("idtype", [["TIN","TIN (NPWP)"],["National ID","NIK"],["Passport","Paspor"],["Other ID","Lainnya"]], f["Jenis ID Pembeli"]))}
          ${field("NPWP / NIK", input("npwp", f["NPWP/NIK Pembeli"]))}
          ${field("ID TKU pembeli", input("tku", f["ID TKU Pembeli"]))}
          ${field("Nomor dokumen (selain NPWP/NIK)", input("docno", f["Nomor Dokumen"]))}
          ${field("Kode negara", input("country", f["Negara Pembeli"], 'maxlength="3" placeholder="IDN"'))}</div></div>`],
      ["barang", `Barang / jasa (${lines.length})`, `<div class="card list">
        <div class="between"><div class="count"><h2>Barang / jasa</h2><span class="muted">Jenis, kode, dan satuan diingat per nama.</span></div>
          <label class="per">Baris per halaman <select id="per">${options([["100","100"],["200","200"]], String(S.per))}</select></label></div>
        <div class="scroller lines">${table([["Nama barang/jasa"],["Jenis"],["Kode"],["Satuan Coretax"],["Qty","r"],["Harga (Rp)","r"],["Diskon","r"],["DPP","r"],["DPP nilai lain","r"],["PPN","r"]],
          lines.map((d, i) => lineRow(d, i)))}</div>
        <div class="listfoot">${[["Total DPP", f.dpp], ["Total DPP nilai lain", f.other], ["Total PPN", f.ppn]].map(([n, v]) => `<span>${n} <b>${money(v)}</b></span>`).join("")}
          ${(S.settings.dpp_lain_codes || []).includes(trx) ? `<span class="warn">PPN ${money(S.settings.vat_rate)}% × DPP nilai lain (11/12 × DPP), efektif ${money(Math.round(S.settings.vat_rate * 11 / 12 * 100) / 100)}%)</span>` : ""}</div></div>`]])}
      <div class="actions"><button type="button" class="btn d" id="reset">Hapus koreksi</button><span class="grow"></span>
        <button class="btn">Simpan</button><button class="btn b" id="next">Simpan &amp; ke Generate XML ›</button></div></form></div>`;
  }],

  export: ["Generate XML", () => {
    const list = chosen(), ready = list.filter(f => !f.issues.length), bad = list.filter(f => f.issues.length);
    if (!list.length) return empty();
    const off = ready.length ? "" : "disabled";
    const xml = S.xml ? (S.xml.length > 30000 ? S.xml.slice(0, 30000) + "\n… (preview dipotong, file unduhan tetap lengkap)" : S.xml) : "";
    const head = [["Faktur"],["Pelanggan"],["DPP (Rp)","r"],["PPN (Rp)","r"]];
    const cells = f => [esc(f.Referensi), esc(f["Nama Pembeli"]), money(f.dpp), money(f.ppn)];
    return `<div class="stack export-view">${notes()}<div class="card stack"><h1>${ready.length} faktur siap diexport</h1>
      <dl class="nums total">${[["DPP", sum(ready,"dpp")], ["DPP nilai lain", sum(ready,"other")], ["PPN", sum(ready,"ppn")]].map(([n, v]) => `<div><dt>${n} (Rp)</dt><dd>${money(v)}</dd></div>`).join("")}</dl>
      <div class="row"><button class="btn" id="download" ${off}>Unduh XML</button><button class="btn b" id="toSim" ${off}>Coba di Simulasi ›</button><button class="btn o" id="makeTable" ${off}>Preview tabel Coretax</button><button class="btn o" id="makeXml" ${off}>Preview XML</button>
        <button class="btn o" id="xlsx" ${off}>Unduh Excel</button></div>
      ${+S.settings.xml_max && ready.length > +S.settings.xml_max ? `<div class="note">${ready.length} faktur akan dipecah menjadi ${Math.ceil(ready.length / S.settings.xml_max)} file XML (maksimal ${S.settings.xml_max} per file) dalam satu ZIP. Ubah batasnya di Default &amp; Mapping.</div>` : ""}
      <div class="muted">XML diimpor di Coretax: e-Faktur → Pajak Keluaran → Impor Data, lalu Upload Faktur. Excel berisi template faktur untuk converter Coretax. Setiap unduhan menandai faktur sebagai "Sudah diexport".</div></div>
      ${tabs("export", [
        ...(ready.length ? [["siap", `Faktur yang diexport (${ready.length})`, `<div class="card list"><div class="scroller all">${table(head, ready.map(cells))}</div></div>`]] : []),
        ...(bad.length ? [["belum", `Belum lengkap (${bad.length})`, `<div class="card list"><div class="note issues">${bad.length} faktur belum lengkap dan <b>tidak ikut</b> diexport.</div>
          <div class="scroller all">${table([["Faktur"],["Pelanggan"],["Status"],["","r"]], bad.map(f => [esc(f.Referensi), esc(f["Nama Pembeli"]), status(f), fixButton(f)]))}</div></div>`]] : []),
        ...(tableFresh(ready) ? [["tabel", "Tabel Coretax", coretaxTable()]] : []),
        ...(S.xml ? [["xml", "Preview XML", `<div class="card list"><div class="scroller all"><pre>${esc(xml)}</pre></div></div>`]] : [])])}</div>`;
  }],

  sim: ["Simulasi Upload", () => simView()],
  cal: ["Kalender Pajak", () => calView()],

  report: ["Laporan", () => {
    const all = S.data ? S.data.faktur : [];
    const has = S.report === "history" ? S.history.length > 0 : S.report === "nsfp" ? all.length > 0 || Object.keys(S.nsfp).length > 0 : S.report === "pm" ? pmRows().length > 0 : S.report === "pmz" ? !!(S.pmz && S.pmz.slug === S.slug) : S.report === "retur" ? !!(S.retur && S.retur.slug === S.slug) : S.report === "returb" ? !!(S.returb && S.returb.slug === S.slug) : all.length > 0;
    const pickers = `<div class="card row noprint">${field("Laporan", select("report", [["rekap","Rekap PPN Keluaran"],["masa","Ringkasan per masa pajak"],["a2","Daftar Pajak Keluaran (Lampiran A-2)"],["jenis","Rekap per jenis penyerahan dan tarif"],["cust","Rekap per pelanggan"],["pm","Pajak Masukan (Lampiran B-2, dari Coretax)"],["pmz","Pembelian Zahir vs Pajak Masukan Coretax"],["retur","Retur Penjualan (pengurang Pajak Keluaran)"],["returb","Retur Pembelian (pengurang Pajak Masukan)"],["spt","Ringkasan SPT Masa PPN (indikatif)"],["item","Detail per barang/jasa"],["bad","Faktur belum siap"],["history","Riwayat export"],["nsfp","Nomor faktur pajak (Coretax)"],["ctx","Rekonsiliasi dengan Coretax"],["recon","Rekonsiliasi ERP vs export"]], S.report))}
      <button class="btn o" id="csv" ${has ? "" : "disabled"}>Unduh CSV</button><button class="btn" id="print" ${has ? "" : "disabled"}>Cetak / PDF</button></div>`;
    let body;
    if (S.report === "history") body = table([["Waktu"],["Periode"],["Format"],["Faktur","r"],["PPN (Rp)","r"]],
      S.history.map(h => [esc(new Date(h.at).toLocaleString("id-ID")), esc(h.period.split(" s/d ").map(dmy).join(" s/d ")), esc(h.fmt.toUpperCase()), h.rows.length, money(sum(h.rows,"ppn"))]));
    else if (S.report === "nsfp") body = nsfpReport(all);
    else if (S.report === "pm") body = pmReport();
    else if (S.report === "pmz") body = pmzReport();
    else if (S.report === "retur") body = returReport("jual");
    else if (S.report === "returb") body = returReport("beli");
    else if (!S.data) body = `<p class="muted">Tampilkan data di menu Pilih Transaksi dulu.</p>`;
    else if (S.report === "ctx") body = ctxReport(all);
    else if (S.report === "masa") body = masaReport(all);
    else if (S.report === "a2") body = a2Report(all);
    else if (S.report === "jenis") body = jenisReport(all);
    else if (S.report === "cust") body = custReport(all);
    else if (S.report === "spt") body = sptReport(all);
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
    } else body = table([["No. faktur"],["Nomor faktur pajak"],["Pelanggan"],["Kode"],["DPP (Rp)","r"],["DPP nilai lain","r"],["PPN (Rp)","r"]],
      all.map(f => [esc(f.Referensi), esc(nsfpOf(f)?.nsfp || "-"), esc(f["Nama Pembeli"]), esc(f["Kode Transaksi"]), money(f.dpp), money(f.other), money(f.ppn)]),
      ["Total","","","", money(sum(all,"dpp")), money(sum(all,"other")), money(sum(all,"ppn"))]);
    return `<div class="stack report-view">${pickers}<div class="card" id="reportBody"><div class="between"><div><h1>${esc(S.company)}</h1><div class="muted">${S.report === "history" ? "Semua unduhan dari browser ini" : S.report === "nsfp" && !S.data ? "Nomor yang tersimpan di browser ini" : S.report === "pm" ? `Faktur Pajak Masukan periode ${dmy(S.d1)} s/d ${dmy(S.d2)}` : S.report === "pmz" ? `Faktur pembelian periode ${dmy(S.d1)} s/d ${dmy(S.d2)}` : `Semua faktur periode ${dmy(S.d1)} s/d ${dmy(S.d2)}`}</div></div></div><div class="scroller all">${body}</div></div></div>`;
  }],

  defaults: ["Default & Mapping", () => {
    const s = S.settings;
    const units = unitNames(), fixes = Object.entries(S.itemEdits);
    return `<div class="stack">${tabs("defaults", [["umum", "Nilai default", `<form class="card stack" id="settings"><h1>Nilai default perusahaan</h1>
      <div class="setup">
        <div class="two">${field("NPWP penjual (16 digit)", input("npwp", s.npwp, 'required autocomplete="off" inputmode="numeric"'))}</div>
        <div class="two">${field("ID TKU penjual (kosongkan = NPWP + 000000)", input("tku", s.tku, 'autocomplete="off" inputmode="numeric"'))}</div>
        ${field("Kode transaksi default", select("kode_trx", trxList(), s.kode_trx))}
        ${field("Kode barang default", input("kode_a", s.kode_a))}
        ${field("Kode jasa default", input("kode_b", s.kode_b))}
        ${field("Tarif PPN (%)", input("vat_rate", s.vat_rate, 'type="number" min="0" max="100" step="0.01"'))}
        ${field("Cara hitung diskon dari Zahir", select("discount_mode", [["","Belum dipilih"],["persen","Angka diskon = persen"],["baris","Angka diskon = rupiah per baris"],["satuan","Angka diskon = rupiah per satuan"]], s.discount_mode))}
        ${field("Deskripsi baris di Zahir", select("line_note", [["","Gabungkan ke nama barang/jasa"],["abaikan","Jangan dipakai"]], s.line_note))}
        ${field("Baris tanpa PPN di Zahir", select("nontax", [["","Belum dipilih (faktur ditahan)"],["lewati","Jangan ikutkan barisnya"],["kena","Tetap dikenai PPN"]], s.nontax))}
        ${field("Harga jual di Zahir", select("incl", [["0","Belum termasuk PPN"],["1","Sudah termasuk PPN"]], s.price_incl_tax ? "1" : "0"))}
        ${field("Kode dengan DPP nilai lain", input("dpp_lain", s.dpp_lain_codes.join(", ")))}
        ${field("Maksimal faktur per file XML", select("xml_max", [["0","Semua dalam satu file"],["100","100"],["250","250"],["500","500"],["1000","1.000"]], String(s.xml_max ?? 1000)))}
      </div>
      <div class="note"><b>Tarif PPN:</b> biarkan 12. Untuk barang dan jasa biasa (kode 04), PPN yang dibayar tetap 11% karena dikenakan atas 11/12 harga.<br>
        <b>Kode dengan DPP nilai lain:</b> PPN = tarif × (11/12 × harga setelah diskon). Umumnya hanya 04; bila lebih dari satu, pisahkan dengan koma.<br>
        <b>Maksimal faktur per file XML:</b> Coretax membatasi jumlah faktur per unggahan, dan batas itu pernah berubah. Bila faktur yang diunduh lebih banyak dari angka ini, hasilnya dipecah otomatis ke beberapa file XML di dalam satu ZIP.</div>
      </form>`],
      ["satuan", `Mapping satuan (${units.length})`, 
      `<form class="card stack" id="units"><h1>Mapping satuan</h1>
        <div class="muted">Satuan di Zahir → kode satuan Coretax. Berlaku untuk semua faktur.</div>
        ${tbl([["Satuan di Zahir"],["Kode satuan Coretax"]], units.map(([key, name]) => [esc(name),
          `<select data-unit="${esc(key)}" aria-label="Kode Coretax untuk ${esc(name)}">${options([["", "Otomatis" + autoUnit(key)], ...UNITS.map(([c, n]) => [c, `${c} ${n}`])], s.unit_map[key] || "")}</select>`]))}
        ${units.length ? ""
          : `<div class="muted">${S.data ? "Data tidak membawa nama satuan dari Zahir." : "Tampilkan data di menu Pilih Transaksi dulu, lalu kembali ke sini."}</div>`}</form>`],
      ["koreksi", `Koreksi barang/jasa (${fixes.length})`, `<div class="card stack"><h1>Koreksi per barang/jasa</h1><div class="muted">Terisi dari menu Cek &amp; Lengkapi, dan mengalahkan mapping satuan.</div>${tbl([["Nama"],["Jenis"],["Kode"],["Satuan"],[""]],
        fixes.map(([k, v]) => [esc(k.startsWith("line:") ? v.name || "(baris tanpa nama)" : k), v.opt ? (v.opt === "B" ? "Jasa" : "Barang") : "-", esc(v.code || "-"), esc(v.unit || "-"), `<button class="btn d s" data-forget="${esc(k)}">Hapus</button>`]))}</div>`],
      ["pembeli", "Data pembeli", buyersTab()], ["cadangan", "Cadangan", backupTab()]])}
      <div class="actions savebar" ${["pembeli", "cadangan", "koreksi"].includes(S.tab.defaults) ? "data-off" : ""}><span class="muted">Disimpan di browser ini.</span><span class="grow"></span><button class="btn" form="settings">Simpan pengaturan</button></div></div>`;
  }]
};

// kirim nomor faktur pajak ke Zahir: periksa dulu (preview), baru kirim setelah dikonfirmasi
const PUSH_TONE = {siap:"ok", terkirim:"ok", simulasi:"info", format:"bad", ganda:"bad", gagal:"bad"};
const PUSH_STATUS = {siap:"Siap kirim", format:"Nomor bukan 17 digit", ganda:"Nomor dipakai lebih dari satu faktur", terkirim:"Terkirim", gagal:"Gagal", simulasi:"Simulasi (demo)"};
const pushItems = () => (S.data ? S.data.faktur : []).filter(nsfpOf).map(f => ({id:f.id, ref:f.Referensi, nsfp:nsfpOf(f).nsfp}));
function pushPanel() {
  const p = S.push; if (!p) return "";
  const done = p.stage === "done", ok = p.rows.filter(r => r.status === "siap").length;
  const count = k => p.rows.filter(r => r.status === k).length;
  const sum = done ? `${count("terkirim") + count("simulasi")} terkirim, ${count("gagal")} gagal, ${p.rows.length - count("terkirim") - count("simulasi") - count("gagal")} dilewati. ${count("gagal") ? `<span class="badge bad">${count("gagal")} gagal, cek pesannya</span>` : ""}` : `${ok} dari ${p.rows.length} siap dikirim. ${ok < p.rows.length ? `<span class="badge bad">${p.rows.length - ok} perlu diperiksa</span>` : ""}`;
  return `<div class="card stack noprint"><h2>${done ? "Hasil pengiriman ke Zahir" : "Periksa sebelum kirim ke Zahir"}</h2>
    ${!done && !p.enabled ? `<div class="note">Pengiriman ke Zahir belum diaktifkan di server ini (menunggu konfirmasi field dari tim Zahir). Yang tampil di bawah baru hasil pemeriksaan.</div>` : ""}
    <div class="muted">${sum}</div>
    ${table([["No. faktur"],["Nomor faktur pajak"],["Status"]], p.rows.map(r => [esc(r.ref), esc(r.nsfp), `<span class="badge ${PUSH_TONE[r.status] || ""}">${esc(PUSH_STATUS[r.status] || r.status)}</span>` + (r.pesan ? `<div class="muted">${esc(r.pesan)}</div>` : "")]))}
    <div class="actions">${done ? `<button class="btn o" id="nsfpPushCsv">Unduh hasil (CSV)</button>` : `<button class="btn b" id="nsfpPushGo" ${p.enabled && ok ? "" : "disabled"}>Konfirmasi kirim (${ok})</button>`}<span class="grow"></span><button class="btn o" id="nsfpPushCancel">${done ? "Tutup" : "Batal"}</button></div></div>`;
}
async function nsfpPreview() {
  const items = pushItems();
  if (!items.length) throw new Error("Belum ada nomor faktur pajak untuk faktur di periode ini.");
  const r = await api("/api/nsfp/preview", payload({items}));
  S.push = {stage:"preview", enabled:r.enabled, rows:r.rows}; go("report");
}
async function nsfpSend() {
  const todo = S.push.rows.filter(r => r.status === "siap"), out = S.push.rows.filter(r => r.status !== "siap");
  for (let i = 0; i < todo.length; i += 50) {
    const part = todo.slice(i, i + 50);
    try { out.push(...(await api("/api/nsfp/push", payload({items:part}))).rows); }
    catch (ex) { out.push(...part.map(r => ({...r, status:"gagal", pesan:ex.message + " (status di Zahir tidak diketahui, periksa dulu)"}))); }
  }
  S.push = {stage:"done", enabled:true, rows:out}; go("report");
}
function nsfpPushCsv() {
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [["Referensi","Nomor faktur pajak","Status","Pesan"], ...S.push.rows.map(r => [r.ref, "'" + r.nsfp, PUSH_STATUS[r.status] || r.status, r.pesan || ""])];
  save(new Blob(["\ufeff" + rows.map(r => r.map(q).join(";")).join("\r\n")], {type:"text/csv"}), `hasil_kirim_nomor_faktur_${S.d1}_${S.d2}.csv`);
}

function nsfpReport(all) {
  const p = S.pick, saved = Object.entries(S.nsfp);
  const rows = S.data ? all.map(f => [esc(f.Referensi), esc(f["Nama Pembeli"]), money(f.ppn), nsfpOf(f) ? esc(nsfpOf(f).nsfp) : `<span class="badge bad">Belum ada</span>`, esc(nsfpOf(f)?.status || "-")])
    : saved.map(([ref, v]) => [esc(ref.toUpperCase()), esc(v.nsfp), esc(v.status || "-")]);
  const matched = all.filter(nsfpOf).length;
  return `<div class="stack noprint"><div>Di Coretax, ekspor daftar <b>Faktur Pajak Keluaran</b> ke Excel atau CSV, lalu pilih filenya di sini. Faktur dicocokkan lewat kolom <b>Referensi</b>.</div>
      <div class="row">${field("File ekspor Coretax (.xlsx / .csv)", '<input type="file" id="nsfpFile" accept=".xlsx,.csv,.txt">')}
        ${saved.length ? `<button class="btn d" id="nsfpClear">Hapus semua nomor (${saved.length})</button>` : ""}</div>
      ${p ? `<div class="note">Kolom tidak dikenali otomatis. Pilih kolomnya.</div><div class="row">
        ${field("Kolom Referensi", select("refCol", [["", "Pilih"], ...p.headers.map((h, i) => [String(i), h || `Kolom ${i + 1}`])], ""))}
        ${field("Kolom Nomor Faktur Pajak", select("numCol", [["", "Pilih"], ...p.headers.map((h, i) => [String(i), h || `Kolom ${i + 1}`])], ""))}
        <button class="btn b" id="nsfpApply">Baca file</button></div>` : ""}</div>
    ${S.data ? `<div class="between" style="margin-top:14px"><span class="muted">${matched} dari ${all.length} faktur di periode ini sudah punya nomor. ${matched < all.length ? `<span class="badge bad">${all.length - matched} belum ada nomor</span>` : `<span class="badge ok">Semua sudah ada nomor</span>`}</span>${matched && !S.push ? `<button class="btn b s noprint" id="nsfpPush">Kirim nomor ke Zahir (${matched})</button>` : ""}</div>` : ""}
    ${pushPanel()}
    ${S.data ? table([["No. faktur"],["Pelanggan"],["PPN (Rp)","r"],["Nomor faktur pajak"],["Status Coretax"]], rows)
      : table([["No. faktur"],["Nomor faktur pajak"],["Status Coretax"]], rows)}`;
}

// Ringkasan satu masa pajak: bahan memeriksa angka sebelum mengisi SPT Masa PPN di Coretax
function masaReport(all) {
  const [y1, m1] = S.d1.split("-").map(Number), [y2, m2] = S.d2.split("-").map(Number);
  const one = y1 === y2 && m1 === m2, name = new Date(y2, m2 - 1, 1).toLocaleDateString("id-ID", {month:"long", year:"numeric"});
  const due = new Date(y2, m2 + 1, 0).toLocaleDateString("id-ID", {day:"numeric", month:"long", year:"numeric"});
  const trx = new Map(S.cfg.kode_trx);
  const by = new Map();
  for (const f of all) { const k = f["Kode Transaksi"] || "-", x = by.get(k) || {n:0, dpp:0, other:0, ppn:0}; x.n++; x.dpp += f.dpp; x.other += f.other; x.ppn += f.ppn; by.set(k, x); }
  const cnt = fn => all.filter(fn).length;
  const note = one
    ? `<div class="note"><b>Masa pajak ${esc(name)}.</b> SPT Masa PPN dilaporkan paling lambat akhir bulan berikutnya, yaitu <b>${esc(due)}</b>. Bila tanggal itu jatuh pada hari libur, batasnya bisa bergeser: cek pengumuman DJP.</div>`
    : `<div class="note">Periode ini mencakup lebih dari satu bulan. Untuk ringkasan satu masa pajak, ubah periodenya menjadi satu bulan penuh di Pilih Transaksi.</div>`;
  return `${note}
    ${table([["Kode transaksi"],["Faktur","r"],["DPP (Rp)","r"],["DPP nilai lain (Rp)","r"],["PPN (Rp)","r"]],
      [...by].sort().map(([k, x]) => [esc(k + (trx.get(k) ? " - " + trx.get(k) : "")), money(x.n), money(x.dpp), money(x.other), money(x.ppn)]),
      ["Total", money(all.length), money(sum(all, "dpp")), money(sum(all, "other")), money(sum(all, "ppn"))])}
    <h2 style="margin-top:16px">Kesiapan faktur</h2>
    ${table([["Keterangan"],["Faktur","r"]], [
      ["Seluruh faktur disetujui di Zahir pada periode ini", money(all.length)],
      ["Lengkap dan siap diexport", money(cnt(f => !f.issues.length))],
      ["Masih perlu dilengkapi", money(cnt(f => f.issues.length))],
      ["Sudah pernah diunduh (XML/Excel) dari aplikasi ini", money(cnt(f => S.done.has(f.id)))],
      ["Sudah punya nomor faktur pajak dari Coretax", money(cnt(f => nsfpOf(f)))]])}
    <div class="muted" style="margin-top:8px">Angka ini membantu memeriksa sebelum mengisi SPT di Coretax. Pelaporan SPT sendiri tetap dilakukan di Coretax. Cocokkan juga lewat Laporan → Rekonsiliasi dengan Coretax.</div>`;
}

/* ---------- kalender pajak: batas waktu dan checklist per masa pajak (aturan di kalender.js) ---------- */
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${KAL.pad(d.getMonth() + 1)}-${KAL.pad(d.getDate())}`; };
const masaName = key => { const [y, m] = KAL.parse(key); return new Date(y, m - 1, 1).toLocaleDateString("id-ID", {month:"long", year:"numeric"}); };
const longDate = iso => { const [y, m, d] = KAL.parse(iso); return new Date(y, m - 1, d).toLocaleDateString("id-ID", {weekday:"long", day:"numeric", month:"long", year:"numeric"}); };
const calLibur = () => KAL.parseLibur(store.get("libur", ""));
const calStore = () => store.get(S.slug + "_cal", {});
const calGet = (masa, id) => (calStore()[masa] || {})[id] || "";
const calSet = (masa, id, v) => { const all = calStore(); all[masa] = {...(all[masa] || {}), [id]: v}; if (!v) delete all[masa][id]; store.set(S.slug + "_cal", all); };
// masa yang sedang ditampilkan di Pilih Transaksi (satu bulan penuh atau sebagian) -> bisa diperiksa otomatis
const calLoaded = masa => !!S.data && S.d1.slice(0, 7) === masa && S.d2.slice(0, 7) === masa;
const calDefaultMasa = () => { const [y, m] = KAL.parse(todayIso()), [py, pm] = KAL.addMonths(y, m, -1); return `${py}-${KAL.pad(pm)}`; };
const calSelect = (masa, id, cur) => `<select data-cal="${esc(masa + "|" + id)}" aria-label="Status langkah">${options([["", "Belum"], ["done", "Selesai"], ["na", "Tidak berlaku"]], cur)}</select>`;

// status otomatis satu tugas bila datanya ada di aplikasi; null = tidak bisa ditentukan otomatis
function calAuto(masa, id) {
  if (id === "fp_upload" && calLoaded(masa) && S.data.faktur.length) { const n = S.data.faktur.filter(nsfpOf).length; return {ok:n === S.data.faktur.length, text:`${n} dari ${S.data.faktur.length} faktur sudah bernomor Coretax`}; }
  return null;
}

function calView() {
  const today = todayIso(), libur = calLibur(), masa = S.calMasa || calDefaultMasa(), [y, m] = KAL.parse(masa);
  const done = (mk, t) => { const a = calAuto(mk, t.id); return a ? (a.ok ? "done" : "") : calGet(mk, t.id); };

  // 1. batas terdekat (hanya yang belum selesai)
  const near = KAL.terdekat(today, libur).filter(t => t.id.startsWith("spt_") || !["done", "na"].includes(done(t.masa, t)));
  const nearRows = near.map(t => {
    const l = KAL.label(t.tanggal, today), geser = t.asli !== t.tanggal;
    return [nw(esc(dmy(t.tanggal))) + `<div class="muted">${esc(longDate(t.tanggal).split(",")[0])}${geser ? ` · bergeser dari ${esc(dmy(t.asli))}` : ""}</div>`, badge(l.tone, l.text), esc(t.label), esc(/^\d{4}-\d{2}$/.test(t.masa) ? masaName(t.masa) : "Tahun " + t.masa), esc(t.grup)];
  });

  // 2. checklist masa terpilih
  const loaded = calLoaded(masa), faktur = loaded ? S.data.faktur : [];
  const step = (label, ok, text, extra = "") => [esc(label), ok === null ? badge("info", text) : badge(ok ? "ok" : "bad", text), extra];
  const auto = loaded ? [
    step("Faktur penjualan approved ditarik dari Zahir", faktur.length > 0, faktur.length + " faktur"),
    step("Semua faktur sudah lengkap", !faktur.some(f => f.issues.length), faktur.some(f => f.issues.length) ? faktur.filter(f => f.issues.length).length + " belum lengkap" : "Lengkap", faktur.some(f => f.issues.length) ? `<button class="btn o s" data-view="export">Lihat yang belum lengkap</button>` : ""),
    step("Semua faktur sudah diunduh (XML atau Excel)", faktur.every(f => S.done.has(f.id)) && faktur.length > 0, faktur.filter(f => S.done.has(f.id)).length + " dari " + faktur.length),
    step("Semua faktur sudah bernomor dari Coretax", faktur.every(nsfpOf) && faktur.length > 0, faktur.filter(nsfpOf).length + " dari " + faktur.length, `<button class="btn o s" data-view="report" data-report="nsfp">Nomor faktur pajak</button>`),
    step("Daftar faktur Coretax diimpor untuk rekonsiliasi", S.ctx.length > 0, S.ctx.length ? S.ctx.length + " baris" : "Belum", `<button class="btn o s" data-view="report" data-report="ctx">Rekonsiliasi</button>`),
    step("Pajak Masukan Coretax diimpor", pmRows().some(pmInPeriod), pmRows().filter(pmInPeriod).length + " baris", `<button class="btn o s" data-view="report" data-report="pm">Pajak Masukan</button>`),
    (() => { const sm = returSum("jual"), ok = returValid("jual") && !sm.wait.n; return step("Retur penjualan sudah disetujui di Coretax (Retur Pajak Keluaran)", ok, !returValid("jual") ? "Belum ditarik" : sm.all.n ? `${sm.setuju.n + sm.na.n} dari ${sm.all.n} diproses` : "Tidak ada retur", `<button class="btn o s" data-view="report" data-report="retur">Retur Penjualan</button>`); })(),
    (() => { const sm = returSum("beli"), ok = returValid("beli") && !sm.wait.n; return step("Retur pembelian sudah dibuatkan nota retur di Coretax (Retur Pajak Masukan)", ok, !returValid("beli") ? "Belum ditarik" : sm.all.n ? `${sm.setuju.n + sm.na.n} dari ${sm.all.n} diproses` : "Tidak ada retur", `<button class="btn o s" data-view="report" data-report="returb">Retur Pembelian</button>`); })(),
    step("Pembelian Zahir ditarik dan dicocokkan", !!(S.pmz && S.pmz.slug === S.slug && S.pmz.d1 === S.d1 && S.pmz.d2 === S.d2), S.pmz && S.pmz.slug === S.slug && S.pmz.d1 === S.d1 && S.pmz.d2 === S.d2 ? S.pmz.rows.length + " faktur" : "Belum", `<button class="btn o s" data-view="report" data-report="pmz">Pembelian vs Pajak Masukan</button>`)
  ] : [];
  const autoOk = auto.filter(r => /badge ok/.test(r[1])).length;
  const tugas = KAL.batas(y, m, libur);
  const manualSteps = [{id:"m_ringkas", label:"Periksa Ringkasan SPT Masa PPN (angka sudah masuk akal)", tanggal:null, grup:"PPN"}, ...tugas];
  let manualDone = 0, manualN = 0;
  const manualRows = manualSteps.map(t => {
    const a = calAuto(masa, t.id), cur = a ? (a.ok ? "done" : "") : calGet(masa, t.id);
    if (cur !== "na") manualN++; if (cur === "done") manualDone++;
    const l = t.tanggal && cur === "" ? KAL.label(t.tanggal, today) : null;
    return [esc(t.label) + (t.dasar ? `<div class="muted">${esc(t.dasar)}</div>` : ""), a ? badge(a.ok ? "ok" : "bad", a.text) : calSelect(masa, t.id, cur),
      t.tanggal ? nw(esc(dmy(t.tanggal))) + (t.asli !== t.tanggal ? `<div class="muted">bergeser dari ${esc(dmy(t.asli))}</div>` : "") + (l ? `<div>${badge(l.tone, l.text)}</div>` : "") : ""];
  });
  const total = auto.length + manualN, finished = autoOk + manualDone;
  const pct = total ? Math.round(finished * 100 / total) : 0;

  return `<div class="stack">
    <div class="card stack"><h2>Batas waktu terdekat</h2>
      <div class="muted">Hanya yang belum selesai. Tandai selesai di checklist di bawah. Hari ini ${esc(longDate(today))}.</div>
      ${nearRows.length ? `<div class="scroller all">${table([["Batas"],["Sisa waktu"],["Kewajiban"],["Masa pajak"],["Jenis"]], nearRows)}</div>` : `<p class="muted">Tidak ada batas yang dekat atau terlewat.</p>`}</div>
    <div class="card stack"><div class="between"><h2>Checklist masa pajak</h2>
        <div class="row">${field("Masa pajak", `<input type="month" id="calMasa" value="${esc(masa)}">`)}</div></div>
      <div class="row" style="gap:12px;align-items:center"><div style="flex:1;min-width:140px;background:var(--l);border-radius:6px;height:10px"><div style="width:${pct}%;background:var(--p);height:10px;border-radius:6px"></div></div><b>${finished} dari ${total} langkah selesai (${pct}%)</b></div>
      ${loaded ? "" : `<div class="note">Langkah yang bisa diperiksa otomatis (faktur lengkap, diunduh, bernomor, rekonsiliasi, pajak masukan) tampil bila data masa <b>${esc(masaName(masa))}</b> sedang ditampilkan di <b>Pilih Transaksi</b> dengan periode satu bulan. Langkah lain tetap bisa ditandai manual.
        <div style="margin-top:8px"><button class="btn o s" data-view="data">Ke Pilih Transaksi</button></div></div>`}
      ${loaded ? `<h3>Dicek otomatis dari data aplikasi</h3>${table([["Langkah"],["Status"],[""]], auto)}` : ""}
      <h3>Ditandai manual</h3>
      ${table([["Langkah"],["Status"],["Batas waktu"]], manualRows)}
      <div class="muted">PPh 21/26, PPh unifikasi (PPh 23, 4(2), 22), dan PPh 25 dilaporkan di Coretax; aplikasi ini belum membuat bukti potongnya, jadi statusnya diisi manual. Pilih <b>Tidak berlaku</b> untuk kewajiban yang tidak Anda punya.</div></div>
    <div class="card stack"><h2>Hari libur</h2>
      <div class="muted">Batas yang jatuh pada Sabtu atau Minggu otomatis dimundurkan ke hari kerja berikutnya. Untuk hari libur nasional dan cuti bersama, isi tanggalnya di sini (format <b>yyyy-mm-dd</b>, pisahkan dengan koma atau baris baru), mengikuti pengumuman pemerintah dan DJP. Tersimpan di browser ini.</div>
      <textarea id="calLibur" rows="3" placeholder="contoh: 2027-01-01, 2027-02-08">${esc(store.get("libur", ""))}</textarea>
      <div class="muted">${libur.size} tanggal libur terbaca.</div></div>
    <div class="muted">Batas waktu mengikuti PMK 81/2024 (setor PPh tanggal 15, PPN akhir bulan berikutnya), batas lapor SPT Masa PPh tanggal 20, dan PER-11/PJ/2025 (unggah faktur pajak tanggal 20). SPT Tahunan: Orang Pribadi 31 Maret, Badan 30 April. DJP bisa memberi relaksasi atau mengubah aturan, jadi anggap ini pengingat dan cek pengumuman DJP untuk tanggal pastinya.</div></div>`;
}

/* ---------- laporan untuk SPT Masa PPN: bahan pemeriksaan sebelum lapor; pelaporan tetap dilakukan di Coretax ---------- */
// pengelompokan kode transaksi mengikuti Formulir 1111 AB (rekapitulasi penyerahan)
const GROUPS = [["PPN dipungut sendiri", ["01", "04", "06", "09"]], ["PPN dipungut oleh Pemungut PPN", ["02", "03"]], ["PPN tidak dipungut", ["07"]], ["Dibebaskan dari pengenaan PPN", ["08"]]];
const groupOf = k => (GROUPS.find(([, codes]) => codes.includes(String(k))) || ["Kode transaksi lainnya"])[0];
const npwpOf = f => String(f["NPWP/NIK Pembeli"] || "").trim();
const tglOf = f => { const [m, d, y] = String(f["Tanggal Faktur"] || "").split("/"); return y ? `${d}-${m}-${y}` : ""; };   // data: MM/DD/YYYY -> dd-mm-yyyy
const nw = t => `<span style="white-space:nowrap">${t}</span>`;
const dmyd = iso => dmy(iso).replace(/\//g, "-");
const badge = (tone, text) => `<span class="badge ${tone}">${esc(text)}</span>`;
// nomor faktur yang diganti: baris Coretax berstatus batal/diganti untuk Referensi yang sama, bila faktur ini faktur pengganti (digit 3-4 bukan 00)
const replacedOf = f => {
  const n = nsfpOf(f)?.nsfp; if (!n || n.slice(2, 4) === "00") return "";
  const ref = String(f.Referensi || "").trim().toLowerCase();
  return [...new Set(S.ctx.filter(r => r[0] === ref && r[5] && r[1] && r[1] !== n).map(r => r[1]))].join(", ");
};
const pmRows = () => { if (!S.pm || S.pm.slug !== S.slug) S.pm = {slug:S.slug, rows:store.get(S.slug + "_pm", [])}; return S.pm.rows; };
const pmInPeriod = r => !r[1] || (r[1] >= S.d1 && r[1] <= S.d2);       // tanggal tidak terbaca tetap ditampilkan dan diberi tanda
const taxHead = title => `<div class="note"><b>${title}</b><br>Nama PKP: <b>${esc(S.company)}</b> · NPWP: <b>${esc(S.settings.npwp || "belum diisi")}</b> · Masa: <b>${dmy(S.d1)} s/d ${dmy(S.d2)}</b></div>`;

function a2Report(all) {
  const done = all.filter(nsfpOf), todo = all.filter(f => !nsfpOf(f)), other = all.some(f => f.other);
  const heads = [["No","r"],["Nama pembeli"],["NPWP / nomor paspor"],["Kode dan nomor seri"],["Tanggal"],["DPP (Rp)","r"],["PPN (Rp)","r"],["PPnBM (Rp)","r"],["Kode dan no. seri FP diganti/diretur"], ...(other ? [["DPP nilai lain (Rp)","r"]] : [])];
  const rows = all.map((f, i) => [i + 1, esc(f["Nama Pembeli"]), esc(npwpOf(f)), nsfpOf(f) ? nw(esc(nsfpOf(f).nsfp)) : badge("bad", "Belum bernomor"), nw(esc(tglOf(f))),
    money(f.dpp), money(f.ppn), "0", esc(replacedOf(f)), ...(other ? [money(f.other)] : [])]);
  const foot = ["", "Jumlah (faktur bernomor)", "", "", "", money(sum(done, "dpp")), money(sum(done, "ppn")), "0", "", ...(other ? [money(sum(done, "other"))] : [])];
  return `${taxHead("Daftar Pajak Keluaran atas Penyerahan Dalam Negeri dengan Faktur Pajak (Lampiran A-2)")}
    ${table(heads, rows, foot)}
    ${todo.length ? `<div class="note issues" style="margin-top:8px"><b>${todo.length} faktur belum bernomor</b> (PPN Rp ${money(sum(todo, "ppn"))}) belum ikut jumlah di atas. Faktur yang belum diunggah ke Coretax tidak akan muncul di draft SPT.</div>` : `<div class="muted" style="margin-top:8px">Semua faktur sudah bernomor.</div>`}
    <div class="muted" style="margin-top:8px">Susunan kolom mengikuti Formulir 1111 A2. Di Coretax, Lampiran A-2 terisi otomatis dari faktur pajak keluaran yang sudah terbit, jadi daftar ini dipakai untuk mencocokkan baris demi baris sebelum SPT dilaporkan. Kolom DPP berisi DPP sesuai data Zahir${other ? "; DPP nilai lain (kode 04) ditampilkan di kolom paling kanan" : ""}. PPnBM belum dihitung aplikasi ini.</div>`;
}

function jenisReport(all) {
  const by = new Map([...GROUPS.map(([g]) => g), "Kode transaksi lainnya"].map(g => [g, {n:0, dpp:0, other:0, ppn:0}]));
  for (const f of all) { const x = by.get(groupOf(f["Kode Transaksi"])); x.n++; x.dpp += f.dpp; x.other += f.other; x.ppn += f.ppn; }
  const baris = new Set(all.map(f => f.BARIS)), tr = new Map();
  for (const d of S.data.detail) if (baris.has(d.Baris)) { const k = +d["Tarif PPN"] || 0, x = tr.get(k) || {n:0, dpp:0, other:0, ppn:0}; x.n++; x.dpp += +d.DPP || 0; x.other += +d["DPP Nilai Lain"] || 0; x.ppn += +d.PPN || 0; tr.set(k, x); }
  return `${taxHead("Rekap per jenis penyerahan dan tarif")}
    ${table([["Jenis penyerahan"],["Faktur","r"],["DPP (Rp)","r"],["DPP nilai lain (Rp)","r"],["PPN (Rp)","r"]],
      [...by].filter(([g, x]) => x.n || g !== "Kode transaksi lainnya").map(([g, x]) => [esc(g), money(x.n), money(x.dpp), money(x.other), money(x.ppn)]),
      ["Total", money(all.length), money(sum(all, "dpp")), money(sum(all, "other")), money(sum(all, "ppn"))])}
    <h2 style="margin-top:16px">Per tarif PPN (baris barang/jasa)</h2>
    ${table([["Tarif PPN"],["Baris","r"],["DPP (Rp)","r"],["DPP nilai lain (Rp)","r"],["PPN (Rp)","r"]],
      [...tr].sort((a, b) => b[0] - a[0]).map(([k, x]) => [esc(k + "%"), money(x.n), money(x.dpp), money(x.other), money(x.ppn)]),
      ["Total", money([...tr.values()].reduce((a, x) => a + x.n, 0)), money([...tr.values()].reduce((a, x) => a + x.dpp, 0)), money([...tr.values()].reduce((a, x) => a + x.other, 0)), money([...tr.values()].reduce((a, x) => a + x.ppn, 0))])}
    <div class="muted" style="margin-top:8px">Pengelompokan kode transaksi mengikuti Formulir 1111 AB: 01, 04, 06, 09 dipungut sendiri; 02, 03 dipungut Pemungut PPN; 07 tidak dipungut; 08 dibebaskan. Di Coretax, angka induk SPT terisi otomatis dari faktur pajak keluaran, jadi rekap ini dipakai untuk memeriksa angkanya.</div>`;
}

function custReport(all) {
  const m = new Map();
  for (const f of all) { const k = npwpOf(f) || f["Nama Pembeli"], x = m.get(k) || {nama:f["Nama Pembeli"], npwp:npwpOf(f), n:0, dpp:0, ppn:0}; x.n++; x.dpp += f.dpp; x.ppn += f.ppn; m.set(k, x); }
  const total = sum(all, "ppn") || 1;
  return `${taxHead("Rekap per pelanggan")}
    ${table([["Pelanggan"],["NPWP / NIK"],["Faktur","r"],["DPP (Rp)","r"],["PPN (Rp)","r"],["% PPN","r"]],
      [...m.values()].sort((a, b) => b.ppn - a.ppn).map(x => [esc(x.nama), esc(x.npwp), money(x.n), money(x.dpp), money(x.ppn), (x.ppn / total * 100).toFixed(1).replace(".", ",") + "%"]),
      ["Total", "", money(all.length), money(sum(all, "dpp")), money(sum(all, "ppn")), "100%"])}`;
}

function pmReport() {
  const rows = pmRows(), live = rows.filter(r => !r[8] && pmInPeriod(r)), gone = rows.filter(r => r[8] && pmInPeriod(r)), outside = rows.filter(r => !pmInPeriod(r)).length;
  const pick = `<div class="row noprint">${field("File ekspor Faktur Pajak Masukan dari Coretax (.xlsx / .csv)", '<input type="file" id="pmFile" accept=".xlsx,.csv,.txt">')}${rows.length ? `<button class="btn d" id="pmClear">Hapus data masukan (${rows.length})</button>` : ""}</div>`;
  const intro = `${taxHead("Daftar Pajak Masukan yang Dapat Dikreditkan atas Perolehan BKP/JKP Dalam Negeri (Lampiran B-2)")}
    <p>Di Coretax, unduh daftar <b>Faktur Pajak Masukan</b> ke Excel atau CSV, lalu pilih filenya di sini. Mengimpor ulang mengganti data sebelumnya.</p>${pick}`;
  if (!rows.length) return intro + `<p class="muted">Belum ada file Pajak Masukan.</p>`;
  const heads = [["No","r"],["Nama penjual"],["NPWP penjual"],["Kode dan nomor seri"],["Tanggal"],["DPP (Rp)","r"],["PPN (Rp)","r"],["PPnBM (Rp)","r"]];
  const line = (r, i) => [i + 1, esc(r[3]), esc(r[2]), r[9] ? nw(esc(r[0])) : `${nw(esc(r[0]))} ${badge("bad", "Nomor tidak utuh")}`, r[1] ? nw(esc(dmyd(r[1]))) : badge("bad", "Tanggal tidak terbaca"), money(r[4]), money(r[5]), money(r[6])];
  return `${intro}
    ${table(heads, live.map(line), ["", "Jumlah", "", "", "", money(live.reduce((a, r) => a + r[4], 0)), money(live.reduce((a, r) => a + r[5], 0)), money(live.reduce((a, r) => a + r[6], 0))])}
    ${gone.length ? `<h2 style="margin-top:16px">Dibatalkan / diganti (tidak ikut jumlah)</h2>${table(heads, gone.map(line))}` : ""}
    ${outside ? `<div class="muted" style="margin-top:8px">${outside} faktur di file berada di luar periode ini dan tidak ditampilkan.</div>` : ""}
    <div class="muted" style="margin-top:8px">Daftar ini berasal dari file Coretax dan belum memeriksa syarat pengkreditan pajak masukan (mis. peruntukan, kode transaksi, dan bukti yang sah). Hasilnya dicocokkan dengan pembukuan pembelian di Zahir.</div>`;
}

// pencocokan faktur pembelian Zahir dengan Pajak Masukan Coretax. Daftar faktur pembelian dari API tidak memuat nomor faktur pajak maupun NPWP
// pemasok, jadi dicocokkan lewat DPP dan PPN yang sama persis (tahap 1), lalu PPN yang sama dengan DPP beda (tahap 2).
function pmzMatch() {
  const z = S.pmz.rows.filter(r => r.ppn > 0), cx = pmRows().filter(r => !r[8] && pmInPeriod(r)), used = new Set(), out = [], left = [];
  const key = (d, p) => Math.round(d) + "|" + Math.round(p), idx = new Map();
  cx.forEach((r, i) => { const k = key(r[4], r[5]); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(i); });
  for (const r of z) {
    const i = (idx.get(key(r.dpp, r.ppn)) || []).find(i => !used.has(i));
    if (i == null) left.push(r); else { used.add(i); out.push({z:r, c:cx[i], st:"ok"}); }
  }
  const byPpn = new Map();
  cx.forEach((r, i) => { if (used.has(i)) return; const k = Math.round(r[5]); if (!byPpn.has(k)) byPpn.set(k, []); byPpn.get(k).push(i); });
  for (const r of left) {
    const i = (byPpn.get(Math.round(r.ppn)) || []).find(i => !used.has(i));
    if (i == null) out.push({z:r, c:null, st:"zahir"}); else { used.add(i); out.push({z:r, c:cx[i], st:"dpp"}); }
  }
  cx.forEach((r, i) => { if (!used.has(i)) out.push({z:null, c:r, st:"coretax"}); });
  return out;
}
const PMZ_ST = {ok:["ok", "Cocok"], dpp:["bad", "DPP beda"], zahir:["bad", "Hanya di Zahir"], coretax:["bad", "Hanya di Coretax"], none:["info", "Belum dibandingkan"], nol:["info", "Tanpa PPN"]};
const PMZ_FILTER = [["all", "Semua faktur pembelian"], ["ppn", "Hanya yang ber-PPN"], ["nol", "Hanya yang tanpa PPN"]];
const PMZ_ORDER = {coretax:0, zahir:1, dpp:2, ok:3, none:4, nol:5};
const pmzChecks = check => {
  const z = S.pmz && S.pmz.slug === S.slug && S.pmz.d1 === S.d1 && S.pmz.d2 === S.d2 ? S.pmz : null;
  if (!z) return [check(false, "Pembelian Zahir cocok dengan Pajak Masukan Coretax", "Faktur pembelian belum ditarik (Laporan → Pembelian Zahir vs Pajak Masukan Coretax)")];
  if (!pmRows().length) return [check(false, "Pembelian Zahir cocok dengan Pajak Masukan Coretax", "File Pajak Masukan Coretax belum diimpor")];
  const bad = pmzMatch().filter(x => x.st !== "ok").length;
  return [check(!bad, "Pembelian Zahir cocok dengan Pajak Masukan Coretax", bad ? `${bad} faktur belum cocok` : "Semua faktur pembelian ber-PPN cocok")];
};

function pmzReport() {
  const z = S.pmz && S.pmz.slug === S.slug ? S.pmz : null;
  const intro = `${taxHead("Pembelian Zahir vs Pajak Masukan Coretax")}
    <p>Menarik faktur pembelian berstatus <b>approved</b> dari Zahir untuk periode ini lalu mencocokkannya dengan file Pajak Masukan Coretax (menu <b>Pajak Masukan</b>). Hanya membaca, tidak ada yang diubah di Zahir.</p>
    <div class="row noprint"><button class="btn b" id="pmzLoad">${z ? "Tarik ulang dari Zahir" : "Tarik faktur pembelian dari Zahir"}</button>${z ? field("Tampilkan", select("pmzFilter", PMZ_FILTER, S.pmzFilter || "all")) : ""}</div>`;
  if (!z) return intro + `<p class="muted">Belum ada data pembelian.</p>`;
  const withPpn = z.rows.filter(r => r.ppn > 0), cmp = pmRows().length > 0;
  // semua faktur pembelian yang ditarik tampil; yang PPN-nya 0 diberi status "Tanpa PPN" dan tidak ikut dicocokkan
  const m = [...(cmp ? pmzMatch() : withPpn.map(r => ({z:r, c:null, st:"none"}))), ...z.rows.filter(r => !(r.ppn > 0)).map(r => ({z:r, c:null, st:"nol"}))];
  m.sort((a, b) => PMZ_ORDER[a.st] - PMZ_ORDER[b.st] || String((a.z ? a.z.tanggal : a.c[1])).localeCompare(String(b.z ? b.z.tanggal : b.c[1])));
  const n = k => m.filter(x => x.st === k).length, ppn = (k, side) => m.filter(x => x.st === k && x[side]).reduce((a, x) => a + (side === "z" ? x.z.ppn : x.c[5]), 0);
  const fl = S.pmzFilter || "all", shown = m.filter(x => fl === "all" || (fl === "nol") === (x.st === "nol"));   // filter tampilan; ringkasan status tetap menghitung semua
  const stale = z.d1 !== S.d1 || z.d2 !== S.d2;
  const sumz = shown.reduce((a, x) => a + (x.z ? x.z.ppn : 0), 0), sumc = shown.reduce((a, x) => a + (x.c ? x.c[5] : 0), 0);   // jumlah mengikuti baris yang tampil
  const rows = shown.map(x => [badge(...PMZ_ST[x.st]), esc(x.z ? dmyd(x.z.tanggal) : x.c[1] ? dmyd(x.c[1]) : ""), esc(x.z ? x.z.nomor : ""), esc(x.z ? x.z.nama : x.c[3]),
    x.c ? nw(esc(x.c[0])) : "", x.z ? money(x.z.dpp) : "", x.c ? money(x.c[4]) : "", x.z ? money(x.z.ppn) : "", x.c ? money(x.c[5]) : "", x.z && x.c ? money(x.z.ppn - x.c[5]) : ""]);
  return `${intro}
    ${stale ? `<div class="note issues" style="margin-top:8px">Data ditarik untuk periode ${dmy(z.d1)} s/d ${dmy(z.d2)}, berbeda dengan periode sekarang. Klik <b>Tarik ulang</b>.</div>` : ""}
    ${!withPpn.length ? `<div class="note issues" style="margin-top:8px">Semua ${z.rows.length} faktur pembelian tercatat <b>PPN 0</b> di Zahir (field total_tax), jadi tidak ada yang bisa dicocokkan dengan Pajak Masukan. Bila seharusnya ada PPN, periksa pajak pada faktur pembelian itu di Zahir.</div>` : ""}
    ${!cmp ? `<div class="note" style="margin-top:8px">File Pajak Masukan Coretax belum diimpor, jadi faktur belum bisa dibandingkan. Impor dulu di menu <b>Pajak Masukan</b>.</div>`
      : `<div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">${badge("ok", n("ok") + " cocok")} ${badge(n("dpp") ? "bad" : "ok", n("dpp") + " DPP beda")} ${badge(n("zahir") ? "bad" : "ok", n("zahir") + " hanya di Zahir (PPN Rp " + money(ppn("zahir", "z")) + ")")} ${badge(n("coretax") ? "bad" : "ok", n("coretax") + " hanya di Coretax (PPN Rp " + money(ppn("coretax", "c")) + ")")}${n("nol") ? " " + badge("info", n("nol") + " tanpa PPN") : ""}</div>`}
    ${table([["Status"],["Tanggal"],["Faktur Zahir"],["Pemasok"],["Nomor faktur pajak (Coretax)"],["DPP Zahir","r"],["DPP Coretax","r"],["PPN Zahir","r"],["PPN Coretax","r"],["Selisih PPN","r"]], rows,
      [fl === "all" ? "Jumlah" : "Jumlah (sesuai filter)", "", "", "", "", "", "", money(sumz), money(sumc), cmp ? money(sumz - sumc) : ""])}
    <div class="muted" style="margin-top:8px">Tampilan: <b>${esc(PMZ_FILTER.find(x => x[0] === fl)[1])}</b> (${shown.length} dari ${m.length} baris). ${z.rows.length} faktur pembelian approved di periode ini; ${withPpn.length} ber-PPN dibandingkan, ${z.rows.length - withPpn.length} tanpa PPN ditampilkan tetapi tidak dibandingkan.${z.skipped.belum_approved ? ` ${z.skipped.belum_approved} faktur belum approved dilewati.` : ""} ${z.notes.map(esc).join(" ")}</div>
    ${z.diag ? `<div class="muted">Diagnosa tarikan: dibaca ${money(z.diag.dibaca)} faktur${z.diag.total_server != null ? ` dari ${money(z.diag.total_server)} menurut server` : ""} (${money(z.pages)} halaman, ${money(z.diag.per_halaman)} per halaman); status: ${Object.entries(z.diag.status).map(([k, n]) => esc(k) + " " + money(n)).join(", ") || "-"}; tanggal faktur ${esc(z.diag.tanggal_awal || "-")} s/d ${esc(z.diag.tanggal_akhir || "-")}; di luar periode ${money(z.skipped.di_luar_periode)}. Jika jumlahnya tetap beda dari Zahir, cocokkan angka ini dengan daftar di Zahir.</div>` : ""}<div>
    <div class="muted" style="margin-top:8px">Pencocokan memakai DPP dan PPN yang sama persis, karena daftar faktur pembelian dari Zahir tidak memuat nomor faktur pajak dan NPWP pemasok. Nilai yang dibukukan berbeda dari faktur pajak muncul sebagai "DPP beda", "Hanya di Zahir", atau "Hanya di Coretax". Nilai diambil dalam mata uang dasar (Rupiah).</div>`;
}

/* ---------- retur: jual = pengurang pajak keluaran, beli = pengurang pajak masukan.
   Nota retur dibuat PEMBELI di Coretax (Retur Pajak Masukan); penjual menyetujuinya di Retur Pajak Keluaran. ---------- */
const RET = {
  jual: {st: "retur", store: "_retur", report: "retur", btn: "returLoad", path: "/api/retur", judul: "Retur Penjualan (pengurang Pajak Keluaran)", kata: "penjualan", pihak: "Pelanggan",
    opsi: [["", "Belum ada nota retur"], ["dibuat", "Nota retur dibuat pembeli"], ["setuju", "Disetujui di Coretax"], ["na", "Tidak perlu"]], ok: "Disetujui di Coretax"},
  beli: {st: "returb", store: "_returb", report: "returb", btn: "returbLoad", path: "/api/retur-pembelian", judul: "Retur Pembelian (pengurang Pajak Masukan)", kata: "pembelian", pihak: "Pemasok",
    opsi: [["", "Belum dibuat di Coretax"], ["dibuat", "Nota retur dibuat, menunggu penjual"], ["setuju", "Disetujui penjual di Coretax"], ["na", "Tidak perlu"]], ok: "Disetujui penjual di Coretax"}
};
const returStore = k => store.get(S.slug + RET[k].store, {});
// retur tanpa PPN tidak butuh nota retur: dianggap "Tidak perlu" kecuali Anda memilih lain
const returState = (k, r) => returStore(k)[r.id] || (r.ppn === 0 ? "na" : "");
const returValid = k => { const z = S[RET[k].st]; return !!(z && z.slug === S.slug && z.d1 === S.d1 && z.d2 === S.d2); };
// ringkasan retur periode ini: yang sudah disetujui (mengurangi pajak), yang masih menunggu, dan yang tidak perlu
function returSum(k) {
  const rows = returValid(k) ? S[RET[k].st].rows : [], by = v => rows.filter(r => returState(k, r) === v);
  const total = rs => ({n: rs.length, dpp: rs.reduce((a, r) => a + r.dpp, 0), ppn: rs.reduce((a, r) => a + r.ppn, 0)});
  const wait = rows.filter(r => !["setuju", "na"].includes(returState(k, r)));
  return {rows, setuju: total(by("setuju")), wait: total(wait), na: total(by("na")), all: total(rows), neg: rows.filter(r => r.dpp < 0 || r.ppn < 0).length};
}
const returNsfp = r => { const v = S.nsfp[String(r.asal_nomor || "").trim().toLowerCase()]; return v && v.nsfp ? v.nsfp : ""; };

function returReport(k) {
  const c = RET[k], beli = k === "beli", z = S[c.st] && S[c.st].slug === S.slug ? S[c.st] : null;
  const intro = `${taxHead(c.judul)}
    ${beli
      ? `<p>Retur pembelian approved dari Zahir (hanya dibaca). Di Coretax, <b>Andalah yang membuat nota retur</b> (menu Retur Pajak Masukan) atas faktur pajak masukan yang sudah dikreditkan, lalu <b>penjual menyetujuinya</b>. Setelah disetujui, pajak masukan pada masa tanggal retur berkurang (SPT Masa PPN B.2/B.3). Gunakan daftar ini untuk memastikan setiap retur ber-PPN sudah dibuatkan nota retur. Aplikasi ini belum membuat file XML retur pembelian.</p>`
      : `<p>Retur penjualan approved dari Zahir (hanya dibaca). Di Coretax, <b>nota retur dibuat oleh pembeli</b>. Anda sebagai penjual menerima notifikasi lalu <b>menyetujui atau menolaknya di menu Retur Pajak Keluaran</b>. Setelah disetujui, nilainya otomatis masuk SPT Masa PPN A.2 pada <b>masa tanggal retur</b>. Tidak ada file XML yang perlu Anda buat. Gunakan daftar ini untuk menagih nota retur ke pembeli dan memastikan angkanya sama dengan Coretax.</p>`}
    <div class="row noprint"><button class="btn b" id="${c.btn}">${z ? "Tarik ulang dari Zahir" : `Tarik retur ${c.kata} dari Zahir`}</button></div>`;
  if (!z) return intro + `<p class="muted">Belum ada data retur.</p>`;
  const sm = returSum(k), stale = z.d1 !== S.d1 || z.d2 !== S.d2;
  const rows = sm.rows.map(r => {
    const ns = returNsfp(r), cur = returState(k, r);
    return [esc(dmyd(r.tanggal)), nw(esc(r.nomor)), esc(r.nama), esc(r.asal_nomor || "-") + (r.asal_tanggal ? `<div class="muted">${esc(dmyd(r.asal_tanggal))}</div>` : ""),
      ...(beli ? [] : [ns ? nw(esc(ns)) : badge("info", "Belum ada nomor")]), money(r.dpp), money(r.ppn),
      `<select data-retur="${k}" data-rid="${esc(r.id)}" aria-label="Status nota retur ${esc(r.nomor)}">${options(c.opsi, cur)}</select>`];
  });
  const head = [["Tgl retur"], ["No. retur"], [c.pihak], ["Faktur asal"], ...(beli ? [] : [["No. faktur pajak asal"]]), ["DPP", "r"], ["PPN", "r"], ["Status nota retur"]];
  return `${intro}
    ${stale ? `<div class="note issues" style="margin-top:8px">Data ditarik untuk periode ${dmy(z.d1)} s/d ${dmy(z.d2)}, berbeda dengan periode sekarang. Klik <b>Tarik ulang</b>.</div>` : ""}
    <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">${badge("info", sm.all.n + " retur, PPN Rp " + money(sm.all.ppn))} ${badge("ok", sm.setuju.n + " disetujui (PPN Rp " + money(sm.setuju.ppn) + ")")} ${badge(sm.wait.n ? "bad" : "ok", sm.wait.n + " belum disetujui (PPN Rp " + money(sm.wait.ppn) + ")")}${sm.na.n ? " " + badge("info", sm.na.n + " tidak perlu") : ""}</div>
    ${sm.neg ? `<div class="note issues" style="margin-top:8px">${sm.neg} retur bernilai negatif di Zahir. Periksa dokumennya, karena retur biasanya bernilai positif.</div>` : ""}
    ${sm.rows.length ? `<div class="scroller">${table(head, rows, ["Jumlah", ...head.slice(1, -3).map(() => ""), money(sm.all.dpp), money(sm.all.ppn), ""])}</div>` : `<p class="muted" style="margin-top:8px">Tidak ada retur ${c.kata} approved pada periode ini.</p>`}
    <div class="muted" style="margin-top:8px">Hanya retur yang berstatus <b>${c.ok}</b> yang dihitung sebagai pengurang ${beli ? "pajak masukan" : "pajak keluaran"} di Ringkasan SPT. Retur tanpa PPN otomatis dianggap <b>Tidak perlu</b> (bisa diubah). ${z.skipped.belum_approved ? `${z.skipped.belum_approved} retur belum approved dilewati. ` : ""}${z.skipped.di_luar_periode ? `${z.skipped.di_luar_periode} retur di luar periode tidak ditampilkan. ` : ""}Masa pajak mengikuti <b>tanggal retur</b>, bukan tanggal faktur asal, jadi faktur asal bisa berasal dari bulan sebelumnya. ${beli ? "" : "Nomor faktur pajak asal diambil dari file Coretax yang sudah diimpor di <b>Nomor faktur pajak</b>. "}Tanda status tersimpan di browser ini per perusahaan.</div>
    ${z.diag ? `<div class="muted">Diagnosa tarikan: dibaca ${money(z.diag.dibaca)} retur${z.diag.total_server != null ? ` dari ${money(z.diag.total_server)} menurut server` : ""}; status: ${Object.entries(z.diag.status).map(([x, n]) => esc(x) + " " + money(n)).join(", ") || "-"}.</div>` : ""}
    ${z.notes.length ? `<div class="note issues" style="margin-top:8px">${z.notes.map(esc).join("<br>")}</div>` : ""}`;
}

async function returLoad(k) {
  const c = RET[k], r = await api(c.path, {server:S.server, slug:S.slug, d1:S.d1, d2:S.d2});
  S[c.st] = {slug:S.slug, d1:S.d1, d2:S.d2, ...r}; go("report");
  toast(`${r.rows.length} retur ${c.kata} approved ditarik dari Zahir.${r.notes.length ? " " + r.notes.join(" ") : ""}`, r.notes.length > 0);
}

function sptReport(all) {
  const done = all.filter(nsfpOf), todo = all.filter(f => !nsfpOf(f)), pm = pmRows(), live = pm.filter(r => !r[8] && pmInPeriod(r));
  const g = new Map([...GROUPS.map(([k]) => k), "Kode transaksi lainnya"].map(k => [k, {n:0, dpp:0, other:0, ppn:0}]));
  for (const f of done) { const x = g.get(groupOf(f["Kode Transaksi"])); x.n++; x.dpp += f.dpp; x.other += f.other; x.ppn += f.ppn; }
  const rt = returSum("jual"), rb = returSum("beli"), pk = g.get(GROUPS[0][0]).ppn, pmTotal = live.reduce((a, r) => a + r[5], 0), pmNet = pmTotal - rb.setuju.ppn, net = pk - rt.setuju.ppn - pmNet;
  const diff = ctxCompare(all).out.filter(o => o.kind === "diff").length;
  const check = (ok, text, detail) => [ok ? badge("ok", "Sesuai") : badge("bad", "Perlu dicek"), esc(text), esc(detail)];
  return `${taxHead("Ringkasan SPT Masa PPN (indikatif)")}
    <h2>I. Penyerahan (faktur keluaran bernomor)</h2>
    ${table([["Jenis penyerahan"],["Faktur","r"],["DPP (Rp)","r"],["DPP nilai lain (Rp)","r"],["PPN (Rp)","r"]],
      [...g].filter(([k, x]) => x.n || k !== "Kode transaksi lainnya").map(([k, x]) => [esc(k), money(x.n), money(x.dpp), money(x.other), money(x.ppn)]),
      ["Total", money(done.length), money(sum(done, "dpp")), money(sum(done, "other")), money(sum(done, "ppn"))])}
    <h2 style="margin-top:16px">II. Perhitungan PPN (indikatif)</h2>
    ${table([["Uraian"],["Rp","r"]], [
      ["Pajak keluaran yang harus dipungut sendiri", money(pk)],
      ...(rt.setuju.n ? [[`Dikurangi: retur penjualan yang sudah disetujui di Coretax (${rt.setuju.n} retur, masuk A.2)`, "(" + money(rt.setuju.ppn) + ")"]] : []),
      [pm.length ? "Pajak masukan tercatat di Coretax (belum diperiksa syarat kreditnya)" : "Pajak masukan (belum ada file, lihat Laporan → Pajak Masukan)", money(pmTotal)],
      ...(rb.setuju.n ? [[`Dikurangi: retur pembelian yang sudah disetujui penjual di Coretax (${rb.setuju.n} retur, B.2/B.3)`, "(" + money(rb.setuju.ppn) + ")"]] : []),
      [`<b>PPN ${net >= 0 ? "kurang bayar" : "lebih bayar"} (indikatif)</b>`, `<b>${money(Math.abs(net))}</b>`]])}
    <h2 style="margin-top:16px">III. Yang perlu dicek sebelum lapor</h2>
    ${table([["Status"],["Pemeriksaan"],["Keterangan"]], [
      check(!todo.length, "Faktur sudah bernomor", todo.length ? `${todo.length} faktur belum bernomor (PPN Rp ${money(sum(todo, "ppn"))})` : "Semua faktur sudah bernomor"),
      check(!all.some(f => f.issues.length), "Faktur lengkap", `${all.filter(f => f.issues.length).length} faktur masih perlu dilengkapi`),
      check(!diff && S.ctx.length > 0, "Nilai PPN sama dengan Coretax", S.ctx.length ? `${diff} faktur nilai PPN-nya beda` : "File Faktur Keluaran dari Coretax belum diimpor"),
      check(pm.length > 0 && !live.some(r => !r[9] || !r[1]), "Pajak masukan terbaca lengkap", pm.length ? `${live.filter(r => !r[9] || !r[1]).length} faktur masukan nomor/tanggalnya tidak terbaca` : "File Pajak Masukan belum diimpor"),
      check(returValid("jual") && !rt.wait.n, "Retur penjualan sudah disetujui di Coretax", !returValid("jual") ? "Retur belum ditarik (Laporan → Retur Penjualan)" : rt.wait.n ? `${rt.wait.n} retur belum disetujui (PPN Rp ${money(rt.wait.ppn)}) belum mengurangi angka di atas` : rt.all.n ? "Semua retur sudah diproses" : "Tidak ada retur penjualan pada periode ini"),
      check(returValid("beli") && !rb.wait.n, "Retur pembelian sudah dibuat nota returnya di Coretax", !returValid("beli") ? "Retur belum ditarik (Laporan → Retur Pembelian)" : rb.wait.n ? `${rb.wait.n} retur belum disetujui penjual (PPN Rp ${money(rb.wait.ppn)}) belum mengurangi pajak masukan` : rb.all.n ? "Semua retur sudah diproses" : "Tidak ada retur pembelian pada periode ini"),
      ...pmzChecks(check)])}
    <div class="note" style="margin-top:12px"><b>Bukan hasil SPT.</b> Angka ini hanya membantu memeriksa. Belum termasuk: pajak masukan lain (impor, pemanfaatan JKP/BKP tidak berwujud dari luar daerah pabean), pembayaran kembali pajak masukan, PPN disetor di muka, kompensasi lebih bayar masa lalu, dan koreksi lain. Retur penjualan dan retur pembelian hanya dihitung yang Anda tandai disetujui. Pelaporan dan penghitungan akhir dilakukan di Coretax.</div>`;
}

// Rekonsiliasi: faktur di Zahir dibandingkan dengan daftar Faktur Keluaran hasil ekspor Coretax (kolom Referensi sebagai kunci)
function ctxCompare(all) {
  const by = new Map();
  for (const [ref, num, st, dpp, ppn, voided] of S.ctx) { if (!by.has(ref)) by.set(ref, []); by.get(ref).push({num, st, dpp, ppn, voided}); }
  const best = rows => { const live = rows.filter(r => !r.voided); return live.length ? live.sort((a, b) => b.num.slice(2, 4).localeCompare(a.num.slice(2, 4)))[0] : {...rows[0], gone:true}; };
  const zahir = new Set(all.map(f => String(f.Referensi || "").trim().toLowerCase()));
  const out = all.map(f => {
    const rows = by.get(String(f.Referensi || "").trim().toLowerCase()), c = rows && best(rows);
    let kind = "ok", label = "Cocok";
    if (!c) { kind = "missing"; label = "Belum ada di Coretax"; }
    else if (c.gone) { kind = "gone"; label = "Dibatalkan / diganti di Coretax"; }
    else if (!c.num) { kind = "pending"; label = "Belum bernomor" + (c.st ? ` (${c.st})` : ""); }
    else if (c.ppn != null && Math.abs(f.ppn - c.ppn) > 1) { kind = "diff"; label = "Nilai PPN beda"; }
    return {f, c, kind, label};
  });
  const only = [...by].filter(([ref, rows]) => !zahir.has(ref) && rows.some(r => !r.voided)).map(([ref, rows]) => ({ref, c:best(rows)}));
  return {out, only};
}

function ctxReport(all) {
  const intro = `<div class="stack noprint"><div>Bandingkan faktur di Zahir dengan yang sudah ada di Coretax. Ekspor daftar <b>Faktur Pajak Keluaran</b> dari Coretax (Excel atau CSV) untuk masa pajak yang sama, lalu pilih filenya. Kuncinya kolom <b>Referensi</b>.</div>
    <div class="row">${field("File ekspor Coretax (.xlsx / .csv)", '<input type="file" id="nsfpFile" accept=".xlsx,.csv,.txt">')}${S.ctx.length ? `<span class="muted">${S.ctx.length} baris dari Coretax tersimpan di browser ini.</span>` : ""}</div></div>`;
  if (!S.ctx.length) return intro + `<p class="muted">Belum ada file dari Coretax.</p>`;
  const {out, only} = ctxCompare(all), n = k => out.filter(x => x.kind === k).length;
  const hasPpn = S.ctx.some(r => r[4] != null);
  const tone = {ok:"ok", missing:"bad", gone:"bad", pending:"info", diff:"bad"};
  const order = {missing:0, diff:1, gone:2, pending:3, ok:4};
  const rows = [...out].sort((a, b) => order[a.kind] - order[b.kind]).map(({f, c, kind, label}) => [esc(f.Referensi), esc(f["Nama Pembeli"]), money(f.ppn),
    c && c.ppn != null ? money(c.ppn) : "-", c && c.ppn != null && !c.gone ? money(f.ppn - c.ppn) : "-", esc(c && c.num ? c.num : "-"), `<span class="badge ${tone[kind]}">${esc(label)}</span>`]);
  const chips = [["Cocok", n("ok")], ["Belum ada di Coretax", n("missing")], ["Nilai PPN beda", n("diff")], ["Belum bernomor", n("pending")], ["Dibatalkan / diganti", n("gone")], ["Hanya di Coretax", only.length]]
    .map(([t, v]) => `<span>${t} <b>${v}</b></span>`).join("");
  return `${intro}<div class="listfoot" style="justify-content:flex-start;gap:16px;flex-wrap:wrap">${chips}</div>
    ${hasPpn ? "" : `<div class="note">File Coretax tidak punya kolom PPN yang dikenali, jadi nilai tidak dibandingkan. Hanya keberadaan dan nomor fakturnya.</div>`}
    ${S.data ? `<p class="muted">Faktur di Zahir periode ${dmy(S.d1)} s/d ${dmy(S.d2)}: ${out.length}. Masalah ditampilkan paling atas. Selisih dianggap sama bila kurang dari Rp1 (pembulatan).</p>` : ""}
    ${table([["No. faktur"],["Pelanggan"],["PPN Zahir","r"],["PPN Coretax","r"],["Selisih","r"],["Nomor faktur pajak"],["Hasil"]], rows)}
    ${only.length ? `<h2 style="margin-top:16px">Hanya ada di Coretax (${only.length})</h2><div class="muted">Tidak ada di daftar Zahir periode ini. Bisa faktur dari periode lain, atau dibuat manual di Coretax.</div>
      ${table([["Referensi"],["Nomor faktur pajak"],["Status Coretax"],["PPN Coretax","r"]], only.map(({ref, c}) => [esc(ref.toUpperCase()), esc(c.num || "-"), esc(c.st || "-"), c.ppn != null ? money(c.ppn) : "-"]))}` : ""}`;
}

/* ---------- data pembeli lewat Excel & cadangan pengaturan ---------- */
const BUYER_ISSUE = /NPWP\/NIK|ID TKU pembeli|Nama pembeli|Alamat|negara|dokumen|pembeli/i;
function buyerRows(onlyTodo) {
  const m = new Map();
  for (const f of S.data ? S.data.faktur : []) {
    const x = m.get(f.cust) || {cust:f.cust, name:f["Nama Pembeli"], idtype:f["Jenis ID Pembeli"], npwp:f["NPWP/NIK Pembeli"], docno:f["Nomor Dokumen"], tku:f["ID TKU Pembeli"],
      address:f["Alamat Pembeli"], email:f["Email Pembeli"], country:f["Negara Pembeli"], count:0, todo:new Set()};
    x.count++; for (const i of f.issues) if (BUYER_ISSUE.test(i)) x.todo.add(i);
    m.set(f.cust, x);
  }
  return [...m.values()].map(x => ({...x, todo:[...x.todo].join("; ")})).filter(x => !onlyTodo || x.todo);
}
function buyersTab() {
  const all = buyerRows(false), todo = all.filter(x => x.todo).length;
  return `<div class="card stack"><h1>Data pembeli lewat Excel</h1>
    <div class="muted">Untuk banyak pelanggan sekaligus: unduh daftarnya, isi NPWP/NIK dan alamat di Excel, lalu unggah kembali. Sel yang dikosongkan tidak mengubah apa pun. Hasilnya disimpan per pelanggan di browser ini, sama seperti mengisi di Cek &amp; Lengkapi.</div>
    ${S.data ? `<div class="note">${all.length} pelanggan di periode ${dmy(S.d1)} s/d ${dmy(S.d2)}, ${todo} di antaranya masih perlu dilengkapi.</div>
      <div class="steps2">
        <section class="stepbox"><div class="stephead"><span class="stepno">1</span><h2>Unduh daftar pembeli</h2></div>
          <label class="chk"><input type="checkbox" id="buyersTodo" ${todo ? "checked" : ""}> Hanya yang perlu dilengkapi (${todo})</label>
          <div class="stepact"><button type="button" class="btn" id="buyersDl">Unduh daftar pembeli (Excel)</button></div>
          <div class="muted">Isi NPWP/NIK, alamat, dan kolom lain di Excel. Jangan menghapus kolom Kode pelanggan.</div></section>
        <section class="stepbox"><div class="stephead"><span class="stepno">2</span><h2>Unggah daftar yang sudah diisi</h2></div>
          <div class="filepick"><label class="btn o" for="buyersFile">Pilih file (.xlsx)</label><input type="file" id="buyersFile" accept=".xlsx" hidden><span class="fname muted" id="buyersName">Belum ada file dipilih.</span></div>
          <div class="stepact"><button type="button" class="btn" id="buyersGo" disabled>Proses &amp; terapkan data</button><button type="button" class="btn o" id="buyersReset" disabled>Batal</button></div>
          <div class="muted">Kolom NPWP/NIK harus berformat teks (file unduhan sudah diatur begitu). Jenis ID: TIN, NIK, Paspor, atau Lainnya. Data baru diterapkan setelah Anda klik <b>Proses &amp; terapkan data</b>.</div></section>
      </div>`
    : `<p class="muted">Tampilkan data di menu Pilih Transaksi dulu, supaya daftar pelanggannya ada.</p>`}</div>`;
}
function buyersPick(file) {
  S.buyersFile = file;
  if ($("buyersName")) $("buyersName").textContent = file ? `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)` : "Belum ada file dipilih.";
  if ($("buyersGo")) $("buyersGo").disabled = !file;
  if ($("buyersReset")) $("buyersReset").disabled = !file;
}
const readB64 = file => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1] || ""); r.onerror = () => fail(new Error("File tidak bisa dibaca.")); r.readAsDataURL(file); });
async function buyersDownload() {
  const rows = buyerRows(!!$("buyersTodo")?.checked);
  if (!rows.length) return toast("Tidak ada pelanggan yang perlu dilengkapi.");
  save(await (await api("/api/buyers/xlsx", {rows}, true)).blob(), "Daftar_pembeli.xlsx");
  toast(`${rows.length} pelanggan diunduh.`);
}
async function buyersApply(file) {
  if (file.size > 2.8 * 1024 * 1024) throw new Error("File terlalu besar (maksimal 2,8 MB).");
  const r = await api("/api/buyers/read", {data: await readB64(file)});
  const now = new Map(buyerRows(false).map(x => [x.cust, x]));
  let changed = 0, unknown = 0;
  for (const row of r.rows) {
    const cur = now.get(row.cust);
    if (!cur) { unknown++; continue; }
    let did = false;
    for (const k of BUYER) if (k in row && row[k] !== String(cur[k] ?? "")) { (S.custEdits[row.cust] ||= {})[k] = row[k]; did = true; }
    // NPWP/NIK berubah tapi ID TKU tidak ikut diubah di Excel: kosongkan supaya dibentuk ulang dari NPWP yang baru
    if (row.npwp && row.npwp !== String(cur.npwp ?? "") && (!row.tku || row.tku === String(cur.tku ?? ""))) (S.custEdits[row.cust] ||= {}).tku = "";
    if (did) changed++;
  }
  store.set(S.slug + "_customers", S.custEdits);
  const before = S.data.faktur.filter(f => !f.issues.length).length;
  await load(true);
  S.tab.defaults = "pembeli"; go("defaults");
  const gained = S.data.faktur.filter(f => !f.issues.length).length - before;
  toast(`${changed} pelanggan diperbarui${gained > 0 ? `, ${gained} faktur kini siap` : ""}.${unknown ? ` ${unknown} dilewati (tidak ada di periode ini).` : ""}${r.warnings.length ? " " + r.warnings[0] : ""}`, !!r.warnings.length);
}

const BACKUP_KEYS = {settings:"object", invoices:"object", customers:"object", items:"object", nsfp:"object", exported:"array", history:"array"};
function backupTab() {
  return `<div class="card stack"><h1>Cadangan pengaturan</h1>
    <div class="muted">Semua isian perusahaan ini (default, koreksi pembeli dan barang, nomor faktur pajak, riwayat export) disimpan di browser. Unduh cadangannya untuk memindahkan ke komputer lain atau berjaga-jaga bila data browser terhapus.</div>
    <div class="steps2">
      <section class="stepbox"><div class="stephead"><span class="stepno">1</span><h2>Unduh cadangan</h2></div>
        <div class="stepact"><button type="button" class="btn" id="backupDl">Unduh cadangan (.json)</button></div></section>
      <section class="stepbox"><div class="stephead"><span class="stepno">2</span><h2>Pulihkan dari cadangan</h2></div>
        <div class="filepick"><label class="btn o" for="backupFile">Pilih file (.json)</label><input type="file" id="backupFile" accept=".json,application/json" hidden></div></section>
    </div>
    <div class="note">Cadangan <b>tidak berisi kata sandi atau token login</b>, tetapi memuat data pembeli (NPWP, alamat). Simpan di tempat yang aman. Memulihkan akan <b>menimpa</b> isian perusahaan yang sedang dibuka.</div></div>`;
}
function backupDownload() {
  const data = {};
  for (const k of Object.keys(BACKUP_KEYS)) data[k] = store.get(S.slug + "_" + k, BACKUP_KEYS[k] === "array" ? [] : {});
  const blob = new Blob([JSON.stringify({app:"zahir-erp-coretax", version:VERSION, slug:S.slug, company:S.company, at:new Date().toISOString(), data}, null, 1)], {type:"application/json"});
  save(blob, `Cadangan_${S.slug.replace(/[^\w.-]/g, "_")}_${new Date().toISOString().slice(0, 10)}.json`);
  toast("Cadangan diunduh.");
}
async function backupRestore(file) {
  if (file.size > 2.8 * 1024 * 1024) throw new Error("File terlalu besar (maksimal 2,8 MB).");
  let d;
  try { d = JSON.parse(await file.text()); } catch { throw new Error("File bukan cadangan yang valid."); }
  if (!d || d.app !== "zahir-erp-coretax" || !d.data || typeof d.data !== "object") throw new Error("File ini bukan cadangan Zahir ERP - Coretax.");
  const ok = Object.entries(BACKUP_KEYS).filter(([k, t]) => k in d.data && (t === "array" ? Array.isArray(d.data[k]) : d.data[k] && typeof d.data[k] === "object" && !Array.isArray(d.data[k])));
  if (!ok.length) throw new Error("Cadangan kosong atau rusak.");
  const same = d.slug === S.slug;
  if (!await ask("Pulihkan cadangan?", `Cadangan dari "${d.company || d.slug}" (${String(d.at || "").slice(0, 10) || "tanggal tidak tercatat"}) akan menimpa isian untuk "${S.company}" di browser ini.${same ? "" : " Perhatian: cadangan ini berasal dari perusahaan lain."}`, "Pulihkan", !same)) return;
  for (const [k] of ok) store.set(S.slug + "_" + k, d.data[k]);
  await openCompany(S.slug);
  toast("Cadangan dipulihkan.");
}

async function pmzLoad() {
  const r = await api("/api/pembelian", {server:S.server, slug:S.slug, d1:S.d1, d2:S.d2});
  S.pmz = {slug:S.slug, d1:S.d1, d2:S.d2, ...r}; go("report");
  const adaPpn = r.rows.filter(x => x.ppn > 0).length;
  toast(`${r.rows.length} faktur pembelian approved ditarik dari Zahir (${adaPpn} ber-PPN).${r.notes.length ? " " + r.notes.join(" ") : ""}`, r.notes.length > 0 || (r.rows.length > 0 && !adaPpn));
}
async function readPm(file) {
  if (file.size > 2.8 * 1024 * 1024) throw new Error("File terlalu besar (maksimal 2,8 MB). Ekspor per masa pajak.");
  const data = await new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1] || ""); r.onerror = () => fail(new Error("File tidak bisa dibaca.")); r.readAsDataURL(file); });
  const r = await api("/api/masukan", {name:file.name, data});
  if (!r.cols) throw new Error("Kolom nomor faktur, DPP, atau PPN tidak dikenali. Judul kolom yang terbaca: " + (r.headers.filter(Boolean).slice(0, 12).join(", ") || "(kosong)") + ".");
  S.pm = {slug:S.slug, rows:r.rows}; store.set(S.slug + "_pm", r.rows.length > 8000 ? [] : r.rows);
  go("report");
  const sk = r.skipped, why = [[sk.nomor_rusak, "nomor tidak utuh 17 digit (simpan sebagai teks, jangan diubah di Excel)"], [sk.tanggal_rusak, "tanggal tidak terbaca"], [sk.batal, "batal/diganti"], [sk.tanpa_nomor, "tanpa nomor"]].filter(([n]) => n).map(([n, t]) => `${n} ${t}`);
  toast(`${r.rows.length} faktur pajak masukan terbaca.${why.length ? " Perhatikan: " + why.join("; ") + "." : ""}`, !r.rows.length || sk.nomor_rusak > 0 || sk.tanggal_rusak > 0);
}

async function readNsfp(file, cols) {
  if (file.size > 2.8 * 1024 * 1024) throw new Error("File terlalu besar (maksimal 2,8 MB). Ekspor per masa pajak.");
  const data = await new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1] || ""); r.onerror = () => fail(new Error("File tidak bisa dibaca.")); r.readAsDataURL(file); });
  const r = await api("/api/nsfp", {name:file.name, data, ...cols});
  if (r.ref_col === null || r.num_col === null) { if (!S.pick) S.from = S.report; S.report = "nsfp"; S.pick = {headers:r.headers, file}; return go("report"); }
  S.pick = null; if (S.from) { S.report = S.from; S.from = ""; }
  S.ctx = r.all || []; store.set(S.slug + "_coretax", S.ctx.length > 8000 ? [] : S.ctx);   // terlalu besar: hanya di memori sesi ini
  const found = Object.entries(r.found), skip = r.skipped;
  for (const [ref, v] of found) S.nsfp[ref] = v;
  if (found.length) store.set(S.slug + "_nsfp", S.nsfp);
  go("report");
  const why = [[skip.nomor_rusak, "nomor tidak utuh 17 digit (simpan sebagai teks, jangan diubah di Excel)"], [skip.tanpa_nomor, "belum bernomor"],
    [skip.batal, "batal/draft/diganti"], [skip.tanpa_referensi, "tanpa Referensi"], [skip.ganda, "Referensi punya lebih dari satu nomor"]]
    .filter(([n]) => n).map(([n, t]) => `${n} ${t}`);
  toast(`${found.length} nomor faktur pajak terbaca.${why.length ? " Dilewati: " + why.join("; ") + "." : ""}`, !found.length || skip.nomor_rusak > 0 || skip.ganda > 0);
}

/* ---------- simulasi upload: meniru alur Coretax, tidak ada yang dikirim ke DJP ---------- */
const newSim = () => ({file:null, invoices:[], seq:0, pick:new Set(), open:"", signing:false});
const SIM_STATUS = {draft:["info","Draft"], approved:["ok","Disetujui (simulasi)"]};

async function simImport(name, xml) {
  const r = await api("/api/simulate", {xml, npwp:S.settings.npwp});
  const sim = S.sim ||= newSim();
  sim.file = {name, ok:r.ok, errors:r.errors, invoices:r.invoices, at:new Date().toLocaleString("id-ID")};
  sim.signing = false; sim.open = ""; sim.pick = new Set(); S.tab.sim = r.ok && !r.invoices.some(i => i.warnings.length) ? "pk" : "impor";   // peringatan jangan sampai terlewat
  if (r.ok) for (const inv of r.invoices) sim.invoices.push({...inv, id:String(++sim.seq), status:"draft", number:inv.number, serial:""});
  go("sim");
  toast(r.ok ? `${r.invoices.length} faktur berhasil diimpor sebagai draft.` : "Validasi gagal. Lihat daftar kesalahan.", !r.ok);
}

function simView() {
  const sim = S.sim ||= newSim(), f = sim.file, list = sim.invoices;
  const problems = f ? [...f.errors.map(e => ["File", e]), ...f.invoices.flatMap((i, n) => i.errors.map(e => [i.ref || `Faktur ke-${n + 1}`, e]))] : [];
  const warns = f ? f.invoices.flatMap((i, n) => i.warnings.map(w => `${i.ref || `Faktur ke-${n + 1}`}: ${w}`)) : [];
  const picked = list.filter(i => sim.pick.has(i.id)), drafts = picked.filter(i => i.status === "draft");
  const open = list.find(i => i.id === sim.open);
  const ready = chosen().filter(x => !x.issues.length).length;
  return `<div class="stack export-view">
    <div class="note"><b>SIMULASI.</b> Ini latihan di dalam aplikasi, bukan Coretax. Tidak ada data yang dikirim ke DJP, dan nomor berawalan <b>SIM-</b> bukan nomor faktur pajak.</div>
    ${tabs("sim", [["impor", "1. Impor &amp; Monitoring", `<div class="card stack"><h1>Impor Data</h1>
      <div class="row"><div class="f" style="flex:1;display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600"><span>File XML faktur keluaran</span><div class="filepick"><input type="file" id="simFile" accept=".xml,text/xml,application/xml" hidden><label for="simFile" class="btn o">Pilih file XML</label>
          <span class="${f ? "" : "muted"}">${f ? `<b>${esc(f.name)}</b> (sudah diimpor ${esc(f.at)})` : "Belum ada file dipilih"}</span></div></div>
        <button class="btn b" id="simFromApp" ${ready ? "" : "disabled"}>Pakai faktur terpilih (${ready})</button></div></div>
    ${f ? `<div class="card stack"><h1>Monitoring XML</h1>
      ${problems.length ? "" : `<div><span class="badge ok">Faktur dibuat</span></div>`}
      ${problems.length ? `<div><span class="badge bad">Validasi gagal</span> <span class="muted">Seluruh file ditolak. Perbaiki datanya, buat XML ulang, lalu impor lagi.</span></div>${tbl([["Faktur"],["Kesalahan"]], problems.map(([a, b]) => [esc(a), esc(b)]))}
        <div><button class="btn o s" data-view="review">Ke Cek &amp; Lengkapi</button></div>` : ""}
      ${warns.length ? `<div class="note scroll"><b>Peringatan:</b><br>${warns.map(esc).join("<br>")}</div>` : ""}</div>` : ""}`],
    ["pk", `2. Pajak Keluaran (${list.length})`, `<div class="card list stack"><div class="between"><h1>Pajak Keluaran</h1>
        <div class="row"><button class="btn o" id="simDelete" ${drafts.length ? "" : "disabled"}>Hapus draft (${drafts.length})</button>
          <button class="btn" id="simUpload" ${drafts.length ? "" : "disabled"}>Upload Faktur (${drafts.length})</button></div></div>
      ${sim.signing && drafts.length ? `<div class="note stack"><div><b>Tanda tangan elektronik (simulasi)</b> untuk ${drafts.length} faktur, PPN Rp${money(sum(drafts, "ppn"))}.<br>
          Di Coretax Anda diminta sertifikat elektronik atau kode otorisasi DJP. Di sini tidak perlu, jadi jangan ketik passphrase Coretax.</div>
          <div class="row"><button class="btn" id="simSign">Konfirmasi Tanda Tangan</button><button class="btn o" id="simCancel">Batal</button></div></div>` : ""}
      ${list.length ? tblAll([[`<input type="checkbox" id="simAll" aria-label="Pilih semua" title="Pilih semua" ${picked.length === list.length ? "checked" : ""}>`],["Referensi"],["Pembeli"],["DPP (Rp)","r"],["PPN (Rp)","r"],["Status"],["Nomor"],["","r"]],
        list.map(i => [`<input type="checkbox" data-sim="${i.id}" aria-label="Pilih ${esc(i.ref)}" ${sim.pick.has(i.id) ? "checked" : ""}>`,
          esc(i.ref), esc(i.name), money(i.dpp), money(i.ppn), `<span class="badge ${SIM_STATUS[i.status][0]}">${SIM_STATUS[i.status][1]}</span>`,
          esc(i.serial || "-"), `<button class="btn o s" data-simopen="${i.id}">Lihat</button>`]))
        : `<p class="muted">Belum ada faktur. Impor file XML dulu.</p>`}
      ${list.length ? `<div><button class="link" id="simReset">Kosongkan simulasi</button></div>` : ""}</div>
    ${open ? `<div class="card stack" id="simDetail"><div class="between"><h2>Detail ${esc(open.ref)}</h2><button class="btn o s" id="simClose">Tutup</button></div>
      <dl class="nums">${[["Tanggal", dmy(open.date)], ["Kode transaksi", open.trx], ["Pembeli", open.name], [open.doc, open.number], ["Alamat", open.address]]
        .map(([n, v]) => `<div><dt>${esc(n)}</dt><dd>${esc(v || "-")}</dd></div>`).join("")}</dl>
      ${tbl([["Barang/Jasa"],["Satuan"],["Qty","r"],["Harga","r"],["DPP","r"],["DPP nilai lain","r"],["PPN","r"]],
        open.items.map(x => [esc(x.Name), esc(x.Unit), money(+x.Qty), money(+x.Price), money(+x.TaxBase), money(+x.OtherTaxBase), money(+x.VAT)]))}</div>` : ""}`]])}
    <p class="muted">Lolos di simulasi belum tentu diterima Coretax: NPWP/NIK terdaftar, status PKP, NITKU, dan sertifikat elektronik hanya bisa diperiksa DJP. Daftar simulasi hilang bila halaman dimuat ulang.</p></div>`;
}

const empty = () => `<div class="card stack"><div>${S.data ? "Belum ada faktur yang dipilih." : "Belum ada data. Tampilkan transaksi dulu."}</div>
  <div><button class="btn b" data-view="data">Ke Pilih Transaksi</button></div></div>`;

function unitNames() {
  const m = new Map(Object.keys(S.settings.unit_map).map(k => [k, k]));
  for (const d of S.data ? S.data.detail : []) { const n = String(d["Satuan Zahir"] || "").trim(); if (n) m.set(n.toLowerCase(), n); }
  return [...m].sort((a, b) => a[0].localeCompare(b[0]));
}
// sisa isian lama (client header / nama database) dari versi sebelumnya dibersihkan: client kini dibaca otomatis
try { Object.keys(localStorage).filter(k => k.startsWith("zec_client:") || k === "zec_loginSlug").forEach(k => localStorage.removeItem(k)); } catch {}

// kode yang dipakai bila tidak diatur manual (hasil hitungan server pada data yang sedang tampil)
function autoUnit(key) {
  if (S.settings.unit_map[key] || !S.data) return "";
  const d = S.data.detail.find(x => String(x["Satuan Zahir"] || "").trim().toLowerCase() === key && !(S.itemEdits[lineKey(x)] || {}).unit);
  return d ? ` (${d["Nama Satuan Ukur"]}${d["Nama Satuan Ukur"] === "UM.0033" ? " Lainnya" : ""})` : "";
}

const toTop = () => { window.scrollTo(0, 0); document.querySelector("#app .main").scrollTo(0, 0); };

function go(view) {
  const at = view === S.view ? $("view").querySelector(".scroller")?.scrollTop : 0;
  S.view = view; S.dirty = false;
  $("title").textContent = VIEWS[view][0];
  $("view").innerHTML = VIEWS[view][1]();
  paginate($("view"), view);
  if (at) $("view").querySelector(".scroller")?.scrollTo(0, at);
  for (const b of $("nav").children) {
    b.setAttribute("aria-current", b.dataset.view === view ? "page" : "false");
    if (b.dataset.view === view) $("nav").scrollLeft = b.offsetLeft - 16;      // di HP menu digeser ke samping
  }
  remember();
}

/* ---------- aksi ---------- */
async function download(fmt) {
  const ready = chosen().filter(f => !f.issues.length), ids = ready.map(f => f.id);
  let blob, zip = false;
  if (fmt === "xml") {
    const max = +S.settings.xml_max || 0;
    if (max && ids.length > max) { blob = await (await api("/api/export/xml", payload({ids, max}), true)).blob(); zip = true; }
    else { S.xml ||= await (await api("/api/export/xml", payload({ids}), true)).text(); blob = new Blob([S.xml], {type:"application/xml"}); }
  } else blob = await (await api("/api/export/xlsx", payload({ids}), true)).blob();
  save(blob, `Faktur_Keluaran_${S.d1}_${S.d2}.${zip ? "zip" : fmt}`);
  S.history.unshift({at:Date.now(), fmt, period:`${S.d1} s/d ${S.d2}`, rows:ready.map(f => ({id:f.id, ref:f.Referensi, ppn:f.ppn}))});
  S.history = S.history.slice(0, 50); store.set(S.slug + "_history", S.history);
  ids.forEach(id => S.done.add(id)); store.set(S.slug + "_exported", [...S.done]);
  go("export");
  toast(zip ? `${ready.length} faktur diunduh dalam ${Math.ceil(ready.length / S.settings.xml_max)} file XML (ZIP).` : `${ready.length} faktur diunduh (${fmt === "xml" ? "XML" : "Excel"}).`);
}
function save(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// buka tempat yang perlu dilengkapi, lalu kursor langsung di isian pertama yang bermasalah
const FIELD_OF = [[/^NPWP\/NIK/, "#npwp"], [/ID TKU pembeli/, "#tku"], [/Nama pembeli/, "#name"], [/Alamat/, "#address"], [/negara/i, "#country"], [/07\/08/, "#ket"], [/Kode transaksi/, "#trx"],
  [/satuan/i, "[data-k=unit]"], [/kode barang/i, "[data-k=code]"], [/nama barang/i, "[data-k=name]"]];
function fix(id) {
  const f = S.data.faktur.find(x => x.id === id);
  const first = f.issues[0];
  if (/penjual|diskon|tanpa PPN/i.test(first)) {
    S.back = "data"; go("defaults"); const el = $(/tanpa PPN/.test(first) ? "nontax" : /diskon/i.test(first) ? "discount_mode" : /TKU/.test(first) ? "tku" : "npwp"); reveal(el); return el.focus();
  }
  S.sel.add(id); S.current = id; S.back = "data"; go("review");
  const hit = FIELD_OF.find(([re]) => re.test(first));
  const el = hit && document.querySelector("#invoice " + hit[1]);
  if (el) { reveal(el); el.focus(); el.scrollIntoView({block:"center"}); }
}

document.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const d = b.dataset;
  if (d.tab) return showTab(d.tab);
  if (d.act === "logout") { if (await leave()) logout(); return; }
  if (d.act === "switch") { if (await leave()) { screen("companies"); remember(); } return; }
  if (d.open) return run(b, () => openCompany(d.open));
  if (d.fix) return fix(d.fix);
  if (d.view) { if (await leave()) { S.back = ""; if (d.guide) S.guide = d.guide; if (d.report) { S.report = d.report; S.pick = null; } go(d.view); toTop(); } return; }
  if (d.go) { if (await leave()) { S.current = d.go; go("review"); toTop(); } return; }
  if (d.edit) { S.back = ""; S.sel.add(d.edit); S.current = d.edit; return go("review"); }
  if (d.forget !== undefined) {
    if (!await ask("Hapus koreksi?", `Koreksi untuk "${d.forget}" dihapus. Jenis, kode, dan satuan kembali ke default.`, "Hapus", true)) return;
    return run(b, async () => { delete S.itemEdits[d.forget]; store.set(S.slug + "_items", S.itemEdits); if (S.data) await load(true); go("defaults"); });
  }
  if (b.id === "only") { S.sel = new Set([...document.querySelectorAll("[data-sel]")].map(c => c.dataset.sel)); S.xml = null; return go("data"); }
  if (b.id === "print") { document.querySelectorAll("#view details").forEach(x => x.open = true); return window.print(); }
  if (b.id === "reset") {
    if (!await ask("Hapus koreksi faktur?", "Data pembeli (untuk semua faktur pelanggan ini) serta jenis, kode, dan satuan barangnya kembali ke data Zahir.", "Hapus koreksi", true)) return;
    return run(b, async () => {
    const f = S.data.faktur.find(x => x.id === S.current);
    delete S.invoiceEdits[f.id]; delete S.custEdits[f.cust]; store.set(S.slug + "_customers", S.custEdits); for (const l of linesOf(f)) delete S.itemEdits[lineKey(l)];
    store.set(S.slug + "_invoices", S.invoiceEdits); store.set(S.slug + "_items", S.itemEdits);
    await load(true); go("review"); toast("Koreksi dihapus.");
  }); }
  if (b.id === "makeTable") return run(b, async () => {
    const ids = chosen().filter(f => !f.issues.length).map(f => f.id);
    const r = await api("/api/export-table", payload({ids}));
    S.table = {...r, data:S.data, key:ids.join(",")}; S.tableAll = false; S.tab.export = "tabel"; go("export");
  });
  if (b.id === "tableAll") { S.tableAll = true; return go("export"); }
  if (b.id === "makeXml") return run(b, async () => {
    const ids = chosen().filter(f => !f.issues.length).map(f => f.id);
    S.xml = await (await api("/api/export/xml", payload({ids}), true)).text(); S.tab.export = "xml"; go("export");
  });
  if (b.id === "download") return run(b, () => download("xml"));
  if (b.id === "toSim" || b.id === "simFromApp") return run(b, async () => {
    const ids = chosen().filter(f => !f.issues.length).map(f => f.id);
    const xml = await (await api("/api/export/xml", payload({ids}), true)).text();
    await simImport(`Faktur_Keluaran_${S.d1}_${S.d2}.xml`, xml); toTop();
  });
  if (b.id === "simUpload") { S.sim.signing = true; return go("sim"); }
  if (b.id === "simCancel") { S.sim.signing = false; return go("sim"); }
  if (b.id === "simSign") {
    const todo = S.sim.invoices.filter(i => S.sim.pick.has(i.id) && i.status === "draft");
    for (const i of todo) { i.status = "approved"; i.serial = "SIM-" + i.id.padStart(6, "0"); }
    S.sim.signing = false; S.sim.pick = new Set(); go("sim"); return toast(`${todo.length} faktur disetujui (simulasi).`);
  }
  if (b.id === "simDelete") {
    if (!await ask("Hapus draft?", "Faktur draft yang dipilih dihapus dari simulasi.", "Hapus", true)) return;
    S.sim.invoices = S.sim.invoices.filter(i => !(S.sim.pick.has(i.id) && i.status === "draft"));
    S.sim.pick = new Set(); S.sim.signing = false; S.sim.open = ""; return go("sim");
  }
  if (b.id === "simReset") { if (await ask("Kosongkan simulasi?", "Semua faktur di simulasi dihapus. Data di Zahir dan Coretax tidak berubah.", "Kosongkan", true)) { S.sim = newSim(); go("sim"); } return; }
  if (b.id === "simClose") { S.sim.open = ""; return go("sim"); }
  if (d.simopen) { S.sim.open = d.simopen; go("sim"); return $("simDetail").scrollIntoView({behavior:"smooth", block:"start"}); }
  if (b.id === "buyersDl") return run(b, buyersDownload);
  if (b.id === "buyersReset") return buyersPick(null);
  if (b.id === "buyersGo") { const f = S.buyersFile; return f && run(b, async () => { await buyersApply(f); buyersPick(null); }); }
  if (b.id === "backupDl") return backupDownload();
  if (b.id === "xlsx") return run(b, () => download("xlsx"));
  if (b.id === "nsfpApply") {
    if (!$("refCol").value || !$("numCol").value) return toast("Pilih kedua kolom dulu.", true);
    return run(b, () => readNsfp(S.pick.file, {ref_col:+$("refCol").value, num_col:+$("numCol").value}));
  }
  if (b.id === "nsfpPush") return run(b, nsfpPreview);
  if (b.id === "nsfpPushCancel") { S.push = null; return go("report"); }
  if (b.id === "nsfpPushCsv") return nsfpPushCsv();
  if (b.id === "nsfpPushGo") {
    const n = S.push.rows.filter(r => r.status === "siap").length;
    if (!await ask("Kirim nomor faktur pajak ke Zahir?", `${n} nomor akan ditulis ke faktur penjualan di Zahir. Hanya field nomor faktur pajak yang diisi.`, "Kirim")) return;
    return run(b, nsfpSend);
  }
  if (b.id === "pmzLoad") return run(b, pmzLoad);
  if (b.id === "returLoad") return run(b, () => returLoad("jual"));
  if (b.id === "returbLoad") return run(b, () => returLoad("beli"));
  if (b.id === "pmClear") {
    if (!await ask("Hapus data Pajak Masukan?", "Data yang tersimpan di browser ini dihapus. Data di Coretax tidak berubah.", "Hapus", true)) return;
    S.pm = {slug:S.slug, rows:[]}; store.set(S.slug + "_pm", []); return go("report");
  }
  if (b.id === "nsfpClear") {
    if (!await ask("Hapus semua nomor faktur pajak?", "Nomor yang tersimpan di browser ini dihapus. Nomor di Coretax tidak berubah.", "Hapus", true)) return;
    S.nsfp = {}; S.ctx = []; store.set(S.slug + "_nsfp", S.nsfp); store.set(S.slug + "_coretax", []); return go("report");
  }
  if (b.id === "csv") {
    $("reportBody").classList.add("all");
    const rows = [...document.querySelectorAll("#reportBody tr")].map(tr => [...tr.cells].map(c => {
      const sl = c.querySelector("select"); let v = (sl ? (sl.selectedOptions[0] || {text:""}).text : c.innerText).replace(/\n/g, " "); if (/^[=+\-@]/.test(v) || /^\d{16,}$/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }).join(";"));
    $("reportBody").classList.remove("all");
    save(new Blob(["﻿" + rows.join("\r\n")], {type:"text/csv"}), `laporan_${S.report}.csv`);
  }
});

document.addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.sel) { t.checked ? S.sel.add(t.dataset.sel) : S.sel.delete(t.dataset.sel); S.xml = null; return go("data"); }
  if (t.id === "all") { document.querySelectorAll("[data-sel]").forEach(c => t.checked ? S.sel.add(c.dataset.sel) : S.sel.delete(c.dataset.sel)); S.xml = null; return go("data"); }
  if (t.dataset.sim) { t.checked ? S.sim.pick.add(t.dataset.sim) : S.sim.pick.delete(t.dataset.sim); return go("sim"); }
  if (t.id === "pmzFilter") { S.pmzFilter = t.value; return go("report"); }
  if (t.dataset.retur) { const k = t.dataset.retur, all = returStore(k); all[t.dataset.rid] = t.value; store.set(S.slug + RET[k].store, all); return go("report"); }
  if (t.id === "simAll") { S.sim.pick = new Set(t.checked ? S.sim.invoices.map(i => i.id) : []); return go("sim"); }
  if (t.id === "simFile") {
    const file = t.files[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return toast("File terlalu besar (maksimal 3 MB). Pecah periodenya.", true);
    return run(null, async () => simImport(file.name, await file.text()));
  }
  if (t.id === "d1") { S.f1 = t.value; return; }
  if (t.id === "d2") { S.f2 = t.value; return; }
  if (t.id === "show") { S.show = t.value; return go("data"); }
  if (t.id === "per") {
    S.per = +t.value; store.set("per", S.per); S.page = {};
    $("view").querySelectorAll(".pager").forEach(x => x.remove()); $("view").querySelectorAll(".off").forEach(x => x.classList.remove("off"));
    paginate($("view"), S.view); return $("view").querySelectorAll(".scroller").forEach(x => x.scrollTo(0, 0));
  }
  if (t.id === "pick") { const id = t.value; return leave().then(yes => { if (yes) { S.current = id; go("review"); } else t.value = S.current; }); }
  if (t.id === "buyersFile") { const file = t.files[0]; t.value = ""; return file && buyersPick(file); }
  if (t.id === "backupFile") { const file = t.files[0]; t.value = ""; return file && run(null, () => backupRestore(file)); }
  if (t.id === "pmFile") { const file = t.files[0]; return file && run(null, () => readPm(file)); }
  if (t.id === "nsfpFile") { const file = t.files[0]; return file && run(null, () => readNsfp(file, {})); }
  if (t.id === "report") { S.pick = null; S.report = t.value; return go("report"); }
  if (t.id === "calMasa") { if (/^\d{4}-\d{2}$/.test(t.value)) S.calMasa = t.value; return go("cal"); }
  if (t.id === "calLibur") { store.set("libur", t.value); return go("cal"); }
  if (t.dataset.cal) { const [masa, id] = t.dataset.cal.split("|"); calSet(masa, id, t.value); return go("cal"); }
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

$("coQ").addEventListener("input", () => { delete S.page["co:0"]; renderCompanies(); });
$("coStatus").addEventListener("change", renderCompanies);
// kata sandi: tombol mata untuk melihat / menyembunyikan
const EYE = {on:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  off:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 19C5 19 1 12 1 12a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="M1 1l22 22"/></svg>'};
function setEye(show) {
  $("password").type = show ? "text" : "password";
  $("pwEye").innerHTML = show ? EYE.off : EYE.on;
  const t = show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi";
  $("pwEye").setAttribute("aria-label", t); $("pwEye").title = t;
}
setEye(false);
$("pwEye").addEventListener("click", () => { setEye($("password").type === "password"); $("password").focus(); });
// server yang pernah dipakai disarankan saat mengetik (tersimpan di browser ini; tanpa kata sandi)
function serverHistory() { const v = store.get("servers", []); return Array.isArray(v) ? v : []; }
function renderServers() { $("serverList").innerHTML = serverHistory().map(x => `<option value="${esc(x)}"></option>`).join(""); }
function rememberServer(v) {
  const x = String(v || "").trim().toLowerCase(); if (!x) return;
  store.set("servers", [x, ...serverHistory().filter(y => y !== x)].slice(0, 12)); renderServers();
}
renderServers();
// klik dua kali pada baris = buka data perusahaan itu
$("coBody").addEventListener("dblclick", e => {
  const btn = e.target.closest("tr")?.querySelector("[data-open]");
  if (!btn || btn.disabled) return;
  getSelection()?.removeAllRanges();                                    // teks yang ikut terblok dibersihkan
  run(btn, () => openCompany(btn.dataset.open));
});
// isian wajib yang berada di tab tersembunyi: buka tabnya supaya pesan browser terlihat
document.addEventListener("invalid", e => reveal(e.target), true);
let typing;
document.addEventListener("input", e => { if (e.target.id !== "q") return; S.q = e.target.value; clearTimeout(typing); typing = setTimeout(() => S.view === "data" && search(), 200); });
document.addEventListener("input", e => { if (e.target.id !== "per" && e.target.closest("#invoice, #settings, #units")) S.dirty = true; });
window.addEventListener("beforeunload", e => { if (S.dirty) e.preventDefault(); });
$("loginForm").addEventListener("submit", e => { e.preventDefault(); run($("btnLogin"), async () => {
  const r = await api("/api/login", {server:$("server").value, email:$("email").value, password:$("password").value});
  store.set("server", $("server").value); rememberServer($("server").value); store.set("email", $("email").value); await enter(r);
}); });
$("btnDemo").addEventListener("click", e => run(e.target, async () => enter(await api("/api/demo", {}))));
$("manualForm").addEventListener("submit", e => { e.preventDefault(); run(null, () => openCompany($("manualSlug").value.trim().toLowerCase())); });

document.addEventListener("submit", e => {
  const id = e.target.id;
  if (!["filter","invoice","settings","units"].includes(id)) return;
  e.preventDefault();
  const btn = e.submitter;
  if (id === "filter") run(btn, async () => {
    const old = [S.d1, S.d2]; S.d1 = $("d1").value; S.d2 = $("d2").value;
    const stop = new AbortController(), wait = showWaiting(stop);
    try { await load(false, true, stop.signal); }
    catch (err) {
      [S.d1, S.d2] = old;                                              // data lama tetap cocok dengan periodenya
      if (!stop.signal.aborted) throw err;
      throw new Error(stop.signal.reason === "batal" ? "Penarikan data dibatalkan." : `Tidak ada jawaban dalam ${LOAD_LIMIT} detik. Coba lagi, atau persempit periodenya.`);
    } finally { wait.end(); }
    S.f1 = S.f2 = ""; go("data"); toast(`Data ditarik dalam ${money(S.data.seconds)} detik.`);
  });
  if (id === "invoice") run(btn, async () => {
    const f = S.data.faktur.find(x => x.id === S.current), lines = linesOf(f);
    // simpan hanya yang benar-benar diubah, supaya data ERP yang diperbarui tetap terbaca
    const cols = {trx:"Kode Transaksi", ket:"Keterangan Tambahan", cap:"Cap Fasilitas", idtype:"Jenis ID Pembeli", npwp:"NPWP/NIK Pembeli",
      docno:"Nomor Dokumen", tku:"ID TKU Pembeli", name:"Nama Pembeli", address:"Alamat Pembeli", email:"Email Pembeli", country:"Negara Pembeli"};
    const form = e.target;
    for (const [k, col] of Object.entries(cols)) {
      const v = form.querySelector("#" + k).value.trim();
      if (v === String(f[col] ?? "")) continue;
      if (!BUYER.includes(k)) { (S.invoiceEdits[f.id] ||= {})[k] = v; continue; }
      (S.custEdits[f.cust] ||= {})[k] = v;
    }
    const orig = {name:"Nama Barang Jasa", opt:"Barang/Jasa", code:"Kode Barang Jasa", unit:"Nama Satuan Ukur"};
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
    S.dirty = false;
    const left = S.data.faktur.find(x => x.id === f.id)?.issues || [];
    if (btn?.id === "next") { S.back = ""; go("export"); toTop(); toast("Tersimpan."); }
    else if (S.back === "data" && !left.length) { S.back = ""; go("data"); toast("Tersimpan, faktur siap diexport."); }
    else { go("review"); toast(left.length ? "Tersimpan. Masih ada yang perlu dilengkapi." : "Tersimpan."); }
  });
  // dua form di halaman ini disimpan sekaligus, tombol Simpan mana pun yang diklik (isian tidak hilang)
  if (id === "settings" || id === "units") run(btn, async () => {   // satu tombol menyimpan dua form
    const v = k => $(k).value.trim();
    const map = {...S.settings.unit_map};
    document.querySelectorAll("#units [data-unit]").forEach(c => { if (c.value) map[c.dataset.unit] = c.value; else delete map[c.dataset.unit]; });
    let npwp = v("npwp").replace(/\D/g, ""), tku = v("tku").replace(/\D/g, "");
    const lama = npwp.length === 15;                 // NPWP badan format lama: 16 digit = 0 + 15 digit
    if (lama) { npwp = "0" + npwp; if (tku.length === 21) tku = "0" + tku; }
    S.settings = {...S.settings, unit_map:map, npwp, tku, kode_trx:v("kode_trx"), kode_a:v("kode_a"), kode_b:v("kode_b"),
      vat_rate:+v("vat_rate"), discount_mode:v("discount_mode"), nontax:v("nontax"), line_note:v("line_note"), price_incl_tax:v("incl") === "1", xml_max:+v("xml_max"), dpp_lain_codes:v("dpp_lain").split(",").map(x => x.trim()).filter(Boolean).map(x => x.padStart(2, "0"))};
    store.set(S.slug + "_settings", S.settings);
    if (S.data) await load(true);
    if (npwp.length !== 16) { go("defaults"); toast(`NPWP penjual ${npwp ? "baru " + npwp.length + " digit" : "belum diisi"}, harus 16 digit.`, true); return; }
    go(S.back === "data" || !S.data ? "data" : "defaults"); S.back = "";
    toast(lama ? `NPWP 15 digit dilengkapi menjadi ${npwp} (ditambah 0 di depan). Pastikan sesuai.` : "Pengaturan tersimpan.");
  });
});

(async function init() {
  const t = new Date(), iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  S.d1 = iso(new Date(t.getFullYear(), t.getMonth(), 1)); S.d2 = iso(new Date(t.getFullYear(), t.getMonth() + 1, 0));
  try {
    S.cfg = await api("/api/config");
    S.per = store.get("per", 100) === 200 ? 200 : 100;
    $("server").value = store.get("server", S.cfg.default_server); $("email").value = store.get("email", "");
    $("btnDemo").hidden = !S.cfg.demo;
    await restore();
  } catch (e) { toast("Server aplikasi tidak bisa dihubungi: " + e.message, true); }
})();

document.querySelectorAll("[data-ver]").forEach(e => { e.textContent = "v" + VERSION; });

// Cetak (tombol Cetak / PDF maupun Ctrl+P): salin isi halaman ke #printRoot dan atur kertas. Laporan memakai A4 landscape.
addEventListener("beforeprint", () => {
  const view = $("view"); if (!view) return;
  const root = document.createElement("div"); root.id = "printRoot";
  root.innerHTML = view.innerHTML;
  root.querySelectorAll("[id]").forEach(e => e.removeAttribute("id"));
  const css = document.createElement("style"); css.id = "printPage";
  css.textContent = `@page{size:A4 ${S.view === "report" || S.view === "export" ? "landscape" : "portrait"};margin:10mm}`;
  document.head.appendChild(css); document.body.appendChild(root); document.documentElement.classList.add("printing");
});
addEventListener("afterprint", () => {
  document.documentElement.classList.remove("printing");
  $("printRoot")?.remove(); $("printPage")?.remove();
});
