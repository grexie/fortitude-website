/* Tracked faucet handler verification for fortitude-website (loads the exact hashed script from public/engineering/faucet/index.html). */
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const pubDir = path.join(__dirname, "..", "public");
const html = fs.readFileSync(path.join(pubDir, "engineering", "faucet", "index.html"), "utf8");
const m = html.match(/src="\/(app\.[a-f0-9]+\.js)"/);
assert(m, "public/engineering/faucet/index.html must reference a content-hashed /app.<hash>.js asset");
assert(html.includes("Sign in with GitHub"), "faucet page must use GitHub OAuth login");
assert(!html.includes("Public gist URL"), "faucet page must not ask for a public GitHub Gist URL");
assert(html.includes('id="faucet-target"') && html.includes('maxlength="2147"'), "faucet-target must allow 2147-char forts3: addresses");
assert(html.includes("forts3:…"), "faucet asset label must document forts3:");
const src = fs.readFileSync(path.join(pubDir, m[1]), "utf8");
const pos = src.indexOf("  const TESTNET_RPC =");
assert(pos >= 0 && src.trimEnd().endsWith("})();"));
const handlers = "(() => {\n" + src.slice(pos);

const healthyStatus = {
  chain_id: 4314,
  height: 25,
  finalized_height: 25,
  protocol_version: 17,
  shielded_only: true,
  certificates_count: 25,
};
const healthyInfo = {
  enabled: true,
  verification: "github-oauth-v1",
  github_oauth_client_id: "Ov23liTestClient123",
  github_oauth_authorize_url: "https://github.com/login/oauth/authorize",
  github_oauth_redirect_uris: [
    "https://fortitude.grexie.com/engineering/faucet/",
    "https://fortitude.grexie.com/quickstart",
  ],
  fort_enabled: true,
  frc20_enabled: true,
  tfrc20_enabled: true,
  chain_id: 4314,
  github_account_cooldown_seconds: 86400,
  fort_drip_amount: "500000000000000000",
  frc20_drip_amount: "10000000000000000000",
};

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

async function run(mode) {
  const els = {};
  const get = (id) => (els[id] ??= { addEventListener: (name, handler) => (get(id)[name] = handler) });
  get("faucet-asset").value = "FORT_SHIELDED";
  get("faucet-target").value = "";
  const calls = [];
  let timer, used = false;
  let assignedUrl = null;
  let replacedUrl = null;
  const setTimeout = (cb, delay) => (timer = { cb, delay });
  const clearTimeout = (id) => { if (timer === id) timer = undefined; };

  const store = makeStorage();
  let search = "";
  if (mode === "callback-fort" || mode === "callback-frc20" || mode === "callback-frc20-tag40" || mode === "callback-invalid" || mode === "callback-busy" || mode === "throttle-post") {
    const isFrc20 = mode === "callback-frc20" || mode === "callback-frc20-tag40";
    const frcTarget = mode === "callback-frc20-tag40"
      ? "ft1bpbohigc6fh1t8wd9njfrlaao6lpcky4k1w04xnlsmymqbb3pup75k0j7swsse"
      : "11".repeat(32);
    store.setItem(
      "fort_faucet_oauth_eng_v1",
      JSON.stringify({
        asset: isFrc20 ? "FRC20" : "FORT_SHIELDED",
        target: isFrc20 ? frcTarget : "forts3:" + "B".repeat(2140),
        state: "deadbeef00112233445566778899aabb",
        redirectUri: "https://fortitude.grexie.com/engineering/faucet/",
        ts: Date.now(),
      })
    );
    search = "?code=gh_oauth_code_123456&state=deadbeef00112233445566778899aabb&utm_source=x";
  } else if (mode === "callback-cancelled") {
    search = "?error=access_denied";
  } else if (mode === "callback-bad-state") {
    store.setItem(
      "fort_faucet_oauth_eng_v1",
      JSON.stringify({ asset: "FORT_SHIELDED", target: "forts3:" + "B".repeat(2140), state: "expected", ts: Date.now() })
    );
    search = "?code=gh_oauth_code_123456&state=wrong";
  } else if (mode === "callback-code-no-state") {
    search = "?code=gh_oauth_code_orphan_999&utm_source=x";
  }

  const location = {
    origin: "https://fortitude.grexie.com",
    pathname: "/engineering/faucet/",
    search,
    hash: "",
    href: "https://fortitude.grexie.com/engineering/faucet/" + search,
    assign: (u) => { assignedUrl = u; },
  };
  const history = {
    replaceState: (_s, _t, url) => { replacedUrl = url; },
  };
  const cryptoObj = {
    getRandomValues: (arr) => { arr.fill(0xab); return arr; },
  };

  const fetch = async (url, args = {}) => {
    const pathname = new URL(url).pathname;
    calls.push([pathname, args.method || "GET", args.body]);
    if (mode === "throttle-both" && calls.length <= 2) {
      return { status: 429, ok: false, headers: { get: () => (pathname === "/status" ? "1" : " 3 ") } };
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
      return {
        ok: true,
        json: async () => ({
          ...healthyInfo,
          enabled: mode !== "disabled",
          ...({
            oldFort: { fort_drip_amount: "10000000000000000000" },
            oldToken: { frc20_enabled: true, frc20_drip_amount: "1000000000000000000000" },
            noCap: { frc20_enabled: true, frc20_drip_amount: undefined },
            fortOnly: { frc20_enabled: false, frc20_drip_amount: null },
            shortWindow: { github_account_cooldown_seconds: 86399 },
            gistLegacy: { verification: "github-gist-v1", github_oauth_client_id: undefined },
            maliciousAuthUrl: { github_oauth_authorize_url: "https://evil.example/login/oauth/authorize" },
            badPathAuthUrl: { github_oauth_authorize_url: "https://github.com/evil/phish" },
          }[mode] || {}),
        }),
      };
    }
    if (pathname === "/faucet") {
      if (mode === "callback-invalid") return { ok: false, status: 400, json: async () => ({ error: "GitHub login failed or expired." }) };
      if (mode === "callback-busy") return { ok: false, status: 503, json: async () => { throw Error("HTML"); } };
      const body = JSON.parse(args.body);
      return {
        ok: true,
        json: async () => ({
          ok: true,
          asset: body.asset,
          tx_hash: "ab".repeat(32),
          amount: body.asset === "FRC20" ? "10000000000000000000" : "500000000000000000",
        }),
      };
    }
    throw new Error("unexpected request: " + pathname);
  };

  vm.runInNewContext(
    handlers,
    {
      document: { getElementById: get },
      fetch,
      setTimeout,
      clearTimeout,
      location,
      history,
      sessionStorage: store,
      crypto: cryptoObj,
      URL,
      URLSearchParams,
      console: { error() {} },
    },
    { timeout: 1000 }
  );

  const badge = get("faucet-net-status");
  const btn = get("btn-faucet-drip");
  assert.equal(btn.disabled, true);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  if (mode.startsWith("throttle")) {
    assert.equal(badge.textContent, "RATE LIMITED");
    assert.equal(btn.disabled, true);
    assert.equal(timer.delay, 3000);
    assert.match(get("faucet-output").textContent, /3 seconds/);
    await timer.cb();
    assert.equal(btn.disabled, false);
    assert.equal(calls.filter((c) => c[1] === "POST").length, Number(mode === "throttle-post"));
    console.log(mode, "cooldown and identity check passed");
    return;
  }

  if (mode === "callback-fort") {
    assert.equal(replacedUrl, "/engineering/faucet/?utm_source=x", "OAuth code/state must be scrubbed while preserving UTMs");
    assert.equal(calls.length, 3);
    const body = JSON.parse(calls[2][2]);
    assert.equal(body.asset, "FORT_SHIELDED");
    assert.equal(body.address, "forts3:" + "B".repeat(2140));
    assert.equal(body.github_code, "gh_oauth_code_123456");
    assert.equal(body.redirect_uri, "https://fortitude.grexie.com/engineering/faucet/");
    assert.match(get("faucet-output").textContent, /Submitted to the testnet/);
    assert.equal(btn.disabled, false);
  } else if (mode === "callback-frc20" || mode === "callback-frc20-tag40") {
    assert.equal(calls.length, 3);
    const body = JSON.parse(calls[2][2]);
    assert.equal(body.asset, "FRC20");
    assert.equal(
      body.owner_tag_hex,
      mode === "callback-frc20-tag40"
        ? "ft1bpbohigc6fh1t8wd9njfrlaao6lpcky4k1w04xnlsmymqbb3pup75k0j7swsse"
        : "11".repeat(32)
    );
    assert.equal(body.github_code, "gh_oauth_code_123456");
    assert.match(get("faucet-output").textContent, /Submitted to the testnet/);
  } else if (mode === "callback-invalid" || mode === "callback-busy") {
    assert.equal(calls.length, 3);
    assert.match(get("faucet-output").textContent, mode === "callback-invalid" ? /GitHub login failed/ : /HTTP 503/);
    assert.equal(btn.disabled, false);
  } else if (mode === "callback-cancelled") {
    assert.equal(calls.length, 2);
    assert.match(get("faucet-output").textContent, /cancelled/);
  } else if (mode === "callback-bad-state") {
    assert.equal(calls.length, 2);
    assert.match(get("faucet-output").textContent, /mismatch|expired/);
  } else if (mode === "callback-code-no-state") {
    assert.equal(calls.length, 2);
    assert.equal(replacedUrl, "/engineering/faucet/?utm_source=x", "orphan ?code without state MUST still be scrubbed via history.replaceState");
    assert.match(get("faucet-output").textContent, /state was missing/i);
  } else if (mode === "maliciousAuthUrl" || mode === "badPathAuthUrl") {
    assert.equal(btn.disabled, false);
    get("faucet-asset").value = "FORT_SHIELDED";
    get("faucet-target").value = "forts3:" + "B".repeat(2140);
    await btn.click();
    assert.equal(assignedUrl, null, `${mode}: untrusted github_oauth_authorize_url must NEVER trigger redirect`);
    assert.match(get("faucet-output").textContent, /untrusted/i);
  } else if (mode === "fortOnly") {
    assert.equal(badge.textContent, "LIVE · Chain 4314 · V17 Shielded · #25 · 25 certs");
    assert.equal(btn.disabled, false);
    get("faucet-asset").value = "FRC20";
    get("faucet-target").value = "11".repeat(32);
    await btn.click();
    assert.equal(assignedUrl, null, "disabled tFRC20 must not redirect");
    assert.match(get("faucet-output").textContent, /tFRC20 faucet drips are currently unavailable/);
    get("faucet-asset").value = "FORT_SHIELDED";
    get("faucet-target").value = "forts3:" + "B".repeat(2140);
    await btn.click();
    assert(assignedUrl && assignedUrl.startsWith("https://github.com/login/oauth/authorize?"), "FORT_SHIELDED must stay live when frc20_enabled=false");
  } else if (mode === "healthy") {
    assert.equal(badge.textContent, "LIVE · Chain 4314 · V17 Shielded · #25 · 25 certs");
    assert.equal(btn.disabled, false);
    for (const [asset, target] of [
      ["FORT", "11".repeat(32)],
      ["FRC20", "x".repeat(64)],
      ["FRC20", "11".repeat(31)],
      ["FRC20", "fort1public"],
      ["FRC20", "ft1short"],
      ["FRC20", "ft1" + "!".repeat(62)],
      ["FORT_SHIELDED", "forts1private"],
      ["FORT_SHIELDED", "forts2:" + "B".repeat(1627)],
      ["FORT_SHIELDED", "forts1:" + "A".repeat(1622)],
      ["FORT_SHIELDED", "forts3:" + "C".repeat(1627)],
    ]) {
      get("faucet-asset").value = asset;
      get("faucet-target").value = target;
      await btn.click();
      assert.equal(assignedUrl, null, "invalid or legacy targets must never redirect");
    }

    // Valid ft1... Base36 tag40 initiates GitHub OAuth redirect for FRC20
    const sampleFt1 = "ft1bpbohigc6fh1t8wd9njfrlaao6lpcky4k1w04xnlsmymqbb3pup75k0j7swsse";
    get("faucet-asset").value = "FRC20";
    get("faucet-target").value = sampleFt1;
    await btn.click();
    assert(assignedUrl && assignedUrl.startsWith("https://github.com/login/oauth/authorize?"), "valid ft1... tag40 must redirect to GitHub OAuth");
    assert.equal(JSON.parse(store.getItem("fort_faucet_oauth_eng_v1")).target, sampleFt1);
    assignedUrl = null;
    btn.disabled = false;

    // Valid forts3: initiates GitHub OAuth authorize redirect with CSRF state in sessionStorage
    get("faucet-asset").value = "FORT_SHIELDED";
    get("faucet-target").value = "forts3:" + "B".repeat(2140);
    await btn.click();
    assert(assignedUrl, "valid forts3: must redirect to GitHub OAuth");
    const u = new URL(assignedUrl);
    assert.equal(u.origin + u.pathname, "https://github.com/login/oauth/authorize");
    assert.equal(u.searchParams.get("client_id"), "Ov23liTestClient123");
    assert.equal(u.searchParams.get("redirect_uri"), "https://fortitude.grexie.com/engineering/faucet/");
    assert.equal(u.searchParams.get("state"), "ab".repeat(16));
    assert.equal(u.searchParams.get("scope"), null, "must not request unnecessary GitHub write scopes");
    const saved = JSON.parse(store.getItem("fort_faucet_oauth_eng_v1"));
    assert.equal(saved.asset, "FORT_SHIELDED");
    assert.equal(saved.target, "forts3:" + "B".repeat(2140));
    assert.equal(saved.state, "ab".repeat(16));
  } else {
    assert.equal(badge.textContent, "UNAVAILABLE");
    assert.equal(btn.disabled, true);
    assert.equal(calls.length, 2);
  }
  console.log(mode, badge.textContent, "button_disabled=" + btn.disabled, "post_count=" + (calls.length - 2));
}

(async () => {
  for (const mode of [
    "healthy",
    "fortOnly",
    "callback-fort",
    "callback-frc20",
    "callback-frc20-tag40",
    "callback-invalid",
    "callback-busy",
    "callback-cancelled",
    "callback-bad-state",
    "callback-code-no-state",
    "maliciousAuthUrl",
    "badPathAuthUrl",
    "oldFort",
    "oldToken",
    "shortWindow",
    "noCap",
    "gistLegacy",
    "offline",
    "chain",
    "protocol",
    "public",
    "disabled",
    "throttle-both",
    "throttle-post",
    "throttle-read",
  ]) {
    await run(mode);
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
