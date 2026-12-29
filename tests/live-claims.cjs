/* Live semantic & release consistency check against https://fortitude.grexie.com and public RPC (v0.8.7). */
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
  const [engOverview, engFaucet, engStandards, engBenchmarks, engArch, brief, cat, fip106, fip107, fixturesText, statusText] = await Promise.all([
    fetchText(`${SITE}/engineering/`),
    fetchText(`${SITE}/engineering/faucet/`),
    fetchText(`${SITE}/engineering/standards/`),
    fetchText(`${SITE}/engineering/benchmarks/`),
    fetchText(`${SITE}/engineering/architecture/`),
    fetchText(`${SITE}/FORTITUDE.md`),
    fetchText(`${SITE}/specs/README.md`),
    fetchText(`${SITE}/specs/FIP-106.md`),
    fetchText(`${SITE}/specs/FIP-107.md`),
    fetchText(`${SITE}/specs/FIXTURES.json`),
    fetchText(`${RPC}/status`),
  ]);

  const home = await fetchText(SITE + "/");
  assert(home.includes('href="/engineering/"') && home.includes('src="/home.js"'));
  assert(home.includes("Test FORT is free and has no cash value."));
  assert(!home.includes("19,787") && !home.includes("19.8k"));
  assert(engStandards.includes("Grexie’s proposed private sale") && engStandards.includes("0.00000005 FORT per payment"));
  assert(engBenchmarks.includes("fort_blockNumber") && !engBenchmarks.includes("eth_blockNumber"));
  const m = engOverview.match(/src="\/(app\.([a-f0-9]+)\.js)"/);
  assert(m, "live engineering/index.html missing content-hashed app script");
  const appJs = await fetchText(`${SITE}/${m[1]}`);
  const appHash = crypto.createHash("sha256").update(appJs).digest("hex");
  assert(appHash.startsWith(m[2]), `live script hash mismatch: ${appHash} vs ${m[2]}`);
  assert(appJs.includes("status.certificates_count"), "live app script must render dynamic certificates_count");

  assert(engOverview.includes(`<title>Fortitude (FORT) ${ver} |`), "live title version mismatch");
  assert(!engArch.includes("/cdn-cgi/l/email-protection"), "live Cloudflare email obfuscation corrupted architecture page");
  assert(engArch.includes(`libfortitude@${release.version}`), "live architecture page missing current libfortitude version");
  assert(engArch.includes("ArchiveRegistry.for") && engArch.includes("KoalaSdrSealAir"), "live updated claims missing");
  assert(brief.includes(`**Release:** **\`${ver}\`**`) || brief.includes(`**Release:** \`${ver}\``), "live FORTITUDE.md release mismatch");
  assert(cat.includes(`\`${ver}\``) && cat.includes(`Protocol V${release.protocol_version}`), "live catalog heading mismatch");

  const fip106Hash = crypto.createHash("sha256").update(fip106).digest("hex");
  assert(fip106.includes("KoalaSdrSealAir") && fip106.includes("FTSEAL03"), "live FIP-106 missing v0.8.7 KoalaSdrSealAir (FTSEAL03)");
  assert(fip107.includes("5140f95f7551638a0ef6eefb3fca62aad2be5ed1ab53730423415139781de490"), "live FIP-107 missing FIP-106-inputs digest");

  const fixtures = JSON.parse(fixturesText);
  assert(
    fixtures.version === release.version || String(fixtures.active_network.note || "").includes(ver),
    "live FIXTURES.json version mismatch"
  );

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
  assert(Number.isInteger(status.latest_certificate_height), "live /status missing latest_certificate_height");
  assert(status.certificates_count >= 1, "live /status missing finalized certificate");

  console.log(`live-claims.cjs PASS (${ver}, script=${m[1]}, height=${status.finalized_height}, certs=${status.certificates_count}, fip106=${fip106Hash.slice(0, 12)})`);
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
