"""Zahir ERP - Coretax: API Flask (Vercel mendeteksi `app`). Password tidak disimpan; data pajak hanya ditahan di memori function beberapa menit."""
import base64
import datetime as dt
import gzip
import hashlib
import ipaddress
import socket
import os
import re
import time

import requests
from flask import Flask, jsonify, request, send_file, send_from_directory, abort
from werkzeug.exceptions import HTTPException

import core
import demo
import masukan
import nsfp
import buyers
import rules
import simulate

app = Flask(__name__)
PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")
app.config["MAX_CONTENT_LENGTH"] = 4 * 1024 * 1024       # batas Vercel 4,5 MB
DEMO_ON = os.environ.get("DEMO_MODE", "1") == "1"

ALLOWED = [s.strip().lower().lstrip(".") for s in
           os.environ.get("ALLOWED_SERVERS", "zahironline.com,zahirerp.com").split(",") if s.strip()]
GO_CLIENT_B64 = (os.environ.get("ZAHIR_GO_CLIENT_B64") or "").strip()


def read_clients(env):
    """Client khusus per host. Utama: ZAHIR_CLIENTS berisi "host=client" (satu per baris, atau dipisah koma/titik koma).
    Env lama ZAHIR_CLIENT_<HOST> tetap dibaca; bila host sama, ZAHIR_CLIENTS yang dipakai."""
    out = {}
    for k, v in env.items():
        if k.startswith("ZAHIR_CLIENT_") and k != "ZAHIR_CLIENT_B64" and v.strip():
            out[k[len("ZAHIR_CLIENT_"):].lower().replace("_", ".")] = v.strip()
    for item in re.split(r"[\n,;]+", env.get("ZAHIR_CLIENTS") or ""):
        host, _, client = item.partition("=")                 # "=" di ujung base64 tetap utuh
        host = re.sub(r"^https?://", "", host.strip().lower()).split("/")[0].split(":")[0]
        if host and client.strip():
            out[host] = client.strip()
    return out


CLIENTS = read_clients(os.environ)


class ApiError(Exception):
    def __init__(self, msg, code=400):
        super().__init__(msg); self.code = code


@app.errorhandler(ApiError)
def _api_error(ex):
    return jsonify(error=str(ex)), ex.code


@app.errorhandler(Exception)
def _any_error(ex):
    if isinstance(ex, HTTPException):
        return jsonify(error=ex.description), ex.code
    msg = core.friendly(f"{type(ex).__name__}: {ex}")
    code = 401 if "HTTP 401" in msg else 403 if "HTTP 403" in msg else 502
    return jsonify(error=msg), code


def is_listed(host):
    name = host.split(":")[0].lower()
    return any(name == s or name.endswith("." + s) for s in ALLOWED)


def public_only(name):
    """Tolak nama yang mengarah ke jaringan internal (localhost, LAN, metadata cloud, dll)."""
    try:
        found = {a[4][0].split("%")[0] for a in socket.getaddrinfo(name, None)}
    except (OSError, UnicodeError):
        raise ApiError(f"Server {name} tidak ditemukan. Periksa penulisannya.")
    if not found or not all(ipaddress.ip_address(a).is_global for a in found):
        raise ApiError(f"Server {name} mengarah ke jaringan internal, tidak bisa diakses dari versi web.")


def server_of(raw):
    """Validasi alamat server dari browser -> (protocol, host)."""
    proto, host = core.parse_server(raw)
    # hanya nama host biasa: karakter seperti @ # ? \ bisa membuat permintaan (beserta rahasia) terkirim ke server lain
    if not re.fullmatch(r"[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(:\d{1,5})?", host):
        raise ApiError("Alamat server tidak valid. Contoh: demo.zahirerp.com")
    host = host.lower()
    name = host.split(":")[0]
    try:
        ipaddress.ip_address(name); raise ApiError("Alamat IP tidak diizinkan di versi web. Gunakan aplikasi desktop.")
    except ValueError:
        pass
    if not is_listed(host):
        public_only(name)                             # domain di luar daftar: wajib mengarah ke alamat publik
    if proto != "https":
        raise ApiError("Versi web hanya mendukung server HTTPS.")
    return proto, host


def body():
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict): raise ApiError("Isi permintaan tidak valid (harus berupa objek JSON).")
    return data


def conn(b):
    """Data koneksi zsql dari header token + body (server, slug)."""
    auth = request.headers.get("Authorization", "")
    tok = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
    if not tok: raise ApiError("Sesi berakhir. Silakan login ulang.", 401)
    slug = str(b.get("slug") or "").strip().lower()
    if not re.fullmatch(r"[\w.-]{3,120}", slug): raise ApiError("Database belum dipilih.")
    proto, host = server_of(b.get("server"))
    return {"token": tok, "slug": slug, "protocol": proto.upper(), "server": host, "url": f"{proto}://{host}/api/v2/zsql"}


# ------------------------------------------------------------------ daftar perusahaan (halaman "Pilih Perusahaan")
def _pick(o, keys, depth=0, seen=None):
    """Nilai skalar pertama untuk salah satu `keys`, dicari sampai kedalaman 4 (sama dengan zahir-report)."""
    seen = set() if seen is None else seen
    if not isinstance(o, (dict, list)) or depth > 4 or id(o) in seen: return None
    seen.add(id(o))
    if isinstance(o, dict):
        for k in keys:
            v = o.get(k)
            if v is not None and not isinstance(v, (dict, list)): return v
        vals = list(o.values())
    else:
        vals = o
    for v in vals:
        r = _pick(v, keys, depth + 1, seen)
        if r is not None: return r
    return None


def _norm_status(v):
    k = re.sub(r"[^a-z]", "", str(v if v is not None else "").lower())
    if not k: return ""
    if re.search(r"inactive|notactive|nonactive|nonaktif|tidakaktif|disabled|suspend|deactiv", k): return "INACTIVE"
    if "postsubscri" in k: return "Post Subscribe"
    if "subscri" in k or "active" in k: return "Active"
    if "trial" in k: return "Trial"
    if "expire" in k: return "Expired"
    if "await" in k or "payment" in k: return "Awaiting Payment"
    return str(v)


def _company_row(c, host):
    co = c.get("company") if isinstance(c.get("company"), dict) else {}
    mem = c.get("membership") if isinstance(c.get("membership"), dict) else (co.get("membership") if isinstance(co.get("membership"), dict) else {})
    slugs = core._find_slugs(c, host) or [x for x in [core._find_key(c, "slug")] if x]
    if not slugs: return None
    status = _norm_status(mem.get("status") if mem.get("status") is not None else _pick(c, ["membership_status", "status"]))
    keys = ["expired_at", "expired_date", "expiry_date", "expire_at", "expired", "end_date"]
    exp = _pick(mem, keys)
    if exp is None: exp = _pick(c, keys)
    exp = "" if exp is None else str(exp)
    try:                                                    # tanggal berakhir sudah lewat -> Expired
        if exp and status != "INACTIVE" and dt.date.fromisoformat(exp[:10]) < dt.date.today(): status = "Expired"
    except ValueError:
        pass
    def txt(keys): v = _pick(c, keys); return "" if v is None else str(v)
    return {"name": str(co.get("name") or c.get("name") or c.get("company_name") or c.get("title") or slugs[0]),
            "slug": slugs[0], "version": txt(["version", "product_version", "app_version", "api_version"]),
            "edition": txt(["edition", "product_type", "product", "package", "variant_name"]),
            "expired": exp, "status": status}


def companies_full(tok, proto, host, clients, me=None):
    """Perusahaan milik user + versi/edisi/kedaluarsa/status. Mencoba tiap client sampai ada hasil;
    bila endpoint detail tidak terbaca, jatuh ke daftar nama+slug biasa. -> (list, catatan)"""
    root, notes = f"{proto}://{host}", []
    for client in clients:
        h = {"Authorization": f"Bearer {tok}", "client": client, "Accept": "application/json", "Content-Language": "id"}
        for ep, style in core.COMPANY_ENDPOINTS:
            out, seen = [], set()
            try:
                for page in range(1, 51):
                    r = requests.get(root + ep, headers=h, timeout=20, params=core._company_params(style, page), allow_redirects=False)
                    if r.status_code >= 300: raise RuntimeError(f"HTTP {r.status_code}")
                    data = r.json()
                    items = core.rows_from(data) or (data if isinstance(data, list) else [data])
                    n = len(out)
                    for it in items:
                        row = _company_row(it, host) if isinstance(it, dict) else None
                        if row and row["slug"] not in seen: seen.add(row["slug"]); out.append(row)
                    if len(items) < 20 or len(out) == n: break
            except (RuntimeError, ValueError, requests.RequestException) as ex:
                notes.append(f"{ep}: {core._short(ex)}")
            out = [c for c in out if c["status"] != "INACTIVE"]
            if out:
                out.sort(key=lambda c: c["name"].casefold())
                return out, ""
    dbs, note = core.list_companies({"token": tok, "protocol": proto, "server": host}, me)
    rows = [{"name": n, "slug": s, "version": "", "edition": "", "expired": "", "status": ""} for n, s in dbs]
    return rows, ("" if rows else note or "; ".join(notes[:3]))


def client_of(b):
    """Client header isian user (opsional). Hanya karakter token: tidak boleh ada spasi atau baris baru."""
    value = re.sub(r"^client\s*:\s*", "", str(b.get("client") or "").strip(), flags=re.I)
    if value and not re.fullmatch(r"[A-Za-z0-9+/=_-]{8,500}", value):
        raise ApiError("Client header tidak valid. Salin nilainya saja, tanpa spasi.")
    return value


# Client header dibaca dari javascript web server itu sendiri (file publik yang dimuat browser), lalu hanya dikirim
# kembali ke server yang sama. Jadi tidak perlu diisi manual dan tidak bocor ke server lain.
FOUND = {}                                  # host -> (waktu, [client]); hanya di memori
FOUND_TTL, MISS_TTL = 3600, 300
_SCRIPT = re.compile(r"""<script[^>]+src\s*=\s*["']([^"']+)["']|<link[^>]+rel\s*=\s*["']modulepreload["'][^>]+href\s*=\s*["']([^"']+)["']""", re.I)
_CLIENT = re.compile(r"""["']?\bclient["']?\s*[:=]\s*["']([A-Za-z0-9+/]{16,}={0,2})["']""")


def _client_like(v):
    """base64 dari "id:secret": hasil decode berupa teks cetak yang memuat satu tanda titik dua."""
    try:
        raw = base64.b64decode(v + "=" * (-len(v) % 4), validate=True).decode("ascii")
    except (ValueError, UnicodeError):
        return False
    return raw.count(":") == 1 and all(32 < ord(c) < 127 for c in raw) and len(raw) >= 12


def _grab(url, host, limit):
    """Ambil teks file dari host yang sama (tanpa redirect), dibatasi ukurannya."""
    r = requests.get(url, timeout=8, allow_redirects=False, stream=True, headers={"Accept": "*/*", "User-Agent": "Mozilla/5.0"})
    try:
        if r.status_code != 200: return ""
        data = b""
        for chunk in r.iter_content(65536):
            data += chunk
            if len(data) >= limit: break
        return data.decode("utf-8", "ignore")
    finally:
        r.close()


_ID = re.compile(r"""client-id["']\s*\)\s*\|\|\s*["']([^"']{4,120})["']""")
_SECRET = re.compile(r"""client-secret["']\s*\)\s*\|\|\s*["']([^"']{4,120})["']""")
_CHUNK_ID = re.compile(r"\.e\((\d{2,6})\)")
_CHUNK_MAP = re.compile(r"(\d{2,6}):\"([0-9a-f]{16,24})\"")


# Web Zahir Online merangkai client saat login: base64("<id>:" + bulan&tahun(MMYY, WIB) + "<secret>"), jadi berganti tiap bulan.
_MMYY = re.compile(r"""btoa\(`([\w-]{8,64}):\$\{[^}`]*?\.format\(["']MMYY["']\)\}([^`$]{4,40})`\)""")


def resolve_client(v):
    """Nilai siap kirim. Entri berpola bulanan dihitung dari waktu sekarang setiap dipakai."""
    if isinstance(v, tuple):
        now = dt.datetime.utcnow() + dt.timedelta(hours=v[3])
        return base64.b64encode(f"{v[1]}:{now:%m%y}{v[2]}".encode()).decode()
    return v


def _scan(text):
    """Cari client di satu file js: pola bulanan, nilai base64 siap pakai, atau id dan secret terpisah."""
    out = [("mmyy", m.group(1), m.group(2), 7) for m in _MMYY.finditer(text)]       # id dan secret tertulis langsung (WIB)
    out += [v for v in _CLIENT.findall(text) if _client_like(v)]
    i, k = _ID.search(text), _SECRET.search(text)
    if i and k and ":" not in i.group(1):
        if re.search(r"""\.utc\(\)\s*\.format\(["']MMYY["']\)""", text): out.append(("mmyy", i.group(1), k.group(1), 0))   # bulan&tahun UTC
        elif re.search(r"""utcOffset\(420\)\s*\.format\(["']MMYY["']\)""", text): out.append(("mmyy", i.group(1), k.group(1), 7))
        else: out.append(base64.b64encode(f"{i.group(1)}:{k.group(1)}".encode()).decode())
    return out


def discover_clients(host):
    """Cari nilai header client di halaman dan javascript web server. Hasil bisa kosong."""
    from concurrent.futures import ThreadPoolExecutor
    now = time.time()
    hit = FOUND.get(host)
    if hit and now < hit[0]: return hit[1]
    found, deadline = [], now + 22
    try:
        base = f"https://{host}/"
        html = _grab(base, host, 1_000_000)
        urls = []
        for m in _SCRIPT.finditer(html):
            u = requests.compat.urljoin(base, (m.group(1) or m.group(2)).strip())
            parts = requests.compat.urlparse(u)
            if parts.scheme == "https" and parts.netloc.lower() == host and u not in urls: urls.append(u)
        found += _scan(html)
        texts = {}
        for u in urls[:14]:                                   # file utama; chunk-nya dibaca dari peta runtime
            if found or time.time() > deadline: break
            texts[u] = _grab(u, host, 6_000_000)
            found += _scan(texts[u])
        if not found:                                         # aplikasi memecah kode jadi chunk: ikuti daftar chunk di file main
            hashes = {}
            for t in texts.values():
                for cid, h in _CHUNK_MAP.findall(t): hashes[cid] = h
            wanted = []
            for t in texts.values():
                for cid in _CHUNK_ID.findall(t):
                    if cid in hashes and cid not in wanted: wanted.append(cid)
            root = base
            def one(cid):
                if time.time() > deadline: return []
                try: return _scan(_grab(f"{root}{cid}.{hashes[cid]}.chunk.js", host, 6_000_000))
                except Exception: return []
            with ThreadPoolExecutor(8) as pool:
                for got in pool.map(one, wanted[:80]):
                    found += got
    except Exception:                       # apa pun yang salah: cukup anggap tidak ketemu
        pass
    found = list(dict.fromkeys(found))[:3]
    FOUND[host] = (now + (FOUND_TTL if found else MISS_TTL), found)
    return found


def client_list(host, given=""):
    """Urutan client yang dicoba: isian user, client dari env untuk host itu, lalu yang dibaca dari web server.
    Client bawaan dari env TIDAK dikirim ke domain di luar ALLOWED_SERVERS."""
    name = host.split(":")[0].lower()
    own = CLIENTS.get(name)
    generic = [c for c in (GO_CLIENT_B64, core.CLIENT_B64) if c] if is_listed(host) else []
    out = [given] if given else []
    if own: out.append(own)
    if not given and not own: out += [resolve_client(v) for v in discover_clients(name)]   # khusus server ini, lebih mungkin cocok
    out += generic if not own else []
    out = list(dict.fromkeys(out))
    if not out:
        raise ApiError(f"Client untuk {host} tidak ditemukan otomatis. Pastikan alamat server benar, atau hubungi pengembang aplikasi dengan menyebut nama servernya.")
    return out


def user_of(me):
    first, last = core._find_key(me, "first_name") or "", core._find_key(me, "last_name") or ""
    name = f"{first} {last}".strip() or core._find_key(me, "username") or ""
    return {"name": name, "email": core._find_key(me, "email") or ""}


@app.get("/")
def home():
    return send_file(os.path.join(PUBLIC, "index.html"))


@app.get("/<path:name>")
def public_file(name):
    """Untuk jalan lokal. Di Vercel, folder public/ dilayani CDN."""
    if name.startswith("api/"): abort(404)
    return send_from_directory(PUBLIC, name)


@app.get("/api/config")
def config():
    return jsonify(default_server=core.SERVER, demo=DEMO_ON, kode_trx=core.KODE_TRX,
                   ket=core.KET_TAMBAHAN, cap=core.CAP_FASILITAS)


@app.post("/api/demo")
def demo_login():
    if not DEMO_ON: raise ApiError("Mode demo dimatikan.", 404)
    return jsonify(token=demo.TOKEN, server=demo.SLUG, user={"name": "Demo", "email": "demo@contoh.co.id"},
                   companies=demo.COMPANIES, note="")


def is_demo(b):
    return DEMO_ON and request.headers.get("Authorization") == "Bearer " + demo.TOKEN and b.get("slug") == demo.SLUG


def client_note(host, given=""):
    """Beri tahu apakah client khusus server ini terbaca (nilainya tidak pernah ditampilkan)."""
    name = host.split(":")[0].lower()
    if given: return " Client header isian Anda sudah dicoba."
    if CLIENTS.get(name): return f" Client khusus {name}: terpakai."
    hit = FOUND.get(name)
    return f" Client dibaca otomatis dari {name}." if hit and hit[1] else f" Client khusus {name}: tidak ditemukan otomatis (bisa diisi lewat env ZAHIR_CLIENTS oleh pengelola aplikasi)."


def login_error(failures, note=""):
    """Tampilkan kode dan pesan asli Zahir supaya penyebabnya bisa dilacak."""
    text = failures[-1]
    m = re.search(r"HTTP (\d+)", text)
    code = int(m.group(1)) if m else 502
    found = re.search(r'"(?:message|error_description|error)"\s*:\s*"((?:[^"\\]|\\.){1,160})"', text)
    detail = f" Jawaban Zahir: HTTP {code}" + (f", {found.group(1)}" if found else "") + "."
    head = "Email atau password salah, atau akun tidak dikenal di server ini." if code in (400, 401) else "Login gagal."
    return ApiError(head + detail + note, code if code in (400, 401, 403) else 502)


@app.post("/api/login")
def login():
    b = body()
    email, pw = str(b.get("email") or "").strip(), str(b.get("password") or "")
    if not email or not pw: raise ApiError("Email dan password wajib diisi.")
    proto, host = server_of(b.get("server"))
    base = f"{proto}://{host}"
    slug = str(b.get("slug") or "").strip().lower()
    if slug and not re.fullmatch(r"[\w.-]{3,120}", slug): raise ApiError("Nama database tidak valid.")
    given = client_of(b)
    tries = client_list(host, given)
    tok = me = used = None
    failures = []
    note = client_note(host, given)
    for client in tries:                              # semua client dicoba sebelum menyerah
        try:
            tok, me = core.login(email, pw, base, client, slug)
            used = client
            break
        except RuntimeError as ex:
            failures.append(str(ex))
        except ValueError:                           # balasan bukan JSON / tanpa token: alamat API salah
            raise ApiError(f"{host} tidak membalas seperti API Zahir. Cek alamat API di tab Network (Request URL request \"me\")." + note, 502)
        except requests.RequestException as ex:
            raise ApiError(f"Tidak bisa terhubung ke {host} ({type(ex).__name__}). Server harus bisa diakses dari internet." + note, 502)
    if not used: raise login_error(failures, note)
    tries = [used] + [x for x in tries if x != used]      # client yang berhasil dicoba lebih dulu
    cos, note = companies_full(tok, proto, host, tries, me)
    if slug and not any(c.get("slug") == slug for c in cos):
        cos = [{"name": slug.split(".")[0], "slug": slug, "version": "", "edition": "", "expired": "", "status": ""}] + cos
    return jsonify(token=tok, server=host, user=user_of(me), companies=cos, note=note)


@app.post("/api/companies")
def companies():
    b = body()
    auth = request.headers.get("Authorization", "")
    tok = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
    if not tok: raise ApiError("Sesi berakhir. Silakan login ulang.", 401)
    proto, host = server_of(b.get("server"))
    cos, note = companies_full(tok, proto, host, client_list(host, client_of(b)))
    return jsonify(companies=cos, note=note)


@app.post("/api/connect")
def connect():
    b = body()
    if not is_demo(b): core.run("SELECT 1 AS ok", conn(b))
    return jsonify(ok=True)


RAW_TTL = 180                     # detik; hanya di memori function, tidak pernah ditulis ke disk
RAW = {}


def fetch_cached(f, fresh):
    """Data mentah per token+database+periode. "Tampilkan" selalu menarik ulang (fresh)."""
    key = hashlib.sha256(repr(sorted(f.items())).encode()).hexdigest()
    now = time.monotonic()
    for k in [k for k, v in RAW.items() if now - v[0] > RAW_TTL]: RAW.pop(k, None)
    if not fresh and key in RAW: return RAW[key][1]
    data = core.fetch(f)
    if len(RAW) >= 8: RAW.pop(min(RAW, key=lambda k: RAW[k][0]), None)
    RAW[key] = (now, data)
    return data


def load(b):
    """Tarik data lalu terapkan default, koreksi user, dan validasi."""
    d1, d2 = str(b.get("d1") or ""), str(b.get("d2") or "")
    for d in (d1, d2):
        try: dt.date.fromisoformat(d)
        except ValueError: raise ApiError("Tanggal tidak valid.")
    if d1 > d2: raise ApiError("Tanggal awal melewati tanggal akhir.")
    s = b.get("settings") or {}
    f = {} if is_demo(b) else conn(b)
    f.update(d1=d1, d2=d2, npwp=rules.digits(s.get("npwp")), kode_a=str(s.get("kode_a") or "000000"),
             kode_b=str(s.get("kode_b") or "000000"), kode_trx=str(s.get("kode_trx") or "04"),
             ket_tambahan=str(s.get("ket") or ""), cap_fasilitas=str(s.get("cap") or ""), cust_ids=[])
    fak, det, notes = (*demo.fetch(f), []) if is_demo(b) else fetch_cached(f, bool(b.get("fresh")))
    return (*rules.apply(fak, det, s, b.get("invoice_edits"), b.get("item_edits"), b.get("customer_edits")), notes)


def public_row(r):
    out = {k: v for k, v in r.items() if not k.startswith("_")}
    if "_diskon_asli" in r: out["diskon_asli"] = r["_diskon_asli"]
    return out


@app.post("/api/preview")
def preview():
    start = time.monotonic()
    fak, det, notes = load(body())
    return jsonify(faktur=[public_row(r) for r in fak], detail=[public_row(r) for r in det], notes=notes,
                   seconds=round(time.monotonic() - start, 1))


def selected(b):
    """Hanya faktur yang dipilih; export ditolak bila masih ada yang belum lengkap."""
    ids = {str(x) for x in b.get("ids") or []}
    if not ids: raise ApiError("Pilih minimal satu faktur.")
    fak, det, _ = load(b)
    fak = [r for r in fak if r["id"] in ids]
    if len({r["id"] for r in fak}) != len(ids):
        raise ApiError("Sebagian faktur terpilih tidak ditemukan lagi. Tampilkan ulang datanya.", 409)
    bad = [f"{r['Referensi']}: {r['issues'][0]}" for r in fak if r["issues"]]
    if bad: raise ApiError("Belum bisa diexport. " + "; ".join(bad[:5]))
    rows = {r["BARIS"] for r in fak}
    return fak, [d for d in det if d["Baris"] in rows]


def xml_zip(fak, det, npwp, mx):
    """Pecah faktur menjadi beberapa file XML (maksimal `mx` faktur per file), dikemas dalam satu ZIP."""
    import io, zipfile
    parts = [fak[i:i + mx] for i in range(0, len(fak), mx)]
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for n, part in enumerate(parts, 1):
            rows = {r["BARIS"] for r in part}
            z.writestr(f"Faktur_Keluaran_bagian_{n:02d}_dari_{len(parts):02d}.xml",
                       core.build_xml(part, [d for d in det if d["Baris"] in rows], npwp).getvalue())
    out.seek(0)
    return out


@app.post("/api/export-table")
def export_table():
    """Isi tabel yang sama persis dengan sheet Faktur dan DetailFaktur di Excel Coretax (tanpa membuat file)."""
    b = body()
    fak, det = selected(b)
    fak, det = core.renumber([rules.coretax_buyer(r) for r in fak], det)
    rows = lambda rs, cols: [[core.clean(r.get(c)) for c in cols] for r in rs]
    return jsonify(npwp=rules.digits((b.get("settings") or {}).get("npwp")),
                   faktur={"cols": core.FAKTUR_COLS, "rows": rows(fak, core.FAKTUR_COLS)},
                   detail={"cols": core.DETAIL_COLS, "rows": rows(det, core.DETAIL_COLS)})


@app.post("/api/export/<fmt>")
def export(fmt):
    if fmt not in ("xlsx", "xml"): raise ApiError("Format tidak dikenal.", 404)
    b = body()
    fak, det = selected(b)
    fak = [rules.coretax_buyer(r) for r in fak]
    npwp = rules.digits((b.get("settings") or {}).get("npwp"))
    mx = b.get("max")
    if fmt == "xml" and isinstance(mx, int) and 0 < mx < len(fak):
        return send_file(xml_zip(fak, det, npwp, mx), mimetype="application/zip", as_attachment=True,
                         download_name=f"Faktur_Keluaran_{b['d1']}_{b['d2']}.zip")
    buf = core.build_xlsx(fak, det, npwp) if fmt == "xlsx" else core.build_xml(fak, det, npwp)
    mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" if fmt == "xlsx" else "application/xml"
    return send_file(buf, mimetype=mime, as_attachment=True, download_name=f"Faktur_Keluaran_{b['d1']}_{b['d2']}.{fmt}")


@app.post("/api/pembelian")
def pembelian():
    """Faktur pembelian dari Zahir (REST API) untuk pencocokan dengan Pajak Masukan Coretax. Hanya membaca."""
    b = body()
    d1, d2 = str(b.get("d1") or ""), str(b.get("d2") or "")
    for d in (d1, d2):
        try: dt.date.fromisoformat(d)
        except ValueError: raise ApiError("Tanggal tidak valid.")
    if d1 > d2: raise ApiError("Tanggal awal melewati tanggal akhir.")
    if is_demo(b): return jsonify(demo.purchases(d1, d2))
    try: return jsonify(core.fetch_purchases(conn(b), d1, d2))
    except RuntimeError as ex: raise ApiError(f"Faktur pembelian gagal dibaca: {ex}", 502)
    except requests.RequestException as ex: raise ApiError(f"Server Zahir tidak bisa dihubungi: {type(ex).__name__}", 502)


@app.post("/api/retur")
def retur():
    """Retur penjualan dari Zahir (REST API): pengurang pajak keluaran pada masa tanggal retur. Hanya membaca."""
    b = body()
    d1, d2 = str(b.get("d1") or ""), str(b.get("d2") or "")
    for d in (d1, d2):
        try: dt.date.fromisoformat(d)
        except ValueError: raise ApiError("Tanggal tidak valid.")
    if d1 > d2: raise ApiError("Tanggal awal melewati tanggal akhir.")
    if is_demo(b): return jsonify(demo.returns(d1, d2))
    try: return jsonify(core.fetch_sales_returns(conn(b), d1, d2))
    except RuntimeError as ex: raise ApiError(f"Retur penjualan gagal dibaca: {ex}", 502)
    except requests.RequestException as ex: raise ApiError(f"Server Zahir tidak bisa dihubungi: {type(ex).__name__}", 502)


@app.post("/api/retur-pembelian")
def retur_pembelian():
    """Retur pembelian dari Zahir (REST API): pengurang pajak masukan pada masa tanggal retur. Hanya membaca."""
    b = body()
    d1, d2 = str(b.get("d1") or ""), str(b.get("d2") or "")
    for d in (d1, d2):
        try: dt.date.fromisoformat(d)
        except ValueError: raise ApiError("Tanggal tidak valid.")
    if d1 > d2: raise ApiError("Tanggal awal melewati tanggal akhir.")
    if is_demo(b): return jsonify(demo.purchase_returns(d1, d2))
    try: return jsonify(core.fetch_purchase_returns(conn(b), d1, d2))
    except RuntimeError as ex: raise ApiError(f"Retur pembelian gagal dibaca: {ex}", 502)
    except requests.RequestException as ex: raise ApiError(f"Server Zahir tidak bisa dihubungi: {type(ex).__name__}", 502)


@app.post("/api/masukan")
def read_masukan():
    """Baca daftar Faktur Pajak Masukan hasil ekspor Coretax untuk laporan Pajak Masukan. File tidak disimpan."""
    if not request.headers.get("Authorization", "")[7:].strip(): raise ApiError("Sesi berakhir. Silakan login ulang.", 401)
    b = body()
    try: data = base64.b64decode(str(b.get("data") or ""), validate=True)
    except ValueError: raise ApiError("File tidak bisa dibaca.")
    if not data: raise ApiError("File kosong.")
    try: return jsonify(masukan.parse(str(b.get("name") or ""), data))
    except ValueError as ex: raise ApiError(str(ex))


@app.post("/api/nsfp")
def read_nsfp():
    """Ambil nomor seri faktur pajak dari file ekspor Coretax. File tidak disimpan."""
    if not request.headers.get("Authorization", "")[7:].strip(): raise ApiError("Sesi berakhir. Silakan login ulang.", 401)
    b = body()
    try: data = base64.b64decode(str(b.get("data") or ""), validate=True)
    except ValueError: raise ApiError("File tidak bisa dibaca.")
    if not data: raise ApiError("File kosong.")
    col = lambda k: b[k] if isinstance(b.get(k), int) else None
    try: return jsonify(nsfp.parse(str(b.get("name") or ""), data, col("ref_col"), col("num_col")))
    except ValueError as ex: raise ApiError(str(ex))


@app.post("/api/nsfp/preview")
def nsfp_preview():
    """Periksa nomor faktur pajak yang akan dikirim ke Zahir. Tidak menulis apa pun."""
    if not request.headers.get("Authorization", "")[7:].strip(): raise ApiError("Sesi berakhir. Silakan login ulang.", 401)
    try: rows = core.check_nsfp(body().get("items"))
    except ValueError as ex: raise ApiError(str(ex))
    return jsonify(enabled=core.nsfp_enabled(), rows=rows)


@app.post("/api/nsfp/push")
def nsfp_push():
    """Kirim nomor faktur pajak ke Zahir, satu per satu. Satu yang gagal tidak menghentikan yang lain."""
    b = body()
    if not core.nsfp_enabled(): raise ApiError("Pengiriman nomor ke Zahir belum diaktifkan di server ini.", 409)
    try: rows = core.check_nsfp(b.get("items"))
    except ValueError as ex: raise ApiError(str(ex))
    if len(rows) > core.NSFP_MAX: raise ApiError(f"Maksimal {core.NSFP_MAX} faktur per kirim.")
    demo_on = is_demo(b)
    f = {} if demo_on else conn(b)
    out = []
    for r in rows:
        if r["status"] != "siap": out.append(r); continue
        if demo_on: out.append({**r, "status": "simulasi"}); continue
        try: core.push_nsfp(f, r["id"], r["nsfp"]); out.append({**r, "status": "terkirim"})
        except Exception as ex: out.append({**r, "status": "gagal", "pesan": str(ex)[:200]})
        time.sleep(0.2)
    return jsonify(rows=out)


@app.post("/api/buyers/xlsx")
def buyers_xlsx():
    """Susun daftar pelanggan menjadi file Excel. Isinya berasal dari browser; tidak membaca Zahir."""
    if not request.headers.get("Authorization", "")[7:].strip(): raise ApiError("Sesi berakhir. Silakan login ulang.", 401)
    rows = body().get("rows")
    if not isinstance(rows, list) or not rows: raise ApiError("Tidak ada pelanggan untuk diunduh.")
    rows = [r for r in rows if isinstance(r, dict)]
    return send_file(buyers.build(rows), mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                     as_attachment=True, download_name="Daftar_pembeli.xlsx")


@app.post("/api/buyers/read")
def buyers_read():
    """Baca daftar pelanggan yang sudah diisi. File tidak disimpan."""
    if not request.headers.get("Authorization", "")[7:].strip(): raise ApiError("Sesi berakhir. Silakan login ulang.", 401)
    try: data = base64.b64decode(str(body().get("data") or ""), validate=True)
    except ValueError: raise ApiError("File tidak bisa dibaca.")
    if not data: raise ApiError("File kosong.")
    try: rows, warn = buyers.read(data)
    except ValueError as ex: raise ApiError(str(ex))
    return jsonify(rows=rows, warnings=warn[:20])


@app.post("/api/simulate")
def simulate_import():
    """Periksa file XML seperti tahap impor Coretax. Tidak ada yang dikirim ke DJP dan file tidak disimpan."""
    if not request.headers.get("Authorization", "")[7:].strip(): raise ApiError("Sesi berakhir. Silakan login ulang.", 401)
    b = body()
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=7))).date()      # tanggal WIB
    return jsonify(simulate.check(str(b.get("xml") or ""), rules.digits(b.get("npwp")), today))


@app.after_request
def no_store(resp):
    if not request.path.startswith("/api/"): return resp
    resp.headers["Cache-Control"] = "no-store"
    # Vercel membatasi respons 4,5 MB: data faktur yang banyak dikompres
    if "gzip" in request.headers.get("Accept-Encoding", "") and "Content-Encoding" not in resp.headers:
        resp.direct_passthrough = False
        raw = resp.get_data()
        if len(raw) > 100_000:
            resp.set_data(gzip.compress(raw, 5))
            resp.headers["Content-Encoding"] = "gzip"
            resp.headers["Vary"] = "Accept-Encoding"
    return resp


if __name__ == "__main__":
    app.run(port=5000)
