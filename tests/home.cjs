// Run against the compiled site, as for tests/reader.cjs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const origin = process.argv[2] || "http://127.0.0.1:8080";
const source = name => fs.readFileSync(path.join(__dirname, "../public", name), "utf8");

async function check(route, file, type) {
  for (const method of ["GET", "HEAD"]) {
    const response = await fetch(origin + route, {method});
    assert.equal(response.status, 200, route);
    assert.equal(response.headers.get("content-type"), type + "; charset=utf-8");
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.match(response.headers.get("content-security-policy"), /script-src 'self'/);
    assert.equal(await response.text(), method === "GET" ? source(file) : "", route);
  }
}
function controls() {
  function element(view) {
    const set = new Set();
    return {
      dataset: {view}, hidden: true,
      classList: {add: key => set.add(key), contains: key => set.has(key), toggle: (key,on) => on ? set.add(key) : set.delete(key)},
      setAttribute(key, value) { this[key] = value; },
      addEventListener(key, callback) { this[key] = callback; }
    };
  }
  const els = Object.fromEntries(["#motion","#links","#menu","#description",".example",".switch"].map(k=>[k,element()]));
  const views = ["wallet","public"].map(element);
  const document = Object.assign(element(), {
    documentElement: element(), querySelector: key => els[key], querySelectorAll: () => views,
  });
  const location = {hash:"#faucet", replace(target){this.target = target;}};
  const window = element();
  const reduce = Object.assign(element(), {matches:true});
  vm.runInNewContext(source("home.js"), {document, location, window, matchMedia: () => reduce});
  assert.equal(location.target, "/engineering/faucet/#faucet");
  for (const hash of ["#future","#inside","#how","#questions","#faucet?address=foo","#//example.com"]) {
    location.hash = hash;
    location.target = null;
    window.hashchange();
    assert.equal(location.target, null);
  }
  for (const [id, expected] of [
    ["top", "/engineering/#top"],
    ["principles", "/engineering/#principles"],
    ["privacy", "/engineering/privacy/#privacy"],
    ["lab", "/engineering/privacy/#lab"],
    ["crypto", "/engineering/privacy/#crypto"],
    ["faucet", "/engineering/faucet/#faucet"],
    ["standards", "/engineering/standards/#standards"],
    ["pipeline", "/engineering/benchmarks/#pipeline"],
    ["hardware", "/engineering/benchmarks/#hardware"],
    ["hardening", "/engineering/architecture/#hardening"],
    ["architecture", "/engineering/architecture/#architecture"],
    ["roadmap", "/engineering/architecture/#roadmap"],
  ]) {
    location.hash = "#" + id;
    window.hashchange();
    assert.equal(location.target, expected);
  }
  const playing = () => document.documentElement.classList.contains("playing");
  assert(!playing());
  els["#motion"].click();
  assert(playing());
  reduce.change();
  assert(!playing());
  views[1].click();
  assert.equal(els[".example"].dataset.face, "public");
  assert.equal(views[0]["aria-pressed"], "false");
  assert.match(els["#description"].textContent, /hidden/);
  views[0].click();
  assert.equal(els[".example"].dataset.face, "wallet");
  els["#menu"].click();
  assert.equal(els["#menu"]["aria-expanded"], "true");
  els["#links"].click();
  assert.equal(els["#menu"]["aria-expanded"], "false");
}
(async () => {
  for (const route of ["/","/index.html"]) await check(route, "index.html", "text/html");
  for (const route of ["/engineering","/engineering/","/engineering/index.html"])
    await check(route, "engineering/index.html", "text/html");
  for (const slug of ["privacy", "faucet", "standards", "benchmarks", "architecture"]) {
    for (const route of [`/engineering/${slug}`, `/engineering/${slug}/`, `/engineering/${slug}/index.html`]) {
      await check(route, `engineering/${slug}/index.html`, "text/html");
    }
  }
  await check("/home.js","home.js","application/javascript");
  await check("/home.css","home.css","text/css");
  const home = source("index.html");
  assert.doesNotMatch(home, /src="\/app\.|\bRPC\b|\bML-KEM\b|\bZK-STARK\b|private sale/i);
  assert.match(home, /Test FORT has no cash value/);
  assert.match(home, /quantum computer/i);
  assert.match(home, /independent security review/);
  assert.match(home, /href="\/engineering\/faucet\/"/);
  const ids = [...home.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [,id] of home.matchAll(/(?:href="#|url\(#)([\w-]+)/g)) assert(ids.includes(id),id);
  for (const amount of ["0.00000005", "0.0000001", "0.00000025", "0.000000000001"]) {
    assert(source("engineering/standards/index.html").includes(amount));
    assert(source("specs/FIP-100.md").includes(amount));
  }
  controls();
  console.log("Home, Engineering, assets, SVG references, legacy links, disclosure and controls passed");
})();
