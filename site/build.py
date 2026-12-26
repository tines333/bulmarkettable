"""Build bulmarkettable.nl as static pages: dist/ (bg), dist/en/, dist/nl/.
Run: py build.py   → output in ../dist
На сървъра (server.py): SETS_FILE = сетовете от админа (/data/sets.json), DIST = папката за страниците.
"""
import json, os, shutil, html, hashlib, urllib.request
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

ROOT = Path(__file__).parent
DIST = Path(os.environ.get("DIST") or ROOT.parent / "dist")
LANGS = {"bg": "", "en": "en/", "nl": "nl/"}
SITE = "https://bulmarkettable.nl/"

I18N = json.loads((ROOT / "data/i18n.json").read_text(encoding="utf-8"))
SETS = json.loads(Path(os.environ.get("SETS_FILE") or ROOT / "data/sets.json").read_text(encoding="utf-8"))
e = html.escape
VER = hashlib.md5(b"".join((ROOT/"assets"/f).read_bytes() for f in ("style.css", "app.js", "sky.js", "cart.js", "week.js", "agent.js", "gotovi.js"))).hexdigest()[:8]
# „Ако не ви се готви“ - готови ястия (консерви и буркани), продукти от bulmarket24
# Периоди с традиционни ястия (пости, Бъдни вечер): кои сетове се предлагат първи - app.js
SEASONS = json.loads((ROOT / "data/seasons.json").read_text(encoding="utf-8"))
GOTOVI = json.loads((ROOT / "data/gotovi.json").read_text(encoding="utf-8"))
# Категориите на сетовете и седмичните менюта (3 и 4 рецепти, клиентът сменя ястията) - assets/week.js
MENU = json.loads((ROOT / "data/menu.json").read_text(encoding="utf-8"))
SETS = [s for s in SETS if not s.get("placeholder")]


def cat(s):
    return MENU["sets"].get(s["id"], "main")


DISCOUNT = Decimal("0.05")  # всички сетове: 5% под сбора на продуктите поотделно

# Текущите цени на сетовете от магазина (добавка „BulMarket Table - цени на сетовете“ в bulmarket24):
# {"<product_id>": {"regular": сборът, "sale": −5%, "in_stock": true}}. Ако не се зареди – цените от sets.json.
LIVE_URL = "https://bulmarket24.nl/wp-json/bmt/v1/sets"
try:
    _req = urllib.request.Request(LIVE_URL, headers={"User-Agent": "Mozilla/5.0 (compatible; bulmarkettable-build)"})
    LIVE = json.loads(urllib.request.urlopen(_req, timeout=8).read().decode("utf-8"))
    print("цени от магазина:", LIVE)
except Exception as ex:  # сайтът се сглобява и без тях
    LIVE = {}
    print("цените от магазина не се заредиха:", ex)


# Цена и наличност на готовите ястия - публичният Store API на магазина (черновите не се връщат -> скрити)
STORE_URL = "https://bulmarket24.nl/wp-json/wc/store/v1/products?per_page=100&include="
try:
    _ids = ",".join(str(i["pid"]) for i in GOTOVI["items"] if i.get("pid"))
    if not _ids:
        raise ValueError("няма продукти")
    _req = urllib.request.Request(STORE_URL + _ids, headers={"User-Agent": "Mozilla/5.0 (compatible; bulmarkettable-build)"})
    STORE = {p["id"]: p for p in json.loads(urllib.request.urlopen(_req, timeout=10).read().decode("utf-8"))}
    print("готови ястия в магазина:", len(STORE))
except Exception as ex:
    STORE = None
    print("готовите ястия от магазина не се заредиха:", ex)


def prices(s):
    """(пълна цена = сборът на продуктите, цена на сета с 5% отстъпка)"""
    live = LIVE.get(str(s.get("product_id")))
    if live:
        return float(live["regular"]), float(live["sale"])
    if s.get("includes"):
        full = sum(Decimal(str(i["price"])) for i in s["includes"])
    elif s.get("price") is not None:
        full = Decimal(str(s["price"]))
    else:
        return None
    sale = (full * (1 - DISCOUNT)).quantize(Decimal("0.01"), ROUND_HALF_UP)
    return float(full), float(sale)


def price_html(s, lang, cls="price"):
    pr = prices(s)
    if not pr:
        return ""
    full, sale = pr
    pid = s.get("product_id") or ""
    return f'<span class="was" data-reg="{pid}">{money(full, lang)}</span><span class="{cls}" data-sale="{pid}">{money(sale, lang)}</span>'


def money(v, lang):
    s = f"{v:.2f}"
    return (s.replace(".", ",") if lang != "en" else s) + " €"


def order_btn(s, T, cls="order"):
    live = LIVE.get(str(s.get("product_id")))
    if live and not live.get("in_stock", True):
        return f'<a class="btn {cls}" data-pid="{s["product_id"]}" aria-disabled="true">{e(T["out_of_stock"])}</a>'
    if s.get("product_id"):
        href = f'{T["shop_base"]}?add-to-cart={s["product_id"]}&quantity=1'
        return f'<a class="btn {cls}" data-pid="{s["product_id"]}" href="{e(href)}">{e(T["order"] if cls == "order" else T["order_short"])}</a>'
    return f'<a class="btn {cls}" aria-disabled="true">{e(T["soon"])}</a>'


def add_btn(s, T):
    """„Добави в кошницата“ - количката е общата с bulmarket24 (assets/cart.js); скрит, ако сетът е изчерпан"""
    if not s.get("product_id"):
        return ""
    live = LIVE.get(str(s.get("product_id")))
    hid = " hidden" if live and not live.get("in_stock", True) else ""
    return f'<button class="btn addcart" type="button" data-pid="{s["product_id"]}"{hid}>{e(T["add_cart"])}</button>'


def pic(path, lang):
    """Снимка с надпис: до <име>.webp може да има <име>-en.webp и <име>-nl.webp – показва се тази на езика на страницата."""
    base, ext = os.path.splitext(path)
    own = f"{base}-{lang}{ext}"
    return own if lang != "bg" and (ROOT / own).exists() else path


def photo(s, T, cls="ph"):
    if s.get("img"):
        return f'<div class="{cls}" style="background-image:url(/{pic(s["img"], T["html_lang"])})" role="img" aria-label="{e(s["title"][T["html_lang"]])}"></div>'
    return f'<div class="{cls}">{e(T["photo_soon"])}</div>'


def need_link(n, lang):
    """Връзка към продукт в bulmarket24.nl до ред от „Какво ще ти трябва“ (не влиза в сета и в цената)."""
    k = n.get("link")
    if not k:
        return ""
    url = k["url"] if lang == "bg" else k["url"].replace("/produkt/", "/en/product/")
    return f' - <a href="{e(url)}" target="_blank" rel="noopener">{e(k[lang])}</a>'


def tk(s, T, key):
    """Надпис според вида на сета: „kind“: "meze" (без готвене) ползва <ключ>_meze от i18n.json."""
    return T.get(f'{key}_{s.get("kind", "")}', T[key])


def set_section(s, T, lang, first):
    facts = tk(s, T, "meals").format(m=s["meals"], p=s["portions"])
    # един и същ продукт няколко пъти в „includes“ (за по-голям сет) се показва на един ред: „2 × 1 kg“
    grp = {}
    for i in s["includes"]:
        grp.setdefault(i.get("pid") or id(i), []).append(i)
    inc = "".join(f'<li>{e(g[0][lang])} <small>{e((f"{len(g)} × " if len(g) > 1 else "") + g[0]["qty"])}</small></li>' for g in grp.values())
    needs = "".join(f"<li>{e(n[lang])}{need_link(n, lang)}</li>" for n in s["needs"])
    steps = "".join(f"<li>{e(x)}</li>" for x in s["steps"][lang])
    return f'''
<section class="set{' on' if first else ''}" id="set-{s["id"]}" data-type="{cat(s)}" data-weather="{' '.join(s.get("weather", []))}">
  <div class="hero">
    {photo(s, T)}
    <div>
      <div class="kicker">{e(T["set_today"]).replace("{feel}", '<span class="feel">…</span>')}</div>
      <h2>{e(s["title"][lang])}</h2>
      <p class="intro">{e(s["intro"][lang])}</p>
      <div class="facts"><span>🍽 {e(facts)}</span><span>⏱ {e(T["minutes"].format(n=s["minutes"]))}</span></div>
      <div class="buy"><span class="prices">{price_html(s, lang)}<small class="each" hidden></small></span>
        <span class="qty"><button data-d="-1" aria-label="-">−</button><span>1</span><button data-d="1" aria-label="+">+</button></span>
        {order_btn(s, T)}{add_btn(s, T)}</div>
      <a class="more-shop" href="{e(T["shop_base"])}">{e(T["shop_more"])}</a>
    </div>
  </div>
  <div class="cols">
    <div class="box"><h3>{e(T["includes"])}</h3><ul class="k">{inc}</ul></div>
    <div class="box"><h3>{e(tk(s, T, "needs"))}</h3><ul class="n">{needs}</ul></div>
    <div class="box"><h3>{e(tk(s, T, "steps"))}</h3><ol class="s">{steps}</ol></div>
  </div>
</section>'''


def card(s, T, lang):
    meta = f'{MENU["cats"][cat(s)][lang]} · {tk(s, T, "meals").format(m=s["meals"], p=s["portions"])}'
    price = price_html(s, lang, "p")
    btn = f'<a class="btn sm view" data-id="{s["id"]}" href="#{s["id"]}">{e(T["view"])}</a>'
    return f'''<div class="g" data-type="{cat(s)}">{photo(s, T)}<div class="t"><b>{e(s["title"][lang])}</b><div class="meta">{e(meta)}</div><div class="row"><span class="prices">{price}</span>{btn}</div></div></div>'''


def mini(s, T, lang):
    ph = photo(s, T, "mph")
    return f'<a class="mini" data-id="{s["id"]}" data-type="{cat(s)}" href="#{s["id"]}">{ph}<span><b>{e(s["title"][lang])}</b><small class="prices">{price_html(s, lang, "p")}</small></span></a>'


# ---------- седмични менюта: ястията, цените и смяната се рисуват от assets/week.js ----------
def week_prices(html_cls="price"):
    return f'<span class="was w1"></span><span class="was w2"></span><span class="{html_cls} w3"></span>'


def week_section(w, T, lang):
    n = len(w["slots"])
    return f"""
<section class="set week" id="set-{w["id"]}" data-type="{w["id"]}" data-weather="">
  <div class="hero">
    <div class="ph mosaic m{n}" data-mosaic="{w["id"]}"></div>
    <div>
      <div class="kicker">{e(T["week_kicker"])}</div>
      <h2>{e(w["title"][lang])}</h2>
      <p class="intro">{e(w["intro"][lang])}</p>
      <p class="week-note"><b>⇄</b> <span>{e(T["week_note"])}</span></p>
      <div class="buy"><span class="prices">{week_prices()}<small class="each" hidden></small></span>
        <span class="qty"><button data-d="-1" aria-label="-">−</button><span>1</span><button data-d="1" aria-label="+">+</button></span>
        <a class="btn order">{e(T["order"])}</a><button class="btn addcart" type="button">{e(T["add_cart"])}</button></div>
      <p class="save"></p>
      <a class="more-shop" href="{e(T["shop_base"])}">{e(T["shop_more"])}</a>
    </div>
  </div>
  <div class="week-b"><h3>{e(T["week_dishes"])}</h3><div class="slots s{n}"></div>
    <div class="box week-inc"><h3>{e(T["week_all_in"])}</h3><div class="winc"></div></div></div>
</section>"""


def week_card(w, T, lang):
    return f"""<div class="g wk" data-type="{w["id"]}" data-week="{w["id"]}"><div class="ph mosaic m{len(w["slots"])}" data-mosaic="{w["id"]}"></div><div class="t"><b>{e(w["title"][lang])}</b><div class="meta">⇄ {e(T["week_card"].format(n=len(w["slots"])))}</div><div class="row"><span class="prices">{week_prices("p")}</span><a class="btn sm view" data-id="{w["id"]}" href="#{w["id"]}">{e(T["view"])}</a></div></div></div>"""


def week_mini(w, T, lang):
    return f"""<a class="mini wk" data-id="{w["id"]}" data-type="{w["id"]}" data-week="{w["id"]}" href="#{w["id"]}"><div class="mph mosaic m{len(w["slots"])}" data-mosaic="{w["id"]}"></div><span><b>{e(w["title"][lang])}</b><small class="prices">{week_prices("p")}</small></span></a>"""


def week_data(T, lang):
    """Данните за week.js: сетовете по категории с цените и местата в менютата."""
    sets = {}
    for s in SETS:
        if not s.get("product_id") or not prices(s):
            continue
        reg, sale = prices(s)
        live = LIVE.get(str(s["product_id"]))
        sets[s["id"]] = {"pid": s["product_id"], "t": s["title"][lang], "img": "/" + pic(s["img"], lang), "cat": cat(s), "reg": reg, "sale": sale,
                         "ok": bool(live.get("in_stock", True)) if live else True, "fact": tk(s, T, "meals").format(m=s["meals"], p=s["portions"])}
    return {"extra": MENU["extra_discount"], "sets": sets, "cats": {k: c[lang] for k, c in MENU["cats"].items()},
            "weeks": [{"id": w["id"], "def": w["default"], "slots": [{"cats": MENU["slots"][k]["cats"]} for k in w["slots"]]} for w in MENU["weeks"]]}


def tabs(T, pre, here="sets"):
    """Филтрите на сетовете + зеленият таб „Ако не ви се готви“ (води към /gotovi/).
    На страницата с готовите ястия филтрите са линкове към началната (?f=…)."""
    f = [("all", T["tab_all"])] + [(k, c[T["html_lang"]]) for k, c in MENU["cats"].items()] + [("week3", T["tab_week3"]), ("week4", T["tab_week4"])]
    if here == "sets":
        on = ' class="on"'
        b = "".join(f'<button{on if k == "all" else ""} data-f="{k}">{e(t)}</button>' for k, t in f)
        g = f'<a class="go" href="/{pre}gotovi/">{e(T["tab_gotovi"])}</a>'
    else:
        b = "".join(f'<a href="/{pre}{"" if k == "all" else "?f=" + k}">{e(t)}</a>' for k, t in f)
        g = f'<a class="go on" href="/{pre}gotovi/" aria-current="page">{e(T["tab_gotovi"])}</a>'
    return f'<div class="tabs">{b}{g}</div>'


def head(T, title, desc, path, og_img):
    alts = "".join(f'<link rel="alternate" hreflang="{l}" href="{SITE}{p}{path}">' for l, p in LANGS.items())
    return f'''<!doctype html>
<html lang="{T["html_lang"]}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{SITE}{LANGS[T["html_lang"]]}{path}">{alts}
<meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(desc)}">
<meta property="og:image" content="{SITE}{og_img}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Lora:ital,wght@0,500;0,600;1,500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/style.css?v={VER}">
</head>'''


def topbar(T, lang, path=""):
    pre = LANGS[lang]
    langs = "".join(f'<a href="/{p}{path}" class="{"on" if l == lang else ""}" hreflang="{l}">{l.upper()}</a>' for l, p in LANGS.items())
    return f'''<header class="wrap top"><a class="logo" href="/{pre}">BulMarket Table</a>
  <div class="topr"><nav class="lang">{langs}</nav><a class="btn wine sm" href="{T["shop_base"]}">{e(T["to_shop"])}</a>
    <button class="cartbtn" type="button" aria-label="{e(T["cart"])}" title="{e(T["cart"])}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M3 9h18l-1.8 10.2a1.5 1.5 0 0 1-1.5 1.3H6.3a1.5 1.5 0 0 1-1.5-1.3zM8 9l3-6M16 9l-3-6"/></svg><span class="cnt" hidden>0</span></button></div></header>'''


GEAR = '''<a class="gear" href="/admin" title="{t}" aria-label="{t}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg></a>'''


def js_texts(T, lang):
    js_t = {k: T[k] for k in ("wx_now", "wx_error", "wx_here", "wx", "feel", "days", "today", "shop_base", "rail_empty", "html_lang", "out_of_stock", "order", "add_cart", "cart_title", "cart_empty", "cart_total", "cart_order",
                                  "cart_back_bmt", "cart_back_shop", "added", "view_cart", "cart_error", "remove", "cart_sync",
                                  "agent_title", "agent_sub", "agent_ph", "agent_send", "agent_greet", "agent_err", "agent_close", "week_cart")}
    real = [s for s in SETS if not s.get("placeholder")]
    js_t["set_names"] = {str(x["product_id"]): x["title"][lang] for x in real if x.get("product_id")}
    js_t["seasons"] = [dict(x, label=x["label"][lang]) for x in SEASONS]
    # имената на готовите ястия в кошницата - на езика на страницата
    js_t["set_names"].update({str(i["pid"]): f'{i["brand"][lang]} - {i["title"][lang]} {i["weight"][lang]}' for i in GOTOVI["items"] if i.get("pid")})
    return js_t


def store_price(p, lang):
    """(редовна или None, цена) от Store API"""
    pr = p["prices"]; d = 10 ** pr.get("currency_minor_unit", 2)
    price, reg = int(pr["price"]) / d, int(pr["regular_price"]) / d
    return (reg if reg > price else None), price


def gotovi_card(i, T, lang):
    pid = i.get("pid")
    sp = STORE.get(pid) if STORE is not None and pid else None
    hide = " hidden" if STORE is not None and not sp and not os.environ.get("GOTOVI_ALL") else ""  # GOTOVI_ALL=1 - локален преглед
    title = i["title"][lang]
    pics = [pic(p, lang) for p in [i["img"]] + i["photos"]]
    thumbs = "".join(f'<button type="button" class="{"on" if n == 0 else ""}" data-src="/{p}" aria-label="{e(T["gotovi_photo"])} {n + 1}"><img src="/{p}" alt="" loading="lazy" width="64" height="64"></button>' for n, p in enumerate(pics))
    price, add = "", ""
    if sp:
        was, now = store_price(sp, lang)
        price = (f'<span class="was">{money(was, lang)}</span>' if was else "") + f'<span class="price">{money(now, lang)}</span>'
    out = sp is not None and not sp.get("is_in_stock", True)
    add = (f'<button class="btn addcart" type="button" data-pid="{pid}"{" hidden" if out else ""}>{e(T["add_cart"])}</button>'
           f'<span class="oos"{"" if out else " hidden"}>{e(T["out_of_stock"])}</span>')
    link = sp["permalink"] if sp else T["shop_base"]
    return f'''<article class="gt" id="{i["key"]}" data-pid="{pid or ""}" data-grp="{i["group"]}"{hide}>
  <div class="gt-ph"><img class="gt-main" src="/{pics[0]}" alt="{e(title)}" loading="lazy" width="900" height="900"></div>
  <div class="gt-b">
    <div class="gt-brand">{e(i["brand"][lang])} · {e(i["weight"][lang])}</div>
    <h3>{e(title)}</h3>
    <p>{e(i["text"][lang])}</p>
    <div class="gt-th">{thumbs}</div>
    <div class="buy"><span class="prices" data-gp="{pid or ""}">{price}</span>
      <span class="qty"><button data-d="-1" aria-label="-">−</button><span>1</span><button data-d="1" aria-label="+">+</button></span></div>
    <div class="gt-btns">{add}<button class="btn opencart" type="button">{e(T["view_cart"])}</button></div>
    <a class="more-shop" href="{e(link)}">{e(T["gotovi_more"])} →</a>
  </div>
</article>'''


def gotovi_page(lang):
    T = I18N[lang]
    pre = LANGS[lang]
    chips = f'<button class="on" data-g="all">{e(T["gotovi_all"])}</button>' + "".join(
        f'<button data-g="{k}">{e(g[lang])}</button>' for k, g in GOTOVI["groups"].items())
    secs = ""
    for k, g in GOTOVI["groups"].items():
        cards = "".join(gotovi_card(i, T, lang) for i in GOTOVI["items"] if i["group"] == k)
        secs += f'<section class="gsec" data-grp="{k}"><h2>{e(g[lang])}</h2><div class="glist">{cards}</div></section>'
    return f'''{head(T, T["gotovi_meta_title"], T["gotovi_meta_desc"], "gotovi/", pic(GOTOVI["items"][0]["img"], lang))}
<body class="gotovi">
{topbar(T, lang, "gotovi/")}
<div class="wx gband"><div class="wrap"><div><h1>{e(T["gotovi_title"])}</h1><p>{e(T["gotovi_intro"])}</p></div></div></div>
<main class="wrap">
{tabs(T, pre, "gotovi")}
<div class="tabs gchips">{chips}</div>
{secs}
</main>
<footer>{e(T["footer"])}
  {GEAR.format(t=e(T["settings"]))}</footer>
<script>window.BMT_I18N={json.dumps(js_texts(T, lang), ensure_ascii=False)};</script>
<script src="/assets/gotovi.js?v={VER}" defer></script>
<script src="/assets/cart.js?v={VER}" defer></script>
<button class="sisi-fab" type="button" hidden aria-label="{e(T["agent_open"])}" title="{e(T["agent_open"])}"><img src="/assets/img/sisi-face.webp" alt="" width="60" height="60"></button>
<script src="/assets/agent.js?v={VER}" defer></script>
</body>
</html>'''


def page(lang):
    T = I18N[lang]
    pre = LANGS[lang]
    real = [s for s in SETS if not s.get("placeholder")]
    sections = "".join(set_section(s, T, lang, i == 0) for i, s in enumerate(real))
    sections += "".join(week_section(w, T, lang) for w in MENU["weeks"])
    cards = "".join(week_card(w, T, lang) for w in MENU["weeks"]) + "".join(card(s, T, lang) for s in SETS)
    # „Още сетове“: най-новите сетове първи (последните в sets.json), накрая седмичните менюта
    minis = "".join(mini(s, T, lang) for s in real[::-1]) + "".join(week_mini(w, T, lang) for w in MENU["weeks"])
    js = dict(js_texts(T, lang), menu=week_data(T, lang), **{k: v for k, v in T.items() if k.startswith("week_")})
    return f'''{head(T, T["meta_title"], T["meta_desc"], "", pic(real[0]["img"], lang))}
<body>
{topbar(T, lang)}
<div class="wx"><div class="wrap">
  <div class="wxl" style="min-width:280px"><h1>{e(T["wx_title"])}</h1><div class="wxnow"><span id="wxIcon"></span> <span id="wxNow">{e(T["wx_loading"])}</span></div><div class="wxcity">📍 <span id="wxCity">{e(T["city"])}</span> <button type="button" id="wxGps" hidden>{e(T["wx_gps"])}</button></div></div>
  <div class="fc" id="fc"></div>
</div></div>
<main class="wrap">
{tabs(T, pre)}
<div class="stage">
  <div class="sets">{sections}</div>
  <aside class="rail"><h3>{e(T["more_sets"])}</h3><div class="minis">{minis}</div><p class="rail-empty" hidden>{e(T["rail_empty"])}</p>
    <a class="btn sm all" href="#all-sets">{e(T["see_all"])}</a>
    <button class="sisi" type="button" hidden aria-label="{e(T["agent_open"])}"><span class="sisi-say"><b>{e(T["agent_hi"]).replace(chr(10), "<br>")}</b>{e(T["agent_cta"])}</span>
      <img src="/assets/img/sisi.webp" alt="" width="230" height="500" loading="lazy"></button></aside>
</div>
<div class="sec" id="all-sets"><h2>{e(T["all_sets"])}</h2><span class="kicker">{e(T["all_sets_note"])}</span></div>
{tabs(T, pre)}
<div class="grid">{cards}</div>
</main>
<footer>{e(T["footer"])} <a class="geo" href="https://db-ip.com" rel="nofollow noopener">IP Geolocation by DB-IP</a>
  {GEAR.format(t=e(T["settings"]))}</footer>
<script>window.BMT_I18N={json.dumps(js, ensure_ascii=False)};</script>
<script src="/assets/sky.js?v={VER}" defer></script>
<script src="/assets/cart.js?v={VER}" defer></script>
<script src="/assets/week.js?v={VER}" defer></script>
<script src="/assets/app.js?v={VER}" defer></script>
<button class="sisi-fab" type="button" hidden aria-label="{e(T["agent_open"])}" title="{e(T["agent_open"])}"><img src="/assets/img/sisi-face.webp" alt="" width="60" height="60"></button>
<script src="/assets/agent.js?v={VER}" defer></script>
</body>
</html>'''


def main():
    if DIST.exists():
        shutil.rmtree(DIST)
    shutil.copytree(ROOT / "assets", DIST / "assets")
    for lang, pre in LANGS.items():
        out = DIST / pre / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(page(lang), encoding="utf-8")
        g = DIST / pre / "gotovi" / "index.html"
        g.parent.mkdir(parents=True, exist_ok=True)
        g.write_text(gotovi_page(lang), encoding="utf-8")
    (DIST / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: {SITE}sitemap.xml\n", encoding="utf-8")
    urls = "".join(f"<url><loc>{SITE}{p}{x}</loc></url>" for p in LANGS.values() for x in ("", "gotovi/"))
    (DIST / "sitemap.xml").write_text(f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>', encoding="utf-8")
    print("built", DIST)


if __name__ == "__main__":
    main()
