"""bulmarkettable.nl – малък сървър (само стандартната библиотека на Python).

- сервира сайта, сглобен от build.py (при старт, след всеки запис от админа и на всеки 3 часа);
- /admin – „Настройки“: вход с парола. Паролите са в EasyPanel → Environment:
    ADMIN_PASSWORD  – на собственика (поне 8 знака);
    EDITOR_PASSWORD – по желание: втора парола за човек, на когото собственикът реши да я даде
                      (смени я или я изтрий, и този човек губи достъп; собствената ти парола остава).
  Без ADMIN_PASSWORD настройките са изключени.
- /api/sets – публично: кои продукти има всеки сет. bulmarket24 взима състава оттук и смята цената сам.

Данни: DATA_DIR (/data – том в EasyPanel): sets.json + history/ (копие преди всеки запис).
"""
import html as htmlmod, hashlib, hmac, json, os, re, shutil, subprocess, sys, tempfile, threading, time
import urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).parent
DATA = Path(os.environ.get("DATA_DIR", "/data"))
SETS_FILE = DATA / "sets.json"
HIST = DATA / "history"
PORT = int(os.environ.get("PORT", "80"))
SHOP = "https://bulmarket24.nl"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0 bulmarkettable"
LANGS = ("bg", "en", "nl")

PASSWORDS = {role: pw for role, pw in (("admin", os.environ.get("ADMIN_PASSWORD", "")),
                                         ("editor", os.environ.get("EDITOR_PASSWORD", ""))) if len(pw) >= 8}
SECRET = hashlib.sha256(("bmt|" + "|".join(sorted(PASSWORDS.values()))).encode()).digest()
SESSION_DAYS = 30
COOKIE = "bmt_s"

state = {"dist": None, "error": None}
build_lock = threading.Lock()
fails = {}  # ip → [часове на грешни опити]


def log(*a):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), *a, flush=True)


def load_json(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def save_json(p, obj):
    tmp = Path(str(p) + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, p)


# ---------- данни ----------
def ensure_data():
    DATA.mkdir(parents=True, exist_ok=True)
    HIST.mkdir(exist_ok=True)
    repo = load_json(ROOT / "data/sets.json")
    if not SETS_FILE.exists():
        save_json(SETS_FILE, repo)
        log("sets.json: първо копие от git")
        return
    # нови сетове от git (по id), които ги няма в данните от админа, или са били само „скоро“ – добавят се
    cur = load_json(SETS_FILE)
    by_id = {s["id"]: i for i, s in enumerate(cur)}
    changed = False
    for s in repo:
        i = by_id.get(s["id"])
        if i is None:
            cur.append(s); changed = True
        elif cur[i].get("placeholder") and not s.get("placeholder"):
            cur[i] = s; changed = True
    if changed:
        save_json(SETS_FILE, cur)
        log("sets.json: добавени нови сетове от git")


def build():
    with build_lock:
        out = Path(tempfile.gettempdir()) / f"bmt-site-{int(time.time() * 1000)}"
        env = dict(os.environ, SETS_FILE=str(SETS_FILE), DIST=str(out), PYTHONIOENCODING="utf-8")
        r = subprocess.run([sys.executable, str(ROOT / "build.py")], env=env, capture_output=True, text=True,
                           encoding="utf-8", timeout=180)
        if r.returncode != 0:
            state["error"] = (r.stderr or r.stdout)[-1500:]
            log("build FAILED", state["error"])
            raise RuntimeError("Сайтът не се сглоби: " + state["error"][-300:])
        old, state["dist"], state["error"] = state["dist"], out, None
        if old and old.exists():
            shutil.rmtree(old, ignore_errors=True)
        log("built", out)


def rebuild_loop():
    while True:
        time.sleep(3 * 3600)
        try:
            build()
        except Exception as ex:
            log("periodic build error", ex)


# ---------- проверка на записа от админа ----------
class Bad(Exception):
    pass


def s_(v, n, name):
    if not isinstance(v, str):
        raise Bad(f"{name}: трябва да е текст")
    v = v.replace("\r\n", "\n").strip()
    if len(v) > n:
        raise Bad(f"{name}: твърде дълъг текст")
    return v


def i18n_(v, n, name):
    if not isinstance(v, dict):
        raise Bad(f"{name}: липсва")
    return {l: s_(v.get(l, ""), n, f"{name} ({l})") for l in LANGS}


def int_(v, lo, hi, name):
    try:
        v = int(v)
    except Exception:
        raise Bad(f"{name}: трябва да е число")
    if not lo <= v <= hi:
        raise Bad(f"{name}: между {lo} и {hi}")
    return v


def clean_item(it, need_pid, name):
    if not isinstance(it, dict):
        raise Bad(name + ": грешен ред")
    out = {l: s_(it.get(l, ""), 300, f"{name} ({l})") for l in LANGS}
    if not out["bg"]:
        raise Bad(name + ": празен ред (BG)")
    if it.get("pid") not in (None, ""):
        out["pid"] = int_(it["pid"], 1, 10**9, name + " – продукт")
        out["qty"] = s_(it.get("qty", ""), 40, name + " – количество")
        try:
            out["price"] = round(float(it.get("price") or 0), 2)
        except Exception:
            out["price"] = 0.0
    elif need_pid:
        raise Bad(name + ": няма избран продукт от магазина")
    return out


def clean_sets(new):
    """Взима от админа само полетата, които може да се редактират; останалото е от текущия файл."""
    if not isinstance(new, list):
        raise Bad("грешни данни")
    cur = load_json(SETS_FILE)
    by_id = {s.get("id"): s for s in new if isinstance(s, dict)}
    out = []
    for s in cur:
        n = by_id.get(s["id"])
        if not n or s.get("placeholder"):
            out.append(s); continue
        t = dict(s)
        t["title"] = i18n_(n.get("title"), 200, "Заглавие")
        if not t["title"]["bg"]:
            raise Bad("Заглавието (BG) не може да е празно")
        t["intro"] = i18n_(n.get("intro"), 1500, "Описание")
        t["meals"] = int_(n.get("meals"), 0, 99, "Хранения")
        t["portions"] = int_(n.get("portions"), 0, 99, "Порции")
        t["minutes"] = int_(n.get("minutes"), 0, 999, "Минути")
        inc, need = n.get("includes"), n.get("needs")
        if not isinstance(inc, list) or not isinstance(need, list) or len(inc) > 60 or len(need) > 60:
            raise Bad("грешни списъци")
        t["includes"] = [clean_item(x, True, f"„Какво получаваш“ ред {i + 1}") for i, x in enumerate(inc)]
        t["needs"] = [clean_item(x, False, f"„Какво ще ти трябва“ ред {i + 1}") for i, x in enumerate(need)]
        if not t["includes"]:
            raise Bad("„Какво получаваш“ не може да е празно")
        st = n.get("steps")
        if not isinstance(st, dict):
            raise Bad("грешни стъпки")
        t["steps"] = {}
        for l in LANGS:
            lst = st.get(l, [])
            if not isinstance(lst, list) or len(lst) > 60:
                raise Bad("грешни стъпки")
            t["steps"][l] = [s_(x, 1500, f"Стъпка {i + 1} ({l})") for i, x in enumerate(lst)]
        t["price"] = round(sum(x.get("price", 0) for x in t["includes"]), 2)  # само резервна цена
        out.append(t)
    return out


# ---------- магазинът (публичното Store API на WooCommerce) ----------
def shop_get(path, params):
    url = SHOP + path + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=15).read().decode("utf-8"))


def shop_products(**params):
    out = []
    for p in shop_get("/wp-json/wc/store/v1/products", {"per_page": 40, **params}):
        pr = p.get("prices") or {}
        mu = int(pr.get("currency_minor_unit") or 2)
        try:
            price = int(pr.get("price") or 0) / 10 ** mu
        except Exception:
            price = 0
        img = (p.get("images") or [{}])[0]
        out.append({"id": p["id"], "name": htmlmod.unescape(p.get("name", "")), "price": round(price, 2),
                    "in_stock": bool(p.get("is_in_stock")), "img": img.get("thumbnail") or img.get("src") or ""})
    return out


# ---------- вход ----------
def sign(role, exp):
    return hmac.new(SECRET, f"{role}.{exp}".encode(), hashlib.sha256).hexdigest()


def session_role(h):
    c = h.headers.get("Cookie", "")
    m = re.search(COOKIE + r"=([a-z]+)\.(\d+)\.([0-9a-f]{64})", c)
    if not m or not PASSWORDS:
        return None
    role, exp, sig = m.group(1), int(m.group(2)), m.group(3)
    if exp < time.time() or role not in PASSWORDS or not hmac.compare_digest(sig, sign(role, exp)):
        return None
    return role


def client_ip(h):
    return (h.headers.get("X-Forwarded-For", "").split(",")[0].strip() or h.headers.get("X-Real-Ip")
            or h.client_address[0])


CT = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
      ".png": "image/png", ".webp": "image/webp", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml",
      ".ico": "image/x-icon", ".woff2": "font/woff2"}


class H(BaseHTTPRequestHandler):
    server_version = "bmt"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    # --- отговори ---
    def send(self, code, body=b"", ctype="text/plain; charset=utf-8", headers=None):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, code, obj, headers=None):
        h = {"Cache-Control": "no-store"}
        h.update(headers or {})
        self.send(code, json.dumps(obj, ensure_ascii=False), "application/json; charset=utf-8", h)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 2_000_000:
            raise Bad("твърде голяма заявка")
        try:
            return json.loads(self.rfile.read(n).decode("utf-8") or "{}")
        except Exception:
            raise Bad("грешни данни")

    # --- маршрути ---
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        host = (self.headers.get("Host") or "").lower()
        if host.startswith("www."):
            return self.send(301, "", headers={"Location": "https://" + host[4:] + self.path})
        path = urllib.parse.urlsplit(self.path).path
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        if path == "/api/sets":
            return self.api_sets()
        if path in ("/admin", "/admin/"):
            return self.file(ROOT / "admin/index.html", "no-cache")
        if path.startswith("/admin/"):
            return self.file(ROOT / "admin" / path[len("/admin/"):], "no-cache", base=ROOT / "admin")
        if path.startswith("/api/admin/"):
            role = session_role(self)
            if path == "/api/admin/me":
                return self.json(200, {"role": role, "enabled": bool(PASSWORDS)})
            if not role:
                return self.json(401, {"error": "Влез отново"})
            try:
                if path == "/api/admin/data":
                    i18n = load_json(ROOT / "data/i18n.json")
                    return self.json(200, {"sets": load_json(SETS_FILE), "labels": {l: i18n[l] for l in LANGS}, "role": role})
                if path == "/api/admin/search":
                    term = (q.get("q") or [""])[0].strip()[:80]
                    words = [w for w in re.split(r"[\s,–-]+", term.lower()) if len(w) >= 2]
                    if not words:
                        return self.json(200, [])
                    # търсачката на магазина не намира няколко думи заедно – търсим по най-дългата и филтрираме
                    found = shop_products(search=max(words, key=len), per_page=80)
                    both = [p for p in found if all(w in p["name"].lower() for w in words)]
                    return self.json(200, both or found)
                if path == "/api/admin/products":
                    ids = [i for i in (q.get("ids") or [""])[0].split(",") if i.isdigit()][:100]
                    return self.json(200, shop_products(include=",".join(ids), per_page=100) if ids else [])
                if path == "/api/admin/history":
                    files = sorted((p.name for p in HIST.glob("*.json")), reverse=True)[:30]
                    return self.json(200, files)
            except Exception as ex:
                log("admin GET error", ex)
                return self.json(502, {"error": "Магазинът не отговори. Опитай пак."})
            return self.json(404, {"error": "няма такова"})
        return self.static(path)

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if self.headers.get("X-BMT") != "1":
            return self.json(403, {"error": "забранено"})
        try:
            if path == "/api/admin/login":
                return self.login()
            if path == "/api/admin/logout":
                return self.json(200, {"ok": True}, {"Set-Cookie": f"{COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict"})
            role = session_role(self)
            if not role:
                return self.json(401, {"error": "Влез отново"})
            if path == "/api/admin/save":
                new = clean_sets(self.body().get("sets"))
                stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
                shutil.copy(SETS_FILE, HIST / f"{stamp}_{role}.json")
                save_json(SETS_FILE, new)
                try:
                    build()
                except Exception as ex:
                    shutil.copy(HIST / f"{stamp}_{role}.json", SETS_FILE)  # връщаме старото
                    return self.json(500, {"error": str(ex)})
                log("saved by", role)
                return self.json(200, {"ok": True, "sets": new})
            if path == "/api/admin/restore":
                name = str(self.body().get("file", ""))
                if not re.fullmatch(r"[\w\-]+\.json", name) or not (HIST / name).exists():
                    raise Bad("няма такава версия")
                stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
                shutil.copy(SETS_FILE, HIST / f"{stamp}_{role}_before-restore.json")
                shutil.copy(HIST / name, SETS_FILE)
                build()
                return self.json(200, {"ok": True, "sets": load_json(SETS_FILE)})
        except Bad as ex:
            return self.json(400, {"error": str(ex)})
        except Exception as ex:
            log("admin POST error", repr(ex))
            return self.json(500, {"error": "Грешка: " + str(ex)[:200]})
        return self.json(404, {"error": "няма такова"})

    def login(self):
        if not PASSWORDS:
            return self.json(403, {"error": "Настройките не са включени (няма ADMIN_PASSWORD в EasyPanel)."})
        ip, now = client_ip(self), time.time()
        recent = [t for t in fails.get(ip, []) if now - t < 900]
        if len(recent) >= 8:
            return self.json(429, {"error": "Твърде много опити. Опитай след 15 минути."})
        pw = str(self.body().get("password", ""))
        role = next((r for r, p in PASSWORDS.items() if hmac.compare_digest(pw.encode(), p.encode())), None)
        if not role:
            fails[ip] = recent + [now]
            time.sleep(1)
            return self.json(401, {"error": "Грешна парола"})
        fails.pop(ip, None)
        exp = int(now) + SESSION_DAYS * 86400
        cookie = f"{COOKIE}={role}.{exp}.{sign(role, exp)}; Path=/; Max-Age={SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict"
        log("login", role, ip)
        return self.json(200, {"ok": True, "role": role}, {"Set-Cookie": cookie})

    def api_sets(self):
        out = []
        for s in load_json(SETS_FILE):
            if s.get("placeholder") or not s.get("product_id"):
                continue
            out.append({"id": s["id"], "product_id": s["product_id"], "items": [i["pid"] for i in s.get("includes", []) if i.get("pid")]})
        self.json(200, out, {"Cache-Control": "public, max-age=30", "Access-Control-Allow-Origin": "*"})

    def file(self, f, cache, base=None):
        f = Path(f).resolve()
        if base and not str(f).startswith(str(Path(base).resolve())):
            return self.send(404, "Няма такава страница")
        if not f.is_file():
            return self.send(404, "Няма такава страница")
        self.send(200, f.read_bytes(), CT.get(f.suffix.lower(), "application/octet-stream"), {"Cache-Control": cache})

    def static(self, path):
        d = state["dist"]
        if not d:
            return self.send(503, "Сайтът се подготвя – презареди след няколко секунди.", headers={"Retry-After": "5"})
        rel = urllib.parse.unquote(path).lstrip("/")
        f = (d / rel).resolve()
        if not str(f).startswith(str(d.resolve())):
            return self.send(404, "Няма такава страница")
        if f.is_dir():
            if not path.endswith("/"):
                return self.send(301, "", headers={"Location": path + "/"})
            f = f / "index.html"
        if not f.is_file():
            return self.send(404, "Няма такава страница")
        cache = "public, max-age=2592000" if rel.startswith("assets/") else "no-cache"
        self.send(200, f.read_bytes(), CT.get(f.suffix.lower(), "application/octet-stream"), {"Cache-Control": cache})


def main():
    ensure_data()
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), H)
    log(f"listening on {PORT}; settings {'ON (' + ', '.join(PASSWORDS) + ')' if PASSWORDS else 'OFF (no ADMIN_PASSWORD)'}")

    def first_build():
        for i in range(5):
            try:
                build(); return
            except Exception as ex:
                log("first build error", ex); time.sleep(10)
    threading.Thread(target=first_build, daemon=True).start()
    threading.Thread(target=rebuild_loop, daemon=True).start()
    srv.serve_forever()


if __name__ == "__main__":
    main()
