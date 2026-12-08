#!/usr/bin/env python3
"""Renders the 1200x630 Open Graph / X card image in the Prism look.

    python3 tools/og-image.py            # writes assets/og/noxium-og-prism.png

Needs Pillow and fontTools (with brotli) to read the self-hosted DM Sans:
    python3 -m pip install pillow fonttools brotli

The image is what X, iMessage, Slack and others show when a getnoxium.app link is shared.
site.json "defaultOgImage" points at it. When the design changes, write to a new file name
so caches (Cloudflare's 1-day /assets cache, X's card cache) pick up the new image.
"""
import io
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets/og/noxium-og-prism.png"
ICON = ROOT / "assets/noxium-icon-512.png"
DM_SANS = ROOT / "assets/fonts/dm-sans-latin-wght-normal.woff2"

W, H = 1200, 630
SCALE = 2  # draw at 2x, then downsample for smooth edges

# Prism tokens (design-system/prism/MASTER.md, styles.css :root)
BG = (245, 245, 247)
INK = (11, 11, 16)
MUTED = (85, 85, 106)
LINK = (0, 102, 204)
PURPLE = (175, 82, 222)
ORANGE = (255, 149, 0)
BLUE = (0, 122, 255)
YELLOW = (255, 204, 0)


def dm_sans(weight, size):
    font = TTFont(DM_SANS)
    font.flavor = None
    static = instancer.instantiateVariableFont(font, {"wght": weight, "opsz": 40})
    buf = io.BytesIO()
    static.save(buf)
    buf.seek(0)
    return ImageFont.truetype(buf, size * SCALE)


def s(v):
    return int(round(v * SCALE))


def draw_tracked(draw, xy, text, font, fill, tracking):
    """Draws text with letter spacing (tracking in em, negative = tighter)."""
    x, y = xy
    size = font.size
    for ch in text:
        draw.text((x, y), ch, font=font, fill=fill)
        x += font.getlength(ch) + tracking * size
    return x


def rounded_mask(size, radius):
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return mask


def main():
    img = Image.new("RGB", (s(W), s(H)), BG)
    d = ImageDraw.Draw(img)

    # Flat discs behind the glass panel.
    for cx, cy, r, c in [(150, 150, 170, PURPLE), (400, 500, 160, ORANGE), (460, 120, 90, BLUE), (110, 520, 80, YELLOW)]:
        d.ellipse((s(cx - r), s(cy - r), s(cx + r), s(cy + r)), fill=c)

    # Glass panel: blur what is behind it and tint it white.
    panel = (s(70), s(70), s(530), s(560))
    pw, ph = panel[2] - panel[0], panel[3] - panel[1]
    behind = img.crop(panel).filter(ImageFilter.GaussianBlur(s(28)))
    glass = Image.blend(behind, Image.new("RGB", behind.size, (255, 255, 255)), 0.55)
    img.paste(glass, panel[:2], rounded_mask((pw, ph), s(56)))
    d.rounded_rectangle(panel, radius=s(56), outline=(255, 255, 255), width=s(2))

    # App icon as a rounded tile on the glass.
    tile = s(330)
    icon = Image.open(ICON).convert("RGB").resize((tile, tile), Image.LANCZOS)
    ix, iy = panel[0] + (pw - tile) // 2, panel[1] + (ph - tile) // 2
    img.paste(icon, (ix, iy), rounded_mask((tile, tile), int(tile * 0.2237)))
    d.rounded_rectangle((ix, iy, ix + tile, iy + tile), radius=int(tile * 0.2237), outline=(225, 225, 232), width=s(1))

    # Words.
    x = s(600)
    title = dm_sans(700, 84)
    body = dm_sans(400, 27)
    small = dm_sans(500, 26)
    name = dm_sans(700, 30)

    # Wordmark: small icon + Noxium
    mark = s(40)
    img.paste(Image.open(ICON).convert("RGB").resize((mark, mark), Image.LANCZOS), (x, s(92)), rounded_mask((mark, mark), int(mark * 0.2237)))
    draw_tracked(d, (x + mark + s(12), s(93)), "Noxium", name, INK, -0.02)

    y = s(170)
    for line in ["Photos only", "you can see."]:
        draw_tracked(d, (x, y), line, title, INK, -0.03)
        y += s(84 * 0.98)

    y += s(44)
    for line in ["Encrypted on your iPhone.", "Backed up to your own iCloud.", "No ads. No accounts."]:
        d.text((x, y), line, font=body, fill=MUTED)
        y += s(27 * 1.45)

    d.text((x, s(522)), "getnoxium.app", font=small, fill=LINK)

    out = img.resize((W, H), Image.LANCZOS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    out.save(OUT, optimize=True)
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
