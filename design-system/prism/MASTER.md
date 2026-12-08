# Prism: the website's look

Prism is the look of the Noxium app from version 2.0, and of getnoxium.app. A near-white page, bold flat colour, and glass on top of it. It replaced Vault (`design-system/vault/MASTER.md`, kept for history) in December 2026.

## The idea
- Colour is flat. It appears as discs (plain circles) behind glass, and as full-width colour fields. No gradients on the page, no glows, no blurred blobs.
- Glass lies on colour. A glass panel over a white page is just a white box, so every glass panel has a disc or a field behind it.
- The 5×5 plate of bolts is the brand. Bolts are glass beads; a drawn pattern lights them in the spectrum, red at the bottom left to purple at the top right.
- The logo is the app icon taken apart: the spectrum underneath, the glass on top, the pattern lying on the glass.
- No phone frames and no app screenshots on the home page. The page shows the ideas (the plate, the slab over the photos, the two patterns) and not pictures of screens.

## Tokens (`styles.css`, `:root`)
- Page `--bg` #F5F5F7, ink `--text` #0B0B10, body `--text-2`, secondary `--muted` #55556A, tiles `--panel` white, hairlines `--line`.
- Links `--link` #0066CC (5:1 on the page). Fills and focus rings `--accent` #0071E3.
- Spectrum: `--red` #FF3B30, `--orange` #FF9500, `--yellow` #FFCC00, `--green` #34C759, `--blue` #007AFF, `--purple` #AF52DE, plus `--pink` #FF2D55, `--teal` #30B0C7, `--indigo` #5856D6. Red also means locked or destructive; don't use it for selection.
- Light is the default. Dark follows the device: a black page, the same colours, dark glass. There is no theme toggle.
- A colour field looks the same in Light and Dark. Put `.on-color` on it so text and glass use the Light tokens. Ink text on orange, yellow, green, teal and pink; white text only on indigo and blue, at large sizes or inside glass.

## Type
- System SF Pro (`--font-sans`), with self-hosted DM Sans as the fallback where SF isn't installed. No web font is preloaded.
- Titles are weight 700 with tight tracking (`--track-display` -.045em, line-height about .96) and they are big: up to 104 px in the hero, 84 px for section titles, 200 px for the closing line. Never italic.
- Body 17 px, line-height 1.5. Mono (`--font-mono`) only for recovery words, cipher text and code.
- No uppercase kickers. PRO is the one all-caps label.

## Glass
- `.glass` blurs what is behind it. It is costly, so a page has only a few: on the home page the nav, the hero plate, the slab over the photos and the big number.
- `.glass-flat` is a translucent tint with no blur: cards over discs.
- `.glass-white` is a whiter tint for panels on a colour field.
- All three fall back to a solid tile when the device asks for reduced transparency.
- Radii are large: 28 to 56 px on panels, capsules for buttons and the nav.

## Components
- Header: a floating glass capsule with the app icon, centred, sticky. On phones it spans the width and the menu opens a glass sheet.
- Buttons: `.btn-ink` (solid ink capsule) for the main action, `.btn-outline` / `.btn-glass` (glass capsule) for the second.
- Tiles: `.card`, FAQ rows, tables and step lists are white rounded tiles on the page, with no shadows.
- `.disc`: a flat circle placed with `--x`, `--y`, `--s` and `--c`. Keep discs behind glass panels, not under headings or body text.
- `.mpad` / `.pad`: the 5×5 plate. `.gem`: one coloured bead used as a mark.
- Subpages (`pages.css`): each section has a colour, set by the build as `body[data-section]`: features blue, guides green, comparisons orange, free tools purple, scenarios teal, everything else indigo. The page header is a field of that colour with three flat circles, and the Short answer sits on glass over it (beside the title from 1100 px). Below it the reading column stays on the page: contents and Related on glass on the left, steps, callouts, tables, charts and stats on white tiles, step numbers and list marks as spectrum beads. The CTA card is an indigo field with the plate on glass. Free tools sit on a glass panel over an indigo field (`tools.css`).
- Charts: grey bars; Noxium's rows take the section colour.

## Rules
- Mobile-first: test at 375 px, no horizontal page scroll; wide tables scroll inside their tile.
- No continuous animation. Motion is scroll reveals and the plate's own feedback, all off under reduced motion.
- Text never sits on a disc edge where it would cross two colours at small sizes; move the disc.
- Inline SVG icons with `aria-hidden="true"`, never emoji. One `<h1>` per page, no skipped heading levels.
