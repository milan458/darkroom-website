"""Put <!-- build:chart-<id> --> markers into pages, as tools/charts.py PLACEMENTS says.

    python3 tools/place_charts.py            # English pages and every existing translation
    python3 tools/place_charts.py de/guides/keepsafe-alternatives.html ...   # only these files

Idempotent: a page that already has the marker is left alone. Then run tools/build.py.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from charts import PLACEMENTS  # noqa: E402

LANGS = [l for l in json.loads((ROOT / "site.json").read_text(encoding="utf-8"))["locales"] if l != "en"]
TABLE = re.compile(r'[ \t]*<div class="data-table-wrap"[^>]*>.*?</table>\s*</div>\n?', re.S)


def place(path, chart_id, section, how):
    text = path.read_text(encoding="utf-8")
    marker = f"<!-- build:chart-{chart_id} -->"
    if marker in text:
        return "has it"
    h2 = re.search(rf'<h2 id="{re.escape(section)}"[^>]*>', text)
    if not h2:
        return f"no section #{section}"
    nxt = re.search(r"<h2 ", text[h2.end():])
    end = h2.end() + (nxt.start() if nxt else len(text) - h2.end())
    t = TABLE.search(text, h2.end(), end)
    if not t:
        return f"no table in #{section}"
    indent = re.match(r"[ \t]*", t.group(0)).group(0)
    block = f"{indent}{marker}\n{indent}<!-- /build:chart-{chart_id} -->\n"
    new = block if how == "replace-table" else t.group(0) + block
    path.write_text(text[:t.start()] + new + text[t.end():], encoding="utf-8")
    return "placed"


def main(only):
    for chart_id, (en, section, how) in PLACEMENTS.items():
        for f in [en] + [f"{l}/{en}" for l in LANGS]:
            if only and f not in only:
                continue
            p = ROOT / f
            if p.exists():
                print(f"{f}: chart-{chart_id} {place(p, chart_id, section, how)}")


if __name__ == "__main__":
    main(set(sys.argv[1:]))
