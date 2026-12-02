# Vault: the website's look

The reference for every page on getnoxium.app. It replaced Nocturne (the serif, glass and card look) on 1 December 2026. Tokens live in `styles.css` (`:root` is Dark, `@media (prefers-color-scheme: light)` is Light; there is no theme toggle). Subpage components are in `pages.css`, the free tools in `assets/tools/tools.css`; both use only the tokens below.

Source: the "multi" style reference (a white, device-first page where soft black type frames one product). Mocks: the "Noxium redesign mocks" canvas, hero B.

## 1. The idea

An almost empty page and one object on it: the phone. The page is white in Light and black in Dark; type is one neo-grotesk set large with tight leading. The phone is the only thing with colour in it: the app's own dark screen and its red pattern. Sections are separated by space and hairlines, never by cards, boxes, shadows or labels.

The one thing a visitor should remember: *the phone between the words, and it opened when I drew on it.*

## 2. Colour

| Token | Dark (default) | Light | Use |
|---|---|---|---|
| `--bg` | `#050505` Vault Black | `#FFFFFF` Quiet White | Page |
| `--text` | `#FFFFFF` | `#050505` | Headings, links, icons |
| `--text-2` | `#F5F5F5` | `#151515` Graphite | Body copy |
| `--muted` | `#9A9A9A` Signal Grey (7.3:1) | `#6B6B6B` (5.3:1) | Secondary text, ledes, meta |
| `--line` | `#232325` | `#E9E9E9` Soft Edge | Hairlines, the only separators |
| `--panel` | `#141416` | `#F5F5F5` Dial White | The few blocks that earn a fill: Short answer, a tool's workspace, code, the Noxium column of a table |
| `--ink` / `--on-ink` | `#FFFFFF` / `#050505` | `#050505` / `#FFFFFF` | Primary button |
| `--safelight` | `#FF453A` | `#FF453A` | "Locked" dot, the wordmark's full stop, warning borders. Never a fill on the page |
| `--ok` | `#30D158` | `#2F6B4A` | "Unlocked", success |

Signal Grey (`#9A9A9A`) fails contrast on white, so in Light it is decoration only (bolt rings, cipher text). Grey text in Light is `#6B6B6B`.

### The phone (`.device`, and the decoy `.phone`)

| Token | Dark | Light | Use |
|---|---|---|---|
| `--device` | `#1B1B1D` Control Charcoal | `#050505` | Phone body. Lifts off a black page in Dark |
| `--device-rim` | `#48484A` | `#3A3A3C` | 1.5 px rim |
| `--screen` / `--screen-panel` / `--screen-line` | `#000` / `#1C1C1E` / `#2C2C2E` | same | The app's dark UI, in both modes |
| `--screen-text` / `--screen-muted` | `#FFF` / `#98989F` | same | |

Inside `.device-screen` and `.phone` the bolt tokens switch to the app's red (`--bolt-on: #FF453A`). Mini pads on the page (`.mpad`, the CTA card pattern) use page colours: white on Dark, black on Light.

## 3. Type

One typeface: **DM Sans** (variable, weights 400–600, optical size on), self-hosted in `assets/fonts/` and preloaded on every page (`dm-sans-latin-wght-normal.woff2`). DM Mono only for recovery words, cipher text and code. Instrument Serif only for the app's own wordmark inside phone mock-ups (`--font-wordmark-app`), because that is how the iOS app draws it.

| Role | Size | Weight | Tracking | Line height |
|---|---|---|---|---|
| Hero halves (`.hero-l`, `.hero-r`) | `clamp(48px, 5.6vw, 84px)`; stacked: 72 → 54 px | 400 | -0.025em | 1 |
| Display: decoy h2, `.final-title` | up to 68 / 120 px | 400 | -0.025 / -0.03em | 0.96–1 |
| Section title `.h2`, `.privacy-title` | `clamp(34px, 2.2vw + 18px, 48px)` | 400 | -0.02em | 1.06 |
| Page h1 (subpages) | `clamp(40px, 3.4vw + 18px, 68px)` | 400 | -0.025em | 1.02 |
| Prose h2 | 34 px | 400 | -0.025em | 1.12 |
| Card / item title (`.h3`, plan names, guide cards) | 22 px | 500 | -0.015em | 1.25 |
| Lede | 19–20 px | 400 | 0 | 1.5 |
| Body / prose | 17 / 18 px | 400 | 0 | 1.6–1.65 |
| Meta, captions, labels | 13–15 px | 400–500 | 0 | 1.4 |

- Three display moments only: the hero, the decoy headline and the final call to action. Every other section title is a quiet 48 px `.h2` with its lede stacked underneath, never floated beside it.
- Tighten line height, not tracking: DM Sans 400 collides below -0.03em at display sizes.
- Text floor: 14 px for anything a visitor reads (captions, table sub-labels, legends, sources).
- Never italic, never uppercase-tracked labels. `<em>` in a heading renders upright (the markup can stay).
- Japanese, Korean and Chinese headings keep `letter-spacing: 0`.
- `.eyebrow` (the "Guide · Hidden album" line on subpages) is a quiet sentence-case meta line in `--muted`, without its dot. Don't add new ones; the homepage has none.

## 4. Shape and space

- Radii: buttons, pills, nav CTA `999px`; inputs and recovery-word chips `12px`; the phone `64/53` design points (body/screen); cards `0`. `--r-card` and `--r-group` are `0`.
- No shadows on the page. The phone is the only thing with depth (Light only: a soft `0 28px 56px -18px` drop).
- Container `max-width: 1264px`, gutter 32 px (20 px at ≤ 760 px). The hero uses 1440 px.
- Sections: `160px` above (104 px on phones), nothing below; the next section's space does the separating. More space above a heading than below it.
- Header: a flat bar on `--bg`, 72 px (64 on phones), sticky; a hairline appears once the page scrolls (`body.scrolled`, set in `app.js`). The mobile menu drops down as a flat sheet with hairline rows.

## 5. Components

- **Buttons**: `.btn-ink` (filled, 52 px), `.btn-glass` / `.btn-outline` (outlined capsule; no glass on the page), `.btn-nav` (40 px). Inside the phone: `.btn-screen` (white) and `.btn-screen-ghost`.
- **Glass** (`.glass`) is only for chrome inside the phone (tab bar, unlocked card).
- **Lists instead of cards**: `.card`, guide cards, head-to-head comparisons and pricing plans start with a hairline and have no fill. Pricing plans sit side by side divided by a vertical hairline (stacked on phones).
- **Short answer** (`.answer`): the one block on a guide with a fill (`--panel`), square corners, full-bleed on phones.
- **CTA card** (`.cta-card`): text between two hairlines with the pattern drawn on the right (`--mini-pad`).
- **Callouts**: hairlines above and below. A warning (`.is-warn`) gets a full 1 px `--safelight` border and a 6% tint. Never a coloured bar down one side.
- **Tables**: hairline rows, sentence-case 13 px headers, the Noxium row or column on `--panel`. Wide tables scroll inside `.data-table-wrap` / `.table-wrapper`.
- **FAQ**: hairline rows, 19 px questions, a + that turns to ×. No numbers.

## 6. The hero

`index.html`, `.hero`. "Photos only [phone] you can see." The h1 is one heading (`<span class="hero-l">`, `<span class="hero-r">`, and the keyword line `.hero-kicker` "Private photo vault for iPhone"), laid out with a subgrid so its halves sit either side of the phone. Keep the h1 on one source line (llms-full.txt reads it).

- Desktop (> 1100 px): three columns `1fr 340px 1fr`. The phone starts 188 px from the top and is cropped by the hero's bottom hairline (`--crop-h`). Left of the phone: four plain facts. Right: keyword line, lede, App Store badge, QR, small print.
- ≤ 1100 px: one column. "Photos only", the phone (cropped, with a full-width hairline under it), "you can see.", keyword, lede and actions, facts.
- The phone is drawn in CSS. Everything inside is measured in `--u` (one 390th of the phone's width), so it scales with `--device-w`.
- It works: its lock screen is the bolt pad (`#hero-pad`, logic in `app.js`). Six or more bolts and the lock slides up to the library (`#vault`) with "That's the feeling." The demo button draws a pattern for you. The final CTA's mini pad repeats the pattern the visitor drew.

## 7. Motion

Still by default. The one authored moment is the unlock: the lock slides up (`.72s`, `--ease-settle`) and the library settles in. Bolts pop when lit and shake on a wrong pattern. Scroll reveals stay visible by default (see `styles.css`, Motion). Respect `prefers-reduced-motion`.

## 8. Don't

- Cards, boxes, shadows or coloured fills to separate content.
- Kickers or uppercase tracked labels above headings.
- Italic, serif or bold display type on the page.
- Colour on the page outside the phone, the Locked dot and warnings.
- Glass or blur outside the phone.
- A second typeface for "personality".
