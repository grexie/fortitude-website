/* Live semantic & A05 consistency check against https://fortitude.grexie.com and public RPC. */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const webRoot = path.join(__dirname, "..");
const release = JSON.parse(fs.readFileSync(path.join(webRoot, "release.json"), "utf8"));
const ver = `v${release.version}`;
const SITE = "https://fortitude.grexie.com";
const RPC = "https://rpc.testnet-maranaia.fortitude.grexie.com";

async function fetchText(url) {
  const r = await fetch(url, { headers: { "cache-control": "no-cache" } });
  assert.equal(r.status, 200, `${url} returned HTTP ${r.status}`);
  return r.text();
}

(async () => {
  const [engOverview, engFaucet, engStandards, engBenchmarks, engArch, brief, cat, fip102, fip106, fip107, fixturesText, statusText] = await Promise.all([
    fetchText(`${SITE}/engineering/`),
    fetchText(`${SITE}/engineering/faucet/`),
    fetchText(`${SITE}/engineering/standards/`),
    fetchText(`${SITE}/engineering/benchmarks/`),
    fetchText(`${SITE}/engineering/architecture/`),
    fetchText(`${SITE}/FORTITUDE.md`),
    fetchText(`${SITE}/specs/README.md`),
    fetchText(`${SITE}/specs/FIP-102.md`),
    fetchText(`${SITE}/specs/FIP-106.md`),
    fetchText(`${SITE}/specs/FIP-107.md`),
    fetchText(`${SITE}/specs/FIXTURES.json`),
    fetchText(`${RPC}/status`),
  ]);

  const home = await fetchText(SITE + "/");
  assert(home.includes('href="/engineering/"') && home.includes('src="/home.js"'));
  assert(home.includes("Test FORT has no cash value."));
  assert(engStandards.includes("Grexie’s proposed private sale") && engStandards.includes("0.00000005 FORT per payment"));
  assert(engBenchmarks.includes("1,922,845 B"));
  const m = engOverview.match(/src="\/(app\.([a-f0-9]+)\.js)"/);
  assert(m, "live engineering/index.html missing content-hashed app script");
  const appJs = await fetchText(`${SITE}/${m[1]}`);
  const appHash = crypto.createHash("sha256").update(appJs).digest("hex");
  assert(appHash.startsWith(m[2]), `live script hash mismatch: ${appHash} vs ${m[2]}`);
  assert(appJs.includes("status.certificates_count"), "live app script must render dynamic certificates_count");

  assert(engOverview.includes(`<title>Fortitude (FORT) ${ver} Testnet —`), "live title version mismatch");
  assert(!engArch.includes("full historical 2-of-3 finality certificates"), "live overbroad cert claim present");
  assert(!engArch.includes("/cdn-cgi/l/email-protection"), "live Cloudflare email obfuscation corrupted architecture page");
  assert(engArch.includes("libfortitude@0.6.0"), "live architecture page missing libfortitude@0.6.0");
  assert(engArch.includes("ArchiveRegistry.for") && engArch.includes("StorageSealAir"), "live A05 updated claims missing");
  assert(brief.includes(`**Release:** \`${ver}\``), "live FORTITUDE.md release mismatch");
  assert(cat.includes(`## Core Protocol Standards (FIPs — Active on \`${ver}\` / Protocol V${release.protocol_version}`), "live catalog heading mismatch");
  assert(fip102.includes(`\`${ver}\` (live on Chain \`4314\`)`), "live FIP-102 mismatch");

  const fip106Hash = crypto.createHash("sha256").update(fip106).digest("hex");
  assert.equal(fip106Hash, "12424b44438ac9b0d3e2d2c9b5e3844594123bcf1ee848d6c76628e879a9ea21", "live FIP-106 hash drifted!");
  assert(fip107.includes(fip106Hash), "live FIP-107 missing pinned FIP-106 hash");

  const fixtures = JSON.parse(fixturesText);
  assert.equal(fixtures.version, release.version, "live FIXTURES.json version mismatch");
  assert.equal(fixtures.active_network.allow_fee_sponsorship, false, "live FIXTURES.json must keep sponsorship inactive");

  const info = JSON.parse(await fetchText(RPC + "/faucet/info"));
  assert.equal(info.verification, "github-gist-v1");
  assert.equal(info.github_account_cooldown_seconds, 86400);
  assert.equal(info.fort_drip_amount, "500000000000000000");
  assert.equal(info.frc20_drip_amount, "10000000000000000000");
  assert(engFaucet.includes("0.5 FORT and 10 tFRC20"));
  const status = JSON.parse(statusText);
  assert.equal(status.chain_id, release.chain_id, "live /status chain_id mismatch");
  assert.equal(status.protocol_version, release.protocol_version, "live /status protocol_version mismatch");
  assert.equal(status.shielded_only, true, "live /status shielded_only must be true");
  assert.equal(status.block_range_start, 1, "live /status missing block_range_start");
  assert(status.block_range_end >= 3, `live /status block_range_end=${status.block_range_end} < 3`);
  assert(Number.isInteger(status.earliest_certificate_height), "live /status missing earliest_certificate_height");
  assert(Number.isInteger(status.latest_certificate_height), "live /status missing latest_certificate_height");
  assert(status.certificates_count >= 1, "live /status missing finalized certificate");

  console.log(`live-claims.cjs PASS (${ver}, script=${m[1]}, height=${status.finalized_height}, certs=${status.certificates_count}, fip106=${fip106Hash.slice(0, 12)})`);
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
