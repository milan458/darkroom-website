# getnoxium.app

Static marketing site for Noxium, an encrypted iPhone/iPad photo vault (app repo: `~/dev/darkroom`). Plain HTML/CSS/JS, no framework. Deployed from GitHub as a Cloudflare Worker serving the repo folder as static assets (`wrangler.jsonc`). Everything in the folder is public unless it's listed in `.assetsignore`, so add new repo-only files there. Fonts are self-hosted in `assets/fonts/`; don't add Google Fonts. The only third-party script is the Google Analytics tag, added to every page by the build from `site.json` `gaMeasurementId` (the privacy page's website section describes it). Don't add others without updating `/privacy`.

## Ground rules
- **Never push, merge or deploy without asking Milan.** Work on a branch, commit in small logical commits.
- Read `SEO-PLAYBOOK.md` before SEO or content work. It has the daily publishing run, the safety protocol for sensitive pages, the publish-a-page checklist and the keyword backlog.
- New pages arrive in one PR per day ("Pages for <date>", from `content-plan.json`). That PR is Milan's review: pages in it are written to go live (`"draft": false`) when he merges it. Never merge it yourself.

## How the site is built
- `site.json` is the source of truth: release mode (`waitlist` / `live`), App Store ID, campaign token, the facts block, and every page's title, description, dates and draft flag.
- After any change run `python3 tools/build.py`. It fills the `<!-- build:NAME -->…<!-- /build:NAME -->` regions (meta, jsonld, header, footer, breadcrumbs, byline, facts, status, guide-list), rewrites every `<a data-cta="…">` to the waitlist or an App Store campaign link (`ct` = page `ct` + button name), toggles `data-release-only` blocks, and writes `sitemap.xml`, `llms.txt`, `llms-full.txt`. Never hand-edit those regions or generated files.
- The build must finish with no warnings: titles ≤ 60 characters, descriptions ≤ 155, no duplicates.
- Preview: `python3 tools/serve.py` (clean URLs, like Cloudflare: `/about` → `about.html`).
- Sections: `site.json` `"sections"` maps each content type to its hub: `guide` → `/guides/`, `feature` → `/features/`, `compare` → `/compare/`, `scenario` → `/scenarios/`, `tool` → `/free-tools/` (the repo folder `tools/` holds build scripts and isn't published). Breadcrumbs, JSON-LD, hub lists (`build:list`) and `llms.txt` follow the section. A hub stays `"draft": true` until it lists 3 published pages.
- `"noindex": true` on a page (in `site.json`, or a translation's entry in `i18n/<lang>.json`) keeps it published for visitors but out of Google: robots `noindex`, no hreflang, not in the sitemap. Since 27 November 2026, newer English pages and all translations carry it (see `SEO-PLAYBOOK.md`, Pace history). From 1 December they reopen in batches Milan approves, and new pages from the daily run (2 a day) go out without it. Don't add or remove it outside those batches without asking Milan. Translations are paused (`SEO-PLAYBOOK.md`, Daily publishing). Since 2 December, the ja and zh-hant translations are open to Google; the other 6 languages keep `noindex`.
- `"releaseOn": "YYYY-MM-DD"` on a page schedules it: the build keeps it a draft (out of hub lists, `llms.txt` and the sitemap) until that date in India time, then publishes it. `NOXIUM_TODAY=YYYY-MM-DD` overrides the date for a test build. All 13 free tools went live on 1 December 2026 (`SEO-PLAYBOOK.md`, Free tools).
- Free tools (`/free-tools/`) run only in the browser: no fetch or uploads, libraries self-hosted in `assets/tools/vendor/` with their licenses in `NOTICE.txt`. Shared code is `assets/tools/tool-kit.js` and `tools.css`.
- Every content page has one target `"keyword"` (the build refuses two pages with the same one) and a `"cluster"`. The `build:related` box lists the page's `"related"` paths, then pages from its cluster, then the hub. Don't hand-write Related boxes.
- New pages: copy `templates/guide.html`, `feature.html`, `compare.html` or `scenario.html`, add the page to `site.json`, build, then run `python3 tools/check_content.py <file>`. It must pass with no errors.
- Competitor facts come from `data/competitors.json` (`python3 tools/appstore_facts.py <slug>` refreshes them, with the date). `data/`, `content-plan.json` and `i18n/` are repo-only (`.assetsignore`).
- URLs have no `.html` and no brand name in the slug. Links between pages are root-relative (`/guides/…`).
- Languages: `site.json` `"locales"` lists English (root) and 8 translations under `/de/`, `/fr/`, `/es/`, `/pt-br/`, `/it/`, `/ja/`, `/ko/`, `/zh-hant/` (Traditional Chinese, Taiwan and Hong Kong). A translated page is `<lang>/<English file>` plus an entry in `i18n/<lang>.json` `"pages"` (translated title, description, headline, summary, crumb, keyword, dates, and `"source"`: the English `"updated"` date it was translated from). The build adds hreflang links, `<html lang>`, translated header/footer/byline/dates (`"ui"`, `"dateFormat"`), the footer language list, sitemap alternates, and points body links at translated pages where they exist. Header and footer text in `partials/` is written as `{{t:English text}}`; add new strings there that way and translate them in every `i18n/*.json`. Follow `SEO-PLAYBOOK.md`, Translations.
- After publishing: the IndexNow GitHub Action pings Bing and the other IndexNow engines for changed pages once Cloudflare has deployed them. `python3 tools/indexnow.py <path>` does it by hand.

## Design
- Follow `design-system/vault/MASTER.md` (Vault: a white or black page, one typeface, and the phone as the only object with colour). Tokens live in `styles.css` (`:root` is Dark, `@media (prefers-color-scheme: light)` is Light; there is no theme toggle). Subpage components are in `pages.css` and use only those tokens. No cards, shadows or uppercase kickers: sections are separated by space and hairlines.
- DM Sans (self-hosted, variable 400–600) for everything, titles at weight 400 with tight tracking, never italic; DM Mono only for recovery words, cipher text and code; Instrument Serif only for the app's wordmark inside phone mock-ups.
- Mobile-first: test at 375 px, no horizontal page scroll; wide tables scroll inside `.data-table-wrap`.
- Inline SVG icons with `aria-hidden="true"`, never emoji as icons. One `<h1>` per page, no skipped heading levels.

## Content and voice
- Match the App Store voice: short, plain sentences ("Photos only you can see."). Specific numbers, dates and menu paths.
- **No unverifiable claims**: no invented testimonials, ratings, user counts, audits or performance numbers. No `aggregateRating` until real App Store ratings exist.
- Facts about Noxium come from `site.json` `facts` (also mirrored in `llms.txt` and JSON-LD). If the app changes, update `site.json` first. Check claims against the app code in `~/dev/darkroom` when unsure (e.g. the free tier is in `App/Core/AppEnvironment.swift`).
- Competitor statements must be factual, dated and sourced (their App Store listing or a cited page). Never copy competitor text or screenshots.
- Guides: direct answer in the first 1–2 sentences under every heading, a "Short answer" box, steps, FAQ (3+), 2–3 internal links in the text, a named author and dates (from `site.json`), and Noxium mentioned only where it honestly fits ("which we make").
- Feature pages: every claim matches `site.json` `facts` or the app code, and each page says what the feature doesn't protect. Comparison pages: fair (strengths first), dated, sourced, with a Sources list. Scenario pages marked `"sensitive": true` follow the safety protocol in `SEO-PLAYBOOK.md` (danger callout first, established organizations only, no legal advice, no CTA card); `check_content.py` enforces it.
- Use "Noxium photo vault" as the entity phrase. The app was called Darkroom until October 2026; "Darkroom" alone is Bergen Co.'s unrelated photo editor, so don't use the old name except to explain the rename.

## Launch switch
Set `"release": "live"`, `"appStoreId"` and `"providerToken"` in `site.json`, then build. Details: `SEO-PLAYBOOK.md` section 1.
