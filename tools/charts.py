"""Informational charts, filled into <!-- build:chart-<id> --> regions by build.py.

Each chart is a "meter list": a real HTML table (name, bar, figure per row) inside a <figure>.
The figures are text, so search engines and AI crawlers read the data, and the table is its own
accessible view. Bars are drawn with CSS (pages.css, .chart). Noxium's row is the one with emphasis
(ink bar, panel fill); everything else is grey. No colour: the Vault design keeps colour for the phone.

Data comes only from sourced places:
- prices and ratings: data/competitors.json (each app's App Store page, with its "checked" date),
  in the store of the page's language (site.json "locales" → "store"; English uses the US store);
- lock arithmetic: plain counting, as the pattern-lock page explains.

Every visible string is English text used as a key into i18n/<lang>.json "ui" (like the header and
footer), with {placeholders} filled after translation.
"""

import html
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_DATA = None


def data():
    global _DATA
    if _DATA is None:
        _DATA = json.loads((ROOT / "data" / "competitors.json").read_text(encoding="utf-8"))["apps"]
    return _DATA


def esc(s):
    return html.escape(str(s), quote=True)


# ---------- numbers ----------

def num(price):
    """'44,99 €' / '$39.99' / 'R$ 249,90' / '￦66,000' / 'NT$1,290.00' -> float."""
    p = re.sub(r"[^\d.,]", "", price)
    if re.search(r",\d{2}$", p):
        p = p.replace(".", "").replace(",", ".")
    else:
        p = p.replace(",", "")
    return float(p)


def group(n, lang):
    s = f"{int(round(n)):,}"
    if lang in ("de", "es", "pt-br", "it"):
        return s.replace(",", ".")
    if lang == "fr":
        return s.replace(",", " ")
    return s


def money(v, lang):
    if lang in ("de", "es", "it"):
        return f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".") + " €"
    if lang == "fr":
        return f"{v:,.2f}".replace(",", " ").replace(".", ",") + " $"
    if lang == "pt-br":
        return "R$ " + f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    if lang == "ja":
        return f"¥{v:,.0f}"
    if lang == "ko":
        return f"₩{v:,.0f}"
    if lang == "zh-hant":
        return f"NT${v:,.0f}"
    return f"${v:,.2f}"


# ---------- store data ----------

def store_of(lang, locales):
    return "us" if lang == "en" else locales[lang].get("store", "us")


def listing(slug, store):
    l = data().get(slug, {}).get("listings", {}).get(store)
    return l if l and l.get("inAppPurchases") else None


def iap_min(slug, store, names):
    """Lowest price among in-app purchases with one of these exact names, or None."""
    l = listing(slug, store)
    if not l:
        return None
    vals = [(num(i["price"]), i["name"]) for i in l["inAppPurchases"] if i["name"] in names]
    if vals and slug == "noxium":
        NOXIUM_USED.append(min(vals)[0])
    return min(vals) if vals else None


NOXIUM_USED = []  # Noxium prices a chart read from the store data; render() checks them against the facts.


# ---------- chart definitions ----------
# Each returns dict(title, cols, rows=[(label, sublabel, value, text, is_noxium)], notes=[...], log=bool)

ONE_TIME = [  # slug, display name, one-time purchase names as the developer lists them
    ("noxium", "Noxium", ["Noxium Pro Lifetime"]),
    ("vaultaire", "Vaultaire", ["Vaultaire Pro Lifetime"]),
    ("obscura", "Obscura", ["Obscura Pro"]),
    ("pv-secret-photo-album", "PV – Secret Photo Album", ["PV Permenent Membership"]),
    ("privault", "Privault", ["Permanent Pro"]),
    ("calculator-lock", "Calculator Lock", ["Calculator Lock Pro (Lifetime)"]),
    ("maxvault", "MaxVault", ["Lifetime Premium"]),
    ("encamera", "Encamera", ["Limited Lifetime", "Lifetime"]),
]

YEARLY = [
    ("keepsafe", "Keepsafe", ["Keepsafe Yearly Premium"]),
    ("noxium", "Noxium", ["Noxium Pro Yearly"]),
    ("vaultaire", "Vaultaire", ["Vaultaire Pro Annual"]),
    ("obscura", "Obscura", ["Obscura Pro Yearly"]),
    ("encamera", "Encamera", ["Premium Yearly", "12 Months"]),
]

RATED = [  # the 17 rival apps in the best-of table
    ("private-photo-vault", "Private Photo Vault"), ("keepsafe", "Keepsafe"), ("privault", "Privault"),
    ("spv", "SPV"), ("secret-photo-album", "Secret Photo Album (SA)"), ("pv-secret-photo-album", "PV – Secret Photo Album"),
    ("calculator-hide-photos", "Calculator#"), ("secret-photo-vault", "Secret Photo Vault – Lock Photos"),
    ("safe-lock", "Safe Lock"), ("hide-it-pro", "Hide it Pro"), ("kyms", "KYMS"), ("maxvault", "MaxVault"),
    ("hiddenvault", "HiddenVault"), ("ente-photos", "Ente Photos"), ("encamera", "Encamera"),
    ("vaultaire", "Vaultaire"), ("obscura", "Obscura"),
]


def _checked(slugs, store):
    ds = sorted({data()[s]["listings"][store]["checked"] for s in slugs if listing(s, store) or
                 data().get(s, {}).get("listings", {}).get(store, {}).get("ratingCount") is not None})
    return ds


def _price_chart(t, lang, locales, defs, title, note_key):
    store = store_of(lang, locales)
    rows, missing = [], []
    for slug, name, names in defs:
        hit = iap_min(slug, store, names)
        if not hit:
            missing.append(name)
            continue
        v, iap = hit
        rows.append((name, iap, v, money(v, lang), slug == "noxium"))
    rows.sort(key=lambda r: r[2])
    used = [s for s, n, _ in defs if n not in missing]
    return dict(title=t(title), cols=(t("App"), t("Price")), rows=rows, log=False, store=store, used=used,
                missing=missing, note_key=note_key)


def chart_one_time(t, lang, locales):
    return _price_chart(t, lang, locales, ONE_TIME, "The cheapest one-time purchase in each vault app",
                        "One-time purchases, named as each developer lists them on its App Store page.")


def chart_yearly(t, lang, locales):
    return _price_chart(t, lang, locales, YEARLY, "What one year of each app's paid plan costs",
                        "Each app's yearly plan on its App Store page; where two are listed, the lower one.")


def chart_patterns(t, lang, locales):
    def at_most(n):
        return t("At most {n}").format(n=group(n, lang))
    rows = [
        (t("4-digit PIN"), "", 10 ** 4, group(10 ** 4, lang), False),
        (t("6-digit PIN"), "", 10 ** 6, group(10 ** 6, lang), False),
        (t("6 of 25 bolts, in order"), "", 127_512_000, at_most(127_512_000), True),
        (t("7 of 25 bolts, in order"), "", 2_422_728_000, at_most(2_422_728_000), True),
        (t("8 of 25 bolts, in order"), "", 43_609_104_000, at_most(43_609_104_000), True),
    ]
    return dict(title=t("Possible codes by lock type"), cols=(t("Lock"), t("Possible codes")), rows=rows,
                log=True, notes=[t("Simple arithmetic; pattern rows are upper limits, because not every sequence can be drawn as one line."),
                                 t("Bars use a logarithmic scale: each step to the right is ten times more codes.")])


def chart_ratings(t, lang, locales):
    rows = []
    for slug, name in RATED:
        l = data().get(slug, {}).get("listings", {}).get("us") or {}
        if l.get("ratingCount"):
            rows.append((name, "", l["ratingCount"], group(l["ratingCount"], lang), False))
    rows.sort(key=lambda r: -r[2])
    ds = sorted({data()[s]["listings"]["us"]["checked"] for s, _ in RATED if data().get(s, {}).get("listings", {}).get("us")})
    return dict(title=t("How many ratings each vault app has on the US App Store"), cols=(t("App"), t("Ratings")),
                rows=rows, log=False, dates=ds,
                notes=[t("Noxium is new and has no ratings yet, so it isn't in this chart.")],
                ratings_note=True)


CHARTS = {
    "one-time": chart_one_time,
    "yearly": chart_yearly,
    "patterns": chart_patterns,
    "ratings": chart_ratings,
}


# ---------- render ----------

def render(chart_id, lang, t, date_l, locales, facts=None):
    """facts: that language's Noxium facts ([[label, text], …]). Every Noxium price a chart uses must
    appear in them, so a chart can't show a Noxium price the rest of the site doesn't (check_content
    skips chart figures because their totals, like 3 × a yearly price, aren't facts themselves)."""
    if chart_id not in CHARTS:
        raise KeyError(chart_id)
    NOXIUM_USED.clear()
    c = CHARTS[chart_id](t, lang, locales)
    if facts is not None and NOXIUM_USED:
        text = " ".join(str(x) for row in facts for x in (row if isinstance(row, (list, tuple)) else [row]))
        known = set()
        for m in re.findall(r"\d[\d.,\u202f\u00a0]*\d|\d", text):
            try:
                known.add(round(num(m.replace("\u202f", "").replace("\u00a0", "")), 2))
            except ValueError:
                pass
        bad = sorted({v for v in NOXIUM_USED if round(v, 2) not in known})
        if bad:
            raise ValueError(f"Noxium price(s) {bad} from data/competitors.json aren't in the {lang} facts")
    rows = c["rows"]
    notes = list(c.get("notes", []))
    if "store" in c:
        store = c["store"]
        ds = sorted({data()[s]["listings"][store]["checked"] for s in c["used"]})
        when = date_l(ds[0], lang) if ds[0] == ds[-1] else t("{a} to {b}").format(a=date_l(ds[0], lang), b=date_l(ds[-1], lang))
        where = t("Source: each app's US App Store page, checked {date}.") if store == "us" else t("Source: each app's App Store page in this country, checked {date}.")
        notes.insert(0, t(c["note_key"]) + " " + where.format(date=when))
        if c["missing"]:
            notes.append(t("Not on sale in this country's App Store, or no matching purchase listed: {apps}.").format(apps=", ".join(c["missing"])))
    if c.get("ratings_note"):
        ds = c["dates"]
        when = date_l(ds[0], lang) if ds[0] == ds[-1] else t("{a} to {b}").format(a=date_l(ds[0], lang), b=date_l(ds[-1], lang))
        notes.insert(0, t("Source: each app's US App Store page, checked {date}.").format(date=when))
    if not rows:
        return ""
    top = max(r[2] for r in rows)
    if c["log"]:
        lo = 10 ** math.floor(math.log10(min(r[2] for r in rows)))
        span = math.log10(top) - math.log10(lo) or 1
        pct = lambda v: 6 + 94 * (math.log10(v) - math.log10(lo)) / span
    else:
        pct = lambda v: max(1.5, 100 * v / top)
    out = [f'<figure class="chart" id="chart-{esc(chart_id)}">',
           f'  <table class="chart-table">',
           f'    <caption>{esc(c["title"])}</caption>',
           f'    <thead><tr><th scope="col">{esc(c["cols"][0])}</th><th scope="col"><span class="sr-only">{esc(c["title"])}</span></th><th scope="col">{esc(c["cols"][1])}</th></tr></thead>',
           f'    <tbody>']
    for label, sub, value, text, nox in rows:
        cls = ' class="is-noxium"' if nox else ""
        sub_html = f"<small>{esc(sub)}</small>" if sub else ""
        out.append(f'      <tr{cls}><th scope="row">{esc(label)}{sub_html}</th>'
                   f'<td class="chart-bar" aria-hidden="true"><span style="width:{pct(value):.1f}%"></span></td>'
                   f'<td class="chart-num">{esc(text)}</td></tr>')
    out += ['    </tbody>', '  </table>']
    if notes:
        out.append('  <figcaption>' + " ".join(esc(n) for n in notes) + '</figcaption>')
    out.append('</figure>')
    return "\n".join(out)


# English strings that need a "ui" translation in every i18n/<lang>.json.
STRINGS = [
    "App", "Price", "Lock", "Possible codes", "Ratings", "At most {n}", "{a} to {b}",
    "4-digit PIN", "6-digit PIN", "6 of 25 bolts, in order", "7 of 25 bolts, in order", "8 of 25 bolts, in order",
    "Possible codes by lock type",
    "Simple arithmetic; pattern rows are upper limits, because not every sequence can be drawn as one line.",
    "Bars use a logarithmic scale: each step to the right is ten times more codes.",
    "The cheapest one-time purchase in each vault app",
    "One-time purchases, named as each developer lists them on its App Store page.",
    "What one year of each app's paid plan costs",
    "Each app's yearly plan on its App Store page; where two are listed, the lower one.",
    "How many ratings each vault app has on the US App Store",
    "Noxium is new and has no ratings yet, so it isn't in this chart.",
    "Source: each app's US App Store page, checked {date}.",
    "Source: each app's App Store page in this country, checked {date}.",
    "Not on sale in this country's App Store, or no matching purchase listed: {apps}.",
]


# Cost over three years: each app's yearly plan paid 3 times, against its one-time purchase.
# Only plans the developer names unambiguously (Private Photo Vault's purchases all share one name).
THREE_YEARS = {
    "keepsafe": ("Keepsafe", ["Keepsafe Yearly Premium"], ["Lifetime Of Keepsafe Premium"]),
    "vaultaire": ("Vaultaire", ["Vaultaire Pro Annual"], ["Vaultaire Pro Lifetime"]),
    "privault": ("Privault", ["Pro Service/Year"], ["Permanent Pro"]),
}


def chart_three_years(rival):
    def make(t, lang, locales):
        store = store_of(lang, locales)
        apps = [("noxium", "Noxium", ["Noxium Pro Yearly"], ["Noxium Pro Lifetime"]), (rival,) + THREE_YEARS[rival]]
        rows, used, missing = [], [], []
        for slug, name, yearly, once in apps:
            y, o = iap_min(slug, store, yearly), iap_min(slug, store, once)
            if not y and not o:
                missing.append(name)
                continue
            used.append(slug)
            if y:
                rows.append((name, t("Yearly plan, paid 3 times"), 3 * y[0], money(3 * y[0], lang), slug == "noxium"))
            if o:
                rows.append((name, t("One-time purchase"), o[0], money(o[0], lang), slug == "noxium"))
        return dict(title=t("What 3 years cost: {a} and {b}").format(a="Noxium", b=THREE_YEARS[rival][0]),
                    cols=(t("App"), t("Price")), rows=rows, log=False, store=store, used=used, missing=missing,
                    note_key="Prices as listed when checked; they can change, and taxes or introductory offers aren't counted.")
    return make


for _r in THREE_YEARS:
    CHARTS[f"three-years-{_r}"] = chart_three_years(_r)
STRINGS += ["Yearly plan, paid 3 times", "One-time purchase", "What 3 years cost: {a} and {b}",
            "Prices as listed when checked; they can change, and taxes or introductory offers aren't counted."]


# Where each chart sits: (English file, section id, how). "after-table" puts it after the section's
# first .data-table-wrap; "replace-table" swaps that table for the chart (same rows, plus bars).
# tools/place_charts.py applies this to the English page and every translation of it.
PLACEMENTS = {
    "patterns": ("features/pattern-lock.html", "strength", "replace-table"),
    "one-time": ("guides/photo-vault-no-subscription-no-ads.html", "one-time", "after-table"),
    "yearly": ("guides/keepsafe-alternatives.html", "price", "after-table"),
    "ratings": ("best-photo-vault-apps-iphone.html", "table", "after-table"),
    "three-years-keepsafe": ("compare/keepsafe.html", "glance", "after-table"),
    "three-years-vaultaire": ("compare/vaultaire.html", "glance", "after-table"),
    "three-years-privault": ("compare/privault.html", "glance", "after-table"),
}
