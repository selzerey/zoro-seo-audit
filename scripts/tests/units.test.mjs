import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { sumStats } from "../bing.mjs";
import { payload } from "../indexnow.mjs";
import { scan } from "../leak-check.mjs";
import { parseArgs } from "../lib/args.mjs";
import { parseSitemap } from "../lib/crawl.mjs";
import { loadEnv, parseEnv } from "../lib/env.mjs";
import { cannibalisation, lowCtr, strikingDistance, subtractQueries, suspectQueries, unsubmittedChildren, urlVariants, withoutQueries, zeroImpression } from "../lib/gsc-analysis.mjs";
import { extract } from "../lib/html.mjs";
import { isAllowed, parseRobots } from "../lib/robots.mjs";
import { clicheHits, jaccard } from "../lib/rules/content.mjs";
import { nodes } from "../lib/rules/schema.mjs";
import { pixelWidth } from "../lib/rules/util.mjs";

test("env: process.env wins, then files in order (first listed wins)", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "zoro-"));
  const f1 = path.join(d, "a.env");
  const f2 = path.join(d, "b.env");
  fs.writeFileSync(f1, 'A=1\nB="two" \n# c\nexport C=3 # note');
  fs.writeFileSync(f2, "A=9\nD=4");
  const e = loadEnv({ files: [f1, f2], base: { C: "env" } });
  assert.deepEqual([e.A, e.B, e.C, e.D], ["1", "two", "env", "4"]);
  assert.deepEqual(parseEnv("X='q r'"), { X: "q r" });
});

test("args", () => {
  assert.deepEqual(parseArgs(["u", "--max", "5", "--quiet"]), { _: ["u"], max: "5", quiet: true });
});

test("robots: longest match, Allow wins tie, named group beats *", () => {
  const r = parseRobots("User-agent: *\nDisallow: /admin\nAllow: /admin/public\nDisallow: /*.pdf$\n\nUser-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n\nSitemap: https://x.test/s.xml");
  assert.equal(isAllowed(r, "Googlebot", "https://x.test/admin/x"), false);
  assert.equal(isAllowed(r, "Googlebot", "https://x.test/admin/public/a"), true);
  assert.equal(isAllowed(r, "Googlebot", "https://x.test/a.pdf"), false);
  assert.equal(isAllowed(r, "Googlebot", "https://x.test/a.pdf?x"), true);
  assert.equal(isAllowed(r, "GPTBot", "https://x.test/"), false);
  assert.equal(isAllowed(r, "CCBot", "https://x.test/"), false);
  assert.equal(isAllowed(r, "ClaudeBot", "https://x.test/blog"), true);
  assert.deepEqual(r.sitemaps, ["https://x.test/s.xml"]);
  assert.equal(isAllowed(parseRobots("User-agent: *\nDisallow:"), "Googlebot", "https://x.test/a"), true);
});

test("sitemap: urlset, index, CDATA, entities", () => {
  const s = parseSitemap('<urlset><url><loc>https://x.test/a?b=1&amp;c=2</loc><lastmod>2026-01-02</lastmod></url><url><loc><![CDATA[https://x.test/b]]></loc></url></urlset>');
  assert.deepEqual(s.urls, [{ loc: "https://x.test/a?b=1&c=2", lastmod: "2026-01-02" }, { loc: "https://x.test/b", lastmod: null }]);
  assert.deepEqual(parseSitemap("<sitemapindex><sitemap><loc>https://x.test/1.xml</loc></sitemap></sitemapindex>").sitemaps, ["https://x.test/1.xml"]);
});

test("extract: canonical, robots, links, images, mixed content, text without chrome", () => {
  const f = extract(
    `<html lang="tr"><head><title> T </title><meta name="description" content="D"><meta name="robots" content="max-snippet:-1">
     <link rel="canonical" href="/a/"><script type="application/ld+json">{"@type":"Article"}</script><script type="application/ld+json">{bad</script></head>
     <body><header><a href="/menu">Menü</a></header><main><h1>Başlık</h1><img src="/hero.webp" loading="lazy" width="1200" height="630" alt="">
     <p>bir iki üç dört</p><a href="/b"></a><a href="http://other.test/x">dış</a><img src="http://cdn.test/i.png"><h2>Alt</h2><img src="/low.png"></main>
     <footer>altbilgi</footer></body></html>`,
    "https://x.test/a/",
  );
  assert.equal(f.title, "T");
  assert.equal(f.lang, "tr");
  assert.deepEqual(f.canonicals, ["/a/"]);
  assert.equal(f.robots, "max-snippet:-1");
  assert.equal(f.links.find((l) => l.raw === "/menu").inChrome, true);
  assert.equal(f.links.find((l) => l.raw === "/b").label, "");
  assert.deepEqual(f.mixedContent, ["http://cdn.test/i.png"]);
  assert.equal(f.images[0].beforeFirstH2, true);
  assert.equal(f.images[2].beforeFirstH2, false);
  assert.equal(f.images[2].hasAlt, false);
  assert.equal(f.jsonLd[0].ok, true);
  assert.equal(f.jsonLd[1].ok, false);
  assert.ok(!f.text.includes("Menü") && !f.text.includes("altbilgi"));
  assert.equal(f.text, "Başlık bir iki üç dört dış Alt");
  assert.equal(f.wordCount, 7);
});

test("schema nodes: @graph and nesting", () => {
  const n = nodes({ "@graph": [{ "@type": "Blog", blogPost: [{ "@type": "BlogPosting" }] }, { "@type": "Organization" }] }, { withNesting: true });
  assert.deepEqual(n.map((x) => [x.node["@type"], x.nested]), [["Blog", false], ["BlogPosting", true], ["Organization", false]]);
});

test("content helpers", () => {
  assert.deepEqual(clicheHits("Günümüzde... günümüzde! Sonuç olarak"), [["günümüzde", 2], ["sonuç olarak", 1]]);
  assert.equal(jaccard(new Set(["a", "b"]), new Set(["b", "c"])), 1 / 3);
  assert.ok(pixelWidth("WWWW") > pixelWidth("iiii"));
});

test("gsc analysis", () => {
  const rows = [
    { keys: ["kdv hesaplama", "/kdv/"], clicks: 5, impressions: 100, ctr: 0.05, position: 6 },
    { keys: ["kdv hesaplama", "/blog/kdv/"], clicks: 1, impressions: 60, ctr: 0.016, position: 9 },
    { keys: ["marka", "/"], clicks: 9, impressions: 80, ctr: 0.1, position: 1 },
    { keys: ["marka", "/hakkinda/"], clicks: 1, impressions: 40, ctr: 0.02, position: 2 },
  ];
  const c = cannibalisation(rows, { exclude: ["marka"] });
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].pages.map((p) => p.page), ["/kdv/", "/blog/kdv/"]);
  assert.deepEqual(strikingDistance(rows).map((r) => r.page), ["/kdv/", "/blog/kdv/"]);
  assert.deepEqual(lowCtr([{ keys: ["/p"], clicks: 1, impressions: 500, ctr: 0.002, position: 2 }]).map((r) => r.page), ["/p"]);
  assert.deepEqual(urlVariants([{ keys: ["https://x.test/a/"], impressions: 5 }, { keys: ["https://x.test/a"], impressions: 9 }, { keys: ["https://x.test/b/"], impressions: 1 }]).map((g) => g.length), [2]);
  assert.deepEqual(zeroImpression(["/a", "/b"], [{ keys: ["/a"] }]), ["/b"]);
});

test("gsc: scraper-like queries are isolated and subtracted from page CTR; a real popular query is kept", () => {
  const qp = [
    { keys: ["bot query", "/p"], clicks: 2, impressions: 50000, ctr: 0.00004, position: 3 },
    { keys: ["real query", "/p"], clicks: 400, impressions: 4000, ctr: 0.1, position: 2 },
    { keys: ["aio only", "/q"], clicks: 3, impressions: 1500, ctr: 0.002, position: 18 }, // page 2: not a scraper pattern
  ];
  const s = suspectQueries(qp);
  assert.deepEqual(s.map((x) => x.query), ["bot query"]);
  assert.deepEqual(withoutQueries(qp, s).map((r) => r.keys[0]), ["real query", "aio only"]);
  const pages = subtractQueries([{ keys: ["/p"], clicks: 402, impressions: 54000, ctr: 0.0074, position: 2.9 }, { keys: ["/q"], clicks: 3, impressions: 1500, ctr: 0.002, position: 18 }], qp, s);
  assert.equal(pages[0].impressions, 4000);
  assert.equal(pages[0].clicks, 400);
  assert.ok(Math.abs(pages[0].ctr - 0.1) < 1e-9);
  // Without the filter /p looks like a low-CTR page; with it, it does not.
  assert.equal(lowCtr([{ keys: ["/p"], clicks: 402, impressions: 54000, ctr: 0.0074, position: 2.9 }]).length, 1);
  assert.equal(lowCtr(pages).length, 0);
});

test("gsc: child sitemaps of a submitted index that are not submitted themselves", () => {
  const submitted = [{ path: "https://x.test/sitemap.xml", isSitemapsIndex: true }, { path: "https://x.test/sitemap-posts.xml" }];
  const kids = { "https://x.test/sitemap.xml": ["https://x.test/sitemap-posts.xml", "https://x.test/sitemap-pages.xml/", "http://x.test/sitemap-tags.xml"] };
  assert.deepEqual(unsubmittedChildren(submitted, kids).map((c) => c.child), ["https://x.test/sitemap-pages.xml/", "http://x.test/sitemap-tags.xml"]);
  assert.deepEqual(unsubmittedChildren([{ path: "https://x.test/sitemap-pages.xml" }], { i: ["https://x.test/sitemap-pages.xml/"] }), []);
});

test("bing sumStats merges days and weights position by impressions", () => {
  const s = sumStats([
    { Query: "q", Impressions: 10, Clicks: 1, AvgImpressionPosition: 2 },
    { Query: "q", Impressions: 30, Clicks: 0, AvgImpressionPosition: 6 },
  ]);
  assert.deepEqual(s, [{ key: "q", impressions: 40, clicks: 1, position: 5 }]);
});

test("indexnow payload rejects foreign hosts", () => {
  assert.equal(payload({ host: "x.test", key: "k", urls: ["https://x.test/a"] }).keyLocation, "https://x.test/k.txt");
  assert.throws(() => payload({ host: "x.test", key: "k", urls: ["https://y.test/a"] }));
});

test("leak scan: private words (Turkish case) and secrets", () => {
  assert.equal(scan("İSTANBUL", "f", ["istanbul"]).length, 1);
  assert.equal(scan("ok text", "f", ["gizli"]).length, 0);
  assert.match(scan("key=AIza" + "a".repeat(35), "f", [])[0], /Google API key/);
  assert.match(scan("postgres" + "://u:p@h/db", "f", [])[0], /database URL/);
});

test("false alarms: whole-phrase clichés, parameterised noindex pages are not a bot wall, local host normalisation", async () => {
  assert.deepEqual(clicheHits("Aliye adının günümüzdeki biçimi; günümüzdeki yazımı"), []);
  assert.deepEqual(clicheHits("Günümüzde bu ad sık verilir."), [["günümüzde", 1]]);
  const { botWalled } = await import("../lib/crawl.mjs");
  const page = (size, title = "İsim karşılaştır") => ({ fetch: { status: 200, headers: {}, size }, facts: { robots: "noindex, follow", title } });
  const tools = new Map(Array.from({ length: 12 }, (_, i) => [`https://x.test/karsilastir/?a=n${i}`, page(80000 + i * 900)]));
  assert.deepEqual(botWalled(tools), []); // same title, different content: noindex tool pages
  const wall = new Map(Array.from({ length: 12 }, (_, i) => [`https://x.test/p${i}/`, page(5120, "Kısa doğrulama")]));
  assert.equal(botWalled(wall).length, 12); // challenge title
  const same = new Map(Array.from({ length: 12 }, (_, i) => [`https://x.test/q${i}/`, page(4096, "Bir dakika")]));
  assert.equal(botWalled(same).length, 12); // one identical screen everywhere
  const site = (await import("../lib/rules/site.mjs")).default;
  const hn = site.find((r) => r.id === "host-normalisation");
  const ctx = (origin) => ({ origin, probes: { hosts: [{ url: origin.replace("//", "//www."), status: 200, chain: [{ status: 200, url: origin.replace("//", "//www.") + "/" }] }] } });
  assert.deepEqual(hn.check(ctx("http://localhost:3401")), []);
  assert.equal(hn.check(ctx("https://example.com")).length, 1);
});

test("cwv: CrUX record → p75, rating and distribution; 404 means no data, not an error", async () => {
  const { queryRecord, summarise, rating } = await import("../cwv.mjs");
  const record = { metrics: { largest_contentful_paint: { percentiles: { p75: 2900 }, histogram: [{ density: 0.6 }, { density: 0.25 }, { density: 0.15 }] }, cumulative_layout_shift: { percentiles: { p75: "0.05" }, histogram: [{ density: 0.9 }, { density: 0.1 }, { density: 0 }] } } };
  const s = summarise(record);
  assert.deepEqual(s.map((m) => [m.label, m.rating, m.good]), [["LCP", "needs improvement", 60], ["CLS", "good", 90]]);
  assert.equal(rating("interaction_to_next_paint", 650), "poor");
  const fetchImpl = async (url, init) => {
    assert.ok(url.includes("key=k"));
    assert.deepEqual(JSON.parse(init.body), { origin: "https://x.test", formFactor: "PHONE" });
    return { status: 404, ok: false, json: async () => ({ error: { message: "not found" } }) };
  };
  const r = await queryRecord("https://x.test", { key: "k", origin: true, fetchImpl });
  assert.equal(r.record, null);
  assert.match(r.note, /no CrUX data/);
});

test("gsc cliff: a site-wide drop that holds is found; a dip, a slow decline and a young site are not", async () => {
  const { cliff } = await import("../lib/gsc-analysis.mjs");
  const series = (imps) => imps.map((impressions, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, clicks: 0, impressions }));
  // Real shape (a 1300-page site, November 2026): ~2000-3000 a day, then 31, 7, 2, 2 (index 9 = the 10th).
  const c = cliff(series([2838, 2756, 2864, 2996, 2360, 2205, 1987, 1757, 1070, 31, 7, 2, 2]));
  assert.equal(c.date, "2026-11-10");
  assert.equal(c.before, 2205);
  assert.ok(c.ratio < 0.01);
  // Trap: one bad day that recovers (outage, holiday).
  assert.equal(cliff(series([900, 950, 1000, 980, 940, 990, 1010, 40, 960, 970, 1000])), null);
  // Trap: a steady decline is a ranking / seasonal change, not a cliff.
  assert.equal(cliff(series([1000, 950, 900, 850, 800, 760, 720, 690, 650, 620, 600, 580])), null);
  // Trap: a new site with a handful of impressions has nothing to fall from.
  assert.equal(cliff(series([12, 30, 8, 15, 22, 9, 14, 0, 1, 0, 0])), null);
  // Trap: only the still-filling last day is low.
  assert.equal(cliff(series([900, 950, 1000, 980, 940, 990, 1010, 1000, 960, 12])), null);
});

test("gsc statusEvents: updates touching the window, the open (pre-announced) one, and the one overlapping a drop", async () => {
  const { statusEvents } = await import("../lib/gsc-analysis.mjs");
  const inc = [
    { begin: "2026-11-24T15:02:00+00:00", end: null, external_desc: "December 2026 core update", service_name: "Ranking" },
    { begin: "2026-11-10T18:06:00+00:00", end: "2026-11-24T14:03:00+00:00", external_desc: "November 2026 core update", service_name: "Ranking" },
    { begin: "2026-09-24T16:15:00+00:00", end: "2026-10-08T08:00:00+00:00", external_desc: "September 2026 spam update", service_name: "Ranking" },
    { begin: "2026-02-25T03:55:00+00:00", end: "2026-02-25T04:10:00+00:00", external_desc: "Serving was experiencing an issue", service_name: "Serving" },
    { external_desc: "no begin" },
  ];
  const ev = statusEvents(inc, "2026-11-01", "2026-11-29", { drop: "2026-11-12" });
  assert.deepEqual(ev.map((e) => e.name), ["November 2026 core update", "December 2026 core update"]);
  assert.equal(ev[0].nearDrop, true);
  assert.equal(ev[1].open, true);
  assert.equal(ev[1].nearDrop, false);
  // Trap: an update that ended 2 days before the window still counts (padding); one long before does not.
  assert.deepEqual(statusEvents(inc, "2026-10-10", "2026-10-20").map((e) => e.name), ["September 2026 spam update"]);
  assert.deepEqual(statusEvents(inc, "2026-10-15", "2026-10-20"), []);
  // Trap: bad input is an empty list, not a throw.
  assert.deepEqual(statusEvents(null, "2026-01-01", "2026-12-31"), []);
});

test("ai-bot-access: blocking Google-Extended explains that AI Overviews / AI Mode are a Search Console setting", async () => {
  const { parseRobots } = await import("../lib/robots.mjs");
  const { RULES } = await import("../lib/rules/index.mjs");
  const rule = RULES.find((r) => r.id === "ai-bot-access");
  const detail = (txt) => rule.check({ robots: parseRobots(txt), start: "https://example.com/" })[0].detail;
  assert.match(detail("User-agent: Google-Extended\nDisallow: /\n"), /Google-Extended\(ai-training\): BLOCK.*Search Console settings/);
  assert.doesNotMatch(detail("User-agent: *\nAllow: /\n"), /Search Console settings/);
});

test("gsc inProperty: URL-prefix and domain properties; another host, scheme or path prefix is outside", async () => {
  const { inProperty } = await import("../lib/gsc-analysis.mjs");
  assert.equal(inProperty("https://example.com/a/", "https://example.com/"), true);
  assert.equal(inProperty("https://example.com/blog/x", "https://example.com/blog/"), true);
  assert.equal(inProperty("https://example.com/shop/x", "https://example.com/blog/"), false);
  assert.equal(inProperty("https://example.com/a/", "https://amp-example.test/"), false, "the AMP host's property does not cover the main host");
  assert.equal(inProperty("http://example.com/a/", "https://example.com/"), false);
  assert.equal(inProperty("https://example.com.evil.test/", "https://example.com"), false);
  assert.equal(inProperty("https://m.example.com/a/", "sc-domain:example.com"), true);
  assert.equal(inProperty("https://notexample.com/", "sc-domain:example.com"), false);
  assert.equal(inProperty("not a url", "https://example.com/"), false);
});
