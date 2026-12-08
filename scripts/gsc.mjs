#!/usr/bin/env node
// Search Console loop. Usage:
//   node scripts/gsc.mjs sites
//   node scripts/gsc.mjs report    --site sc-domain:example.com [--days 28] [--brand name1,name2] [--min 50] [--keep-suspects] [--out file.md]
//   node scripts/gsc.mjs inspect   --site sc-domain:example.com <url> [<url> ...]
//   node scripts/gsc.mjs sitemaps  --site sc-domain:example.com      (also lists index children not submitted on their own)
//   node scripts/gsc.mjs trend     --site sc-domain:example.com [--days 28]     (daily series, fresh data; flags a site-wide drop; lists Google updates in the window)
//   node scripts/gsc.mjs zero      --site sc-domain:example.com --sitemap https://example.com/sitemap.xml [--days 90]
// GSC_SITE in env replaces --site. Data lags ~2-3 days; the window ends 3 days ago.
import fs from "node:fs";
import { isMain, parseArgs, usageOf } from "./lib/args.mjs";
import { parseSitemap } from "./lib/crawl.mjs";
import { readSitemaps } from "./lib/crawl.mjs";
import { fetchChain } from "./lib/fetch.mjs";
import { loadEnv } from "./lib/env.mjs";
import { googleClient } from "./lib/google.mjs";
import { cannibalisation, cliff, inProperty, statusEvents, lowCtr, strikingDistance, subtractQueries, suspectQueries, unsubmittedChildren, urlVariants, withoutQueries, zeroImpression } from "./lib/gsc-analysis.mjs";

const API = "https://www.googleapis.com/webmasters/v3";
const day = (offset) => new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10);

async function query(g, site, days, dimensions, rowLimit = 25000) {
  const rows = [];
  for (let startRow = 0; ; startRow += rowLimit) {
    const r = await g("POST", `${API}/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
      startDate: day(days + 3),
      endDate: day(3),
      dimensions,
      rowLimit,
      startRow,
      dataState: "final",
    });
    rows.push(...(r?.rows ?? []));
    if (!r?.rows || r.rows.length < rowLimit || rows.length >= 100000) return rows;
  }
}

/** Daily clicks / impressions up to today (`dataState: "all"` includes the still-filling last days). */
async function daily(g, site, days) {
  const r = await g("POST", `${API}/sites/${encodeURIComponent(site)}/searchAnalytics/query`, { startDate: day(days), endDate: day(0), dimensions: ["date"], dataState: "all" });
  const got = new Map((r?.rows ?? []).map((x) => [x.keys[0], x]));
  // A day with no row at all is a day with zero impressions, not a missing day (except the last ones, still empty).
  const out = [];
  for (let o = days; o >= 0; o--) out.push({ date: day(o), clicks: got.get(day(o))?.clicks ?? 0, impressions: got.get(day(o))?.impressions ?? 0, present: got.has(day(o)) });
  while (out.length && !out.at(-1).present) out.pop();
  return out;
}

const CLIFF_NOTE = (c) =>
  [
    `**Site-wide drop on ${c.date}:** impressions fell from a median of ${c.before}/day to ${c.after}/day (${(c.ratio * 100).toFixed(1)}%) and stayed there.`,
    "A drop of this shape on one day is not a ranking change. Check, in this order: (1) Search Console → Security & Manual actions → Manual actions and Security issues (UI only, no API);",
    "(2) Removals (a site-wide temporary removal); (3) `gsc inspect` on the home page and the top pages (noindex, robots, canonical, 'URL is unknown to Google');",
    "(4) server / CDN logs for what Googlebot was served that day; (5) Bing for the same days (`bing.mjs`): if Bing is steady, the cause is on Google's side, not an outage.",
    "Do not rewrite titles or prune pages from this period's numbers until the cause is known.",
  ].join("\n");

// Google Search Status Dashboard: ranking updates and crawl/index/serving incidents. Public JSON, no key. A failed
// fetch only drops the section (the report must not depend on it).
const STATUS = "https://status.search.google.com/incidents.json";
async function googleEvents() {
  try {
    const r = await fetch(STATUS, { signal: AbortSignal.timeout(10000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

const EVENTS_NOTE = (events, cliffDate) => {
  if (events === null) return ["_Google Search Status Dashboard could not be read; check status.search.google.com by hand._", ""];
  if (!events.length) return ["No Google ranking update or Search incident on the status dashboard in this window.", ""];
  const lines = ["## Google Search updates and incidents in this window (status.search.google.com)", ""];
  for (const e of events)
    lines.push(`- ${e.begin} → ${e.open ? "open (rolling out or pre-announced)" : e.end}: **${e.name}** (${e.service})${e.nearDrop ? " ← overlaps the drop" : ""}`);
  lines.push("");
  if (cliffDate && events.some((e) => e.nearDrop))
    lines.push(
      "An update overlaps the drop, but a core update moves rankings gradually over its ~2-week rollout; an overnight fall to near zero is still more likely technical or manual. Run the checks above before blaming the update.",
      "",
    );
  else if (events.some((e) => e.service === "Ranking"))
    lines.push("Compare the daily series with these dates before reading any change as your own doing. After a core update, Google's advice is to improve content, not to make quick technical fixes; recovery usually waits for a later update.", "");
  return lines;
};

const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");

export async function main(argv = process.argv.slice(2)) {
  const env = loadEnv();
  const a = parseArgs(argv, ["quiet", "keep-suspects"]);
  const [cmd, ...rest] = a._;
  if (!cmd || cmd === "help" || a.help) return console.log(usageOf(import.meta.url));
  const site = a.site ?? env.GSC_SITE;
  const g = googleClient(env);
  const out = (s) => (a.out ? (fs.writeFileSync(a.out, s), console.error(`written: ${a.out}`)) : console.log(s));

  if (cmd === "sites") return out(JSON.stringify((await g("GET", `${API}/sites`)).siteEntry ?? [], null, 2));
  if (!site) throw new Error("--site (or GSC_SITE) is required, e.g. sc-domain:example.com");

  if (cmd === "sitemaps") {
    const list = (await g("GET", `${API}/sites/${encodeURIComponent(site)}/sitemaps`)).sitemap ?? [];
    const rows = list.map((s) => [s.path, s.isSitemapsIndex ? "index" : "sitemap", s.lastSubmitted?.slice(0, 10) ?? "-", s.lastDownloaded?.slice(0, 10) ?? "-", s.errors ?? 0, s.warnings ?? 0, (s.contents ?? []).map((c) => `${c.type} ${c.submitted}/${c.indexed ?? "-"}`).join(" ")]);
    // Children of each submitted index: Search Console reports an index as one row; each child submitted on its own
    // can be filtered in Page indexing ("Submitted pages only"), which is how you see which section is not indexed.
    const children = {};
    for (const s of list.filter((x) => x.isSitemapsIndex)) {
      const r = await fetchChain(s.path, {});
      if (r.status === 200) children[s.path] = parseSitemap(r.body).sitemaps ?? [];
    }
    const missing = unsubmittedChildren(list, children);
    return out(
      [
        `# Sitemaps submitted for ${site} (${list.length})`,
        "",
        table(["sitemap", "type", "submitted", "downloaded", "errors", "warnings", "contents (submitted/indexed)"], rows),
        "",
        `## Index children not submitted on their own (${missing.length})`,
        "Submit each child sitemap in Search Console too (Sitemaps → Add). The index stays; the children make the Page indexing report filterable per section.",
        "",
        ...missing.map((m) => `- ${m.child}  (in ${m.index})`),
        "",
      ].join("\n"),
    );
  }

  if (cmd === "inspect") {
    const res = [];
    for (const url of rest) {
      // Inspection only answers inside the property; under another one the API errors, which is not an index verdict.
      if (!inProperty(url, site)) {
        res.push([url, "not asked", `outside property ${site}: inspect it under its own property`, "-", "-"]);
        continue;
      }
      const r = await g("POST", "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", { inspectionUrl: url, siteUrl: site });
      const i = r.inspectionResult?.indexStatusResult ?? {};
      res.push([url, i.verdict, i.coverageState, i.googleCanonical ?? "-", i.lastCrawlTime?.slice(0, 10) ?? "-"]);
    }
    return out(table(["url", "verdict", "coverage", "google canonical", "last crawl"], res));
  }

  const days = Number(a.days ?? (cmd === "zero" ? 90 : 28));
  if (cmd === "trend") {
    const rows = await daily(g, site, days);
    const c = cliff(rows);
    const inc = await googleEvents();
    const ev = inc === null ? null : statusEvents(inc, rows[0]?.date ?? day(days), day(0), { drop: c?.date });
    return out([`# Daily search traffic for ${site} (${days} days, fresh data: the last 1-2 days are still filling in)`, "", c ? CLIFF_NOTE(c) : "No site-wide drop found.", "", ...EVENTS_NOTE(ev, c?.date), table(["date", "clicks", "impressions"], rows.map((r) => [r.date, r.clicks, r.impressions])), ""].join("\n"));
  }
  if (cmd === "zero") {
    if (!a.sitemap) throw new Error("--sitemap is required");
    const sm = await readSitemaps([a.sitemap], {});
    const pages = await query(g, site, days, ["page"]);
    const zero = zeroImpression([...sm.urls.keys()], pages);
    return out(`# ${zero.length}/${sm.urls.size} sitemap URLs with 0 impressions in ${days} days\n\n` + zero.map((u) => `- ${u} (lastmod ${sm.urls.get(u) ?? "-"})`).join("\n"));
  }

  if (cmd === "report") {
    const brand = (a.brand ?? env.GSC_BRAND ?? "").split(",").filter(Boolean).map((s) => s.toLocaleLowerCase("tr"));
    const [qpAll, pgAll] = await Promise.all([query(g, site, days, ["query", "page"]), query(g, site, days, ["page"])]);
    const total = pgAll.reduce((s, r) => ({ c: s.c + r.clicks, i: s.i + r.impressions }), { c: 0, i: 0 });
    // Scraper-like queries (huge impressions, ~0 clicks, page 1) are listed apart and removed from the other lists.
    const sus = a["keep-suspects"] ? [] : suspectQueries(qpAll);
    const qp = withoutQueries(qpAll, sus);
    const pg = subtractQueries(pgAll, qpAll, sus);
    // --min scales every threshold (young sites: --min 10).
    const min = Number(a.min ?? 50);
    const can = cannibalisation(qp, { exclude: brand, minImpressions: Math.max(5, Math.round(min * 0.6)) }).slice(0, 30);
    const sd = strikingDistance(qp, { minImpressions: min }).slice(0, 40);
    const lc = lowCtr(pg, { minImpressions: min * 2 }).slice(0, 30);
    const uv = urlVariants(pg);
    // The lists below are sums over the whole window: a site that fell off a cliff last week still looks healthy in
    // them. The daily series is checked first and the warning goes on top.
    const drop = cliff(await daily(g, site, Math.max(days, 21)));
    const inc = await googleEvents();
    const ev = inc === null ? null : statusEvents(inc, day(days + 3), day(0), { drop: drop?.date });
    const md = [
      `# Search Console: ${site} (${day(days + 3)} → ${day(3)})`,
      "",
      `${total.c} clicks · ${total.i} impressions · ${pgAll.length} pages with impressions`,
      "",
      ...(drop ? [CLIFF_NOTE(drop), ""] : []),
      ...EVENTS_NOTE(ev, drop?.date),
      ...(sus.length
        ? [
            `## Suspect queries, excluded below (${sus.length})`,
            "Very many impressions, almost no clicks, page 1: typical of rank trackers / scrapers, not people. They inflate impressions and hide the real CTR. Confirm in the GSC UI (impressions that stop abruptly are the tell); `--keep-suspects` keeps them.",
            "",
            table(["query", "impr.", "clicks", "pos.", "pages"], sus.slice(0, 20).map((s) => [s.query, s.impressions, s.clicks, s.position, s.pages.slice(0, 2).join("<br>")])),
            "",
          ]
        : []),
      `## Cannibalisation (${can.length})`,
      "Several pages split one query. Pick one target page, merge or differentiate the others, point internal links at the target.",
      "",
      table(["query", "impr.", "pages (impr. / pos.)"], can.map((q) => [q.query, q.impressions, q.pages.map((p) => `${p.page} (${p.impressions}/${p.position.toFixed(1)})`).join("<br>")])),
      "",
      `## Striking distance, positions 4-20 (${sd.length})`,
      "Improve the page for this query: answer it in the first paragraph, add the term to a heading, add internal links from strong pages.",
      "",
      table(["query", "page", "impr.", "clicks", "pos."], sd.map((r) => [r.query, r.page, r.impressions, r.clicks, r.position])),
      "",
      `## Low CTR on page 1 (${lc.length})`,
      "Rewrite title/description to match the query intent; check that the snippet is not an AI Overview-only query.",
      "",
      table(["page", "impr.", "CTR %", "expected %", "pos."], lc.map((r) => [r.page, r.impressions, r.ctr, r.expected, r.position])),
      "",
      `## URL variants (${uv.length})`,
      "One page reported under several spellings (slash, case, query). Check every variant redirects (301/308) to the canonical; then it heals on recrawl.",
      "",
      table(["variants (impr. / clicks)"], uv.slice(0, 40).map((v) => [v.map((x) => `${x.page} (${x.impressions}/${x.clicks})`).join("<br>")])),
      "",
    ].join("\n");
    return out(md);
  }
  throw new Error(`unknown command: ${cmd ?? "(none)"} — use sites | report | trend | inspect | sitemaps | zero`);
}

if (isMain(import.meta.url))
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
