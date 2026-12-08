# Search Console loop (weekly)

Ground truth is Search Console / Bing Webmaster data for the site itself. Scraped rank data is a hint only
(poisoned SERPs since Sep 2026, see false-positives.md).

## Every week
1. `node scripts/gsc.mjs report --site sc-domain:<domain> --days 28 --brand <brand,variants> --out gsc.md`
2. Read in this order:
   - **Suspect queries** (listed first, excluded from the rest): very many impressions, almost no clicks, page 1.
     That pattern is rank trackers / scrapers, not people (seen Oct 2026: hundreds of thousands of impressions,
     ~0 clicks, all gone the day Google tightened anti-scraping). Confirm in the GSC UI; do not "fix" the page's
     title for them. `--keep-suspects` disables the filter.
   - **Cannibalisation**: two+ pages share one query. Decide one target page per intent.
     - Same intent, weaker page has little unique value → merge content into target, 301 the weak URL, update
       internal links and sitemap.
     - Different intents (e.g. calculator vs. "how it is calculated" article) → sharpen titles/H1/intro so each answers
       its own intent; link the two to each other with descriptive anchors.
   - **Striking distance (pos. 4-20)**: cheapest wins. Answer the query in the first 2-3 sentences (a short summary box
     works), put the term in an H2, add 2-3 internal links from strong related pages, refresh facts/dates.
   - **Low CTR on page 1**: rewrite title/description for the query intent (number, year, concrete benefit). Do not
     clickbait; Google rewrites misleading titles.
3. Log decisions (date, page, change). Re-check the same queries 14 days later, not sooner.

## Monthly
- `node scripts/gsc.mjs zero --site ... --sitemap https://<domain>/sitemap.xml --days 90`
  Pages with 0 impressions in 90 days (and older than 90 days): improve, merge (301), or remove (410) and drop from
  sitemap. Keep seasonal pages and pages that serve users from navigation. Pruning dead weight helps crawl focus.
- `node scripts/gsc.mjs sitemaps --site ...`: errors, submitted vs. indexed (the indexed count lags; use URL inspection
  for truth), and index children not submitted on their own. Submit every major child sitemap (products, categories,
  articles, help) as well as the index: the Page indexing report can then be filtered per child ("Submitted pages
  only"), which is how you see whether "Crawled - currently not indexed" sits in products or in tag archives.
- `node scripts/cwv.mjs https://<domain>/ --origin` (needs `CRUX_API_KEY`): LCP / INP / CLS field data, the same
  numbers as the Core Web Vitals report. Page-level data exists only for pages with enough visitors.
- Bing: `node scripts/bing.mjs queries --site https://<domain>/` + `pages`. Bing feeds ChatGPT search and Copilot,
  so queries here show what AI assistants are asked. Check the AI Performance report in the Bing UI.

## Indexing checks
- `node scripts/gsc.mjs inspect --site ... <url> ...` → verdict, coverage, Google canonical, last crawl.
- **A change is not visible yet?** Look at *last crawl* before judging it. Google's own typical timelines (Search
  Central, Oct 2026): discovering a new page ~20 hours, recrawling an existing page ~30 days, a title update in
  results 1-2 days *after* the crawl, link signals minutes to 3 weeks, a site migration 1-3 months, recovery after a
  core update 3-6 months. The steps stack: an edit indexed in hours still waits for the next crawl.
- The **Live test** screen in the GSC UI always shows "Google-selected canonical" empty; that is normal. Use the
  "Google index" tab or the API for the real canonical.
- "Crawled - currently not indexed" on a young site is normal for weeks. Improve uniqueness and internal links; do
  not spam "Request indexing". On an established site Google (Mueller, Nov 2026) reads it as a quality signal for
  those pages or the site, not a crawl problem; "Discovered - currently not indexed" the same.
- **404s in the Page indexing report** (Search Central, Nov 2026): 404/410 for pages that no longer exist or never
  existed is normal, causes no manual action and does not hurt indexing or ranking. Unknown URLs (typos, URL-like
  strings Google extracted) can be left as 404. Known 404 URLs do not drain crawl budget (5xx and 429 do). Act only
  when a page was removed by mistake, moved (301 to the equivalent page), or an old URL still gets real visits.
  Remove deleted URLs from sitemaps; never block 404 URLs in robots.txt (Google must see the status to drop them);
  never redirect removed pages to the home page (soft 404). 410 gets recrawled less often; for indexing 404 = 410.
- **Inspect a URL under its own property.** URL Inspection answers only for URLs inside the property it is asked
  under (exact scheme + host for a URL-prefix property). A sitemap fetched from an AMP, mobile or old host usually
  redirects to the main host; inspecting those URLs under the alternate host's property returns an error, and
  automation that records an error as "not indexed" then resubmits healthy pages forever. `gsc inspect` refuses
  such a pair ("outside property"). In your own jobs keep only sitemap URLs that start with the property URL.
- **Read the crawl date of every part of an inspection.** The AMP part (`ampResult`) keeps its own
  `lastCrawlTime` and `ampUrl`: a "404" there can be months old and name an AMP host the page no longer links.
  The same holds for a stored "Server error (5xx)" or "Excluded by noindex": compare the crawl date with the day the
  page was fixed before treating it as a live problem. A page that got 5xx during an outage keeps that state until
  the next crawl; request indexing by hand for the few that matter (home pages).
- **Submitting does not get a page indexed.** Google (Search Central Live, Dec 2026) repeated that it cannot index
  every URL and prioritises by quality and unique value; "start small and do it well". Thousands of pages that stay
  "URL is unknown to Google" or "Discovered - currently not indexed" are not an Indexing API or sitemap problem.
  Fewer, better pages (noindex the rest and take them out of the sitemap) is the fix; a daily submission quota spent
  on them is wasted.
- Leaving a URL out of the sitemap does not keep it out of Google if it is linked from elsewhere: use noindex.
- New or truly changed URLs: IndexNow (Bing/Yandex) via `scripts/indexnow.mjs submit`; Google via sitemap lastmod.

## Site-wide drop (run `gsc trend` before anything else)
`node scripts/gsc.mjs trend --site sc-domain:example.com` prints the daily series with fresh data and flags a cliff:
impressions under a quarter of the previous week's median from one day on, for every day after it. `report` runs the
same check and puts the warning on top, because its lists are sums over 28 days and still look healthy a week after a
site has left the results.

A cliff is not a ranking change, and no on-page fix answers it. Work through this list, in order:
1. **Manual actions and Security issues** (Search Console → Security & Manual actions). There is no API for either;
   ask the owner to open both pages and read the exact wording. A manual action needs the cause fixed and a
   reconsideration request; nothing else lifts it.
2. **Removals** (Search Console → Removals): a temporary removal of the whole site or a prefix hides it for ~6 months.
3. **`gsc inspect`** on the home page, the top pages by clicks and a few pages per template. Read the coverage state
   and the last crawl date together: "Crawled - currently not indexed" on pages that had clicks last week, or "URL is
   unknown to Google" for URLs that were in the sitemap for a month, means Google dropped the pages, not that it could
   not fetch them. "Excluded by noindex", "Blocked by robots.txt" or a foreign Google-chosen canonical point at a
   deploy instead: find the commit of that day.
4. **What Googlebot was served** that day: CDN / server logs by user agent and status (a wave of 403 / 429 / 5xx, a
   challenge page, a maintenance page answering 200).
5. **Bing for the same days** (`bing.mjs`). Steady Bing traffic rules out an outage and a broken deploy: the cause is
   on Google's side (manual action, spam systems, a removal).
6. Only then quality: thin pages published in bulk on a young domain, many near-identical location pages, invented
   authors, doorway-like sections. See `content-quality.md`; do not guess which one it was, list the candidates and
   let the owner decide what to cut.

`trend` and `report` also list the Google Search Status Dashboard events in the window (core / spam / Discover
updates, crawling, indexing and serving incidents; status.search.google.com, public JSON) and mark the one that
overlaps the drop. A core update rolls out over ~2 weeks and moves rankings gradually; a fall to near zero in one day
during an update is still checked with the list above first. From the December 2026 core update on, Google
pre-announces updates on the Search ranking hub (developers.google.com/search/docs/ranking) and takes feedback per
update with a dedicated hashtag; that feedback is triage, not an appeal for one site.

Until the cause is known: do not rewrite titles, prune pages or request indexing from this period's numbers, and say
in the report that every list below the warning describes traffic the site no longer has.

## Manual actions and Security issues: look even when nothing dropped
Neither report has an API, and neither sends a second reminder. A "Deceptive pages" (social engineering) or malware
flag can sit unread for months, and it travels with the domain: a site moved to a new CMS or a bought domain keeps
it until a review is requested. Open both pages for every property once a month and after every migration, read the
message date, and check the same host in Google's Safe Browsing site status. Request a review only after the cause
is found and removed; a review sent without a fix is declined and the next one waits longer.

## During a spam or core update rollout
`gsc trend` and `gsc report` list the open update. While one is rolling out (a spam update takes about a week, a
core update two to three):
- Do the cheap risk fixes now: followed keyword links that repeat on every page (`sitewide-external-anchor`),
  paid or exchanged links without `rel="sponsored"` / `nofollow`, content hosted for someone else.
- Hold the structural work (mass noindex, merges, 301s) until the rollout ends, or the before / after numbers
  cannot be read. Write down the date of every change you do make.
- Spam updates target scaled pages without first-hand value and manipulative links (Dec 2026 was the fifth of the
  year). Recovery from a core update usually shows at the next core update or the one after, not within days.

## Young site expectations (first 3 months)
- Brand queries first, then long-tail. Blog/guide content usually earns impressions before tool pages.
- Don't judge pages before 7-14 days of data. Don't rewrite pages weekly; let changes settle.

## Data notes
- GSC data lags 2-3 days; the scripts end the window 3 days ago. The Performance report is sometimes delayed by
  several days (Oct 2026: 60+ hours); a flat line at the end of the window is the delay, not a drop.
- Search Console performance data is attributed to the **canonical** URL Google chose, so a wrong canonical moves
  a page's clicks to another URL in the report.
- Counting Google traffic outside Search Console (Search Central, Nov 2026): Google sends the origin only as
  `Referer` (`https://www.google.com/` or a local Google domain; Android app may send
  `android-app://com.google.android.googlequicksearchbox/...`), never the query. Images and Discover use the same
  values. The Referer is often blank (private mode, new tabs, privacy extensions), so logs and analytics count fewer
  Google visits than GSC clicks; a gap alone is not a tracking bug.
- The **Generative AI performance** report (AI Overviews + AI Mode impressions, by page, country and device) is in
  the GSC UI only; the API's `searchType` has no value for it and the impressions are already inside `web` totals.
- Query+page rows hide anonymised queries; totals from the page dimension are higher. Compare like with like.
- Position is an impression-weighted average; a page jumping between 3 and 30 averages ~15. Look at per-query rows.
