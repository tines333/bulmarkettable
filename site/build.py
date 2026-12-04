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
VER = hashlib.md5(b"".join((ROOT/"assets"/f).read_bytes() for f in ("style.css", "app.js", "sky.js", "cart.js", "agent.js"))).hexdigest()[:8]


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


def photo(s, T, cls="ph"):
    if s.get("img"):
        return f'<div class="{cls}" style="background-image:url(/{s["img"]})" role="img" aria-label="{e(s["title"][T["html_lang"]])}"></div>'
    return f'<div class="{cls}">{e(T["photo_soon"])}</div>'


def set_section(s, T, lang, first):
    facts = T["meals"].format(m=s["meals"], p=s["portions"])
    # един и същ продукт няколко пъти в „includes“ (за по-голям сет) се показва на един ред: „2 × 1 kg“
    grp = {}
    for i in s["includes"]:
        grp.setdefault(i.get("pid") or id(i), []).append(i)
    inc = "".join(f'<li>{e(g[0][lang])} <small>{e((f"{len(g)} × " if len(g) > 1 else "") + g[0]["qty"])}</small></li>' for g in grp.values())
    needs = "".join(f"<li>{e(n[lang])}</li>" for n in s["needs"])
    steps = "".join(f"<li>{e(x)}</li>" for x in s["steps"][lang])
    return f'''
<section class="set{' on' if first else ''}" id="set-{s["id"]}" data-type="{s["type"]}" data-weather="{' '.join(s.get("weather", []))}">
  <div class="hero">
    {photo(s, T)}
    <div>
      <div class="kicker">{e(T["set_today"]).replace("{feel}", '<span class="feel">…</span>')}</div>
      <h2>{e(s["title"][lang])}</h2>
      <p class="intro">{e(s["intro"][lang])}</p>
      <div class="facts"><span>🍽 {e(facts)}</span><span>⏱ {e(T["minutes"].format(n=s["minutes"]))}</span></div>
      <div class="buy"><span class="prices">{price_html(s, lang)}</span>
        <span class="qty"><button data-d="-1" aria-label="-">−</button><span>1</span><button data-d="1" aria-label="+">+</button></span>
        {order_btn(s, T)}{add_btn(s, T)}</div>
      <a class="more-shop" href="{e(T["shop_base"])}">{e(T["shop_more"])}</a>
    </div>
  </div>
  <div class="cols">
    <div class="box"><h3>{e(T["includes"])}</h3><ul class="k">{inc}</ul></div>
    <div class="box"><h3>{e(T["needs"])}</h3><ul class="n">{needs}</ul></div>
    <div class="box"><h3>{e(T["steps"])}</h3><ol class="s">{steps}</ol></div>
  </div>
</section>'''


def card(s, T, lang):
    if s.get("placeholder"):
        meta, price, btn = s["intro"][lang], "", f'<a class="btn sm" aria-disabled="true">{e(T["soon"])}</a>'
    else:
        meta = f'{T["single"]} · {T["meals"].format(m=s["meals"], p=s["portions"])}'
        price = price_html(s, lang, "p")
        btn = f'<a class="btn sm view" data-id="{s["id"]}" href="#{s["id"]}">{e(T["view"])}</a>'
    return f'''<div class="g" data-type="{s["type"]}">{photo(s, T)}<div class="t"><b>{e(s["title"][lang])}</b><div class="meta">{e(meta)}</div><div class="row"><span class="prices">{price}</span>{btn}</div></div></div>'''


def mini(s, T, lang):
    ph = photo(s, T, "mph")
    if s.get("placeholder"):
        return f'<a class="mini soon" data-id="{s["id"]}" data-type="{s["type"]}" aria-disabled="true">{ph}<span><b>{e(s["title"][lang])}</b><small>{e(T["soon"])}</small></span></a>'
    return f'<a class="mini" data-id="{s["id"]}" data-type="{s["type"]}" href="#{s["id"]}">{ph}<span><b>{e(s["title"][lang])}</b><small class="prices">{price_html(s, lang, "p")}</small></span></a>'


def tabs(T):
    return (f'<div class="tabs"><button class="on" data-f="all">{e(T["tab_all"])}</button><button data-f="single">{e(T["tab_single"])}</button>'
            f'<button data-f="week3">{e(T["tab_week3"])}</button><button data-f="week4">{e(T["tab_week4"])}</button></div>')


def page(lang):
    T = I18N[lang]
    pre = LANGS[lang]
    real = [s for s in SETS if not s.get("placeholder")]
    sections = "".join(set_section(s, T, lang, i == 0) for i, s in enumerate(real))
    cards = "".join(card(s, T, lang) for s in SETS)
    # „Още сетове“: най-новите сетове първи (последните в sets.json), „Очаквайте скоро“ най-отзад
    minis = "".join(mini(s, T, lang) for s in real[::-1] + [s for s in SETS if s.get("placeholder")])
    langs = "".join(f'<a href="/{p}" class="{"on" if l == lang else ""}" hreflang="{l}">{l.upper()}</a>' for l, p in LANGS.items())
    alts = "".join(f'<link rel="alternate" hreflang="{l}" href="{SITE}{p}">' for l, p in LANGS.items())
    js_t = {k: T[k] for k in ("wx_now", "wx_error", "wx", "feel", "days", "today", "shop_base", "rail_empty", "html_lang", "out_of_stock", "order", "add_cart", "cart_title", "cart_empty", "cart_total", "cart_order",
                                  "cart_back_bmt", "cart_back_shop", "added", "view_cart", "cart_error", "remove", "cart_sync",
                                  "agent_title", "agent_sub", "agent_ph", "agent_send", "agent_greet", "agent_err", "agent_close")}
    js_t["set_names"] = {str(x["product_id"]): x["title"][lang] for x in real if x.get("product_id")}
    shop_home = T["shop_base"]
    return f'''<!doctype html>
<html lang="{T["html_lang"]}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(T["meta_title"])}</title>
<meta name="description" content="{e(T["meta_desc"])}">
<link rel="canonical" href="{SITE}{pre}">{alts}
<meta property="og:title" content="{e(T["meta_title"])}"><meta property="og:description" content="{e(T["meta_desc"])}">
<meta property="og:image" content="{SITE}{real[0]["img"]}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Lora:ital,wght@0,500;0,600;1,500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/style.css?v={VER}">
</head>
<body>
<header class="wrap top"><a class="logo" href="/{pre}">BulMarket Table</a>
  <div class="topr"><nav class="lang">{langs}</nav><a class="btn wine sm" href="{shop_home}">{e(T["to_shop"])}</a>
    <button class="cartbtn" type="button" aria-label="{e(T["cart"])}" title="{e(T["cart"])}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M3 9h18l-1.8 10.2a1.5 1.5 0 0 1-1.5 1.3H6.3a1.5 1.5 0 0 1-1.5-1.3zM8 9l3-6M16 9l-3-6"/></svg><span class="cnt" hidden>0</span></button></div></header>
<div class="wx"><div class="wrap">
  <div class="wxl" style="min-width:280px"><h1>{e(T["wx_title"])}</h1><div class="wxnow"><span id="wxIcon"></span> <span id="wxNow">{e(T["wx_loading"])}</span></div><div class="wxcity">{e(T["city"])}</div></div>
  <div class="fc" id="fc"></div>
</div></div>
<main class="wrap">
{tabs(T)}
<div class="stage">
  <div class="sets">{sections}</div>
  <aside class="rail"><h3>{e(T["more_sets"])}</h3><div class="minis">{minis}</div><p class="rail-empty" hidden>{e(T["rail_empty"])}</p>
    <a class="btn sm all" href="#all-sets">{e(T["see_all"])}</a>
    <button class="sisi" type="button" hidden aria-label="{e(T["agent_open"])}"><span class="sisi-say"><b>{e(T["agent_hi"]).replace(chr(10), "<br>")}</b>{e(T["agent_cta"])}</span>
      <img src="/assets/img/sisi.webp" alt="" width="230" height="500" loading="lazy"></button></aside>
</div>
<div class="sec" id="all-sets"><h2>{e(T["all_sets"])}</h2><span class="kicker">{e(T["all_sets_note"])}</span></div>
{tabs(T)}
<div class="grid">{cards}</div>
</main>
<footer>{e(T["footer"])}
  <a class="gear" href="/admin" title="{e(T["settings"])}" aria-label="{e(T["settings"])}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg></a></footer>
<script>window.BMT_I18N={json.dumps(js_t, ensure_ascii=False)};</script>
<script src="/assets/sky.js?v={VER}" defer></script>
<script src="/assets/app.js?v={VER}" defer></script>
<script src="/assets/cart.js?v={VER}" defer></script>
<button class="sisi-fab" type="button" hidden aria-label="{e(T["agent_open"])}" title="{e(T["agent_open"])}"><img src="/assets/img/sisi-face.png" alt="" width="60" height="60"></button>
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
    (DIST / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: {SITE}sitemap.xml\n", encoding="utf-8")
    urls = "".join(f"<url><loc>{SITE}{p}</loc></url>" for p in LANGS.values())
    (DIST / "sitemap.xml").write_text(f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>', encoding="utf-8")
    print("built", DIST)


if __name__ == "__main__":
    main()
