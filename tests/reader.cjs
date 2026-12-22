// Run against the built component. node tests/reader.cjs http://127.0.0.1:8080
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const origin = process.argv[2] || "http://127.0.0.1:8080";
const root = path.join(__dirname, "../public");
const browser = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
async function check(route, accept, type, method = "GET") {
  const res = await fetch(origin + route, {headers: {accept}, method});
  assert.equal(res.status, 200, route);
  assert.equal(res.headers.get("content-type"), type + "; charset=utf-8", route);
  assert.match(res.headers.get("vary"), /\bAccept\b/i);
  assert.match(res.headers.get("cache-control"), /no-store/);
  // Protect versioned WIT identifiers such as contract@0.1.0 from edge rewriting.
  assert.match(res.headers.get("cache-control"), /\bno-transform\b/);
  assert.match(res.headers.get("content-security-policy"), /script-src 'self'/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  const body = await res.text();
  if (method === "HEAD") assert.equal(body, "");
  return body;
}
(async()=>{
  const docs = ["FORTITUDE.md", "FIR1.md",
    ...fs.readdirSync(path.join(root,"specs")).filter(p=>p.endsWith(".md")).map(p=>"specs/"+p)];
  for (const doc of docs) {
    const source = fs.readFileSync(path.join(root,doc),"utf8");
    const url = "/"+doc;
    assert.equal(await check(url, "*/*", "text/markdown"), source, doc);
    const html = await check(url, browser, "text/html");
    assert.equal((html.match(/<h1>/g) || []).length, 1, doc);
    assert.ok(html.includes('href="'+url+'?raw=1"'),doc);
    assert.ok(html.includes('<article id="article">'),doc);
    assert.ok(html.includes('src="/reader.js"'),doc);
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(new Set(ids).size,ids.length,doc);
    for(const [,target] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(target),doc+" missing "+target);
    assert.equal(await check(url+"?raw=1", browser, "text/markdown"), source, doc);
    assert.equal(await check(url, "text/markdown", "text/markdown"), source, doc);
    if (doc==="specs/FIP-101.md") {
      assert.ok(html.includes('id="supply-allocation-table"'));
      assert.ok(html.includes('<table>'));
      assert.ok(html.includes('href="/specs/FIP-100.md"'));
      for (const record of Object.values(JSON.parse(fs.readFileSync(path.join(root,"specs/FIP-101-treasuries.json"))))) {
        assert.equal(html.split(record.address).length,2);
      }
    }
  }
  for (const p of ["/specs","/specs/"]) {
    assert.ok((await check(p,browser,"text/html")).includes('href="/specs/FIP-101.md"'));
    assert.equal(await check(p,"*/*","text/markdown"),fs.readFileSync(path.join(root,"specs/README.md"),"utf8"));
  }
  for (const [accept,type] of [[browser,"text/html"], ["text/html;q=0,*/*","text/markdown"],["text/markdown, text/html;q=0.5","text/markdown"]]) {
    await check("/specs/FRC-20.md",accept,type,"HEAD");
  }
  assert.equal((await fetch(origin+"/specs/FIP-999.md",{headers:{accept:browser}})).status,404);
  const json=await fetch(origin+"/specs/FIP-106-inputs.json",{headers:{accept:browser}});
  assert.match(json.headers.get("content-type"),/^application\/json/);
  assert.equal(await json.text(), fs.readFileSync(path.join(root,"specs/FIP-106-inputs.json"),"utf8"));
  console.log("PASS",docs.length,"documents, source bytes, anchors, all four addresses, aliases, HEAD, JSON and 404");
})().catch(e=>{console.error(e);process.exitCode=1});
