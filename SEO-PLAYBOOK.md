# Noxium SEO + AI visibility playbook

The operating manual for getnoxium.app. Goal: rank in Google and Bing for the questions people ask about hiding and moving private photos, get cited by AI answer engines (ChatGPT search, Perplexity, Google AI Overviews, Claude, Copilot), and turn that traffic into App Store installs.

Written 22 October 2026. Update the dates and the backlog table as you go.

---

## 0. How the site works (read once)

- **`site.json` is the source of truth.** Release mode, App Store ID, campaign token, the facts block, and every page's title, description and dates.
- **`python3 tools/build.py`** renders everything from it: meta tags, Open Graph/Twitter, JSON-LD, the shared header/footer, breadcrumbs, bylines, the facts block, the guide list, App Store links, `sitemap.xml`, `llms.txt` and `llms-full.txt`. Run it after any change. It warns about titles over 60 characters, descriptions over 155, and duplicates.
- **Never hand-edit** anything between `<!-- build:… -->` and `<!-- /build:… -->`, or `sitemap.xml` / `llms*.txt`. The build overwrites them.
- **Preview locally:** `python3 tools/serve.py` → http://localhost:4321 (clean URLs like on Cloudflare).
- **Positioning:** "Your photos never get lost, even on a new phone." The app was renamed from Darkroom to **Noxium** in October 2026, because "Darkroom" belongs to Bergen Co.'s photo editor (29k ratings) and couldn't rank. Noxium is unique, so we can now rank on the brand as well as on problems and questions. Use the entity phrase **"Noxium photo vault"** where the category isn't obvious. Keep the brand out of URLs and slugs until the trademark check is done.

---

## 1. Launch day: flip the site from waitlist to App Store

When Apple approves Noxium and you release it:

1. In `site.json` set:
   - `"release": "live"`
   - `"appStoreId": "<numeric Apple ID>"` (App Store Connect → App Information → Apple ID)
   - `"providerToken": "<pt>"` (App Store Connect → Analytics → Campaigns → "Generate campaign link"; the `pt=` number)
2. Run `python3 tools/build.py`.
3. Check locally: every "Join the Early Tester List" button now says "Download on the App Store" and links to `apps.apple.com/app/apple-store/id…?pt=…&ct=<page>-<button>&mt=8`; the waitlist card is hidden; the Smart App Banner meta is present.
4. Add the App Store URL to `organization.sameAs` in `site.json` if you want it listed twice (the build already adds it once when live). Rebuild.
5. Commit, push, deploy. Then `python3 tools/indexnow.py`.
6. When real ratings exist (aim for 10+), consider adding `aggregateRating` to the MobileApplication JSON-LD in `tools/build.py`. Never invent or estimate it.

To go back to waitlist mode: set `"release": "waitlist"` and rebuild. It round-trips cleanly.

Every CTA has its own campaign token (`ct`), e.g. `home-hero`, `g-hide-photos-body`, `compare-nav`. App Store Connect → Analytics → Sources → Campaigns then shows which pages and buttons drive installs.

---

## 1a. Moving from darkroom.buzz to getnoxium.app (do once, in this order)

The site moved to **https://getnoxium.app** when Darkroom was renamed Noxium (October 2026). `worker/index.js` sends every request for `darkroom.buzz`, `www.darkroom.buzz` and `www.getnoxium.app` to the same path on `getnoxium.app` with a 301, so links and rankings carry over. It only works once the domains are attached to this Worker:

1. **Register** `getnoxium.app` (Cloudflare Registrar puts it in your Cloudflare account automatically).
2. **Attach the domains:** Workers & Pages → `darkroom-website` → Settings → Domains & Routes → Add → Custom domain: add `getnoxium.app` and `www.getnoxium.app`. **Keep** `darkroom.buzz` and `www.darkroom.buzz` attached, or the redirect can't run.
3. **Deploy this branch**, then check: `curl -I https://darkroom.buzz/guides/` shows `301` and `location: https://getnoxium.app/guides/`; `curl -I https://getnoxium.app/` shows `200`.
4. **Google Search Console:** add `getnoxium.app` as a Domain property (DNS TXT), submit `https://getnoxium.app/sitemap.xml`, then in the **old** `darkroom.buzz` property open Settings → **Change of address** and pick `getnoxium.app`. Keep the old property verified.
5. **Bing Webmaster Tools:** add `getnoxium.app` (import from Search Console), submit the sitemap, then in the old site use **Site Move**.
6. **IndexNow:** `python3 tools/indexnow.py` (the key file deploys with the site, so it works on the new domain).
7. **Cloudflare bot settings** (section 2) apply per domain: repeat them for the `getnoxium.app` zone.
8. **Everywhere else:** App Store Connect URLs (section 2), the X/GitHub/AlternativeTo profiles (section 3), and the old GitHub Pages site.
9. **Keep `darkroom.buzz` registered and attached for at least 12 months** (ideally for good). If it lapses, the redirects stop and someone else can buy it.

---

## 2. One-time setup (dashboards)

### Google Search Console
1. https://search.google.com/search-console → Add property → **Domain** → `getnoxium.app`.
2. Verify with the DNS TXT record in Cloudflare (DNS → Records → Add TXT on `@`).
3. Sitemaps → submit `https://getnoxium.app/sitemap.xml` (the index) and each child: `sitemap-pages.xml`, `sitemap-guides.xml`, `sitemap-features.xml`, `sitemap-compare.xml`, `sitemap-free-tools.xml` (and `sitemap-scenarios.xml` once that hub is live). Indexing → Pages can then be filtered by sitemap, one template at a time.
4. URL Inspection → request indexing for `/`, `/best-photo-vault-apps-iphone`, `/guides/`, `/about`.

### Bing Webmaster Tools (ChatGPT search leans on Bing)
1. https://www.bing.com/webmasters → **Import from Google Search Console** (fastest), or add the site and verify by DNS.
2. Sitemaps → submit `https://getnoxium.app/sitemap.xml`.
3. IndexNow is already wired: the key file `/7d2d95383a4c423d99b6b0cb4c75ca88.txt` deploys with the site, and `python3 tools/indexnow.py` pings Bing, Yandex, Seznam, Naver and Yep. Run it after every publish. Bing → IndexNow shows the submissions.

### Cloudflare bot settings (important: these can silently block AI crawlers)
In the Cloudflare dashboard for getnoxium.app:
1. **AI Crawl Control** (or Security → Bots → "Block AI bots"): set to **allow** / do not block. If it's on, GPTBot, ClaudeBot, PerplexityBot and others get blocked no matter what robots.txt says.
2. **Managed robots.txt**: turn it **off**, so Cloudflare serves our `robots.txt` instead of its content-signals-only file. Then check https://getnoxium.app/robots.txt shows our file, with the `Sitemap:` line.
3. **Bot Fight Mode / Super Bot Fight Mode**: if on, make sure **verified bots are allowed**. Bot Fight Mode can challenge crawlers; turn it off if Search Console or Bing report crawl errors.
4. **Analytics**: the site uses Google Analytics (`gaMeasurementId` in `site.json`, added to every page by the build). If you add or remove an analytics tool, update the "This website" section of `/privacy` in the same change.
5. After deploy, check that repo-only files aren't served (they're listed in `.assetsignore`): `curl -I https://getnoxium.app/site.json` should return 404. New repo-only files must be added to `.assetsignore`, because the Worker serves the whole folder.

### App Store Connect URLs (after this branch is deployed)
- **Support URL:** `https://getnoxium.app/support`
- **Marketing URL:** `https://getnoxium.app/`
- **Privacy Policy URL:** `https://getnoxium.app/privacy` (App Privacy section, and in the description's last lines)
- Then point the redirect in `~/dev/darkroom-site` (old GitHub Pages site) at `https://getnoxium.app/` and push it, so old links land on the new site.

---

## 3. Off-site entity consistency

AI engines build their picture of Noxium from every place it's mentioned. Use the **same name and the same sentence** everywhere:

> **Noxium photo vault** — an iPhone and iPad app that hides photos, videos and notes behind a pattern only you know. Encrypted on your device, backed up to your own iCloud. No ads, no accounts.

| Where | What to do | Status |
|---|---|---|
| App Store | Name "Noxium: Private Photo Vault"; marketing URL getnoxium.app | ☐ |
| X profile | Name "Noxium photo vault", bio = the sentence above, link getnoxium.app | ☐ |
| GitHub | Profile/org README with the sentence and link; link from getnoxium.app/about once public | ☐ |
| AlternativeTo | Listed 6 December 2026: https://alternativeto.net/software/noxium-photo-vault/ (in `site.json` `app.sameAs`). Add it as an alternative on similar vault apps | ☑ |
| Product Hunt | Launched November 2026: https://www.producthunt.com/products/noxium-private-photo-vault (in `site.json` `app.sameAs`) | ☑ |
| YouTube | Channel "Noxium photo vault", created 11 December 2026: https://www.youtube.com/@noxium-vault (in `site.json` `app.sameAs`). Description = the sentence above; links getnoxium.app and the App Store. Shorts plan: project file `seo/youtube-shorts-plan.md` | ☑ |
| Reddit | Profile bio says you're the developer of Noxium photo vault | ☐ |
| Privacy Guides forum | Account bio, same | ☐ |

When something changes (pricing, features), change `site.json` facts first, rebuild, then update these.

---

## 4. Daily (15 minutes)

Answer **one** real question about hiding, locking, backing up or moving private photos.

- Where: r/iphone, r/ios, r/privacy, r/apple, Apple Support Community, Quora. Search "hidden album", "photo vault", "new iPhone photos missing", "keepsafe".
- How: answer the question fully in the reply itself. Most answers shouldn't mention Noxium at all.
- **Always disclose** when you mention Noxium: "I'm the developer of Noxium, a photo vault app, so I'm biased, but…".
- Link only when the link genuinely answers more than the reply can (usually a guide, not the homepage). Follow each subreddit's self-promotion rules.
- Note the exact question wording in the backlog (section 10). Real questions are the best guide topics.

### Automated: daily Search Console report

`tools/seo-daily.py` pulls Search Console data every morning through [gum](https://gumcli.dev) and writes a report. It runs on the Mac where gum is signed in; reports stay outside the repo (this repo is public).

- **Install once:** `python3 tools/seo-daily.py --install` (runs daily at 09:07; if the Mac is asleep, when it wakes). Test it right away: `launchctl kickstart gui/$(id -u)/app.getnoxium.seo-daily.getnoxium-app`.
- **Read it:** `~/seo-data/getnoxium-app/reports/latest.md` (one dated file per day next to it). A macOS notification shows the headline numbers.
- **What it shows:** clicks and impressions week over week; queries at positions 4–20 (the Thursday list in section 6); biggest movers; new queries; queries where two of our pages compete; any sitemap URL that isn't indexed.
- **If it fails** with `AUTH_REFRESH_FAILED` or `SCOPE_MISSING`: `gum auth login --scope https://www.googleapis.com/auth/webmasters.readonly`. If the sign-in expires every 7 days, the OAuth app in Google Cloud is still in Testing: publish it (Google Auth Platform → Audience → Publish app).
- **Stop it:** `python3 tools/seo-daily.py --uninstall`. Other sites: add `--site sc-domain:example.com --sitemap https://example.com/sitemap.xml` to both commands.

**Search Console data for the cloud runs.** The daily page and translation runs work in the cloud, where gum isn't signed in. With `--publish`, the Mac's daily report also pushes `getnoxium-app/summary.json` (impressions and positions per page and per query, striking-distance queries, competing pages, unindexed URLs, the pace rule) and `reports/latest.md` to the **private** repo `milan458/noxium-seo-data`. Raw data stays on the Mac. The cloud runs read it to translate the pages with the most impressions first and to see the real queries in a topic's cluster. Setup, once:

1. Create the private repo on GitHub: `milan458/noxium-seo-data`, Private, no README.
2. On the Mac: `cd ~/seo-data && git init -b main && git remote add origin https://github.com/milan458/noxium-seo-data.git`
3. `cd ~/dev/darkroom-website && python3 tools/seo-daily.py --publish` (the first push), then `python3 tools/seo-daily.py --install --publish` to keep it in the daily schedule.

Never point `--publish` at this website repo: it's public.

**Search Console data in a Google Sheet.** With `--sheet`, the Mac's daily run also appends Search Console numbers to a Google Sheet in Milan's Google account, so any Claude session with the Google Sheets connector can read them. Tabs: `daily` (whole site per day), `pages` (per page per day) and `queries` (per query per day), each with clicks, impressions, CTR and position. The first run creates the sheet and backfills the last 16 months; after that each run appends only the days whose data became final. Search Console drops data after 16 months; the sheet keeps it. The sheet's id is in `~/seo-data/getnoxium-app/sheet.json`. Setup, once:

1. Google Cloud (the project that owns gum's OAuth client): enable **Google Sheets API**.
2. `gum login --service searchconsole,sheets` (adds the Sheets permission to the existing sign-in).
3. `cd ~/dev/darkroom-website && python3 tools/seo-daily.py --sheet-only` (creates and backfills the sheet, prints its link), then `python3 tools/seo-daily.py --install --publish --sheet` to keep it in the daily schedule.

Act on the report weekly, not daily: positions move day to day, and a page change needs 1–4 weeks to show. Daily, just look for anything not indexed or a sudden drop.

### Daily publishing (30-day plan, from November 2026)

Goal: close the gap with Vaultaire (256 English pages, 33 languages) by publishing **2 pages a day** from `content-plan.json`, in `order`. Since 1 December the order puts keywords with measured US search volume (Semrush) first; each such topic carries `"volume"` and `"kd"` (Semrush keyword difficulty), checked 1 December 2026. Milan reviews every page; merging the day's PR publishes it.

**Pace history:** 4 pages a day from 13 November 2026. On 25 November Milan cut it to 1 a day: impressions fell to almost zero on 17–19 November, during Google's November 2026 core update (10–24 November) and right after the site grew from about 14 to about 60 English pages, plus about 150 translations, in 12 days. Search Console showed no manual action, no removals, and Googlebot could crawl the site. Go back to more than 1 a day only once impressions have recovered and most pages published 14 or more days ago are indexed. On 1 December Milan raised it to 2 a day (see below).

**27 November 2026: publishing paused and the site cut back.** Google had the homepage indexed and crawlable (URL Inspection: PASS, last crawl 25 November), yet the site no longer showed on page 1 for its own name, "noxium", so Google was holding back the whole site. 36 newer English pages plus all 168 translations were marked `"noindex": true` (in `site.json` and `i18n/*.json`). They stay on the site for visitors, but the build gives them `noindex`, leaves them out of the sitemap and hreflang, and doesn't count them as indexable. Kept: the original pages and every page with Search Console impressions from 26 October to 16 November. Check Search Console around 18 December (the Google Sheet "Search Console: getnoxium.app" has the daily numbers). Take `noindex` off a few pages at a time, best first, only once brand searches for "noxium" show the site again.

**From 28 November 2026: 1 new English page a day, hidden from Google.** Milan restarted the daily run at 1 page a day, every new page with `"noindex": true`. Translations paused.

**From 1 December 2026: 2 new English pages a day, open to Google.** A Semrush backlink check found that 270 of the site's 281 referring domains were spam (numbered `.xyz` and link-selling `.shop` domains), first seen 5–23 November, the same weeks impressions fell. Milan disavowed them (Search Console, URL-prefix property `https://getnoxium.app/`) and removed an unknown Search Console user. With that cause dealt with, Milan chose to: publish new pages without `noindex`; reopen hidden pages in batches (batch 1, 15 pages, on 1 December; batch 2 around 15 December if impressions hold); and publish 2 pages a day, taking the topics with measured search volume first. Translations stay paused, and keep `noindex`, until January. Don't add `noindex` to a new page, or remove it from a hidden one, outside these batches without asking Milan.

**2 December 2026: Japanese and Chinese (Traditional) reopened to Google.** Milan chose to release the ja and zh-hant translations (21 pages each, 42 in all): `"noindex"` is off them in `i18n/ja.json` and `i18n/zh-hant.json`, so they are back in the sitemap and hreflang. The other 6 languages (de, fr, es, pt-br, it, ko) keep `noindex`, and no new translations are made, until Milan says otherwise.

**3 December 2026: translations refreshed and reopened, page by page; charts added.** Milan asked for every translation to match the upgraded English (28–29 Nov) and to be findable. All 168 translations plus the comparisons from the open translation PRs are re-translated from the current English; a translated page loses `"noindex"` in the same change that brings it up to date (`"source"` equals the English `"updated"`), unless its English page is still `noindex` (then the translation keeps it too, e.g. /compare/privault). In de, fr, es, pt-br, it and ko a stale translation keeps `noindex` until it is refreshed; ja and zh-hant stayed open throughout. Charts (`tools/charts.py`, CLAUDE.md) went onto the pattern-lock, no-subscription, Keepsafe-alternatives and best-of pages and three comparisons, in every language, with each country's own App Store prices. Apple Support links in a translation point at that language's Apple locale (de-de, fr-ca, es-es, pt-br, it-it, ja-jp, ko-kr, zh-tw); Apple Platform Security stays English.

**7 December 2026: the last 30 hidden pages reopened.** After a full Semrush audit (343 pages, 7 December) found nothing new holding the site back, Milan chose to reopen every remaining hidden page: 22 English pages (8 guides, 6 features, 8 comparisons) and the 8 translations of /compare/privault. `"noindex"` is now off every page, so the sitemap lists 339 pages. New pages still go out without it.

**Free tools (from 1 December 2026): 13 browser tools, all live.** `/free-tools/` holds free privacy tools (metadata remover, HEIC to JPG, password generator and so on) that run entirely in the visitor's browser: no uploads, no network calls, libraries self-hosted in `assets/tools/vendor/` (licenses in its `NOTICE.txt`). Each tool is a page in `site.json` with `"type": "tool"`; a `"releaseOn"` date (India time) keeps a page a draft, out of the hub list and `llms.txt`, until that day. The tools were first scheduled 1 every 3 days; on 1 December Milan chose to release all of them that day, open to Google (no `noindex`), after each was tested in a browser at 375 px. New tools: copy `templates/tool.html`, give each its own `assets/tools/<slug>.js`, and test it in a browser before release. The passphrase word list (`assets/tools/vendor/eff-large-wordlist.js`) is built by `tools/make-eff-wordlist.js` from EFF's `eff_large_wordlist.txt`.

**The daily run** (a scheduled cloud task does this each morning; anyone can run it by hand):

1. `git switch main && git pull`, then a branch `pages/<YYYY-MM-DD>`.
2. Take the next 2 topics in `content-plan.json` with `"status": "todo"`, the lowest `order`. Skip a topic whose page already exists. A hub topic (`"hub": true`) only means "set the hub's `draft` to false" once 3 of its pages are live; it doesn't count as the day's page. Make each the best page on its topic: more original detail and better internal links than the pages ranking for it now.
3. For each topic, research before writing:
   - Google's "People also ask" questions and related searches for the `keyword` (web search).
   - The matching Vaultaire page (`"vaultaire"`): note what it covers. Cover more, answer better, never copy text or structure.
   - Apple Support for every iOS menu path (exact wording, current iOS).
   - `data/competitors.json` for any competitor fact. Run `python3 tools/appstore_facts.py <slug>` first if its `checked` date is older than 14 days.
   - For feature pages: `site.json` `facts` and the app code (milan458/darkroom) for in-app paths. If a needed fact isn't in `facts`, add it there first and say so in the PR.
4. Write from the template for the type (`templates/*.html`), add the page to `site.json` (title ≤ 60 with the keyword near the start, description ≤ 155, `keyword`, `cluster`, `published` and `updated` = today, `competitor` on comparisons, `sensitive` on sensitive scenarios). Don't add `"noindex"` (the 1 December rule above). `"expand"` topics improve the existing page instead, and bump its `updated`.
5. Link it in: 2–3 links in the text to related pages, and add a link to the new page from at least 2 existing pages (the build fills Related boxes from the cluster on its own).
6. `python3 tools/build.py` (no warnings) and `python3 tools/check_content.py <new and changed files>` (no errors). Check one new page at 375 px.
7. Set the topic to `"status": "in-review"`, commit, push, and open a PR titled "Pages for <date>" listing each page, its keyword, the Vaultaire page it answers, and anything Milan should check (new facts, sensitive pages, claims you couldn't verify). If the build printed "released today", list that free tool in the PR too.

**Milan's review** (about 15–20 minutes a page): read it on a phone; check every claim about Noxium; check one menu path against your iPhone; for comparisons, check the competitor is treated fairly; for sensitive scenarios, read the safety box and the help links first. Comment or edit on the PR, then merge. After merging, set the topics to `"live"` (the next daily run does it if you don't), request indexing for the new URLs in Search Console, and IndexNow runs on its own.

**Scenario safety protocol** (every page marked `"sensitive": true`; `check_content.py` enforces the first four):

- The "If you're in danger right now" callout comes first, with local emergency services and the right organization for the situation.
- At least 2 sources from established organizations: Apple's Personal Safety User Guide and Safety Check, NNEDV Safety Net (techsafety.org), Coalition Against Stalkerware, StopNCII.org, NCMEC Take It Down, EFF Surveillance Self-Defense, ACLU, and official government pages.
- No CTA card. Noxium appears only as one neutral option, or not at all.
- The page says it is general information, not legal advice.
- Where a step could alert someone monitoring the phone (changing a passcode, Safety Check, removing an app), say so before the step, as Apple's guide does.
- Never suggest deleting, altering or hiding evidence from police or a court. Suggest keeping copies safe instead.
- Anything about images of minors: point only to NCMEC Take It Down and the police. No other advice.
- Sensitive scenarios stay English-only until a native speaker can review translations.

**Pace rule:** the daily report (`~/seo-data/getnoxium-app/reports/latest.md`) shows which sitemap URLs aren't indexed. If more than 25% of pages published 14 or more days ago are still "Crawled" or "Discovered – currently not indexed", pause new pages and improve the weakest ones (more original detail, better internal links, merging near-duplicates) before going back to 1 a day. Google treats a fast flood of thin pages on a new domain as scaled content abuse; this rule is the brake.

**Translations** (restarted 3 December 2026; a refreshed page loses `noindex`, see Pace history): 8 languages, set in `site.json` `"locales"`: de, fr, es, pt-br, it, ja, ko, zh-hant. Translate an English page once it has been live 7 days, the strongest pages first (most impressions in the daily report, then comparisons and features). To translate one page into one language:

1. Copy the English file to `<lang>/<same path>` (e.g. `de/guides/what-is-a-decoy-vault.html`) and translate everything inside `<main>`: headings, the "Short answer" label, FAQ, captions, alt text. Leave the `build:` regions alone; the build fills them in that language. Keep links root-relative English paths (`/guides/…`): the build points them at the translated page when one exists.
2. Write for that market, not word for word. The title and description target the phrase people search there (check Google's suggestions in that language). Title ≤ 60 characters, description ≤ 155; for ja, ko and zh-hant ≤ 32 and ≤ 80.
3. Use `i18n/glossary.json` for Noxium's own words. Take Apple's names (Hidden album, Settings paths, privacy-label wording) from support.apple.com/<locale> and the localized App Store page, never from memory.
4. Prices: Noxium and competitor prices come from that country's App Store: `python3 tools/appstore_facts.py --country <store>` (the `store` code in `"locales"`). The first translated homepage or About page in a language adds `"facts"` to `i18n/<lang>.json` with those prices; `check_content.py` then checks every Noxium price on that language's pages.
5. Add the page to `i18n/<lang>.json` `"pages"` under its English path: `source` (the English page's `updated`), `title`, `description`, `headline`, `summary`, `crumb`, `keyword` (in that language), `published`, `updated`. Translate a section's hub once 3 of its pages exist in that language; a hub can set `allLabel` for its "All …" link when the language needs a different form.
6. `python3 tools/build.py` (no warnings) and `python3 tools/check_content.py <lang>/<file>` (no errors). When an English page changes after it was translated, the build prints a `note:`; re-translate the changed parts and update `source`.
7. The PR lists each page with a back-translation summary (what it says, in English, in 3–4 lines) so Milan can review languages he doesn't read. For ja, ko and zh-hant, have a native speaker spot-check the first ~10 pages.

Sensitive scenarios stay English-only (`check_content.py` blocks translated ones) until a native speaker can review them.

---

## 5. Weekly (about 4–5 hours)

While the 30-day plan runs, Monday's keyword pick and Tuesday–Wednesday's writing are replaced by the daily run above. Thursday's page improvements and Friday's link-earning action still apply.

| Day | Task | Time |
|---|---|---|
| **Monday** | Pick the next keyword from the backlog. Google it in a private window: note People Also Ask questions, what the top 5 results cover, and what they miss. Check Search Console for related queries. | 30 min |
| **Tuesday–Wednesday** | Write and publish one guide with `templates/guide.html` (checklist in section 9). | 2–3 h |
| **Thursday** | Improve one older page using Search Console (section 6). | 45 min |
| **Friday** | One action to earn a link (list below). | 45 min |

Friday link actions, rotate through:
- Submit/update AlternativeTo and Product Hunt listings.
- Show HN once the app is live: "Show HN: Noxium – encrypted photo vault for iPhone with a 5×5 bolt pattern lock". Be ready to answer crypto questions.
- Post in the Privacy Guides forum's community software section; be open about being the developer.
- Find "best photo vault apps" and "Keepsafe alternatives" articles (Google: `best photo vault app iphone 2026`, `keepsafe alternatives`). Email the writer a short, specific pitch: what's different (encrypted backup that restores, recovery phrase, Data Not Collected), a link to the comparison page, and an offer of a Pro code for testing.
- Answer a journalist request (Qwoted, Featured) about phone privacy.

---

## 6. Thursday: improve an older page with Search Console

1. Search Console → Performance → Pages. Pick a page with impressions but few clicks.
2. Click it → Queries. Look for queries at **positions 8–20**: Google already thinks the page is relevant.
3. Do one or more:
   - Rewrite the title (≤60) and description (≤155) in `site.json` to match the main query's wording.
   - Add a section or FAQ item that directly answers a query you don't cover yet. Answer in the first sentence.
   - Add an internal link to it from a related guide.
4. Update `"updated"` in `site.json`, rebuild, deploy, run `python3 tools/indexnow.py <path>`, and request indexing in URL Inspection.
5. Log the change (date, page, what changed) at the bottom of this file, so you can see what worked a month later.

---

## 7. Monthly (first Monday, about 1 hour)

1. **Search Console review:** queries and pages, last 28 days vs previous. Note the top 10 queries, any page at positions 8–20 (Thursday candidates), and pages that dropped.
2. **Refresh the comparison page** (`/best-photo-vault-apps-iphone`): re-run the App Store data pull (ratings, last update, privacy labels, prices) and update the table, the "Short answer" counts and `"updated"` in `site.json`. Also update the homepage summary table. Claude can do this: "Refresh the comparison data on getnoxium.app following SEO-PLAYBOOK.md section 7."
3. **AI visibility check:** in a private/logged-out window, ask ChatGPT (search on), Perplexity, Google (AI Overview), Claude and Copilot the questions below. For each, note whether getnoxium.app is cited, whether Noxium is mentioned, and which sites are cited instead. Log it in section 12.
   - How do I hide photos on my iPhone?
   - Is the iPhone Hidden album private?
   - How do I move a photo vault app to a new iPhone without losing photos?
   - What's the best photo vault app for iPhone?
   - What are good Keepsafe alternatives without an account?
   - What is a decoy vault?
   - Photo vault app without ads or subscription?
4. **Check `llms.txt`** still reads correctly: https://getnoxium.app/llms.txt.
5. **Update the backlog** statuses (section 10).

---

## 8. KPIs

| When | Measure | Target | Where |
|---|---|---|---|
| Week 4 | Pages indexed | All public pages in the sitemap | Search Console → Pages; Bing → Site Explorer |
| Week 4 | Impressions | Growing week over week; first guide queries appear | Search Console → Performance |
| Month 3 | Clicks on guides | 300+/month across guides | Search Console, filter page contains `/guides/` |
| Month 3 | AI citations | getnoxium.app cited for at least 2 of the 7 monthly questions | Section 12 log |
| Month 6 | Rankings | Top 10 for several guide keywords | Search Console → average position per query |
| Month 6 | Installs from the site | Steady campaign-link installs; know which pages drive them | App Store Connect → Analytics → Sources → Campaigns |

These are starting targets, not forecasts. Adjust them after month 1 with real data.

---

## 9. Checklist: publish a new guide

1. **Keyword:** pick it from the backlog (section 10). Write down the exact question and 3–5 People Also Ask questions.
2. **Copy the template:** `cp templates/guide.html guides/<slug>.html`. The slug describes the question, no brand name: `how-to-hide-videos-on-iphone`.
3. **Add it to `site.json` `pages`:** `type: "guide"`, `path: "/guides/<slug>"`, `ct` (short, e.g. `g-hide-videos`), `crumb`, `title` (≤60, the main query near the start), `headline`, `description` (≤155, answers the question), `summary`, `published`, `updated`, `image`, `keyword` (one per page; the build refuses duplicates) and `cluster`. Pages written outside the daily PR start with `"draft": true`.
4. **Write it** (1,200–2,000 words):
   - Short answer box: 2–3 sentences that stand alone. This is what gets quoted.
   - Every H2 is a question or a task; the answer is the first 1–2 sentences under it.
   - Exact menu paths in `<span class="path">`, numbered steps in `<ol class="steps">`.
   - Tables with explicit numbers and dates where things compare.
   - Facts about Apple features: link the support.apple.com source.
   - Mention Noxium only where it honestly fits, and say "which we make".
   - 2–3 internal links (other guides, the comparison page).
   - FAQ: 4–6 real People Also Ask questions. FAQPage JSON-LD is generated from it.
5. **Screenshots:** iOS screenshots from a real device on the current iOS, cropped to the relevant part, saved as JPEG ~560 px wide in `/assets/guides/`, with real alt text and `width`/`height` set.
6. **Build and check:** `python3 tools/build.py` (fix any warnings), then `python3 tools/check_content.py guides/<slug>.html` (fix any errors). Preview with `python3 tools/serve.py`.
7. **Review:** check every step on a real iPhone. Then set `"draft": false` and rebuild (adds it to the sitemap, llms.txt and the guides index, removes noindex).
8. **Internal links in:** link to the new guide from at least 2 existing pages (related lists, a sentence in a relevant guide).
9. **Deploy**, then `python3 tools/indexnow.py /guides/<slug>`.
10. **Google:** Search Console → URL Inspection → paste the URL → Request indexing.
11. **Update the backlog** status and add the guide to the Reddit/Quora answer bank.

---

## 10. Keyword backlog

Sources for new rows: Search Console queries, Google autocomplete and People Also Ask, competitor 1★ review themes (subscription/paywall 67 mentions, lost photos 47, video 40, backup/new phone 31, locked out 27, crashes 22, ads 17), and the questions you answer daily.

| # | Keyword / question | Intent | URL | Status |
|---|---|---|---|---|
| 1 | How to hide photos on iPhone (all methods, Hidden album limits) | How-to | /guides/how-to-hide-photos-on-iphone | Live 22 Oct 2026, check menu paths on a device |
| 2 | Is the iPhone Hidden album actually private? | Question | /guides/is-iphone-hidden-album-private | Live 22 Oct 2026, check menu paths on a device |
| 3 | How to move a private photo vault to a new iPhone without losing photos | How-to | /guides/move-photo-vault-to-new-iphone | Live 22 Oct 2026, check menu paths on a device |
| 4 | Private Photo Vault lost my photos: what to do | Problem | /guides/photo-vault-lost-photos | Live 22 Oct 2026, check menu paths on a device |
| 5 | Best photo vault apps for iPhone 2026 | Comparison | /best-photo-vault-apps-iphone | Live (refresh monthly) |
| 6 | Keepsafe alternatives with no account | Comparison | /guides/keepsafe-alternatives | Live 22 Oct 2026, check menu paths on a device |
| 7 | How to lock photos on iPhone with Face ID or a pattern | How-to | /guides/lock-photos-iphone-face-id | Live 22 Oct 2026, check menu paths on a device |
| 8 | What is a decoy vault | Definition | /guides/what-is-a-decoy-vault | Live 22 Oct 2026, check menu paths on a device |
| 9 | How to hide videos on iPhone | How-to | /guides/how-to-hide-videos-on-iphone | Live 22 Oct 2026, check menu paths on a device |
| 10 | Photo vault apps without subscriptions or ads | Comparison | /guides/photo-vault-no-subscription-no-ads | Live 22 Oct 2026, check menu paths on a device |
| 11 | Forgot photo vault password: what now | Problem | /guides/forgot-photo-vault-password | Live 22 Oct 2026, check menu paths on a device |
| 12 | How encrypted photo vaults work (Argon2id/AES-GCM in plain English) | Explainer | /guides/how-encrypted-photo-vaults-work | Live 22 Oct 2026, check menu paths on a device |
| 13 | Are photo vault apps safe? | Question | /guides/are-photo-vault-apps-safe | Live 22 Oct 2026, check menu paths on a device |
| 14 | How to hide photos on iPad | How-to | /guides/how-to-hide-photos-on-ipad | To do |
| 15 | Calculator vault apps: do they actually hide anything? | Question | /guides/calculator-vault-apps | To do |
| 16 | How to hide apps on iPhone (iOS 18+) | How-to | /guides/how-to-hide-apps-on-iphone | To do |
| 17 | Vaultaire vs Keepsafe (Search Console: 13 impressions, position 9.5, Oct 2026; 64 impressions, position 7.3 by 9 Nov, but Google shows /guides/keepsafe-alternatives for it) | Comparison | /guides/vaultaire-vs-keepsafe | Live 26 Oct 2026; internal links added 11 Nov 2026 |
| 18 | Photo vault recovery (recover deleted photos from a vault app, vault recovery photos; positions 60–86, split across two guides, Nov 2026) | Problem | /guides/photo-vault-lost-photos | Retitled 11 Nov 2026 |

Statuses: To do → Drafting → Draft, needs review → Live → Refreshed (date).

---

## 11. Writing rules (match the App Store voice)

- Short, plain sentences. "Photos only you can see." "Backed up. Still private."
- Specific and checkable: numbers, dates, menu paths, sources. No "military-grade", "bank-level", "best-in-class", "revolutionary".
- No fake social proof, no invented ratings or testimonials, no claims about competitors that aren't in their own listing or a dated source.
- Never copy competitor text or screenshots.
- Say what each option doesn't protect, including Noxium (see the honest threat model on the homepage).
- If a fact about Noxium changes, change it in `site.json` first.

---

## 12. Logs

### AI visibility (monthly)

| Date | Engine | Question | getnoxium.app cited? | Noxium mentioned? | Sites cited instead |
|---|---|---|---|---|---|
| | | | | | |

### Page changes (Thursday)

| Date | Page | Change | Result after 4 weeks |
|---|---|---|---|
| 2026-11-07 | /guides/keepsafe-alternatives | Before: 100 impressions, position ~9, 0 clicks; "vaultaire vs keepsafe" 58 impressions at 7.7 landing here. New description naming the apps, new "Is Vaultaire a good Keepsafe alternative?" section with a callout to /guides/vaultaire-vs-keepsafe (Google hasn't discovered that page yet), in-body link from /best-photo-vault-apps-iphone. | |
| 2026-11-11 | /guides/vaultaire-vs-keepsafe | Linked from the footer on every page, the homepage, the Keepsafe alternatives intro, the comparison page and the no-subscription guide (3 → 18 linking pages). Goal: Google shows this page, not /guides/keepsafe-alternatives, for "vaultaire vs keepsafe" (64 impr., pos. 7.3). | |
| 2026-11-11 | /guides/keepsafe-alternatives | Linked from the homepage and the comparison page. Target: "keepsafe alternative(s)" (39 impr., pos. 8.9–9.5) into the top 5. | |
| 2026-11-11 | /guides/photo-vault-lost-photos | Title → "Photo Vault Recovery: Find Lost or Deleted Vault Photos", description reworded; in-body link to the forgot-password guide. Target: "photo vault recovery" queries (pos. 60–86). | |
| 2026-11-11 | /guides/forgot-photo-vault-password | Title → "Forgot Your Photo Vault Password? Unlock and Recovery"; link to the lost-photos guide reads "how to recover photos a vault app lost". Keep "forgot vault password" (pos. 8). | |
| 2026-11-11 | /guides/are-photo-vault-apps-safe | Link to the encryption guide now reads "how photo vault apps work" (Google showed this page at pos. 40 for "how does vault app work"). | |
| 2026-11-11 | Related boxes | Added links to the weakly linked guides: hide videos (1 → 3 linking pages), lock with Face ID (2 → 5), decoy vault (3 → 6), no-subscription (3 → 5), safe (3 → 5). | |
| 2026-11-11 | worker/index.js | http://getnoxium.app now 301s to https (Google had indexed the http homepage separately). | |
| 2026-11-13 | content-plan.json | Comparisons (orders 6–14, with the /compare/ hub) moved ahead of the remaining features (now 15–22). Search Console (25 Oct – 10 Nov) shows comparison queries: "vaultaire vs keepsafe" 64 impr. pos. 7.3, "keepsafe alternative(s)" 40 impr. pos. ~9, "privault" 7 impr. pos. 6.3 with no page for it. | |
| 2026-11-13 | / (JSON-LD, llms.txt) | App name → "Private Photo Vault - Noxium", version 1.1, to match the App Store listing renamed on 13 Nov. Goal: "noxium" (132 impr., pos. 6.5) into the top 3. | |
| 2026-11-13 | /guides/keepsafe-alternatives | Title → "4 Keepsafe Alternatives With No Account or Email (2026)": a number, and the "email" worry people search with. Target: "keepsafe alternative(s)" (40 impr., pos. ~9) into the top 5, with a better click rate. | |
| 2026-12-01 | Backlinks | Semrush showed 281 referring domains, 270 of them spam (257 numbered .xyz, 13 link-selling .shop/.site/.online, plus rankvance.com with 138 links), first seen 5–23 Nov, during the impressions drop. Milan uploaded a disavow file (274 domains) for the URL-prefix property https://getnoxium.app/ and removed an unknown Search Console user. | Check referring domains in Semrush on 15 and 31 Dec. |
| 2026-12-01 | / (JSON-LD, llms.txt) | App name → "Decoy Photo Vault - Noxium", version 1.2, to match the App Store listing. Competitor `mentions` on comparison pages typed `Thing` (Semrush Site Audit flagged the `MobileApplication` nodes as markup errors). | |
| 2026-12-01 | 15 pages reopened to Google | Batch 1 of the noindex rollback (Milan, 1 Dec): hidden photos, Mac, SPV, Hide it Pro, KYMS, calculator vaults, calculator app, Hidden album vs vault, decoy vault, move in, full resolution, deleting the app, iCloud backup, Memories, EXIF viewer (from 16 Dec). Keywords retargeted to measured Semrush phrases: "how to find hidden photos on iphone" (4,400/mo), "how to see hidden photos on mac" (720), "how to lock photos on iphone" (880). | Batch 2 around 15 Dec if impressions hold. |
| 2026-12-02 | 42 translations reopened to Google | Milan released the Japanese and Chinese (Traditional) translations: 21 ja + 21 zh-hant pages lose `noindex`. Other languages stay hidden. Both sets were translated from English versions older than the 28–29 Nov upgrades. | Watch ja and zh-hant impressions in the sheet; Japanese queries showed on 27 Nov. |
| 2026-12-03 | Translations refreshed; noindex off per refreshed page; charts | All translations re-translated from the upgraded English; each refreshed page (unless its English page is hidden) reopens to Google. Charts with local App Store prices on 7 English pages and their translations. | Watch impressions per language in the sheet from mid-December. |

---

## 13. Screenshots needed for the guides

The App Store screenshots in `~/dev/darkroom/AppStore/screenshots/iphone/` are reused for Noxium shots (`/assets/guides/noxium-*.jpg`). These iOS screenshots still need to be taken on a real iPhone running iOS 26 (they're marked `SCREENSHOT TODO` in the HTML):

| File | Shows | Guide |
|---|---|---|
| `ios-photos-hide-menu.jpg` | Photos: touch-and-hold menu on a photo, "Hide" visible | How to hide photos |
| `ios-settings-photos.jpg` | Settings › Apps › Photos: "Use Face ID" and "Show Hidden Album" | How to hide photos |
| `ios-hidden-album-locked.jpg` | Collections › Utilities with the Hidden album locked | Hidden album private? |
| `noxium-restore.jpg` | Noxium "Restore your vault" screen on a new iPhone | Move to a new iPhone |
| (optional) `ios-require-face-id.jpg` | Touch-and-hold on the Photos icon showing "Require Face ID" | How to hide photos |
| (optional) `ios-notes-lock.jpg` | A note with a photo and the Lock option | How to hide photos |

Use sample photos only. Crop out the status bar if it shows personal info.
