# Changelog

## 1.4.0 — 2026-12-08

From an audit of a multi-site network on the day the December 2026 spam update started, and the Search news of
4-8 December 2026 (spam update, Search Central Live notes on indexing).

### Rules
- New `sitewide-external-anchor` (links, warn): a followed link to another site that repeats with the same keyword
  anchor on nearly every crawled page (footer / template link), the pattern Google's link spam policy names. Skips
  nofollow / sponsored / ugc, the site's own hosts (AMP, mobile, hreflang, subdomains), profile and store platforms
  and credits whose anchor names the destination. Notes `rel="dofollow"`, which is not a rel value.
- Page facts: links carry their full `rel`; `alternates` lists the page's AMP / alternate addresses.

### Search Console
- `gsc inspect` no longer asks about a URL outside the property (AMP or mobile host, http variant, sibling
  domain): it prints "outside property" instead of an API error that reads like "not indexed". `inProperty()` is
  exported for jobs that walk sitemaps.

### Docs
- `gsc-loop.md`: inspect under the URL's own property; read the crawl date of the AMP part and of stored 5xx /
  noindex states; submitting does not get low-value pages indexed (Search Central Live, Dec 2026); manual actions
  and security issues checked monthly and after migrations (an old flag travels with the domain); what to do and
  what to hold during a spam or core update rollout.
- `false-positives.md`: stale AMP 404 in an inspection, "not indexed" from a failed inspection, a drop on the day
  of an outage, limits of `sitewide-external-anchor`.

## 1.3.1 — 2026-11-29

- Release fix: the SKILL.md front matter version was still 1.1.0, so the v1.3.0 release check stopped before npm.
  1.3.1 is the first published build with the changes below.

## 1.3.0 — 2026-11-29 (not published)

From the Google Search news of 10-29 November 2026 (November core update, Search ranking hub, new Search Central
docs on AI controls, 404s, sitemaps, referrers and crawlers).

### Search Console
- `gsc trend` and `gsc report` list the **Google Search Status Dashboard** events in the window (core / spam /
  Discover updates, crawling, indexing and serving incidents; public JSON at status.search.google.com) and mark the
  one that overlaps a detected drop. Open events (still rolling out, or pre-announced as Google now does from the
  December 2026 core update) are shown as open. If the dashboard cannot be read, the section says so and the rest of
  the report is unchanged.

### Rules
- `ai-bot-access`: when robots.txt blocks `Google-Extended`, the finding says what it does under Google's updated
  docs: Gemini training and Gemini-app grounding only. AI Overviews / AI Mode are the Search generative AI control in
  Search Console settings, not robots.txt.

### Docs
- `ai-search.md`: Google's AI controls (Google-Extended vs. the Search Console setting, training vs. grounding).
- `gsc-loop.md`: 404s in Search Console (normal, no crawl budget cost, when to act, no robots.txt block, no redirect
  to home), "crawled / discovered - currently not indexed" as a quality signal, the ranking hub and pre-announced
  updates, counting Google traffic by `Referer` and why logs show fewer visits than GSC.
- `false-positives.md`: "fix all the 404s", and Google's newly documented fetchers / special-case crawlers in logs.
- `.claude-plugin/plugin.json` version was left at 1.1.0 in 1.2.0; now in step.

## 1.2.0 — 2026-11-13

From an audit of a 1,300-page calculator site that came with an outside SEO report. The crawl was clean and the report
was mostly wrong; the real problem was a site-wide drop in Search Console that no existing command showed.

### Search Console
- `gsc trend`: daily clicks / impressions up to today (fresh data) with **cliff detection**: impressions under a quarter
  of the previous week's median from one day on. Prints the checks to make (manual actions, removals, inspection,
  logs, Bing). A one-day dip, a slow decline, a young site and the still-filling last day are not flagged.
- `gsc report` runs the same check and prints the warning on top: its 28-day sums looked healthy four days after the
  site had left the results.

### Rules
- `sitemap-empty` (warn): a sitemap file that answers 200 with no URL, with the index that lists it. Search Console
  reports it as "Empty sitemap". Not raised when the site has no sitemap URL at all (`sitemap-missing` covers that).

### Docs
- `gsc-loop.md`: "Site-wide drop" triage, in order. `false-positives.md`: outside "only N pages indexed" claims, your
  own crawl tripping the site's rate limiter, an empty child sitemap kept on purpose. SKILL.md: check every claim of a
  third-party report before acting.

## 1.1.1 — 2026-11-07

Three false alarms found on a multi-site run (bahis fleet), each with a regression test.

### Rules
- `title-missing`, `viewport-missing`, `lang-missing` skip `noindex` pages (affiliate `/go/` redirect stubs with an empty
  `<title>` were an *error* although search never renders them).
- `hidden-keyword-repetition` no longer counts the brand inside JSON-LD URLs and e-mail addresses (`@id`, `url`,
  `mailto:`): on a category page every node carries the domain, which read as "0× visible, 17× hidden".
- `schema-recommended-props` ignores `Comment.author` Person nodes (visitors have no `url`/`sameAs`; one article with
  20 comments produced 20 findings).
- `title-no-brand` takes the brand from the Organization name, or the first segment of a long WebSite name
  ("Brand — Guide: …"); "Registration | Brand" is no longer brandless.
- `schema-required-props` / `schema-recommended-props` skip Organization/Person nodes that are only `about`, `mentions`
  or `citation` references without an `@id` (a reviewed brand is not the publisher; it needs no url/logo).

## 1.1.0 — 2026-10-28

Gaps found by reading what SEOs reported on X in October 2026, each checked against the rules before landing.

### Search Console
- `gsc report`: **suspect queries** (very many impressions, ~0 clicks, page 1: rank trackers / scrapers, not people)
  are listed first and excluded from cannibalisation, striking distance and low-CTR lists, so a title is no longer
  "rewritten" for traffic that was never human. `--keep-suspects` disables the filter.
- `gsc sitemaps` is now a report: submitted sitemaps with errors/warnings and contents, plus **index children not
  submitted on their own** (submit each child so Page indexing can be filtered per section).
- Documented: Google's typical crawl/index timelines (recrawl ~30 days: check *last crawl* before judging a change),
  the Generative AI performance report (UI only, impressions only), performance-report delays, and that GSC
  attributes data to the canonical Google chose.

### Core Web Vitals
- New `scripts/cwv.mjs` / `zoro-seo-audit cwv <url> [--origin] [--form phone|desktop]`: CrUX field data (LCP, INP,
  CLS, FCP, TTFB p75, rating, good/needs-improvement/poor shares). Needs `CRUX_API_KEY` (free); `setup` and
  `doctor` know the key.

### Rules
- New `favicon-blocked` (warn): the icon, or a same-origin redirect hop on the way to it, is disallowed for
  Googlebot-Image/Googlebot in robots.txt (Google's favicon guidance: the redirect from the home page to the icon
  must be followable).
- New `hidden-keyword-repetition` (info): the title's main term repeated far more in JSON-LD / meta / Open Graph /
  alt text than in the visible copy (≥ 15 machine-side hits and ≥ 3× the visible count): over-optimisation that
  also hurts passage extraction.

### References
- `ai-search.md`: Cloudflare "Disallow AI Training" vs "Block" (Block can now cut Googlebot/Bingbot/Applebot off
  entirely), Bing AI Performance insights (Intents, Topics, Citation Share, Compare), ChatGPT links without UTM.
- `content-quality.md`: user-published / generated / interactive-tool pages named in Google's spam policies.
- `false-positives.md`: the two new rules and the Search Console data pitfalls.

## 1.0.0 — 2026-10-20

First public release.

### Install
- Claude Code plugin: `/plugin install zoro-seo-audit --marketplace selzerey/zoro-seo-audit`
- `npx zoro-seo-audit install` copies the skill for Claude Code (`~/.claude/skills`) and Codex (`~/.agents/skills`);
  `--project` installs into the current repository. Links and git clones are never overwritten.
- Works from a plain clone: no `npm install` (the HTML parser is bundled in `scripts/lib/vendor/`).
- Codex metadata (`agents/openai.yaml`); `SKILL.md` follows the Agent Skills specification.

### Command line
- `zoro-seo-audit <url>`, `gsc`, `bing`, `indexnow`, `google-auth`, `help` for every tool.
- `setup` wizard saves Search Console / Bing / IndexNow settings to `~/.config/zoro-seo-audit/.env`.
- `doctor` shows installs and which settings are found, never their values.

### Rules
- New `hreflang` category: hreflang-invalid, hreflang-conflict, hreflang-self-missing, hreflang-no-return,
  hreflang-target-bad.
- New `rate-limited`: `429 Too Many Requests` is retried (Retry-After honoured) and never reported as a broken link.
- Language packs for English, Turkish, German, French, Spanish, Italian, Portuguese, Dutch, Polish and Russian
  (AI clichés, sentence abbreviations, "not found" wording, legal-page slugs, past-tense context, bot checks);
  Unicode segmentation for every other language (CJK word counts, Japanese/Chinese sentences).

### Fixed
- Text was lower-cased with Turkish rules on every page, so English "In …" became "ın …" and some phrases were
  missed. Case folding now follows the page language.
- soft-404 missed titles such as "Error 404".

### Changed
- Reports are in English by default (`--lang tr` for Turkish).

## 0.1.0

Internal version: crawler, ~90 rules, Search Console / Bing / IndexNow scripts.
