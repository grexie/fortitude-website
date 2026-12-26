/* Tracked faucet handler verification for fortitude-website (loads the exact hashed script from public/engineering/faucet/index.html). */
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const pubDir = path.join(__dirname, "..", "public");
const html = fs.readFileSync(path.join(pubDir, "engineering", "faucet", "index.html"), "utf8");
const m = html.match(/src="\/(app\.[a-f0-9]+\.js)"/);
assert(m, "public/engineering/faucet/index.html must reference a content-hashed /app.<hash>.js asset");
assert(html.includes("Leave the filename blank") && html.includes("fortitude.txt"));
assert(html.includes('id="faucet-target"') && html.includes('maxlength="1634"'), "faucet-target must allow 1634-char forts2: addresses");
assert(html.includes("forts2:… / forts1:…"), "faucet asset label must document forts2: and forts1:");
const src = fs.readFileSync(path.join(pubDir, m[1]), "utf8");
const pos = src.indexOf("  const TESTNET_RPC =");
assert(pos >= 0 && src.trimEnd().endsWith("})();"));
const handlers = "(() => {\n" + src.slice(pos);

const healthyStatus = {
  chain_id: 4314,
  height: 25,
  finalized_height: 25,
  protocol_version: 8,
  shielded_only: true,
  certificates_count: 25,
};
const healthyInfo = {
  enabled: true, verification:"github-gist-v1",
  fort_enabled: true,
  tfrc20_enabled: true,
  chain_id: 4314,
  github_account_cooldown_seconds: 86400,
  fort_drip_amount: "500000000000000000",
  frc20_drip_amount: "10000000000000000000",
};

async function run(mode) {
  const els = {};
  const get = (id) => (els[id] ??= { addEventListener: (name, handler) => (get(id)[name] = handler) });
  const calls = [];
  let timer, used = false;
  const setTimeout = (cb, delay) => (timer = { cb, delay });
  const clearTimeout = (id) => { if (timer === id) timer = undefined; };
  const fetch = async (url, args = {}) => {
    const pathname = new URL(url).pathname;
    calls.push([pathname, args.method || "GET", args.body]);
    if (mode === "throttle-both" && calls.length <= 2) {
      return { status: 429, ok: false, headers: { get: () => pathname === "/status" ? "1" : " 3 " } };
    }
    if (!used && ((mode === "throttle-post" && args.method === "POST") ||
        (mode === "throttle-read" && pathname === "/status"))) {
      used = true;
      return { status: 429, ok: false, headers: { get: () => " 3 " } };
    }
    if (mode === "offline") throw new Error("offline mock");
    if (pathname === "/status") {
      return {
        ok: true,
        json: async () => ({
          ...healthyStatus,
          ...({ chain: { chain_id: 1 }, protocol: { protocol_version: 4 }, public: { shielded_only: false } }[mode] || {}),
        }),
      };
    }
    if (pathname === "/faucet/info") {
      return { ok: true, json: async () => ({ ...healthyInfo, enabled: mode !== "disabled",
        ...({ oldFort: {fort_drip_amount: "10000000000000000000"},
              oldToken: {frc20_drip_amount: "1000000000000000000000"},
              noCap: {frc20_drip_amount: undefined},
              shortWindow: {github_account_cooldown_seconds: 86399} }[mode] || {}) }) };
    }
    if (pathname === "/faucet") {
      if (mode === "invalid") return { ok: false, status: 400, json: async () => ({ error: "invalid tag" }) };
      if (mode === "busy") return { ok: false, status: 503, json: async () => { throw Error("HTML"); } };
      if (JSON.parse(args.body).issue_code) return {ok:true,json:async()=>({code:"fortitude-4314-"+"ab".repeat(16), claim_token:"ab".repeat(56),expires_in:600})};
      const {asset} = JSON.parse(args.body);
      return {ok:true,json:async()=>({ok:true,asset,tx_hash:"ab".repeat(32),
        amount: asset === "FRC20" ? "10000000000000000000" : "500000000000000000"})};
    }
    throw new Error("unexpected request: " + pathname);
  };
  vm.runInNewContext(handlers, { document: { getElementById: get }, fetch, setTimeout, clearTimeout }, { timeout: 1000 });
  const badge = get("faucet-net-status");
  const btn = get("btn-faucet-drip");
  assert.equal(btn.disabled, true);
  await new Promise((resolve) => setImmediate(resolve));
  if (mode.startsWith("throttle")) {
    if (mode === "throttle-post") {
      get("faucet-target").value = "11".repeat(32);
      get("faucet-asset").value = "FRC20";
      await Promise.all([btn.click(), btn.click()]);
    }
    assert.equal(badge.textContent, "RATE LIMITED");
    assert.equal(btn.disabled, true);
    assert.equal(timer.delay, 3000);
    assert.match(get("faucet-output").textContent, /3 seconds/);
    await btn.click();
    await timer.cb();
    assert.equal(btn.disabled, false);
    assert.equal(calls.filter(c => c[1] === "POST").length, Number(mode === "throttle-post"));
    console.log(mode, "cooldown and identity check passed");
    return;
  }
  if (mode === "invalid" || mode === "busy") {
    get("faucet-target").value = "11".repeat(32);
    get("faucet-asset").value = "FRC20";
    await btn.click();
    assert.equal(calls.length, 3);
    assert.match(get("faucet-output").textContent, mode === "invalid" ? /^invalid tag$/ : /HTTP 503/);
    assert.equal(btn.disabled, false);
  } else if (mode === "healthy") {
    assert.equal(badge.textContent, "LIVE · Chain 4314 · V8 Shielded · #25 · 25 certs");
    assert.equal(btn.disabled, false);
    for (const [asset, target] of [["FORT", "11".repeat(32)], ["FRC20", "x".repeat(64)],
          ["FRC20", "11".repeat(31)], ["FRC20", "fort1public"], ["FORT_SHIELDED", "forts1private"],
          ["FORT_SHIELDED", "forts2:" + "B".repeat(1622)], ["FORT_SHIELDED", "forts1:" + "A".repeat(1627)]]) {
      get("faucet-asset").value = asset;
      get("faucet-target").value = target;
      await btn.click();
      assert.equal(calls.length, 2, "invalid or native requests must stay local");
    }
    get("faucet-target").value = "11".repeat(32);
    get("faucet-asset").value = "FRC20";
    await btn.click();
    assert.equal(btn.textContent,"Verify and claim 10 tFRC20");
    assert.deepEqual(JSON.parse(calls[2][2]), { asset: "FRC20", owner_tag_hex: "11".repeat(32), issue_code:true });
    assert.equal(get("faucet-code").textContent,"fortitude-4314-"+"ab".repeat(16));
    assert.ok(!get("faucet-output").textContent.includes("ab".repeat(56)));
    await btn.click();
    assert.equal(calls.length,3);
    get("faucet-gist").value="https://gist.github.com/user/abcde/";
    await Promise.all([btn.click(),btn.click()]);
    assert.equal(calls.length,4);
    assert.equal(JSON.parse(calls[3][2]).gist_url,"https://gist.github.com/user/abcde");
    assert.equal(JSON.parse(calls[3][2]).claim_token,"ab".repeat(56));
    assert.match(get("faucet-output").textContent,/Submitted/);
    get("faucet-asset").value="FORT_SHIELDED";
    get("faucet-target").value="forts1:"+"A".repeat(1622);
    await btn.click();
    assert.equal(btn.textContent,"Verify and claim 0.5 FORT");
    assert.equal(JSON.parse(calls[4][2]).address,get("faucet-target").value);
    get("faucet-gist").value="https://gist.github.com/user/abcde/";
    await btn.click();
    assert.equal(JSON.parse(calls[5][2]).asset,"FORT_SHIELDED");
    assert.equal(get("faucet-verify").hidden,true);
    // Checksummed forts2: shielded address (1634 chars: 7-char prefix + 1627-char payload)
    get("faucet-asset").value="FORT_SHIELDED";
    get("faucet-target").value="forts2:"+"B".repeat(1627);
    assert.equal(get("faucet-target").value.length, 1634);
    await btn.click();
    assert.equal(btn.textContent,"Verify and claim 0.5 FORT");
    assert.equal(JSON.parse(calls[6][2]).address,get("faucet-target").value);
    get("faucet-gist").value="https://gist.github.com/user/abcde/";
    await btn.click();
    assert.equal(JSON.parse(calls[7][2]).asset,"FORT_SHIELDED");
    assert.equal(JSON.parse(calls[7][2]).address,"forts2:"+"B".repeat(1627));
    assert.equal(get("faucet-verify").hidden,true);
  } else {
    assert.equal(badge.textContent, "UNAVAILABLE");
    assert.equal(btn.disabled, true);
    assert.equal(calls.length, 2);
  }
  console.log(mode, badge.textContent, "button_disabled=" + btn.disabled, "post_count=" + (calls.length - 2));
}

(async () => {
  for (const mode of ["healthy", "oldFort", "oldToken", "shortWindow", "noCap", "offline", "chain", "protocol", "public", "disabled", "busy", "invalid", "throttle-both", "throttle-post", "throttle-read"]) {
    await run(mode);
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
