// Run against the built component. node tests/reader.cjs http://127.0.0.1:8080
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const origin = process.argv[2] || "http://127.0.0.1:8080";
const root = path.join(__dirname, "../public");
const browser = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

async function check(route, accept, type, method = "GET", userAgent = undefined) {
  const headers = { accept };
  if (userAgent) headers["user-agent"] = userAgent;
  const res = await fetch(origin + route, { headers, method });
  assert.equal(res.status, 200, route);
  assert.equal(res.headers.get("content-type"), type + "; charset=utf-8", route);
  assert.match(res.headers.get("vary"), /\bAccept\b/i);
  assert.match(res.headers.get("vary"), /\bUser-Agent\b/i);
  assert.match(res.headers.get("cache-control"), /no-store/);
  // Protect versioned WIT identifiers such as contract@0.1.0 from edge rewriting.
  assert.match(res.headers.get("cache-control"), /\bno-transform\b/);
  assert.match(res.headers.get("content-security-policy"), /script-src 'self'/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.ok(res.headers.get("permissions-policy"), `${route} missing Permissions-Policy`);
  const body = await res.text();
  if (method === "HEAD") assert.equal(body, "");
  return body;
}

function assertSocialMeta(html, label) {
  for (const needle of [
    'property="og:title"',
    'property="og:description"',
    'property="og:image" content="https://fortitude.grexie.com/og-image.jpg"',
    'property="og:url"',
    'name="twitter:card" content="summary_large_image"',
    'name="twitter:title"',
    'name="twitter:description"',
    'name="twitter:image" content="https://fortitude.grexie.com/og-image.jpg"',
    'name="twitter:image:alt"',
    'rel="icon" href="/favicon.ico"',
  ]) {
    assert.ok(html.includes(needle), `${label} missing ${needle}`);
  }
}

(async () => {
  const docs = [
    "FORTITUDE.md",
    "FIR1.md",
    ...fs.readdirSync(path.join(root, "specs")).filter((p) => p.endsWith(".md")).map((p) => "specs/" + p),
  ];
  for (const doc of docs) {
    const source = fs.readFileSync(path.join(root, doc), "utf8");
    const url = "/" + doc;
    assert.equal(await check(url, "*/*", "text/markdown"), source, doc);
    const html = await check(url, browser, "text/html");
    assertSocialMeta(html, doc);
    assert.equal((html.match(/<h1>/g) || []).length, 1, doc);
    assert.ok(html.includes('href="' + url + '?raw=1"'), doc);
    assert.ok(html.includes('<article id="article">'), doc);
    assert.ok(/src="\/reader\.js(?:\?v=\d+)?"/.test(html), doc);
    // DOCS-014: ensure latex2mathml output never leaks raw <mo><</mo> or truncated </mro>
    assert.ok(!html.includes("<mo><</mo>") && !html.includes("</mro>"), `${doc} contains malformed MathML`);
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, doc);
    for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(target), doc + " missing " + target);
    assert.equal(await check(url + "?raw=1", browser, "text/markdown"), source, doc);
    assert.equal(await check(url, "text/markdown", "text/markdown"), source, doc);
    // Social preview bots sending Accept: */* must receive HTML with OG & Twitter Card tags.
    const botHtml = await check(url, "*/*", "text/html", "GET", "Twitterbot/1.0");
    assertSocialMeta(botHtml, `${doc} [Twitterbot]`);
    assert.equal(await check(url + "?raw=1", "*/*", "text/markdown", "GET", "Twitterbot/1.0"), source, doc);
    if (doc === "specs/FIP-101.md") {
      assert.ok(html.includes('id="supply-allocation-table"'));
      assert.ok(html.includes("<table>"));
      assert.ok(html.includes('href="/specs/FIP-100.md"'));
      const treasuries = JSON.parse(fs.readFileSync(path.join(root, "specs/FIP-101-treasuries.json"), "utf8"));
      const grexie = treasuries.pools?.grexie_treasury ?? treasuries.grexie_treasury;
      assert.ok(html.includes(grexie.address), "FIP-101.md must include canonical grexie_treasury address");
    }
  }
  for (const p of ["/specs", "/specs/"]) {
    assert.ok((await check(p, browser, "text/html")).includes('href="/specs/FIP-101.md"'));
    assertSocialMeta(await check(p, "*/*", "text/html", "GET", "Twitterbot/1.0"), p);
    assert.equal(await check(p, "*/*", "text/markdown"), fs.readFileSync(path.join(root, "specs/README.md"), "utf8"));
  }
  for (const ua of [
    "Twitterbot/1.0",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "WhatsApp/2.24.1 N",
    "Bluesky Cardyb/1.1",
  ]) {
    assertSocialMeta(await check("/specs/FRC-34.md", "*/*", "text/html", "GET", ua), ua);
  }
  for (const [accept, type] of [
    [browser, "text/html"],
    ["text/html;q=0,*/*", "text/markdown"],
    ["text/markdown, text/html;q=0.5", "text/markdown"],
  ]) {
    await check("/specs/FRC-20.md", accept, type, "HEAD");
  }
  for (const page of [
    "/",
    "/engineering/",
    "/engineering/privacy/",
    "/engineering/faucet/",
    "/engineering/standards/",
    "/engineering/benchmarks/",
    "/engineering/architecture/",
    "/tx/",
  ]) {
    const res = await fetch(origin + page, { headers: { accept: "*/*", "user-agent": "Twitterbot/1.0" } });
    assert.equal(res.status, 200, page);
    assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8", page);
    assertSocialMeta(await res.text(), page);
  }
  assert.equal((await fetch(origin + "/specs/FIP-999.md", { headers: { accept: browser } })).status, 404);
  assert.equal((await fetch(origin + "/blog/test.md", { headers: { accept: browser } })).status, 404);
  assert.equal((await fetch(origin + "/.env", { headers: { accept: browser } })).status, 404);
  const rss = await fetch(origin + "/blog/rss.xml");
  assert.equal(rss.status, 200);
  assert.match(rss.headers.get("content-type"), /application\/rss\+xml/);
  const json = await fetch(origin + "/specs/FIP-106-inputs.json", { headers: { accept: browser } });
  assert.match(json.headers.get("content-type"), /^application\/json/);
  assert.equal(await json.text(), fs.readFileSync(path.join(root, "specs/FIP-106-inputs.json"), "utf8"));
  console.log("PASS", docs.length, "documents, social meta for all pages & bots, MathML integrity, blog RSS/404s, anchors, aliases, HEAD, JSON and 404");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
