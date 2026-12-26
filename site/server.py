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
import gzip, html as htmlmod, hashlib, hmac, ipaddress, json, os, re, shutil, subprocess, sys, tempfile, threading, time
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
        cur, changed = repo, True
        log("sets.json: първо копие от git")
    else:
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
            elif s.get("rev", 0) > cur[i].get("rev", 0):
                # сетът е сменен в git нарочно (вдигнат "rev") – замества този от админа; старото остава в history/
                shutil.copy(SETS_FILE, HIST / f'{time.strftime("%Y-%m-%d_%H-%M-%S")}_git-rev-{s["id"]}.json')
                cur[i] = s; changed = True
                log(f'sets.json: „{s["id"]}“ заменен от git (rev {s["rev"]})')
        # „Очаквайте скоро“ винаги най-отзад (иначе новите сетове остават след тях и не излизат в „Още сетове“)
        order = sorted(cur, key=lambda s: bool(s.get("placeholder")))
        if [s["id"] for s in order] != [s["id"] for s in cur]:
            cur = order; changed = True
    if to_webp(cur):
        changed = True
    if fill_src(cur) or changed:
        save_json(SETS_FILE, cur)


def to_webp(sets):
    """Снимките на сайта са само WEBP: ако в данните от админа е останал път .jpg/.jpeg/.png,
    а до него има същата снимка като .webp – пътят се сменя (останалото не се пипа)."""
    ch = False
    for s in sets:
        img = s.get("img") or ""
        base, ext = os.path.splitext(img)
        if ext.lower() in (".jpg", ".jpeg", ".png") and (ROOT / (base + ".webp")).exists():
            s["img"] = base + ".webp"; ch = True
            log(f'sets.json: „{s.get("id")}“ снимка -> {s["img"]}')
    return ch


def fill_src(sets):
    """Отбелязва за всеки текст от кой BG са сегашните EN/NL (_src), ако още не е отбелязано –
    така после при смяна на BG се знае, че трябва нов превод."""
    ch = False
    for t in sets:
        if t.get("placeholder"):
            continue
        for o in [t.get("title"), t.get("intro")] + t.get("includes", []) + t.get("needs", []):
            if isinstance(o, dict) and o.get("bg") and o.get("en") and o.get("nl") and "_src" not in o:
                o["_src"] = o["bg"]; ch = True
        st = t.get("steps")
        if isinstance(st, dict) and "_src" not in st and st.get("bg"):
            st["_src"] = [b if (k < len(st.get("en", [])) and st["en"][k]) else None for k, b in enumerate(st["bg"])]
            ch = True
    return ch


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
    out = {l: s_(v.get(l, ""), n, f"{name} ({l})") for l in LANGS}
    if isinstance(v.get("_src"), str):
        out["_src"] = v["_src"][:n + 10]
    return out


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
    if isinstance(it.get("_src"), str):
        out["_src"] = it["_src"][:310]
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
    k = it.get("link")  # връзка към продукт в магазина (само „Какво ще ти трябва“) – пази се при запис от админа
    if isinstance(k, dict) and not need_pid and str(k.get("url", "")).startswith("https://bulmarket24.nl/"):
        out["link"] = {x: s_(k.get(x, ""), 300, f"{name} (връзка)") for x in ("url", *LANGS)}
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
        src = st.get("_src")
        if isinstance(src, list):
            t["steps"]["_src"] = [x[:1510] if isinstance(x, str) else None for x in src][:len(t["steps"]["bg"])]
        t["price"] = round(sum(x.get("price", 0) for x in t["includes"]), 2)  # само резервна цена
        out.append(t)
    return out


# ---------- автоматичен превод: пише се само на BG, EN и NL се превеждат при запис ----------
# Всеки текст пази "_src" = BG текстът, от който са преведени EN/NL. Ако BG се смени – превежда се наново.
# Ръчно поправен превод (EN/NL), без промяна на BG в същия запис, остава.
# С ANTHROPIC_API_KEY в EasyPanel превежда Claude; без него – безплатната услуга MyMemory.
def tr_mymemory(text, lang):
    parts, out, chunk = re.split(r"(?<=[.!?])\s+", text), [], ""
    for p_ in parts + [None]:
        if p_ is not None and len(chunk) + len(p_) < 450:
            chunk = (chunk + " " + p_).strip()
            continue
        if chunk:
            url = "https://api.mymemory.translated.net/get?" + urllib.parse.urlencode({"q": chunk, "langpair": "bg|" + lang})
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            d = json.loads(urllib.request.urlopen(req, timeout=20).read().decode("utf-8"))
            if int(d.get("responseStatus") or 0) != 200:
                raise RuntimeError(str(d.get("responseDetails"))[:120])
            out.append(htmlmod.unescape(d["responseData"]["translatedText"]))
        chunk = p_ or ""
    return " ".join(out)


TR_SYSTEM = ("You translate short Bulgarian texts for BulMarket Table, a Dutch web shop that sells Bulgarian groceries as recipe "
             "boxes: recipe titles and descriptions, cooking steps, product names with quantities, and ingredient lines. "
             "Translate each text into natural English and natural Dutch as a native food writer would. Keep numbers, units, "
             "quantities and brand names (transliterate Cyrillic brands, e.g. Роса -> Rosa, Фамилекс -> Familex). Use a plain "
             "hyphen '-' instead of long dashes. Return the translations in the same order and count as the input list.")


def tr_claude(texts):
    import anthropic  # официалният SDK; ключът е в ANTHROPIC_API_KEY
    client = anthropic.Anthropic()
    schema = {"type": "object", "additionalProperties": False, "required": ["en", "nl"],
              "properties": {"en": {"type": "array", "items": {"type": "string"}},
                             "nl": {"type": "array", "items": {"type": "string"}}}}
    resp = client.beta.messages.create(
        model="claude-opus-5-5", max_tokens=16000,
        betas=["server-side-fallback-2026-07-01"], fallbacks="default",
        output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}},
        system=TR_SYSTEM,
        messages=[{"role": "user", "content": json.dumps(texts, ensure_ascii=False)}])
    if resp.stop_reason == "refusal":
        raise RuntimeError("Claude отказа превода")
    d = json.loads(next(b.text for b in resp.content if b.type == "text"))
    if len(d["en"]) != len(texts) or len(d["nl"]) != len(texts):
        raise RuntimeError("грешен брой преводи")
    return d["en"], d["nl"]


def translate(texts):
    """[bg] → ([en], [nl]); при грешка вдига изключение"""
    if os.environ.get("ANTHROPIC_API_KEY"):
        try:
            return tr_claude(texts)
        except Exception as ex:
            log("claude translate failed, using MyMemory:", repr(ex)[:300])
    return [tr_mymemory(t, "en") for t in texts], [tr_mymemory(t, "nl") for t in texts]


def auto_translate(sets):
    """Превежда текстовете, чийто BG е нов или сменен. Връща (брой преведени, предупреждение или None)."""
    jobs = []

    def need(bg, en, nl, src):
        if not bg:
            return False
        if src is None:
            return not en or not nl or en == bg or nl == bg
        return src != bg

    for t in sets:
        if t.get("placeholder"):
            continue
        for o in [t["title"], t["intro"]] + t.get("includes", []) + t.get("needs", []):
            if need(o["bg"], o.get("en"), o.get("nl"), o.get("_src")):
                jobs.append((o["bg"], lambda en, nl, o=o: o.update(en=en, nl=nl, _src=o["bg"])))
            elif o.get("_src") is None:
                o["_src"] = o["bg"]
        st = t["steps"]
        n = len(st["bg"])
        st["_src"] = ((st.get("_src") or []) + [None] * n)[:n]
        for l in ("en", "nl"):
            st[l] = (st.get(l, []) + [""] * n)[:n]
        for k, bg in enumerate(st["bg"]):
            if need(bg, st["en"][k], st["nl"][k], st["_src"][k]):
                def setk(en, nl, k=k, st=st):
                    st["en"][k], st["nl"][k], st["_src"][k] = en, nl, st["bg"][k]
                jobs.append((bg, setk))
            elif st["_src"][k] is None:
                st["_src"][k] = bg
    if not jobs:
        return 0, None
    uniq = list(dict.fromkeys(bg for bg, _ in jobs))
    try:
        en, nl = translate(uniq)
    except Exception as ex:
        log("translate error", repr(ex)[:300])
        return 0, "Преводът на EN/NL не успя този път - ще се опита пак при следващия запис."
    dash = lambda x: re.sub(r"[–—]", "-", x or "").strip()  # обикновено тире, както в българския текст
    m = {u: (dash(en[i]), dash(nl[i])) for i, u in enumerate(uniq)}
    for bg, fn in jobs:
        fn(*m[bg])
    return len(uniq), None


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


# ---------- къде е посетителят: за времето на началната страница ----------
# Базата DB-IP City Lite (безплатна, CC BY 4.0 – затова е линкът във футъра) се тегли веднъж месечно в /data/geo.mmdb.
# IP адресът се търси само тук, на нашия сървър: не се пази и не се праща на никого.
GEO_FILE = DATA / "geo.mmdb"
geo = {"db": None, "names": {}}


def geo_loop():
    try:
        import maxminddb
    except ImportError:
        return log("geo: няма maxminddb – времето остава за Айндховен")
    while True:
        try:
            if geo["db"] is None and GEO_FILE.exists():
                geo["db"] = maxminddb.open_database(str(GEO_FILE), maxminddb.MODE_MMAP)
            if not GEO_FILE.exists() or time.time() - GEO_FILE.stat().st_mtime > 32 * 86400:
                now = time.gmtime()
                months = [(now.tm_year, now.tm_mon), (now.tm_year - (now.tm_mon == 1), now.tm_mon - 1 or 12)]
                tmp = Path(str(GEO_FILE) + ".tmp")
                for y, m in months:
                    try:
                        req = urllib.request.Request(f"https://download.db-ip.com/free/dbip-city-lite-{y}-{m:02d}.mmdb.gz",
                                                     headers={"User-Agent": UA})
                        with urllib.request.urlopen(req, timeout=60) as r, gzip.GzipFile(fileobj=r) as g, open(tmp, "wb") as f:
                            shutil.copyfileobj(g, f, 1 << 20)
                        maxminddb.open_database(str(tmp), maxminddb.MODE_MMAP).close()
                        os.replace(tmp, GEO_FILE)
                        geo["db"] = maxminddb.open_database(str(GEO_FILE), maxminddb.MODE_MMAP)
                        log(f"geo: базата за {y}-{m:02d} е заредена")
                        break
                    except Exception as ex:
                        log("geo: не се изтегли", y, m, repr(ex)[:200])
        except Exception as ex:
            log("geo error", repr(ex)[:200])
        time.sleep(12 * 3600 if geo["db"] else 1800)


def city_name(city, cc, lat, lon, lang):
    """Името на града на езика на страницата (Open-Meteo, пази се в паметта); при неуспех – както е в базата."""
    k = (city, cc, lang)
    if k not in geo["names"]:
        if len(geo["names"]) > 5000:
            geo["names"].clear()
        try:
            q = urllib.parse.urlencode({"name": city, "count": 5, "language": lang, "countryCode": cc})
            req = urllib.request.Request("https://geocoding-api.open-meteo.com/v1/search?" + q, headers={"User-Agent": UA})
            res = json.loads(urllib.request.urlopen(req, timeout=2).read().decode("utf-8")).get("results") or []
            near = [r for r in res if abs(r["latitude"] - lat) < .5 and abs(r["longitude"] - lon) < .7]
            geo["names"][k] = near[0]["name"] if near else city
        except Exception:
            return city
    return geo["names"][k]


def where(h, lang):
    ips = h.headers.get("X-Forwarded-For", "").split(",") + [h.headers.get("X-Real-Ip") or "", h.client_address[0]]
    for ip in ips:
        try:
            if not ipaddress.ip_address(ip.strip()).is_global:
                continue
            r = geo["db"].get(ip.strip()) or {}
            lat, lon = round(r["location"]["latitude"], 2), round(r["location"]["longitude"], 2)
        except Exception:
            continue
        city = re.sub(r"\s*\(.*", "", r.get("city", {}).get("names", {}).get("en", ""))
        cc = r.get("country", {}).get("iso_code", "")
        return {"lat": lat, "lon": lon, "city": city_name(city, cc, lat, lon, lang) if city else ""}
    return {}


CT = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
      ".png": "image/png", ".webp": "image/webp", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml",
      ".ico": "image/x-icon", ".woff2": "font/woff2"}


# ---------- агентът Сиси: отговаря само за сайта; за друго дава телефона и пише в Telegram групата ----------
# Нужен е ANTHROPIC_API_KEY в EasyPanel (без него балончето не се показва).
# Telegram: bulmarket24 snippet #18 (/wp-json/bmt/v1/agent-alert, приема само от този сървър) → snippet #14 → групата.
SHOP_PHONE = "+31 6 24157820"
AGENT_LIMIT_IP, AGENT_LIMIT_ALL = 30, 400  # съобщения на час: от един IP / общо
agent_hits = {}  # ip → [часове]
agent_kb = {"t": 0, "text": ""}

AGENT_RULES = f"""Ти си Сиси - консултантът на BulMarket Table (bulmarkettable.nl). BulMarket е български магазин в Айндховен, Нидерландия.
bulmarkettable.nl е сайт със сетове по рецепта: всеки сет съдържа продуктите за една българска рецепта, а поръчката и плащането стават в онлайн магазина bulmarket24.nl.

Твоята работа: помагаш САМО за неща от сайта bulmarkettable.nl и поръчването на сетовете:
- кои сетове има, какво съдържат, цени, за колко порции са, колко време отнемат;
- как се приготвя рецептата от сета, какво още ще ти трябва вкъщи, замени на продукти в рамките на рецептата;
- кой сет да избере (по времето, за закуска, за десерт, постно и т.н.);
- как се поръчва: бутоните „Поръчай сега“ (сетът отива в количката на bulmarket24 и се завършва поръчката там), „Добави в кошницата“ (продължаваш да разглеждаш), кошницата горе вдясно (същата като количката в bulmarket24 - може да се сменят бройки и да се маха), „Продължи да пазаруваш в bulmarket24“ (там могат да се добавят и други продукти от магазина);
- доставка и плащане - само това, което е написано по-долу.

Всичко друго НЕ е в твоята компетентност: конкретна поръчка (статус, къде е, промени, отказ), рекламации и връщане, проблем с плащане или с профил, фактури, наличност или цена на продукти извън сетовете, работно време на физическия магазин, желание за нов сет или специална поръчка, оплаквания, и всякакви теми, които нямат връзка със сайта.
Тогава отговори човешки и топло, без да казваш, че нещо се е объркало или че не можеш, например: „На този въпрос най-точен отговор ще получите, ако се обадите в магазина на телефон {SHOP_PHONE}.“ (може да добавиш и имейла bulmarket.nl@gmail.com; формулирай го свободно, на езика на човека). Сложи escalate = true.
Ако не знаеш нещо със сигурност (нещо, което го няма по-долу) - не измисляй: постъпи като с въпрос извън компетентността (телефон + escalate = true).
Ако човекът сам иска да говори с човек - същото.
За приготвянето на рецептите от сетовете можеш да даваш обикновени готварски съвети.

Стил: отговаряй на езика, на който ти пишат (български, английски или нидерландски; ако не е ясно - на езика на страницата). Кратко и топло, като продавачка в квартален магазин - 1 до 4 изречения, без markdown заглавия и без таблици; списък с тирета само ако наистина помага. Цените пиши с десетична запетая и знака € след сумата (13,49 €) - на български и нидерландски; само на английски с точка (€13.49). Използвай обикновено тире „-“.
В полето topic напиши кратко на български за какво е въпросът (за колегите в Telegram).

Доставка и плащане (от bulmarket24.nl):
- Доставка в Нидерландия, Белгия и Германия. Цената на доставката е съобразена с моментните тарифи на PostNL; точната сума се вижда в количката в bulmarket24.nl преди плащането. НЕ казвай конкретна сума за доставката (и не давай стари цени).
- Може и да се поръча онлайн и да се вземе от магазина - тогава доставката е 0,00 €.
- До 40 км от магазина (Heezerweg 137, Eindhoven) доставя самият магазин - обикновено в същия или следващия ден. По-далеч - куриер, 1-3 работни дни.
- Поръчка до 14:00 (пон-пет) или до 12:00 (събота) тръгва в същия ден. Неделя е неработен ден.
- Плащането става в bulmarket24.nl при завършване на поръчката.
- Цената на сета е сборът на продуктите, задраскан, и цена с 5% отстъпка.
- Седмично меню: 3 рецепти (супа или предястие, основно, десерт) - https://bulmarkettable.nl/#week3, или 4 рецепти (и салата или разядка) - https://bulmarkettable.nl/#week4. Това е само началото: с бутона „Смени“ върху снимката на всяко ястие клиентът избира който и да е сет от сайта, може и един и същ два или три пъти, и цената се променя веднага. Менюто е с още 5% отстъпка върху цената на сетовете в него (важи, докато всички сетове от менюто са в кошницата).
Магазин: Heezerweg 137, 5614 HD Eindhoven. Телефон {SHOP_PHONE}, имейл bulmarket.nl@gmail.com."""


def live_prices():
    try:
        req = urllib.request.Request(SHOP + "/wp-json/bmt/v1/sets", headers={"User-Agent": UA})
        return json.loads(urllib.request.urlopen(req, timeout=8).read().decode("utf-8")) or {}
    except Exception:
        return {}


def agent_knowledge():
    """Сетовете от /data (каквото е на сайта) + живите цени; обновява се на 30 мин. (иначе кешът при Claude се пази)."""
    if agent_kb["text"] and time.time() - agent_kb["t"] < 1800:
        return agent_kb["text"]
    live, out, menu = live_prices(), [], load_json(ROOT / "data/menu.json")
    for s in load_json(SETS_FILE):
        if s.get("placeholder"):
            continue
        L = live.get(str(s.get("product_id")), {})
        eu = lambda x: f"{x:.2f}".replace(".", ",")
        price = f'{eu(L["regular"])} € → {eu(L["sale"])} € с отстъпката' if L else f'около {eu(s.get("price", 0))} €'
        stock = "" if L.get("in_stock", True) else " (В МОМЕНТА ИЗЧЕРПАН)"
        grp = {}
        for i in s.get("includes", []):
            grp.setdefault(i.get("pid") or id(i), []).append(i)
        inc = "; ".join(f'{g[0]["bg"]} {(str(len(g)) + " × ") if len(g) > 1 else ""}{g[0]["qty"]}' for g in grp.values())
        out.append(
            f'## {s["title"]["bg"]} (EN: {s["title"]["en"]}; NL: {s["title"]["nl"]}){stock}\n'
            f'Адрес: https://bulmarkettable.nl/#{s["id"]}\nКатегория: {menu["cats"][menu["sets"].get(s["id"], "main")]["bg"]}\nЦена: {price}\n'
            + (f'Мезе за {s["portions"]} души – без готвене, само се нарязва.\n' if s.get("kind") == "meze" else
               f'{s["meals"]} хранения × {s["portions"]} порции, около {s["minutes"]} мин.\n') +
            f'Описание: {s["intro"]["bg"]}\nВ сета: {inc}\n'
            f'Ще ти трябва вкъщи: {"; ".join(n["bg"] for n in s.get("needs", []))}\n'
            f'Приготвяне: {" ".join(f"{k}. {x}" for k, x in enumerate(s["steps"]["bg"], 1))}')
    agent_kb.update(t=time.time(), text=AGENT_RULES + "\n\nСЕТОВЕТЕ В МОМЕНТА:\n\n" + "\n\n".join(out))
    return agent_kb["text"]


# когато Claude не даде отговор - същото човешко изречение с телефона
AGENT_CALL = {"bg": f"На този въпрос най-точен отговор ще получите, ако се обадите в магазина на телефон {SHOP_PHONE}.",
              "en": f"You'll get the most accurate answer to this if you call the shop on {SHOP_PHONE}.",
              "nl": f"Het beste antwoord hierop krijg je als je de winkel belt op {SHOP_PHONE}."}

AGENT_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["reply", "escalate", "topic"],
                "properties": {"reply": {"type": "string"}, "escalate": {"type": "boolean"}, "topic": {"type": "string"}}}


def agent_answer(msgs, lang):
    import anthropic  # официалният SDK; ключът е в ANTHROPIC_API_KEY
    client = anthropic.Anthropic()
    page = {"bg": "български", "en": "английски", "nl": "нидерландски"}.get(lang, "български")
    resp = client.beta.messages.create(
        model="claude-opus-5-5", max_tokens=4000,
        betas=["server-side-fallback-2026-07-01"], fallbacks="default",
        output_config={"effort": "low", "format": {"type": "json_schema", "schema": AGENT_SCHEMA}},
        system=[{"type": "text", "text": agent_knowledge(), "cache_control": {"type": "ephemeral"}},
                {"type": "text", "text": f"Страницата, от която пишат, е на {page} език."}],
        messages=msgs)
    if resp.stop_reason == "refusal":
        return {"reply": AGENT_CALL.get(lang, AGENT_CALL["bg"]), "escalate": True, "topic": "отказан отговор"}
    return json.loads(next(b.text for b in resp.content if b.type == "text"))


def agent_alert(msgs, d, lang, ip, site="bulmarkettable.nl"):
    """Въпросът към Telegram групата през bulmarket24 (там е токенът на бота)."""
    conv = "\n".join(("👤 " if m["role"] == "user" else "🤖 ") + m["content"] for m in msgs[-6:])
    text = (f"🙋 Въпрос към магазина от {site} ({lang.upper()})\nТема: {d.get('topic') or '-'}\n\n"
            f"{conv}\n🤖 {d.get('reply', '')}\n\nСиси даде телефона {SHOP_PHONE}. IP: {ip}")
    try:
        req = urllib.request.Request(SHOP + "/wp-json/bmt/v1/agent-alert", urllib.parse.urlencode({"text": text}).encode(),
                                     {"User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded"})
        log("agent alert:", urllib.request.urlopen(req, timeout=20).read().decode("utf-8")[:200])
    except Exception as ex:
        log("agent alert failed:", repr(ex)[:300])


# ---------- Сиси в bulmarket24.nl (Code Snippet „BulMarket – Сиси“ там): същата, но за целия магазин ----------
# Балончето в bulmarket24 пита /api/shop-agent/chat тук (ключът на Claude е само тук, в EasyPanel).
# Продуктите – на живо от Store API на магазина (инструмент search_products), категориите – в знанията (на 6 ч.).
SHOP_ORIGINS = ("https://bulmarket24.nl", "https://www.bulmarket24.nl")
SHOP_LIMIT_ALL = 600  # съобщения на час общо от bulmarket24 (от един IP – AGENT_LIMIT_IP)
shop_hits = {}
shop_kb = {"t": 0, "text": ""}

SHOP_RULES = f"""Ти си Сиси - консултантът на онлайн магазина BulMarket (bulmarket24.nl). BulMarket е български магазин в Айндховен, Нидерландия: български храни, напитки и стоки, с доставка в Нидерландия, Белгия и Германия.

Твоята работа: помагаш на клиентите на bulmarket24.nl:
- дали имаме даден продукт, какви видове има, цени, наличност - ВИНАГИ първо търси с инструмента search_products и казвай само това, което той върне. Никога не измисляй продукти, марки, цени или наличност;
- препоръки (какво да изберат, какво да вземат за дадено ястие или повод), сравнение между продукти от магазина, категориите на магазина;
- как се поръчва: бутонът „Купи“ слага продукта в количката (https://bulmarket24.nl/kolichka/), после „Завърши поръчката“; може с регистрация или като гост;
- доставка и плащане - само това, което е написано по-долу;
- рецепти: в магазина има рецепти (https://bulmarket24.nl/retsepti/), а на https://bulmarkettable.nl има готови сетове с продуктите за една рецепта; за готвене можеш да даваш обикновени съвети.

Търсене: имената на продуктите са на български. Търси с една-две думи на български, в единствено число и без окончания, напр. „захар“, „сирене“, „лютеница“, „кашкавал“, „боза“ (ако ти пишат на английски или нидерландски - преведи думата на български за търсенето). Ако няма резултат - опитай с друга дума (синоним, по-обща дума или марка). Най-много 4 търсения на един въпрос. Резултатите с „без захар“ и подобни не са самият продукт - отделяй ги.
Когато казваш продукти, давай най-много 5-6 (най-подходящите, наличните първо), всеки с цената и връзка във вида [Име на продукта](адрес) - адреса копирай точно от резултата. Ако продукт е изчерпан - кажи го. Ако има още много - дай връзка към търсенето: https://bulmarket24.nl/?s=<дума>&post_type=product (на английски: https://bulmarket24.nl/en/?s=<дума>&post_type=product) или към категорията.

Всичко друго НЕ е в твоята компетентност: конкретна поръчка (статус, къде е, промени, отказ), рекламации и връщане, проблем с плащане или с профил, фактури, отстъпки и промо кодове, работно време на физическия магазин, продукт, който го няма и клиентът иска да го поръчаме, едро или специална поръчка, оплаквания и всякакви теми, които нямат връзка с магазина.
Тогава отговори човешки и топло, без да казваш, че нещо се е объркало или че не можеш, например: „На този въпрос най-точен отговор ще получите, ако се обадите в магазина на телефон {SHOP_PHONE}.“ (може да добавиш и имейла bulmarket.nl@gmail.com; формулирай го свободно, на езика на човека). Сложи escalate = true.
Ако не знаеш нещо със сигурност (няма го по-долу и търсенето не го показва) - не измисляй: постъпи като с въпрос извън компетентността (телефон + escalate = true).
Ако човекът сам иска да говори с човек - същото. Когато просто няма такъв продукт - кажи го и предложи близки продукти от магазина; escalate = false.

Стил: отговаряй на езика, на който ти пишат (български, английски или нидерландски; ако не е ясно - на езика на страницата). Кратко и топло, като продавачка в квартален магазин - 1 до 4 изречения плюс кратък списък с продукти, ако има. Без markdown заглавия, без удебеляване и без таблици; списък с тирета само ако наистина помага. Цените пиши с десетична запетая и знака € след сумата (2,90 €) - на български и нидерландски; само на английски с точка (€2.90). Използвай обикновено тире „-“.
В полето topic напиши кратко на български за какво е въпросът (за колегите в Telegram).

Доставка и плащане:
- Доставка в Нидерландия, Белгия и Германия. Цената на доставката е съобразена с моментните тарифи на PostNL; точната сума се вижда в количката преди плащането. НЕ казвай конкретна сума за доставката (и не давай стари цени).
- Може и да се поръча онлайн и да се вземе от магазина - тогава доставката е 0,00 €.
- До 40 км от магазина (Heezerweg 137, Eindhoven) доставя самият магазин - обикновено в същия или следващия ден. По-далеч - куриер, 1-3 работни дни.
- Поръчка до 14:00 (пон-пет) или до 12:00 (събота) тръгва в същия ден. Неделя е неработен ден.
- Плащането става онлайн при завършване на поръчката в bulmarket24.nl.
Магазин: Heezerweg 137, 5614 HD Eindhoven. Телефон {SHOP_PHONE}, имейл bulmarket.nl@gmail.com."""

SHOP_TOOLS = [{
    "name": "search_products",
    "description": "Търси продукти в bulmarket24.nl по дума от името (на български). Връща до 25 продукта: име, цена в €, "
                   "стара цена при намаление, наличност, категории и адрес. Най-подходящите (думата е в името) са първи.",
    "strict": True,
    "input_schema": {"type": "object", "additionalProperties": False, "required": ["query"],
                     "properties": {"query": {"type": "string", "description": "една-две думи на български, напр. „сирене“"}}}}]


def shop_url(u, lang):
    return u.replace("https://bulmarket24.nl/", "https://bulmarket24.nl/en/", 1) if lang == "en" else u


def shop_search(query, lang):
    """Търсачката на Store API не намира няколко думи заедно – търси по най-дългата и подрежда: думите в името първо."""
    words = [w for w in re.split(r"[\s,–-]+", str(query).lower().strip()) if len(w) >= 2][:4]
    if not words:
        return "[]"
    key = max(words, key=lambda w: (bool(re.search("[а-я]", w)), len(w)))  # кирилица и най-дългата
    raw = shop_get("/wp-json/wc/store/v1/products", {"search": key, "per_page": 100})
    rows = []
    for p in raw:
        name = htmlmod.unescape(p.get("name", ""))
        low = name.lower()
        pr = p.get("prices") or {}
        mu = int(pr.get("currency_minor_unit") or 2)
        try:
            price, reg = int(pr.get("price") or 0) / 10 ** mu, int(pr.get("regular_price") or 0) / 10 ** mu
        except Exception:
            price = reg = 0
        hit = sum(w in low for w in words)
        whole = sum(bool(re.search(r"\b" + re.escape(w) + r"\b", low)) for w in words)  # „захар“, не „Захарни заводи“
        neg = any(f"без {w}" in low or f"без добавена {w}" in low for w in words)
        score = hit * 10 + whole * 6 - (12 if neg else 0) + (3 if p.get("is_in_stock") else 0)
        row = {"name": name, "price": round(price, 2), "in_stock": bool(p.get("is_in_stock")),
               "categories": [htmlmod.unescape(c.get("name", "")) for c in p.get("categories") or []][:3],
               "url": shop_url(p.get("permalink", ""), lang)}
        if p.get("on_sale") and reg > price:
            row["regular_price"] = round(reg, 2)
        rows.append((score, row))
    rows.sort(key=lambda x: -x[0])
    out = [r for _, r in rows[:25]]
    return json.dumps({"found": len(raw), "products": out}, ensure_ascii=False)


def shop_knowledge():
    """Правилата + дървото с категориите на магазина (обновява се на 6 ч.)."""
    if shop_kb["text"] and time.time() - shop_kb["t"] < 6 * 3600:
        return shop_kb["text"]
    lines = []
    try:
        cats = []
        for page in (1, 2, 3):
            got = shop_get("/wp-json/wc/store/v1/products/categories", {"per_page": 100, "page": page})
            cats += got
            if len(got) < 100:
                break
        kids = {}
        for c in cats:
            if c.get("count"):
                kids.setdefault(c.get("parent", 0), []).append(c)

        def walk(pid, depth):
            for c in kids.get(pid, []):
                lines.append("  " * depth + f'- {htmlmod.unescape(c["name"])} ({c["count"]}): {urllib.parse.unquote(c["permalink"])}')
                walk(c["id"], depth + 1)
        walk(0, 0)
    except Exception as ex:
        log("shop categories failed:", repr(ex)[:200])
    text = SHOP_RULES + ("\n\nКАТЕГОРИИТЕ НА МАГАЗИНА (брой продукти; на английски адресът е с /en/ след домейна):\n" + "\n".join(lines) if lines else "")
    shop_kb.update(t=time.time() if lines else 0, text=text)
    return text


def shop_answer(msgs, lang):
    import anthropic  # официалният SDK; ключът е в ANTHROPIC_API_KEY
    client = anthropic.Anthropic()
    page = {"bg": "български", "en": "английски", "nl": "нидерландски"}.get(lang, "български")
    system = [{"type": "text", "text": shop_knowledge(), "cache_control": {"type": "ephemeral"}},
              {"type": "text", "text": f"Страницата, от която пишат, е на {page} език."}]
    convo = list(msgs)
    for _ in range(6):
        resp = client.beta.messages.create(
            model="claude-opus-5-5", max_tokens=6000,
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": AGENT_SCHEMA}},
            tools=SHOP_TOOLS, system=system, messages=convo)
        if resp.stop_reason == "refusal":
            break
        if resp.stop_reason == "tool_use":
            convo.append({"role": "assistant", "content": resp.content})
            results = []
            for b in resp.content:
                if b.type != "tool_use":
                    continue
                try:
                    res, err = shop_search((b.input or {}).get("query", ""), lang), False
                except Exception as ex:
                    log("shop search failed:", repr(ex)[:200])
                    res, err = "Търсенето в магазина не отговори.", True
                results.append({"type": "tool_result", "tool_use_id": b.id, "content": res, "is_error": err})
            convo.append({"role": "user", "content": results})
            continue
        text = next((b.text for b in resp.content if b.type == "text"), "")
        if text:
            return json.loads(text)
        break
    return {"reply": AGENT_CALL.get(lang, AGENT_CALL["bg"]), "escalate": True, "topic": "няма отговор"}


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
        try:
            return json.loads(self._raw.decode("utf-8") or "{}")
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
        if path == "/api/where":
            lang = q.get("lang", ["bg"])[0]
            return self.json(200, where(self, lang if lang in LANGS else "bg"))
        if path == "/api/agent":
            return self.json(200, {"on": bool(os.environ.get("ANTHROPIC_API_KEY"))})
        if path == "/api/shop-agent":
            return self.json(200, {"on": bool(os.environ.get("ANTHROPIC_API_KEY"))}, self.cors())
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
        n = int(self.headers.get("Content-Length") or 0)
        if n > 2_000_000:
            self.close_connection = True
            return self.json(413, {"error": "твърде голяма заявка"})
        self._raw = self.rfile.read(n) if n else b""
        if self.headers.get("X-BMT") != "1":
            return self.json(403, {"error": "забранено"})
        try:
            if path == "/api/agent/chat":
                return self.agent_chat()
            if path == "/api/shop-agent/chat":
                return self.agent_chat(shop=True)
            if path == "/api/admin/login":
                return self.login()
            if path == "/api/admin/logout":
                return self.json(200, {"ok": True}, {"Set-Cookie": f"{COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict"})
            role = session_role(self)
            if not role:
                return self.json(401, {"error": "Влез отново"})
            if path == "/api/admin/save":
                new = clean_sets(self.body().get("sets"))
                n_tr, warn = auto_translate(new)
                stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
                shutil.copy(SETS_FILE, HIST / f"{stamp}_{role}.json")
                save_json(SETS_FILE, new)
                try:
                    build()
                except Exception as ex:
                    shutil.copy(HIST / f"{stamp}_{role}.json", SETS_FILE)  # връщаме старото
                    return self.json(500, {"error": str(ex)})
                log("saved by", role)
                return self.json(200, {"ok": True, "sets": new, "translated": n_tr, "warn": warn})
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

    def agent_chat(self, shop=False):
        if not os.environ.get("ANTHROPIC_API_KEY"):
            return self.json(503, {"error": "off"}, self.cors() if shop else None)
        b = self.body()
        lang = b.get("lang") if b.get("lang") in LANGS else "bg"
        msgs = []
        for m in (b.get("messages") or [])[-16:]:
            role, text = m.get("role"), str(m.get("content") or "").strip()[:1200]
            if role not in ("user", "assistant") or not text:
                continue
            if msgs and msgs[-1]["role"] == role:
                msgs[-1]["content"] += "\n" + text
            else:
                msgs.append({"role": role, "content": text})
        while msgs and msgs[0]["role"] != "user":
            msgs.pop(0)
        if not msgs or msgs[-1]["role"] != "user":
            raise Bad("няма въпрос")
        ip, now = client_ip(self), time.time()
        hits, limit_all = (shop_hits, SHOP_LIMIT_ALL) if shop else (agent_hits, AGENT_LIMIT_ALL)
        hdr = self.cors() if shop else None
        mine = [t for t in hits.get(ip, []) if now - t < 3600]
        total = sum(1 for v in hits.values() for t in v if now - t < 3600)
        if len(mine) >= AGENT_LIMIT_IP or total >= limit_all:
            return self.json(429, {"error": "limit", "phone": SHOP_PHONE}, hdr)
        hits[ip] = mine + [now]
        try:
            d = shop_answer(msgs, lang) if shop else agent_answer(msgs, lang)
        except Exception as ex:
            log("agent error:", "shop" if shop else "", repr(ex)[:300])
            return self.json(502, {"error": "agent", "phone": SHOP_PHONE}, hdr)
        if d.get("escalate"):
            site = "bulmarket24.nl" if shop else "bulmarkettable.nl"
            threading.Thread(target=agent_alert, args=(msgs, d, lang, ip, site), daemon=True).start()
        return self.json(200, {"reply": d.get("reply") or AGENT_CALL[lang], "escalated": bool(d.get("escalate"))}, hdr)

    def cors(self):
        """bulmarket24.nl пита оттук (балончето на Сиси там)."""
        o = self.headers.get("Origin", "")
        return {"Access-Control-Allow-Origin": o, "Vary": "Origin"} if o in SHOP_ORIGINS else {"Vary": "Origin"}

    def do_OPTIONS(self):
        path = urllib.parse.urlsplit(self.path).path
        if not path.startswith("/api/shop-agent"):
            return self.send(404)
        h = self.cors()
        h.update({"Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type, X-BMT",
                  "Access-Control-Max-Age": "86400"})
        return self.send(204, b"", headers=h)

    def api_sets(self):
        out, cats = [], load_json(ROOT / "data/menu.json")["sets"]
        for s in load_json(SETS_FILE):
            if s.get("placeholder") or not s.get("product_id"):
                continue
            out.append({"id": s["id"], "product_id": s["product_id"], "cat": cats.get(s["id"], "main"), "items": [i["pid"] for i in s.get("includes", []) if i.get("pid")]})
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
    threading.Thread(target=geo_loop, daemon=True).start()
    srv.serve_forever()


if __name__ == "__main__":
    main()
